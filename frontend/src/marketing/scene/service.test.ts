import { describe, expect, it, vi } from 'vitest';
import { createRandom, openRestaurant, seated, totalOf, type TableState } from './model';
import { Service } from './service';

function open(state?: TableState, still = false) {
  const random = createRandom();
  const life = openRestaurant(random, state);
  const on = { changed: vi.fn(), sent: vi.fn(), paid: vi.fn() };
  const service = new Service(life, random, on, still);
  const run = (seconds: number) => {
    for (let t = 0; t < seconds; t += 0.05) service.step(0.05);
  };
  const states = () => life.tables.map((t) => t.state);
  return { life, on, service, run, states, table: (no: number) => life.tables[no - 1] };
}

describe('Service', () => {
  it('takes an order through the kitchen to the table once a waiter has brought it', () => {
    const { service, on, run, table } = open('empty');
    table(3).state = 'order';
    service.act(3);
    expect(table(3).state).toBe('kitchen');
    expect(on.sent).toHaveBeenCalledWith(table(3));
    expect(service.cooked.has(3)).toBe(false);
    run(3.2);
    // Ready on the counter, but nobody has carried it out yet.
    expect(service.cooked.has(3)).toBe(true);
    expect(table(3).state).toBe('kitchen');
    service.served(3);
    expect(table(3).state).toBe('eating');
    expect(service.cooked.has(3)).toBe(false);
  });

  it('puts the money in the till when the bill is paid, and frees the table', () => {
    const { life, service, on, table } = open('empty');
    table(5).state = 'bill';
    const before = life.till;
    service.act(5);
    expect(life.till).toBe(before + totalOf(table(5)));
    expect(table(5).state).toBe('empty');
    expect(on.paid).toHaveBeenCalledTimes(1);
    // Nothing to do at a free table.
    service.act(5);
    expect(on.paid).toHaveBeenCalledTimes(1);
  });

  it('seats new guests one table at a time and lets them order when they sit', () => {
    const { service, run, states, table } = open('empty');
    run(4);
    expect(states().filter((s) => s === 'coming')).toHaveLength(1);
    const no = states().indexOf('coming') + 1;
    service.seated(no);
    expect(table(no).state).toBe('order');
    // A second report changes nothing.
    service.seated(no);
    expect(table(no).state).toBe('order');
  });

  it('goes on by itself when nobody touches anything', () => {
    const { life, run, states } = open();
    const till = life.till;
    run(240);
    expect(life.till).toBeGreaterThan(till);
    expect(life.tables.filter(seated).length).toBeGreaterThan(3);
    expect(new Set(states()).size).toBeGreaterThan(2);
  });

  it('serves at once where nothing moves', () => {
    const { service, run, table } = open('empty', true);
    table(1).state = 'order';
    service.act(1);
    run(3.7);
    expect(table(1).state).toBe('eating');
  });

  it('orders for a guest who was doing something else, and takes the given dishes', () => {
    const { service, table } = open('eating');
    const lines = [{ name: 'Künefe', qty: 1, price: 260 }];
    service.orderFrom(3, lines);
    expect(table(3)).toMatchObject({ state: 'kitchen', lines });
  });

  it('fills every seat in the evening, sends all home at closing time and nobody comes back', () => {
    const { service, run, states } = open();
    service.fill();
    expect(states()).not.toContain('empty');
    service.open(false);
    run(30);
    expect(new Set(states())).toEqual(new Set(['empty']));
    service.orderFrom(2);
    service.fill();
    expect(new Set(states())).toEqual(new Set(['empty']));
    service.open(true);
    expect(states()).not.toContain('empty');
  });
});
