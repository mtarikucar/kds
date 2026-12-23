import * as THREE from 'three';
import { Cells, toLine } from './cells';
import type { Neighbours } from './houses';
import { COVER, ROAD, chance, within, type Point, type TownMap } from './map';
import type { TownPen } from './pen';
import type { Relief } from './relief';

export interface Tree {
  at: Point;
  /** Half as wide as its crown. */
  r: number;
}

/** Metres from one tree to the next. */
const APART: Record<number, number> = { [COVER.park]: 7.5, [COVER.wood]: 5.6, [COVER.grass]: 13, [COVER.plaza]: 17 };
/** So many are thought about in one go. */
const AT_ONCE = 250;

/** Where trees stand: those somebody has mapped, and as many as a park or a grove usually has. */
export function* treesOf(map: TownMap, houses: Neighbours): Generator<undefined, Tree[]> {
  const out: Tree[] = [];
  const known = new Cells<Point>(12);
  const put = (at: Point, r: number) => {
    out.push({ at, r });
    known.put(at, [at], 12);
  };
  const free = (p: Point, apart: number) => known.at(p).every((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) >= apart);
  const roads = new Cells<{ from: Point; to: Point; half: number }>(40);
  for (const { at, width } of map.roads) at.slice(1).forEach((to, i) => roads.put({ from: at[i], to, half: width / 2 }, [at[i], to], 12));
  yield;
  /** Metres to the edge of the nearest road; below 0 on it. */
  const toRoad = (p: Point) => roads.at(p).reduce((n, { from, to, half }) => Math.min(n, toLine(p, from, to) - half), 99);

  const ponds = map.covers.filter((c) => c.kind === COVER.water);
  const wet = (p: Point) => map.water.some((w) => within(p, w)) || ponds.some((w) => within(p, w.at));

  let thought = 0;
  for (const p of map.trees) put(p, 2.6 + chance(...p) * 1.2);
  for (const { kind, at } of map.covers) {
    const apart = APART[kind];
    if (!apart) continue;
    const xs = at[0].map((p) => p[0]);
    const zs = at[0].map((p) => p[1]);
    const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
    for (let i = 0, x = x0; x < x1; x += apart, i++) for (let z = z0, j = 0; z < z1; z += apart, j++) {
      if (++thought % AT_ONCE === 0) yield;
      const p: Point = [x + chance(i, j, x0) * apart, z + chance(j, i, z0) * apart];
      if (!within(p, at) || !free(p, apart * 0.62) || houses.near(p, 2.2) || toRoad(p) < 1.2 || wet(p)) continue;
      put(p, 2.2 + chance(p[0], p[1], 3) * 2);
    }
  }
  // Along the wide streets, where there is room between road and houses.
  for (const r of map.roads) {
    if (r.kind !== ROAD.main && r.kind !== ROAD.street) continue;
    let left = 6;
    for (let i = 0; i + 1 < r.at.length; i++) {
      const [a, b] = [r.at[i], r.at[i + 1]];
      const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
      for (let s = left; s < long; s += 13) {
        left = s + 13 - long;
        for (const side of [-1, 1]) {
          if (++thought % AT_ONCE === 0) yield;
          const k = s / long;
          const aside = side * (r.width / 2 + 1.3);
          const p: Point = [a[0] + (b[0] - a[0]) * k - ((b[1] - a[1]) / long) * aside, a[1] + (b[1] - a[1]) * k + ((b[0] - a[0]) / long) * aside];
          if (chance(p[0], p[1], 9) > (r.kind === ROAD.main ? 0.62 : 0.16)) continue;
          if (Math.hypot(...p) > map.radius - 4 || !free(p, 7) || houses.near(p, 2.4) || toRoad(p) < 0.6 || wet(p)) continue;
          put(p, 1.9 + chance(p[0], p[1], 4) * 1);
        }
      }
      if (left > 13 || left < 0) left = 6;
    }
  }
  return out.filter(({ at }) => Math.hypot(...at) < map.radius - 3);
}

/** Quieter than the plants in the rooms: from up here a whole crown is no bigger than one of their leaves. */
const LEAVES = ['#5d7a45', '#6b8650', '#77905a', '#54703f', '#7f9560'];

const ball = (() => {
  const g = new THREE.IcosahedronGeometry(1, 1);
  const p = g.attributes.position;
  const at: THREE.Vector3[] = [];
  const index: number[] = [];
  for (let i = 0; i < p.count; i++) {
    const v = new THREE.Vector3().fromBufferAttribute(p, i);
    let k = at.findIndex((q) => q.distanceTo(v) < 1e-3);
    if (k < 0) k = at.push(v) - 1;
    index.push(k);
  }
  return { at, index };
})();

export function* plant(pen: TownPen, trees: Tree[], relief: Relief, venue: Point): Generator<undefined, void> {
  for (const [n, { at: [x, z], r }] of trees.entries()) {
    if (n % 200 === 199) yield;
    const luck = (k: number) => chance(x, z, k);
    const y = relief(x, z);
    pen.far = Math.hypot(x - venue[0], z - venue[1]);
    pen.floor = y - 0.2;
    pen.front = 0;
    const trunk = 1.1 + r * 0.35;
    pen.paint('#8a6a50', 0.05);
    const t = 0.12 + r * 0.04;
    const feet = [0, 1, 2, 3].map((k) => pen.corner([x + Math.cos(k * 1.571) * t, y - 0.2, z + Math.sin(k * 1.571) * t], [Math.cos(k * 1.571), 0, Math.sin(k * 1.571)]));
    const tops = [0, 1, 2, 3].map((k) => pen.corner([x + Math.cos(k * 1.571) * t, y + trunk + r * 0.4, z + Math.sin(k * 1.571) * t], [Math.cos(k * 1.571), 0, Math.sin(k * 1.571)]));
    for (let k = 0; k < 4; k++) {
      pen.triangle(feet[k], tops[k], feet[(k + 1) % 4]);
      pen.triangle(feet[(k + 1) % 4], tops[k], tops[(k + 1) % 4]);
    }
    pen.paint(LEAVES[Math.floor(luck(1) * LEAVES.length)], 0.05);
    const first = pen.corners;
    const turn = luck(2) * 6.28;
    const tall = 0.86 + luck(3) * 0.4;
    for (const v of ball.at) {
      const [c, s] = [Math.cos(turn), Math.sin(turn)];
      const [a, b] = [v.x * c - v.z * s, v.x * s + v.z * c];
      const lump = 1 + 0.16 * Math.sin(v.x * 5.1 + luck(4) * 9) * Math.sin(v.y * 4.3 + luck(5) * 9) + 0.1 * Math.sin(v.z * 6.7);
      pen.corner([x + a * r * lump, y + trunk + r * tall * (0.82 + v.y * lump), z + b * r * lump], [a, v.y + 0.25, b]);
    }
    for (let i = 0; i < ball.index.length; i += 3) pen.triangle(first + ball.index[i], first + ball.index[i + 1], first + ball.index[i + 2]);
  }
}
