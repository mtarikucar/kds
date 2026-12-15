/**
 * Parse a money amount typed by staff: accepts "1.250,50", "1250,5" or
 * "1250.50". Returns null for anything that is not a non-negative amount
 * with at most two decimals.
 */
export function parseMoneyInput(raw: string): number | null {
  let s = raw.trim().replace(/\s/g, '');
  if (!s) return null;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}
