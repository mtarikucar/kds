import { MeshBuilder, type Paint, type Placing, type Prefab, type Vec3 } from './mesh';
import { monstera, littleTree, pot, snakePlant, trailing } from './plants';

/** What a room is furnished with. All sizes in metres, all shapes chunky. */

export interface Finish {
  top: Paint;
  leg: Paint;
  chair: Paint;
  wood: Paint;
  bar: Paint;
  counter: Paint;
}

const { sin, cos, PI } = Math;
export const WHITE: Paint = { tint: '#f6f3ee' };
export const METAL: Paint = { tint: '#2f2d2c', gloss: 0.35 };
export const STEEL: Paint = { tint: '#c4c6c7', gloss: 0.7 };
export const CHINA: Paint = { tint: '#fbf8f2', gloss: 0.6 };
export const BRASS: Paint = { tint: '#c79a52', gloss: 0.7 };

const cache = new Map<string, Prefab>();
/** Shapes that look the same everywhere are made once. */
export function once(key: string, make: () => Prefab): Prefab {
  let s = cache.get(key);
  if (!s) cache.set(key, (s = make()));
  return s;
}

/** An upholstered back or arm: a padded band bent around the seat. */
function band(b: MeshBuilder, r: number, half: number, y0: number, y1: number, thick: number, drop: number, p: Placing = {}) {
  const h = y1 - y0;
  const t = thick / 2;
  b.sheet(12, 8, (u, v) => {
    const a = (u - 0.5) * 2 * half;
    // Both ends taper off round.
    const end = Math.sqrt(Math.max(0, 1 - Math.pow(Math.abs(u - 0.5) * 2, 8)));
    const q = v * 2 * PI;
    const top = h - drop * Math.pow(Math.abs(u - 0.5) * 2, 2);
    const cy = y0 + top / 2;
    const [c, s] = [cos(q), sin(q)];
    // A stadium: straight sides, round top and bottom.
    const x = Math.sign(c) * Math.pow(Math.abs(c), 0.55) * t * end;
    const y = Math.sign(s) * Math.pow(Math.abs(s), 0.75) * (top / 2) * (0.25 + 0.75 * end);
    return [sin(a) * (r + x), cy + y, cos(a) * (r + x)];
  }, p);
}

/** Seat 40 cm high, back towards +z: people here have short legs. */
export function tubChair(f: Finish): Prefab {
  const b = new MeshBuilder();
  for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    b.paint(f.wood).tube([[x * 0.19, 0, z * 0.18], [x * 0.155, 0.32, z * 0.15]], (k) => 0.013 + 0.008 * k, 5);
  }
  b.paint(f.wood).lathe([[0.1, 0.3], [0.2, 0.3], [0.225, 0.315], [0.225, 0.34]], 14);
  b.paint(f.chair).lathe([[0.19, 0.335], [0.232, 0.35], [0.24, 0.38], [0.225, 0.4], [0.16, 0.41], [0, 0.412]], 14);
  band(b, 0.238, 1.75, 0.35, 0.68, 0.052, 0.1);
  return b.take();
}

/** Plain wooden chair with a bent rail, for outdoors and small rooms. */
export function railChair(f: Finish): Prefab {
  const b = new MeshBuilder();
  b.paint(f.leg);
  for (const x of [-1, 1]) {
    b.tube([[x * 0.2, 0, -0.19], [x * 0.175, 0.38, -0.165]], 0.014, 5);
    b.tube([[x * 0.2, 0, 0.21], [x * 0.18, 0.38, 0.175], [x * 0.2, 0.56, 0.2], [x * 0.19, 0.7, 0.215]], 0.014, 5);
  }
  b.paint(f.chair).slab(0.42, 0.035, 0.4, 0.09, { at: [0, 0.372, 0] }, 0.012, 0.004);
  b.sheet(8, 6, (u, v) => {
    const a = (u - 0.5) * 1.75;
    const q = v * 2 * PI;
    const end = Math.sqrt(Math.max(0, 1 - Math.pow(Math.abs(u - 0.5) * 2, 10)));
    const r = 0.27 + cos(q) * 0.014 * end;
    return [sin(a) * r, 0.675 + sin(q) * 0.055 * (0.3 + 0.7 * end), 0.012 + cos(a) * r - 0.05];
  });
  return b.take();
}

