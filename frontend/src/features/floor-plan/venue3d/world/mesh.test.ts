import { describe, expect, it } from 'vitest';
import { MeshBuilder, geometryOf, join, rounded, type Placing, type Prefab } from './mesh';

const corner = (s: Prefab, i: number) => [0, 1, 2].map((k) => s.position[i * 3 + k]);

/** Share of the triangles that turn their front to where their normals point; slivers do not count. */
function outward(s: Prefab): number {
  let right = 0;
  let all = 0;
  for (let i = 0; i < s.index.length; i += 3) {
    const ids = [...s.index.slice(i, i + 3)];
    const [a, b, c] = ids.map((id) => corner(s, id));
    const u = a.map((v, k) => b[k] - v);
    const v = a.map((w, k) => c[k] - w);
    const face = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    if (Math.hypot(...face) < 1e-7) continue;
    const said = [0, 1, 2].map((k) => ids.reduce((sum, id) => sum + s.normal[id * 4 + k], 0));
    all++;
    if (face.reduce((sum, w, k) => sum + w * said[k], 0) > 0) right++;
  }
  expect(all).toBeGreaterThan(0);
  return right / all;
}

const white = { tint: '#ffffff' };
const shapes: Record<string, (b: MeshBuilder, p: Placing) => unknown> = {
  box: (b, p) => b.box(1, 0.5, 0.7, 0.03, p),
  'long box in cells': (b, p) => b.box(4, 2, 0.2, 0.02, p, 0.5),
  lathe: (b, p) => b.lathe([[0, 0], [0.4, 0], [0.5, 0.3], [0.2, 0.9], [0, 0.9]], 14, p),
  cylinder: (b, p) => b.cyl(0.2, 0.3, 1, 14, p),
  ball: (b, p) => b.ball(0.4, 12, p),
  slab: (b, p) => b.slab(1, 0.1, 0.6, 0.08, p),
  tube: (b, p) => b.tube([[0, 0, 0], [0.2, 0.5, 0], [0.6, 0.8, 0.3]], 0.05, 8, p),
  plate: (b, p) => b.extrude(rounded([[0, 0, 0], [1, 0, 0.1], [1, 1, 0.2], [0.4, 0.8, 0.1], [0, 1, 0.01]]), 0.2, 0.03, p),
};
const placings: Record<string, Placing> = {
  'as it is': {},
  turned: { at: [3, 1, -2], turn: [0.4, 1.2, -0.7] },
  mirrored: { scale: [-1, 1, 1], turn: [0, 0.6, 0] },
  'laid flat and stretched': { turn: [Math.PI / 2, 0, 0], scale: [1.5, 1, 0.6] },
};

describe('MeshBuilder', () => {
  for (const [shape, make] of Object.entries(shapes)) {
    for (const [how, placing] of Object.entries(placings)) {
      it(`shows the outside of a ${shape}, ${how}`, () => {
        const b = new MeshBuilder().paint(white);
        make(b, placing);
        expect(outward(b.take())).toBe(1);
      });
    }
  }

  it('sets a finished shape down where it is told, on its wall', () => {
    const made = (() => {
      const b = new MeshBuilder().paint(white);
      b.box(1, 1, 1, 0);
      return b.take();
    })();
    const b = new MeshBuilder();
    b.wall = 5;
    b.put(made, { at: [10, 0, 0], turn: [0, 0.5, 0], scale: 2 });
    const set = b.take();
    expect(outward(set)).toBe(1);
    expect(set.aux[1]).toBe(5);
    const xs = Array.from({ length: set.position.length / 3 }, (_, i) => set.position[i * 3]);
    expect((Math.min(...xs) + Math.max(...xs)) / 2).toBeCloseTo(10, 5);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(2 * (Math.cos(0.5) + Math.sin(0.5)), 2);
  });
});

describe('join', () => {
  const box = (wall: number) => {
    const b = new MeshBuilder().paint(white);
    b.wall = wall;
    b.box(1, 1, 1, 0);
    return b.take();
  };

  it('keeps the walls of the parts apart and moves only what hangs on one', () => {
    const [free, hung] = [box(0), box(3)];
    const all = join([{ shape: free, at: [0, 0, 0], walls: 8 }, { shape: hung, at: [5, 0, 0], walls: 8 }]);
    const n = free.position.length / 3;
    expect(all.aux[1]).toBe(0);
    expect(all.aux[n * 4 + 1]).toBe(11);
    expect(corner(all, n)[0]).toBeCloseTo(corner(hung, 0)[0] + 5);
    expect(all.index).toHaveLength(free.index.length + hung.index.length);
    expect(Math.min(...all.index.slice(free.index.length))).toBe(n);
  });

  it('adds spots that no triangle uses', () => {
    const shape = box(0);
    const n = shape.position.length / 3;
    const all = join([{ shape, at: [0, 0, 0], walls: 0 }], [[1, 2, 3], [4, 5, 6]]);
    expect(all.position).toHaveLength((n + 2) * 3);
    expect(corner(all, n + 1)).toEqual([4, 5, 6]);
    expect(Math.max(...all.index)).toBeLessThan(n);
    // Small shapes count their corners in half the space.
    expect(geometryOf(all).index!.array).toBeInstanceOf(Uint16Array);
  });
});
