import { BadRequestException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import {
  pointsForAmount,
  refundLoyaltyPoints,
  spendLoyaltyPoints,
} from "./loyalty-tender";

const tx = (balance: number, updated = 1) =>
  ({
    customer: {
      findFirst: jest.fn().mockResolvedValue({ loyaltyPoints: balance }),
      updateMany: jest.fn().mockResolvedValue({ count: updated }),
    },
    loyaltyTransaction: {
      create: jest.fn().mockResolvedValue({}),
      findFirst: jest.fn().mockResolvedValue(null),
    },
    posSettings: { findFirst: jest.fn().mockResolvedValue(null) },
  }) as any;

const args = {
  tenantId: "t",
  customerId: "c",
  amount: new Prisma.Decimal("12.50"),
  orderId: "o",
  paymentId: "p",
};

describe("loyalty tender (puanla ödeme)", () => {
  it("converts lira to points at 10 points per lira", () => {
    expect(pointsForAmount("12.50")).toBe(125);
    expect(() => pointsForAmount("12.55")).toThrow(BadRequestException);
  });

  it("spends points with a guarded decrement and logs a REDEEMED row", async () => {
    const t = tx(500);
    await spendLoyaltyPoints(t, args);
    expect(t.customer.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ loyaltyPoints: { gte: 125 } }),
        data: { loyaltyPoints: { decrement: 125 } },
      }),
    );
    expect(t.loyaltyTransaction.create.mock.calls[0][0].data).toMatchObject({
      type: "REDEEMED",
      points: -125,
      balanceBefore: 500,
      balanceAfter: 375,
    });
  });

  it("refuses when the balance is short", async () => {
    await expect(spendLoyaltyPoints(tx(100, 0), args)).rejects.toThrow(
      BadRequestException,
    );
  });

  it("uses the business's own point value", async () => {
    const t = tx(500);
    t.posSettings.findFirst.mockResolvedValue({
      loyaltySettings: { currencyPerPoint: 0.5 },
    });
    await spendLoyaltyPoints(t, args); // 12.50 / 0.50 = 25 points
    expect(t.loyaltyTransaction.create.mock.calls[0][0].data.points).toBe(-25);
  });

  it("refunds exactly what the payment spent, even after a rate change", async () => {
    const t = tx(375);
    t.loyaltyTransaction.findFirst.mockResolvedValue({ points: -125 });
    t.posSettings.findFirst.mockResolvedValue({
      loyaltySettings: { currencyPerPoint: 1 },
    });
    await refundLoyaltyPoints(t, args);
    expect(t.customer.updateMany.mock.calls[0][0].data).toEqual({
      loyaltyPoints: { increment: 125 },
    });
  });

  it("gives points back on refund", async () => {
    const t = tx(375);
    await refundLoyaltyPoints(t, args);
    expect(t.customer.updateMany.mock.calls[0][0].data).toEqual({
      loyaltyPoints: { increment: 125 },
    });
    expect(t.loyaltyTransaction.create.mock.calls[0][0].data).toMatchObject({
      points: 125,
      balanceAfter: 500,
    });
  });
});
