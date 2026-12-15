import type { CartItem } from '../../pages/pos/posTypes';
import type { CustomerDisplayLine } from './customerDisplayChannel';
import { calculateItemTotal } from '../../pages/pos/posCart';

/** Turn POS cart lines into display lines with formatted totals. */
export function toCustomerDisplayLines(
  cart: CartItem[],
  format: (n: number) => string,
): CustomerDisplayLine[] {
  return cart.map((item, i) => {
    const detail = (item.modifiers ?? [])
      .map((m) => (m.quantity > 1 ? `${m.quantity}× ${m.name}` : m.name))
      .filter(Boolean)
      .join(', ');
    return {
      key: item.lineId ?? `${item.id}-${i}`,
      name: item.name,
      quantity: item.quantity,
      detail: detail || undefined,
      lineTotal: format(
        calculateItemTotal(Number(item.price), item.modifiers ?? [], item.quantity),
      ),
    };
  });
}
