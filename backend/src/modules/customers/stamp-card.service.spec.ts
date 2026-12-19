import { Prisma } from "@prisma/client";
import { hashMemberToken, StampCardService } from "./stamp-card.service";

const ON = { enabled: true, stampsRequired: 5, rewardLabel: "Kahve bizden" };

function setup(settings: any = ON, customers: any[] = []) {
  const txns: any[] = [];
  const prisma: any = {
    posSettings: {
      findFirst: jest.fn().mockResolvedValue({ id: "ps", stampCardSettings: settings }),
      update: jest.fn(),
      create: jest.fn(),
    },
    tenant: { findUnique: jest.fn().mockResolvedValue({ timezone: "Europe/Istanbul" }) },
    customer: {
      findFirst: jest.fn(async ({ where }: any) => {
        return (
          customers.find(
            (c) =>
              (!where.id || c.id === where.id) &&
              (!where.stampCode || c.stampCode === where.stampCode) &&
              (!where.memberTokenHash || c.memberTokenHash === where.memberTokenHash),
          ) ?? null
        );
      }),
      create: jest.fn(async ({ data }: any) => {
        const c = { id: "new", stampCount: 0, ...data };
        customers.push(c);
        return c;
      }),
      update: jest.fn(async ({ where, data }: any) => {
        const c = customers.find((x) => x.id === where.id);
        c.stampCount += data.stampCount.increment;
        return { stampCount: c.stampCount, tenantId: c.tenantId };
      }),
      updateMany: jest.fn(async ({ where, data }: any) => {
        const c = customers.find((x) => x.id === where.id && x.stampCount === where.stampCount);
        if (!c) return { count: 0 };
        c.stampCount = data.stampCount;
        return { count: 1 };
      }),
    },
    stampTransaction: {
      create: jest.fn(async ({ data }: any) => {
        if (data.orderId && txns.some((t) => t.orderId === data.orderId && t.customerId === data.customerId && t.type === data.type)) {
          throw new Prisma.PrismaClientKnownRequestError("dup", { code: "P2002", clientVersion: "x" });
        }
        txns.push(data);
        return data;
      }),
      findMany: jest.fn().mockResolvedValue([]),
      findFirst: jest.fn(async ({ where }: any) =>
        txns.find((t) => t.orderId === where.orderId && t.customerId === where.customerId && t.type === where.type) ?? null,
      ),
    },
    order: { findFirst: jest.fn() },
  };
  prisma.$transaction = jest.fn(async (fn: any) => fn(prisma));
  return { svc: new StampCardService(prisma), prisma, customers, txns };
}

describe("StampCardService", () => {
  it("refuses to create a card when the business has none", async () => {
    const { svc } = setup({ enabled: false });
    await expect(svc.join("t1", "Ali")).rejects.toThrow(/no stamp card/);
  });

  it("creates a card with a device token (only its hash stored) and a 6-digit code", async () => {
    const { svc, customers } = setup();
    const res = await svc.join("t1", "  Ali  ");
    expect(res.token).toMatch(/^[a-f0-9]{48}$/);
    expect(res.code).toMatch(/^\d{6}$/);
    expect(customers[0].memberTokenHash).toBe(hashMemberToken(res.token));
    expect(customers[0].name).toBe("Ali");
    expect(res.card).toMatchObject({ stamps: 0, stampsRequired: 5, rewardLabel: "Kahve bizden" });
  });

  it("rejects a malformed or unknown token", async () => {
    const { svc } = setup();
    await expect(svc.getGuestCard("t1", "nope")).rejects.toThrow(/Invalid card/);
    await expect(svc.getGuestCard("t1", "a".repeat(48))).rejects.toThrow(/Invalid card/);
  });

  it("staff adds stamps by code and gives the reward of a full card", async () => {
    const { svc, txns } = setup(ON, [
      { id: "c1", tenantId: "t1", name: "Ali", stampCount: 4, stampCode: "123456" },
    ]);
    const add = await svc.addStampsByCode("t1", "123 456", 2, "u1");
    expect(add.card).toMatchObject({ stamps: 6, rewardsAvailable: 1, progress: 1 });
    const red = await svc.redeemByCode("t1", "123456", "u1");
    expect(red.card.stamps).toBe(1);
    expect(txns.map((t) => [t.type, t.delta, t.balanceAfter])).toEqual([
      ["STAFF", 2, 6],
      ["REDEEM", -5, 1],
    ]);
    await expect(svc.redeemByCode("t1", "123456")).rejects.toThrow(/not full/);
  });

  it("validates the code shape", async () => {
    const { svc } = setup();
    await expect(svc.findByCode("t1", "12")).rejects.toThrow(/6 digits/);
    await expect(svc.findByCode("t1", "999999")).rejects.toThrow(/No card/);
  });

  it("credits a paid order once, only for card holders", async () => {
    const { svc, prisma, customers } = setup(ON, [
      { id: "c1", tenantId: "t1", stampCount: 0, stampCode: "111111" },
      { id: "c2", tenantId: "t1", stampCount: 0, stampCode: null },
    ]);
    prisma.order.findFirst.mockResolvedValue({
      status: "PAID",
      customerId: "c1",
      orderItems: [{ productId: "p", quantity: 2, product: { categoryId: "k" } }],
    });
    expect(await svc.creditOrder("o1", "t1")).toBe(1);
    expect(await svc.creditOrder("o1", "t1")).toBe(0);
    expect(customers[0].stampCount).toBe(1);

    prisma.order.findFirst.mockResolvedValue({ status: "PAID", customerId: "c2", orderItems: [] });
    expect(await svc.creditOrder("o2", "t1")).toBe(0);
    prisma.order.findFirst.mockResolvedValue({ status: "PENDING", customerId: "c1", orderItems: [] });
    expect(await svc.creditOrder("o3", "t1")).toBe(0);
  });
});
