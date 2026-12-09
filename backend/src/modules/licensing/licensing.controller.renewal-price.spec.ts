import {
  mockPrismaClient,
  MockPrismaClient,
} from "../../common/test/prisma-mock.service";
import { LicensingController } from "./licensing.controller";

/**
 * Founder (KURUCU) buyers were promised a 6.950 TL second year. The licence
 * page shows each owned product's renewal price, so it must show that
 * promise rather than the 8.689 TL list total.
 */
describe("LicensingController.me — renewal prices", () => {
  let prisma: MockPrismaClient;
  let renewals: { openFor: jest.Mock; renewalCouponFor: jest.Mock };
  let ctrl: LicensingController;
  const req = { user: { tenantId: "t-1" } };

  const owned = (code: string, kind: string, priceCents: number) => ({
    id: `ta-${code}`,
    quantity: 1,
    pendingQuantity: null,
    status: "active",
    origin: "purchase",
    currentPeriodEnd: new Date("2027-12-10T00:00:00.000Z"),
    chargedCents: 0,
    addOn: { code, name: code, kind, priceCents, currency: "TRY", i18n: null },
  });

  beforeEach(() => {
    prisma = mockPrismaClient();
    renewals = {
      openFor: jest.fn().mockResolvedValue(null),
      renewalCouponFor: jest.fn().mockResolvedValue(null),
    };
    ctrl = new LicensingController(
      prisma as any,
      {
        getForTenant: jest.fn().mockResolvedValue({
          features: { "feature.license": true },
          limits: {},
          integrations: {},
          computedAt: "2026-12-10T00:00:00.000Z",
        }),
      } as any,
      {
        loadContext: jest.fn().mockResolvedValue({
          tenantId: "t-1",
          anchorAt: new Date("2026-12-10T00:00:00.000Z"),
          hasLicense: true,
          now: new Date("2026-12-11T09:00:00.000Z"),
          tz: "Europe/Istanbul",
        }),
        nextAnniversaryFor: jest
          .fn()
          .mockReturnValue(new Date("2027-12-10T00:00:00.000Z")),
        price: jest.fn(),
      } as any,
      { balances: jest.fn().mockResolvedValue([]) } as any,
      renewals as any,
      { listForTenant: jest.fn().mockResolvedValue([]) } as any,
    );
    (prisma.tenantAddOn.findMany as any).mockResolvedValue([
      owned("license_annual", "license", 490_000),
      owned("delivery_platforms", "integration", 249_900),
      owned("advanced_reports", "module", 129_000),
      owned("module_inventory", "module", 390_000),
    ]);
    (prisma.marketplaceAddOn.findMany as any).mockResolvedValue([]);
  });

  const total = (res: any) =>
    res.owned.reduce((a: number, o: any) => a + o.renewalCents, 0);

  it("shows the founder bundle at 6.950 TL and the inventory extra at list", async () => {
    renewals.renewalCouponFor.mockResolvedValue("KURUCU");
    const res = await ctrl.me(req);
    expect(total(res)).toBe(695_000 + 390_000);
  });

  it("shows list prices to everyone else", async () => {
    const res = await ctrl.me(req);
    expect(total(res)).toBe(868_900 + 390_000);
  });

  it("shows the frozen renewal cycle's prices once it exists", async () => {
    renewals.openFor.mockResolvedValue({
      id: "rc-1",
      anniversaryAt: new Date("2027-12-10T00:00:00.000Z"),
      graceEndsAt: new Date("2027-12-17T00:00:00.000Z"),
      totalCents: 695_000,
      currency: "TRY",
      quoteJson: {
        couponRenewal: true,
        lines: [
          { code: "license_annual", subtotalCents: 392_000 },
          { code: "delivery_platforms", subtotalCents: 200_000 },
          { code: "advanced_reports", subtotalCents: 103_000 },
        ],
      },
    });
    const res = await ctrl.me(req);
    expect(res.renewal?.founderPrice).toBe(true);
    const lic = res.owned.find((o: any) => o.code === "license_annual")!;
    expect(lic.renewalCents).toBe(392_000);
  });
});
