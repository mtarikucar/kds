import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fillOldBrowserGaps } from './webGaps';

// Newer than the types this project is checked against.
const newer = Object as unknown as { hasOwn(o: object, key: string): boolean };
const at = (list: unknown, i: number) => (list as { at(i: number): unknown }).at(i);

const typedArray = Object.getPrototypeOf(Uint8Array.prototype) as object;
const places: [object, string][] = [
  [Object, 'hasOwn'],
  [Array.prototype, 'at'],
  [String.prototype, 'at'],
  [typedArray, 'at'],
  [globalThis, 'structuredClone'],
];

describe('fillOldBrowserGaps', () => {
  let own: (PropertyDescriptor | undefined)[];
  beforeEach(() => {
    own = places.map(([target, name]) => Object.getOwnPropertyDescriptor(target, name));
    places.forEach(([target, name]) => Reflect.deleteProperty(target, name));
    fillOldBrowserGaps();
  });
  afterEach(() => {
    places.forEach(([target, name], i) => {
      if (own[i]) Object.defineProperty(target, name, own[i]);
    });
  });

  it('answers whether an object has a key of its own', () => {
    expect(newer.hasOwn({ a: undefined }, 'a')).toBe(true);
    expect(newer.hasOwn({}, 'toString')).toBe(false);
    expect(newer.hasOwn(Object.create(null) as object, 'a')).toBe(false);
  });

  it('counts from the end', () => {
    expect(at([1, 2, 3], -1)).toBe(3);
    expect(at([1, 2, 3], 0)).toBe(1);
    expect(at([1], -2)).toBeUndefined();
    expect(at('abc', -1)).toBe('c');
    expect(at(new Uint8Array([7, 8]), -1)).toBe(8);
  });

  it('copies all the way down', () => {
    const table = { name: 'Masa 7', seats: [{ x: 1 }], at: new Date(5), tags: new Set(['a']), none: undefined };
    const copy = structuredClone(table);
    expect(copy).toEqual(table);
    expect('none' in copy).toBe(true);
    expect(copy.seats[0]).not.toBe(table.seats[0]);
    const loop: { self?: unknown } = {};
    loop.self = loop;
    const looped = structuredClone(loop);
    expect(looped.self).toBe(looped);
    expect(() => structuredClone({ run: () => 1 })).toThrow();
  });

  it('adds nothing that a loop over a list would meet', () => {
    const keys: string[] = [];
    for (const key in [1]) keys.push(key);
    expect(keys).toEqual(['0']);
  });

  it('leaves what the browser has', () => {
    const mine = newer.hasOwn;
    fillOldBrowserGaps();
    expect(newer.hasOwn).toBe(mine);
  });
});
