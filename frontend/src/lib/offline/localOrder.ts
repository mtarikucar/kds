import type { KitchenTicketSnapshot, ReceiptSnapshot } from '../../types/hardware';

/**
 * Builders for orders and payments taken while the POS is offline. The local
 * order is what the POS screen works with until the outbox replays it; the
 * kitchen ticket and receipt snapshots mirror the backend's versioned
 * snapshots so the desktop app can print them without the server.
 */

export const LOCAL_ID_PREFIX = 'local-';

export function isLocalId(id: string | null | undefined): boolean {
  return typeof id === 'string' && id.startsWith(LOCAL_ID_PREFIX);
}

export function newLocalId(): string {
  return `${LOCAL_ID_PREFIX}${crypto.randomUUID()}`;
}

/** One cart line as the POS knew it when the order was taken. */
export interface LocalLine {
  productId: string;
  name: string;
  /** Unit price of the product (or effective combo price), no modifiers. */
  unitPrice: number;
  quantity: number;
  notes?: string | null;
  modifiers?: Array<{ name: string; priceAdjustment: number; quantity: number }>;
}

/** What the outbox keeps about an order taken offline. */
export interface LocalOrderSnapshot {
  id: string;
  orderNumber: string;
  type: string;
  tableId: string | null;
  tableNumber: string | null;
  customerName: string | null;
  notes: string | null;
  discount: number;
  lines: LocalLine[];
  createdAt: string;
  guestCount?: number | null;
  /** Cover + service charge, as the cart showed them. */
  charges?: number;
  /** Paid on the server before the connection dropped. */
  paid?: number;
  /** The cart itself, so the bill can be opened again with every detail. */
  cart?: unknown[];
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const fmt = (n: number) => round2(n).toFixed(2);

export function lineTotal(line: LocalLine): number {
  const mods = (line.modifiers ?? []).reduce(
    (s, m) => s + Number(m.priceAdjustment) * m.quantity,
    0,
  );
  return round2((Number(line.unitPrice) + mods) * line.quantity);
}

export function localTotals(
  snapshot: Pick<LocalOrderSnapshot, 'lines' | 'discount' | 'charges'>,
) {
  const items = round2(snapshot.lines.reduce((s, l) => s + lineTotal(l), 0));
  // As on the server: the discount comes off the items only.
  const discount = Math.min(Math.max(0, Number(snapshot.discount) || 0), items);
  const totalAmount = round2(items + (snapshot.charges ?? 0));
  return { totalAmount, discount, finalAmount: round2(totalAmount - discount) };
}

/**
 * An Order-shaped object for the POS screen. Only the fields the POS reads
 * after create/update (id, orderNumber, amounts, status, items) are real;
 * the rest are filled with neutral values.
 */
export function toLocalOrder(snapshot: LocalOrderSnapshot) {
  const totals = localTotals(snapshot);
  const items = snapshot.lines.map((l, i) => ({
    id: `${snapshot.id}-item-${i}`,
    orderId: snapshot.id,
    productId: l.productId,
    product: { id: l.productId, name: l.name },
    quantity: l.quantity,
    price: l.unitPrice,
    unitPrice: l.unitPrice,
    subtotal: lineTotal(l),
    status: 'PENDING',
    notes: l.notes ?? null,
    modifiers: (l.modifiers ?? []).map((m, j) => ({
      id: `${snapshot.id}-item-${i}-mod-${j}`,
      name: m.name,
      priceAdjustment: m.priceAdjustment,
      quantity: m.quantity,
    })),
    createdAt: snapshot.createdAt,
    updatedAt: snapshot.createdAt,
  }));
  return {
    id: snapshot.id,
    orderNumber: snapshot.orderNumber,
    tableId: snapshot.tableId ?? '',
    userId: '',
    type: snapshot.type,
    customerName: snapshot.customerName ?? undefined,
    status: 'PENDING',
    totalAmount: totals.totalAmount,
    discount: totals.discount,
    finalAmount: totals.finalAmount,
    notes: snapshot.notes,
    items,
    orderItems: items,
    guestCount: snapshot.guestCount ?? null,
    payments: snapshot.paid
      ? [{ id: `${snapshot.id}-paid`, amount: snapshot.paid, status: 'COMPLETED' }]
      : [],
    localCart: snapshot.cart,
    tenantId: '',
    createdAt: snapshot.createdAt,
    updatedAt: snapshot.createdAt,
    isOffline: true as const,
  };
}

export function buildLocalKitchenTicket(snapshot: LocalOrderSnapshot): KitchenTicketSnapshot {
  return {
    version: 1,
    order: {
      id: snapshot.id,
      orderNumber: snapshot.orderNumber,
      type: snapshot.type,
      tableNumber: snapshot.tableNumber,
    },
    items: snapshot.lines.map((l) => ({
      name: l.name,
      quantity: l.quantity,
      modifiers: (l.modifiers ?? []).map((m) =>
        m.quantity > 1 ? `${m.quantity}x ${m.name}` : m.name,
      ),
      notes: l.notes ?? null,
    })),
    specialInstructions: snapshot.notes,
    createdAt: snapshot.createdAt,
  };
}

export function buildLocalReceipt(args: {
  snapshot: LocalOrderSnapshot;
  restaurantName: string;
  currency: string;
  method: string;
  amount: number;
  transactionId?: string | null;
  paidAt: string;
}): ReceiptSnapshot {
  const { snapshot } = args;
  const totals = localTotals(snapshot);
  return {
    version: 1,
    restaurant: { name: args.restaurantName, currency: args.currency },
    order: {
      id: snapshot.id,
      orderNumber: snapshot.orderNumber,
      type: snapshot.type,
      tableNumber: snapshot.tableNumber,
      notes: snapshot.notes,
    },
    items: snapshot.lines.map((l) => ({
      name: l.name,
      quantity: l.quantity,
      unitPrice: fmt(l.unitPrice),
      totalPrice: fmt(lineTotal(l)),
      modifiers: (l.modifiers ?? []).map((m) =>
        m.quantity > 1 ? `${m.quantity}x ${m.name}` : m.name,
      ),
      notes: l.notes ?? null,
    })),
    totals: {
      subtotal: fmt(totals.totalAmount),
      tax: fmt(0),
      discount: fmt(totals.discount),
      total: fmt(args.amount),
    },
    payment: {
      method: args.method,
      transactionId: args.transactionId ?? null,
      paidAt: args.paidAt,
    },
    printedAt: args.paidAt,
  };
}

/**
 * Snapshot of a server order already on screen (an open table bill paid
 * while offline), so its receipt can be printed locally too.
 */
export function snapshotFromServerOrder(order: {
  id: string;
  orderNumber: string;
  type?: string;
  tableId?: string | null;
  table?: { number?: string | number | null } | null;
  customerName?: string | null;
  notes?: string | null;
  discount?: number | string | null;
  createdAt: string;
  guestCount?: number | null;
  coverCharge?: number | string | null;
  serviceCharge?: number | string | null;
  payments?: Array<{ amount: number | string; status: string }>;
  orderItems?: Array<{
    id?: string;
    productId: string;
    product?: { name?: string } | null;
    quantity: number;
    unitPrice?: number | string | null;
    price?: number | string | null;
    notes?: string | null;
    parentOrderItemId?: string | null;
    modifiers?: Array<{ name?: string; modifier?: { name?: string }; priceAdjustment?: number | string; quantity?: number }>;
  }>;
}): LocalOrderSnapshot {
  const all = order.orderItems ?? [];
  const items = all.filter((i) => !i.parentOrderItemId);
  // A combo's money sits on its components.
  const unitPrice = (i: (typeof all)[number]) =>
    Number(i.unitPrice ?? i.price ?? 0) +
    all
      .filter((c) => c.parentOrderItemId && c.parentOrderItemId === i.id)
      .reduce((sum, c) => sum + Number(c.unitPrice ?? c.price ?? 0) * c.quantity, 0) /
      i.quantity;
  return {
    id: order.id,
    orderNumber: String(order.orderNumber),
    type: order.type ?? 'DINE_IN',
    tableId: order.tableId ?? null,
    tableNumber: order.table?.number != null ? String(order.table.number) : null,
    customerName: order.customerName ?? null,
    notes: order.notes ?? null,
    discount: Number(order.discount ?? 0),
    lines: items.map((i) => ({
      productId: i.productId,
      name: i.product?.name ?? '',
      unitPrice: round2(unitPrice(i)),
      quantity: i.quantity,
      notes: i.notes ?? null,
      modifiers: (i.modifiers ?? []).map((m) => ({
        name: m.name ?? m.modifier?.name ?? '',
        priceAdjustment: Number(m.priceAdjustment ?? 0),
        quantity: m.quantity ?? 1,
      })),
    })),
    createdAt: order.createdAt,
    guestCount: order.guestCount ?? null,
    charges: round2(Number(order.coverCharge ?? 0) + Number(order.serviceCharge ?? 0)),
    paid: round2(
      (order.payments ?? [])
        .filter((p) => p.status === 'COMPLETED')
        .reduce((sum, p) => sum + Number(p.amount), 0),
    ),
  };
}
