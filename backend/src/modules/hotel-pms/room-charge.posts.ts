import type { HotelRunnerPost } from "./hotelrunner.client";

export interface RoomChargeItem {
  id: string;
  parentOrderItemId?: string | null;
  quantity: number;
  subtotal: number | string | { toString(): string };
  productName?: string | null;
}

/**
 * The folio lines for one room charge. A charge that settles the whole bill
 * (nothing paid before, no discount, items add up to the amount) goes in item
 * by item so the guest's folio shows what they ate. Anything else — a partial
 * charge, a discounted bill, extra charges on the order — goes in as one
 * line for the exact amount, so the folio never disagrees with the till.
 */
export function buildRoomChargePosts(args: {
  items: RoomChargeItem[];
  orderNumber: string;
  amount: number;
  alreadyPaid: number;
  discount: number;
  departmentId: string | null;
  revenueAccountId: string | null;
}): HotelRunnerPost[] {
  const base = {
    post_type: "expense" as const,
    department_id: args.departmentId,
    revenue_account_id: args.revenueAccountId,
    product_id: null,
    unit: "Portion",
    currency: null,
    exchange_rate: null,
  };
  const comboParents = new Set(
    args.items
      .filter((i) => i.parentOrderItemId)
      .map((i) => i.parentOrderItemId),
  );
  const lines = args.items
    .filter((i) => !comboParents.has(i.id))
    .map((i) => ({
      name: (i.productName ?? "").slice(0, 80) || "Ürün",
      quantity: i.quantity,
      cents: Math.round(Number(String(i.subtotal)) * 100),
    }))
    .filter((l) => l.cents > 0);
  const amountCents = Math.round(args.amount * 100);
  const sum = lines.reduce((a, l) => a + l.cents, 0);
  const itemize =
    args.alreadyPaid <= 0.005 &&
    args.discount <= 0.005 &&
    lines.length > 0 &&
    Math.abs(sum - amountCents) <= 1;
  if (itemize) {
    // Absorb a kuruş of rounding into the last line so the total is exact.
    const drift = amountCents - sum;
    return lines.map((l, idx) => ({
      ...base,
      product_name: l.name,
      quantity: l.quantity,
      amount: (l.cents + (idx === lines.length - 1 ? drift : 0)) / 100,
    }));
  }
  return [
    {
      ...base,
      product_name: `Adisyon #${args.orderNumber}`.slice(0, 80),
      quantity: 1,
      amount: amountCents / 100,
    },
  ];
}
