import { Prisma } from "@prisma/client";
import { OrderStatus } from "../../common/constants/order-status.enum";

/** What the POS shows on an occupied table, all its open bills together. */
export interface OpenBillSummary {
  /** Still owed, after the payments already taken. */
  amount: string;
  /** When the first of the open bills was opened. */
  openedAt: Date;
  guestCount: number | null;
  orderCount: number;
}

interface OpenOrder {
  status: string;
  finalAmount: Prisma.Decimal | number | string;
  guestCount: number | null;
  createdAt: Date;
  payments: Array<{ amount: Prisma.Decimal | number | string }>;
}

/**
 * Table numbers are free text ("1", "10", "Bahçe 2"), so the database puts 10
 * before 2. People read them as numbers.
 */
const byNumber = new Intl.Collator("tr", {
  numeric: true,
  sensitivity: "base",
});

export function sortTablesByNumber<T extends { number: string }>(
  tables: T[],
): T[] {
  return [...tables].sort((a, b) => byNumber.compare(a.number, b.number));
}

/** A guest order nobody approved yet is not on the bill, so it is left out. */
export function summarizeOpenBill(orders: OpenOrder[]): OpenBillSummary | null {
  const open = orders.filter((o) => o.status !== OrderStatus.PENDING_APPROVAL);
  if (open.length === 0) return null;
  const amount = open.reduce((sum, order) => {
    const paid = order.payments.reduce(
      (s, p) => s.add(p.amount),
      new Prisma.Decimal(0),
    );
    return sum.add(
      Prisma.Decimal.max(0, new Prisma.Decimal(order.finalAmount).sub(paid)),
    );
  }, new Prisma.Decimal(0));
  const guests = open.reduce((sum, o) => sum + (o.guestCount ?? 0), 0);
  return {
    amount: amount.toFixed(2),
    openedAt: new Date(Math.min(...open.map((o) => o.createdAt.getTime()))),
    guestCount: guests || null,
    orderCount: open.length,
  };
}
