import { describe, expect, it } from 'vitest';
import type { Order, Product } from '../../types';
import { orderLines, reorderFromMenu } from './orders';

/**
 * A combo is stored as a 0 parent plus children that carry the money. Adding
 * every row back charged the guest about twice, so combos are never re-added.
 */
const row = (over: object) => ({
  quantity: 1,
  unitPrice: 0,
  subtotal: 0,
  parentOrderItemId: null,
  notes: null,
  modifiers: [],
  ...over,
});
const order = {
  id: 'o1',
  status: 'PAID',
  orderItems: [
    row({ id: 'a', quantity: 2, unitPrice: 25, subtotal: 50, product: { id: 'ayran', name: 'Ayran' } }),
    row({ id: 'b', product: { id: 'mega', name: 'Mega Menü' } }),
    row({ id: 'c', subtotal: 60, parentOrderItemId: 'b', product: { id: 'burger', name: 'Burger' } }),
    row({ id: 'd', subtotal: 35, parentOrderItemId: 'b', product: { id: 'cola', name: 'Cola' } }),
  ],
} as unknown as Order;
const dish = (over: object) =>
  ({ isAvailable: true, modifierGroups: [], ...over }) as unknown as Product;
const menu = [
  dish({ id: 'ayran', name: 'Ayran', price: 40 }),
  dish({ id: 'burger', name: 'Burger', price: 70 }),
  dish({ id: 'cola', name: 'Cola', price: 40 }),
];

describe('orderLines', () => {
  it('folds a combo into one line with its money and parts', () => {
    expect(orderLines(order).map((l) => [l.name, l.total, l.details])).toEqual([
      ['Ayran', 50, []],
      ['Mega Menü', 95, ['Burger', 'Cola']],
    ]);
  });
});

describe('reorderFromMenu', () => {
  it('re-adds only plain rows, at what the menu costs today', () => {
    const { lines, skipped, skippedCombo } = reorderFromMenu(order, menu);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ quantity: 2, product: { id: 'ayran', price: 40 } });
    expect(skipped).toEqual([]);
    expect(skippedCombo).toBe(true);
  });

  it('names a dish that has left the menu, sold out, or lost a chosen option', () => {
    const plain = { ...order, orderItems: [order.orderItems![0]] } as Order;
    expect(reorderFromMenu(plain, [])).toEqual({ lines: [], skipped: ['Ayran'], skippedCombo: false });
    expect(reorderFromMenu(plain, [dish({ id: 'ayran', isAvailable: false })]).skipped).toEqual(['Ayran']);

    const withOption = {
      ...plain,
      orderItems: [{ ...plain.orderItems![0], modifiers: [{ modifierId: 'big', quantity: 1 }] }],
    } as unknown as Order;
    expect(reorderFromMenu(withOption, menu).skipped).toEqual(['Ayran']);
  });

  it('charges a kept option at its current price', () => {
    const big = { id: 'big', name: 'big', displayName: 'Büyük', priceAdjustment: '7.5' };
    const withOption = {
      ...order,
      orderItems: [{ ...order.orderItems![0], modifiers: [{ modifierId: 'big', quantity: 1 }] }],
    } as unknown as Order;
    const { lines } = reorderFromMenu(withOption, [
      dish({ id: 'ayran', price: 40, modifierGroups: [{ id: 'g', modifiers: [big] }] }),
    ]);
    expect(lines[0].modifiers).toEqual([
      { id: 'big', name: 'big', displayName: 'Büyük', priceAdjustment: 7.5, quantity: 1 },
    ]);
  });
});
