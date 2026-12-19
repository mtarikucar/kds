import { WheelService } from "./wheel.service";

const SETTINGS = {
  enabled: true,
  cooldownDays: 1,
  validDays: 7,
  slices: [
    { label: "Çay bizden", weight: 100, win: true },
    { label: "Tekrar dene", weight: 0, win: false },
  ],
};

function setup(settings: any = SETTINGS) {
  const spins: any[] = [];
  const prisma: any = {
    posSettings: { findFirst: jest.fn().mockResolvedValue({ wheelSettings: settings }) },
    wheelSpin: {
      findFirst: jest.fn(async ({ where }: any) => {
        if (where.code) {
          const s = spins.find((x) => x.code === where.code);
          return s ? { ...s, customer: { name: "Can" } } : null;
        }
        return spins.filter((x) => x.customerId === where.customerId).sort((a, b) => b.createdAt - a.createdAt)[0] ?? null;
      }),
      findMany: jest.fn().mockResolvedValue([]),
      create: jest.fn(async ({ data }: any) => {
        const row = { ...data, createdAt: new Date() };
        spins.push(row);
        return row;
      }),
      updateMany: jest.fn(async ({ where, data }: any) => {
        const s = spins.find((x) => x.code === where.code && x.status === "ISSUED");
        if (!s) return { count: 0 };
        Object.assign(s, data);
        return { count: 1 };
      }),
    },
  };
  prisma.$transaction = jest.fn(async (fn: any) => fn(prisma));
  const members: any = { customerByToken: jest.fn().mockResolvedValue({ id: "c1" }) };
  return { svc: new WheelService(prisma, members), spins };
}

describe("WheelService", () => {
  it("refuses when the wheel is off", async () => {
    const { svc } = setup({ ...SETTINGS, enabled: false });
    await expect(svc.spin("t1", "tok")).rejects.toThrow(/off/);
  });

  it("draws on the server, issues a code, and enforces the cooldown", async () => {
    const { svc } = setup();
    const r = await svc.spin("t1", "tok");
    expect(r).toMatchObject({ index: 0, label: "Çay bizden", win: true });
    expect(r.code).toMatch(/^[A-Z2-9]{6}$/);
    expect(r.code).toMatch(/[A-Z]/);
    await expect(svc.spin("t1", "tok")).rejects.toMatchObject({
      response: expect.objectContaining({ errorCode: "WHEEL_COOLDOWN" }),
    });
  });

  it("staff marks a prize used once", async () => {
    const { svc } = setup();
    const r = await svc.spin("t1", "tok");
    const found = await svc.findPrize("t1", r.code!.toLowerCase());
    expect(found).toMatchObject({ prizeLabel: "Çay bizden", status: "ISSUED", customerName: "Can" });
    await expect(svc.redeemPrize("t1", r.code!)).resolves.toMatchObject({ status: "REDEEMED" });
    await expect(svc.redeemPrize("t1", r.code!)).rejects.toThrow(/already used/);
  });

  it("reports an expired prize", async () => {
    const { svc, spins } = setup();
    const r = await svc.spin("t1", "tok");
    spins[0].expiresAt = new Date(Date.now() - 1000);
    await expect(svc.redeemPrize("t1", r.code!)).rejects.toThrow(/expired/);
  });

  it("rejects a malformed code", async () => {
    const { svc } = setup();
    await expect(svc.findPrize("t1", "12")).rejects.toThrow(/6 characters/);
  });
});
