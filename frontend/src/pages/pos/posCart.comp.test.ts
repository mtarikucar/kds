import { describe, it, expect } from 'vitest';
import {
  calculateSubtotal,
  getCartLineId,
  mapOrderItemsToCart,
  mergeCartItem,
  setLineComplimentary,
  setLineHold,
  setLineNote,
  splitLine,
} from './posCart';
import { splitBill } from './billLines';
import { rebaseCart } from './billSync';
import { buildOrderData } from './buildOrderData';
import type { CartItem } from './posTypes';
import type { Order, Product } from '../../types';

const product = (id: string, price: number) =>
  ({ id, name: id, price }) as unknown as Product;
const line = (id: string, price: number, extra: Partial<CartItem> = {}): CartItem =>
  ({ ...product(id, price), quantity: 1, modifiers: [], ...extra }) as CartItem;

describe('ikram (complimentary) cart lines', () => {
  it('counts a comp line as zero in the subtotal', () => {
    const cart = [line('tea', 20, { quantity: 2 }), line('cake', 50, { complimentary: true })];
    expect(calculateSubtotal(cart)).toBe(40);
  });

  it('toggles comp on one line and gives it its own identity', () => {
    const cart = mergeCartItem([], product('tea', 20), 1, []);
    const comped = setLineComplimentary(cart, getCartLineId(cart[0]), true);
    expect(comped[0].complimentary).toBe(true);
    // A new tea must not merge into the free line.
    const more = mergeCartItem(comped, product('tea', 20), 1, []);
    expect(more).toHaveLength(2);
    expect(new Set(more.map(getCartLineId)).size).toBe(2);
    // Undoing comp keeps line ids unique.
    const back = setLineComplimentary(more, getCartLineId(more[0]), false);
    expect(back[0].complimentary).toBeUndefined();
    expect(new Set(back.map(getCartLineId)).size).toBe(2);
  });

  it('sends complimentary only on comp lines', () => {
    const data = buildOrderData({
      isTablelessMode: true,
      selectedTable: null,
      customerName: '',
      orderNotes: '',
      discount: 0,
      cartItems: [line('tea', 20), line('cake', 50, { complimentary: true })],
      generateId: () => 'k',
    });
    expect(data.items[0]).not.toHaveProperty('complimentary');
    expect(data.items[1]).toMatchObject({ productId: 'cake', complimentary: true });
  });

  it('reloads a saved comp line at its list value, still comped', () => {
    const order = {
      orderItems: [
        {
          id: 'i1',
          productId: 'cake',
          product: product('cake', 50),
          quantity: 1,
          unitPrice: 0,
          listUnitPrice: 55,
          isComplimentary: true,
          notes: null,
          modifiers: [],
        },
      ],
    } as unknown as Order;
    const [item] = mapOrderItemsToCart(order);
    expect(item.complimentary).toBe(true);
    expect(item.price).toBe(55);
    expect(calculateSubtotal([item])).toBe(0);
  });

  describe('a line of which a part was saved before', () => {
    const saved = mergeCartItem([], product('tea', 20), 2, []);
    const cart = mergeCartItem(saved, product('tea', 20), 1, []);
    const id = getCartLineId(cart[0]);
    const seen = (rows: { line: CartItem; quantity: number }[]) =>
      rows.map((r) => [r.quantity, !!r.line.complimentary, !!r.line.held, r.line.notes ?? '']);

    it('only gives the new tea free', () => {
      const comped = setLineComplimentary(splitLine(cart, id, 2), id, true);
      expect(calculateSubtotal(comped)).toBe(40);
      const bill = splitBill(saved, comped);
      expect(seen(bill.fresh)).toEqual([[1, true, false, '']]);
      expect(seen(bill.sent)).toEqual([[2, false, false, '']]);
      expect(bill.removed).toEqual([]);
      expect(new Set(comped.map(getCartLineId)).size).toBe(2);
    });

    it('only holds or notes the new tea', () => {
      const held = splitBill(saved, setLineHold(splitLine(cart, id, 2), id, true, 2));
      expect(seen(held.fresh)).toEqual([[1, false, true, '']]);
      expect(seen(held.sent)).toEqual([[2, false, false, '']]);
      const noted = splitBill(saved, setLineNote(splitLine(cart, id, 2), id, 'açık'));
      expect(seen(noted.fresh)).toEqual([[1, false, false, 'açık']]);
      expect(seen(noted.sent)).toEqual([[2, false, false, '']]);
    });

    it('keeps the free tea when another device adds to the bill', () => {
      const comped = setLineComplimentary(splitLine(cart, id, 2), id, true);
      const next = mergeCartItem(saved, product('cake', 50), 1, []);
      expect(calculateSubtotal(rebaseCart(saved, comped, next))).toBe(90);
    });

    it('leaves a line alone that is all new, or all saved', () => {
      expect(splitLine(cart, id, 0)).toBe(cart);
      expect(splitLine(cart, id, 3)).toBe(cart);
      expect(splitLine(cart, 'other', 1)).toBe(cart);
    });
  });
});
