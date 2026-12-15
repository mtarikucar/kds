/**
 * Monthly list prices — display mirror of
 * backend/src/modules/licensing/monthly-price.ts (the backend is the source of
 * truth; scripts/check-contract-drift.mjs keeps the constants in step).
 *
 * A product billed `annual` can also be paid monthly. Its monthly price is the
 * operator's `monthlyPriceCents` when set, otherwise
 *
 *     yearly / 12 × 1.2, rounded to the nearest 10 TL
 *
 * (4.900 TL/yr → 490 TL/mo). KDV-inclusive like every catalog price.
 */

export type BillingInterval = 'annual' | 'monthly';

/** Monthly costs 20% more than a twelfth of the yearly price. */
export const MONTHLY_MARKUP_PERCENT = 20;
/** Derived monthly prices are rounded to the nearest 10 TL (1000 kuruş). */
export const MONTHLY_ROUNDING_CENTS = 1000;

export interface MonthlyPriceSource {
  billing: string;
  priceCents: number;
  monthlyPriceCents?: number | null;
}

/** yearly / 12 × 1.2, rounded to the nearest 10 TL; 0 stays 0. */
export function deriveMonthlyPriceCents(yearlyCents: number): number {
  if (!Number.isFinite(yearlyCents) || yearlyCents <= 0) return 0;
  const raw = (yearlyCents * (100 + MONTHLY_MARKUP_PERCENT)) / (12 * 100);
  const rounded =
    Math.round(raw / MONTHLY_ROUNDING_CENTS) * MONTHLY_ROUNDING_CENTS;
  return Math.max(rounded, MONTHLY_ROUNDING_CENTS);
}

/** Monthly price for one unit, or null when the product has no monthly cycle. */
export function effectiveMonthlyPriceCents(
  row: MonthlyPriceSource,
): number | null {
  if (row.billing !== 'annual') return null;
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

/** List price of one cycle of `interval`, or null for one-time products. */
export function cyclePriceCents(
  row: MonthlyPriceSource,
  interval: BillingInterval,
): number | null {
  if (row.billing !== 'annual') return null;
  return interval === 'monthly' ? effectiveMonthlyPriceCents(row) : row.priceCents;
}

/** What paying yearly saves over twelve monthly payments, kuruş (≥ 0). */
export function yearlySavingCents(row: MonthlyPriceSource): number {
  const monthly = effectiveMonthlyPriceCents(row);
  if (monthly === null) return 0;
  return Math.max(0, monthly * 12 - row.priceCents);
}
