import { QuoteService } from "./quote.service";
import { mockPrismaClient } from "../../common/test/prisma-mock.service";
import { prorate } from "../licensing/anniversary";
import { FOUNDER_COUPON } from "./coupons";

/**
 * Founder ("KURUCU") launch offer: licence + delivery integrations + advanced
 * reports for 4.990 TL a year instead of 8.689 TL, inventory module 1.990 TL,
 * first 10 businesses, until 31 January 2027 (Istanbul).
 */
describe("QuoteService coupons", () => {
  const TENANT = "tenant-1";
  const CATALOG: Record<string, { priceCents: number; kind: string }> = {
    license_annual: { priceCents: 490_000, kind: "license" },
    delivery_platforms: { priceCents: 249_900, kind: "integration" },
    advanced_reports: { priceCents: 129_000, kind: "module" },
    module_inventory: { priceCents: 390_000, kind: "module" },
    module_reservations: { priceCents: 99_000, kind: "module" },
  };
  const BUNDLE = ["license_annual", "delivery_platforms", "advanced_reports"];

  let prisma: any;
  let licensing: any;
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
        requiresLicense: code !== "license_annual",
        ...CATALOG[code],
      })),
    };
    licensing = {
      loadContext: jest.fn(async (_t: string, at: Date) => ({
        tenantId: TENANT,
        anchorAt: null,
        hasLicense: false,
        now: at,
        tz: "Europe/Istanbul",
      })),
      price: jest.fn((ctx: any, annualPriceCents: number, o: any = {}) =>
        prorate({
          annualPriceCents,
          anchorAt: ctx.anchorAt,
          now: ctx.now,
          quantity: o.quantity,
          tz: ctx.tz,
        }),
      ),
    };
    svc = new QuoteService(prisma, {} as any, addons as any, licensing);
  });

  const cart = (codes: string[], couponCode?: string) => ({
    items: codes.map((code) => ({ type: "addon" as const, code })),
    couponCode,
  });

  it("prices the founder bundle at 4.990 TL for a new business", async () => {
    const q = await svc.quote(cart(BUNDLE, "kurucu"), TENANT, { now });
    expect(q.totalCents).toBe(499_000);
    expect(q.couponCode).toBe("KURUCU");
    expect(q.warnings).toEqual([]);
    expect(q.lines.map((l) => l.meta?.listSubtotalCents)).toEqual([
      490_000, 249_900, 129_000,
    ]);
    expect(q.lines.every((l) => l.unitCents === l.subtotalCents)).toBe(true);
    expect(q.lines.every((l) => l.meta?.couponCode === "KURUCU")).toBe(true);
    // Invoice still adds up: net + tax == gross.
    expect(q.subtotalCents + q.taxCents).toBe(q.totalCents);
  });

  it("adds the inventory module at 1.990 TL and leaves other lines at list", async () => {
    const q = await svc.quote(
      cart([...BUNDLE, "module_inventory", "module_reservations"], "KURUCU"),
      TENANT,
      { now },
    );
    expect(q.totalCents).toBe(499_000 + 199_000 + 99_000);
    const res = q.lines.find((l) => l.code === "module_reservations")!;
    expect(res.meta?.couponCode).toBeUndefined();
  });

  it("prices at list with a warning when a bundle line is missing", async () => {
    const q = await svc.quote(
      cart(["license_annual", "advanced_reports"], "KURUCU"),
      TENANT,
      { now },
    );
    expect(q.totalCents).toBe(490_000 + 129_000);
    expect(q.warnings).toEqual([
      { code: "coupon_not_applicable", ref: "KURUCU" },
    ]);
    expect(q.couponCode).toBeUndefined();
  });

  it("rejects an unknown code without touching prices", async () => {
    const q = await svc.quote(cart(BUNDLE, "BEDAVA"), TENANT, { now });
    expect(q.totalCents).toBe(868_900);
    expect(q.warnings).toEqual([{ code: "coupon_unknown", ref: "BEDAVA" }]);
  });

  it("expires at the end of 31 January 2027, Istanbul time", async () => {
    const lastMinute = new Date("2027-01-31T20:59:00.000Z");
    const after = new Date("2027-01-31T21:00:00.000Z");
    expect(
      (await svc.quote(cart(BUNDLE, "KURUCU"), TENANT, { now: lastMinute }))
        .totalCents,
    ).toBe(499_000);
    const q = await svc.quote(cart(BUNDLE, "KURUCU"), TENANT, { now: after });
    expect(q.totalCents).toBe(868_900);
    expect(q.warnings).toEqual([{ code: "coupon_expired", ref: "KURUCU" }]);
  });

  it("stops after 10 businesses have paid with it", async () => {
    prisma.$queryRaw.mockResolvedValue(
      Array.from({ length: FOUNDER_COUPON.maxRedemptions }, (_, i) => ({
        tenantId: `other-${i}`,
      })),
    );
    const q = await svc.quote(cart(BUNDLE, "KURUCU"), TENANT, { now });
    expect(q.totalCents).toBe(868_900);
    expect(q.warnings).toEqual([{ code: "coupon_exhausted", ref: "KURUCU" }]);
  });

  it("is once per business", async () => {
    prisma.$queryRaw.mockResolvedValue([{ tenantId: TENANT }]);
    const q = await svc.quote(cart(BUNDLE, "KURUCU"), TENANT, { now });
    expect(q.warnings).toEqual([
      { code: "coupon_already_used", ref: "KURUCU" },
    ]);
  });

  it("reproduces the paid price at settlement even if the slots filled up meanwhile", async () => {
    prisma.$queryRaw.mockResolvedValue(
      Array.from({ length: 11 }, (_, i) => ({ tenantId: `other-${i}` })),
    );
    const q = await svc.quote(cart(BUNDLE, "KURUCU"), TENANT, {
      now,
      settling: true,
    });
    expect(q.totalCents).toBe(499_000);
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
  });

  it("prorates the coupon price like the lines when the business already has an anniversary", async () => {
    licensing.loadContext.mockImplementation(async (_t: string, at: Date) => ({
      tenantId: TENANT,
      anchorAt: new Date("2026-06-10T00:00:00.000Z"),
      hasLicense: true,
      now: at,
      tz: "Europe/Istanbul",
    }));
    const q = await svc.quote(cart(BUNDLE, "KURUCU"), TENANT, { now });
    const list = q.lines.reduce((a, l) => a + l.meta!.listSubtotalCents!, 0);
    expect(q.totalCents).toBe(Math.round((499_000 * list) / 868_900));
    expect(q.totalCents).toBeLessThan(499_000);
  });

  describe("second-year renewal", () => {
    it("tells the buyer the founder bundle renews once at 6.950 TL", async () => {
      const q = await svc.quote(cart(BUNDLE, "KURUCU"), TENANT, { now });
      expect(q.renewalCents).toBe(695_000);
    });

    it("renews the inventory extra at list", async () => {
      const q = await svc.quote(
        cart([...BUNDLE, "module_inventory"], "KURUCU"),
        TENANT,
        { now },
      );
      expect(q.renewalCents).toBe(695_000 + 390_000);
    });

    it("quotes list renewal without the coupon", async () => {
      const q = await svc.quote(cart(BUNDLE), TENANT, { now });
      expect(q.renewalCents).toBe(868_900);
    });

    it("prices a generated renewal cart at 6.950 TL, even after the coupon window closed", async () => {
      const anniversary = new Date("2027-12-10T00:00:00.000Z");
      licensing.loadContext.mockImplementation(async (_t: string, at: Date) => ({
        tenantId: TENANT,
        anchorAt: new Date("2026-12-10T00:00:00.000Z"),
        hasLicense: true,
        now: at,
        tz: "Europe/Istanbul",
      }));
      prisma.$queryRaw.mockResolvedValue([{ tenantId: TENANT }]);
      const q = await svc.quote(
        {
          ...cart([...BUNDLE, "module_inventory"], "KURUCU"),
          couponRenewal: true,
        },
        TENANT,
        { now: anniversary },
      );
      expect(q.totalCents).toBe(695_000 + 390_000);
      expect(q.couponRenewal).toBe(true);
      expect(q.warnings).toEqual([]);
      // Redemption limits are a purchase rule; a renewal never consults them.
      expect(prisma.$queryRaw).not.toHaveBeenCalled();
      // The year after renews at list.
      expect(q.renewalCents).toBe(868_900 + 390_000);
    });

    it("renews at list when the tenant dropped part of the bundle", async () => {
      const q = await svc.quote(
        {
          ...cart(["license_annual", "advanced_reports"], "KURUCU"),
          couponRenewal: true,
        },
        TENANT,
        { now },
      );
      expect(q.totalCents).toBe(490_000 + 129_000);
      expect(q.warnings).toEqual([
        { code: "coupon_not_applicable", ref: "KURUCU" },
      ]);
    });
  });
});
