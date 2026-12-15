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

/** Cari hesap (veresiye): ACCOUNT-method payments and their refunds. */
describe("PaymentsService — cari hesap (ACCOUNT)", () => {
  const TENANT_ID = "tenant-1";
  const ORDER_ID = "order-1";
  const CUSTOMER_ID = "11111111-1111-4111-8111-111111111111";

  let prisma: MockPrismaClient;
  let svc: PaymentsService;

  const order = {
    id: ORDER_ID,
    tenantId: TENANT_ID,
    branchId: "branch-1",
    tableId: null,
    type: "TAKEAWAY",
    status: OrderStatus.READY,
    totalAmount: new Prisma.Decimal("150.00"),
    discount: new Prisma.Decimal("0"),
    finalAmount: new Prisma.Decimal("150.00"),
    customerId: null,
    requiresApproval: false,
  };

  beforeEach(() => {
    prisma = mockPrismaClient();
    (prisma.$transaction as unknown as jest.Mock).mockImplementation(
      async (fn: any) => (typeof fn === "function" ? fn(prisma) : fn),
    );
    (prisma.$queryRaw as unknown as jest.Mock).mockResolvedValue([
      { id: ORDER_ID },
    ]);
    (
      prisma.pendingSelfPayment.findMany as unknown as jest.Mock
    ).mockResolvedValue([]);
    (prisma.order.findFirst as unknown as jest.Mock).mockResolvedValue(order);
    (prisma.payment.aggregate as unknown as jest.Mock)
      .mockResolvedValueOnce({ _sum: { amount: null } })
      .mockResolvedValue({ _sum: { amount: new Prisma.Decimal("0") } });
    (prisma.payment.create as unknown as jest.Mock).mockResolvedValue({
      id: "pay-1",
      orderId: ORDER_ID,
      amount: new Prisma.Decimal("150.00"),
      method: PaymentMethod.ACCOUNT,
      status: PaymentStatus.COMPLETED,
    });
    (prisma.customer.findFirst as unknown as jest.Mock).mockResolvedValue({
      id: CUSTOMER_ID,
    });
    (
      prisma.customerAccountEntry.create as unknown as jest.Mock
    ).mockImplementation(async ({ data }: any) => ({ id: "entry-1", ...data }));

    svc = new PaymentsService(
      prisma as any,
      {
        findOne: jest.fn().mockResolvedValue(order),
        findOneByTenant: jest.fn().mockResolvedValue(order),
      } as any,
      {} as any,
      { buildReceiptSnapshot: jest.fn().mockReturnValue({}) } as any,
      { earnPointsFromOrder: jest.fn() } as any,
      { createFromOrder: jest.fn(), createFromPayment: jest.fn() } as any,
      {
        findByTenant: jest
          .fn()
          .mockResolvedValue({ autoGenerateInvoice: false }),
      } as any,
      {} as any,
      { emitPaymentSuccess: jest.fn() } as any,
    );
  });

  it("refuses ACCOUNT without a customer", async () => {
    await expect(
      svc.create(
        ORDER_ID,
        { amount: 150, method: PaymentMethod.ACCOUNT } as any,
        TENANT_ID,
      ),
    ).rejects.toThrow(/customer must be selected/i);
    expect(prisma.payment.create).not.toHaveBeenCalled();
  });

  it("refuses HOUSE through the normal payment endpoint", async () => {
    await expect(
      svc.create(
        ORDER_ID,
        { amount: 150, method: PaymentMethod.HOUSE } as any,
        TENANT_ID,
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it("charges the customer's account in the payment transaction", async () => {
    (prisma.customer.update as unknown as jest.Mock).mockResolvedValue({
      accountBalance: new Prisma.Decimal("250.00"),
      creditLimit: null,
    });

    await svc.create(
      ORDER_ID,
      {
        amount: 150,
        method: PaymentMethod.ACCOUNT,
        customerId: CUSTOMER_ID,
      } as any,
      TENANT_ID,
      "user-1",
    );

    const payData = (prisma.payment.create as jest.Mock).mock.calls[0][0].data;
    expect(payData.customerId).toBe(CUSTOMER_ID);
    expect(payData.method).toBe("ACCOUNT");
    expect(
      (
        prisma.customer.update as jest.Mock
      ).mock.calls[0][0].data.accountBalance.increment.toString(),
    ).toBe("150");
    const entry = (prisma.customerAccountEntry.create as jest.Mock).mock
      .calls[0][0].data;
    expect(entry).toMatchObject({
      type: "CHARGE",
      customerId: CUSTOMER_ID,
      paymentId: "pay-1",
      orderId: ORDER_ID,
      createdById: "user-1",
    });
    expect(entry.balanceAfter.toString()).toBe("250");
  });

  it("rolls back when the credit limit would be exceeded", async () => {
    (prisma.customer.update as unknown as jest.Mock).mockResolvedValue({
      accountBalance: new Prisma.Decimal("650.00"),
      creditLimit: new Prisma.Decimal("500.00"),
    });

    await expect(
      svc.create(
        ORDER_ID,
        {
          amount: 150,
          method: PaymentMethod.ACCOUNT,
          customerId: CUSTOMER_ID,
        } as any,
        TENANT_ID,
      ),
    ).rejects.toThrow(
      /Credit limit exceeded: balance 500.00 \+ 150.00 > limit 500.00/,
    );
    expect(prisma.customerAccountEntry.create).not.toHaveBeenCalled();
  });
});
