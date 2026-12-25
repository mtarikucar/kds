import { ConflictException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { BranchScope, branchScope } from "../../../common/scoping/branch-scope";
import {
  drawDownBatchesFifo,
  layerQuantity,
} from "../../../common/stock/batch-drawdown";

interface ReturnedLine {
  stockItemId: string;
  quantity: Prisma.Decimal;
  unitCost?: Prisma.Decimal | null;
  notes: string;
  referenceType: "SUPPLIER" | "SUPPLIER_RETURN";
  referenceId: string;
}

/**
 * Take goods that go back to a supplier out of stock. Refuses more than is on
 * the shelf; the FIFO layers follow, so valuation keeps no phantom layer.
 */
export async function takeOutReturned(
  tx: Prisma.TransactionClient,
  scope: BranchScope,
  line: ReturnedLine,
): Promise<void> {
  const taken = await tx.stockItem.updateMany({
    where: {
      id: line.stockItemId,
      ...branchScope(scope),
      currentStock: { gte: line.quantity },
    },
    data: { currentStock: { decrement: line.quantity } },
  });
  if (taken.count === 0) {
    throw new ConflictException({
      code: "RETURN_STOCK_SHORT",
      message: "Insufficient stock to return this item",
    });
  }
  await drawDownBatchesFifo(
    tx,
    {
      stockItemId: line.stockItemId,
      tenantId: scope.tenantId,
      branchId: scope.branchId,
    },
    line.quantity,
  );
  await recordMovement(tx, scope, line, line.quantity.neg());
}

/** Undo takeOutReturned: the goods never left. */
export async function putBackReturned(
  tx: Prisma.TransactionClient,
  scope: BranchScope,
  line: ReturnedLine,
): Promise<void> {
  const item = await tx.stockItem.findFirst({
    where: { id: line.stockItemId, ...branchScope(scope) },
    select: { currentStock: true, costPerUnit: true },
  });
  // Deleted meanwhile: there is no shelf left to put it back on.
  if (!item) return;
  await tx.stockItem.updateMany({
    where: { id: line.stockItemId, ...branchScope(scope) },
    data: { currentStock: { increment: line.quantity } },
  });
  await tx.stockBatch.create({
    data: {
      quantity: layerQuantity(item.currentStock, line.quantity),
      costPerUnit: line.unitCost ?? item.costPerUnit,
      stockItemId: line.stockItemId,
      tenantId: scope.tenantId,
      branchId: scope.branchId,
    },
  });
  await recordMovement(tx, scope, line, line.quantity);
}

const recordMovement = (
  tx: Prisma.TransactionClient,
  scope: BranchScope,
  line: ReturnedLine,
  quantity: Prisma.Decimal,
) =>
  tx.ingredientMovement.create({
    data: {
      type: "SUPPLIER_RETURN",
      quantity,
      costPerUnit: line.unitCost ?? undefined,
      notes: line.notes,
      referenceType: line.referenceType,
      referenceId: line.referenceId,
      stockItemId: line.stockItemId,
      tenantId: scope.tenantId,
      branchId: scope.branchId,
      createdById: scope.userId,
    },
  });
