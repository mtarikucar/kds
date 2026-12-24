import type { Order, OrderItem } from "../../types";
import type { ReceiptSnapshot } from "../../types/hardware";
import { orderPaidAmount, orderRemainingDue } from "./posCart";

const money = (value: number | string | null | undefined) =>
  Number(value ?? 0).toFixed(2);

/**
 * The bill to put on the table before anyone pays ("Hesap yazdır"). Same shape
 * and same lines as the receipt the server prints after the payment
 * (ReceiptSnapshotBuilder), marked as not paid. Printed in Turkish, like it.
 */
export function buildBillSlip(
  order: Order,
  context: {
    restaurant: string;
    currency: string;
    tableNumber?: string | null;
  },
  now: Date = new Date(),
): ReceiptSnapshot {
  const rows = (order.orderItems ?? order.items ?? []) as OrderItem[];
  const items: ReceiptSnapshot["items"] = rows
    .filter((row) => !row.parentOrderItemId)
    .map((row) => {
      const parts = rows.filter((r) => r.parentOrderItemId === row.id);
      const total = parts.length
        ? parts.reduce((sum, p) => sum + Number(p.subtotal ?? 0), 0)
        : Number(row.subtotal ?? 0);
      return {
        name: `${row.product?.name ?? ""}${row.isComplimentary ? ` (İkram)` : ""}`,
        quantity: row.quantity,
        unitPrice: money(row.quantity > 0 ? total / row.quantity : total),
        totalPrice: money(total),
        modifiers: parts.length
          ? [...new Set(parts.map((p) => p.product?.name ?? ""))].filter(
              Boolean,
            )
          : (row.modifiers ?? [])
              .map(
                (m) =>
                  `${m.modifier?.name ?? ""}${m.quantity > 1 ? ` x${m.quantity}` : ""}`,
              )
              .filter(Boolean),
        // Notes are for the kitchen; the guest gets the bill without them.
        notes: null,
      };
    });
  const charge = (
    name: string,
    value: number | string | null | undefined,
    quantity = 1,
  ) => {
    if (Number(value ?? 0) <= 0) return;
    items.push({
      name,
      quantity,
      unitPrice: money(Number(value) / quantity),
      totalPrice: money(value),
      modifiers: [],
      notes: null,
    });
  };
  charge("Kuver", order.coverCharge, order.guestCount || 1);
  charge("Servis ücreti", order.serviceCharge);
  charge("Teslimat ücreti", order.deliveryFee);

  const printedAt = now.toISOString();
  return {
    version: 1,
    restaurant: { name: context.restaurant, currency: context.currency },
    order: {
      id: order.id,
      orderNumber: order.orderNumber,
      type: order.type ?? "DINE_IN",
      tableNumber: context.tableNumber ?? null,
      notes: null,
    },
    items,
    totals: {
      subtotal: money(order.totalAmount),
      tax: "0.00",
      discount: money(order.discount),
      total: money(order.finalAmount),
    },
    payment: { method: "", transactionId: null, paidAt: printedAt },
    printedAt,
    bill: {
      paid: money(orderPaidAmount(order)),
      due: money(orderRemainingDue(order)),
    },
  };
}
