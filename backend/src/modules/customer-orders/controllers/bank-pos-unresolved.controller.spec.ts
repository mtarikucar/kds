import { BadRequestException, NotFoundException } from "@nestjs/common";
import { BankPosUnresolvedController } from "./bank-pos-unresolved.controller";

const scope = { tenantId: "t1", branchId: "b1", userId: "u1", role: "MANAGER" } as any;

const build = (row: any) => {
  const prisma: any = {
    pendingSelfPayment: {
      findMany: jest.fn().mockResolvedValue(row ? [row] : []),
      findFirst: jest.fn().mockResolvedValue(row),
      findUnique: jest.fn().mockResolvedValue({ status: "SUCCEEDED" }),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    order: {
      findMany: jest.fn().mockResolvedValue([
        { id: "o1", orderNumber: "A-1", status: "SERVED", table: { number: "5" } },
      ]),
    },
  };
  const webhook: any = { handleWebhookSuccess: jest.fn().mockResolvedValue(undefined) };
  return { ctl: new BankPosUnresolvedController(prisma, webhook), prisma, webhook };
};

const intent = {
  merchantOid: "SP1",
  amount: "120.00",
  status: "EXPIRED",
  createdAt: new Date(),
  customerPhone: null,
  itemsByOrder: [{ orderId: "o1", items: [] }],
};

describe("BankPosUnresolvedController", () => {
  it("lists only this branch's bank attempts with an open order", async () => {
    const { ctl, prisma } = build(intent);
    const out = await ctl.list(scope);
    expect(prisma.pendingSelfPayment.findMany.mock.calls[0][0].where).toMatchObject({
      tenantId: "t1",
      branchId: "b1",
      gateway: "bank",
    });
    expect(out).toEqual([
      expect.objectContaining({
        merchantOid: "SP1",
        amount: 120,
        orders: [{ id: "o1", orderNumber: "A-1", status: "SERVED", tableNumber: "5" }],
      }),
    ]);
  });

  it("settles through the bank callback path when staff marks it paid", async () => {
    const { ctl, webhook } = build(intent);
    await expect(ctl.markPaid(scope, "SP1")).resolves.toEqual({
      status: "SUCCEEDED",
      failureReason: null,
    });
    expect(webhook.handleWebhookSuccess).toHaveBeenCalledWith("SP1", expect.any(String));
  });

  it("closes the attempt as not paid", async () => {
    const { ctl, prisma } = build(intent);
    await ctl.markNotPaid(scope, "SP1");
    expect(prisma.pendingSelfPayment.updateMany.mock.calls[0][0].data.status).toBe("FAILED");
  });

  it("refuses unknown or already-paid attempts", async () => {
    await expect(build(null).ctl.markPaid(scope, "X")).rejects.toThrow(NotFoundException);
    await expect(
      build({ ...intent, status: "SUCCEEDED" }).ctl.markPaid(scope, "SP1"),
    ).rejects.toThrow(BadRequestException);
  });
});
