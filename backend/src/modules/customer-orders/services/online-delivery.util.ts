/**
 * Teslimat ücreti for the restaurant's own online delivery orders.
 *
 * Flat, KDV-inclusive fee from POS settings; waived when the basket (items
 * total) reaches the free-delivery threshold. 0 or unset fee = free delivery,
 * 0 or unset threshold = never waived. Pure, rounded to kuruş.
 */
export function computeOnlineDeliveryFee(
  itemsTotal: number,
  fee: unknown,
  freeOver: unknown,
): number {
  const f = Number(fee ?? 0);
  if (!Number.isFinite(f) || f <= 0) return 0;
  const threshold = Number(freeOver ?? 0);
  if (Number.isFinite(threshold) && threshold > 0 && itemsTotal >= threshold) {
    return 0;
  }
  return Math.round(f * 100) / 100;
}
