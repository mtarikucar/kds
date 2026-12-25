import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../../prisma/prisma.service";
import { BranchScope } from "../../../common/scoping/branch-scope";
import {
  drawDownBatchesFifo,
  layerQuantity,
} from "../../../common/stock/batch-drawdown";

interface CreateTransferInput {
  toBranchId: string;
  notes?: string;
  items: Array<{
    sourceStockItemId: string;
    destStockItemId: string;
    quantity: number;
    unitCost?: number;
  }>;
}

/**
 * Inter-branch stock transfer. Create records a PENDING transfer (from the
 * caller's branch to another); complete atomically moves the stock — decrement
 * each source item, increment the mapped destination item, and write a
 * TRANSFER_OUT / TRANSFER_IN movement on each side, all under Serializable
 * isolation with a claim-first status flip so a concurrent complete can't
 * double-move. Source shortfall aborts (and rolls back) the whole transfer.
 */
@Injectable()
export class StockTransferService {
  constructor(private prisma: PrismaService) {}

  async create(
    scope: BranchScope,
    userId: string,
    dto: CreateTransferInput,
    // Caller's branch allow-list (empty = wildcard ADMIN). A narrowed user may
    // only create transfers INTO branches they're authorized for — otherwise a
    // source-branch manager could later complete the transfer and write stock
    // + an arbitrary self-chosen cost basis into a branch outside their remit.
    allowedBranchIds: string[] = [],
  ) {
    if (dto.toBranchId === scope.branchId) {
      throw new BadRequestException("Cannot transfer to the same branch");
    }
    if (
      allowedBranchIds.length > 0 &&
      !allowedBranchIds.includes(dto.toBranchId)
    ) {
      throw new ForbiddenException(
        "You are not authorized for the destination branch",
      );
    }
    // status:'active' — an archived/suspended branch is unreadable behind
    // BranchGuard, so stock transferred into it would effectively vanish.
    const toBranch = await this.prisma.branch.findFirst({
      where: { id: dto.toBranchId, tenantId: scope.tenantId, status: "active" },
      select: { id: true },
    });
    if (!toBranch) {
      throw new BadRequestException("Destination branch not found");
    }

    // Validate every line's source item is in the caller's branch and the dest
    // item is in the destination branch (fail early; complete() also guards).
    const srcIds = [...new Set(dto.items.map((i) => i.sourceStockItemId))];
    const dstIds = [...new Set(dto.items.map((i) => i.destStockItemId))];
    const [srcOwned, dstOwned] = await Promise.all([
      this.prisma.stockItem.count({
        where: {
          id: { in: srcIds },
          tenantId: scope.tenantId,
          branchId: scope.branchId,
        },
      }),
      this.prisma.stockItem.count({
        where: {
          id: { in: dstIds },
          tenantId: scope.tenantId,
          branchId: dto.toBranchId,
        },
      }),
    ]);
    if (srcOwned !== srcIds.length) {
      throw new BadRequestException(
        "One or more source items are not in your branch",
      );
    }
    if (dstOwned !== dstIds.length) {
      throw new BadRequestException(
        "One or more destination items are not in the destination branch",
      );
    }

    const count = await this.prisma.stockTransfer.count({
      where: { tenantId: scope.tenantId },
    });
    const transferNumber = `TRF-${String(count + 1).padStart(5, "0")}`;

    return this.prisma.stockTransfer.create({
      data: {
        tenantId: scope.tenantId,
        fromBranchId: scope.branchId,
        toBranchId: dto.toBranchId,
        transferNumber,
        notes: dto.notes ?? null,
        createdById: userId,
        items: {
          create: dto.items.map((i) => ({
            sourceStockItemId: i.sourceStockItemId,
            destStockItemId: i.destStockItemId,
            quantity: new Prisma.Decimal(i.quantity),
            unitCost:
              i.unitCost != null ? new Prisma.Decimal(i.unitCost) : null,
          })),
        },
      },
      include: { items: true },
    });
  }