export function stool(f: Finish): Prefab {
  const b = new MeshBuilder();
  b.paint(f.leg);
  for (let i = 0; i < 4; i++) {
    const a = PI / 4 + (i * PI) / 2;
    b.tube([[cos(a) * 0.21, 0, sin(a) * 0.21], [cos(a) * 0.12, 0.58, sin(a) * 0.12]], 0.013, 5);
  }
  b.tube(Array.from({ length: 11 }, (_, i): Vec3 => [cos((i * PI) / 5) * 0.17, 0.24, sin((i * PI) / 5) * 0.17]), 0.009, 4);
  b.paint(f.wood).lathe([[0.1, 0.57], [0.15, 0.57], [0.165, 0.58], [0.165, 0.595]], 12);
  b.paint(f.chair).lathe([[0.155, 0.59], [0.18, 0.6], [0.183, 0.63], [0.16, 0.655], [0, 0.665]], 14);
  return b.take();
}

/** Height of a table top. */
export const TABLE_TOP = 0.685;
/** A table of the given size, standing on y = 0. */
export function table(b: MeshBuilder, w: number, d: number, round: boolean, f: Finish) {
  const y = 0.64;
  if (round) {
    const r = Math.min(w, d) / 2;
    b.paint(f.top).lathe([[0, y], [r - 0.03, y], [r, y + 0.018], [r, y + 0.036], [r - 0.008, y + 0.044], [r * 0.5, y + 0.044], [0, y + 0.044]], 32);
    b.paint(f.leg).lathe([[0, 0], [r * 0.52, 0], [r * 0.52, 0.018], [0.05, 0.04], [0.032, 0.07], [0.032, y - 0.05], [0.06, y - 0.02], [0.12, y]], 18);
    return;
  }
  b.paint(f.top).slab(w, 0.045, d, 0.05, { at: [0, y, 0] }, 0.009);
  b.paint(f.leg);
  const long = w >= d;
  const [l, s] = long ? [w, d] : [d, w];
  const along = (a: number, q: number, h: number): Vec3 => (long ? [a, h, q] : [q, h, a]);
  if (l > 1.2) {
    // Two T-shaped feet joined by a rail.
    for (const k of [-1, 1]) {
      const a = k * (l / 2 - 0.26);
      b.slab(long ? 0.07 : s * 0.72, 0.03, long ? s * 0.72 : 0.07, 0.03, { at: along(a, 0, 0) }, 0.006, 0, 2);
      b.box(0.07, y - 0.05, 0.07, 0.01, { at: along(a, 0, y / 2) });
      b.box(long ? 0.07 : s * 0.7, 0.03, long ? s * 0.7 : 0.07, 0.006, { at: along(a, 0, y - 0.015) });
    }
    b.box(long ? l - 0.5 : 0.03, 0.05, long ? 0.03 : l - 0.5, 0.006, { at: [0, y - 0.06, 0] });
  } else {
    b.slab(0.4, 0.022, 0.4, 0.06, { at: [0, 0, 0] }, 0.006, 0.01, 2);
    b.cyl(0.032, 0.032, y - 0.02, 12, { at: [0, 0.02, 0] });
    b.box(long ? l * 0.6 : 0.06, 0.02, long ? 0.06 : l * 0.6, 0.005, { at: [0, y - 0.01, 0] });
    b.box(long ? 0.06 : s * 0.6, 0.02, long ? s * 0.6 : 0.06, 0.005, { at: [0, y - 0.01, 0] });
  }
}

/** Lamp over a table: a globe of milky glass on a cord; `y` is its middle. */
export function pendant(b: MeshBuilder, x: number, y: number, z: number, top: number, cap: Paint) {
  // Up to a ceiling nobody sees: a dark line would end in the air.
  b.paint({ tint: '#b3aa9d' }).cyl(0.005, 0.005, top - y - 0.1, 4, { at: [x, y + 0.1, z] }, 0.001);
  b.paint(cap).cyl(0.03, 0.045, 0.035, 12, { at: [x, y + 0.08, z] }, 0.008);
  b.paint({ tint: '#fffaf0', gloss: 0.5, glow: 0.35 }).ball(0.105, 12, { at: [x, y, z] });
}

