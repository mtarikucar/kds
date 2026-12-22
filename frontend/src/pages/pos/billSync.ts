import type { Order, OrderItem, UpdateOrderDto } from '../../types';
import type { CartItem } from './posTypes';
import { cartLineKey, mapOrderItemsToCart, normalizeCartLines } from './posCart';
import { toOrderItems } from './buildOrderData';

/**
 * Keeps the cart on screen and the saved bill in step.
 *
 * `BillBase` is the bill as it was when the cart was last loaded or saved. The
 * cashier's unsaved work is the difference between the cart and that base, so
 * a change made on another device can be taken in without losing it.
 */

/** The parts of a bill the cashier can edit. */
export interface BillDraft {
  cart: CartItem[];
  discount: number;
  notes: string;
  customerName: string;
  guestCount: number | null;
}

export interface BillBase extends BillDraft {
  orderId: string;
  /** Saved rows (id + quantity); absent when the bill was only saved offline. */
  rows?: Array<{ id: string; quantity: number }>;
  /** Changes when, and only when, something on the draft changed on the server. */
  version: string;
  /** Server time of the last change; an older answer is never loaded over it. */
  updatedAt: string;
}

const itemsOf = (order: Order): OrderItem[] => order.orderItems || order.items || [];

export function baseFromOrder(order: Order): BillBase {
  const items = itemsOf(order);
  const draft: BillDraft = {
    // A bill saved offline carries the cart as it was: nothing to map back.
    cart: (order.localCart as CartItem[] | undefined) ?? mapOrderItemsToCart(order),
    discount: Number(order.discount ?? 0) || 0,
    notes: order.notes || '',
    customerName: order.customerName || '',
    guestCount: order.guestCount ?? null,
  };
  const rows = items
    .filter((i) => !i.parentOrderItemId)
    .map((i) => ({ id: i.id, quantity: i.quantity }));
  return {
    ...draft,
    orderId: order.id,
    updatedAt: order.updatedAt ?? '',
    // Rows made up on this device mean nothing to the server.
    rows: order.isOffline ? undefined : rows,
    version: JSON.stringify([
      rows,
      draft.cart.map((l) => [cartLineKey(l), l.quantity, l.price]),
      draft.discount,
      draft.notes,
      draft.customerName,
      draft.guestCount,
    ]),
  };
}

function quantities(cart: CartItem[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const line of cart) {
    const key = cartLineKey(line);
    out.set(key, (out.get(key) ?? 0) + line.quantity);
  }
  return out;
}

export function sameDraft(a: BillDraft, b: BillDraft): boolean {
  if (
    a.discount !== b.discount ||
    a.notes !== b.notes ||
    a.customerName !== b.customerName ||
    (a.guestCount ?? 0) !== (b.guestCount ?? 0)
  ) {
    return false;
  }
  const qa = quantities(a.cart);
  const qb = quantities(b.cart);
  return qa.size === qb.size && [...qa].every(([key, n]) => qb.get(key) === n);
}

/** Put the changes made between `base` and `current` onto `next`. */
export function rebaseCart(base: CartItem[], current: CartItem[], next: CartItem[]): CartItem[] {
  const before = quantities(base);
  const now = quantities(current);
  const out = next.map((line) => ({ ...line }));
  for (const key of new Set([...before.keys(), ...now.keys()])) {
    let diff = (now.get(key) ?? 0) - (before.get(key) ?? 0);
    if (diff === 0) continue;
    const lines = out.filter((line) => cartLineKey(line) === key);
    if (diff > 0) {
      const source = current.filter((line) => cartLineKey(line) === key);
      if (source[0].weightGrams) {
        // Each weighing is its own line of one.
        out.push(...source.slice(-diff).map((line) => ({ ...line })));
      } else if (lines.length > 0) {
        lines[lines.length - 1].quantity += diff;
      } else {
        out.push({ ...source[source.length - 1], quantity: diff });
      }
      continue;
    }
    for (const line of lines.reverse()) {
      const off = Math.min(line.quantity, -diff);
      line.quantity -= off;
      diff += off;
    }
  }
  return normalizeCartLines(out.filter((line) => line.quantity > 0));
}

export function rebaseDraft(base: BillDraft, current: BillDraft, next: BillDraft): BillDraft {
  const pick = <K extends keyof BillDraft>(key: K): BillDraft[K] =>
    current[key] === base[key] ? next[key] : current[key];
  return {
    cart: rebaseCart(base.cart, current.cart, next.cart),
    discount: pick('discount'),
    notes: pick('notes'),
    customerName: pick('customerName'),
    guestCount: pick('guestCount'),
  };
}

/**
 * The edit to send for an open bill: every line, plus only those other fields
 * the cashier touched, so an edit here never overwrites a note or a discount
 * entered on another device. An emptied field is sent empty to clear it.
 */
export function buildOrderEdit(
  base: BillBase | null,
  draft: BillDraft,
  idempotencyKey: string,
): UpdateOrderDto {
  return {
    items: toOrderItems(draft.cart),
    ...(base?.rows ? { baseItems: base.rows } : {}),
    ...(!base || draft.discount !== base.discount ? { discount: draft.discount } : {}),
    ...(!base || draft.notes !== base.notes ? { notes: draft.notes } : {}),
    ...(!base || draft.customerName !== base.customerName
      ? { customerName: draft.customerName }
      : {}),
    ...((draft.guestCount ?? 0) !== (base?.guestCount ?? 0)
      ? { guestCount: draft.guestCount ?? 0 }
      : {}),
    idempotencyKey,
  };
}
