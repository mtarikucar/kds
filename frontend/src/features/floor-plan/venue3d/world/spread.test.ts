import { describe, expect, it } from 'vitest';
import { riseApart, shrinkToFit, stepAside, type Cover, type Spot } from './spread';

const at = (x: number, y: number, up = false): Spot => ({ left: x - 40, right: x + 40, top: y - 15, foot: y + 15, up });
/** The spots where they end up. */
const settled = (spots: Spot[]) => riseApart(spots).map((r, i) => ({ ...spots[i], top: spots[i].top - r, foot: spots[i].foot - r }));
const hidden = (a: Spot, b: Spot) => a.left < b.right - 8 && a.right > b.left + 8 && a.top < b.foot - 1 && a.foot > b.top + 1;

describe('riseApart', () => {
  it('leaves labels alone that do not cover each other', () => {
    expect(riseApart([at(0, 0), at(100, 0), at(0, -40), at(-77, 5)])).toEqual([0, 0, 0, 0]);
  });

  it('lifts the one behind just over the nearer one', () => {
    const [near, far] = riseApart([at(0, 0), at(10, -10)]);
    expect(near).toBe(0);
    expect(far).toBe(21);
  });

  it('finds room over a whole pile', () => {
    const pile = settled([at(0, 0), at(5, -4), at(-5, -9), at(8, -30), at(0, -2)]);
    for (const a of pile) for (const b of pile) if (a !== b) expect(hidden(a, b)).toBe(false);
  });

  it('does not hop up and down at the edge of a neighbour', () => {
    const near = at(0, 0);
    expect(riseApart([near, at(78, 0)])[1]).toBe(0);
    expect(riseApart([near, at(78, 0, true)])[1]).toBeGreaterThan(0);
    expect(riseApart([near, at(90, 0, true)])[1]).toBe(0);
  });

  it('gives up in the end rather than send a label out of sight', () => {
    const many = Array.from({ length: 30 }, (_, i) => at(i % 3, -i));
    expect(Math.max(...riseApart(many))).toBeLessThan(30 * 6);
  });

  it('lets a label hide a little rather than rise further than it may', () => {
    const pile = Array.from({ length: 6 }, (_, i) => ({ ...at(0, -i * 4), most: 1 }));
    expect(Math.max(...riseApart(pile))).toBeLessThanOrEqual(2 * 31);
  });
});

describe('stepAside', () => {
  const card: Cover = { edge: -100, foot: -50, way: 1 };
  const rail: Cover = { edge: 200, foot: 20, way: -1 };

  it('takes a label out from under a panel, to the side where there is room', () => {
    // Its left end lies 20 pixels under the card, its right end 10 under the rail.
    expect(stepAside(at(-80, -60), [card, rail])).toBe(26);
    expect(stepAside(at(170, 0), [card, rail])).toBe(-16);
  });

  it('leaves it where it is beside and below them', () => {
    expect(stepAside(at(-50, -60), [card, rail])).toBe(0);
    expect(stepAside(at(-80, -20), [card, rail])).toBe(0);
    expect(stepAside(at(170, 60), [card, rail])).toBe(0);
  });

  it('keeps it over its table', () => {
    expect(stepAside(at(-190, -60), [card, rail])).toBe(40);
  });
});

describe('shrinkToFit', () => {
  /** Numbers of 30 by 30 over tables that stand `gap` apart, seen from a corner. */
  const hall = (rows: number, columns: number, gap: number) =>
    Array.from({ length: rows * columns }, (_, i) => {
      const [r, c] = [Math.floor(i / columns), i % columns];
      const [x, ground] = [(c - r) * gap * 0.71, (c + r) * gap * 0.33];
      return { left: x - 15, right: x + 15, top: ground - 40, foot: ground - 10, ground };
    });

  it('leaves them as they are where there is room', () => {
    expect(shrinkToFit(hall(3, 4, 60))).toBe(1);
    expect(shrinkToFit(hall(1, 1, 60))).toBe(1);
    expect(shrinkToFit([])).toBe(1);
  });

  it('makes them so small in a full hall that they stand side by side', () => {
    const spots = hall(8, 10, 32);
    const k = shrinkToFit(spots);
    expect(k).toBeLessThan(1);
    expect(k).toBeGreaterThan(0.5);
    const small = spots.map((s) => ({ left: s.left + 15 * (1 - k), right: s.right - 15 * (1 - k), top: s.ground - 40 * k, foot: s.ground - 10 * k }));
    expect(riseApart(small).filter(Boolean)).toHaveLength(0);
  });

  it('does not let two tables pushed together shrink all others', () => {
    const spots = hall(3, 4, 60);
    expect(shrinkToFit([...spots, { ...spots[0], ground: spots[0].ground + 3 }])).toBe(1);
  });

  it('never makes them vanish', () => {
    expect(shrinkToFit(hall(20, 20, 2))).toBeGreaterThanOrEqual(0.3);
  });
});
