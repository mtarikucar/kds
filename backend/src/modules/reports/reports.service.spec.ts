import { BadRequestException } from '@nestjs/common';
import { ReportsService } from './reports.service';
import { mockPrismaClient, MockPrismaClient } from '../../common/test/prisma-mock.service';

/**
 * Iter-64 regression — getDateRange used to accept arbitrarily wide
 * windows, including `startDate=2020-01-01 / endDate=now`. The
 * downstream findMany calls (getSalesSummary, getOrdersByHour,
 * getCustomerAnalytics, getStaffPerformance) load every PAID order in
 * the window into memory for JS-side bucketing. A tenant with 1K
 * orders/day already crosses 366K rows in a 1-year window — past that
 * cap one request is a one-shot DoS lever.
 *
 * iter-64 caps at REPORT_MAX_WINDOW_DAYS=366 and surfaces malformed /
 * inverted ranges as 400s instead of letting NaN.gte produce a
 * confusing empty payload.
 */
describe('ReportsService.getDateRange (iter-64)', () => {
  let prisma: MockPrismaClient;
  let svc: ReportsService;

  beforeEach(() => {
    prisma = mockPrismaClient();
    svc = new ReportsService(prisma as any);
    prisma.tenant.findUnique.mockResolvedValue({ timezone: 'UTC' } as any);
    // Every report-level findMany / aggregate / groupBy resolves to
    // empty so the public methods exercise getDateRange cleanly.
    (prisma.order.findMany as any).mockResolvedValue([]);
    (prisma.order.aggregate as any).mockResolvedValue({ _sum: {}, _count: 0 });
    (prisma.payment.groupBy as any).mockResolvedValue([]);
  });

  it('accepts a window inside the cap', async () => {
    const start = new Date('2026-01-01T00:00:00Z');
    const end = new Date('2026-06-30T23:59:59Z');
    await expect(
      svc.getSalesSummary('t1', start, end),
    ).resolves.not.toThrow();
  });

  it('rejects a 367-day window (just over the cap)', async () => {
    const start = new Date('2025-01-01T00:00:00Z');
    const end = new Date('2026-01-03T00:00:00Z'); // 367 days
    await expect(svc.getSalesSummary('t1', start, end)).rejects.toThrow(
      BadRequestException,
    );
  });

  it('rejects a 5-year span (the load-bearing one-shot DoS guard)', async () => {
    const start = new Date('2020-01-01T00:00:00Z');
    const end = new Date('2025-01-01T00:00:00Z');
    await expect(svc.getSalesSummary('t1', start, end)).rejects.toThrow(
      /366 days/,
    );
  });

  it('rejects a far-past startDate with NO endDate (cap applied to the resolved window)', async () => {
    // pass-5 M4: the cap used to live only inside `if (start && end)`, so
    // omitting endDate (end defaults to now) bypassed it and unbounded the query.
    const start = new Date('2020-01-01T00:00:00Z');
    await expect(
      svc.getSalesSummary('t1', start, undefined as any),
    ).rejects.toThrow(/366 days/);
  });

  it('rejects inverted ranges (endDate before startDate)', async () => {
    const start = new Date('2026-06-30T00:00:00Z');
    const end = new Date('2026-01-01T00:00:00Z');
    await expect(svc.getSalesSummary('t1', start, end)).rejects.toThrow(
      /before or equal/,
    );
  });

  it('rejects Invalid Date payloads (NaN-getTime guard)', async () => {
    const start = new Date('not-a-date');
    const end = new Date('2026-06-30T00:00:00Z');
    await expect(svc.getSalesSummary('t1', start, end)).rejects.toThrow(
      /valid dates/,
    );
  });

  it('defaults the window (today in tenant TZ) when no dates are given', async () => {
    await expect(svc.getSalesSummary('t1')).resolves.not.toThrow();
    // Defaults path consults the tenant timezone; make sure that lookup
    // actually fires so a future refactor that drops the per-tenant
    // midnight calculation fails this test.
    expect(prisma.tenant.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 't1' }, select: { timezone: true } }),
    );
  });
});

