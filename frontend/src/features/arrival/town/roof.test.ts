import { describe, expect, it } from 'vitest';
import { turning, type Point, type Ring } from './map';
import { moved, pieces, slopes } from './roof';

const box: Ring = [[0, 0], [12, 0], [12, 6], [0, 6]];
const l: Ring = [[0, 0], [14, 0], [14, 10], [8, 10], [8, 6], [0, 6]];
/** As they are on maps: hardly a right angle, and a corner in the middle of a wall. */
const real: Ring = [[0, 0], [7.1, -0.4], [15.2, -0.9], [15.9, 8.8], [9.3, 9.4], [9.1, 13.7], [0.6, 13.1]];
const area = (r: Ring) => turning(r) / 2;
/** Does it turn the other way anywhere? */
const dents = (r: Ring) => r.filter((p, i) => {
  const [a, b] = [r[(i + r.length - 1) % r.length], r[(i + 1) % r.length]];
  return (p[0] - a[0]) * (b[1] - p[1]) - (p[1] - a[1]) * (b[0] - p[0]) < -0.5;
}).length;

describe('pieces', () => {
  it('cuts a house at its inner corners, and nothing of it gets lost', () => {
    for (const ring of [l, real]) {
      const parts = pieces(ring);
      expect(parts.length).toBeGreaterThan(1);
      expect(parts.reduce((n, p) => n + area(p), 0)).toBeCloseTo(area(ring), 3);
      expect(parts.map(dents)).toEqual(parts.map(() => 0));
    }
  });

  it('leaves a plain house alone', () => {
    expect(pieces(box)).toEqual([box]);
  });
});

describe('slopes', () => {
  it('meet in a ridge half as far in as the house is deep', () => {
    const all = slopes(box);
    expect(all).toHaveLength(4);
    expect(Math.max(...all.flatMap(({ at }) => at.map((p) => p[2])))).toBeCloseTo(3);
    // The long walls carry the ridge, over the short ones there is a triangle.
    expect(all.map(({ at }) => at.length)).toEqual([4, 3, 4, 3]);
  });

  it('cover the house, no more and no less, whatever its shape', () => {
    const many = Array.from({ length: 60 }, (_, i): Ring => {
      const corners = 3 + (i % 7);
      return Array.from({ length: corners }, (_, k): Point => {
        const a = ((k + 0.35 * Math.sin(i * 12.9 + k * 7.7)) / corners) * 2 * Math.PI;
        return [Math.cos(a) * (6 + (i % 5) * 3), Math.sin(a) * 7];
      });
    });
    for (const ring of [box, ...pieces(l), ...pieces(real), ...many.filter((r) => !dents(r))]) {
      const all = slopes(ring);
      const seen = all.reduce((n, { at }) => n + Math.abs(area(at.map(([x, z]): Point => [x, z]))), 0);
      expect(Math.abs(seen / area(ring) - 1), JSON.stringify(ring)).toBeLessThan(0.02);
      for (const { at } of all) for (const p of at) expect(p.every(Number.isFinite)).toBe(true);
    }
  });
});

it('moves every wall by the same distance', () => {
  expect(moved(box, 1)).toEqual([[-1, -1], [13, -1], [13, 7], [-1, 7]]);
  expect(area(moved(box, -1))).toBeCloseTo(10 * 4);
});
