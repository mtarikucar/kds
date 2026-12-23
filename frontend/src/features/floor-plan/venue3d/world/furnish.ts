import * as THREE from 'three';
import { MeshBuilder, curve, once, type Paint, type Placing, type Prefab, type Vec3 } from './mesh';
import { monstera, pot, pothos, rubberPlant } from './plants';

/**
 * What a room is furnished with, all of one family: oak, black steel, leather,
 * soft edges. Sizes in metres, taken from the approved design study.
 */

/** The materials of a furniture style. */
export interface Finish {
  /** Table tops, shelves, the top of the bar. */
  wood: Paint;
  /** The darker wood of chair backs, benches and planters. */
  dark: Paint;
  leg: Paint;
  /** Seats of chairs and stools. */
  chair: Paint;
  /** The long seat along a wall. */
  bench: Paint;
  /** Fronts of the bar and of cupboards. */
  front: Paint;
}

const { sin, cos, PI, abs, sign, pow, round, floor, max, min } = Math;
/** Painted plaster, and the white of the model where it is cut. */
export const WHITE: Paint = { tint: '#e9e4e0', gloss: 0.12 };
/** Painted wood: windows, doors, skirting. */
export const TRIM: Paint = { tint: '#ece7e2', gloss: 0.4 };
export const METAL: Paint = { tint: '#2f2b2a', gloss: 0.4 };
export const STEEL: Paint = { tint: '#cfc9c4', gloss: 0.85 };
export const CHINA: Paint = { tint: '#efe7dd', gloss: 0.7 };
export const BRASS: Paint = { tint: '#c9a468', gloss: 0.75 };
export const CORK: Paint = { tint: '#c79c6c' };

/** Everything about people and furniture hangs on these two. */
export const SEAT = 0.525;
export const TABLE_TOP = 0.76;
/** From the edge of a table to the middle of a chair, and to the hips of its guest. */
export const CHAIR_AT = 0.14;
export const GUEST_AT = 0.11;

/** Four slim legs through three heights, and the ring that holds them. */
function legs(b: MeshBuilder, r: [number, number, number], h: [number, number], ring: [r: number, y: number], plain = false) {
  for (let i = 0; i < 4; i++) {
    const [c, s] = [cos(PI / 4 + (i * PI) / 2), sin(PI / 4 + (i * PI) / 2)];
    b.tube([[c * r[2], 0, s * r[2]], [c * r[1], h[0], s * r[1]], [c * r[0], h[1], s * r[0]]], 0.0128, plain ? 4 : 5);
  }
  const n = plain ? 12 : 16;
  b.tube(Array.from({ length: n + 1 }, (_, i): Vec3 => [cos((i * 2 * PI) / n) * ring[0], ring[1], sin((i * 2 * PI) / n) * ring[0]]), 0.0075, 3);
}

/** Bentwood back, padded seat, slim dark legs. Its back is towards +z. `plain`: with half the corners, for a hall with hundreds of them. */
export function chair(f: Finish, plain = false): Prefab {
  const b = new MeshBuilder();
  b.frame.makeScale(1.05, 1.05, 1.05);
  const s = SEAT / 1.05;
  b.paint(f.leg);
  legs(b, [0.16, 0.19, 0.225], [0.25, s - 0.05], [0.178, 0.2], plain);
  const hoop = curve([[-0.195, s - 0.03, 0.1], [-0.205, s + 0.16, 0.165], [-0.19, s + 0.33, 0.2], [-0.1, s + 0.4, 0.235], [0.1, s + 0.4, 0.235], [0.19, s + 0.33, 0.2], [0.205, s + 0.16, 0.165], [0.195, s - 0.03, 0.1]], plain ? 13 : 19);
  b.tube(hoop, 0.0138, plain ? 4 : 5);
  const around = plain ? 16 : 20;
  b.paint(f.dark).lathe([[0.19, s - 0.074], [0.197, s - 0.05]], around);
  b.paint(f.chair).lathe([[0.15, s - 0.05], [0.205, s - 0.05], [0.215, s - 0.027], [0.204, s - 0.006], [0.17, s], [0, s + 0.003]], around);
  // A broad rest, bent round the back of whoever sits there.
  b.paint(f.dark).sheet(plain ? 5 : 8, plain ? 6 : 8, (u, v) => {
    const t = u * 2 - 1;
    const q = v * 2 * PI;
    const [c, w] = [cos(q), sin(q)];
    const half = 0.066 * (1 - 0.35 * t ** 4);
    const up = sign(w) * pow(abs(w), 0.35) * half;
    // It leans back as the hoop does that holds its ends.
    return [(0.188 * sin(t * 1.25)) / sin(1.25), s + 0.285 + up, 0.242 - 0.055 * t * t + 0.2 * up + sign(c) * pow(abs(c), 0.5) * 0.013];
  });
  return b.take();
}

