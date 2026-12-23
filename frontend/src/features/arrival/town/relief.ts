import * as THREE from 'three';
import { inside, turning, type Point, type Ring, type TownMap } from './map';

/** Height of the ground at any place. */
export type Relief = (x: number, z: number) => number;

export function reliefOf({ ground: { from, step, size, up } }: Pick<TownMap, 'ground'>): Relief {
  return (x, z) => {
    const u = Math.min(size - 1.001, Math.max(0, (x - from) / step));
    const v = Math.min(size - 1.001, Math.max(0, (z - from) / step));
    const i = Math.floor(u);
    const j = Math.floor(v);
    const [a, b] = [u - i, v - j];
    const at = (p: number, q: number) => up[q * size + p];
    return (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b;
  };
}

/** Triangles of a shape with holes: corners, and three numbers for each triangle, seen from above. */
export function fill(shape: Ring[]): { at: Ring; faces: number[] } {
  const to = (r: Ring) => r.map(([x, z]) => new THREE.Vector2(x, z));
  const [outline, ...holes] = shape;
  const at = shape.flat();
  const faces: number[] = [];
  for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(to(outline), holes.map(to))) {
    const [p, q, r] = [at[a], at[b], at[c]];
    const area = (q[0] - p[0]) * (r[1] - p[1]) - (r[0] - p[0]) * (q[1] - p[1]);
    if (Math.abs(area) < 1e-4) continue;
    faces.push(...(area > 0 ? [a, c, b] : [a, b, c]));
  }
  return { at, faces };
}

/** What of a ring lies in a square: cut along its four sides, one after the other. */
function cutToCell(ring: Ring, x0: number, z0: number, x1: number, z1: number): Ring {
  let out = ring;
  const side = (keep: (p: Point) => number) => {
    const from = out;
    out = [];
    from.forEach((p, i) => {
      const q = from[(i + 1) % from.length];
      const [a, b] = [keep(p), keep(q)];
      if (a >= 0) out.push(p);
      if (a >= 0 !== b >= 0) {
        const k = a / (a - b);
        out.push([p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k]);
      }
    });
  };
  side(([x]) => x - x0);
  side(([x]) => x1 - x);
  side(([, z]) => z - z0);
  side(([, z]) => z1 - z);
  // Corners on top of each other only make trouble.
  return out.filter((p, i) => { const q = out[(i + 1) % out.length]; return Math.abs(p[0] - q[0]) + Math.abs(p[1] - q[1]) > 1e-3; });
}

/** The land as a mesh: whole squares of the grid where it goes on, exact pieces along the shore and the rim. */
export function* landMesh(map: TownMap, relief: Relief): Generator<undefined, { position: Float32Array; normal: Float32Array; index: Uint32Array }> {
  const { from, step, size } = map.ground;
  const cells = size - 1;
  const cutBy = new Set<number>();
  for (const shape of map.land) for (const ring of shape) ring.forEach((p, i) => {
    const q = ring[(i + 1) % ring.length];
    const [i0, i1] = [p[0], q[0]].sort((a, b) => a - b).map((v) => Math.floor((v - from) / step));
    const [j0, j1] = [p[1], q[1]].sort((a, b) => a - b).map((v) => Math.floor((v - from) / step));
    for (let j = Math.max(0, j0); j <= Math.min(cells - 1, j1); j++) for (let k = Math.max(0, i0); k <= Math.min(cells - 1, i1); k++) cutBy.add(j * cells + k);
  });
  const position: number[] = [];
  const index: number[] = [];
  const known = new Map<number, number>();
  const node = (i: number, j: number) => {
    const key = j * size + i;
    let n = known.get(key);
    if (n === undefined) {
      known.set(key, (n = position.length / 3));
      const [x, z] = [from + i * step, from + j * step];
      position.push(x, relief(x, z), z);
    }
    return n;
  };
  for (let j = 0; j < cells; j++) for (let i = 0; i < cells; i++) {
    if (!i && j % 24 === 0) yield;
    const [x0, z0] = [from + i * step, from + j * step];
    if (!cutBy.has(j * cells + i)) {
      const c: Point = [x0 + step / 2, z0 + step / 2];
      if (!map.land.some((s) => inside(c, s[0]) && !s.slice(1).some((r) => inside(c, r)))) continue;
      const [a, b, d, e] = [node(i, j), node(i + 1, j), node(i, j + 1), node(i + 1, j + 1)];
      index.push(a, d, b, b, d, e);
      continue;
    }
    for (const shape of map.land) {
      const rings = shape.map((r) => cutToCell(r, x0, z0, x0 + step, z0 + step)).filter((r) => r.length > 2 && Math.abs(turning(r)) > 1e-3);
      if (!rings.length) continue;
      const { at, faces } = fill(rings);
      const first = position.length / 3;
      for (const [x, z] of at) position.push(x, relief(x, z), z);
      index.push(...faces.map((n) => n + first));
    }
  }
  const out = { position: new Float32Array(position), normal: new Float32Array(position.length), index: new Uint32Array(index) };
  for (let i = 0; i < position.length; i += 3) out.normal.set(leaning(relief, position[i], position[i + 2]), i);
  return out;
}

/** Which way the ground looks. */
export function leaning(relief: Relief, x: number, z: number, d = 6): [number, number, number] {
  const [a, b] = [(relief(x - d, z) - relief(x + d, z)) / (2 * d), (relief(x, z - d) - relief(x, z + d)) / (2 * d)];
  const l = Math.hypot(a, 1, b);
  return [a / l, 1 / l, b / l];
}
