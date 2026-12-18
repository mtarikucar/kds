import { SuperAdminDashboardService } from "./superadmin-dashboard.service";

describe("SuperAdminDashboardService.getOnboardingFunnel", () => {
  it("counts how far each recent signup got and the median time to a first order", async () => {
    const created = new Date("2026-12-10T10:00:00Z");
    const counts: Record<string, Record<string, number>> = {
      a: { product: 12, table: 8, order: 3, paid: 2, week: 1 },
      b: { product: 1, table: 0, order: 0, paid: 0, week: 0 },
    };
    const prisma = {
      tenant: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: "a",
            name: "A",
            createdAt: created,
            users: [
              { email: "a@x", phone: null, firstName: "A", lastName: "" },
            ],
          },
          { id: "b", name: "B", createdAt: created, users: [] },
        ]),
      },
      product: {
        count: jest.fn(({ where }) => counts[where.tenantId].product),
      },
      table: { count: jest.fn(({ where }) => counts[where.tenantId].table) },
      order: {
        count: jest.fn(({ where }) =>
          where.status
            ? counts[where.tenantId].paid
            : where.createdAt
              ? counts[where.tenantId].week
              : counts[where.tenantId].order,
        ),
        findFirst: jest.fn(({ where }) =>
          where.tenantId === "a"
            ? { createdAt: new Date(created.getTime() + 25 * 60000) }
            : null,
        ),
      },
    };
    const svc = new SuperAdminDashboardService(prisma as any);
    const f = await svc.getOnboardingFunnel(60);
    expect(f.stages).toEqual([
      { key: "registered", count: 2 },
      { key: "firstProduct", count: 2 },
      { key: "menuReady", count: 1 },
      { key: "tables", count: 1 },
      { key: "firstOrder", count: 1 },
      { key: "firstPaid", count: 1 },
      { key: "activeLast7d", count: 1 },
    ]);
    expect(f.medianMinutesToFirstOrder).toBe(25);
    expect(f.rows[1].contact).toBeNull();
  });
});
