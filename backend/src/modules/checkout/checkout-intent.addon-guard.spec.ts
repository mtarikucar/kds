import { ConflictException } from "@nestjs/common";
import { CheckoutIntentService } from "./checkout-intent.service";
import { AddonPurchasabilityService } from "./addon-purchasability.service";
import { AddOnCatalogService } from "../marketplace/addon-catalog.service";
import { Cart, CartQuote } from "./checkout.types";
import {
  mockPrismaClient,
  MockPrismaClient,
} from "../../common/test/prisma-mock.service";
import { EntitlementSet } from "../entitlements/entitlement.types";

/**
 * Task 1 — exploit tests for the tahsilat-önü (pre-payment) add-on guard.
 *
 * DEFECT (pre-fix): TenantMarketplaceService.purchase() already checks
 * included-in-plan / already-owned / deps, but only AFTER PayTR settles the
 * charge (confirmAndProvision). A tenant could pay full price for an
 * add-on their plan already includes, one they already own, or one whose
 * deps they don't meet — purchase() then rejects the grant and there is no
 * refund rail (DEF-1/2/4/8).
 *
 * These tests wire the REAL AddonPurchasabilityService (with mocked
 * prisma/catalog/entitlements) into a REAL CheckoutIntentService and assert
 * the exploit is closed end-to-end at the createIntent boundary: for every
 * rejected scenario, `prisma.checkoutIntent.create` and
 * `payments.createIntent` must NEVER be called — no row, no gateway call,
 * no money in flight.
 */
function ent(partial: Partial<EntitlementSet> = {}): EntitlementSet {
  // v3.3.0 baseline: a LICENSED tenant. Every rule other than the licence
  // prerequisite assumes one, because an unlicensed tenant is rejected before
  // any of them is reached.
  return {
    features: { "feature.license": true },
    limits: {},
    integrations: {},
    computedAt: new Date("2026-01-01").toISOString(),
    ...partial,
    features: { "feature.license": true, ...(partial.features ?? {}) },
  } as EntitlementSet;
}

function addonRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "addon-1",
    code: "advanced_reports",
    name: "Advanced reports",
    status: "published",
    kind: "module",
    billing: "annual",
    priceCents: 129_000,
    requiresLicense: true,
    maxQuantity: null,
    grants: { "feature.advancedReports": true },
    deps: [] as string[],
    ...overrides,
  };
}

// v3.3.0 — the checkout rail snapshots marketing-rep attribution itself now
// (the retiring subscription rail was the only emitter of PaymentSucceeded,
// the sole input to the commission ledger).
const referralDirectory = {
  resolveReferralCode: jest.fn().mockResolvedValue(null),
};

