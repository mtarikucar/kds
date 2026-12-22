import { Test, TestingModule } from "@nestjs/testing";
import { BadRequestException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { OrdersService } from "./orders.service";
import { PrismaService } from "../../../prisma/prisma.service";
import { KdsGateway } from "../../kds/kds.gateway";
import { ReceiptSnapshotBuilder } from "./receipt-snapshot.builder";
import {
  mockPrismaClient,
  MockPrismaClient,
} from "../../../common/test/prisma-mock.service";
import { BranchScope } from "../../../common/scoping/branch-scope";
import { UserRole } from "../../../common/constants/roles.enum";

/** Marş / bekletme: held items, the fire endpoint and the kitchen ticket. */
describe("OrdersService — course firing (marş)", () => {
  let service: OrdersService;
  let prisma: MockPrismaClient;
  let gateway: { emitItemsFired: jest.Mock; emitOrderUpdated: jest.Mock };
  const scope: BranchScope = {
    tenantId: "t1",
    branchId: "b1",
    userId: "u1",
    role: UserRole.WAITER,
  };

  const item = (id: string, name: string, held: boolean) => ({
    id,
    quantity: 1,
    unitPrice: new Prisma.Decimal("100"),
    subtotal: new Prisma.Decimal("100"),
    notes: null,
    held,
    product: { name },
    modifiers: [],
  });

  beforeEach(async () => {
    prisma = mockPrismaClient();
    (prisma.$transaction as any).mockImplementation(async (cb: any) => cb(prisma));
    (prisma.$queryRaw as any).mockResolvedValue([{ id: "o1" }]);
    gateway = { emitItemsFired: jest.fn(), emitOrderUpdated: jest.fn() };
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        OrdersService,
        ReceiptSnapshotBuilder,
        { provide: PrismaService, useValue: prisma },
        { provide: KdsGateway, useValue: gateway },
      ],
    }).compile();
    service = module.get(OrdersService);
  });

  it("fires the held items, prints only them, and brings a served order back to the kitchen", async () => {
    prisma.order.findFirst.mockResolvedValue({ id: "o1", status: "SERVED" } as any);
    prisma.orderItem.findMany.mockResolvedValue([{ id: "i2" }] as any);
    prisma.order.findUniqueOrThrow.mockResolvedValue({
      id: "o1",
      orderNumber: "ORD-1",
      branchId: "b1",
      type: "DINE_IN",
      notes: null,
      createdAt: new Date("2026-12-15T10:00:00Z"),
      table: { number: "5" },
      orderItems: [item("i1", "Çorba", false), item("i2", "Adana", false)],
    } as any);

    await service.fireHeldItems(scope, "o1", 2);

    expect(prisma.orderItem.findMany.mock.calls[0][0]!.where).toEqual({
      orderId: "o1",
      held: true,
      course: 2,
    });
    const upd = prisma.orderItem.updateMany.mock.calls[0][0] as any;
    expect(upd.where).toEqual({ id: { in: ["i2"] } });
    expect(upd.data.held).toBe(false);
    expect(upd.data.firedAt).toBeInstanceOf(Date);
    expect((prisma.order.update.mock.calls[0][0] as any).data.status).toBe("PREPARING");

    const payload = gateway.emitItemsFired.mock.calls[0][2];
    expect(payload.itemIds).toEqual(["i2"]);
    expect(payload.course).toBe(2);
    expect(payload.kitchenTicketSnapshot.items.map((i: any) => i.name)).toEqual(["Adana"]);
    expect(gateway.emitOrderUpdated).toHaveBeenCalled();
  });

  it("leaves a PREPARING order's status alone", async () => {
    prisma.order.findFirst.mockResolvedValue({ id: "o1", status: "PREPARING" } as any);
    prisma.orderItem.findMany.mockResolvedValue([{ id: "i2" }] as any);
    prisma.order.findUniqueOrThrow.mockResolvedValue({
      id: "o1",
      orderNumber: "ORD-1",
      branchId: "b1",
      type: "DINE_IN",
      createdAt: new Date(),
      table: null,
      orderItems: [],
    } as any);
    await service.fireHeldItems(scope, "o1");
    expect(prisma.order.update).not.toHaveBeenCalled();
  });

  it("refuses when nothing is held, and on a closed order", async () => {
    prisma.order.findFirst.mockResolvedValueOnce({ id: "o1", status: "PENDING" } as any);
    prisma.orderItem.findMany.mockResolvedValue([] as any);
    await expect(service.fireHeldItems(scope, "o1")).rejects.toThrow(/bekleyen ürün yok/);

    prisma.order.findFirst.mockResolvedValueOnce({ id: "o1", status: "PAID" } as any);
    await expect(service.fireHeldItems(scope, "o1")).rejects.toThrow(BadRequestException);
  });

  it("keeps held items off the first kitchen ticket", () => {
    const builder = new ReceiptSnapshotBuilder();
    const snap = builder.buildKitchenTicketSnapshot({
      order: ReceiptSnapshotBuilder.toBuilderOrder({
        id: "o1",
        orderNumber: "ORD-1",
        type: "DINE_IN",
        notes: null,
        createdAt: new Date(),
        table: null,
        orderItems: [item("i1", "Çorba", false), item("i2", "Adana", true)],
      }),
    });
    expect(snap.items.map((i) => i.name)).toEqual(["Çorba"]);
  });
});
