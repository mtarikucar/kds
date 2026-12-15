/** Parse a money/percent field; null when it isn't a valid number in range. */
export function parseChargeInput(raw: string, max: number): number | null {
  const v = raw.trim().replace(',', '.');
  if (v === '') return 0;
  if (!/^\d+(\.\d{1,2})?$/.test(v)) return null;
  const n = Number(v);
  return n >= 0 && n <= max ? n : null;
}
