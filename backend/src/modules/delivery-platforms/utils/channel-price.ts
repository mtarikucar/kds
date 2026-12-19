/**
 * Channel pricing: a delivery platform's menu can be priced a percentage
 * above the restaurant's own price, so the restaurant's own site / QR menu
 * stays the cheapest place to order. The marked-up price is rounded UP to
 * the next 0.50 TL so the platform menu shows tidy prices.
 */
export function applyChannelMarkup(
  price: number,
  markupPercent: unknown,
): number {
  const base = Number(price);
  if (!Number.isFinite(base) || base <= 0) return base;
  const pct = Math.round(Number(markupPercent));
  if (!Number.isFinite(pct) || pct <= 0) return base;
  const raised = base * (1 + Math.min(pct, 100) / 100);
  // Work in kuruş to avoid float drift (e.g. 110.00000001 -> 110.5).
  const kurus = Math.round(raised * 100);
  return Math.ceil(kurus / 50) * 0.5;
}
