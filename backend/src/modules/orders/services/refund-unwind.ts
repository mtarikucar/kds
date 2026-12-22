import { Prisma } from "@prisma/client";
import { LoyaltyTransactionType } from "../../customers/loyalty.service";

/**
 * In-transaction undo steps that go with taking a payment back. Each one
 * reverses exactly what the paying side wrote; the caller holds the order row
 * lock and has already flipped the payment to REFUNDED.
 */

type Tx = Prisma.TransactionClient;

interface RefundedPayment {
  id: string;
  amount: Prisma.Decimal | number | string;
  method: string;
  customerId?: string | null;
  createdAt?: Date;
  orderItemPayments?: unknown[];
}

interface RefundedOrder {
  id: string;
  tenantId: string;
  customerId: string | null;
  finalAmount: Prisma.Decimal | number | string;
}

async function takeOffCustomer(
  tx: Tx,
  tenantId: string,
  customerId: string,
  amount: Prisma.Decimal,
  orders: number,
) {
  // Lock the customer row: another table of the same guest may be closing
  // right now, and both change the same totals.
  await tx.$queryRaw`SELECT id FROM customers WHERE id = ${customerId} AND "tenantId" = ${tenantId} FOR UPDATE`;
  const cust = await tx.customer.findFirst({
    where: { id: customerId, tenantId },
  });
  if (!cust) return;
  const totalOrders = Math.max(0, cust.totalOrders - orders);
  const totalSpent = Prisma.Decimal.max(
    0,
    new Prisma.Decimal(cust.totalSpent).sub(amount),
  );
  await tx.customer.updateMany({
    where: { id: cust.id, tenantId },
    data: {
      totalOrders,
      totalSpent,
      averageOrder:
        totalOrders > 0 ? totalSpent.div(totalOrders) : new Prisma.Decimal(0),
    },
  });
}

/**
 * Lifetime spend is written in two ways, so it is taken back in two ways:
 *  - a guest who gave a phone for their own share got that payment's amount;
 *  - a bill closed by a whole-order payment credited the full bill to the
 *    order's customer, once. Leaving PAID takes the whole of it back, and
 *    closing the bill again credits it again.
 * A bill closed item by item, or written off, never credited the order.
 */
export async function rollBackCustomerStats(
  tx: Tx,
  args: {
    order: RefundedOrder;
    payment: RefundedPayment;
    others: RefundedPayment[];
    leavesPaid: boolean;
  },
) {
  const { order, payment, others, leavesPaid } = args;
  const perItem = (p: RefundedPayment) =>
    (p.orderItemPayments?.length ?? 0) > 0;
  if (payment.customerId && perItem(payment)) {
    const samePayer = others.some(
      (p) => p.customerId === payment.customerId && perItem(p),
    );
    await takeOffCustomer(
      tx,
      order.tenantId,
      payment.customerId,
      new Prisma.Decimal(payment.amount),
      samePayer ? 0 : 1,
    );
  }
  if (!leavesPaid || !order.customerId) return;
  const closing = [payment, ...others].reduce((last, p) =>
    (p.createdAt?.getTime() ?? 0) > (last.createdAt?.getTime() ?? 0) ? p : last,
  );
  if (perItem(closing) || closing.method === "HOUSE") return;
  await takeOffCustomer(
    tx,
    order.tenantId,
    order.customerId,
    new Prisma.Decimal(order.finalAmount),
    1,
  );
}

/** A cancelled sale earns no points. Points already spent stay spent. */
export async function reverseEarnedPoints(
  tx: Tx,
  tenantId: string,
  orderId: string,
) {
  const earned = await tx.loyaltyTransaction.findMany({
    where: { tenantId, orderId, type: LoyaltyTransactionType.EARNED },
    select: { customerId: true, points: true, orderNumber: true },
  });
  for (const e of earned ?? []) {
    await tx.$queryRaw`SELECT id FROM customers WHERE id = ${e.customerId} AND "tenantId" = ${tenantId} FOR UPDATE`;
    const cust = await tx.customer.findFirst({
      where: { id: e.customerId, tenantId },
      select: { loyaltyPoints: true },
    });
    const points = Math.min(cust?.loyaltyPoints ?? 0, e.points);
    if (!cust || points <= 0) continue;
    await tx.customer.updateMany({
      where: { id: e.customerId, tenantId },
      data: { loyaltyPoints: { decrement: points } },
    });
    await tx.loyaltyTransaction.create({
      data: {
        tenantId,
        customerId: e.customerId,
        type: LoyaltyTransactionType.ADJUSTMENT,
        points: -points,
        description: `İptal edilen adisyonun puanı geri alındı: ${points} puan`,
        orderId,
        orderNumber: e.orderNumber,
        balanceBefore: cust.loyaltyPoints,
        balanceAfter: cust.loyaltyPoints - points,
        metadata: { reversal: true },
      },
    });
  }
}

/** A deposit taken off a bill is held for the reservation again. */
export async function releaseDeposit(
  tx: Tx,
  tenantId: string,
  orderId: string,
  idempotencyKey: string | null,
) {
  if (!idempotencyKey?.startsWith("deposit:")) return;
  await tx.reservation.updateMany({
    where: {
      id: idempotencyKey.slice("deposit:".length),
      tenantId,
      depositStatus: "APPLIED",
      depositOrderId: orderId,
    },
    data: {
      depositStatus: "HELD",
      depositAppliedAmount: null,
      depositOrderId: null,
      depositSettledAt: null,
    },
  });
}
