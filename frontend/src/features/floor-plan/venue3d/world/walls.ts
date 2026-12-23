import * as THREE from 'three';
import type { WallShape } from '../building';
import { MeshBuilder, type Paint, type Vec3 } from './mesh';
import type { Lamp } from './light';
import { BRASS, TRIM, WHITE, books, chalkboard, picture, vine, type Finish } from './furnish';
import { pot, succulent } from './plants';
import { SHARP, type SheetBuilder } from './sheets';

/**
 * Walls as in an architect's model: thick, white where they are cut, with
 * plaster, brick or slats on the side of the room. A wall between the viewer
 * and the room goes away altogether (see `STANDING` in `light.ts`).
 */

export interface RaisedWall {
  shape: WallShape;
  /** Its side towards the room: x along the wall, y up, z into the room. */
  face: THREE.Matrix4;
  /** +1 when the room is on the wall's own +z side: only then x runs as it does in the shape. */
  inner: 1 | -1;
  /** Points out of the room, on the plan. */
  outward: [number, number];
  /** Number in the mesh; 0 for walls that never move. Those are low. */
  id: number;
  tall: boolean;
  height: number;
  /** Stretches of wall that nothing hangs on yet, from and to along the face. */
  free: [number, number][];
  /** There is a bench along it. */
  bench?: boolean;
}

/** Daylight that falls in through the windows of a wall. */
export function daylight({ shape: w, inner, tall }: RaisedWall): Lamp[] {
  const [c, s] = [Math.cos(w.angle), Math.sin(w.angle)];
  const face: Vec3 = [-s * inner, 0, c * inner];
  return !tall ? [] : w.windows.map((o) => ({
    at: [w.cx + c * o.center + face[0] * 0.1, (o.z0 + o.z1) / 2, w.cy + s * o.center + face[2] * 0.1], face, day: o.length * (o.z1 - o.z0) * 5.4, evening: 0,
  }));
}

/** Walls through the middle of a room stay low for good: they would always hide something. */
export const HALF_WALL = 0.95;
/** An open room is cut at this height at most: it is there to be looked into. */
export const OPEN = 2.5;
/** How round the edges of the cut are. */
const SOFT = 0.012;

/** Lines at `marks` between `from` and `to`. */
function lines(from: number, to: number, marks: number[]): number[] {
  return [...new Set([from, to, ...marks.filter((m) => m > from && m < to)].map((n) => Math.round(n * 1e4) / 1e4))].sort((a, b) => a - b);
}

export interface WallPaints {
  inside: Paint;
  outside: Paint;
  pane?: Paint;
}

export interface WallPlace {
  /** Size of the room. */
  width: number;
  depth: number;
  /** Stands at its full height for good. */
  fixed?: boolean;
  /** Is there another wall at this place of the plan? */
  taken?: (x: number, z: number) => boolean;
}