const SPINES = ['#f3efe7', '#e4dccf', '#cbbfae', '#8d8579', '#b5654a', '#3f5a52', '#d9a441', '#f7f4ee', '#5b6b7c', '#e9e3d8'];

/** Books on a board, standing and lying, along x; `z` points into the room. */
export function books(b: MeshBuilder, x0: number, x1: number, y: number, z: number, random: () => number) {
  let x = x0;
  while (x < x1 - 0.04) {
    if (random() < 0.14 && x < x1 - 0.26) {
      let h = 0;
      for (let k = 0; k < 2 + random() * 3; k++) {
        const t = 0.022 + random() * 0.02;
        b.paint({ tint: SPINES[Math.floor(random() * SPINES.length)] }).box(0.2 + random() * 0.03, t, 0.15, 0, { at: [x + 0.12, y + h + t / 2, z], turn: [0, (random() - 0.5) * 0.2, 0] });
        h += t + 0.001;
      }
      x += 0.26;
      continue;
    }
    const t = 0.022 + random() * 0.026;
    const h = 0.19 + random() * 0.08;
    b.paint({ tint: SPINES[Math.floor(random() * SPINES.length)] }).box(t, h, 0.145 + random() * 0.02, 0, { at: [x + t / 2, y + h / 2, z - 0.005], turn: [0, 0, random() < 0.1 ? 0.12 : 0] });
    x += t + 0.002;
  }
}

const BOTTLES = ['#2f6b4b', '#7b3b22', '#c98a3a', '#dfe6e2', '#3e5a3a', '#8c2f2a', '#e8d9b8'];
export function bottle(b: MeshBuilder, x: number, y: number, z: number, random: () => number) {
  const h = 0.2 + random() * 0.09;
  const r = 0.032 + random() * 0.008;
  const tint = BOTTLES[Math.floor(random() * BOTTLES.length)];
  b.paint({ tint, gloss: 0.9 }).lathe([[0, 0], [r, 0], [r, h * 0.62], [r * 0.38, h * 0.78], [r * 0.38, h], [0, h]], 8, { at: [x, y, z] });
  b.paint({ tint: '#f3ecdc' }).lathe([[r + 0.001, h * 0.18], [r + 0.001, h * 0.48]], 8, { at: [x, y, z] });
}

/** A picture in a thin frame with a wide white mount; hangs on z = 0, faces +z. */
export function picture(b: MeshBuilder, x: number, y: number, w: number, h: number, face: number, frame: Paint, random: () => number) {
  const z = face * 0.014;
  b.paint(frame).box(w, h, 0.026, 0.003, { at: [x, y, z] });
  b.paint(WHITE).box(w - 0.05, h - 0.05, 0.026, 0.001, { at: [x, y, face * 0.0165] });
  const inks = ['#3f5a52', '#b5654a', '#d9a441', '#2f3a44', '#8f9f86', '#caa58a'];
  const ink = () => inks[Math.floor(random() * inks.length)];
  const f = face * 0.031;
  const flat = (points: [number, number][], tint: string, lift: number) => {
    const q = points.map(([px, py]): Vec3 => [x + px * w * 0.5 * face, y + py * h * 0.5, f + face * lift * 0.0006]);
    b.paint({ tint }).face(q, [0, 0, face], points);
  };
  const disc = (cx: number, cy: number, r: number, tint: string, lift: number) =>
    flat(Array.from({ length: 16 }, (_, i): [number, number] => [cx + (cos((i * PI) / 8) * r * h) / w, cy + sin((i * PI) / 8) * r]), tint, lift);
  const style = random();
  if (style < 0.4) {
    // Hills under a sun.
    disc(0.15, 0.22, 0.24, ink(), 1);
    flat([[-0.62, -0.62], [0.62, -0.62], [0.62, -0.1], [0.1, 0.05], [-0.3, -0.22], [-0.62, -0.05]], ink(), 2);
    flat([[-0.62, -0.62], [0.62, -0.62], [0.62, -0.42], [-0.1, -0.24], [-0.62, -0.46]], ink(), 3);
  } else if (style < 0.75) {
    // A twig.
    const tone = ink();
    flat([[-0.02, -0.62], [0.02, -0.62], [0.035, 0.5], [0.015, 0.5]], tone, 1);
    for (let i = 0; i < 6; i++) {
      const s = i % 2 ? 1 : -1;
      const cy = -0.36 + i * 0.16;
      const blade: [number, number][] = [[0.01, cy], [s * 0.22, cy + 0.02], [s * 0.42, cy + 0.2], [s * 0.16, cy + 0.16]];
      flat(s > 0 ? blade : blade.reverse(), tone, 2);
    }
  } else {
    disc(-0.18, 0.12, 0.3, ink(), 1);
    disc(0.2, -0.16, 0.34, ink(), 2);
    flat([[-0.55, -0.5], [0.1, -0.5], [0.1, -0.42], [-0.55, -0.42]], ink(), 3);
  }
}

