import * as bcrypt from "bcryptjs";
import { HttpException } from "@nestjs/common";
import { OrderControlService } from "./order-control.service";
import { OrderPermission, CONTROL_REQUIRED_CODE } from "./order-controls.constants";
import { OrdersService } from "../orders/services/orders.service";

const scope = {
  tenantId: "t1",
  branchId: "b1",
  userId: "u-waiter",
  role: "WAITER",
};

function makePrisma(opts: {
  user?: any;
  managers?: any[];
}) {
  return {
    user: {
      findFirst: jest.fn().mockResolvedValue(opts.user ?? null),
      findMany: jest.fn().mockResolvedValue(opts.managers ?? []),
      update: jest.fn().mockResolvedValue({}),
    },
    orderAuditEvent: { create: jest.fn().mockResolvedValue({}) },
  } as any;
}

const waiter = {
  id: "u-waiter",
  firstName: "Ali",
  lastName: "Garson",
  role: "WAITER",
  permissions: [] as string[],
  maxDiscountPercent: null as number | null,
};

async function expectControl(p: Promise<unknown>) {
  try {
    await p;
  } catch (e) {
    expect(e).toBeInstanceOf(HttpException);
    return (e as HttpException).getResponse() as any;
  }
  throw new Error("expected a control error");
}

describe("OrderControlService.authorize", () => {
  it("lets a manager cancel with a reason, without a PIN", async () => {
    const svc = new OrderControlService(
      makePrisma({ user: { ...waiter, id: "m", role: "MANAGER" } }),
    );
    const d = await svc.authorize(
      { ...scope, userId: "m", role: "MANAGER" },
      [{ permission: OrderPermission.ORDER_CANCEL, needsReason: true }],
      { reason: "Müşteri vazgeçti" },
    );
    expect(d.approver).toBeNull();
    expect(d.reason).toBe("Müşteri vazgeçti");
  });

  it("asks for reason AND approval in one error when a waiter cancels bare", async () => {
    const svc = new OrderControlService(makePrisma({ user: waiter }));
    const r = await expectControl(
      svc.authorize(scope, [
        { permission: OrderPermission.ORDER_CANCEL, needsReason: true },
      ]),
    );
    expect(r.code).toBe(CONTROL_REQUIRED_CODE);
    expect(r.needReason).toBe(true);
    expect(r.needApproval).toBe(true);
  });

  it("accepts a branch manager's PIN and names the approver", async () => {
    const hash = await bcrypt.hash("4321", 4);
    const svc = new OrderControlService(
      makePrisma({
        user: waiter,
        managers: [
          { id: "m1", firstName: "Ayşe", lastName: "Müdür", role: "MANAGER", approvalPinHash: hash },
        ],
      }),
    );
    const d = await svc.authorize(
      scope,
      [{ permission: OrderPermission.ITEM_VOID, needsReason: true }],
      { reason: "Yanlış sipariş", approverPin: "4321" },
    );
    expect(d.approver).toEqual({ id: "m1", name: "Ayşe Müdür", role: "MANAGER" });
  });

  it("rejects a wrong PIN and locks after repeated misses", async () => {
    const hash = await bcrypt.hash("4321", 4);
    const svc = new OrderControlService(
      makePrisma({
        user: waiter,
        managers: [{ id: "m1", firstName: "A", lastName: "B", role: "MANAGER", approvalPinHash: hash }],
      }),
    );
    const act = [{ permission: OrderPermission.ITEM_VOID, needsReason: true }];
    for (let i = 0; i < 5; i++) {
      const r = await expectControl(
        svc.authorize(scope, act, { reason: "x", approverPin: "0000" }),
      );
      expect(r.wrongPin).toBe(true);
    }
    const locked = await expectControl(
      svc.authorize(scope, act, { reason: "x", approverPin: "4321" }),
    );
    expect(locked.locked).toBe(true);
  });

  it("honours a granted permission and its discount cap", async () => {
    const svc = new OrderControlService(
      makePrisma({
        user: { ...waiter, permissions: ["ORDER_DISCOUNT"], maxDiscountPercent: 10 },
      }),
    );
    await expect(
      svc.authorize(scope, [
        { permission: OrderPermission.ORDER_DISCOUNT, needsReason: false, discountPercent: 10 },
      ]),
    ).resolves.toBeDefined();
    const r = await expectControl(
      svc.authorize(scope, [
        { permission: OrderPermission.ORDER_DISCOUNT, needsReason: false, discountPercent: 25 },
      ]),
    );
    expect(r.needApproval).toBe(true);
    expect(r.needReason).toBe(false);
  });
});

describe("OrdersService.diffForControl", () => {
  const svc = Object.create(OrdersService.prototype) as any;
  const order = {
    discount: 0,
    totalAmount: 300,
    status: "PREPARING",
    orderItems: [
      { productId: "p1", quantity: 2, subtotal: 200, isComplimentary: false, product: { name: "Köfte" } },
      { productId: "p2", quantity: 1, subtotal: 100, isComplimentary: false, product: { name: "Tatlı" } },
    ],
  };

  it("adding items is not controlled", () => {
    const r = svc.diffForControl(order, {}, [
      { productId: "p1", quantity: 3, subtotal: 300 },
      { productId: "p2", quantity: 1, subtotal: 100 },
    ]);
    expect(r.actions).toHaveLength(0);
  });

  it("dropping a unit is a void valued at the stored price", () => {
    const r = svc.diffForControl(order, {}, [
      { productId: "p1", quantity: 1, subtotal: 100 },
      { productId: "p2", quantity: 1, subtotal: 100 },
    ]);
    expect(r.actions.map((a: any) => a.permission)).toEqual([OrderPermission.ITEM_VOID]);
    expect(r.events[0].amount).toBe(100);
  });

  it("turning a line into ikram is a comp, not a void", () => {
    const r = svc.diffForControl(order, {}, [
      { productId: "p1", quantity: 2, subtotal: 200 },
      { productId: "p2", quantity: 1, subtotal: 0, isComplimentary: true, listUnitPrice: 100 },
    ]);
    expect(r.actions.map((a: any) => a.permission)).toEqual([OrderPermission.ITEM_COMP]);
    expect(r.events[0].amount).toBe(100);
  });

  it("values a dropped combo by its components (the parent itself is 0₺)", () => {
    const combo = {
      ...order,
      orderItems: [
        { id: "m", productId: "menu", quantity: 2, subtotal: 0, product: { name: "Menü" } },
        { id: "c1", productId: "p1", quantity: 1, subtotal: 120, parentOrderItemId: "m" },
        { id: "c2", productId: "p2", quantity: 1, subtotal: 80, parentOrderItemId: "m" },
      ],
    };
    const r = svc.diffForControl(combo, {}, [{ productId: "menu", quantity: 1, subtotal: 0 }]);
    expect(r.actions.map((a: any) => a.permission)).toEqual([OrderPermission.ITEM_VOID]);
    expect(r.events[0].amount).toBe(100);
  });

  it("a bigger discount is controlled, a smaller one is not", () => {
    expect(svc.diffForControl(order, { discount: 30, totalAmount: 300 }).actions[0].discountPercent).toBeCloseTo(10);
    expect(svc.diffForControl({ ...order, discount: 50 }, { discount: 20 }).actions).toHaveLength(0);
  });
});
