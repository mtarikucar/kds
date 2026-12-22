import { describe, expect, it } from 'vitest';
import { createRandom, makeOrder, openRestaurant, serve, totalOf, waiting } from './model';

describe('the restaurant on the public pages', () => {
  it('opens the same way for everyone, with tables that need the visitor', () => {
    const a = openRestaurant(createRandom());
    const b = openRestaurant(createRandom());
    expect(a).toEqual(b);
    expect(a.tables.filter(waiting).map((t) => t.no)).toEqual([2, 3, 6, 11]);
  });

  it('sends an order to the kitchen without touching the till', () => {
    const r = openRestaurant(createRandom());
    const till = r.till;
    expect(serve(r, 3)).toBe('sent');
    expect(r.tables[2].state).toBe('kitchen');
    expect(r.till).toBe(till);
    expect(serve(r, 3)).toBeNull();
  });

  it('closes a bill: the till grows by exactly its total and the table frees up', () => {
    const r = openRestaurant(createRandom());
    const bill = totalOf(r.tables[1]);
    const till = r.till;
    expect(serve(r, 2)).toBe('paid');
    expect(r.till).toBe(till + bill);
    expect(r.tables[1].state).toBe('empty');
  });

  it('never lists the same dish twice on one bill', () => {
    const random = createRandom(3);
    for (let i = 0; i < 50; i++) {
      const names = makeOrder(random, 4).map((l) => l.name);
      expect(new Set(names).size).toBe(names.length);
    }
  });
});
