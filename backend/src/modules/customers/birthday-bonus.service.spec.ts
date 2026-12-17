import { BirthdayBonusService } from "./birthday-bonus.service";

describe("BirthdayBonusService", () => {
  const build = (already: boolean) => {
    const tx = {
      loyaltyTransaction: {
        findFirst: jest.fn().mockResolvedValue(already ? { id: "x" } : null),
        create: jest.fn().mockResolvedValue({}),
      },
      posSettings: { findFirst: jest.fn().mockResolvedValue(null) },
      customer: {
        findFirst: jest.fn().mockResolvedValue({ loyaltyPoints: 40 }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    const prisma: any = {
      $queryRaw: jest.fn().mockResolvedValue([{ id: "c1", tenantId: "t1" }]),
      $transaction: jest.fn((fn: any) => fn(tx)),
    };
    return { svc: new BirthdayBonusService(prisma), prisma, tx };
  };

  it("gives the bonus once per year, keyed on Turkey's date", async () => {
    const { svc, tx } = build(false);
    // 23:30 UTC on 1 Mar is already 2 Mar in Istanbul.
    const n = await svc.runOnce(new Date("2027-03-01T23:30:00Z"));
    expect(n).toBe(1);
    expect(tx.loyaltyTransaction.findFirst.mock.calls[0][0].where.metadata).toEqual({
      path: ["birthdayYear"],
      equals: 2027,
    });
    expect(tx.loyaltyTransaction.create.mock.calls[0][0].data).toMatchObject({
      type: "BONUS",
      points: 100,
      balanceAfter: 140,
      metadata: { kind: "birthday", birthdayYear: 2027 },
    });
  });

  it("skips a customer who already got it this year", async () => {
    const { svc, tx } = build(true);
    expect(await svc.runOnce(new Date("2027-03-02T09:00:00Z"))).toBe(0);
    expect(tx.customer.updateMany).not.toHaveBeenCalled();
  });
});
