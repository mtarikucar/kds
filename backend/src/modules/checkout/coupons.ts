import type { PricedLine, QuoteWarning } from "./checkout.types";

/**
 * Checkout coupons. Deliberately code-defined rather than a table: there is
 * one launch offer, its terms are fixed, and a price rule that lives next to
 * its tests cannot be edited into something nobody reviewed.
 *
 * A coupon re-prices EXISTING cart lines (never adds a negative line), so the
 * invoice, each add-on's `chargedCents` and the PayTR amount stay one number.
 * The bundle price is spread over the bundle lines in proportion to their
 * own price; the last line takes the rounding remainder.
 */
export interface BundleCoupon {
  code: string;
  /** Exclusive end of validity, UTC. */
  validUntil: Date;
  /** Tenants that may redeem it, across all of HummyTummy. */
  maxRedemptions: number;
  /** Add-on codes that must ALL be in the cart (qty 1) for the bundle price. */
  bundleCodes: string[];
  /** KDV-inclusive price for the whole bundle, for a full year, in kuruş. */
  bundleCents: number;
  /** Optional add-ons with their own coupon price (full year, kuruş). */
  extras: Record<string, number>;
  /**
   * KDV-inclusive bundle price for the FIRST renewal after the coupon
   * purchase (the second year), in kuruş. Later renewals, and extras, renew
   * at list. Unset: the coupon gives nothing at renewal.
   */
  renewalBundleCents?: number;
}

/**
 * "Kurucu müşteri" launch offer: licence + delivery integrations + advanced
 * reports (list 8.689 TL) for 4.990 TL a year, inventory module 1.990 TL
 * (list 3.900 TL). First 10 businesses, until the end of 31 January 2027
 * Istanbul time. The second year renews the same bundle at 6.950 TL; from
 * the third year on it renews at list.
 */
export const FOUNDER_COUPON: BundleCoupon = {
  code: "KURUCU",
  validUntil: new Date("2027-01-31T21:00:00.000Z"),
  maxRedemptions: 10,
  bundleCodes: ["license_annual", "delivery_platforms", "advanced_reports"],
  bundleCents: 499_000,
  extras: { module_inventory: 199_000 },
  renewalBundleCents: 695_000,
};

export const COUPONS: BundleCoupon[] = [FOUNDER_COUPON];

export function normalizeCouponCode(code: string | undefined | null): string {
  return (code ?? "").trim().toUpperCase();
}

export function findCoupon(code: string): BundleCoupon | undefined {
  return COUPONS.find((c) => c.code === code);
}

export interface CouponUsage {
  /** Tenants that have paid with this coupon (excluding the caller). */
  redeemedByOthers: number;
  /** The caller's tenant already paid with it. */
  redeemedByTenant: boolean;
}

/**
 * Re-prices `lines` in place. Returns a warning when the coupon cannot apply;
 * the cart is then priced at list, so the buyer sees why before paying.
 *
 * `usage` is null when the cart is being settled: the buyer was shown, and
 * charged, the coupon price, and the settlement re-quote must reproduce it
 * even if the 10th slot was taken between payment and callback.
 */
export function applyCoupon(
  rawCode: string | undefined,
  lines: PricedLine[],
  now: Date,
  usage: CouponUsage | null,
): QuoteWarning | null {
  const code = normalizeCouponCode(rawCode);
  if (!code) return null;
  const coupon = findCoupon(code);
  if (!coupon) return { code: "coupon_unknown", ref: code };
  if (now.getTime() >= coupon.validUntil.getTime()) {
    return { code: "coupon_expired", ref: code };
  }
  if (usage) {
    if (usage.redeemedByTenant) {
      return { code: "coupon_already_used", ref: code };
    }
    if (usage.redeemedByOthers >= coupon.maxRedemptions) {
      return { code: "coupon_exhausted", ref: code };
    }
  }

  const addonLine = (c: string) =>
    lines.find((l) => l.type === "addon" && l.code === c);
  if (!priceBundle(coupon, lines, coupon.bundleCents)) {
    return { code: "coupon_not_applicable", ref: code };
  }

  for (const [extraCode, extraCents] of Object.entries(coupon.extras)) {
    const line = addonLine(extraCode);
    if (!line || line.qty !== 1) continue;
    const full = line.meta?.annualPriceCents ?? line.subtotalCents;
    reprice(
      line,
      Math.round((extraCents * line.subtotalCents) / Math.max(1, full)),
      coupon.code,
    );
  }
  return null;
}

/**
 * Re-prices the founder bundle for the first renewal after the coupon
 * purchase. Called only for carts the server built itself (a generated
 * RenewalCycle, see RenewalCycleService), which is why it skips the validity
 * window and redemption limits: eligibility was decided from the tenant's
 * paid history when the cycle was generated, and the coupon's end date
 * bounds when it can be BOUGHT, not when its second year falls.
 *
 * Extras renew at list. Returns a warning (cart stays at list) when the
 * bundle is no longer complete — e.g. the tenant dropped one of its parts.
 */
export function applyRenewalCoupon(
  rawCode: string | undefined,
  lines: PricedLine[],
): QuoteWarning | null {
  const code = normalizeCouponCode(rawCode);
  if (!code) return null;
  const coupon = findCoupon(code);
  if (!coupon || coupon.renewalBundleCents === undefined) {
    return { code: "coupon_unknown", ref: code };
  }
  if (!priceBundle(coupon, lines, coupon.renewalBundleCents)) {
    return { code: "coupon_not_applicable", ref: code };
  }
  return null;
}

/**
 * Spreads `bundleCents` (a full-year price) over the coupon's bundle lines in
 * proportion to their own price; the last line takes the rounding remainder.
 * Returns false, touching nothing, when a bundle line is missing or qty != 1.
 */
function priceBundle(
  coupon: BundleCoupon,
  lines: PricedLine[],
  bundleCents: number,
): boolean {
  const bundle = coupon.bundleCodes.map((c) =>
    lines.find((l) => l.type === "addon" && l.code === c),
  );
  if (bundle.some((l) => !l || l.qty !== 1)) return false;
  const bundleLines = bundle as PricedLine[];

  // Annual lines may be prorated to an existing anniversary; the coupon
  // price is for a full year, so it is prorated by the same fraction.
  const listTotal = bundleLines.reduce((a, l) => a + l.subtotalCents, 0);
  const fullYearList = bundleLines.reduce(
    (a, l) => a + (l.meta?.annualPriceCents ?? l.subtotalCents),
    0,
  );
  const target = Math.round(
    (bundleCents * listTotal) / Math.max(1, fullYearList),
  );
  let remaining = target;
  bundleLines.forEach((line, i) => {
    const share =
      i === bundleLines.length - 1
        ? remaining
        : Math.round((target * line.subtotalCents) / Math.max(1, listTotal));
    remaining -= share;
    reprice(line, share, coupon.code);
  });
  return true;
}

function reprice(line: PricedLine, cents: number, couponCode: string) {
  line.meta = {
    ...line.meta,
    couponCode,
    listSubtotalCents: line.subtotalCents,
  };
  line.unitCents = cents;
  line.subtotalCents = cents;
}