/**
 * COGS / food-cost % — the headline back-office KPI. COGS is read from the
 * ingredient-movement ledger (each ORDER_DEDUCTION already carries its
 * FIFO-weighted costPerUnit), so the report is a single aggregate, not a
 * re-computation. `quantity` is negative for consumption, so the raw SUM is
 * negative and the report negates it.
 */
describe('ReportsService.getCogsReport', () => {
  let prisma: MockPrismaClient;
  let svc: ReportsService;
  const start = new Date('2026-06-01T00:00:00Z');
  const end = new Date('2026-06-30T23:59:59Z');

  beforeEach(() => {
    prisma = mockPrismaClient();
    svc = new ReportsService(prisma as any);
  });

  it('negates ledger net-consumption into COGS and computes food-cost %', async () => {
    (prisma.order.aggregate as any).mockResolvedValue({ _sum: { finalAmount: 1100, taxAmount: 100 }, _count: 50 });
    (prisma.$queryRaw as any).mockResolvedValue([{ cogs_net: '-300', waste_net: '-20' }]);

    const res = await svc.getCogsReport('t1', start, end);

    expect(res.totalSales).toBe(1100);
    expect(res.netSales).toBe(1000);
    expect(res.totalOrders).toBe(50);
    expect(res.cogs).toBe(300);
    expect(res.wasteCost).toBe(20);
    expect(res.grossProfit).toBe(700);
    expect(res.foodCostPct).toBe(30);
    expect(res.wasteCostPct).toBe(2);
    expect(res.grossMarginPct).toBe(70);
  });

  it('returns null percentages when there are no sales (avoids divide-by-zero)', async () => {
    (prisma.order.aggregate as any).mockResolvedValue({ _sum: { finalAmount: null }, _count: 0 });
    (prisma.$queryRaw as any).mockResolvedValue([{ cogs_net: '0', waste_net: '0' }]);

    const res = await svc.getCogsReport('t1', start, end);
    expect(res.totalSales).toBe(0);
    expect(res.foodCostPct).toBeNull();
    expect(res.grossMarginPct).toBeNull();
  });
});

/**
 * Menu engineering — classic profitability × popularity quadrant. Popularity
 * is "high" at ≥70% of average units-sold; profitability "high" at ≥ average
 * unit margin. Un-costed products are excluded from the averages/quadrant.
 */
describe('ReportsService.getMenuEngineering', () => {
  let prisma: MockPrismaClient;
  let svc: ReportsService;
  const start = new Date('2026-06-01T00:00:00Z');
  const end = new Date('2026-06-30T23:59:59Z');

  beforeEach(() => {
    prisma = mockPrismaClient();
    svc = new ReportsService(prisma as any);
  });

  it('classifies items into Star / Plow-horse / Puzzle by margin × popularity', async () => {
    (prisma.orderItem.groupBy as any).mockResolvedValue([
      { productId: 'A', _sum: { quantity: 100, subtotal: 2000 } },
      { productId: 'B', _sum: { quantity: 100, subtotal: 1000 } },
      { productId: 'C', _sum: { quantity: 5, subtotal: 150 } },
    ]);
    (prisma.product.findMany as any).mockResolvedValue([
      { id: 'A', name: 'A', price: 22, taxRate: 10, costPrice: 5, category: { name: 'Main' } },  // margin 15, popular
      { id: 'B', name: 'B', price: 10, costPrice: 8, category: { name: 'Main' } },  // margin 2, popular
      { id: 'C', name: 'C', price: 30, costPrice: 5, category: { name: 'Main' } },  // margin 25, unpopular
    ]);

    const res = await svc.getMenuEngineering('t1', start, end);

    const byId = Object.fromEntries(res.items.map((i: any) => [i.productId, i]));
    expect(byId['A'].classification).toBe('STAR');       // high pop + high margin
    expect(byId['B'].classification).toBe('PLOWHORSE');   // high pop + low margin
    expect(byId['C'].classification).toBe('PUZZLE');      // low pop + high margin
    expect(byId['A'].unitMargin).toBe(15);
    expect(byId['A'].totalContribution).toBe(1500);
    expect(res.counts.STAR).toBe(1);
    expect(res.counts.PLOWHORSE).toBe(1);
    expect(res.counts.PUZZLE).toBe(1);
  });

  it('separates un-costed products and excludes them from the quadrant', async () => {
    (prisma.orderItem.groupBy as any).mockResolvedValue([
      { productId: 'A', _sum: { quantity: 10, subtotal: 200 } },
      { productId: 'X', _sum: { quantity: 50, subtotal: 500 } },
    ]);
    (prisma.product.findMany as any).mockResolvedValue([
      { id: 'A', name: 'A', price: 22, taxRate: 10, costPrice: 5, category: { name: 'Main' } },
      { id: 'X', name: 'X', price: 10, costPrice: null, category: { name: 'Main' } }, // no cost basis
    ]);

    const res = await svc.getMenuEngineering('t1', start, end);

    expect(res.items).toHaveLength(1);
    expect(res.items[0].productId).toBe('A');
    expect(res.uncosted).toHaveLength(1);
    expect(res.uncosted[0].productId).toBe('X');
    expect(res.counts.uncosted).toBe(1);
  });
});

