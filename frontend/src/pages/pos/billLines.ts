import type { CartItem } from "./posTypes";
import { cartLineKey, computeCartLineId, getCartLineId } from "./posCart";

/** Part of one cart line, in the section of the bill it belongs to. */
export interface BillRow {
  line: CartItem;
  lineId: string;
  /** Units of the line in this section. */
  quantity: number;
}

export interface BillSections {
  /** Not saved yet: the kitchen has not seen these. */
  fresh: BillRow[];
  /** Saved, but held back from the kitchen until the course is fired. */
  held: BillRow[];
  /** Saved and with the kitchen. */
  sent: BillRow[];
  /** Saved units the cashier took off; still on the bill until it is saved. */
  removed: BillRow[];
}

/** The thing sold, whatever was done to the line since (free, held, noted). */
const productKey = (item: CartItem) =>
  `${computeCartLineId(item.id, item.modifiers, item.comboSelections)}::${item.weightGrams ?? ""}`;

const isCombo = (item: CartItem) => (item.comboSelections?.length ?? 0) > 0;

/**
 * Splits the bill on screen into what the kitchen already has and what it has
 * not. A line of 3 of which 2 were saved shows as 2 sent and 1 new. Making a
 * saved line free, or changing its note, does not turn it into a new one.
 */
export function splitBill(
  base: CartItem[] | null | undefined,
  cart: CartItem[],
): BillSections {
  const saved = (base ?? []).map((line) => ({ line, left: line.quantity }));
  const kept = cart.map(() => 0);

  const claim = (matches: (saved: CartItem, now: CartItem) => boolean) =>
    cart.forEach((line, i) => {
      for (const row of saved) {
        const take = Math.min(row.left, line.quantity - kept[i]);
        if (take > 0 && matches(row.line, line)) {
          row.left -= take;
          kept[i] += take;
        }
      }
    });
  claim((a, b) => cartLineKey(a) === cartLineKey(b));
  claim((a, b) => productKey(a) === productKey(b));

  const out: BillSections = { fresh: [], held: [], sent: [], removed: [] };
  cart.forEach((line, i) => {
    const lineId = getCartLineId(line);
    if (kept[i] > 0)
      (line.held ? out.held : out.sent).push({
        line,
        lineId,
        quantity: kept[i],
      });
    if (line.quantity > kept[i])
      out.fresh.push({ line, lineId, quantity: line.quantity - kept[i] });
  });
  for (const row of saved) {
    if (row.left > 0) {
      out.removed.push({
        line: row.line,
        lineId: `removed::${getCartLineId(row.line)}`,
        quantity: row.left,
      });
    }
  }
  return out;
}

export const countUnits = (rows: BillRow[]): number =>
  rows.reduce((sum, row) => sum + row.quantity, 0);

/** Options, combo picks and weight of a line, as one readable text. */
export function lineDetail(item: CartItem): string {
  const picks = isCombo(item)
    ? (item.comboNames ??
      (item.comboSelections ?? []).map(
        (sel) =>
          (item.comboGroups ?? [])
            .flatMap((g) => g.items)
            .find((i) => i.componentProductId === sel.componentProductId)
            ?.name ?? "",
      ))
    : [];
  return [
    picks.filter(Boolean).join(" + "),
    (item.modifiers ?? [])
      .map((m) => (m.quantity > 1 ? `${m.name} ×${m.quantity}` : m.name))
      .join(", "),
    item.weightGrams
      ? `${(item.weightGrams / 1000).toFixed(3).replace(".", ",")} kg`
      : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

/** The one thing the cashier most likely wants to do with the bill next. */
export type BillAction = "send" | "save" | "pay" | "none";

export function nextBillAction(args: {
  itemCount: number;
  /** New units that go to the kitchen on saving (held ones do not). */
  toKitchen: number;
  isSaved: boolean;
  isDirty: boolean;
  /** Orders are sent first and paid later. */
  isTwoStep: boolean;
}): BillAction {
  if (args.itemCount === 0) return "none";
  if (!args.isTwoStep || (args.isSaved && !args.isDirty)) return "pay";
  return args.toKitchen > 0 ? "send" : "save";
}

export { isCombo };
