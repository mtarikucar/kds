import { SetupProgressService } from "./setup-progress.service";

describe("SetupProgressService", () => {
  const prisma = {
    product: { count: jest.fn() },
    table: { count: jest.fn() },
    order: { count: jest.fn() },
    user: { count: jest.fn() },
  };
  const svc = new SetupProgressService(prisma as any);

  it("is ready once there are 3 products, a table and an order", async () => {
    prisma.product.count.mockResolvedValue(3);
    prisma.table.count.mockResolvedValue(1);
    prisma.order.count.mockResolvedValueOnce(1).mockResolvedValueOnce(0);
    prisma.user.count.mockResolvedValue(0);
    await expect(svc.get("t1")).resolves.toEqual({
      products: 3,
      tables: 1,
      orders: 1,
      paidOrders: 0,
      staff: 0,
      ready: true,
    });
  });

  it("is not ready with an empty menu", async () => {
    prisma.product.count.mockResolvedValue(0);
    prisma.table.count.mockResolvedValue(8);
    prisma.order.count.mockResolvedValue(0);
    prisma.user.count.mockResolvedValue(0);
    const p = await svc.get("t1");
    expect(p.ready).toBe(false);
    expect(p.tables).toBe(8);
  });
});
