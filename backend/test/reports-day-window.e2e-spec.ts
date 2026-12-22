import { INestApplication } from "@nestjs/common";
import request from "supertest";
import { PrismaService } from "../src/prisma/prisma.service";
import {
  bootHttpApp,
  loginAs,
  resetDb,
  seedLiveTenant,
} from "./helpers/e2e-db";

/**
 * The report screen sends bare days (endDate=2026-12-22). They used to be cut
 * at 00:00 UTC, so an owner saw 0 TL for a day with 1.600 TL of sales. Driven
 * over HTTP against the real schema, the way the screen does it.
 */
describe("Reports count whole restaurant-local days (real DB)", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let token: string;
  let branchId: string;

  beforeAll(async () => {
    ({ app, prisma } = await bootHttpApp());
    await resetDb(prisma);
    const t = await seedLiveTenant(prisma);
    branchId = t.branchId;
    await prisma.tenant.update({
      where: { id: t.tenantId },
      data: { timezone: "Europe/Istanbul" },
    });
    await prisma.featureEntitlement.create({
      data: {
        tenantId: t.tenantId,
        scope: "tenant",
        key: "feature.advancedReports",
        value: true,
        source: "trial:pro",
      },
    });
    // Istanbul is UTC+3; the amounts are distinct powers so a wrong window
    // shows which sale moved.
    const sales: [string, number][] = [
      ["2026-12-21T20:59:59.000Z", 1], // 21 Dec 23:59:59
      ["2026-12-21T21:00:00.000Z", 10], // 22 Dec 00:00:00
      ["2026-12-22T10:00:00.000Z", 100], // 22 Dec 13:00
      ["2026-12-22T20:59:59.000Z", 1000], // 22 Dec 23:59:59
      ["2026-12-22T21:00:00.000Z", 10000], // 23 Dec 00:00:00
    ];
    for (const [i, [at, amount]] of sales.entries()) {
      await prisma.order.create({
        data: {
          orderNumber: `DAY-${i}`,
          type: "DINE_IN",
          status: "PAID",
          totalAmount: amount,
          finalAmount: amount,
          tenantId: t.tenantId,
          branchId,
          userId: t.userId,
          createdAt: new Date(at),
          payments: {
            create: {
              tenantId: t.tenantId,
              branchId,
              amount,
              method: "CASH",
              status: "COMPLETED",
            },
          },
        } as any,
      });
    }
    await prisma.expense.create({
      data: {
        tenantId: t.tenantId,
        branchId,
        category: "RENT",
        description: "Rent",
        amount: 7,
        expenseDate: new Date("2026-12-22"),
      } as any,
    });
    token = await loginAs(app, t.email, t.password);
  });

  afterAll(async () => {
    await app.close();
  });

  const get = async (path: string, query: Record<string, string>) => {
    const res = await request(app.getHttpServer())
      .get(`/api/reports/${path}`)
      .query(query)
      .set("Authorization", `Bearer ${token}`)
      .set("X-Branch-Id", branchId);
    expect({ status: res.status, body: res.body }).toMatchObject({
      status: 200,
    });
    return res;
  };
  const day = { startDate: "2026-12-22", endDate: "2026-12-22" };

  it("shows the last day of the range in full", async () => {
    const { body } = await get("sales", {
      startDate: "2026-12-15",
      endDate: "2026-12-22",
    });
    expect(body.totalSales).toBe(1111);
    expect(body.paymentMethodBreakdown).toEqual([
      { method: "CASH", total: 1111, count: 4 },
    ]);
    expect(body.dailySales).toEqual([
      { date: "2026-12-21", sales: 1, orders: 1 },
      { date: "2026-12-22", sales: 1110, orders: 3 },
    ]);
  });

  it("agrees across sales, comparison, CSV, hourly and P&L for one day", async () => {
    expect((await get("sales", day)).body.totalSales).toBe(1110);

    const comparison = (await get("sales-comparison", day)).body.metrics.find(
      (m: any) => m.metric === "totalSales",
    );
    expect(comparison).toMatchObject({ current: 1110, previous: 1 });

    expect((await get("sales.csv", day)).text).toContain("2026-12-22,3,1110");

    const hourly = (await get("orders-by-hour", { date: "2026-12-22" })).body
      .hourlyData;
    expect([0, 13, 23].map((h) => hourly[h].totalSales)).toEqual([
      10, 100, 1000,
    ]);

    expect((await get("profit-and-loss", day)).body).toMatchObject({
      revenue: 1110,
      operatingExpenses: 7,
    });
  });
});
