import { FOUNDER_COUPON } from "../checkout/coupons";

/**
 * Products that are on the price list but cannot be delivered yet.
 *
 * Each one waits on something outside this codebase:
 * - `fiscal_hugin`: Hugin's GMP-3 SDK and an authorised-service integration
 *   approval; the local-bridge Hugin driver is a scaffold and real mode fails
 *   closed.
 * - `onsite_install_full`: nobody is contracted to travel to the business.
 *
 * Until then the store takes a free pre-order (an interest record) instead of
 * money. Remove a code from this set in the same change that makes it work.
 *
 * The delivery platforms (Yemeksepeti, Getir, Trendyol Yemek, Migros Yemek)
 * still wait on POS-partner approval, but since 18 Dec they are no longer a
 * separate product: they ship inside the Pro package, whose other parts
 * (stock, AI studio, API, customer display) work today. The store tells the
 * buyer the platforms switch on when each one approves us.
 */
export const PREORDER_ADDON_CODES: ReadonlySet<string> = new Set([
  "fiscal_hugin",
  "onsite_install_full",
]);

/**
 * `domain_registration` is sellable only while Cloudflare Registrar is
 * actually usable (keys set and the token allowed to register). The
 * DomainRegistrationService probes that and flips this flag; until then the
 * store takes a pre-order instead of money for a domain we cannot buy.
 */
let domainSalesOpen = false;
export function setDomainSalesOpen(open: boolean): void {
  domainSalesOpen = open;
}

export function isPreorderOnly(code: string): boolean {
  if (code === "domain_registration") return !domainSalesOpen;
  return PREORDER_ADDON_CODES.has(code);
}

/**
 * A pre-order product may still be sold as part of the founder bundle when
 * the bundle names it. Today's bundle (Standart licence + plan_pro) names
 * none, so this returns null for every code; it stays so a future bundle can
 * carry an unfinished product without a new code path.
 * Returns the coupon code that lets this product into a cart, if any.
 */
export function preorderExemptCoupon(code: string): string | null {
  return FOUNDER_COUPON.bundleCodes.includes(code) && isPreorderOnly(code)
    ? FOUNDER_COUPON.code
    : null;
}
