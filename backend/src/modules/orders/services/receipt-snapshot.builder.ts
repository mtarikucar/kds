import { chargeLines } from "./order-charges.calculator";
import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";

/**
 * Bumped when the snapshot shape changes in a non-additive way (renamed or
 * removed fields, semantic changes). Phase 1.3's Rust ESC/POS layer will
 * branch on this. Additive optional fields don't require a bump.
 */
export const RECEIPT_SNAPSHOT_VERSION = 1 as const;

type DecimalLike = Prisma.Decimal | string | number;

/**
 * Serialises a money value into this versioned snapshot's WIRE string —
 * always 2 fraction digits, matching the underlying `Decimal(14,2)` DB
 * columns this reads from (totalAmount/finalAmount/taxAmount/etc., and the
 * combo-line math above). This is lossless and currency-agnostic: it's the
 * storage-adjacent precision, not the DISPLAY precision. A UZS amount is
 * still exactly representable as "150000.00" here; the country-profile-
 * driven `displayDecimals` (0 for UZS, "so'm is quoted whole") is applied
 * downstream by the money formatter that actually renders text — see
 * common/country/money-format.ts's `formatMoneyNumber`, consumed by
 * EscPosBuilderService.money() — never here. Task 13's inventory named
 * this function as a feeder for that formatter, not as something that
 * itself needed a currency-aware decimal count.
 */
const fmt = (value: DecimalLike | null | undefined): string =>
  new Prisma.Decimal(value ?? 0).toFixed(2);

export interface ReceiptSnapshotV1 {
  version: 1;
  restaurant: {
    name: string;
    currency: string;
  };
  order: {
    id: string;
    orderNumber: string;
    type: string;
    tableNumber: string | null;
    notes: string | null;
  };
  items: Array<{
    name: string;
    quantity: number;
    unitPrice: string;
    totalPrice: string;
    modifiers: string[];
    notes: string | null;
  }>;
  totals: {
    subtotal: string;
    tax: string;
    discount: string;
    total: string;
  };
  payment: {
    method: string;
    transactionId: string | null;
    paidAt: string;
    /** Payments already on the bill before this one. Absent when none. */
    earlier?: Array<{ method: string; amount: string }>;
  };
  printedAt: string;
  /**
   * "Bizi değerlendirin" footer: the business's Google review link, printed
   * as a QR under the totals. Absent when the business set no link.
   */
  review?: { url: string; label: string } | null;
}

export interface KitchenTicketSnapshotV1 {
  version: 1;
  order: {
    id: string;
    orderNumber: string;
    type: string;
    tableNumber: string | null;
  };
  items: Array<{
    name: string;
    quantity: number;
    modifiers: string[];
    notes: string | null;
  }>;
  specialInstructions: string | null;
  createdAt: string;
}

interface TenantInput {
  id: string;
  name: string;
  currency: string;
  /** Google review link for the receipt footer QR (optional). */
  reviewUrl?: string | null;
}

/** "Burger, Kola x2": what one of `units` combos holds. */
function withCounts(names: string[], units: number): string[] {
  const counts = new Map<string, number>();
  for (const n of names) counts.set(n, (counts.get(n) ?? 0) + 1);
  return [...counts].map(([name, count]) => {
    const each = Math.max(1, Math.round(count / Math.max(1, units)));
    return each > 1 ? `${name} x${each}` : name;
  });
}

interface OrderItemInput {
  id?: string;
  parentOrderItemId?: string | null;
  quantity: number;
  unitPrice: DecimalLike;
  totalPrice: DecimalLike;
  modifierTotal?: DecimalLike | null;
  notes: string | null;
  product: { name: string };
  modifiers: Array<{ name: string }>;
}

interface OrderInput {
  id: string;
  orderNumber: string;
  type: string;
  totalAmount: DecimalLike;
  taxAmount: DecimalLike;
  discount: DecimalLike;
  finalAmount: DecimalLike;
  notes: string | null;
  createdAt: Date;
  table: { number: string } | null;
  orderItems: OrderItemInput[];
  // Kuver / servis ücreti, already inside totalAmount/finalAmount.
  guestCount?: number | null;
  coverCharge?: DecimalLike | null;
  serviceCharge?: DecimalLike | null;
  deliveryFee?: DecimalLike | null;
}

interface PaymentInput {
  method: string;
  transactionId: string | null;
  paidAt: Date | null;
  earlier?: Array<{ method: string; amount: DecimalLike }>;
}

