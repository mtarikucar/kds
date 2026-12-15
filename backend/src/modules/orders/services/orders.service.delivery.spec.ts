import { BadRequestException } from "@nestjs/common";
import { OrdersService } from "./orders.service";
import { OrderType } from "../../../common/constants/order-status.enum";

/** Paket servis: address rule and customer linking on create. */
describe("OrdersService — delivery orders", () => {
  const scope: any = {
    tenantId: "t1",
    branchId: "b1",
    userId: "u1",
    role: "WAITER",
  };
  const make = (prisma: any) => {
    const svc = Object.create(OrdersService.prototype) as any;
    svc.prisma = prisma;
    svc.logger = { warn: jest.fn() };
    return svc;
  };

  it("refuses a delivery order without an address", async () => {
    const svc = make({});
    await expect(
      svc.create(scope, {
        type: OrderType.DELIVERY,
        items: [{ productId: "p", quantity: 1 }],
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it("links an existing customer by phone and remembers the new address", async () => {
    const prisma = {
      customer: {
        findFirst: jest.fn().mockResolvedValue({ id: "cu1" }),
        update: jest.fn(),
        create: jest.fn(),
      },
    };
    const id = await make(prisma).resolveDeliveryCustomer("t1", {
      type: OrderType.DELIVERY,
      customerPhone: "+905551112233",
      deliveryAddress: "  Yeni adres 7 ",
    });
    expect(id).toBe("cu1");
    expect(prisma.customer.update).toHaveBeenCalledWith({
      where: { id: "cu1" },
      data: { address: "Yeni adres 7" },
    });
    expect(prisma.customer.create).not.toHaveBeenCalled();
  });

  it("creates the customer on the first phone order", async () => {
    const prisma = {
      customer: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({ id: "cu2" }),
      },
    };
    const id = await make(prisma).resolveDeliveryCustomer("t1", {
      type: OrderType.DELIVERY,
      customerPhone: "+905551112233",
      customerName: "Mehmet",
      deliveryAddress: "Adres",
    });
    expect(id).toBe("cu2");
    expect(prisma.customer.create.mock.calls[0][0].data).toMatchObject({
      tenantId: "t1",
      phone: "+905551112233",
      name: "Mehmet",
      address: "Adres",
    });
  });

  it("never links a customer for non-delivery orders, and never throws", async () => {
    const prisma = {
      customer: { findFirst: jest.fn().mockRejectedValue(new Error("db")) },
    };
    const svc = make(prisma);
    expect(
      await svc.resolveDeliveryCustomer("t1", {
        type: OrderType.TAKEAWAY,
        customerPhone: "+90555",
      }),
    ).toBeNull();
    expect(
      await svc.resolveDeliveryCustomer("t1", {
        type: OrderType.DELIVERY,
        customerPhone: "+905551112233",
        deliveryAddress: "x",
      }),
    ).toBeNull();
  });
});
