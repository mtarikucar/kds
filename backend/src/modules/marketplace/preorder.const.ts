import { FOUNDER_COUPON } from "../checkout/coupons";

/**
 * Products that are on the price list but cannot be delivered yet.
 *
 * Each one waits on something outside this codebase:
 * - `fiscal_hugin`: Hugin's GMP-3 SDK and an authorised-service integration
 *   approval; the local-bridge Hugin driver is a scaffold and real mode fails
 *   closed.
 * - `delivery_platforms`: POS-partner approval and test accounts from
 *   Yemeksepeti, Getir, Trendyol Yemek and Migros Yemek; none of the adapters
 *   has ever run against a real account.
 * - `caller_id_integration`: no telephony provider or caller-ID device is
 *   connected; only a generic signed webhook exists.
 * - `onsite_install_full`: nobody is contracted to travel to the business.
 *
 * Until then the store takes a free pre-order (an interest record) instead of
 * money. Remove a code from this set in the same change that makes it work.
 */
export const PREORDER_ADDON_CODES: ReadonlySet<string> = new Set([
  "fiscal_hugin",
  "delivery_platforms",
  "caller_id_integration",
  "onsite_install_full",
]);

export function isPreorderOnly(code: string): boolean {
  return PREORDER_ADDON_CODES.has(code);
}

/**
 * A pre-order product may still be sold as part of the founder bundle: the
 * bundle's other lines (licence + advanced reports, 6.190 TL at list) are
 * worth more than its 4.990 TL price on their own, and the buyer is told that
 * the delivery integrations switch on when the platforms approve us.
 * Returns the coupon code that lets this product into a cart, if any.
 */
export function preorderExemptCoupon(code: string): string | null {
  return FOUNDER_COUPON.bundleCodes.includes(code) && isPreorderOnly(code)
    ? FOUNDER_COUPON.code
    : null;
}
