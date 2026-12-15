import { BadRequestException, ConflictException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { ReservationDepositService } from "./reservation-deposit.service";
import {
  mockPrismaClient,
  MockPrismaClient,
} from "../../../common/test/prisma-mock.service";

describe("ReservationDepositService", () => {
  const scope = {
    tenantId: "t1",
    branchId: "b1",
    userId: "u1",
    role: "MANAGER",
  } as any;
  let prisma: MockPrismaClient;
  let svc: ReservationDepositService;

  function reservation(overrides: Partial<any> = {}) {
    return {
      id: "r1",
      reservationNumber: "R-1",
      customerName: "Ayşe",
      status: "CONFIRMED",
      branchId: "b1",
      date: new Date("2026-12-20T00:00:00Z"),
      depositStatus: null,
      depositAmount: null,
      depositMethod: null,
      depositAppliedAmount: null,
      depositRefundedAmount: null,
      ...overrides,
    };
  }

  beforeEach(() => {
    prisma = mockPrismaClient();
    (prisma.$transaction as unknown as jest.Mock).mockImplementation(
      async (fn: any) => fn(prisma),
    );
    (prisma.reservation.updateMany as unknown as jest.Mock).mockResolvedValue({
      count: 1,
    });
    (
      prisma.reservation.findFirstOrThrow as unknown as jest.Mock
    ).mockImplementation(async () => reservation({ depositStatus: "HELD" }));
    svc = new ReservationDepositService(prisma as any);
  });

  it("a cash deposit is held and goes into the drawer as CASH_IN", async () => {
    (prisma.reservation.findFirst as unknown as jest.Mock).mockResolvedValue(
      reservation(),
    );
    await svc.take(scope, "r1", { amount: 500, method: "CASH" });
    const claim = (prisma.reservation.updateMany as unknown as jest.Mock).mock
      .calls[0][0];
    expect(claim.data.depositStatus).toBe("HELD");
    expect(claim.data.depositMethod).toBe("CASH");
    const mv = (prisma.cashDrawerMovement.create as unknown as jest.Mock).mock
      .calls[0][0].data;
    expect(mv.type).toBe("CASH_IN");
    expect(new Prisma.Decimal(mv.amount).toFixed(2)).toBe("500.00");
    expect(mv.reason).toBe("RESERVATION_DEPOSIT");
    expect(mv.approvalStatus).toBe("APPROVED");
  });

  it("a card deposit does not touch the cash drawer", async () => {
    (prisma.reservation.findFirst as unknown as jest.Mock).mockResolvedValue(
      reservation(),
    );
    await svc.take(scope, "r1", { amount: 200, method: "CARD" });
    expect(prisma.cashDrawerMovement.create).not.toHaveBeenCalled();
  });

  it("refuses a second deposit and a deposit on a closed reservation", async () => {
    (prisma.reservation.findFirst as unknown as jest.Mock).mockResolvedValue(
      reservation({ depositStatus: "HELD" }),
    );
    await expect(
      svc.take(scope, "r1", { amount: 100, method: "CASH" }),
    ).rejects.toThrow(BadRequestException);
    (prisma.reservation.findFirst as unknown as jest.Mock).mockResolvedValue(
      reservation({ status: "COMPLETED" }),
    );
    await expect(
      svc.take(scope, "r1", { amount: 100, method: "CASH" }),
    ).rejects.toThrow(BadRequestException);
  });

  it("a held cash deposit is refunded in full with a CASH_OUT", async () => {
    (prisma.reservation.findFirst as unknown as jest.Mock).mockResolvedValue(
      reservation({
        depositStatus: "HELD",
        depositMethod: "CASH",
        depositAmount: new Prisma.Decimal("300"),
      }),
    );
    const res = await svc.refund(scope, "r1", {});
    expect(res.refundedAmount).toBe("300.00");
    const claim = (prisma.reservation.updateMany as unknown as jest.Mock).mock
      .calls[0][0];
    expect(claim.data.depositStatus).toBe("REFUNDED");
    const mv = (prisma.cashDrawerMovement.create as unknown as jest.Mock).mock
      .calls[0][0].data;
    expect(mv.type).toBe("CASH_OUT");
    expect(new Prisma.Decimal(mv.amount).toFixed(2)).toBe("300.00");
  });

  it("an applied deposit refunds only the part the bill did not use", async () => {
    (prisma.reservation.findFirst as unknown as jest.Mock).mockResolvedValue(
      reservation({
        depositStatus: "APPLIED",
        depositMethod: "CARD",
        depositAmount: new Prisma.Decimal("500"),
        depositAppliedAmount: new Prisma.Decimal("420"),
      }),
    );
    const res = await svc.refund(scope, "r1", {});
    expect(res.refundedAmount).toBe("80.00");
    const claim = (prisma.reservation.updateMany as unknown as jest.Mock).mock
      .calls[0][0];
    expect(claim.data.depositStatus).toBe("APPLIED");
    expect(prisma.cashDrawerMovement.create).not.toHaveBeenCalled();
  });

  it("refuses to refund a fully used deposit", async () => {
    (prisma.reservation.findFirst as unknown as jest.Mock).mockResolvedValue(
      reservation({
        depositStatus: "APPLIED",
        depositAmount: new Prisma.Decimal("100"),
        depositAppliedAmount: new Prisma.Decimal("100"),
      }),
    );
    await expect(svc.refund(scope, "r1", {})).rejects.toThrow(
      BadRequestException,
    );
  });

  it("forfeit keeps a held deposit and loses a race cleanly", async () => {
    (prisma.reservation.findFirst as unknown as jest.Mock).mockResolvedValue(
      reservation({ depositStatus: "HELD" }),
    );
    await svc.forfeit(scope, "r1");
    expect(
      (prisma.reservation.updateMany as unknown as jest.Mock).mock.calls[0][0]
        .data.depositStatus,
    ).toBe("FORFEITED");
    (prisma.reservation.updateMany as unknown as jest.Mock).mockResolvedValue({
      count: 0,
    });
    await expect(svc.forfeit(scope, "r1")).rejects.toThrow(ConflictException);
  });
});
