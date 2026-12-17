import { Prisma } from "@prisma/client";
import * as bcrypt from "bcryptjs";
import { PrivacyService, ANONYMIZED_NAME } from "./privacy.service";

function prismaMock(customer: any) {
  const ops: any[] = [];
  const rec = (name: string) =>
    jest.fn((arg: any) => {
      ops.push([name, arg]);
      return Promise.resolve({ count: 1 });
    });
  return {
    ops,
    customer: {
      findFirst: jest.fn(async () => customer),
      update: rec("customer.update"),
    },
    order: { updateMany: rec("order.updateMany") },
    customerSession: { deleteMany: rec("customerSession.deleteMany") },
    reservation: { updateMany: rec("reservation.updateMany") },
    user: { findFirst: jest.fn() },
    tenant: { findUnique: jest.fn(async () => ({ name: "Kebapçı", subdomain: "kebap" })) },
    $transaction: jest.fn(async (list: any[]) => Promise.all(list)),
  };
}

const guest = {
  id: "c1",
  tenantId: "t1",
  name: "Ayşe Yılmaz",
  phone: "+905551112233",
  email: "ayse@example.com",
  accountBalance: new Prisma.Decimal(0),
};

describe("PrivacyService.anonymizeCustomer", () => {
  it("removes the person but keeps the orders", async () => {
    const prisma = prismaMock(guest);
    const svc = new PrivacyService(prisma as any);
    await svc.anonymizeCustomer("t1", "c1");

    const upd = prisma.ops.find(([n]) => n === "customer.update")[1];
    expect(upd.data).toMatchObject({
      name: ANONYMIZED_NAME,
      email: null,
      phone: null,
      address: null,
      birthday: null,
    });
    const orders = prisma.ops.find(([n]) => n === "order.updateMany")[1];
    expect(orders.where).toEqual({ tenantId: "t1", customerId: "c1" });
    expect(orders.data).toEqual({
      customerName: null,
      customerPhone: null,
      deliveryAddress: null,
    });
    const res = prisma.ops.find(([n]) => n === "reservation.updateMany")[1];
    expect(res.where).toEqual({
      tenantId: "t1",
      OR: [{ customerPhone: guest.phone }, { customerEmail: guest.email }],
    });
    // Nothing is hard-deleted except the guest's QR sessions.
    expect(prisma.ops.map(([n]) => n)).not.toContain("order.deleteMany");
  });

  it("refuses while the guest owes on veresiye", async () => {
    const prisma = prismaMock({ ...guest, accountBalance: new Prisma.Decimal(50) });
    const svc = new PrivacyService(prisma as any);
    await expect(svc.anonymizeCustomer("t1", "c1")).rejects.toThrow(/veresiye/);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("404s for another business's customer", async () => {
    const prisma = prismaMock(null);
    const svc = new PrivacyService(prisma as any);
    await expect(svc.anonymizeCustomer("t1", "cX")).rejects.toThrow(/not found/);
  });
});

describe("PrivacyService.requestClosure", () => {
  const user = {
    password: bcrypt.hashSync("dogru-sifre", 4),
    email: "admin@kebap.co",
    firstName: "Ali",
    lastName: "Veli",
    phone: null,
  };

  it("rejects a wrong password without emailing", async () => {
    const prisma = prismaMock(guest);
    prisma.user.findFirst.mockResolvedValue(user);
    const email = { sendEmail: jest.fn() };
    const svc = new PrivacyService(prisma as any, email as any);
    await expect(svc.requestClosure("t1", "u1", "yanlis")).rejects.toThrow(/Şifre/);
    expect(email.sendEmail).not.toHaveBeenCalled();
  });

  it("emails HummyTummy and the admin", async () => {
    const prisma = prismaMock(guest);
    prisma.user.findFirst.mockResolvedValue(user);
    const email = { sendEmail: jest.fn(async () => true) };
    const svc = new PrivacyService(prisma as any, email as any);
    await expect(
      svc.requestClosure("t1", "u1", "dogru-sifre", "Dükkanı kapattık"),
    ).resolves.toEqual({ requested: true });
    expect(email.sendEmail).toHaveBeenCalledTimes(2);
    const first = (email.sendEmail.mock.calls[0] as any[])[0];
    expect(first.template).toBe("account-closure-request");
    expect(first.context.reason).toBe("Dükkanı kapattık");
  });

  it("tells the admin when the request could not be sent", async () => {
    const prisma = prismaMock(guest);
    prisma.user.findFirst.mockResolvedValue(user);
    const email = { sendEmail: jest.fn(async () => false) };
    const svc = new PrivacyService(prisma as any, email as any);
    await expect(svc.requestClosure("t1", "u1", "dogru-sifre")).rejects.toThrow(
      /iletilemedi/,
    );
  });
});
