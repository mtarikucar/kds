import { describe, expect, it } from 'vitest';
import { figure, guestLook, type Hair, type Look } from '../life';
import { peopleShapes, poseOf, wornBy } from './people';

const plain: Look = { ...guestLook(() => 0.5), glasses: false, beard: false, size: 1 };
const UPRIGHT = 0;
const SEATED = 1.5;
const dressed = (look: Partial<Look>, { tray = false, hipL = UPRIGHT } = {}) => wornBy({ look: { ...plain, ...look }, tray, hipL });

describe('the packed people', () => {
  const shapes = peopleShapes();

  it('hold every garment, with a plainer cut for a distance', () => {
    expect(shapes.size).toBeGreaterThan(20);
    for (const [name, near] of shapes) {
      if (name.endsWith('~')) continue;
      const far = shapes.get(`${name}~`)!;
      expect(far, name).toBeDefined();
      expect(far.index.count, name).toBeLessThanOrEqual(near.index.count);
    }
    const all = (plain: boolean) => [...shapes].reduce((n, [name, s]) => n + (name.endsWith('~') === plain ? s.index.count : 0), 0);
    expect(all(true)).toBeLessThan(all(false) / 2);
  });

  it('fit their corners', () => {
    for (const [name, s] of shapes) {
      const corners = s.position.count;
      expect([s.normal.count, s.joints.count], name).toEqual([corners, corners]);
      expect(Math.max(...(s.index.array as Uint16Array)), name).toBe(corners - 1);
      const { array } = s.normal;
      for (let i = 0; i < corners; i += 7) expect(Math.hypot(array[i * 4], array[i * 4 + 1], array[i * 4 + 2]) / 127, name).toBeCloseTo(1, 1);
    }
  });

  it('are as big as people, with a head on their shoulders', () => {
    const height = (name: string) => {
      const { array } = shapes.get(name)!.position;
      let [low, high] = [9, -9];
      for (let i = 1; i < array.length; i += 4) [low, high] = [Math.min(low, array[i]), Math.max(high, array[i])];
      return [low, high].map((v) => (v / 32767) * 1.6);
    };
    expect(height('body')[0]).toBeCloseTo(0, 1);
    expect(height('head')[1]).toBeGreaterThan(1.1);
    expect(height('head')[1]).toBeLessThan(1.6);
  });

  it('know everything somebody can wear', () => {
    const worn = [
      ...(['quiff', 'crop', 'long', 'bob', 'bun', 'curls'] satisfies Hair[]).map((hairStyle) => dressed({ hairStyle })),
      ...(['tee', 'shirt', 'hoodie'] as const).flatMap((wear) => [dressed({ wear }), dressed({ wear }, { hipL: SEATED })]),
      dressed({ hat: 'toque', apron: true }), dressed({ hat: 'helmet' }),
      dressed({ glasses: true, beard: true }, { tray: true }),
    ].flat();
    for (const name of worn) expect(shapes.has(name), name).toBe(true);
  });
});

describe('wornBy', () => {
  it('gives a hat hair of its own', () => {
    for (const hat of ['toque', 'helmet'] as const) {
      const worn = dressed({ hat, hairStyle: 'long' });
      expect(worn).toContain(hat);
      expect(worn).not.toContain('long');
    }
  });

  it('has clothes that fall over a seat for those who sit', () => {
    expect(dressed({ wear: 'shirt' }, { hipL: SEATED })).toEqual(expect.arrayContaining(['body_', 'shirt_']));
    expect(dressed({ wear: 'shirt' })).toEqual(expect.arrayContaining(['body', 'shirt']));
  });
});

describe('poseOf', () => {
  const HEAD = 24;
  const at = (m: Float64Array, joint: number, x: number, y: number, z: number) =>
    [0, 1, 2].map((r) => m[joint + r * 4] * x + m[joint + r * 4 + 1] * y + m[joint + r * 4 + 2] * z + m[joint + r * 4 + 3]);

  it('puts somebody on the spot, as tall as they are, looking where they look', () => {
    const f = figure({ ...plain, size: 1.1 });
    f.grown = 1;
    f.heading = Math.PI / 2;
    const m = poseOf(f, 3, 0.5, -2);
    const crown = at(m, HEAD, 0, 1.2, 0);
    expect(crown[0]).toBeCloseTo(3, 1);
    expect(crown[1]).toBeCloseTo(0.5 + 1.2 * 1.1, 1);
    expect(crown[2]).toBeCloseTo(-2, 1);
    // A nose points to +z; turned a quarter it points to +x.
    expect(at(m, HEAD, 0, 1.1, 0.2)[0]).toBeGreaterThan(3.15);
  });

  it('lets a guest who is not there yet have no size', () => {
    const f = figure(plain);
    f.grown = 0;
    const crown = at(poseOf(f, 1, 0, 1), HEAD, 0, 1.2, 0);
    expect(crown).toEqual([expect.closeTo(1, 5), expect.closeTo(0, 5), expect.closeTo(1, 5)]);
  });
});