  async complete(scope: BranchScope, transferId: string) {
    return this.prisma.$transaction(
      async (tx) => {
        const claim = await tx.stockTransfer.updateMany({
          where: {
            id: transferId,
            tenantId: scope.tenantId,
            status: "PENDING",
            // Only a branch that is party to the transfer (source or dest) may
            // complete it — otherwise an unrelated branch's manager could move
            // two other branches' stock. Mirrors list()'s scoping.
            OR: [
              { fromBranchId: scope.branchId },
              { toBranchId: scope.branchId },
            ],
          },
          data: { status: "COMPLETED", completedAt: new Date() },
        });
        if (claim.count === 0) {
          throw new BadRequestException("Transfer not found or not pending");
        }
        const transfer = await tx.stockTransfer.findUnique({
          where: { id: transferId },
          include: { items: true },
        });
        if (!transfer) throw new BadRequestException("Transfer not found");

        // The destination may have been archived/suspended AFTER the transfer
        // was created — completing would move stock into a branch BranchGuard
        // makes unreadable (it would vanish operationally). Abort instead.
        const destBranch = await tx.branch.findFirst({
          where: {
            id: transfer.toBranchId,
            tenantId: scope.tenantId,
            status: "active",
          },
          select: { id: true },
        });
        if (!destBranch) {
          throw new BadRequestException("Destination branch is not active");
        }

        for (const item of transfer.items) {
          const dec = await tx.stockItem.updateMany({
            where: {
              id: item.sourceStockItemId,
              tenantId: scope.tenantId,
              branchId: transfer.fromBranchId,
              currentStock: { gte: item.quantity as any },
            },
            data: { currentStock: { decrement: item.quantity as any } },
          });
          if (dec.count === 0) {
            throw new ConflictException(
              "Insufficient stock at source for a transfer item",
            );
          }
          // Draw the source FIFO batch ledger down too (transfer-out is a
          // physical stock-out) so the source branch's batch valuation stays
          // in sync with currentStock.
          await drawDownBatchesFifo(
            tx,
            {
              stockItemId: item.sourceStockItemId,
              tenantId: scope.tenantId,
              branchId: transfer.fromBranchId,
            },
            new Prisma.Decimal(item.quantity),
          );
          // Load the destination item first so we can carry the transfer cost
          // onto its cost basis (a bare increment left dest COGS at 0/stale).
          const destItem = await tx.stockItem.findFirst({
            where: {
              id: item.destStockItemId,
              tenantId: scope.tenantId,
              branchId: transfer.toBranchId,
            },
            select: { id: true, currentStock: true, costPerUnit: true },
          });
          // If the destination item isn't in toBranch the source would be
          // decremented and the stock would vanish — abort (rolls back) instead.
          if (!destItem) {
            throw new BadRequestException(
              "Destination stock item not found in the destination branch",
            );
          }
          const qtyDec = new Prisma.Decimal(item.quantity);
          const destData: Record<string, any> = {
            currentStock: { increment: qtyDec as any },
          };
          // Cost carried on the transfer line, or the dest item's current cost
          // when the line omitted it — so a batch layer ALWAYS exists for the
          // incremented units (Σ dest batch stays == dest currentStock).
          const batchCost =
            item.unitCost != null
              ? new Prisma.Decimal(item.unitCost)
              : new Prisma.Decimal(destItem.costPerUnit);
          if (item.unitCost != null) {
            // Weighted-average the incoming cost into the dest moving-average.
            // Clamp negative on-hand to 0 (allowNegativeStock) so the weighted
            // average can't skew outside [existingCost, unitCost] — mirrors the
            // receive() fix (v2.8.94).
            const existing = Prisma.Decimal.max(
              new Prisma.Decimal(destItem.currentStock),
              0,
            );
            const existingCost = new Prisma.Decimal(destItem.costPerUnit);
            const total = existing.add(qtyDec);
            destData.costPerUnit = (
              total.gt(0)
                ? existing
                    .mul(existingCost)
                    .add(qtyDec.mul(batchCost))
                    .div(total)
                : batchCost
            ) as any;
          }
          await tx.stockBatch.create({
            data: {
              quantity: layerQuantity(destItem.currentStock, qtyDec),
              costPerUnit: batchCost as any,
              stockItemId: item.destStockItemId,
              tenantId: scope.tenantId,
              branchId: transfer.toBranchId,
            },
          });
          await tx.stockItem.updateMany({
            where: {
              id: item.destStockItemId,
              tenantId: scope.tenantId,
              branchId: transfer.toBranchId,
            },
            data: destData,
          });
          await tx.ingredientMovement.create({
            data: {
              type: "TRANSFER_OUT",
              quantity: new Prisma.Decimal(item.quantity).neg() as any,
              costPerUnit: item.unitCost ?? undefined,
              notes: `Transfer ${transfer.transferNumber}`,
              referenceType: "STOCK_TRANSFER",
              referenceId: transfer.id,
              stockItemId: item.sourceStockItemId,
              tenantId: scope.tenantId,
              branchId: transfer.fromBranchId,
              createdById: scope.userId,
            },
          });
          await tx.ingredientMovement.create({
            data: {
              type: "TRANSFER_IN",
              quantity: item.quantity as any,
              costPerUnit: item.unitCost ?? undefined,
              notes: `Transfer ${transfer.transferNumber}`,
              referenceType: "STOCK_TRANSFER",
              referenceId: transfer.id,
              stockItemId: item.destStockItemId,
              tenantId: scope.tenantId,
              branchId: transfer.toBranchId,
              createdById: scope.userId,
            },
          });
        }
        return tx.stockTransfer.findUnique({
          where: { id: transferId },
          include: { items: true },
        });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }

  async cancel(scope: BranchScope, transferId: string) {
    const claim = await this.prisma.stockTransfer.updateMany({
      where: {
        id: transferId,
        tenantId: scope.tenantId,
        status: "PENDING",
        // Only a party branch (source or dest) may cancel.
        OR: [{ fromBranchId: scope.branchId }, { toBranchId: scope.branchId }],
      },
      data: { status: "CANCELLED" },
    });
    if (claim.count === 0) {
      throw new BadRequestException("Transfer not found or not pending");
    }
    return { id: transferId, status: "CANCELLED" };
  }

  async list(scope: BranchScope) {
    const transfers = await this.prisma.stockTransfer.findMany({
      where: {
        tenantId: scope.tenantId,
        OR: [{ fromBranchId: scope.branchId }, { toBranchId: scope.branchId }],
      },
      include: { items: true },
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    const notes = await this.prisma.despatchNote.findMany({
      where: {
        tenantId: scope.tenantId,
        transferId: { in: transfers.map((t) => t.id) },
      },
      select: {
        transferId: true,
        documentNumber: true,
        externalStatus: true,
        syncError: true,
      },
    });
    return transfers.map((t) => ({
      ...t,
      despatchNote: notes.find((n) => n.transferId === t.id) ?? null,
    }));
  }
}
