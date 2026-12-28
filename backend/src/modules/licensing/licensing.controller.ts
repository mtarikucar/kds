import { Controller, Get, Query, Req, UseGuards } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard";
import { SkipBranchScope } from "../auth/decorators/skip-branch-scope.decorator";
import { Public } from "../auth/decorators/public.decorator";
import { PrismaService } from "../../prisma/prisma.service";
import { EntitlementService } from "../entitlements/entitlement.service";
import {
  featureKey,
  LICENSE_PRODUCT_CODE,
} from "../entitlements/entitlement-keys.const";
import { EntitlementSet } from "../entitlements/entitlement.types";
import { evaluatePurchasability } from "../checkout/addon-purchasability.rules";
import {
  isPreorderOnly,
  preorderExemptCoupon,
} from "../marketplace/preorder.const";
import { CreditService } from "../credits/credit.service";
import {
  LicensingService,
  currentIntervalOf,
  nextRenewalIntervalOf,
} from "./licensing.service";
import { RenewalCycleService } from "./renewal-cycle.service";
import { TenantInvoiceService } from "../checkout/tenant-invoice.service";
import { anchorDateFor, daysBetweenUtc } from "./anniversary";
import { cyclePriceCents, effectiveMonthlyPriceCents } from "./monthly-price";
import { PRO_TRIAL_SOURCE } from "../entitlements/pro-trial";
import { applyRenewalCoupon, FOUNDER_COUPON } from "../checkout/coupons";
import { CartQuote, PricedLine } from "../checkout/checkout.types";

/**
 * Everything the SPA needs to render licence state, owned products, credits
 * and the upsell prices — in ONE request.
 *
 * It replaces three separate calls the frontend used to make on every page
 * load (`/subscriptions/plans`, `/subscriptions/current`,
 * `/subscriptions/effective-features`), and more importantly it makes the
 * price shown on an upsell come from the same catalog read as the price
 * charged at checkout. The old frontend derived upsell copy from a hardcoded
 * feature→plan table, which was a second source of pricing truth that nothing
 * kept in sync.
 */
