import { mockPrismaClient } from "../../../common/test/prisma-mock.service";
import { findQuietDay, GrowthService, WeekdaySales } from "./growth.service";

const week = (totals: number[], days = 8): WeekdaySales[] =>
  totals.map((total, dow) => ({ dow, days, total }));

describe("findQuietDay", () => {
  it("names the weekday that clearly lags", () => {
    expect(findQuietDay(week([800, 800, 400, 800, 800, 800, 800]))).toEqual({
      dow: 2,
      belowPercent: 46,
    });
  });

  it("stays silent when the days are alike", () => {
    expect(findQuietDay(week([800, 780, 760, 800, 790, 810, 800]))).toBeNull();
  });

  it("doesn't judge from a week or two, nor a day it was closed", () => {
    expect(
      findQuietDay(week([800, 100, 800, 800, 800, 800, 800], 2)),
    ).toBeNull();
    const closedMonday = week([800, 0, 800, 800, 800, 800, 800]);
    closedMonday[1].days = 0;
    expect(findQuietDay(closedMonday)).toBeNull();
  });
});

describe("GrowthService", () => {
  const make = () => {
    const prisma = mockPrismaClient();
    prisma.order.aggregate.mockResolvedValue({
      _sum: { finalAmount: "1000" },
      _count: 8,
    } as any);
    (prisma.$queryRaw as any).mockResolvedValue([]);
    prisma.posSettings.findFirst.mockResolvedValue({
      stampCardSettings: { enabled: true },
      googleReviewUrl: " ",
      enableOnlinePickup: true,
    } as any);
    return { prisma, svc: new GrowthService(prisma as any) };
  };

  it("reports what is in use and the average bill", async () => {
    const { svc } = make();
    const s = await svc.get("t1", { role: "ADMIN", branchIds: [] });
    expect(s.sales).toEqual({ total: 1000, orders: 8, averageOrder: 125 });
    expect(s.stampCard).toBe(true);
    expect(s.wheel).toBe(false);
    expect(s.googleReviews).toBe(false);
    expect(s.online.pickup).toBe(true);
  });

  it("keeps a manager to the takings of their own branches", async () => {
    const { svc, prisma } = make();
    await svc.get("t1", { role: "MANAGER", branchIds: ["b2"] });
    expect(prisma.order.aggregate.mock.calls[0][0].where).toMatchObject({
      branchId: { in: ["b2"] },
    });
    await svc.get("t1", { role: "MANAGER", branchIds: [] });
    expect(prisma.order.aggregate.mock.calls[1][0].where).toMatchObject({
      branchId: { in: [] },
    });
  });
});
