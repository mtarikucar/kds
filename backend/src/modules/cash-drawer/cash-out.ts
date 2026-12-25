import { Prisma } from "@prisma/client";
import { BranchScope, branchScope } from "../../common/scoping/branch-scope";

interface CashOutInput {
  amount: Prisma.Decimal | number;
  reason: "EXPENSE" | "SUPPLIER_PAYMENT";
  notes: string;
}

/**
 * Money that left the till for an expense or a supplier. Both are recorded by
 * an ADMIN or MANAGER, the roles that approve drawer movements, so the row is
 * approved on insert.
 */
export async function takeFromTill(
  tx: Prisma.TransactionClient,
  scope: BranchScope,
  input: CashOutInput,
): Promise<string> {
  const row = await tx.cashDrawerMovement.create({
    data: {
      type: "CASH_OUT",
      amount: new Prisma.Decimal(input.amount),
      reason: input.reason,
      notes: input.notes,
      userId: scope.userId,
      tenantId: scope.tenantId,
      branchId: scope.branchId,
      approvalStatus: "APPROVED",
      approvedById: scope.userId,
      approvedAt: new Date(),
    },
    select: { id: true },
  });
  return row.id;
}

/**
 * Has the till been counted since this movement? The count already absorbed
 * the money (the next shift opens with what was really in the drawer), so a
 * later correction must leave the drawer alone.
 */
export async function countedSince(
  tx: Prisma.TransactionClient,
  scope: BranchScope,
  movementId: string,
): Promise<boolean> {
  const movement = await tx.cashDrawerMovement.findFirst({
    where: { id: movementId, ...branchScope(scope) },
    select: { createdAt: true },
  });
  if (!movement) return true;
  const [shift, dayEnd] = await Promise.all([
    tx.cashierSession.findFirst({
      where: {
        ...branchScope(scope),
        status: "CLOSED",
        closedAt: { gte: movement.createdAt },
      },
      select: { id: true },
    }),
    tx.zReport.findFirst({
      where: {
        ...branchScope(scope),
        closingTime: { gte: movement.createdAt },
      },
      select: { id: true },
    }),
  ]);
  return !!shift || !!dayEnd;
}

/** Put the money of a corrected record back, as its own CASH_IN row. */
export async function returnToTill(
  tx: Prisma.TransactionClient,
  scope: BranchScope,
  movementId: string,
): Promise<void> {
  const out = await tx.cashDrawerMovement.findFirst({
    where: { id: movementId, ...branchScope(scope) },
    select: { amount: true, reason: true, notes: true },
  });
  if (!out) return;
  await tx.cashDrawerMovement.create({
    data: {
      type: "CASH_IN",
      amount: out.amount,
      reason: `${out.reason}_REVERSED`,
      notes: out.notes,
      userId: scope.userId,
      tenantId: scope.tenantId,
      branchId: scope.branchId,
      approvalStatus: "APPROVED",
      approvedById: scope.userId,
      approvedAt: new Date(),
    },
  });
}
