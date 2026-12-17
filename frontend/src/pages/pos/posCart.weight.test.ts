import { describe, expect, it } from 'vitest';
import { addWeighedLine, mergeCartItem } from './posCart';
import type { Product } from '../../types';

const cheese = { id: 'p1', name: 'Kaşar', price: 400, soldByWeight: true } as unknown as Product;

describe('addWeighedLine', () => {
  it('prices the line at price per kg x kg and never merges', () => {
    let cart = addWeighedLine([], cheese, 450);
    cart = addWeighedLine(cart, cheese, 450);
    expect(cart).toHaveLength(2);
    expect(cart[0]).toMatchObject({ price: 180, quantity: 1, weightGrams: 450 });
    expect(cart[0].lineId).not.toBe(cart[1].lineId);
  });
  it('keeps a plain add from merging into a weighed line', () => {
    const cart = mergeCartItem(addWeighedLine([], cheese, 300), cheese, 1, []);
    expect(cart).toHaveLength(2);
  });
});
