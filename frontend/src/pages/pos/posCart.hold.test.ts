import { describe, it, expect } from 'vitest';
import { mapOrderItemsToCart, setLineHold, getCartLineId } from './posCart';
import type { CartItem } from './posTypes';
import type { Order } from '../../types';

const line = (id: string, over: Partial<CartItem> = {}): CartItem =>
  ({ id, name: id, price: 10, quantity: 1, lineId: `${id}::::`, ...over } as CartItem);

describe('setLineHold', () => {
  it('holds one line in a course and leaves siblings alone', () => {
    const cart = [line('soup'), line('kebab')];
    const out = setLineHold(cart, getCartLineId(cart[1]), true, 2);
    expect(out[0]).toBe(cart[0]);
    expect(out[1]).toMatchObject({ held: true, course: 2 });
  });

  it('releasing clears both the hold and the course', () => {
    const cart = [line('kebab', { held: true, course: 3 })];
    const out = setLineHold(cart, getCartLineId(cart[0]), false);
    expect(out[0]).not.toHaveProperty('held');
    expect(out[0]).not.toHaveProperty('course');
  });
});

describe('mapOrderItemsToCart keeps marş state', () => {
  it('carries held/course from a saved order back into the cart', () => {
    const order = {
      orderItems: [
        { id: 'i1', productId: 'soup', product: { id: 'soup', name: 'Çorba', price: 10 }, quantity: 1, unitPrice: 10, notes: null },
        { id: 'i2', productId: 'kebab', product: { id: 'kebab', name: 'Adana', price: 20 }, quantity: 1, unitPrice: 20, notes: null, held: true, course: 2 },
      ],
    } as unknown as Pick<Order, 'orderItems' | 'items'>;
    const cart = mapOrderItemsToCart(order);
    expect(cart[0]).not.toHaveProperty('held');
    expect(cart[1]).toMatchObject({ held: true, course: 2 });
  });
});