@Injectable()
export class ReceiptSnapshotBuilder {
  /**
   * Fold combo children (parentOrderItemId set) into one priced receipt line
   * under their parent, listing the components as "içindekiler". Standalone
   * items pass through unchanged. Pure display grouping — the receipt TOTAL is
   * taken from order.finalAmount, not summed here.
   */
  private groupComboReceiptLines(orderItems: OrderItemInput[]) {
    const childrenByParent = new Map<string, OrderItemInput[]>();
    for (const it of orderItems) {
      if (it.parentOrderItemId) {
        const arr = childrenByParent.get(it.parentOrderItemId) ?? [];
        arr.push(it);
        childrenByParent.set(it.parentOrderItemId, arr);
      }
    }
    const lines: Array<{
      name: string;
      quantity: number;
      unitPrice: string;
      totalPrice: string;
      modifiers: string[];
      notes: string | null;
    }> = [];
    for (const item of orderItems) {
      if (item.parentOrderItemId) continue; // folded into its combo line
      const kids = item.id ? (childrenByParent.get(item.id) ?? []) : [];
      if (kids.length > 0) {
        const comboTotal = kids.reduce((s, k) => s + Number(k.totalPrice), 0);
        lines.push({
          name: item.product.name,
          quantity: item.quantity,
          unitPrice: fmt(
            item.quantity > 0 ? comboTotal / item.quantity : comboTotal,
          ),
          totalPrice: fmt(comboTotal),
          modifiers: withCounts(
            kids.map((k) => k.product.name),
            item.quantity,
          ),
          notes: item.notes ?? null,
        });
      } else {
        lines.push({
          name: item.product.name,
          quantity: item.quantity,
          // Options are part of what one portion costs.
          unitPrice: fmt(
            Number(item.unitPrice) + Number(item.modifierTotal ?? 0),
          ),
          totalPrice: fmt(item.totalPrice),
          modifiers: item.modifiers.map((m) => m.name),
          notes: item.notes ?? null,
        });
      }
    }
    return lines;
  }

  buildReceiptSnapshot(args: {
    tenant: TenantInput;
    order: OrderInput;
    payment: PaymentInput;
  }): ReceiptSnapshotV1 {
    const { tenant, order, payment } = args;

    return {
      version: RECEIPT_SNAPSHOT_VERSION,
      restaurant: {
        name: tenant.name,
        currency: tenant.currency,
      },
      order: {
        id: order.id,
        orderNumber: order.orderNumber,
        type: order.type,
        tableNumber: order.table?.number ?? null,
        notes: order.notes,
      },
      // Combo lines: fold a 0₺ parent + qty-1 children into ONE priced receipt
      // line at the combo total (children listed as "içindekiler" under
      // modifiers) — a customer receipt shows "Maxi Menü ₺150", not a ₺0 parent
      // plus apportioned component lines. Falls back to flat mapping when no
      // parentOrderItemId is present (non-combo orders / callers without it).
      items: [
        ...this.groupComboReceiptLines(order.orderItems),
        // Kuver / servis ücreti lines, so the printed lines add up.
        ...chargeLines(order).map((c) => ({
          name: c.productName,
          quantity: c.quantity,
          unitPrice: fmt(c.unitPrice),
          totalPrice: fmt(c.unitPrice * c.quantity),
          modifiers: [],
          notes: null,
        })),
      ],
      totals: {
        subtotal: fmt(order.totalAmount),
        tax: fmt(order.taxAmount),
        discount: fmt(order.discount),
        total: fmt(order.finalAmount),
      },
      payment: {
        method: payment.method,
        transactionId: payment.transactionId ?? null,
        paidAt: (payment.paidAt ?? new Date()).toISOString(),
        ...(payment.earlier?.length
          ? {
              earlier: payment.earlier.map((p) => ({
                method: p.method,
                amount: fmt(p.amount),
              })),
            }
          : {}),
      },
      printedAt: new Date().toISOString(),
      ...(tenant.reviewUrl
        ? { review: { url: tenant.reviewUrl, label: "Bizi değerlendirin" } }
        : {}),
    };
  }

  /**
   * Adapter from the schema-shape order (with `OrderItem.subtotal` and
   * nested `OrderItemModifier.modifier`) to this builder's flatter
   * `OrderInput` contract. Centralized here so payments + orders services
   * don't drift if the schema evolves.
   *
   * The caller is responsible for ensuring the prisma include pulled in
   * `orderItems.modifiers.modifier` and `table` — without those the
   * adapter still works but the snapshot will have empty modifiers and
   * a null tableNumber.
   */
  static toBuilderOrder(orderRow: any): OrderInput {
    return {
      ...orderRow,
      orderItems: (orderRow.orderItems ?? []).map((oi: any) => ({
        ...oi,
        // İkram lines print at 0 with a visible marker on fiş and ticket.
        ...(oi.isComplimentary && oi.product
          ? { product: { ...oi.product, name: `${oi.product.name} (İkram)` } }
          : {}),
        totalPrice: oi.subtotal,
        modifiers: (oi.modifiers ?? []).map((om: any) => ({
          name: `${om.modifier?.name ?? ""}${om.quantity > 1 ? ` x${om.quantity}` : ""}`,
        })),
      })),
    };
  }

  buildKitchenTicketSnapshot(args: {
    order: OrderInput;
    /**
     * Restrict the ticket to these item ids (a marş/fire ticket). Without it
     * every item that is not held goes on the ticket.
     */
    onlyItemIds?: ReadonlySet<string>;
  }): KitchenTicketSnapshotV1 {
    const { order, onlyItemIds } = args;
    const kitchenItems = order.orderItems.filter((item: any) =>
      onlyItemIds ? onlyItemIds.has(item.id) : !item.held,
    );

    return {
      version: RECEIPT_SNAPSHOT_VERSION,
      order: {
        id: order.id,
        orderNumber: order.orderNumber,
        type: order.type,
        tableNumber: order.table?.number ?? null,
      },
      items: kitchenItems.map((item) => ({
        name: item.product.name,
        quantity: item.quantity,
        modifiers: item.modifiers.map((m) => m.name),
        notes: item.notes ?? null,
      })),
      specialInstructions: order.notes ?? null,
      createdAt: order.createdAt.toISOString(),
    };
  }
}
