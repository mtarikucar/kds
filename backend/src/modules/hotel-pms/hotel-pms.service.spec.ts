import { BadRequestException } from "@nestjs/common";
import { HotelPmsService } from "./hotel-pms.service";

describe("HotelPmsService", () => {
  let prisma: any;
  let client: any;
  let settings: any;
  let svc: HotelPmsService;
  const cfg = {
    hrId: "678",
    posId: "9",
    token: "t",
    departmentId: "HR:37",
    revenueAccountId: null,
  };

  beforeEach(() => {
    prisma = {
      pmsPosting: {
        create: jest.fn().mockResolvedValue({}),
        findFirst: jest.fn(),
        update: jest.fn().mockResolvedValue({}),
        findUnique: jest.fn(),
      },
    };
    client = {
      post: jest.fn().mockResolvedValue(undefined),
      cancel: jest.fn().mockResolvedValue(undefined),
      inHouse: jest.fn().mockResolvedValue([]),
    };
    settings = {
      client: jest.fn().mockResolvedValue({ cfg, client }),
      load: jest.fn().mockResolvedValue(cfg),
    };
    svc = new HotelPmsService(prisma, settings);
  });

  it("refuses when HotelRunner is not set up", async () => {
    settings.client.mockResolvedValue(null);
    await expect(svc.listInHouse("t1")).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it("posts the bill to the guest's folio with the outlet's POS id", async () => {
    const out = await svc.post({
      tenantId: "t1",
      order: { id: "o1", orderNumber: "1042", discount: 0 },
      items: [{ id: "a", quantity: 1, subtotal: "50", productName: "Kebap" }],
      alreadyPaid: 0,
      amount: 50,
      target: { reservationRef: "41749:25238942", roomNumber: "102" },
    });
    const body = client.post.mock.calls[0][0];
    expect(body).toMatchObject({
      transaction_id: out.transactionId,
      invoice_number: "1042",
      pos_id: "9",
      reservation_id_customer_id: "41749:25238942",
    });
    expect(body.posts[0]).toMatchObject({
      product_name: "Kebap",
      amount: 50,
      department_id: "HR:37",
    });
  });

  it("turns a PMS refusal into a 400 so the payment is not recorded", async () => {
    client.post.mockRejectedValue(new Error("HotelRunner: reservation closed"));
    await expect(
      svc.post({
        tenantId: "t1",
        order: { id: "o1", orderNumber: "1", discount: 0 },
        items: [],
        alreadyPaid: 0,
        amount: 10,
        target: { reservationRef: "1:2" },
      }),
    ).rejects.toThrow(/reservation closed/);
  });

  it("compensate cancels the posting; a failed cancel is kept for a retry", async () => {
    const posted = {
      transactionId: "tx1",
      amount: 10,
      target: { reservationRef: "1:2" },
    };
    await svc.compensate("t1", "b1", "o1", posted);
    expect(client.cancel).toHaveBeenCalledWith("9", "tx1");
    expect(prisma.pmsPosting.create).not.toHaveBeenCalled();

    client.cancel.mockRejectedValueOnce(new Error("down"));
    await svc.compensate("t1", "b1", "o1", posted);
    expect(prisma.pmsPosting.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: "CANCEL_FAILED",
          transactionId: "tx1",
        }),
      }),
    );
  });

  it("cancelForPayment cancels on the PMS and marks the row cancelled", async () => {
    prisma.pmsPosting.findFirst.mockResolvedValue({
      id: "p1",
      transactionId: "tx1",
      status: "POSTED",
    });
    await svc.cancelForPayment("t1", "pay1");
    expect(client.cancel).toHaveBeenCalledWith("9", "tx1");
    expect(prisma.pmsPosting.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: "CANCELLED" }),
      }),
    );
  });

  it("cancelForPayment refuses (keeps the row posted) when the PMS says no", async () => {
    prisma.pmsPosting.findFirst.mockResolvedValue({
      id: "p1",
      transactionId: "tx1",
      status: "POSTED",
    });
    client.cancel.mockRejectedValue(new Error("folio closed"));
    await expect(svc.cancelForPayment("t1", "pay1")).rejects.toThrow(
      /folio closed/,
    );
    expect(prisma.pmsPosting.update).not.toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: "CANCELLED" }),
      }),
    );
  });
});
