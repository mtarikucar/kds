import { BadRequestException, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { ErrorCode } from "../../../common/interfaces/error-response.interface";

/**
 * Cari hesap (veresiye) ledger primitives. Every balance change goes through
 * one of these, inside the caller's transaction, so the balance and its
 * ledger row commit or roll back together.
 *
 * The balance is moved with an atomic `increment`, and the credit limit is
 * checked against the row that increment returns, so two concurrent charges
 * cannot both slip under the limit: the second sees the first's balance and
 * throws, rolling its own transaction back.
 */

export type AccountEntryType = "CHARGE" | "COLLECTION" | "REVERSAL";

type Tx = Prisma.TransactionClient;

export interface ChargeArgs {
  tenantId: string;
  branchId: string;
  customerId: string;
  amount: Prisma.Decimal | number | string;
  orderId: string;
  paymentId: string;
  userId?: string | null;
}

/** Put a sale on the customer's account (ACCOUNT-method payment). */
export async function chargeCustomerAccount(tx: Tx, args: ChargeArgs) {
  const amount = new Prisma.Decimal(args.amount);
  if (amount.lte(0)) {
    throw new BadRequestException("Account charge must be positive");
  }
  const exists = await tx.customer.findFirst({
    where: { id: args.customerId, tenantId: args.tenantId },
    select: { id: true },
  });
  if (!exists) throw new NotFoundException("Customer not found");

  const updated = await tx.customer.update({
    where: { id: args.customerId },
    data: { accountBalance: { increment: amount } },
    select: { accountBalance: true, creditLimit: true },
  });
  if (
    updated.creditLimit !== null &&
    new Prisma.Decimal(updated.accountBalance).gt(updated.creditLimit)
  ) {
    const before = new Prisma.Decimal(updated.accountBalance).sub(amount);
    const limit = new Prisma.Decimal(updated.creditLimit);
    throw new BadRequestException({
      statusCode: 400,
      error: "Bad Request",
      errorCode: ErrorCode.CREDIT_LIMIT_EXCEEDED,
      message: `Credit limit exceeded: balance ${before.toFixed(2)} + ${amount.toFixed(2)} > limit ${limit.toFixed(2)}`,
      // Numbers for the localized till message.
      params: {
        balance: before.toFixed(2),
        amount: amount.toFixed(2),
        limit: limit.toFixed(2),
      },
    });
  }
  return tx.customerAccountEntry.create({
    data: {
      tenantId: args.tenantId,
      branchId: args.branchId,
      customerId: args.customerId,
      type: "CHARGE",
      amount,
      balanceAfter: updated.accountBalance,
      orderId: args.orderId,
      paymentId: args.paymentId,
      createdById: args.userId ?? null,
    },
  });
}

/**
 * Take a refunded ACCOUNT payment back off the balance. A no-op when the
 * payment never charged an account (or was already reversed), so callers can
 * run it for every refund without checking the method first.
 */
export async function reverseAccountCharge(
  tx: Tx,
  tenantId: string,
  paymentId: string,
  userId?: string | null,
) {
  const entries = await tx.customerAccountEntry.findMany({
    where: { tenantId, paymentId },
    select: {
      type: true,
      amount: true,
      customerId: true,
      branchId: true,
      orderId: true,
    },
  });
  const charge = entries.find((e) => e.type === "CHARGE");
  if (!charge || entries.some((e) => e.type === "REVERSAL")) return null;

  const updated = await tx.customer.update({
    where: { id: charge.customerId },
    data: { accountBalance: { decrement: charge.amount } },
    select: { accountBalance: true },
  });
  return tx.customerAccountEntry.create({
    data: {
      tenantId,
      branchId: charge.branchId,
      customerId: charge.customerId,
      type: "REVERSAL",
      amount: charge.amount,
      balanceAfter: updated.accountBalance,
      orderId: charge.orderId,
      paymentId,
      createdById: userId ?? null,
      note: "Refund",
    },
  });
}
