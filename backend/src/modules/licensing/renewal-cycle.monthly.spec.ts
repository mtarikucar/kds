import {
  mockPrismaClient,
  MockPrismaClient,
} from "../../common/test/prisma-mock.service";
import {
  MONTHLY_REMINDER_DAYS,
  MONTHLY_RENEWAL_LEAD_DAYS,
  REMINDER_DAYS,
  RENEWAL_LEAD_DAYS,
  RenewalCycleService,
  reminderDaysFor,
  renewalLeadDays,
} from "./renewal-cycle.service";

/**
 * Monthly renewal cycles: dated at the end of the running period (stepped in
 * the CURRENT interval), priced in the interval of the NEXT period (a switch
 * requested in the panel), never at the founder yearly price.
 */
describe("RenewalCycleService — monthly", () => {
  let prisma: MockPrismaClient;
  let licensing: any;
  let quotes: { quote: jest.Mock };
  let svc: RenewalCycleService;
  let ctx: any;

  const TENANT = "t-1";
  const NOW = new Date("2027-01-29T06:00:00.000Z");

  beforeEach(() => {
    prisma = mockPrismaClient();
    ctx = {
      tenantId: TENANT,
      anchorAt: new Date("2026-01-31T00:00:00.000Z"),
      hasLicense: true,
      now: NOW,
      tz: "UTC",
      billingInterval: "monthly",
      pendingBillingInterval: null,
    };
    licensing = { loadContext: jest.fn(async () => ctx) };
    quotes = {
      quote: jest.fn().mockResolvedValue({
        lines: [],
        currency: "TRY",
        subtotalCents: 40_833,
        taxCents: 8_167,
        shippingCents: 0,
        totalCents: 49_000,
        warnings: [],
        isPureRecurring: true,
        renewalCents: 49_000,
        billingInterval: "monthly",
      }),
    };
    svc = new RenewalCycleService(prisma as any, licensing, quotes as any);
    (prisma.renewalCycle.findUnique as any).mockResolvedValue(null);
    // A KURUCU purchase in the history: a yearly renewal would use it.
    (prisma.checkoutIntent.findMany as any).mockResolvedValue([
      { quoteJson: { couponCode: "KURUCU" } },
    ]);
    (prisma.renewalCycle.findMany as any).mockResolvedValue([]);
    (prisma.renewalCycle.create as any).mockImplementation(
      async ({ data }: any) => ({ id: "rc-new", ...data }),
    );
    (prisma.tenantAddOn.findMany as any).mockResolvedValue([
      {
        quantity: 1,
        pendingQuantity: null,
        branchId: null,
        addOn: { code: "license_annual" },
      },
    ]);
  });

  it("lead time and reminders follow the interval the cycle buys", () => {
    expect(renewalLeadDays("annual")).toBe(RENEWAL_LEAD_DAYS);
    expect(renewalLeadDays("monthly")).toBe(MONTHLY_RENEWAL_LEAD_DAYS);
    expect(MONTHLY_RENEWAL_LEAD_DAYS).toBe(3);
    expect(reminderDaysFor("annual")).toEqual(REMINDER_DAYS);
    expect(reminderDaysFor("monthly")).toEqual([1]);
    expect(MONTHLY_REMINDER_DAYS).toEqual([1]);
  });

  it("a monthly tenant's cycle is the next monthly boundary, priced monthly as of it", async () => {
    const cycle: any = await svc.generate(TENANT, NOW);
    // 31 Jan anchor: the January boundary is the 31st.
    expect(cycle.anniversaryAt).toEqual(new Date("2027-01-31T00:00:00.000Z"));
    expect(cycle.billingInterval).toBe("monthly");
    expect(cycle.cartJson.billingInterval).toBe("monthly");
    expect(quotes.quote).toHaveBeenCalledWith(
      expect.objectContaining({ billingInterval: "monthly" }),
      TENANT,
      { now: new Date("2027-01-31T00:00:00.000Z"), renewal: true },
    );
    expect(cycle.graceEndsAt).toEqual(new Date("2027-02-07T00:00:00.000Z"));
  });

  it("never applies the founder yearly renewal price to a monthly cycle", async () => {
    const cycle: any = await svc.generate(TENANT, NOW);
    expect(cycle.cartJson.couponCode).toBeUndefined();
    expect(cycle.cartJson.couponRenewal).toBeUndefined();
  });

  it("skips items already paid past the boundary (a roll-forward purchase)", async () => {
    await svc.generate(TENANT, NOW);
    const where = (prisma.tenantAddOn.findMany as any).mock.calls[0][0].where;
    expect(where.OR).toEqual([
      { currentPeriodEnd: null },
      { currentPeriodEnd: { lte: new Date("2027-01-31T00:00:00.000Z") } },
    ]);
  });

  it("yearly → monthly switch: dated at the yearly anniversary, priced monthly", async () => {
    ctx = {
      ...ctx,
      anchorAt: new Date("2026-02-15T00:00:00.000Z"),
      billingInterval: "annual",
      pendingBillingInterval: "monthly",
    };
    const cycle: any = await svc.generate(TENANT, NOW);
    expect(cycle.anniversaryAt).toEqual(new Date("2027-02-15T00:00:00.000Z"));
    expect(cycle.billingInterval).toBe("monthly");
    expect(cycle.cartJson.couponCode).toBeUndefined();
  });

  it("monthly → yearly switch: dated at the monthly boundary, priced yearly with the founder price", async () => {
    ctx = { ...ctx, pendingBillingInterval: "annual" };
    const cycle: any = await svc.generate(TENANT, NOW);
    expect(cycle.anniversaryAt).toEqual(new Date("2027-01-31T00:00:00.000Z"));
    expect(cycle.billingInterval).toBe("annual");
    expect(cycle.cartJson).toMatchObject({
      billingInterval: "annual",
      couponCode: "KURUCU",
      couponRenewal: true,
    });
  });

  describe("regenerateForInterval", () => {
    const open = (over: Record<string, unknown> = {}) => ({
      id: "rc-old",
      tenantId: TENANT,
      status: "open",
      anniversaryAt: new Date("2027-01-31T00:00:00.000Z"),
      billingInterval: "annual",
      autoChargeAttempts: 0,
      ...over,
    });

    it("re-prices an untouched open cycle in the switched interval", async () => {
      (prisma.renewalCycle.findFirst as any).mockResolvedValue(open());
      (prisma.checkoutIntent.count as any).mockResolvedValue(0);
      (prisma.renewalCycle.deleteMany as any).mockResolvedValue({ count: 1 });
      const out: any = await svc.regenerateForInterval(TENANT, NOW);
      expect(prisma.renewalCycle.deleteMany).toHaveBeenCalledWith({
        where: { id: "rc-old", status: "open", autoChargeAttempts: 0 },
      });
      expect(out.billingInterval).toBe("monthly");
      expect(out.anniversaryAt).toEqual(new Date("2027-01-31T00:00:00.000Z"));
    });

    it("leaves a cycle alone once a charge was attempted", async () => {
      (prisma.renewalCycle.findFirst as any).mockResolvedValue(
        open({ autoChargeAttempts: 1 }),
      );
      const out: any = await svc.regenerateForInterval(TENANT, NOW);
      expect(out.id).toBe("rc-old");
      expect(prisma.renewalCycle.deleteMany).not.toHaveBeenCalled();
    });

    it("leaves a cycle alone when someone started paying it", async () => {
      (prisma.renewalCycle.findFirst as any).mockResolvedValue(open());
      (prisma.checkoutIntent.count as any).mockResolvedValue(1);
      const out: any = await svc.regenerateForInterval(TENANT, NOW);
      expect(out.id).toBe("rc-old");
      expect(prisma.renewalCycle.deleteMany).not.toHaveBeenCalled();
    });

    it("does nothing when the open cycle already has the right interval", async () => {
      (prisma.renewalCycle.findFirst as any).mockResolvedValue(
        open({ billingInterval: "monthly" }),
      );
      await svc.regenerateForInterval(TENANT, NOW);
      expect(prisma.renewalCycle.deleteMany).not.toHaveBeenCalled();
    });

    it("drops but does not re-create a cycle that is outside the new lead window", async () => {
      // Yearly tenant switching to monthly 20 days before the anniversary:
      // the yearly cycle (30-day lead) exists, a monthly one is due 3 days out.
      ctx = {
        ...ctx,
        anchorAt: new Date("2026-02-18T00:00:00.000Z"),
        billingInterval: "annual",
        pendingBillingInterval: "monthly",
      };
      (prisma.renewalCycle.findFirst as any).mockResolvedValue(
        open({ anniversaryAt: new Date("2027-02-18T00:00:00.000Z") }),
      );
      (prisma.checkoutIntent.count as any).mockResolvedValue(0);
      (prisma.renewalCycle.deleteMany as any).mockResolvedValue({ count: 1 });
      const out = await svc.regenerateForInterval(TENANT, NOW);
      expect(out).toBeNull();
      expect(prisma.renewalCycle.create).not.toHaveBeenCalled();
    });
  });
});