describe("CheckoutIntentService.createIntent — add-on purchasability guard (Task 1)", () => {
  let prisma: MockPrismaClient;
  let payments: any;
  let quoteSvc: any;
  let catalog: jest.Mocked<AddOnCatalogService>;
  let entitlements: { getForTenant: jest.Mock };
  let addonGuard: AddonPurchasabilityService;
  // Task 4 — hardware CatalogService (distinct from the add-on `catalog`
  // above). None of this file's fixtures carry a `hardware` cart line, so
  // the stock-check loop is a no-op here; dedicated coverage lives in
  // checkout-intent.hardware-stock.spec.ts. Still wired so the constructor
  // shape matches production DI.
  let hardwareCatalog: any;
  let countryCapability: { paymentProviderFor: jest.Mock };
  let svc: CheckoutIntentService;

  const buyer = {
    email: "buyer@example.com",
    name: "Test Buyer",
    phone: "+905551234567",
  };

  beforeEach(() => {
    prisma = mockPrismaClient();
    (prisma.tenantAddOn.findFirst as any).mockResolvedValue(null);
    (prisma.tenantAddOn.findMany as any).mockResolvedValue([]);

    payments = { createIntent: jest.fn() };
    quoteSvc = { quote: jest.fn() };
    catalog = { findByCodeOrThrow: jest.fn() } as any;
    entitlements = { getForTenant: jest.fn().mockResolvedValue(ent()) };
    hardwareCatalog = { getAvailableStock: jest.fn().mockResolvedValue(999) };

    addonGuard = new AddonPurchasabilityService(
      prisma as any,
      catalog,
      entitlements as any,
    );
    countryCapability = {
      paymentProviderFor: jest.fn().mockResolvedValue({ id: "paytr" }),
    };
    svc = new CheckoutIntentService(
      prisma as any,
      quoteSvc,
      payments,
      addonGuard,
      hardwareCatalog,
      referralDirectory as any,
      countryCapability as any,
    );
  });

  function addonCart(code: string, branchId?: string): Cart {
    return { items: [{ type: "addon", code, branchId }] };
  }

  function validQuote(): CartQuote {
    return {
      lines: [
        {
          type: "addon",
          code: "whatever",
          name: "Whatever",
          qty: 1,
          unitCents: 9900,
          subtotalCents: 9900,
          cadence: "monthly",
          meta: {},
        },
      ],
      currency: "TRY",
      subtotalCents: 8250,
      taxCents: 1650,
      shippingCents: 0,
      totalCents: 9900,
      warnings: [],
      isPureRecurring: true,
    };
  }

  async function expectRejected(code: string, addOnCode: string) {
    let threw = false;
    try {
      await svc.createIntent({
        tenantId: "t-1",
        cart: addonCart(addOnCode),
        buyer,
        buyerIp: "1.2.3.4",
      });
    } catch (e: any) {
      threw = true;
      expect(e).toBeInstanceOf(ConflictException);
      expect(e.getResponse().code).toBe(code);
      expect(e.getResponse().addOnCode).toBe(addOnCode);
    }
    expect(threw).toBe(true);
    // The money-integrity assertion: NOTHING downstream ran.
    expect(prisma.checkoutIntent.create).not.toHaveBeenCalled();
    expect(payments.createIntent).not.toHaveBeenCalled();
    expect(quoteSvc.quote).not.toHaveBeenCalled();
  }

  it("1) ADDON_ALREADY_GRANTED — the feature is already active on the account", async () => {
    catalog.findByCodeOrThrow.mockResolvedValue(
      addonRow({
        code: "advanced_reports",
        grants: { "feature.advancedReports": true },
      }),
    );
    entitlements.getForTenant.mockResolvedValue(
      ent({ features: { "feature.advancedReports": true } }),
    );

    await expectRejected("ADDON_ALREADY_GRANTED", "advanced_reports");
  });

  it("2) ADDON_ALREADY_OWNED — tenant already has an active advanced_reports TenantAddOn", async () => {
    catalog.findByCodeOrThrow.mockResolvedValue(
      addonRow({
        code: "advanced_reports",
        grants: { "feature.advancedReports": true },
      }),
    );
    entitlements.getForTenant.mockResolvedValue(ent());
    (prisma.tenantAddOn.findFirst as any).mockResolvedValue({
      id: "ta-1",
      tenantId: "t-1",
      addOnId: "addon-1",
      branchId: null,
      status: "active",
    });

    await expectRejected("ADDON_ALREADY_OWNED", "advanced_reports");
  });

  it("3a) LICENSE_REQUIRED — an unlicensed tenant is stopped before PayTR", async () => {
    // Plans are retired, so "plan:PRO and above" deps are gone. The rule that
    // replaced them is sharper: a licence-gated product is unusable without a
    // licence (the projector suppresses its grants), so selling one to an
    // unlicensed tenant would take money for access they cannot exercise.
    catalog.findByCodeOrThrow.mockResolvedValue(
      addonRow({
        code: "sms_integration",
        name: "SMS notifications",
        kind: "integration",
        grants: { "integration.sms": ["netgsm"] },
      }),
    );
    entitlements.getForTenant.mockResolvedValue({
      features: {},
      limits: {},
      integrations: {},
      computedAt: new Date("2026-01-01").toISOString(),
    } as any);

    await expectRejected("LICENSE_REQUIRED", "sms_integration");
  });

  it("3b) the SAME cart passes once the licence rides along, and reaches PayTR", async () => {
    catalog.findByCodeOrThrow.mockImplementation(async (code: string) =>
      code === "license_annual"
        ? addonRow({
            id: "addon-lic",
            code: "license_annual",
            name: "HummyTummy Licence",
            kind: "license",
            requiresLicense: false,
            priceCents: 299_000,
            grants: { "feature.license": true },
          })
        : addonRow({
            code: "sms_integration",
            name: "SMS notifications",
            kind: "integration",
            grants: { "integration.sms": ["netgsm"] },
          }),
    );
    entitlements.getForTenant.mockResolvedValue({
      features: {},
      limits: {},
      integrations: {},
      computedAt: new Date("2026-01-01").toISOString(),
    } as any);
    quoteSvc.quote.mockResolvedValue(validQuote());
    payments.createIntent.mockResolvedValue({
      providerId: "paytr",
      intentId: "CK-xxx",
      status: "pending",
      amountCents: 9900,
      currency: "TRY",
      clientAction: { iframeToken: "tok", paymentLink: "https://pay.test/x" },
    });

    await expect(
      svc.createIntent({
        tenantId: "t-1",
        cart: {
          items: [
            { type: "addon", code: "license_annual" },
            { type: "addon", code: "sms_integration" },
          ],
        } as any,
        buyer: {
          email: "a@b.c",
          name: "A",
          phone: "+905551112233",
        } as any,
        buyerIp: "127.0.0.1",
      }),
    ).resolves.toMatchObject({ paymentLink: "https://pay.test/x" });
  });

  it("4) ADDON_LIMIT_REDUNDANT — BUSINESS tenant (maxBranches=-1) adds extra_branch", async () => {
    catalog.findByCodeOrThrow.mockResolvedValue(
      addonRow({
        code: "extra_branch",
        name: "Extra branch",
        // Task 5 fixed the seed grant key from `limit.branches` to
        // `limit.maxBranches` — this mock mirrors the corrected catalog
        // row (REDUNDANCY_KEY_MAP removed from AddonPurchasabilityService).
        grants: { "limit.maxBranches": 1, "feature.multiLocation": true },
        deps: [],
      }),
    );
    entitlements.getForTenant.mockResolvedValue(
      ent({
        features: { "feature.multiLocation": true },
        limits: { "limit.maxBranches": -1 },
      }),
    );

    await expectRejected("ADDON_LIMIT_REDUNDANT", "extra_branch");
  });

  it("checks EVERY addon line in a multi-line cart — first rejection wins, still nothing downstream", async () => {
    catalog.findByCodeOrThrow.mockImplementation(async (code: string) => {
      if (code === "advanced_reports") {
        return addonRow({
          code: "advanced_reports",
          grants: { "feature.advancedReports": true },
        }) as any;
      }
      return addonRow({ code, grants: {} }) as any;
    });
    entitlements.getForTenant.mockResolvedValue(
      ent({ features: { "feature.advancedReports": true } }),
    );

    let threw = false;
    try {
      await svc.createIntent({
        tenantId: "t-1",
        cart: {
          items: [
            { type: "addon", code: "priority_support" },
            { type: "addon", code: "advanced_reports" }, // included -> rejects
          ],
        },
        buyer,
        buyerIp: "1.2.3.4",
      });
    } catch (e: any) {
      threw = true;
      expect(e).toBeInstanceOf(ConflictException);
      expect(e.getResponse().code).toBe("ADDON_ALREADY_GRANTED");
    }
    expect(threw).toBe(true);
    expect(prisma.checkoutIntent.create).not.toHaveBeenCalled();
    expect(payments.createIntent).not.toHaveBeenCalled();
  });
});
