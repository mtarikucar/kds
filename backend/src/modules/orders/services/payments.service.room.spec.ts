import { BadRequestException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PaymentsService } from "./payments.service";
import {
  mockPrismaClient,
  MockPrismaClient,
} from "../../../common/test/prisma-mock.service";
import {
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
} from "../../../common/constants/order-status.enum";

describe("PaymentsService — oda hesabı (room charge)", () => {
  const TENANT = "t1";
  const ORDER = "o1";
  let prisma: MockPrismaClient;
  let hotelPms: any;
  let svc: PaymentsService;

  const order = {
    id: ORDER,
    orderNumber: "1042",
    tenantId: TENANT,
    branchId: "b1",
    tableId: null,
    type: "TAKEAWAY",
    status: OrderStatus.SERVED,
    totalAmount: new Prisma.Decimal("50"),
    discount: new Prisma.Decimal("0"),
    finalAmount: new Prisma.Decimal("50"),
    customerId: null,
    requiresApproval: false,
  };
  const posted = {
    transactionId: "tx-1",
    amount: 50,
    target: { reservationRef: "1:2", roomNumber: "101" },
  };

  beforeEach(() => {
    prisma = mockPrismaClient();
    (prisma.$transaction as any).mockImplementation(async (fn: any) =>
      fn(prisma),
    );
    (prisma.$queryRaw as any).mockResolvedValue([{ id: ORDER }]);
    (prisma.pendingSelfPayment.findMany as any).mockResolvedValue([]);
    (prisma.pendingSelfPayment.findFirst as any)?.mockResolvedValue?.(null);
    (prisma.order.findFirst as any).mockResolvedValue(order);
    (prisma.payment.findMany as any).mockResolvedValue([]);
    (prisma.payment.aggregate as any).mockResolvedValue({
      _sum: { amount: null },
    });
    (prisma.orderItem.findMany as any).mockResolvedValue([
      {
        id: "i1",
        parentOrderItemId: null,
        quantity: 1,
        subtotal: new Prisma.Decimal("50"),
        product: { name: "Kebap" },
      },
    ]);
    (prisma.payment.create as any).mockImplementation(
      async ({ data }: any) => ({ id: "pay-1", ...data }),
    );
    hotelPms = {
      post: jest.fn().mockResolvedValue(posted),
      recordPosting: jest.fn().mockResolvedValue({}),
      compensate: jest.fn().mockResolvedValue(undefined),
      cancelForPayment: jest.fn().mockResolvedValue(undefined),
    };
    svc = new PaymentsService(
      prisma as any,
      {
        findOneByTenant: jest.fn().mockResolvedValue(order),
        findOne: jest.fn(),
      } as any,
      {} as any,
      { buildReceiptSnapshot: jest.fn().mockReturnValue({}) } as any,
      { earnPointsFromOrder: jest.fn().mockResolvedValue(undefined) } as any,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      hotelPms,
    );
  });

  const dto = {
    amount: 50,
    method: PaymentMethod.ROOM,
    roomCharge: {
      reservationRef: "1:2",
      roomNumber: "101",
      guestName: "Eric Martin",
    },
  };

  it("needs a guest", async () => {
    await expect(
      svc.create(
        ORDER,
        { amount: 50, method: PaymentMethod.ROOM } as any,
        TENANT,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(hotelPms.post).not.toHaveBeenCalled();
  });

  it("posts to the folio, then records the payment and the posting", async () => {
    const payment: any = await svc.create(ORDER, dto as any, TENANT);
    expect(hotelPms.post).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: TENANT,
        amount: 50,
        alreadyPaid: 0,
        target: dto.roomCharge,
      }),
    );
    expect(payment.method).toBe("ROOM");
    expect(payment.transactionId).toBe("tx-1");
    expect(payment.notes).toBe("Oda 101 · Eric Martin");
    expect(hotelPms.recordPosting).toHaveBeenCalledWith(
      prisma,
      expect.objectContaining({ paymentId: "pay-1", posted }),
    );
    expect(hotelPms.compensate).not.toHaveBeenCalled();
  });

  it("records nothing when the PMS refuses", async () => {
    hotelPms.post.mockRejectedValue(
      new BadRequestException("HotelRunner: closed"),
    );
    await expect(svc.create(ORDER, dto as any, TENANT)).rejects.toThrow(
      /closed/,
    );
    expect(prisma.payment.create).not.toHaveBeenCalled();
    expect(hotelPms.compensate).not.toHaveBeenCalled();
  });

  it("takes the charge back off the folio if the till fails to record it", async () => {
    (prisma.payment.create as any).mockRejectedValue(new Error("db down"));
    await expect(svc.create(ORDER, dto as any, TENANT)).rejects.toThrow(
      /db down/,
    );
    expect(hotelPms.compensate).toHaveBeenCalledWith(
      TENANT,
      "b1",
      ORDER,
      posted,
    );
  });

  it("a refund cancels on the PMS first, and is refused if the PMS refuses", async () => {
    (prisma.payment.findFirst as any).mockResolvedValue({
      id: "pay-1",
      method: "ROOM",
      status: PaymentStatus.COMPLETED,
      orderId: ORDER,
      order,
    });
    hotelPms.cancelForPayment.mockRejectedValue(
      new BadRequestException("folio closed"),
    );
    await expect(
      svc.updateStatus("pay-1", PaymentStatus.REFUNDED, TENANT),
    ).rejects.toThrow(/folio closed/);
    expect(hotelPms.cancelForPayment).toHaveBeenCalledWith(TENANT, "pay-1");
    expect(prisma.payment.updateMany).not.toHaveBeenCalled();
  });
});