/** A plant in a pot, `r` is the radius of the spot it has. */
export function potted(b: MeshBuilder, r: number, which: number, p: Placing) {
  const at = p.at ?? [0, 0, 0];
  const turn = which * 1.7;
  const kind = which % 4;
  if (kind === 0) {
    const y = pot(b, 'basket', r * 0.72, r * 0.95, p);
    b.put(once('monstera', () => monstera(1, 1)), { at: [at[0], at[1] + y, at[2]], turn: [0, turn, 0], scale: r * 2.5 });
  } else if (kind === 1) {
    const y = pot(b, 'white', r * 0.62, r * 1.05, p);
    b.put(once('ficus', () => littleTree(1.45, 0.42, 2)), { at: [at[0], at[1] + y - 0.02, at[2]], turn: [0, turn, 0], scale: r * 2.6 });
  } else if (kind === 2) {
    const y = pot(b, 'clay', r * 0.6, r * 0.95, p);
    b.put(once('snake', () => snakePlant(1)), { at: [at[0], at[1] + y, at[2]], turn: [0, turn, 0], scale: r * 3 });
  } else {
    const y = pot(b, 'basket', r * 0.72, r * 0.95, p);
    b.put(once('olive', () => littleTree(1.5, 0.4, 5, ['#7d9a6a', '#8fa87a', '#6b8a5c', '#9bb088'])), { at: [at[0], at[1] + y - 0.02, at[2]], turn: [0, turn, 0], scale: r * 2.6 });
  }
}

export const vine = () => once('vine', () => trailing(0.62, 1));

/** A light woven rug: a coloured band near the edge, fringes at the short ends. */
export function rug(b: MeshBuilder, w: number, d: number, tint: string) {
  const long = w >= d;
  const [l, s] = long ? [w, d] : [d, w];
  const place = (a: number, q: number, y: number): Placing => ({ at: long ? [a, y, q] : [q, y, a] });
  const strip = (a: number, q: number, la: number, lq: number) => b.box(long ? la : lq, 0.004, long ? lq : la, 0, place(a, q, 0.0175));
  b.paint({ tint: '#e9e1d3', surface: 'weave' }).slab(w, 0.016, d, 0.02, {}, 0.005, 0, 2);
  b.paint({ tint, surface: 'weave' });
  const [a, q] = [l / 2 - 0.2, s / 2 - 0.2];
  for (const k of [-1, 1]) {
    strip(0, k * q, 2 * a + 0.05, 0.05);
    strip(k * a, 0, 0.05, 2 * q + 0.05);
    strip(0, k * (q - 0.1), 2 * a - 0.15, 0.016);
    strip(k * (a - 0.1), 0, 0.016, 2 * q - 0.15);
  }
  b.paint({ tint: '#f1ebdf' });
  const threads = Math.round(s / 0.05);
  for (let i = 0; i < threads; i++) for (const k of [-1, 1]) b.box(long ? 0.09 : 0.012, 0.006, long ? 0.012 : 0.09, 0, place(k * (l / 2 + 0.04), -s / 2 + (s * (i + 0.5)) / threads, 0.004));
}