export function stool(f: Finish): Prefab {
  const b = new MeshBuilder();
  const s = 0.64;
  b.paint(f.leg);
  legs(b, [0.12, 0.16, 0.19], [0.3, s - 0.04], [0.158, 0.24]);
  b.paint(f.chair).lathe([[0.12, s - 0.048], [0.17, s - 0.048], [0.178, s - 0.024], [0.167, s - 0.005], [0.14, s], [0, s + 0.003]], 20);
  return b.take();
}

/** Along a wall, `l` metres; its back is towards +z and touches z = 0.25. */
export function bench(b: MeshBuilder, l: number, f: Finish, deep = 0.5) {
  const z = 0.25 - deep / 2;
  b.paint(METAL).box(l - 0.06, 0.1, deep - 0.1, 0, { at: [0, 0.05, z + 0.03] });
  b.paint(f.dark).box(l, 0.27, deep - 0.04, 0.006, { at: [0, 0.235, z + 0.02] }, 0.5);
  b.paint({ ...f.bench, gloss: 0.35 }).box(l - 0.02, 0.12, deep - 0.012, 0.034, { at: [0, 0.425, z - 0.006] }, 0.4);
  // Its back can be seen where the wall is cut away.
  b.paint(f.dark).box(l, 0.585, 0.02, 0.004, { at: [0, 0.6625, 0.24] }, 0.5);
  const n = max(2, round(l / 0.17));
  // Between the cushions of the back it is dark.
  b.paint({ tint: `#${new THREE.Color(f.bench.tint).multiplyScalar(0.36).getHexString()}` }).box(l - 0.03, 0.44, 0.05, 0, { at: [0, 0.71, 0.2] });
  b.paint(f.bench);
  for (let i = 0; i < n; i++) b.box((l / n) * 0.965, 0.5, 0.1, 0.034, { at: [-l / 2 + (l / n) * (i + 0.5), 0.71, 0.195] });
  b.paint(f.wood).box(l + 0.02, 0.026, 0.13, 0.005, { at: [0, 0.965, 0.195] }, 0.5);
}

/** A table of the given size without the face of its top; see `placeTop`. */
export function table(b: MeshBuilder, w: number, d: number, round_: boolean, f: Finish) {
  const h = TABLE_TOP;
  if (round_) {
    const r = min(w, d) / 2;
    b.paint(f.wood).lathe([[r * 0.3, h - 0.03], [r - 0.004, h - 0.03], [r, h - 0.025], [r, h - 0.006], [r - 0.006, h - 0.0005], [r - 0.02, h - 0.004]], 36);
    b.paint(f.leg).lathe([[r * 0.58, 0], [r * 0.58, 0.014], [0.05, 0.026], [0.024, 0.045], [0.024, h - 0.06], [0.07, h - 0.03]], 18);
    return;
  }
  b.paint(f.wood).box(w, 0.034, d, 0.007, { at: [0, h - 0.0176, 0] });
  b.paint(f.leg);
  const long = w >= d;
  const [l, s] = long ? [w, d] : [d, w];
  const beam = (a: number, q: number, y: number, la: number, lq: number, ly: number, bevel = 0) =>
    b.box(long ? la : lq, ly, long ? lq : la, bevel, { at: long ? [a, y, q] : [q, y, a] });
  // Two frames under it, one for each end; one alone under a small table.
  const x = l > 0.62 ? l / 2 - min(0.2, l * 0.22) : 0;
  for (const k of x ? [-1, 1] : [0]) {
    beam(k * x, 0, 0.017, 0.075, s - 0.12, 0.034, 0.006);
    beam(k * x, 0, h / 2, 0.075, 0.05, h - 0.09, 0.006);
    beam(k * x, 0, h - 0.048, 0.075, s - 0.22, 0.026);
  }
  if (x) beam(0, 0, h - 0.056, 2 * x, 0.045, 0.03);
}

