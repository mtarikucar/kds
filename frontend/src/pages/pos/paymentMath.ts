import type { PayableItem } from "../../types";

/** All sums here are whole kuruş, so shares and rests always add up. */
export const toKurus = (amount: number | string): number =>
  Math.round(Number(amount) * 100);

/** "123,45" or "123.45" in kuruş; NaN when it is not an amount. */
export function parseKurus(raw: string): number {
  const text = raw.trim().replace(",", ".");
  return /^\d+(\.\d{0,2})?$/.test(text) ? Math.round(Number(text) * 100) : NaN;
}

/** Units picked of a line; units paid elsewhere meanwhile cannot be picked. */
export const pickedUnits = (
  picks: Record<string, number>,
  item: PayableItem,
): number => Math.min(picks[item.orderItemId] ?? 0, item.remainingQuantity);

/**
 * What the picked units cost. All that is left of a line costs exactly what the
 * server says is left of it, rounding included.
 */
export function pickedKurus(
  items: PayableItem[],
  picks: Record<string, number>,
): number {
  return items.reduce((sum, item) => {
    const n = pickedUnits(picks, item);
    if (n === 0) return sum;
    return (
      sum +
      (n === item.remainingQuantity
        ? toKurus(item.remainingTotal)
        : Math.round(Number(item.unitTotal) * 100 * n))
    );
  }, 0);
}

/** The next person's share when `people` still have to pay; the last pays the rest. */
export const nextShareKurus = (dueKurus: number, people: number): number =>
  people <= 1 ? dueKurus : Math.floor(dueKurus / people);

/** The notes a guest is likely to hand over for this amount. */
export function cashSuggestions(kurus: number): number[] {
  if (!(kurus > 0)) return [];
  const rounded = [50, 100, 200, 500].map(
    (note) => Math.ceil(kurus / 100 / note) * note,
  );
  return [...new Set(rounded)]
    .filter((amount) => amount * 100 > kurus)
    .sort((a, b) => a - b)
    .slice(0, 3);
}