export function raiseWall(b: MeshBuilder, flats: SheetBuilder, w: WallShape, id: number, room: WallPlace, paints: (back: boolean, outward: [number, number]) => WallPaints): RaisedWall {
  const frame = new THREE.Matrix4().makeRotationY(-w.angle).setPosition(w.cx, 0, w.cy);
  const dx = w.cx - room.width / 2;
  const dz = w.cy - room.depth / 2;
  const [c, s] = [Math.cos(w.angle), Math.sin(w.angle)];
  const side = -dx * s + dz * c;
  const outward: [number, number] = side > 0 ? [-s, c] : [s, -c];
  const inner = side > 0 ? -1 : 1;
  const between = Math.abs(side) < Math.min(room.width, room.depth) * 0.2;
  const tall = room.fixed || (id > 0 && !between);
  const height = room.fixed ? w.height : Math.min(w.height, tall ? OPEN : HALF_WALL);
  const { inside, outside, pane } = paints(outward[1] < -0.8, outward);
  const half = w.thickness / 2;

  const boxes = w.solids.filter((q) => q.z0 < height - 0.05).map((q) => ({ x0: q.center - q.length / 2, x1: q.center + q.length / 2, y0: q.z0, y1: q.z1 >= w.height - 1e-6 ? height : Math.min(q.z1, height) }));
  // An end that only touches another wall reaches a little into it, so that no groove is left.
  const ends = [-1, 1].map((k) => {
    const at = (d: number): [number, number] => [w.cx + k * c * (w.length / 2 + d), w.cy + k * s * (w.length / 2 + d)];
    return k * (w.length / 2 + (room.taken?.(...at(0.03)) && !room.taken(...at(-0.03)) ? 2 * SOFT : 0));
  });
  for (const q of boxes) {
    if (Math.abs(q.x0 + w.length / 2) < 1e-3) q.x0 = ends[0];
    if (Math.abs(q.x1 - w.length / 2) < 1e-3) q.x1 = ends[1];
  }

  b.frame = flats.frame = frame;
  b.wall = tall ? id : 0;
  // The faces: no more corners than the holes ask for.
  const xs = lines(ends[0] + SOFT, ends[1] - SOFT, boxes.flatMap((q) => [q.x0, q.x1]));
  const ys = lines(0, height - SOFT, boxes.flatMap((q) => [q.y0, q.y1]));
  const solid = (x: number, y: number) => boxes.some((q) => x > q.x0 && x < q.x1 && y > q.y0 && y < q.y1);
  for (const [k, paint, sharp] of [[inner, inside, room.fixed ? 0 : SHARP.wall], [-inner, outside, room.fixed ? 12 : SHARP.back]] as const) {
    if (!sharp) continue;
    const from = k > 0 ? ends[0] : -ends[1];
    const pen = flats.patch([k * from, 0, k * half], [k, 0, 0], [0, 1, 0], ends[1] - ends[0], height, sharp);
    for (let i = 0; i < xs.length - 1; i++) {
      for (let j = 0; j < ys.length - 1; j++) {
        if (!solid((xs[i] + xs[i + 1]) / 2, (ys[j] + ys[j + 1]) / 2)) continue;
        const [x0, x1] = k > 0 ? [xs[i], xs[i + 1]] : [-xs[i + 1], -xs[i]];
        pen.fill([x0 - from, ys[j], x1 - from, ys[j + 1]], paint, b.wall);
      }
    }
  }
  // The cut, all around whatever reaches the top without a gap.
  b.paint(WHITE);
  const tops = boxes.filter((q) => q.y1 > height - 1e-6).sort((p, q) => p.x0 - q.x0);
  for (let i = 0; i < tops.length; i++) {
    let j = i;
    while (j + 1 < tops.length && tops[j + 1].x0 - tops[j].x1 < 1e-3) j++;
    b.rim(tops[i].x0, tops[j].x1, [tops[i].y0, tops[j].y0], height, half, SOFT, 0.42);
    i = j;
  }
  if (tall) {
    for (const o of w.windows) windowIn(b, o, half, inner, pane);
    for (const o of w.doors) doorIn(b, o, half, inner, pane);
  }
  b.wall = 0;
  const face = frame.clone().multiply(inner > 0 ? new THREE.Matrix4() : new THREE.Matrix4().makeRotationY(Math.PI)).multiply(new THREE.Matrix4().makeTranslation(0, 0, half));
  const free = tall
    ? w.solids.filter((q) => q.z0 < 0.01 && q.z1 > w.height - 0.01 && q.length > 0.5)
      .map((q): [number, number] => [q.center * inner - q.length / 2 + 0.17, q.center * inner + q.length / 2 - 0.17])
    : [];
  return { shape: w, face, inner, outward, id: tall ? id : 0, tall, height, free };
}

type Hole = WallShape['windows'][number];

/** The inside of a hole in the wall: left, right, top and, for a window, bottom. */
function reveal(b: MeshBuilder, { center: x, length, z0, z1 }: Hole, half: number, sill: boolean) {
  const [x0, x1] = [x - length / 2, x + length / 2];
  const uv: [number, number][] = [[0, 0], [half * 2, 0], [half * 2, 1], [0, 1]];
  b.face([[x0, z0, half], [x0, z0, -half], [x0, z1, -half], [x0, z1, half]], [1, 0, 0], uv);
  b.face([[x1, z0, -half], [x1, z0, half], [x1, z1, half], [x1, z1, -half]], [-1, 0, 0], uv);
  b.face([[x0, z1, half], [x0, z1, -half], [x1, z1, -half], [x1, z1, half]], [0, -1, 0], uv);
  if (sill) b.face([[x0, z0, half], [x1, z0, half], [x1, z0, -half], [x0, z0, -half]], [0, 1, 0], uv);
}

