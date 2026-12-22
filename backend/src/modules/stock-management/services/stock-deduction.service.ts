import {
  BadRequestException,
  Injectable,
  Logger,
  ConflictException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../../prisma/prisma.service";
import { IngredientMovementType } from "../../../common/constants/stock-management.enum";
import { StockSettingsService } from "./stock-settings.service";

type Tx = Prisma.TransactionClient;

const STATUS_ORDER = ["PENDING", "PREPARING", "READY", "SERVED", "PAID"];

/**
 * Whether an order at `status` is at or past the deduction point. "At or
 * past", because a quick sale can go straight from PENDING to PAID and never
 * pass through PREPARING.
 */
function hasReachedStatus(status: string | undefined, point: string): boolean {
  const at = STATUS_ORDER.indexOf(status ?? "");
  const from = STATUS_ORDER.indexOf(point);
  return from < 0 ? status === point : at >= from;
}

interface Deduction {
  stockItemId: string;
  quantity: Prisma.Decimal;
  stockItemName: string;
}

/** What an order still holds of one stock item. */
interface HeldStock {
  stockItemId: string;
  branchId: string;
  quantity: Prisma.Decimal;
  costPerUnit: Prisma.Decimal | null;
  notes: string | null;
}

@Injectable()
export class StockDeductionService {
  private readonly logger = new Logger(StockDeductionService.name);

  constructor(
    private prisma: PrismaService,
    private stockSettings: StockSettingsService,
  ) {}

  /**
   * Deduct recipe ingredients for an order. Idempotent: relies on the
   * `order.stockDeducted` flag to guarantee we never double-deduct even
   * if the trigger fires multiple times. Concurrency-safe via a
   * conditional UPDATE (no TOCTOU between the "enough stock" check and
   * the write).
   */
  async deductForOrder(
    orderId: string,
    tenantId: string,
    currentStatus?: string,
    userId?: string,
  ) {
    const settings = await this.stockSettings.get(tenantId);
    if (!settings.enableAutoDeduction) return;
    if (
      settings.deductOnStatus &&
      !hasReachedStatus(currentStatus, settings.deductOnStatus)
    ) {
      return;
    }

    const order = await this.loadOrderRecipes(this.prisma, orderId, tenantId);
    if (!order) return;
    // Idempotency: flip is done inside the transaction (updateMany with
    // stockDeducted=false as the where), so two concurrent deduction
    // triggers cannot both win the race.
    if (order.stockDeducted) {
      this.logger.debug(`Order ${order.orderNumber} already deducted`);
      return;
    }

    const deductions = this.buildDeductions(order);
    if (deductions.length === 0) return;

    return this.prisma.$transaction(
      async (tx) => {
        // Claim the idempotency slot atomically. Only one concurrent
        // caller can observe stockDeducted=false and flip it true; any
        // other loser exits cleanly.
        const claim = await tx.order.updateMany({
          where: { id: orderId, tenantId, stockDeducted: false },
          data: { stockDeducted: true },
        });
        if (claim.count === 0) return { deductions: [], lowStockAlerts: [] };

        const lowStockAlerts: string[] = [];
        for (const deduction of deductions) {
          await this.applyDeduction(
            tx,
            tenantId,
            order.branchId,
            order.orderNumber,
            orderId,
            deduction,
            settings.allowNegativeStock,
            userId,
            lowStockAlerts,
          );
        }

        this.logger.log(
          `Deducted ingredients for order ${order.orderNumber}: ${deductions.length} items`,
        );
        return { deductions, lowStockAlerts };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }

  private async loadOrderRecipes(
    db: PrismaService | Tx,
    orderId: string,
    tenantId: string,
  ) {
    // v3 branch-scope: a product carries one recipe PER BRANCH
    // (@@unique([productId, branchId])). Prisma can't reference order.branchId
    // from inside the same query, so pre-read it cheaply and filter the
    // recipe include — otherwise an N-branch tenant hydrates N full BOM trees
    // per order item and buildDeductions discards N−1 of them. The tree only
    // needs stockItem.name here (applyDeduction re-reads rows inside the tx),
    // so hydrate a slim select, not full StockItem rows.
    const orderHead = await db.order.findFirst({
      where: { id: orderId, tenantId },
      select: { branchId: true },
    });
    if (!orderHead) return null;
    const slimStockItem = { select: { id: true, name: true } };
    return db.order.findFirst({
      where: { id: orderId, tenantId },
      include: {
        orderItems: {
          include: {
            product: {
              include: {
                recipes: {
                  where: { branchId: orderHead.branchId },
                  include: {
                    ingredients: { include: { stockItem: slimStockItem } },
                    // Nested BOM: one level of sub-recipe (prep) with its own
                    // stock ingredients, expanded at deduction time.
                    components: {
                      include: {
                        subRecipe: {
                          include: {
                            ingredients: {
                              include: { stockItem: slimStockItem },
                            },
                            // Second BOM level (prep → sub-prep → dish).
                            components: {
                              include: {
                                subRecipe: {
                                  include: {
                                    ingredients: {
                                      include: { stockItem: slimStockItem },
                                    },
                                  },
                                },
                              },
                            },
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    });
  }

  private buildDeductions(order: any): Deduction[] {
    const acc = new Map<string, Deduction>();
    for (const orderItem of order.orderItems) {
      // v3 branch-scope: products may carry one recipe per branch, so pick
      // the recipe belonging to THIS order's branch. Deducting from another
      // branch's recipe would draw down the wrong branch's stock.
      const recipe = (orderItem.product?.recipes ?? []).find(
        (r: any) => r.branchId === order.branchId,
      );
      if (!recipe) continue;
      // Produce orderItem.quantity servings of this recipe; expandRecipe walks
      // the direct ingredients and any nested sub-recipes.
      // A weighed product's recipe is written per kilo.
      const servings = new Prisma.Decimal(orderItem.quantity).mul(
        orderItem.weightGrams
          ? new Prisma.Decimal(orderItem.weightGrams).div(1000)
          : 1,
      );
      this.expandRecipe(recipe, servings, acc, 0);
    }
    return [...acc.values()];
  }

  /**
   * Accumulate the base-unit stock draw for producing `servings` output units
   * of `recipe`. Direct ingredients scale by servings ÷ yield; a sub-recipe
   * component recurses, needing (component qty × factor × scale) of the
   * sub-recipe's output. Recipe-unit conversionFactor applies at every level;
   * null/≤0 factor = 1:1 (existing recipes unaffected). Depth-capped so a
   * cyclic sub-recipe definition can't recurse forever.
   */
  private expandRecipe(
    recipe: any,
    servings: Prisma.Decimal,
    acc: Map<string, Deduction>,
    depth: number,
  ) {
    if (!recipe || depth > 6) return;
    const yieldVal = new Prisma.Decimal(recipe.yield || 1);
    const scale = servings.div(yieldVal);
    const factorOf = (v: any) =>
      v != null && new Prisma.Decimal(v).gt(0)
        ? new Prisma.Decimal(v)
        : new Prisma.Decimal(1);

    for (const ingredient of recipe.ingredients ?? []) {
      const needed = new Prisma.Decimal(ingredient.quantity)
        .mul(factorOf(ingredient.conversionFactor))
        .mul(scale);
      const existing = acc.get(ingredient.stockItemId);
      if (existing) {
        existing.quantity = existing.quantity.add(needed);
      } else {
        acc.set(ingredient.stockItemId, {
          stockItemId: ingredient.stockItemId,
          quantity: needed,
          stockItemName: ingredient.stockItem?.name,
        });
      }
    }

    for (const comp of recipe.components ?? []) {
      const subServings = new Prisma.Decimal(comp.quantity)
        .mul(factorOf(comp.conversionFactor))
        .mul(scale);
      this.expandRecipe(comp.subRecipe, subServings, acc, depth + 1);
    }
  }

  private async applyDeduction(
    tx: Tx,
    tenantId: string,
    branchId: string,
    orderNumber: string,
    orderId: string,
    deduction: Deduction,
    allowNegativeStock: boolean,
    userId: string | undefined,
    lowStockAlerts: string[],
  ) {
    const stockItem = await tx.stockItem.findFirst({
      where: { id: deduction.stockItemId, tenantId },
    });
    if (!stockItem) return;

    // FIFO batch drawdown — a COST sub-ledger only. The authoritative on-hand
    // total (stockItem.currentStock) is decremented by the FULL quantity below
    // regardless of batches; this loop exists purely to compute the
    // weighted-average cost of the units actually shipped (oldest batches
    // first). Deployments without batches simply skip it and fall back to
    // stockItem.costPerUnit.
    let remaining = deduction.quantity;
    //
    // v2.8.93 — explicit `nulls: 'last'` on expiryDate. Without it, the
    // sort order for NULL expiry depends on the underlying DB's ASC
    // default (PostgreSQL: NULLS LAST; MySQL/SQLite: NULLS FIRST). For
    // FIFO we always want batches WITH expiry (perishables) consumed
    // first by oldest expiry, and non-perishable / unknown-expiry
    // batches drawn down last. Pin the intent regardless of DB.
    const batches = await tx.stockBatch.findMany({
      where: {
        stockItemId: deduction.stockItemId,
        tenantId,
        quantity: { gt: 0 },
      },
      orderBy: [
        { expiryDate: { sort: "asc", nulls: "last" } },
        { receivedAt: "asc" },
      ],
    });
    // v2.8.93 — track batch-level cost during consumption so the
    // ingredient movement records the WEIGHTED-AVERAGE cost of the
    // batches actually drawn down, not the stockItem.costPerUnit
    // snapshot (which is the rolling average across all receipts and
    // can drift from the cost of the units actually shipped). When no
    // batches exist (legacy deployments) we fall back to the
    // stockItem-level cost below.
    let consumedFromBatches = new Prisma.Decimal(0);
    let weightedCostAccumulator = new Prisma.Decimal(0);
    for (const batch of batches) {
      if (remaining.lte(0)) break;
      const fromBatch = Prisma.Decimal.min(remaining, batch.quantity);
      const updated = await tx.stockBatch.updateMany({
        where: { id: batch.id, quantity: { gte: fromBatch } },
        data: { quantity: { decrement: fromBatch as any } },
      });
      if (updated.count === 0) continue; // lost a race with another deduction
      remaining = remaining.sub(fromBatch);
      consumedFromBatches = consumedFromBatches.add(fromBatch);
      if (batch.costPerUnit != null) {
        weightedCostAccumulator = weightedCostAccumulator.add(
          new Prisma.Decimal(batch.costPerUnit).mul(fromBatch),
        );
      }
    }

    // Prefer batch-weighted cost when any batches were consumed and at
    // least one carried a costPerUnit. Otherwise fall back to the
    // stockItem-level rolling cost.
    const finalCost =
      consumedFromBatches.gt(0) && weightedCostAccumulator.gt(0)
        ? weightedCostAccumulator.div(consumedFromBatches)
        : (stockItem.costPerUnit ?? null);

    // currentStock is the AUTHORITATIVE on-hand total and already INCLUDES
    // batch quantities: purchase-orders.receive() increments currentStock by
    // the received qty AND creates a StockBatch of the same qty; waste-logs
    // decrements currentStock by the FULL waste qty and draws batches down only
    // for costing. So the on-hand decrement must be the FULL deduction
    // quantity, NOT the post-batch leftover. Decrementing only the leftover (the
    // old behaviour) left currentStock inflated on every batch-covered sale,
    // which silently corrupted the ledger, defeated the oversell guard, and
    // suppressed low-stock alerts. Conditional UPDATE: when
    // allowNegativeStock=false we require currentStock >= quantity, so a
    // `count: 0` (guard failure) is the race-free "insufficient stock" signal.
    const qty = deduction.quantity;
    const update = allowNegativeStock
      ? await tx.stockItem.updateMany({
          where: { id: deduction.stockItemId, tenantId },
          data: { currentStock: { decrement: qty as any } },
        })
      : await tx.stockItem.updateMany({
          where: {
            id: deduction.stockItemId,
            tenantId,
            currentStock: { gte: qty as any },
          },
          data: { currentStock: { decrement: qty as any } },
        });
    if (update.count === 0) {
      throw new ConflictException(
        `Insufficient stock for ${deduction.stockItemName}`,
      );
    }

    const totalDeducted = deduction.quantity;
    // v2.8.94 — surface the negative-stock state when allowNegativeStock=true
    // permits a decrement past zero. Pre-fix this branch logged nothing and
    // wrote no audit hint on the IngredientMovement, so an inventory
    // discrepancy (cycle-count miss, supplier short-ship, theft) sat silent
    // until someone visually scanned the stock list and noticed a negative
    // currentStock. Now we re-read post-decrement once and, if negative,
    // tag the movement notes and emit a warn log; the cost-recalc on the
    // next PO receive (purchase-orders.service) reads the same flag to
    // clamp its weighted-average math.
    const refreshed = await tx.stockItem.findFirst({
      where: { id: deduction.stockItemId, tenantId },
    });
    const wentNegative =
      !!refreshed && new Prisma.Decimal(refreshed.currentStock).lt(0);
    const movementNotes = wentNegative
      ? `Order ${orderNumber} ⚠ NEGATIVE_STOCK currentStock=${refreshed!.currentStock}`
      : `Order ${orderNumber}`;
    if (wentNegative) {
      this.logger.warn(
        `Negative stock after deduction tenant=${tenantId} stockItem=${deduction.stockItemId} (${deduction.stockItemName}) newStock=${refreshed!.currentStock} order=${orderNumber}`,
      );
    }
    await tx.ingredientMovement.create({
      data: {
        type: IngredientMovementType.ORDER_DEDUCTION,
        quantity: totalDeducted.neg() as any,
        costPerUnit: finalCost ?? undefined,
        notes: movementNotes,
        referenceType: "ORDER",
        referenceId: orderId,
        stockItemId: deduction.stockItemId,
        tenantId,
        branchId,
        createdById: userId,
      },
    });
    if (
      refreshed &&
      new Prisma.Decimal(refreshed.currentStock).lte(refreshed.minStock)
    ) {
      lowStockAlerts.push(deduction.stockItemName);
    }
  }

  /**
   * After an edit: move only the difference between what the bill needs now
   * and what this order already drew. An order that has not deducted yet goes
   * through the normal path.
   */
  async syncForOrder(orderId: string, tenantId: string, userId?: string) {
    const head = await this.prisma.order.findFirst({
      where: { id: orderId, tenantId },
      select: { status: true, stockDeducted: true },
    });
    if (!head) return;
    if (!head.stockDeducted) {
      return this.deductForOrder(orderId, tenantId, head.status, userId);
    }
    const settings = await this.stockSettings.get(tenantId);
    return this.settle(orderId, tenantId, async (tx, held) => {
      const order = await this.loadOrderRecipes(tx, orderId, tenantId);
      if (!order || !order.stockDeducted) return;
      const lowStockAlerts: string[] = [];
      const needed = new Map(
        this.buildDeductions(order).map((d) => [d.stockItemId, d]),
      );
      const ids = [...new Set([...needed.keys(), ...held.keys()])].sort();
      for (const stockItemId of ids) {
        const delta = (
          needed.get(stockItemId)?.quantity ?? new Prisma.Decimal(0)
        )
          .toDecimalPlaces(3)
          .sub(held.get(stockItemId)?.quantity ?? 0);
        if (delta.gt(0)) {
          await this.applyDeduction(
            tx,
            tenantId,
            order.branchId,
            order.orderNumber,
            orderId,
            { ...needed.get(stockItemId)!, quantity: delta },
            settings.allowNegativeStock,
            userId,
            lowStockAlerts,
          );
        } else if (delta.lt(0)) {
          await this.creditBack(
            tx,
            tenantId,
            orderId,
            held.get(stockItemId)!,
            delta.abs(),
            `Order ${order.orderNumber} edited`,
            userId,
          );
        }
      }
      return { deductions: [], lowStockAlerts };
    });
  }

  /**
   * Reverse a prior deduction (cancellation / refund). Idempotent: works on
   * what the order still holds (deductions minus credits), so a repeated call,
   * or an order re-opened and cancelled again, never inflates stock.
   */
  async reverseForOrder(orderId: string, tenantId: string, userId?: string) {
    await this.settle(orderId, tenantId, async (tx, held) => {
      for (const entry of held.values()) {
        if (entry.quantity.lte(0)) continue;
        await this.creditBack(
          tx,
          tenantId,
          orderId,
          entry,
          entry.quantity,
          `Reversal: order cancellation (${entry.notes ?? ""})`.trim(),
          userId,
        );
      }
      // Allow a future deduction (a cancelled order can not come back, but a
      // refunded one can be re-opened).
      await tx.order.updateMany({
        where: { id: orderId, tenantId },
        data: { stockDeducted: false },
      });
    });
  }

  /**
   * Run `work` with the net quantity this order holds per stock item, read
   * inside a serializable transaction so two concurrent runs can not both act
   * on the same balance. A serialization conflict is retried.
   */
  private async settle<T>(
    orderId: string,
    tenantId: string,
    work: (tx: Tx, held: Map<string, HeldStock>) => Promise<T>,
  ): Promise<T> {
    for (let attempt = 1; ; attempt++) {
      try {
        return await this.prisma.$transaction(
          async (tx) => {
            const movements = await tx.ingredientMovement.findMany({
              where: {
                tenantId,
                type: {
                  in: [
                    IngredientMovementType.ORDER_DEDUCTION,
                    IngredientMovementType.ORDER_REVERSAL,
                  ],
                },
                referenceId: orderId,
              },
            });
            const held = new Map<string, HeldStock>();
            for (const m of movements) {
              const entry = held.get(m.stockItemId) ?? {
                stockItemId: m.stockItemId,
                branchId: m.branchId,
                quantity: new Prisma.Decimal(0),
                costPerUnit: null,
                notes: null,
              };
              entry.quantity = entry.quantity.sub(m.quantity);
              if (m.type === IngredientMovementType.ORDER_DEDUCTION) {
                entry.costPerUnit = m.costPerUnit ?? entry.costPerUnit;
                entry.notes = m.notes ?? entry.notes;
              }
              held.set(m.stockItemId, entry);
            }
            return work(tx, held);
          },
          { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
        );
      } catch (error: any) {
        if (error?.code !== "P2034" || attempt >= 4) throw error;
      }
    }
  }

  /** Give `quantity` of one stock item back to the shelf and its cost layer. */
  private async creditBack(
    tx: Tx,
    tenantId: string,
    orderId: string,
    held: HeldStock,
    quantity: Prisma.Decimal,
    notes: string,
    userId?: string,
  ) {
    const stockItem = await tx.stockItem.findFirst({
      where: { id: held.stockItemId, tenantId },
    });
    if (!stockItem) return;

    // currentStock is the authoritative on-hand total; deductions take the
    // full quantity off it, so the full quantity goes back.
    await tx.stockItem.updateMany({
      where: { id: held.stockItemId, tenantId },
      data: { currentStock: { increment: quantity } },
    });

    // Restore the FIFO cost layer too. The consumed batches are not recorded
    // on the movement, so one layer is re-created at the recorded cost,
    // clamped to the headroom (currentStock − Σ batch.qty): an oversell only
    // drew batches down to 0, and restoring more would mint phantom units.
    // Known limitation: the restored layer carries no expiry date.
    const batchAgg = await tx.stockBatch.aggregate({
      where: {
        stockItemId: held.stockItemId,
        tenantId,
        branchId: held.branchId,
        quantity: { gt: 0 },
      },
      _sum: { quantity: true },
    });
    const headroom = new Prisma.Decimal(stockItem.currentStock)
      .add(quantity)
      .sub(new Prisma.Decimal(batchAgg._sum.quantity ?? 0));
    const restoreQty = Prisma.Decimal.min(
      quantity,
      Prisma.Decimal.max(headroom, new Prisma.Decimal(0)),
    );
    if (restoreQty.gt(0)) {
      await tx.stockBatch.create({
        data: {
          quantity: restoreQty,
          costPerUnit: new Prisma.Decimal(
            held.costPerUnit ?? stockItem.costPerUnit ?? 0,
          ),
          stockItemId: held.stockItemId,
          tenantId,
          branchId: held.branchId,
        },
      });
    }

    await tx.ingredientMovement.create({
      data: {
        type: IngredientMovementType.ORDER_REVERSAL,
        quantity,
        costPerUnit: held.costPerUnit ?? undefined,
        notes,
        referenceType: "ORDER_REVERSAL",
        referenceId: orderId,
        stockItemId: held.stockItemId,
        tenantId,
        branchId: held.branchId,
        createdById: userId,
      },
    });
  }
}