/**
 * Tips report — totals + per-tender breakdown. Tips are Payment.tipAmount,
 * recorded separately from the goods amount, so they never double-count sales.
 */
describe('ReportsService.getTipsReport', () => {
  let prisma: MockPrismaClient;
  let svc: ReportsService;
  const start = new Date('2026-06-01T00:00:00Z');
  const end = new Date('2026-06-30T23:59:59Z');

  beforeEach(() => {
    prisma = mockPrismaClient();
    svc = new ReportsService(prisma as any);
  });

  it('totals tips and breaks them down by tender, sorted desc', async () => {
    (prisma.payment.groupBy as any).mockResolvedValue([
      { method: 'CASH', _sum: { tipAmount: 20 }, _count: 2 },
      { method: 'CARD', _sum: { tipAmount: 80 }, _count: 4 },
    ]);
    const res = await svc.getTipsReport('t1', start, end);
    expect(res.totalTips).toBe(100);
    expect(res.tipCount).toBe(6);
    expect(res.byMethod[0]).toMatchObject({ method: 'CARD', tips: 80, count: 4 });
    expect(res.byMethod[1]).toMatchObject({ method: 'CASH', tips: 20 });
  });
});

/**
 * Period-over-period comparison — current window vs the immediately preceding
 * equal-length window, with absolute + % change per metric.
 */
describe('ReportsService.getSalesComparison', () => {
  let prisma: MockPrismaClient;
  let svc: ReportsService;

  beforeEach(() => {
    prisma = mockPrismaClient();
    svc = new ReportsService(prisma as any);
  });

  it('computes deltas vs the previous equal-length window', async () => {
    jest.spyOn(svc, 'getSalesSummary')
      .mockResolvedValueOnce({ totalSales: 1200, totalOrders: 100, averageOrderValue: 12 } as any)
      .mockResolvedValueOnce({ totalSales: 1000, totalOrders: 80, averageOrderValue: 12.5 } as any);
    jest.spyOn(svc, 'getCogsReport')
      .mockResolvedValueOnce({ cogs: 360, grossProfit: 840, foodCostPct: 30 } as any)
      .mockResolvedValueOnce({ cogs: 320, grossProfit: 680, foodCostPct: 32 } as any);

    const res = await svc.getSalesComparison(
      't1',
      new Date('2026-06-16T00:00:00Z'),
      new Date('2026-06-30T00:00:00Z'),
    );

    const sales = res.metrics.find((m: any) => m.metric === 'totalSales');
    expect(sales.current).toBe(1200);
    expect(sales.previous).toBe(1000);
    expect(sales.change).toBe(200);
    expect(sales.changePct).toBe(20);
    expect(res.foodCostPct).toEqual({ current: 30, previous: 32 });
    // The previous window is the 14 days immediately before the current start.
    // It ends 1 ms short of it: both ends are inclusive.
    expect(res.previous.endDate.toISOString()).toBe('2026-06-15T23:59:59.999Z');
  });
});

