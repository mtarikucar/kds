import { BadRequestException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import {
  mockPrismaClient,
  MockPrismaClient,
} from "../../../common/test/prisma-mock.service";
import { reverseAccountCharge } from "./customer-account.ledger";
import { CustomerAccountService } from "./customer-account.service";

const scope = {
  tenantId: "t1",
  branchId: "b1",
  userId: "u1",
  role: "MANAGER",
};

describe("cari hesap ledger", () => {
  let prisma: MockPrismaClient;
  beforeEach(() => {
    prisma = mockPrismaClient();
    (prisma.$transaction as unknown as jest.Mock).mockImplementation(
      async (fn: any) => fn(prisma),
    );
    (
      prisma.customerAccountEntry.create as unknown as jest.Mock
    ).mockImplementation(async ({ data }: any) => ({ id: "e", ...data }));
  });

  it("reverses a refunded charge once", async () => {
    (
      prisma.customerAccountEntry.findMany as unknown as jest.Mock
    ).mockResolvedValue([
      {
        type: "CHARGE",
        amount: new Prisma.Decimal("80"),
        customerId: "c1",
        branchId: "b1",
        orderId: "o1",
      },
    ]);
    (prisma.customer.update as unknown as jest.Mock).mockResolvedValue({
      accountBalance: new Prisma.Decimal("20"),
    });

    const out = await reverseAccountCharge(prisma as any, "t1", "pay-1");

    expect(out).toMatchObject({ type: "REVERSAL", paymentId: "pay-1" });
    expect(
      (
        prisma.customer.update as jest.Mock
      ).mock.calls[0][0].data.accountBalance.decrement.toString(),
    ).toBe("80");
  });

  it("does nothing for a payment that never charged an account, or was already reversed", async () => {
    (
      prisma.customerAccountEntry.findMany as unknown as jest.Mock
    ).mockResolvedValueOnce([]);
    expect(await reverseAccountCharge(prisma as any, "t1", "p")).toBeNull();

    (
      prisma.customerAccountEntry.findMany as unknown as jest.Mock
    ).mockResolvedValueOnce([
      { type: "CHARGE", amount: new Prisma.Decimal("5"), customerId: "c1" },
      { type: "REVERSAL", amount: new Prisma.Decimal("5"), customerId: "c1" },
    ]);
    expect(await reverseAccountCharge(prisma as any, "t1", "p")).toBeNull();
    expect(prisma.customer.update).not.toHaveBeenCalled();
  });

  describe("collect", () => {
    let svc: CustomerAccountService;
    beforeEach(() => {
      svc = new CustomerAccountService(prisma as any);
      (prisma.customer.findFirst as unknown as jest.Mock).mockResolvedValue({
        id: "c1",
        name: "Ahmet Usta",
      });
      (
        prisma.customerAccountEntry.findFirst as unknown as jest.Mock
      ).mockResolvedValue(null);
    });

    it("lowers the balance and puts a cash collection in the drawer", async () => {
      (prisma.customer.update as unknown as jest.Mock).mockResolvedValue({
        accountBalance: new Prisma.Decimal("50"),
      });

      const entry = await svc.collect(scope, "c1", {
        amount: 100,
        method: "CASH",
        idempotencyKey: "key-12345",
      });

      expect(entry).toMatchObject({
        type: "COLLECTION",
        method: "CASH",
        createdById: "u1",
        branchId: "b1",
      });
      expect(entry.balanceAfter.toString()).toBe("50");
      const mv = (prisma.cashDrawerMovement.create as jest.Mock).mock
        .calls[0][0].data;
      expect(mv).toMatchObject({
        type: "CASH_IN",
        approvalStatus: "APPROVED",
        branchId: "b1",
        userId: "u1",
      });
      expect(mv.amount.toString()).toBe("100");
    });

    it("card collections do not touch the cash drawer", async () => {
      (prisma.customer.update as unknown as jest.Mock).mockResolvedValue({
        accountBalance: new Prisma.Decimal("0"),
      });
      await svc.collect(scope, "c1", { amount: 100, method: "CARD" });
      expect(prisma.cashDrawerMovement.create).not.toHaveBeenCalled();
    });

    it("refuses to collect more than the customer owes", async () => {
      (prisma.customer.update as unknown as jest.Mock).mockResolvedValue({
        accountBalance: new Prisma.Decimal("-30"),
      });
      await expect(
        svc.collect(scope, "c1", { amount: 100, method: "CASH" }),
      ).rejects.toThrow(BadRequestException);
      expect(prisma.customerAccountEntry.create).not.toHaveBeenCalled();
    });

    it("returns the existing entry on an idempotent retry", async () => {
      (
        prisma.customerAccountEntry.findFirst as unknown as jest.Mock
      ).mockResolvedValue({
        id: "old",
      });
      const out = await svc.collect(scope, "c1", {
        amount: 100,
        method: "CASH",
        idempotencyKey: "key-12345",
      });
      expect(out).toEqual({ id: "old" });
      expect(prisma.customer.update).not.toHaveBeenCalled();
    });
  });
});