const COVERS = ['#d8cdbf', '#5a5150', '#b8735a', '#e6dccd', '#8c8078', '#cbb79c', '#4a4443', '#d9d0c5'];
/** Books on a board along x, their backs towards +z. */
export function books(b: MeshBuilder, x0: number, x1: number, y: number, z: number, random: () => number) {
  let i = floor(random() * 8);
  for (let x = x0; x < x1 - 0.036; ) {
    const w = 0.022 + random() * 0.014;
    const h = 0.2 + random() * 0.05;
    b.paint({ tint: COVERS[i++ % 8], gloss: 0.1 }).box(w, h, 0.15, 0.003, { at: [x + w / 2, y + h / 2, z] });
    b.paint({ tint: '#efe6d8' }).box(w - 0.007, 0.002, 0.14, 0, { at: [x + w / 2, y + h - 0.0002, z - 0.006] });
    x += w + 0.002;
  }
}

const BOTTLES: [glass: string, h: number, label: string][] = [['#4c5a3a', 0.29, '#e9dfcf'], ['#7a3b2a', 0.27, '#efe6d8'], ['#c79a4e', 0.25, '#4a4443'], ['#3f4b3b', 0.29, '#d9b98c']];
export const bottle = (kind: number): Prefab => once(`bottle ${kind % 4}`, () => {
  const [tint, h, label] = BOTTLES[kind % 4];
  const r = 0.037;
  return new MeshBuilder()
    .paint({ tint, gloss: 0.95 }).lathe([[r, 0], [r, h * 0.56], [r * 0.86, h * 0.68], [r * 0.38, h * 0.79], [r * 0.38, h * 0.9]], 10)
    .paint({ tint: label }).lathe([[r + 0.002, h * 0.16], [r + 0.002, h * 0.46]], 10)
    .paint(METAL).lathe([[r * 0.44, h * 0.89], [r * 0.44, h], [0, h]], 8)
    .take();
});

const FILLS = [['#6b4226', '#a98a72'], ['#d9bb84', '#dbc9ab'], ['#7d8c4a', '#b3b08e'], ['#6b4226', '#a98a72'], ['#c98f55', '#d3b48f']];
/** A glass jar with something dry in it and a wooden stopper. */
export const jar = (kind: number): Prefab => once(`jar ${kind % 5}`, () => new MeshBuilder()
  .paint({ tint: FILLS[kind % 5][0], gloss: 0.8 }).lathe([[0.049, 0], [0.052, 0.004], [0.052, 0.094]], 14)
  // Empty glass: a little of what is in it, a little of the wall behind.
  .paint({ tint: FILLS[kind % 5][1], gloss: 1 }).lathe([[0.052, 0.094], [0.052, 0.13], [0.046, 0.142]], 14)
  .paint({ tint: '#d2ac81', surface: 'wood', gloss: 0.3 }).lathe([[0.049, 0.142], [0.049, 0.162], [0, 0.163]], 14)
  .take());

/** Bowls standing in each other. */
export const bowls = (): Prefab => once('bowls', () => {
  const b = new MeshBuilder().paint(CHINA);
  for (let i = 0; i < 5; i++) b.lathe([[0.034, 0.005], [0.052, 0.024], [0.062, 0.042]], 14, { at: [0, i * 0.0145, 0] });
  return b.lathe([[0.062, 0.1], [0.058, 0.101], [0.044, 0.08], [0, 0.068]], 14).take();
});