/**
 * P&L snapshot — revenue → COGS → gross profit → OpEx → net profit.
 */
describe('ReportsService.getProfitAndLoss', () => {
  let prisma: MockPrismaClient;
  let svc: ReportsService;
  const start = new Date('2026-06-01T00:00:00Z');
  const end = new Date('2026-06-30T23:59:59Z');

  beforeEach(() => {
    prisma = mockPrismaClient();
    svc = new ReportsService(prisma as any);
  });

  it('computes gross + net profit from revenue, COGS and OpEx', async () => {
    jest.spyOn(svc, 'getSalesSummary').mockResolvedValue({ totalSales: 11000, totalTax: 1000, netSales: 10000 } as any);
    jest.spyOn(svc, 'getCogsReport').mockResolvedValue({ cogs: 3000, foodCostPct: 30, startDate: start, endDate: end } as any);
    (prisma.expense.groupBy as any).mockResolvedValue([
      { category: 'RENT', _sum: { amount: 2000 } },
      { category: 'SALARY', _sum: { amount: 3600, taxAmount: 600 } },
    ]);

    const res = await svc.getProfitAndLoss('t1', start, end);

    expect(res.grossSales).toBe(11000);
    expect(res.salesTax).toBe(1000);
    expect(res.revenue).toBe(10000);
    expect(res.cogs).toBe(3000);
    expect(res.grossProfit).toBe(7000);
    expect(res.grossMarginPct).toBe(70);
    expect(res.operatingExpenses).toBe(5000);
    expect(res.netProfit).toBe(2000);
    expect(res.netMarginPct).toBe(20);
    expect(res.expensesByCategory[0]).toMatchObject({ category: 'SALARY', amount: 3000 });
  });
});

/**
 * Labor + prime cost. Labor = Σ worked-hours × hourlyRate; prime = COGS + labor.
 */
describe('ReportsService.getLaborReport', () => {
  let prisma: MockPrismaClient;
  let svc: ReportsService;
  const start = new Date('2026-06-01T00:00:00Z');
  const end = new Date('2026-06-30T23:59:59Z');

  beforeEach(() => {
    prisma = mockPrismaClient();
    svc = new ReportsService(prisma as any);
  });

  it('sums labor from worked-hours × rate and derives prime cost + labor %', async () => {
    (prisma.attendance.findMany as any).mockResolvedValue([
      { totalWorkedMinutes: 600, user: { id: 'u1', firstName: 'A', lastName: 'B', role: 'WAITER', hourlyRate: 20 } }, // 10h×20=200
      { totalWorkedMinutes: 480, user: { id: 'u2', firstName: 'C', lastName: 'D', role: 'KITCHEN', hourlyRate: 25 } }, // 8h×25=200
    ]);
    jest.spyOn(svc, 'getSalesSummary').mockResolvedValue({ totalSales: 2200, netSales: 2000 } as any);
    jest.spyOn(svc, 'getCogsReport').mockResolvedValue({ cogs: 600, startDate: start, endDate: end } as any);

    const res = await svc.getLaborReport('t1', start, end);

    expect(res.laborCost).toBe(400);
    expect(res.laborPct).toBe(20); // 400/2000
    expect(res.totalHours).toBe(18);
    expect(res.primeCost).toBe(1000); // 600 cogs + 400 labor
    expect(res.primeCostPct).toBe(50);
    expect(res.byStaff).toHaveLength(2);
  });

  it('counts staff without an hourly rate (they contribute 0)', async () => {
    (prisma.attendance.findMany as any).mockResolvedValue([
      { totalWorkedMinutes: 600, user: { id: 'u1', firstName: 'A', lastName: 'B', role: 'WAITER', hourlyRate: null } },
    ]);
    jest.spyOn(svc, 'getSalesSummary').mockResolvedValue({ totalSales: 1100, netSales: 1000 } as any);
    jest.spyOn(svc, 'getCogsReport').mockResolvedValue({ cogs: 0, startDate: start, endDate: end } as any);

    const res = await svc.getLaborReport('t1', start, end);
    expect(res.laborCost).toBe(0);
    expect(res.staffWithoutRate).toBe(1);
  });
});

