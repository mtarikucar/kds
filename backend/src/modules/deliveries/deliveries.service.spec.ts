import { BadRequestException, ForbiddenException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { DeliveriesService, DeliveryStatus } from "./deliveries.service";
import { UserRole } from "../../common/constants/roles.enum";
import { BranchScope } from "../../common/scoping/branch-scope";

const scope = (over: Partial<BranchScope> = {}): BranchScope => ({
  tenantId: "t1",
  branchId: "b1",
  userId: "u-staff",
  role: UserRole.WAITER,
  ...over,
});

const row = (over: Record<string, any> = {}) => ({
  id: "o1",
  orderNumber: "ORD-1",
  status: "READY",
  source: null,
  customerName: "Ayşe",
  customerPhone: "+905551112233",
  deliveryAddress: "Atatürk Cd. 5",
  deliveryStatus: null,
  courierId: null,
  courier: null,
  courierAssignedAt: null,
  dispatchedAt: null,
  deliveredAt: null,
  finalAmount: new Prisma.Decimal("250"),
  notes: null,
  createdAt: new Date(),
  branchId: "b1",
  tenantId: "t1",
  payments: [],
  ...over,
});

describe("DeliveriesService", () => {
  let prisma: any;
  let gateway: any;
  let sync: any;
  let svc: DeliveriesService;

  beforeEach(() => {
    prisma = {
      order: {
        findFirst: jest.fn(),
        findMany: jest.fn(),
        update: jest.fn(async ({ data }: any) => row({ ...data })),
        groupBy: jest.fn().mockResolvedValue([]),
      },
      user: { findFirst: jest.fn(), findMany: jest.fn() },
      customer: { findFirst: jest.fn() },
    };
    gateway = { emitOrderStatusChange: jest.fn() };
    sync = { syncCourierDispatch: jest.fn().mockResolvedValue(undefined) };
    svc = new DeliveriesService(prisma, gateway, sync);
  });

  it("assigns an active courier of the same branch", async () => {
    prisma.order.findFirst.mockResolvedValue(row());
    prisma.user.findFirst.mockResolvedValue({
      id: "c1",
      primaryBranchId: "b1",
    });
    const out = await svc.assign(scope(), "o1", "c1");
    const data = prisma.order.update.mock.calls[0][0].data;
    expect(data.courierId).toBe("c1");
    expect(data.deliveryStatus).toBe(DeliveryStatus.ASSIGNED);
    expect(out.remainingDue).toBe(250);
    expect(gateway.emitOrderStatusChange).toHaveBeenCalledWith(
      "t1",
      "b1",
      "o1",
      "READY",
    );
  });

  it("refuses a courier from another branch", async () => {
    prisma.order.findFirst.mockResolvedValue(row());
    prisma.user.findFirst.mockResolvedValue({
      id: "c1",
      primaryBranchId: "b2",
    });
    await expect(svc.assign(scope(), "o1", "c1")).rejects.toThrow(
      BadRequestException,
    );
  });

  it("dispatch needs a courier, then marks on-the-way and tells the platform", async () => {
    prisma.order.findFirst.mockResolvedValueOnce(row());
    await expect(svc.dispatch(scope(), "o1")).rejects.toThrow(
      /Assign a courier/,
    );

    prisma.order.findFirst.mockResolvedValueOnce(
      row({
        courierId: "c1",
        deliveryStatus: "ASSIGNED",
        source: "YEMEKSEPETI",
      }),
    );
    await svc.dispatch(scope(), "o1");
    const data = prisma.order.update.mock.calls[0][0].data;
    expect(data.deliveryStatus).toBe(DeliveryStatus.ON_THE_WAY);
    expect(data.dispatchedAt).toBeInstanceOf(Date);
    expect(sync.syncCourierDispatch).toHaveBeenCalledWith("o1");
  });

  it("a courier can only move their own run", async () => {
    prisma.order.findFirst.mockResolvedValue(
      row({ courierId: "c2", deliveryStatus: "ASSIGNED" }),
    );
    await expect(
      svc.dispatch(scope({ role: UserRole.COURIER, userId: "c1" }), "o1"),
    ).rejects.toThrow(ForbiddenException);
  });

  it("delivered moves an unpaid order to SERVED and stamps the times", async () => {
    prisma.order.findFirst.mockResolvedValue(
      row({
        courierId: "c1",
        deliveryStatus: "ON_THE_WAY",
        dispatchedAt: new Date(),
      }),
    );
    await svc.markDelivered(
      scope({ role: UserRole.COURIER, userId: "c1" }),
      "o1",
    );
    const data = prisma.order.update.mock.calls[0][0].data;
    expect(data.deliveryStatus).toBe(DeliveryStatus.DELIVERED);
    expect(data.status).toBe("SERVED");
    expect(data.deliveredAt).toBeInstanceOf(Date);
  });

  it("delivered leaves a paid order paid", async () => {
    prisma.order.findFirst.mockResolvedValue(
      row({ status: "PAID", courierId: "c1", deliveryStatus: "ON_THE_WAY" }),
    );
    await svc.markDelivered(scope(), "o1");
    expect(prisma.order.update.mock.calls[0][0].data.status).toBeUndefined();
  });

  it("board hides paid un-dispatched orders and served platform orders", async () => {
    prisma.order.findMany.mockResolvedValue([
      row({ id: "a" }),
      row({ id: "b", status: "PAID" }),
      row({ id: "c", status: "SERVED", source: "GETIR" }),
      row({
        id: "d",
        status: "PAID",
        deliveryStatus: "DELIVERED",
        courierId: "c1",
      }),
    ]);
    const out = await svc.listBoard(scope());
    expect(out.map((o) => o.id)).toEqual(["a", "d"]);
  });

  it("courier report sums runs, minutes and cash to hand in", async () => {
    const t0 = new Date("2026-12-15T12:00:00Z");
    const courier = { id: "c1", firstName: "Ali", lastName: "Kurye" };
    prisma.order.findMany.mockResolvedValue([
      row({
        id: "a",
        courierId: "c1",
        courier,
        deliveryStatus: "DELIVERED",
        dispatchedAt: t0,
        deliveredAt: new Date(t0.getTime() + 20 * 60000),
      }),
      row({
        id: "b",
        courierId: "c1",
        courier,
        deliveryStatus: "DELIVERED",
        dispatchedAt: t0,
        deliveredAt: new Date(t0.getTime() + 30 * 60000),
        payments: [
          {
            amount: new Prisma.Decimal("250"),
            status: "COMPLETED",
            method: "CARD",
          },
        ],
      }),
      row({ id: "c", courierId: "c1", courier, deliveryStatus: "ON_THE_WAY" }),
    ]);
    const out = await svc.courierReport(
      scope(),
      "2026-12-15T00:00:00Z",
      "2026-12-15T23:59:00Z",
    );
    expect(out.couriers).toEqual([
      {
        courierId: "c1",
        courierName: "Ali Kurye",
        runs: 3,
        delivered: 2,
        totalAmount: 750,
        unpaidAmount: 500,
        averageMinutes: 25,
      },
    ]);
  });

  it("customer lookup falls back to the last delivery address", async () => {
    prisma.customer.findFirst.mockResolvedValue({
      id: "cu1",
      name: "Ayşe",
      phone: "+905551112233",
      address: null,
      totalOrders: 3,
    });
    prisma.order.findFirst.mockResolvedValue({
      deliveryAddress: "Eski adres",
      createdAt: new Date(),
    });
    const out = await svc.lookupCustomer(scope(), "+905551112233");
    expect(out?.address).toBe("Eski adres");
  });
});
