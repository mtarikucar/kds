import { describe, expect, it } from 'vitest';
import { NavGrid, type Spot } from './nav';

/** Every point of a way, a hand's width apart. */
function walked(way: Spot[]): Spot[] {
  return way.slice(1).flatMap((b, i) => {
    const a = way[i];
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.1));
    return Array.from({ length: n + 1 }, (_, k): Spot => [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  });
}
const length = (way: Spot[]) => way.slice(1).reduce((s, b, i) => s + Math.hypot(b[0] - way[i][0], b[1] - way[i][1]), 0);

describe('NavGrid', () => {
  it('goes straight across an empty floor', () => {
    const way = new NavGrid(10, 6).path([1, 1], [9, 5])!;
    expect(way).toHaveLength(2);
    expect(length(way)).toBeCloseTo(Math.hypot(8, 4), 0);
  });

  it('goes round a wall and never through it', () => {
    const grid = new NavGrid(10, 6);
    grid.block(5, 2.5, 0.2, 5, 0, 0.16);
    const way = grid.path([1, 1], [9, 1])!;
    for (const p of walked(way)) expect(grid.free(...p), p.join()).toBe(true);
    // Down to the gap in front of the wall and up again, without a detour.
    expect(length(way)).toBeGreaterThan(11);
    expect(length(way)).toBeLessThan(13.5);
  });

  it('takes the doorway once it is opened, and says so when there is no way', () => {
    const grid = new NavGrid(8, 6);
    grid.block(4, 3, 0.2, 6, 0, 0.16);
    expect(grid.path([1, 3], [7, 3])).toBeNull();
    grid.clear(4, 5, 0.5);
    const way = grid.path([1, 3], [7, 3])!;
    const [x, z] = walked(way).reduce((a, b) => (Math.abs(b[0] - 4) < Math.abs(a[0] - 4) ? b : a));
    expect(x).toBeCloseTo(4, 0);
    expect(Math.abs(z - 5)).toBeLessThan(0.6);
  });

  it('blocks a turned box where it really stands', () => {
    const grid = new NavGrid(10, 10);
    grid.block(5, 5, 4, 0.4, Math.PI / 4, 0);
    expect(grid.free(6.2, 6.2)).toBe(false);
    expect(grid.free(6.2, 3.8)).toBe(true);
  });

  it('keeps inside the rooms, and goes from one to the other where they are open', () => {
    const grid = new NavGrid(12, 6);
    grid.keepTo([{ x0: 0, z0: 0, x1: 5, z1: 6 }, { x0: 6, z0: 0, x1: 12, z1: 4 }]);
    expect([grid.free(2, 5), grid.free(5.5, 2), grid.free(9, 5), grid.free(9, 2)]).toEqual([true, false, false, true]);
    expect(grid.path([2, 2], [9, 2])).toBeNull();
    grid.clear(5.5, 3, 0.7);
    expect(grid.path([2, 2], [9, 2])).not.toBeNull();
  });

  it('starts and ends beside something that stands on the spot', () => {
    const grid = new NavGrid(6, 6);
    grid.block(3, 3, 1, 1, 0, 0.2);
    expect(grid.free(3, 3)).toBe(false);
    const [x, z] = grid.nearest(3, 3)!;
    expect(grid.free(x, z)).toBe(true);
    expect(Math.hypot(x - 3, z - 3)).toBeLessThan(1);
    const way = grid.path([0.5, 0.5], [3, 3])!;
    expect(grid.free(...way[way.length - 1])).toBe(true);
  });

  it('has no spot to offer in a room that is full', () => {
    const grid = new NavGrid(2, 2);
    grid.block(1, 1, 4, 4, 0, 0);
    expect(grid.nearest(1, 1)).toBeNull();
    expect(grid.path([0, 0], [2, 2])).toBeNull();
  });
});