describe('ReportsService.getSalesForecast', () => {
  let prisma: MockPrismaClient;
  let svc: ReportsService;
  beforeEach(() => { prisma = mockPrismaClient(); svc = new ReportsService(prisma as any); });

  it('projects horizon days from weekday averages and totals them', async () => {
    // two Mondays averaging 100, everything else falls back to overall average
    (prisma.$queryRaw as any).mockResolvedValue([
      { day: new Date('2026-06-01'), revenue: 100 }, // Monday
      { day: new Date('2026-06-08'), revenue: 100 }, // Monday
    ]);
    const res = await svc.getSalesForecast('t1', 7);
    expect(res.historyDays).toBe(2);
    expect(res.avgDailyRevenue).toBe(100);
    expect(res.forecast).toHaveLength(7);
    expect(res.projectedTotal).toBeGreaterThan(0);
  });
});

describe('ReportsService.getConsolidatedPnl', () => {
  let prisma: MockPrismaClient;
  let svc: ReportsService;
  beforeEach(() => { prisma = mockPrismaClient(); svc = new ReportsService(prisma as any); });

  it('rolls per-branch P&L into a total', async () => {
    (prisma.branch.findMany as any).mockResolvedValue([
      { id: 'bA', name: 'A' }, { id: 'bB', name: 'B' },
    ]);
    jest.spyOn(svc, 'getProfitAndLoss').mockImplementation(async (_t, _s, _e, branchId) =>
      (branchId === 'bA'
        ? { revenue: 1000, cogs: 300, grossProfit: 700, operatingExpenses: 200, netProfit: 500, netMarginPct: 50 }
        : { revenue: 2000, cogs: 600, grossProfit: 1400, operatingExpenses: 400, netProfit: 1000, netMarginPct: 50 }) as any,
    );

    const res = await svc.getConsolidatedPnl('t1');
    expect(res.totals.revenue).toBe(3000);
    expect(res.totals.netProfit).toBe(1500);
    // sorted by netProfit desc → branch B first
    expect(res.perBranch[0].branchId).toBe('bB');
  });
});

describe('ReportsService.getTipDistribution', () => {
  let prisma: MockPrismaClient;
  let svc: ReportsService;
  const start = new Date('2026-06-01T00:00:00Z');
  const end = new Date('2026-06-30T23:59:59Z');
  beforeEach(() => { prisma = mockPrismaClient(); svc = new ReportsService(prisma as any); });

  it('splits the tip pool by hours worked', async () => {
    jest.spyOn(svc, 'getTipsReport').mockResolvedValue({ totalTips: 300 } as any);
    (prisma.attendance.findMany as any).mockResolvedValue([
      { totalWorkedMinutes: 600, user: { id: 'u1', firstName: 'A', lastName: 'B' } }, // 10h
      { totalWorkedMinutes: 1200, user: { id: 'u2', firstName: 'C', lastName: 'D' } }, // 20h
    ]);
    const res = await svc.getTipDistribution('t1', start, end);
    expect(res.pool).toBe(300);
    expect(res.totalHours).toBe(30);
    // u2 worked 2/3 of hours → 200, u1 → 100
    const byId = Object.fromEntries(res.distribution.map((d: any) => [d.userId, d.tipShare]));
    expect(byId['u2']).toBe(200);
    expect(byId['u1']).toBe(100);
    expect(res.distributed).toBe(300);
  });
});

/**
 * The report screen sends bare days (endDate=2026-12-22). They used to become
 * 00:00 UTC, so the last day, today by default, was missing from every report
 * and the first day started at 03:00 in Istanbul.
 */
