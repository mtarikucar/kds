import type { LocalLine } from '../../lib/offline/localOrder';
import type { CartItem } from './posTypes';

/**
 * Cart lines as plain data for the offline outbox: what the POS needs to
 * show, print and total an order taken without a connection.
 */
export function toLocalLines(items: CartItem[]): LocalLine[] {
  return items.map((item) => ({
    productId: item.id,
    name: item.name,
    unitPrice: Number(item.price),
    quantity: item.quantity,
    notes: item.notes ?? null,
    modifiers: (item.modifiers ?? []).map((m) => ({
      name: m.name,
      priceAdjustment: Number(m.priceAdjustment),
      quantity: m.quantity,
    })),
  }));
}
