import { StockDeductionService } from './stock-deduction.service';
import { mockPrismaClient, MockPrismaClient } from '../../../common/test/prisma-mock.service';
import { IngredientMovementType } from '../../../common/constants/stock-management.enum';

/**
 * Iter-32 regression: the idempotency-check Set for reverseForOrder
 * MUST be read inside the Serializable transaction. The earlier
 * implementation built the Set from a query outside the txn, so two
 * concurrent reverseForOrder calls (cancel + refund firing together —
 * the documented case Serializable was chosen for) both saw an empty
 * Set and both re-created reversal movements → stock double-credited.
 *
 * The test pins this by asserting the existingReversals query is
 * issued on the txn client passed into the $transaction callback,
 * not on the bare prisma client.
 */
describe('StockDeductionService.reverseForOrder (iter-32)', () => {
  let prisma: MockPrismaClient;
  let svc: StockDeductionService;

  beforeEach(() => {
    prisma = mockPrismaClient();
    const settings: any = { get: jest.fn().mockResolvedValue({ enableAutoDeduction: true }) };
    svc = new StockDeductionService(prisma as any, settings);
  });

  it('reads existingReversals on the txn client, not the bare prisma client', async () => {
    // One prior ORDER_DEDUCTION movement that needs reversing.
    const movements: any[] = [
      {
        type: IngredientMovementType.ORDER_DEDUCTION,
        id: 'm-1',
        stockItemId: 'stock-1',
        quantity: '-5' as any,
        tenantId: 't1',
        notes: 'Order ORD-1',
      },
    ];

    // Capture which client the $transaction callback uses.
    const txMock: any = {
      ingredientMovement: {
        findMany: jest.fn().mockResolvedValue(movements), // no prior reversals
        create: jest.fn().mockResolvedValue({}),
      },
      stockItem: {
        findFirst: jest.fn().mockResolvedValue({ id: 'stock-1', tenantId: 't1', currentStock: 0 }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      stockBatch: {
        aggregate: jest.fn().mockResolvedValue({ _sum: { quantity: 0 } }),
        create: jest.fn().mockResolvedValue({}),
      },
      order: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    (prisma.$transaction as any).mockImplementation(async (cb: any) => cb(txMock));

    await svc.reverseForOrder('order-1', 't1', 'user-1');

    // Load-bearing assertion: existingReversals must be queried on the
    // txn client. If a future refactor moves this query back to the
    // bare prisma client, the txMock's findMany call count stays 0
    // and the test fails.
    expect(txMock.ingredientMovement.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          tenantId: 't1',
          type: {
            in: [
              IngredientMovementType.ORDER_DEDUCTION,
              IngredientMovementType.ORDER_REVERSAL,
            ],
          },
          referenceId: 'order-1',
        }),
      }),
    );

    // A reversal movement gets created (because the in-txn check
    // returned empty).
    expect(txMock.ingredientMovement.create).toHaveBeenCalled();
    // ...and the FIFO cost layer is restored alongside currentStock, so a
    // deduct+reverse nets to zero on the batch ledger too (pass-5 residual).
    expect(txMock.stockBatch.create).toHaveBeenCalled();
  });

  it('clamps the restored batch layer to the currentStock headroom (oversell reversal mints no phantom units)', async () => {
    // allowNegativeStock oversell: batches only covered 3 of a 15-unit deduct
    // (currentStock went to -12, batches to 0). Reversing the order restores
    // currentStock to 3 — the recreated batch layer must be 3, NOT the full 15,
    // or Σ(batch.qty) would exceed currentStock by 12 phantom units.
    const movements: any[] = [
      {
        type: IngredientMovementType.ORDER_DEDUCTION,
        id: 'm-2',
        stockItemId: 'stock-1',
        quantity: '-15' as any,
        costPerUnit: '2' as any,
        tenantId: 't1',
        branchId: 'b1',
        notes: 'Order ORD-2',
      },
    ];
    const txMock: any = {
      ingredientMovement: {
        findMany: jest.fn().mockResolvedValue(movements),
        create: jest.fn().mockResolvedValue({}),
      },
      stockItem: {
        findFirst: jest.fn().mockResolvedValue({ id: 'stock-1', tenantId: 't1', currentStock: -12 }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      stockBatch: {
        aggregate: jest.fn().mockResolvedValue({ _sum: { quantity: 0 } }),
        create: jest.fn().mockResolvedValue({}),
      },
      order: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    };
    (prisma.$transaction as any).mockImplementation(async (cb: any) => cb(txMock));

    await svc.reverseForOrder('order-2', 't1', 'user-1');

    // newStock = -12 + 15 = 3; batch sum = 0 → headroom 3 → restore exactly 3.
    const batchArg = txMock.stockBatch.create.mock.calls[0][0].data;
    expect(batchArg.quantity.toString()).toBe('3');
  });

  it('skips reversal when the in-txn check finds an existing ORDER_REVERSAL for the stockItem', async () => {
    const movements: any[] = [
      {
        type: IngredientMovementType.ORDER_DEDUCTION,
        id: 'm-1',
        stockItemId: 'stock-1',
        quantity: '-5' as any,
        tenantId: 't1',
        notes: 'Order ORD-1',
      },
    ];

    const txMock: any = {
      ingredientMovement: {
        // The order's 5 units were already given back → nothing is held.
        findMany: jest.fn().mockResolvedValue([
          ...movements,
          {
            type: IngredientMovementType.ORDER_REVERSAL,
            stockItemId: 'stock-1',
            quantity: '5',
          },
        ]),
        create: jest.fn().mockResolvedValue({}),
      },
      stockItem: { findFirst: jest.fn(), updateMany: jest.fn() },
      order: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    };
    (prisma.$transaction as any).mockImplementation(async (cb: any) => cb(txMock));

    await svc.reverseForOrder('order-1', 't1', 'user-1');

    // No new reversal movement created — idempotency held.
    expect(txMock.ingredientMovement.create).not.toHaveBeenCalled();
    expect(txMock.stockItem.updateMany).not.toHaveBeenCalled();
  });
});

/**
 * v3 branch-isolation FOUNDATION: a product carries one recipe PER BRANCH
 * (@@unique([productId, branchId])), so the Product.recipe relation became
 * one-to-many (Product.recipes). buildDeductions must select the recipe
 * belonging to THIS order's branch — deducting from another branch's recipe
 * would draw down the wrong branch's stock.
 */
describe('StockDeductionService.deductForOrder (v3 per-branch recipe selection)', () => {
  let prisma: MockPrismaClient;
  let svc: StockDeductionService;

  beforeEach(() => {
    prisma = mockPrismaClient();
    const settings: any = {
      get: jest.fn().mockResolvedValue({
        enableAutoDeduction: true,
        deductOnStatus: null,
        allowNegativeStock: true,
      }),
    };
    svc = new StockDeductionService(prisma as any, settings);
  });

  it('deducts ONLY the ingredients of the recipe matching the order branch', async () => {
    // Product p1 has two recipes: one for branch b1, one for branch b2.
    // The order is in branch b2, so only b2's recipe (sugar) must deduct;
    // b1's recipe (flour) must be ignored.
    (prisma.order.findFirst as any).mockResolvedValue({
      id: 'ord-1',
      orderNumber: 'ORD-1',
      tenantId: 't1',
      branchId: 'b2',
      stockDeducted: false,
      orderItems: [
        {
          quantity: 1,
          product: {
            recipes: [
              {
                branchId: 'b1',
                yield: 1,
                ingredients: [
                  { stockItemId: 'flour', quantity: '100', stockItem: { name: 'Flour' } },
                ],
              },
              {
                branchId: 'b2',
                yield: 1,
                ingredients: [
                  { stockItemId: 'sugar', quantity: '50', stockItem: { name: 'Sugar' } },
                ],
              },
            ],
          },
        },
      ],
    } as any);

    const txMock: any = {
      order: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      stockItem: { findFirst: jest.fn().mockResolvedValue(null) },
      stockBatch: { findMany: jest.fn().mockResolvedValue([]) },
      ingredientMovement: { create: jest.fn().mockResolvedValue({}) },
    };
    (prisma.$transaction as any).mockImplementation(async (cb: any) => cb(txMock));

    const result: any = await svc.deductForOrder('ord-1', 't1', undefined, 'user-1');

    // Exactly one deduction, and it is the BRANCH-b2 ingredient (sugar),
    // never branch-b1's flour.
    expect(result.deductions).toHaveLength(1);
    expect(result.deductions[0].stockItemId).toBe('sugar');
  });

  it('deducts nothing when no recipe matches the order branch', async () => {
    // Product only has a recipe for branch b1, but the order is in b2.
    (prisma.order.findFirst as any).mockResolvedValue({
      id: 'ord-2',
      orderNumber: 'ORD-2',
      tenantId: 't1',
      branchId: 'b2',
      stockDeducted: false,
      orderItems: [
        {
          quantity: 1,
          product: {
            recipes: [
              {
                branchId: 'b1',
                yield: 1,
                ingredients: [
                  { stockItemId: 'flour', quantity: '100', stockItem: { name: 'Flour' } },
                ],
              },
            ],
          },
        },
      ],
    } as any);

    // No deductions => the service returns early before opening a txn.
    const result = await svc.deductForOrder('ord-2', 't1', undefined, 'user-1');
    expect(result).toBeUndefined();
    expect((prisma.$transaction as any).mock.calls.length).toBe(0);
  });
});

/**
 * Security/data-integrity audit (2026-07). currentStock is the AUTHORITATIVE
 * on-hand total and INCLUDES batch quantities: purchase-orders.receive()
 * increments currentStock by the received qty AND creates a StockBatch of the
 * same qty; waste-logs decrements currentStock by the FULL waste qty and draws
 * batches down only for costing. The old applyDeduction() decremented
 * currentStock only by the leftover AFTER batches were exhausted, so every
 * batch-covered sale left currentStock inflated — silently corrupting the
 * authoritative ledger, defeating the oversell guard, and never firing
 * low-stock alerts. Fix: decrement currentStock by the FULL quantity; batches
 * are a FIFO COST sub-ledger only (mirrors waste-logs).
 */
describe('StockDeductionService.deductForOrder — currentStock is the authoritative ledger (audit 2026-07)', () => {
  let prisma: MockPrismaClient;
  let svc: StockDeductionService;

  beforeEach(() => {
    prisma = mockPrismaClient();
    const settings: any = {
      get: jest.fn().mockResolvedValue({
        enableAutoDeduction: true,
        deductOnStatus: null,
        allowNegativeStock: false,
      }),
    };
    svc = new StockDeductionService(prisma as any, settings);
  });

  function orderNeeding(qtyPerServing: string, servings: number) {
    return {
      id: 'ord-1',
      orderNumber: 'ORD-1',
      tenantId: 't1',
      branchId: 'b1',
      stockDeducted: false,
      orderItems: [
        {
          quantity: servings,
          product: {
            recipes: [
              {
                branchId: 'b1',
                yield: 1,
                ingredients: [
                  { stockItemId: 'sugar', quantity: qtyPerServing, stockItem: { name: 'Sugar' } },
                ],
              },
            ],
          },
        },
      ],
    } as any;
  }

  it('decrements currentStock by the FULL quantity even when a batch fully covers it', async () => {
    (prisma.order.findFirst as any).mockResolvedValue(orderNeeding('1', 10)); // needs 10 sugar

    const txMock: any = {
      order: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      stockItem: {
        findFirst: jest
          .fn()
          .mockResolvedValue({ id: 'sugar', tenantId: 't1', currentStock: '100', costPerUnit: '2', minStock: '0' }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      // A single batch of 100 fully covers the 10 needed — the exact case the
      // old code mishandled (batch drawn down, currentStock left untouched).
      stockBatch: {
        findMany: jest.fn().mockResolvedValue([{ id: 'batch-1', quantity: '100', costPerUnit: '2' }]),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      ingredientMovement: { create: jest.fn().mockResolvedValue({}) },
    };
    (prisma.$transaction as any).mockImplementation(async (cb: any) => cb(txMock));

    await svc.deductForOrder('ord-1', 't1', undefined, 'user-1');

    // The batch is still drawn down for FIFO costing.
    expect(txMock.stockBatch.updateMany).toHaveBeenCalled();
    // currentStock MUST be decremented by the full 10 (the bug left it untouched).
    expect(txMock.stockItem.updateMany).toHaveBeenCalledTimes(1);
    const call = txMock.stockItem.updateMany.mock.calls[0][0];
    expect(call.data.currentStock.decrement.toString()).toBe('10');
    expect(call.where.currentStock).toBeUndefined();
  });

  it('draws every ingredient below zero when one of them is short, and names it', async () => {
    const order = orderNeeding('1', 10);
    order.orderItems[0].product.recipes[0].ingredients.push({
      stockItemId: 'flour', quantity: '2', stockItem: { name: 'Flour' },
    });
    (prisma.order.findFirst as any).mockResolvedValue(order);
    const stock: Record<string, number> = { sugar: 4, flour: 100 };
    const txMock: any = {
      order: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      stockItem: {
        findFirst: jest.fn(async ({ where }: any) => ({
          id: where.id, tenantId: 't1', currentStock: String(stock[where.id]), costPerUnit: '2', minStock: '0',
        })),
        updateMany: jest.fn(async ({ where, data }: any) => {
          stock[where.id] -= Number(data.currentStock.decrement);
          return { count: 1 };
        }),
      },
      stockBatch: { findMany: jest.fn().mockResolvedValue([]), updateMany: jest.fn() },
      ingredientMovement: { create: jest.fn().mockResolvedValue({}) },
    };
    (prisma.$transaction as any).mockImplementation(async (cb: any) => cb(txMock));

    const res: any = await svc.deductForOrder('ord-1', 't1', undefined, 'user-1');

    expect(stock).toEqual({ sugar: -6, flour: 80 });
    expect(res.lowStockAlerts).toEqual(['Sugar']);
    expect(txMock.ingredientMovement.create.mock.calls[0][0].data.notes).toContain('NEGATIVE_STOCK');
  });

  it('retries when another transaction got in the way', async () => {
    (prisma.order.findFirst as any).mockResolvedValue(orderNeeding('1', 1));
    (prisma.$transaction as any)
      .mockRejectedValueOnce(Object.assign(new Error('conflict'), { code: 'P2034' }))
      .mockResolvedValueOnce({ deductions: [], lowStockAlerts: [] });
    await svc.deductForOrder('ord-1', 't1', undefined, 'user-1');
    expect(prisma.$transaction).toHaveBeenCalledTimes(2);
  });
});

/**
 * Recipe-unit conversion at deduction: an ingredient quantity in a recipe unit
 * (G) converts to the stock base unit (KG) via conversionFactor before the
 * stock is drawn down. Null factor = base-unit (1:1), unchanged.
 */
describe('StockDeductionService.deductForOrder — recipe-unit conversion', () => {
  let prisma: MockPrismaClient;
  let svc: StockDeductionService;

  beforeEach(() => {
    prisma = mockPrismaClient();
    const settings: any = {
      get: jest.fn().mockResolvedValue({
        enableAutoDeduction: true,
        deductOnStatus: null,
        allowNegativeStock: true,
      }),
    };
    svc = new StockDeductionService(prisma as any, settings);
  });

  it('deducts the base-unit quantity after applying the ingredient conversion factor', async () => {
    (prisma.order.findFirst as any).mockResolvedValue({
      id: 'ord-1', orderNumber: 'ORD-1', tenantId: 't1', branchId: 'b1', stockDeducted: false,
      orderItems: [
        {
          quantity: 1,
          product: {
            recipes: [
              {
                branchId: 'b1', yield: 1,
                ingredients: [
                  { stockItemId: 'flour', quantity: '200', conversionFactor: '0.001', stockItem: { name: 'Flour' } },
                ],
              },
            ],
          },
        },
      ],
    } as any);

    const txMock: any = {
      order: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      stockItem: {
        findFirst: jest.fn().mockResolvedValue({ id: 'flour', tenantId: 't1', currentStock: '100', costPerUnit: '0', minStock: '0' }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      stockBatch: { findMany: jest.fn().mockResolvedValue([]), updateMany: jest.fn() },
      ingredientMovement: { create: jest.fn().mockResolvedValue({}) },
    };
    (prisma.$transaction as any).mockImplementation(async (cb: any) => cb(txMock));

    const result: any = await svc.deductForOrder('ord-1', 't1', undefined, 'u1');

    // 200 G × 0.001 (G→KG) ÷ yield 1 × qty 1 = 0.2 base units
    expect(result.deductions[0].stockItemId).toBe('flour');
    expect(result.deductions[0].quantity.toString()).toBe('0.2');
    expect(txMock.stockItem.updateMany.mock.calls[0][0].data.currentStock.decrement.toString()).toBe('0.2');
  });
});

/**
 * Nested BOM at deduction: a recipe component (sub-recipe) is expanded into its
 * own stock ingredients, scaled by component qty ÷ sub-recipe yield.
 */
describe('StockDeductionService.deductForOrder — nested BOM (sub-recipe)', () => {
  let prisma: MockPrismaClient;
  let svc: StockDeductionService;

  beforeEach(() => {
    prisma = mockPrismaClient();
    const settings: any = {
      get: jest.fn().mockResolvedValue({
        enableAutoDeduction: true, deductOnStatus: null, allowNegativeStock: true,
      }),
    };
    svc = new StockDeductionService(prisma as any, settings);
  });

  it('deducts both the direct ingredient and the expanded sub-recipe stock', async () => {
    (prisma.order.findFirst as any).mockResolvedValue({
      id: 'ord-1', orderNumber: 'O1', tenantId: 't1', branchId: 'b1', stockDeducted: false,
      orderItems: [
        {
          quantity: 1,
          product: {
            recipes: [
              {
                branchId: 'b1', yield: 1,
                ingredients: [{ stockItemId: 'pasta', quantity: '100', stockItem: { name: 'Pasta' } }],
                components: [
                  {
                    quantity: '200',
                    subRecipe: {
                      yield: 1000,
                      ingredients: [{ stockItemId: 'tomato', quantity: '1000', stockItem: { name: 'Tomato' } }],
                    },
                  },
                ],
              },
            ],
          },
        },
      ],
    } as any);

    const txMock: any = {
      order: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      stockItem: {
        findFirst: jest.fn().mockResolvedValue({ id: 'x', tenantId: 't1', currentStock: '10000', costPerUnit: '0', minStock: '0' }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      stockBatch: { findMany: jest.fn().mockResolvedValue([]), updateMany: jest.fn() },
      ingredientMovement: { create: jest.fn().mockResolvedValue({}) },
    };
    (prisma.$transaction as any).mockImplementation(async (cb: any) => cb(txMock));

    const result: any = await svc.deductForOrder('ord-1', 't1', undefined, 'u1');
    const byId: Record<string, string> = {};
    for (const d of result.deductions) byId[d.stockItemId] = d.quantity.toString();
    expect(byId['pasta']).toBe('100'); // direct
    expect(byId['tomato']).toBe('200'); // 1000 × (200 ÷ 1000 sub-yield)
  });
});
