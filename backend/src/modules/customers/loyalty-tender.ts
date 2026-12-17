import { BadRequestException, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { LOYALTY_CONFIG, LoyaltyTransactionType } from "./loyalty.service";

/**
 * Puanla ödeme: a LOYALTY-method payment spends the customer's points as
 * money. Both primitives run inside the caller's payment transaction so the
 * points and the payment commit or roll back together.
 */

type Tx = Prisma.TransactionClient;

/** Points needed to pay `amount` (currencyPerPoint is 0.10 → 10 points per lira). */
export function pointsForAmount(
  amount: Prisma.Decimal | number | string,
): number {
  const dec = new Prisma.Decimal(amount);
  const points = dec.div(LOYALTY_CONFIG.currencyPerPoint);
  if (!points.isInteger()) {
    throw new BadRequestException(
      `Puanla ödeme tutarı ${LOYALTY_CONFIG.currencyPerPoint.toString()} katı olmalı`,
    );
  }
  return points.toNumber();
}

/** Deduct the points for a LOYALTY payment; fails when the balance is short. */
export async function spendLoyaltyPoints(
  tx: Tx,
  args: {
    tenantId: string;
    customerId: string;
    amount: Prisma.Decimal | number | string;
    orderId: string;
    orderNumber?: string | null;
    paymentId: string;
  },
) {
  const points = pointsForAmount(args.amount);
  if (points <= 0) throw new BadRequestException("Puan tutarı pozitif olmalı");
  const customer = await tx.customer.findFirst({
    where: { id: args.customerId, tenantId: args.tenantId },
    select: { loyaltyPoints: true },
  });
  if (!customer) throw new NotFoundException("Customer not found");
  // Conditional decrement: a concurrent spend that drained the balance
  // makes count 0 here and rolls this payment back.
  const res = await tx.customer.updateMany({
    where: {
      id: args.customerId,
      tenantId: args.tenantId,
      loyaltyPoints: { gte: points },
    },
    data: { loyaltyPoints: { decrement: points } },
  });
  if (res.count === 0) {
    throw new BadRequestException(
      `Yetersiz puan: ${points} puan gerekiyor, müşterinin ${customer.loyaltyPoints} puanı var`,
    );
  }
  await tx.loyaltyTransaction.create({
    data: {
      tenantId: args.tenantId,
      customerId: args.customerId,
      type: LoyaltyTransactionType.REDEEMED,
      points: -points,
      description: `Puanla ödeme: ${points} puan = ${new Prisma.Decimal(args.amount).toFixed(2)}`,
      orderId: args.orderId,
      orderNumber: args.orderNumber ?? undefined,
      orderAmount: new Prisma.Decimal(args.amount),
      balanceBefore: customer.loyaltyPoints,
      balanceAfter: customer.loyaltyPoints - points,
      metadata: { paymentId: args.paymentId },
    },
  });
  return { points };
}

/** Give the points of a refunded LOYALTY payment back. */
export async function refundLoyaltyPoints(
  tx: Tx,
  args: {
    tenantId: string;
    customerId: string;
    amount: Prisma.Decimal | number | string;
    orderId: string;
    paymentId: string;
  },
) {
  const points = pointsForAmount(args.amount);
  const customer = await tx.customer.findFirst({
    where: { id: args.customerId, tenantId: args.tenantId },
    select: { loyaltyPoints: true },
  });
  if (!customer || points <= 0) return;
  await tx.customer.updateMany({
    where: { id: args.customerId, tenantId: args.tenantId },
    data: { loyaltyPoints: { increment: points } },
  });
  await tx.loyaltyTransaction.create({
    data: {
      tenantId: args.tenantId,
      customerId: args.customerId,
      type: LoyaltyTransactionType.ADJUSTMENT,
      points,
      description: `Puanla ödeme iadesi: ${points} puan`,
      orderId: args.orderId,
      balanceBefore: customer.loyaltyPoints,
      balanceAfter: customer.loyaltyPoints + points,
      metadata: { paymentId: args.paymentId, refund: true },
    },
  });
}