/** Sash windows side by side, white, in front of a day too bright to look at. */
function windowIn(b: MeshBuilder, o: Hole, half: number, inner: 1 | -1, pane: Paint = { tint: '#ffffff', glow: 1, behind: 'sky' }) {
  const { center: x, length, z0, z1 } = o;
  const h = z1 - z0;
  const mid = (z0 + z1) / 2;
  b.paint(TRIM);
  reveal(b, o, half, true);
  // Close to the room, so that the wall hides none of the light.
  const at = half - 0.032;
  const post = 0.085;
  const n = Math.max(1, Math.round((length + post) / (0.8 + post)));
  const wide = (length - (n - 1) * post) / n;
  const s = 0.04;
  for (let i = 0; i < n; i++) {
    const cx = x - length / 2 + wide / 2 + i * (wide + post);
    if (i) b.paint(TRIM).box(post, h, 0.07, 0.006, { at: [cx - (wide + post) / 2, mid, inner * at] }, 0.5);
    // The upper sash sits behind the lower one.
    for (const [y, z] of [[z0 + h / 4 + 0.008, at + 0.014], [z1 - h / 4 - 0.008, at - 0.008]]) {
      const tall = h / 2 + 0.016;
      b.paint(TRIM);
      for (const k of [-1, 1]) {
        b.box(s, tall, 0.022, 0.005, { at: [cx + (k * (wide - s)) / 2, y, inner * z] }, 0.5);
        b.box(wide - 2 * s, s, 0.022, 0.005, { at: [cx, y + (k * (tall - s)) / 2, inner * z] }, 0.5);
      }
    }
    b.paint(BRASS).box(0.05, 0.014, 0.018, 0.004, { at: [cx, mid + 0.016, inner * (at + 0.03)] });
    b.paint(pane);
    const [u, v] = [wide / 2 - 0.01, h / 2 - 0.01];
    for (const k of [1, -1]) b.face([[cx - k * u, mid - v, 0], [cx + k * u, mid - v, 0], [cx + k * u, mid + v, 0], [cx - k * u, mid + v, 0]], [0, 0, k], [[0, 0], [0, 0], [0, 0], [0, 0]], { at: [0, 0, inner * (at - 0.016) + k * 0.001] });
  }
  casing(b, x, length, z0, z1, half, inner);
  b.box(length + 0.18, 0.035, 0.1, 0.008, { at: [x, z0 - 0.012, inner * (half + 0.035)] }, 0.5);
}

/** The daylight next to it makes a casing brighter than other painted wood. */
const CASING: Paint = { ...TRIM, tint: '#faf6f1' };
/** Boards around a hole, on the side of the room. */
function casing(b: MeshBuilder, x: number, length: number, z0: number, z1: number, half: number, inner: 1 | -1) {
  const t = 0.075;
  const [over, z] = [0.012, inner * (half + 0.014)];
  b.paint(CASING);
  for (const k of [-1, 1]) b.box(t, z1 - z0 - over, 0.034, 0.006, { at: [x + k * (length / 2 + t / 2 - over), (z0 + z1 - over) / 2, z] }, 0.5);
  b.box(length + 2 * (t - over), t, 0.034, 0.006, { at: [x, z1 + t / 2 - over, z] }, 0.5);
}