@ApiTags("licensing")
@Controller("v1")
export class LicensingController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly entitlements: EntitlementService,
    private readonly licensing: LicensingService,
    private readonly credits: CreditService,
    private readonly renewals: RenewalCycleService,
    private readonly tenantInvoices: TenantInvoiceService,
  ) {}

  @Get("me/licensing")
  @UseGuards(JwtAuthGuard)
  @SkipBranchScope()
  @ApiOperation({
    summary: "Licence state, owned products, credits and current offers",
  })
  async me(@Req() req: any, @Query("locale") locale = "tr") {
    const tenantId = req.user.tenantId;
    const now = new Date();

    const [
      ent,
      heldEnt,
      ctx,
      balances,
      owned,
      renewal,
      catalog,
      renewalCoupon,
    ] = await Promise.all([
      this.entitlements.getForTenant(tenantId, null),
      // Without the trial, as the pre-payment guard reads it.
      this.entitlements.getForTenant(tenantId, null, { excludeTrial: true }),
      this.licensing.loadContext(tenantId, now),
      this.credits.balances(tenantId),
      this.prisma.tenantAddOn.findMany({
        where: { tenantId, status: { in: ["active", "past_due"] } },
        include: {
          addOn: {
            select: {
              code: true,
              name: true,
              kind: true,
              billing: true,
              priceCents: true,
              monthlyPriceCents: true,
              currency: true,
              i18n: true,
            },
          },
        },
        orderBy: { activatedAt: "asc" },
      }),
      this.renewals.openFor(tenantId),
      this.prisma.marketplaceAddOn.findMany({
        where: { status: "published" },
        select: {
          code: true,
          name: true,
          kind: true,
          billing: true,
          priceCents: true,
          monthlyPriceCents: true,
          currency: true,
          grants: true,
          requiresLicense: true,
          maxQuantity: true,
          i18n: true,
        },
      }),
      this.renewals.renewalCouponFor(tenantId),
    ]);

    // What a line costs at the next renewal is priced in the interval the
    // NEXT period is bought in (a pending switch included).
    const nextInterval = nextRenewalIntervalOf(ctx);
    const currentInterval = currentIntervalOf(ctx);
    const renewalPrices = this.renewalPrices(
      owned,
      renewal?.quoteJson as unknown as CartQuote | undefined,
      nextInterval === "annual" ? renewalCoupon : null,
    );

    const hasLicense = ent.features?.[featureKey("license")] === true;
    const trial = await this.proTrialFor(tenantId, now);
    // The end of the period that is running: the next yearly anniversary, or
    // the next monthly one for a monthly tenant.
    const anniversaryAt = this.licensing.nextAnniversaryFor(
      ctx.anchorAt,
      now,
      ctx.tz,
      currentInterval,
    );

    // Which of the four states the licence is in decides what the UI offers:
    // buy, nothing, renew-now, or renew-to-restore.
    //
    // Derived from the LIVE entitlement first, not from the anchor. It used to
    // start with `!anchorAt ? "none"`, so a tenant holding a live licence with
    // no anchor was reported as unlicensed — and the store, believing that,
    // added a second licence to the cart, which checkout then refused with
    // ADDON_ALREADY_OWNED, failing the whole basket including the module the
    // customer actually wanted. The anchor answers "when is the anniversary",
    // never "is there a licence".
    const licenceRow = owned.find((o) => o.addOn.kind === "license");
    const status = hasLicense
      ? licenceRow?.status === "past_due"
        ? "grace"
        : "active"
      : ctx.anchorAt || licenceRow
        ? "expired"
        : "none";

    const localized = (row: { name: string; i18n: unknown }) =>
      (row.i18n as Record<string, { name?: string }> | null)?.[locale]?.name ??
      row.name;

    return {
      entitlements: {
        features: ent.features,
        limits: ent.limits,
        integrations: ent.integrations,
        computedAt: ent.computedAt,
      },
      license: {
        status,
        anchorAt: ctx.anchorAt?.toISOString() ?? null,
        anniversaryAt: anniversaryAt?.toISOString() ?? null,
        daysRemaining: anniversaryAt
          ? daysBetweenUtc(anchorDateFor(now, ctx.tz), anniversaryAt)
          : null,
      },
      // The 14-day Pro trial every new restaurant gets; null once it ended
      // (or for a tenant that never had one).
      trial,
      credits: Object.fromEntries(balances.map((b) => [b.kind, b.remaining])),
      owned: owned.map((o) => ({
        code: o.addOn.code,
        name: localized(o.addOn),
        kind: o.addOn.kind,
        quantity: o.quantity,
        pendingQuantity: o.pendingQuantity,
        status: o.status,
        periodEnd: o.currentPeriodEnd?.toISOString() ?? null,
        chargedCents: o.chargedCents,
        // What this line will cost at renewal — a whole year, not the
        // prorated slice they paid mid-year; the founder price when it applies.
        renewalCents:
          renewalPrices.get(o.addOn.code) ??
          (cyclePriceCents(o.addOn, nextInterval) ?? o.addOn.priceCents) *
            o.quantity,
        currency: o.addOn.currency,
        origin: o.origin,
      })),
      renewal: renewal
        ? {
            cycleId: renewal.id,
            anniversaryAt: renewal.anniversaryAt.toISOString(),
            graceEndsAt: renewal.graceEndsAt.toISOString(),
            totalCents: renewal.totalCents,
            currency: renewal.currency,
            daysLeft: daysBetweenUtc(now, renewal.anniversaryAt),
            founderPrice:
              (renewal.quoteJson as unknown as CartQuote | null)
                ?.couponRenewal === true,
            billingInterval: renewal.billingInterval,
          }
        : null,
      // Interval of the running period, and a switch waiting for the next
      // renewal. Mid-period purchases are priced in `interval`.
      billing: {
        interval: currentInterval,
        pendingInterval: ctx.pendingBillingInterval ?? null,
        nextInterval,
      },
      // Every grant key → the cheapest product that provides it, priced for
      // THIS tenant today. The upsell price and the checkout price are the
      // same number because they come from the same read.
      offers: this.buildOffers(catalog, ctx, locale),
      // Whether each product can be bought RIGHT NOW, decided by the same
      // function the pre-payment guard uses. The storefront used to decide
      // this for itself by looking for an ownership row, so anything granted
      // without one — a comp, an operator override, every feature the demo
      // tenant has — showed a Buy button that checkout refuses. A rejected
      // line fails the entire cart, so the customer could not buy the product
      // they DID want either.
      purchasability: this.buildPurchasability(catalog, heldEnt, owned),
    };
  }

  @Get("me/invoices")
  @UseGuards(JwtAuthGuard)
  @SkipBranchScope()
  @ApiOperation({ summary: "Itemized à-la-carte invoices for this tenant" })
  async invoices(@Req() req: any) {
    // Reads tenant_invoices, not the legacy `invoices` archive: the two
    // coexist deliberately (that table holds tax records behind a NOT NULL
    // subscriptionId), and only one of them describes a purchase anybody can
    // still make.
    return {
      invoices: await this.tenantInvoices.listForTenant(req.user.tenantId),
    };
  }

  /**
   * The public price list.
   *
   * Marketing pages consume this rather than a hardcoded table, so a price
   * change in the superadmin panel cannot leave the website advertising an
   * amount checkout will not honour.
   */
  @Get("catalog/pricing")
  @Public()
  @ApiOperation({ summary: "Published catalog with prices (public)" })
  async pricing(@Query("locale") locale = "tr") {
    const rows = await this.prisma.marketplaceAddOn.findMany({
      where: { status: "published" },
      select: {
        code: true,
        name: true,
        description: true,
        kind: true,
        billing: true,
        priceCents: true,
        monthlyPriceCents: true,
        currency: true,
        creditKind: true,
        creditUnits: true,
        requiresLicense: true,
        // The storefront needs the prerequisite graph to build a legal basket.
        // Without it the first module→module dependency in the catalog
        // (module_personnel_card_shift → module_personnel) produces a cart
        // checkout's assertDeps rejects, killing every other line with it.
        deps: true,
        sortOrder: true,
        i18n: true,
      },
      orderBy: [{ sortOrder: "asc" }],
    });
    return {
      products: rows.map((r) => {
        const copy = (r.i18n as Record<string, any> | null)?.[locale];
        return {
          code: r.code,
          name: copy?.name ?? r.name,
          description: copy?.description ?? r.description,
          kind: r.kind,
          billing: r.billing,
          priceCents: r.priceCents,
          // Effective monthly price (override or derived); null for
          // one-time products, which cannot be paid monthly.
          monthlyPriceCents: effectiveMonthlyPriceCents(r),
          currency: r.currency,
          creditKind: r.creditKind,
          creditUnits: r.creditUnits,
          requiresLicense: r.requiresLicense,
          deps: r.deps,
          sortOrder: r.sortOrder,
          // Listed but not deliverable yet: shown as a free pre-order, not
          // a sale (see marketplace/preorder.const.ts).
          preorder: isPreorderOnly(r.code),
        };
      }),
    };
  }

  /**
   * The founder ("Kurucu") package as a package, not as a coupon code.
   *
   * The storefront used to hide the launch offer behind a coupon field: a
   * buyer had to know the word KURUCU and tick exactly the three right lines
   * before the price appeared. Competitors (Adisyo, Menulux) sell packages as
   * cards with one button, so the store and the public price list now render
   * this as a card. Terms come from FOUNDER_COUPON, the same object checkout
   * prices from; `remaining` counts paid redemptions the way the quote does.
   * Null once the offer can no longer be bought.
   */
  @Get("catalog/founder-offer")
  @Public()
  @ApiOperation({
    summary: "Founder package terms and remaining slots (public)",
  })
  async founderOffer() {
    const c = FOUNDER_COUPON;
    if (Date.now() >= c.validUntil.getTime()) return { offer: null };
    let redeemed = 0;
    try {
      const rows = await this.prisma.$queryRaw<{ tenantId: string }[]>`
        SELECT DISTINCT "tenantId" FROM checkout_intents
         WHERE status IN ('succeeded', 'provisioned')
           AND upper(btrim("cartJson"->>'couponCode')) = ${c.code}`;
      redeemed = rows.length;
    } catch {
      // The card is advertising; the quote still enforces the limit.
      redeemed = 0;
    }
    const remaining = Math.max(0, c.maxRedemptions - redeemed);
    if (remaining === 0) return { offer: null };
    return {
      offer: {
        code: c.code,
        bundleCodes: c.bundleCodes,
        bundleCents: c.bundleCents,
        extras: c.extras,
        renewalBundleCents: c.renewalBundleCents ?? null,
        validUntil: c.validUntil.toISOString(),
        maxRedemptions: c.maxRedemptions,
        remaining,
      },
    };
  }

  private buildPurchasability(
    catalog: Array<{
      code: string;
      kind: string;
      grants: unknown;
      requiresLicense: boolean;
      maxQuantity?: number | null;
      name: string;
    }>,
    ent: EntitlementSet,
    owned: Array<{
      quantity: number;
      status: string;
      addOn: { code: string };
    }>,
  ): Record<
    string,
    { ok: boolean; reason?: string; message?: string; preorderCoupon?: string }
  > {
    const activeByCode = new Map(
      owned
        .filter((o) => o.status === "active")
        .map((o) => [o.addOn.code, o.quantity]),
    );

    const out: Record<
      string,
      {
        ok: boolean;
        reason?: string;
        message?: string;
        preorderCoupon?: string;
      }
    > = {};
    for (const row of catalog) {
      const ownedQuantity = activeByCode.get(row.code) ?? 0;
      const blocked = evaluatePurchasability({
        addOn: {
          code: row.code,
          name: row.name,
          kind: row.kind,
          grants: (row.grants as Record<string, unknown> | null) ?? null,
          requiresLicense: row.requiresLicense,
          maxQuantity: row.maxQuantity ?? null,
        },
        entitlements: ent,
        ownedQuantity,
        isOwned: activeByCode.has(row.code),
        quantity: 1,
        // The store adds the licence to the basket itself when one is needed,
        // so a licence-gated product is not "unbuyable" — it is buyable WITH
        // the licence. Modelling the cart here keeps the store from greying
        // out its entire catalogue for a tenant who has not bought yet.
        cartCodes: new Set([LICENSE_PRODUCT_CODE]),
      });
      const preorderCoupon =
        blocked?.code === "ADDON_PREORDER_ONLY"
          ? preorderExemptCoupon(row.code)
          : null;
      out[row.code] = blocked
        ? {
            ok: false,
            reason: blocked.code,
            message: blocked.message,
            ...(preorderCoupon ? { preorderCoupon } : {}),
          }
        : { ok: true };
    }
    return out;
  }

  /**
   * Per-product renewal price, by code. An open renewal cycle is the frozen
   * truth; before one exists, a founder buyer's bundle is priced at the
   * coupon's renewal price the cycle will use. Products not in the map renew
   * at list.
   */
  /** The running Pro trial, read from its time-boxed entitlement rows. */
  private async proTrialFor(
    tenantId: string,
    now: Date,
  ): Promise<{ endsAt: string; daysLeft: number } | null> {
    try {
      const row = await this.prisma.featureEntitlement.findFirst({
        where: {
          tenantId,
          source: PRO_TRIAL_SOURCE,
          validUntil: { gt: now },
        },
        orderBy: { validUntil: "desc" },
        select: { validUntil: true },
      });
      if (!row?.validUntil) return null;
      return {
        endsAt: row.validUntil.toISOString(),
        daysLeft: Math.max(
          0,
          Math.ceil((row.validUntil.getTime() - now.getTime()) / 86_400_000),
        ),
      };
    } catch {
      return null;
    }
  }

  private renewalPrices(
    owned: { quantity: number; addOn: { code: string; priceCents: number } }[],
    frozen: CartQuote | undefined,
    renewalCoupon: string | null,
  ): Map<string, number> {
    if (frozen?.lines) {
      return new Map(frozen.lines.map((l) => [l.code, l.subtotalCents]));
    }
    if (!renewalCoupon) return new Map();
    const lines: PricedLine[] = owned.map((o) => ({
      type: "addon",
      code: o.addOn.code,
      name: o.addOn.code,
      qty: o.quantity,
      unitCents: o.addOn.priceCents,
      subtotalCents: o.addOn.priceCents * o.quantity,
      cadence: "yearly",
    }));
    applyRenewalCoupon(renewalCoupon, lines);
    return new Map(lines.map((l) => [l.code, l.subtotalCents]));
  }

  private buildOffers(
    catalog: Array<{
      code: string;
      name: string;
      kind: string;
      billing: string;
      priceCents: number;
      monthlyPriceCents?: number | null;
      currency: string;
      grants: unknown;
      i18n: unknown;
    }>,
    ctx: Parameters<LicensingService["price"]>[0],
    locale: string,
  ) {
    // Offers are priced for a purchase made NOW, i.e. in the interval of the
    // running period.
    const interval = currentIntervalOf(ctx);
    const out: Record<string, unknown> = {};
    // Cheapest first, so a key resolves to the least a tenant can spend.
    const sorted = [...catalog].sort((a, b) => a.priceCents - b.priceCents);
    for (const row of sorted) {
      const grants = (row.grants ?? {}) as Record<string, unknown>;
      const cyclePrice = cyclePriceCents(row, interval);
      const priced =
        cyclePrice !== null
          ? this.licensing.price(ctx, cyclePrice, { interval })
          : null;
      const summary = {
        code: row.code,
        name:
          (row.i18n as Record<string, { name?: string }> | null)?.[locale]
            ?.name ?? row.name,
        kind: row.kind,
        annualPriceCents: row.priceCents,
        monthlyPriceCents: effectiveMonthlyPriceCents(row),
        billingInterval: interval,
        proratedCents: priced?.unitCents ?? row.priceCents,
        currency: row.currency,
        periodEnd: priced?.periodEnd.toISOString() ?? null,
      };
      for (const key of Object.keys(grants)) {
        if (!(key in out)) out[key] = summary;
      }
    }
    return out;
  }
}
