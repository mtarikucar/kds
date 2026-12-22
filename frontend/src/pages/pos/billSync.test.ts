import { describe, expect, it } from 'vitest';
import type { Order } from '../../types';
import type { CartItem } from './posTypes';
import { baseFromOrder, buildOrderEdit, rebaseCart, sameDraft, type BillDraft } from './billSync';
import { createAttemptKeys } from './attemptKeys';

const line = (id: string, quantity: number, over: Partial<CartItem> = {}) =>
  ({ id, name: id, price: 10, quantity, ...over }) as CartItem;
const amounts = (cart: CartItem[]) => cart.map((l) => [l.id, l.quantity]);

const order = {
  id: 'o-1',
  discount: 5,
  notes: 'no salt',
  customerName: 'Ada',
  guestCount: 3,
  updatedAt: '2026-01-01T00:00:00.000Z',
  orderItems: [
    { id: 'r1', quantity: 1, unitPrice: 10, product: { id: 'soup', name: 'Soup', price: 10 } },
    { id: 'r2', quantity: 2, unitPrice: 10, product: { id: 'soup', name: 'Soup', price: 10 } },
  ],
} as unknown as Order;

describe('rebaseCart', () => {
  it('adds what both devices added', () => {
    const out = rebaseCart([line('a', 1)], [line('a', 3)], [line('a', 2), line('b', 1)]);
    expect(amounts(out)).toEqual([['a', 4], ['b', 1]]);
  });

  it('takes off what was removed here, down to nothing', () => {
    expect(amounts(rebaseCart([line('a', 2)], [], [line('a', 3)]))).toEqual([['a', 1]]);
    expect(rebaseCart([line('a', 2)], [], [line('a', 1)])).toEqual([]);
  });

  it('keeps every weighing as its own line', () => {
    const meat = line('meat', 1, { weightGrams: 250 });
    const out = rebaseCart([], [meat], [meat]);
    expect(out.map((l) => l.quantity)).toEqual([1, 1]);
  });
});

describe('buildOrderEdit', () => {
  const base = baseFromOrder(order);
  const draft = (over: Partial<BillDraft> = {}): BillDraft => ({ ...base, ...over });

  it('is clean right after loading', () => {
    expect(sameDraft(base, draft())).toBe(true);
  });

  it('sends the rows it started from and none of the untouched fields', () => {
    const edit = buildOrderEdit(base, draft({ cart: [line('soup', 4)] }), 'k');
    expect(edit.baseItems).toEqual([
      { id: 'r1', quantity: 1 },
      { id: 'r2', quantity: 2 },
    ]);
    for (const key of ['discount', 'notes', 'customerName', 'guestCount']) {
      expect(edit).not.toHaveProperty(key);
    }
  });

  it('sends an emptied field so that it is cleared', () => {
    const edit = buildOrderEdit(
      base,
      draft({ discount: 0, notes: '', customerName: '', guestCount: null }),
      'k',
    );
    expect(edit).toMatchObject({ discount: 0, notes: '', customerName: '', guestCount: 0 });
  });
});

describe('createAttemptKeys', () => {
  it('keeps the key for the same request until it succeeds', () => {
    let n = 0;
    const keys = createAttemptKeys(() => `k${++n}`);
    expect(keys.keyFor('pay', { amount: 10 })).toBe('k1');
    expect(keys.keyFor('pay', { amount: 10 })).toBe('k1');
    expect(keys.keyFor('pay', { amount: 20 })).toBe('k2');
    keys.done('pay');
    expect(keys.keyFor('pay', { amount: 20 })).toBe('k3');
  });
});