/** A way through, with a glazed door that stands open towards the outside. */
function doorIn(b: MeshBuilder, o: Hole, half: number, inner: 1 | -1, pane?: Paint) {
  const { center: x, length, z1 } = o;
  b.paint(TRIM);
  reveal(b, o, half, false);
  casing(b, x, length, 0, z1, half, inner);
  const leaves = length > 1.15 ? [-1, 1] : [-1];
  const wide = length / leaves.length - 0.02;
  const was = b.frame;
  for (const k of leaves) {
    // Swung outwards by three quarters of a right angle; shut where one sees the storey only from outside.
    b.frame = was.clone().multiply(new THREE.Matrix4().makeTranslation(x + (k * length) / 2, 0, -inner * (pane ? half - 0.03 : half))).multiply(new THREE.Matrix4().makeRotationY(pane ? 0 : k * inner * -1.2));
    const at = -k * (wide / 2);
    const s = 0.09;
    b.paint(TRIM);
    for (const q of [-1, 1]) b.box(s, z1 - 0.02, 0.04, 0.006, { at: [at + (q * (wide - s)) / 2, z1 / 2, 0] }, 0.6);
    for (const [y, t] of [[0.17, 0.32], [z1 - 0.06, 0.1]]) b.box(wide - 2 * s, t, 0.04, 0.006, { at: [at, y, 0] });
    // An open one stands outside: what one sees through it is as bright as everything else.
    b.paint(pane ?? { tint: '#a9b8bb', gloss: 0.9 }).box(wide - 2 * s, z1 - 0.45, 0.01, 0, { at: [at, z1 / 2 + 0.11, 0] });
    b.paint(BRASS).tube([[at - k * (wide / 2 - 0.05), 0.95, inner * 0.045], [at - k * (wide / 2 - 0.05), 1.2, inner * 0.045]], 0.009, 6);
  }
  b.frame = was;
}

const span = (r: [number, number]) => r[1] - r[0];
const MIN = 0.5;

/** Takes `length` metres out of one of the free stretches, the longest by default; the start of it, or null. */
export function claim(w: RaisedWall, length: number, edge: 'start' | 'end' | 'middle'): number | null {
  const r = [...w.free].sort((p, q) => span(q) - span(p))[0];
  if (!r || span(r) < length) return null;
  const from = edge === 'start' ? r[0] : edge === 'end' ? r[1] - length : (r[0] + r[1] - length) / 2;
  w.free = [...w.free.filter((f) => f !== r), [r[0], from - 0.2], [from + length + 0.2, r[1]]].filter((f): f is [number, number] => f[1] - f[0] > MIN);
  return from;
}

/** Keeps the wall clear between two places along its face. */
export function reserve(w: RaisedWall, from: number, to: number) {
  w.free = w.free.flatMap((f): [number, number][] => [[f[0], Math.min(f[1], from)], [Math.max(f[0], to), f[1]]]).filter((f) => f[1] - f[0] > MIN);
}

/** Where something on the plan is along the face of a wall, and how far from it. */
export function onto(w: RaisedWall, x: number, z: number): { along: number; away: number } {
  const p = new THREE.Vector3(x, 0, z).applyMatrix4(new THREE.Matrix4().copy(w.face).invert());
  return { along: p.x, away: p.z };
}

/** Upright slats of oak, from the floor to the cut. */
function slats(b: MeshBuilder, w: RaisedWall, from: number, length: number, f: Finish) {
  const h = w.height - SOFT;
  const n = Math.round(length / 0.055);
  b.paint({ tint: '#5a3d2a' }).face([[from, 0, 0.004], [from + length, 0, 0.004], [from + length, h, 0.004], [from, h, 0.004]], [0, 0, 1], [[0, 0], [length, 0], [length, h], [0, h]]);
  b.paint({ ...f.wood, gloss: 0.15 });
  const [t, d] = [0.017, 0.028];
  const levels = Array.from({ length: 6 }, (_, i) => (h * i) / 5);
  for (let i = 0; i < n; i++) {
    b.run([[-t, 0.004, -1, 0], [-t, d - 0.004, -1, 0], [0.004 - t, d, 0, 1], [t - 0.004, d, 0, 1], [t, d - 0.004, 1, 0], [t, 0.004, 1, 0]], levels, { at: [from + (length * (i + 0.5)) / n, 0, 0], turn: [0, 0, Math.PI / 2] });
  }
}