/** A print in a thin dark frame; its back is at z = 0, it faces +z. */
export const picture = (kind: number, w = 0.4, h = 0.58): Prefab => once(`picture ${kind % 3} ${w}`, () => {
  const b = new MeshBuilder().paint({ tint: '#33291f', gloss: 0.4 });
  for (const s of [-1, 1]) {
    b.box(w, 0.022, 0.026, 0.003, { at: [0, s * (h / 2 - 0.011), 0.013] });
    b.box(0.022, h - 0.04, 0.026, 0.003, { at: [s * (w / 2 - 0.011), 0, 0.013] });
  }
  return b.art((['print0', 'print1', 'print2'] as const)[kind % 3], w - 0.03, h - 0.03, { at: [0, 0, 0.008] }).take();
});

/** A folding board with a slate, leaning on itself; it faces +z. */
export const chalkboard = (f: Finish): Prefab => once(`slate ${f.dark.tint}`, () => {
  const b = new MeshBuilder();
  const [w, h] = [0.46, 0.78];
  for (const s of [-1, 1]) {
    b.frame.makeRotationX(-s * 0.2).setPosition(0, 0, s * 0.152);
    b.paint(f.dark);
    for (const k of [-1, 1]) b.box(0.036, h, 0.023, 0.004, { at: [k * (w / 2 - 0.018), h / 2, 0] });
    for (const y of [h - 0.018, 0.138]) b.box(w - 0.07, 0.036, 0.021, 0.004, { at: [0, y, 0] });
    b.paint({ tint: '#2e2b2a' }).box(w - 0.062, h - 0.18, 0.01, 0, { at: [0, h / 2 + 0.06, 0] });
    if (s > 0) b.art('slate', w - 0.066, h - 0.186, { at: [0, h / 2 + 0.06, 0.0057] });
  }
  return b.take();
});

/** A plant on the floor; `r` is the radius of the spot it has. */
export function potted(b: MeshBuilder, r: number, which: number, p: Placing) {
  const at = p.at ?? [0, 0, 0];
  const size = min(1.3, max(0.72, r / 0.22));
  const kind = which % 4;
  if (kind === 3) {
    const y = pot(b, 'white', 0.17 * size, 0.27 * size, p);
    b.put(once('rubber', () => rubberPlant()), { at: [at[0], at[1] + y, at[2]], turn: [0, which * 1.7, 0], scale: size });
  } else b.put(once(`monstera ${kind}`, () => monstera(kind)), { at, turn: [0, which * 2.1 + 0.5, 0], scale: size });
}

/** A pothos on a shelf, its vines over the edge towards +z; `kind`: how they fall. */
export const vine = (kind = 0) => once(`vine ${kind % 3}`, () => pothos(kind));

/** A light woven rug with a coloured band near its edge. */
export function rug(b: MeshBuilder, w: number, d: number, tint: string) {
  const long = w >= d;
  const [l, s] = long ? [w, d] : [d, w];
  const strip = (a: number, q: number, la: number, lq: number) => b.box(long ? la : lq, 0.003, long ? lq : la, 0, { at: long ? [a, 0.0125, q] : [q, 0.0125, a] }, 0.4);
  b.paint({ tint: '#e3d9cc', surface: 'weave' }).box(w, 0.012, d, 0.005, { at: [0, 0.006, 0] }, 0.35);
  b.paint({ tint, surface: 'weave' });
  const [a, q] = [l / 2 - 0.17, s / 2 - 0.17];
  for (const k of [-1, 1]) {
    strip(0, k * q, 2 * a + 0.05, 0.05);
    strip(k * a, 0, 0.05, 2 * q - 0.05);
    strip(0, k * (q - 0.09), 2 * a - 0.15, 0.014);
    strip(k * (a - 0.09), 0, 0.014, 2 * q - 0.19);
  }
}

/** The same for every furniture style: a frame that stands at x, z and is turned like things on the plan. */
export const frameAt = (x: number, z: number, angle: number) => new THREE.Matrix4().makeRotationY(-angle).setPosition(x, 0, z);