describe('ReportsService bare-day windows', () => {
  let prisma: MockPrismaClient;
  let svc: ReportsService;

  beforeEach(() => {
    prisma = mockPrismaClient();
    svc = new ReportsService(prisma as any);
    prisma.tenant.findUnique.mockResolvedValue({ timezone: 'Europe/Istanbul' } as any);
    (prisma.order.findMany as any).mockResolvedValue([]);
    (prisma.order.aggregate as any).mockResolvedValue({ _sum: {}, _count: 0 });
    (prisma.payment.groupBy as any).mockResolvedValue([]);
    (prisma.attendance.findMany as any).mockResolvedValue([]);
    (prisma.expense.groupBy as any).mockResolvedValue([]);
    (prisma.$queryRaw as any).mockResolvedValue([{ cogs_net: '0', waste_net: '0' }]);
  });

  const orderWindow = () => (prisma.order.aggregate as any).mock.calls[0][0].where.createdAt;

  it('covers the whole last day and starts at the restaurant midnight', async () => {
    await svc.getSalesSummary('t1', '2026-12-15', '2026-12-22');
    expect(orderWindow()).toEqual({
      gte: new Date('2026-12-14T21:00:00.000Z'),
      lte: new Date('2026-12-22T20:59:59.999Z'),
    });
  });

  it('uses the same window for today when no dates are given', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-12-21T22:30:00Z')); // 01:30 on the 22nd
    try {
      await svc.getSalesSummary('t1');
    } finally {
      jest.useRealTimers();
    }
    expect(orderWindow()).toEqual({
      gte: new Date('2026-12-21T21:00:00.000Z'),
      lte: new Date('2026-12-22T20:59:59.999Z'),
    });
  });

  it('keeps an exact instant exact', async () => {
    await svc.getSalesSummary('t1', '2026-12-22T08:00:00Z', '2026-12-22T09:00:00Z');
    expect(orderWindow()).toEqual({
      gte: new Date('2026-12-22T08:00:00Z'),
      lte: new Date('2026-12-22T09:00:00Z'),
    });
  });

  it('puts an after-midnight sale under the local day', async () => {
    (prisma.order.findMany as any).mockResolvedValue([
      { createdAt: new Date('2026-12-21T22:30:00Z'), finalAmount: 100 },
      { createdAt: new Date('2026-12-22T19:00:00Z'), finalAmount: 50 },
    ]);
    const res = await svc.getSalesSummary('t1', '2026-12-22', '2026-12-22');
    expect(res.dailySales).toEqual([{ date: '2026-12-22', sales: 150, orders: 2 }]);
  });

  it('compares a single day with exactly the day before', async () => {
    const res = await svc.getSalesComparison('t1', '2026-12-22', '2026-12-22');
    expect(res.previous).toEqual({
      startDate: new Date('2026-12-20T21:00:00.000Z'),
      endDate: new Date('2026-12-21T20:59:59.999Z'),
    });
  });

  it('matches attendance and expenses by calendar day, not by shifted instants', async () => {
    const days = {
      gte: new Date('2026-12-22T00:00:00.000Z'),
      lte: new Date('2026-12-22T23:59:59.999Z'),
    };
    await svc.getLaborReport('t1', '2026-12-22', '2026-12-22');
    expect((prisma.attendance.findMany as any).mock.calls[0][0].where.date).toEqual(days);
    await svc.getProfitAndLoss('t1', '2026-12-22', '2026-12-22');
    expect((prisma.expense.groupBy as any).mock.calls[0][0].where.expenseDate).toEqual(days);
  });

  it('accepts a full leap year and rejects one day more', async () => {
    await expect(svc.getSalesSummary('t1', '2024-01-01', '2024-12-31')).resolves.toBeDefined();
    await expect(svc.getSalesSummary('t1', '2024-01-01', '2025-01-01')).rejects.toThrow(/366 days/);
  });

  it('reads the hourly chart for the local day', async () => {
    await svc.getOrdersByHour('t1', '2026-12-22');
    expect((prisma.order.findMany as any).mock.calls[0][0].where.createdAt).toEqual({
      gte: new Date('2026-12-21T21:00:00.000Z'),
      lte: new Date('2026-12-22T20:59:59.999Z'),
    });
  });
});
