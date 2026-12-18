import { BadRequestException } from "@nestjs/common";
import { QuoteService } from "./quote.service";
import { mockPrismaClient } from "../../common/test/prisma-mock.service";
import { prorate } from "../licensing/anniversary";

/**
 * Monthly billing in the pricing engine: annual products in a monthly cart
 * are priced at their monthly price (override or yearly/12×1.2 → nearest
 * 10 TL), prorated to the next MONTHLY anniversary; KURUCU stays yearly only;
 * the interval is tenant-wide.
 */
describe("QuoteService — monthly carts", () => {
  const TENANT = "tenant-1";
  const CATALOG: Record<
    string,
    {
      priceCents: number;
      kind: string;
      billing?: string;
      monthlyPriceCents?: number | null;
    }
  > = {
    license_annual: { priceCents: 490_000, kind: "license" },
    plan_standard: { priceCents: 170_000, kind: "module" },
    plan_pro: { priceCents: 400_000, kind: "module" },
    delivery_platforms: { priceCents: 249_900, kind: "integration" },
    advanced_reports: { priceCents: 129_000, kind: "module" },
    module_inventory: {
      priceCents: 390_000,
      kind: "module",
      monthlyPriceCents: 35_000, // operator override
    },
    ai_credits: { priceCents: 50_000, kind: "credit", billing: "oneTime" },
  };

  let prisma: any;
  let licensing: any;
  let ctx: any;
  let svc: QuoteService;
  const now = new Date("2026-12-10T09:00:00.000Z");

  beforeEach(() => {
    prisma = mockPrismaClient();
    prisma.$queryRaw.mockResolvedValue([]);
    const addons = {
      findByCodeOrThrow: jest.fn(async (code: string) => ({
        id: `id-${code}`,
        code,
        name: code,
        status: "published",
        billing: "annual",
        currency: "TRY",
        monthlyPriceCents: null,
        requiresLicense: code !== "license_annual",
        ...CATALOG[code],
      })),
    };
    ctx = {
      tenantId: TENANT,
      anchorAt: null,
      hasLicense: false,
      tz: "UTC",
      billingInterval: "annual",
      pendingBillingInterval: null,
    };
    licensing = {
      loadContext: jest.fn(async (_t: string, at: Date) => ({ ...ctx, now: at })),
      price: jest.fn((c: any, cycle: number, o: any = {}) =>
        prorate({
          annualPriceCents: cycle,
          anchorAt: c.anchorAt,
          now: c.now,
          quantity: o.quantity,
          tz: c.tz,
          interval: o.interval,
        }),
      ),
    };
    svc = new QuoteService(prisma, {} as any, addons as any, licensing);
  });

  const cart = (
    codes: string[],
    billingInterval?: "annual" | "monthly",
    couponCode?: string,
  ) => ({
    items: codes.map((code) => ({ type: "addon" as const, code })),
    billingInterval,
    couponCode,
  });

  it("prices a new tenant's monthly cart at the monthly prices, a whole month", async () => {
    const q = await svc.quote(
      cart(["license_annual", "delivery_platforms", "advanced_reports"], "monthly"),
      TENANT,
      { now },
    );
    expect(q.billingInterval).toBe("monthly");
    expect(q.lines.map((l) => l.unitCents)).toEqual([49_000, 25_000, 13_000]);
    expect(q.lines.every((l) => l.cadence === "monthly")).toBe(true);
    expect(q.lines[0].meta).toMatchObject({
      billingInterval: "monthly",
      cyclePriceCents: 49_000,
      annualPriceCents: 490_000,
      prorationMode: "full",
      periodStart: "2026-12-10T00:00:00.000Z",
      periodEnd: "2027-01-10T00:00:00.000Z",
    });
    expect(q.totalCents).toBe(87_000);
    // The next renewal is one more month of the same.
    expect(q.renewalCents).toBe(87_000);
  });

  it("uses the operator's monthly override when one is set", async () => {
    const q = await svc.quote(cart(["module_inventory"], "monthly"), TENANT, {
      now,
    });
    expect(q.lines[0].unitCents).toBe(35_000);
  });

  it("keeps one-time products flat in a monthly cart", async () => {
    const q = await svc.quote(
      cart(["license_annual", "ai_credits"], "monthly"),
      TENANT,
      { now },
    );
    const credits = q.lines.find((l) => l.code === "ai_credits")!;
    expect(credits.cadence).toBe("oneTime");
    expect(credits.unitCents).toBe(50_000);
    expect(q.renewalCents).toBe(49_000);
  });

  it("prorates a mid-month addition to the next MONTHLY anniversary", async () => {
    // Monthly tenant anchored 20 Nov: on 10 Dec, 10 of the 30 days to 20 Dec
    // remain (prorated against the 20 Nov → 20 Dec month).
    ctx = {
      ...ctx,
      anchorAt: new Date("2026-11-20T00:00:00Z"),
      hasLicense: true,
      billingInterval: "monthly",
    };
    const q = await svc.quote(cart(["advanced_reports"]), TENANT, { now });
    expect(q.billingInterval).toBe("monthly");
    const line = q.lines[0];
    expect(line.meta?.prorationMode).toBe("prorated");
    expect(line.meta?.proratedDays).toBe(10);
    expect(line.meta?.cycleDays).toBe(30);
    expect(line.unitCents).toBe(Math.round((13_000 * 10) / 30));
    expect(line.meta?.periodEnd).toBe("2026-12-20T00:00:00.000Z");
    // Renews at a whole month.
    expect(q.renewalCents).toBe(13_000);
  });

  it("rolls a purchase inside the 3-day window into the following month", async () => {
    ctx = {
      ...ctx,
      anchorAt: new Date("2026-11-12T00:00:00Z"),
      hasLicense: true,
      billingInterval: "monthly",
    };
    const q = await svc.quote(cart(["advanced_reports"], "monthly"), TENANT, {
      now,
    });
    expect(q.lines[0].meta?.prorationMode).toBe("rollForward");
    expect(q.lines[0].meta?.periodEnd).toBe("2027-01-12T00:00:00.000Z");
  });

  it("refuses an interval that differs from a licensed tenant's running period", async () => {
    ctx = {
      ...ctx,
      anchorAt: new Date("2026-03-10T00:00:00Z"),
      hasLicense: true,
      billingInterval: "annual",
    };
    await expect(
      svc.quote(cart(["advanced_reports"], "monthly"), TENANT, { now }),
    ).rejects.toThrow(BadRequestException);
    await expect(
      svc.quote(cart(["advanced_reports"], "monthly"), TENANT, { now }),
    ).rejects.toMatchObject({
      response: { code: "BILLING_INTERVAL_MISMATCH", currentInterval: "annual" },
    });
  });

  it("a pending switch does not change how a mid-period purchase is priced", async () => {
    ctx = {
      ...ctx,
      anchorAt: new Date("2026-03-10T00:00:00Z"),
      hasLicense: true,
      billingInterval: "annual",
      pendingBillingInterval: "monthly",
    };
    const q = await svc.quote(cart(["advanced_reports"]), TENANT, { now });
    expect(q.billingInterval).toBe("annual");
    expect(q.lines[0].cadence).toBe("yearly");
    expect(q.lines[0].meta?.periodEnd).toBe("2027-03-10T00:00:00.000Z");
  });

  it("a renewal cart is priced in its own interval, whatever the tenant's current one", async () => {
    ctx = {
      ...ctx,
      anchorAt: new Date("2026-03-10T00:00:00Z"),
      hasLicense: true,
      billingInterval: "annual",
      pendingBillingInterval: "monthly",
    };
    const q = await svc.quote(
      cart(["license_annual"], "monthly"),
      TENANT,
      { now: new Date("2027-03-10T00:00:00Z"), renewal: true },
    );
    expect(q.lines[0].unitCents).toBe(49_000);
    expect(q.lines[0].meta?.prorationMode).toBe("full");
    expect(q.lines[0].meta?.periodEnd).toBe("2027-04-10T00:00:00.000Z");
  });

  it("settlement re-quotes in the interval the cart was frozen in", async () => {
    ctx = {
      ...ctx,
      anchorAt: new Date("2026-11-20T00:00:00Z"),
      hasLicense: true,
      billingInterval: "annual", // changed after the intent; must not matter
    };
    const q = await svc.quote(cart(["advanced_reports"], "monthly"), TENANT, {
      now,
      settling: true,
    });
    expect(q.billingInterval).toBe("monthly");
  });

  describe("KURUCU founder package is yearly only", () => {
    const BUNDLE = ["license_annual", "plan_standard", "plan_pro"];

    it("refuses a monthly cart with a clear warning and prices it at monthly list", async () => {
      const q = await svc.quote(cart(BUNDLE, "monthly", "KURUCU"), TENANT, {
        now,
      });
      expect(q.warnings).toEqual([
        { code: "coupon_yearly_only", ref: "KURUCU" },
      ]);
      expect(q.couponCode).toBeUndefined();
      expect(q.totalCents).toBe(106_000);
      expect(q.lines.every((l) => l.meta?.couponCode === undefined)).toBe(true);
    });

    it("still applies to the same bundle bought yearly", async () => {
      const q = await svc.quote(cart(BUNDLE, "annual", "KURUCU"), TENANT, {
        now,
      });
      expect(q.couponCode).toBe("KURUCU");
      expect(q.totalCents).toBe(499_000);
    });
  });
});
