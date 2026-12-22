import { Prisma } from "@prisma/client";
import { ConflictException, NotFoundException } from "@nestjs/common";
import { brandSales, VirtualBrandsController } from "./virtual-brands.controller";

const D = (n: number) => new Prisma.Decimal(n);

describe("brandSales", () => {
  it("sums paid lines per brand and keeps unbranded lines apart", async () => {
    const prisma: any = {
      orderItem: {
        findMany: jest.fn().mockResolvedValue([
          { orderId: "o1", quantity: 2, subtotal: D(100), product: { category: { virtualBrandId: "b1" } } },
          { orderId: "o1", quantity: 1, subtotal: D(20), product: { category: { virtualBrandId: null } } },
          { orderId: "o2", quantity: 1, subtotal: D(50.5), product: { category: { virtualBrandId: "b1" } } },
          { orderId: "o3", quantity: 3, subtotal: D(300), product: { category: { virtualBrandId: "b2" } } },
        ]),
      },
      virtualBrand: {
        findMany: jest.fn().mockResolvedValue([
          { id: "b1", name: "Burger Lab", color: "#ff0000" },
          { id: "b2", name: "Wok Box", color: null },
        ]),
      },
    };
    const rows = await brandSales(prisma, "t1", new Date(0), new Date(), "br1");
    expect(rows).toEqual([
      { brandId: "b2", name: "Wok Box", color: null, revenue: 300, quantity: 3, orderCount: 1 },
      { brandId: "b1", name: "Burger Lab", color: "#ff0000", revenue: 150.5, quantity: 3, orderCount: 2 },
      { brandId: null, name: null, color: null, revenue: 20, quantity: 1, orderCount: 1 },
    ]);
    const where = prisma.orderItem.findMany.mock.calls[0][0].where;
    expect(where.order).toMatchObject({ tenantId: "t1", branchId: "br1", status: "PAID" });
  });
});

describe("VirtualBrandsController", () => {
  const req = { tenantId: "t1" };
  it("maps a duplicate name to 409", async () => {
    const prisma: any = {
      virtualBrand: {
        create: jest.fn().mockRejectedValue(
          new Prisma.PrismaClientKnownRequestError("dup", { code: "P2002", clientVersion: "x" }),
        ),
      },
    };
    await expect(
      new VirtualBrandsController(prisma).create(req, { name: "A" }),
    ).rejects.toBeInstanceOf(ConflictException);
  });
  it("refuses to delete another tenant's brand", async () => {
    const prisma: any = { virtualBrand: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }) } };
    await expect(
      new VirtualBrandsController(prisma).remove(req, "00000000-0000-0000-0000-000000000000"),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.virtualBrand.deleteMany).toHaveBeenCalledWith({
      where: { id: "00000000-0000-0000-0000-000000000000", tenantId: "t1" },
    });
  });
  it("counts brand sales over whole restaurant-local days", async () => {
    const prisma: any = {
      tenant: { findUnique: jest.fn().mockResolvedValue({ timezone: "Europe/Istanbul" }) },
      orderItem: { findMany: jest.fn().mockResolvedValue([]) },
      virtualBrand: { findMany: jest.fn().mockResolvedValue([]) },
    };
    await new VirtualBrandsController(prisma).sales(req, "2026-12-15", "2026-12-22");
    expect(prisma.orderItem.findMany.mock.calls[0][0].where.order.createdAt).toEqual({
      gte: new Date("2026-12-14T21:00:00.000Z"),
      lte: new Date("2026-12-22T20:59:59.999Z"),
    });
  });
});
