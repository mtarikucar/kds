import { describe, expect, it } from 'vitest';
import { figure, guestLook, type Hair, type Look } from '../life';
import { peopleShapes, poseOf, wornBy } from './people';

const plain: Look = { ...guestLook(() => 0.5), glasses: false, beard: false, size: 1 };
const dressed = (look: Partial<Look>, tray = false) => wornBy({ look: { ...plain, ...look }, tray });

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
    }
  });

  it('know everything somebody can wear', () => {
    const worn = [
      ...(['quiff', 'crop', 'long', 'bob', 'bun', 'curls'] satisfies Hair[]).map((hairStyle) => dressed({ hairStyle })),
      ...(['tee', 'shirt', 'hoodie'] as const).map((wear) => dressed({ wear })),
      dressed({ hat: 'toque', apron: true }), dressed({ hat: 'helmet' }),
      dressed({ glasses: true, beard: true }, true),
    ].flat();
    for (const name of worn) expect(shapes.has(name), name).toBe(true);
  });
});

describe('wornBy', () => {
  it('puts the hair under the hat', () => {
    expect(dressed({ hat: 'helmet', hairStyle: 'long' })).not.toContain('long');
    expect(dressed({ hat: 'toque', hairStyle: 'curls' })).toEqual(expect.arrayContaining(['crop', 'toque']));
    expect(dressed({ hat: 'toque', hairStyle: 'bob' })).toEqual(expect.arrayContaining(['bob', 'toque']));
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