/** A long board with books, small pots and something that trails; a light under it. */
export function shelf(b: MeshBuilder, x: number, y: number, long: number, f: Finish, deep = 0.21) {
  b.paint(f.wood).box(long, 0.032, deep, 0.005, { at: [x, y, deep / 2] }, 0.4);
}
/** The strip of light under a shelf. */
export function strip(b: MeshBuilder, x: number, y: number, long: number, face: THREE.Matrix4, lamps: Lamp[], day = 2.9, evening = 2.9) {
  b.paint({ tint: '#ffc27a', glow: 0.9 }).box(long - 0.04, 0.007, 0.014, 0, { at: [x, y - 0.0195, 0.03] });
  const on = (q: number): Vec3 => new THREE.Vector3(q, y - 0.024, 0.03).applyMatrix4(face).toArray() as Vec3;
  lamps.push({ at: on(x - long / 2 + 0.02), to: on(x + long / 2 - 0.02), face: new THREE.Vector3(0, 0, 1).transformDirection(face).toArray() as Vec3, day, evening });
}

/** Two boards on the wall with books, pots and something that trails. */
function shelves(b: MeshBuilder, w: RaisedWall, from: number, length: number, f: Finish, lamps: Lamp[], random: () => number) {
  const long = length * 0.74;
  for (const [k, y] of [1.42, 1.84].entries()) {
    const x = k ? from + length - long / 2 : from + long / 2;
    shelf(b, x, y, long, f);
    const top = y + 0.016;
    const left = x - long / 2;
    if (k) {
      books(b, left + 0.06, left + 0.4, top, 0.105, random);
      b.put(succulent(), { at: [left + 0.52, top, 0.1] });
      b.put(vine(1), { at: [left + long - 0.17, top, 0.11] });
    } else {
      b.put(vine(2), { at: [left + 0.16, top, 0.11] });
      books(b, left + long * 0.46, left + long * 0.46 + 0.3, top, 0.105, random);
      pot(b, 'white', 0.05, 0.09, { at: [left + long - 0.12, top, 0.105] });
    }
  }
  strip(b, from + long / 2, 1.42, long, w.face, lamps);
}

/** Decorates what is left of the walls, every room a little differently; tells where there are slats. */
export function dress(b: MeshBuilder, walls: RaisedWall[], brick: (w: RaisedWall) => boolean, f: Finish, lamps: Lamp[], random: () => number): { w: RaisedWall; along: number }[] {
  const slatted: { w: RaisedWall; along: number }[] = [];
  // Of the three prints the one whose like hangs furthest away, so that no two of a kind are side by side.
  const hung: { kind: number; at: THREE.Vector3 }[] = [];
  const first = Math.floor(random() * 3);
  const choose = (at: THREE.Vector3) => {
    const away = (kind: number) => Math.min(99, ...hung.filter((h) => h.kind === kind).map((h) => h.at.distanceTo(at)));
    const [kind] = [0, 1, 2].map((k) => (k + first) % 3).sort((p, q) => away(q) - away(p));
    hung.push({ kind, at });
    return kind;
  };
  for (const w of walls) {
    if (!w.tall || w.height < 2) continue;
    b.frame = w.face;
    b.wall = w.id;
    const total = w.free.reduce((n, r) => n + span(r), 0);
    if (!brick(w) && !w.bench && total > 1.1) {
      // At the end nearer to the viewer, where a corner would be bare.
      const near = Math.cos(w.shape.angle) + Math.sin(w.shape.angle) > 0 === w.inner > 0 ? 'end' : 'start';
      const long = Math.min(1.32, Math.max(0.99, total * 0.22));
      const from = claim(w, long, near);
      if (from !== null) {
        slats(b, w, from, long, f);
        slatted.push({ w, along: near === 'end' ? from + long - 0.4 : from + 0.4 });
      }
    }
    if (!brick(w)) {
      const from = claim(w, 1.5, 'middle');
      if (from !== null) shelves(b, w, from, 1.5, f, lamps, random);
    }
    for (const r of w.free) {
      const n = Math.max(1, Math.min(4, Math.floor(span(r) / 1.05)));
      for (let i = 0; i < n; i++) {
        const at: Vec3 = [r[0] + (span(r) * (i + 0.5)) / n, 1.75, 0];
        b.put(picture(choose(new THREE.Vector3(...at).applyMatrix4(w.face))), { at });
      }
    }
  }
  b.wall = 0;
  return slatted;
}

/** Leaning next to the way in: what there is today. */
export function board(b: MeshBuilder, w: RaisedWall, x: number, f: Finish) {
  b.frame = w.face;
  b.put(chalkboard(f), { at: [x, 0, 0.42], turn: [0, 0.25, 0] });
}
