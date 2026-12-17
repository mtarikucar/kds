import { describe, it, expect } from 'vitest';
import {
  calculateSubtotal,
  getCartLineId,
  mapOrderItemsToCart,
  mergeCartItem,
  setLineComplimentary,
} from './posCart';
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
});
