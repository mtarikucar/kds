/**
 * Monthly list prices.
 *
 * Owner decision (15 Dec 2026): a product billed `annual` can also be paid
 * monthly. Its monthly price is the operator's `monthlyPriceCents` when set,
 * otherwise derived from the yearly list price:
 *
 *     yearly / 12 × 1.2, rounded to the nearest 10 TL
 *
 * (4.900 TL/yr → 490 TL/mo, 2.499 → 250, 1.290 → 130). Like every catalog
 * price it is KDV-inclusive. One-time products (credits, services) have no
 * monthly price.
 *
 * Pure, framework-free; mirrored in frontend/src/lib/monthlyPrice.ts and
 * landing/src/lib/monthlyPrice.ts (scripts/check-contract-drift.mjs keeps the
 * constants in step).
 */

/** Monthly costs 20% more than a twelfth of the yearly price. */
export const MONTHLY_MARKUP_PERCENT = 20;
/** Derived monthly prices are rounded to the nearest 10 TL (1000 kuruş). */
export const MONTHLY_ROUNDING_CENTS = 1000;

export interface MonthlyPriceSource {
  billing: string;
  /** Yearly KDV-inclusive list price, kuruş. */
  priceCents: number;
  /** Operator override, kuruş. Null/undefined: derived. */
  monthlyPriceCents?: number | null;
}

/** yearly / 12 × 1.2, rounded to the nearest 10 TL; 0 stays 0. */
export function deriveMonthlyPriceCents(yearlyCents: number): number {
  if (!Number.isFinite(yearlyCents) || yearlyCents <= 0) return 0;
  // Integer arithmetic up to the final rounding: yearly × 120 / (12 × 100).
  const raw = (yearlyCents * (100 + MONTHLY_MARKUP_PERCENT)) / (12 * 100);
  const rounded =
    Math.round(raw / MONTHLY_ROUNDING_CENTS) * MONTHLY_ROUNDING_CENTS;
  // A priced product never becomes free by rounding.
  return Math.max(rounded, MONTHLY_ROUNDING_CENTS);
}

/**
 * The monthly price checkout charges for one unit, or null when the product
 * cannot be paid monthly (anything not billed `annual`).
 */
export function effectiveMonthlyPriceCents(
  row: MonthlyPriceSource,
): number | null {
  if (row.billing !== "annual") return null;
  if (
    row.monthlyPriceCents !== null &&
    row.monthlyPriceCents !== undefined &&
    Number.isInteger(row.monthlyPriceCents) &&
    row.monthlyPriceCents >= 0
  ) {
    return row.monthlyPriceCents;
  }
  return deriveMonthlyPriceCents(row.priceCents);
}

/**
 * The price of one cycle of `interval` — yearly list for annual, the
 * effective monthly price for monthly. Null for products without that cycle.
 */
export function cyclePriceCents(
  row: MonthlyPriceSource,
  interval: "annual" | "monthly",
): number | null {
  if (row.billing !== "annual") return null;
  return interval === "monthly"
    ? effectiveMonthlyPriceCents(row)
    : row.priceCents;
}

/** What paying yearly saves over twelve monthly payments, kuruş (≥ 0). */
export function yearlySavingCents(row: MonthlyPriceSource): number {
  const monthly = effectiveMonthlyPriceCents(row);
  if (monthly === null) return 0;
  return Math.max(0, monthly * 12 - row.priceCents);
}
