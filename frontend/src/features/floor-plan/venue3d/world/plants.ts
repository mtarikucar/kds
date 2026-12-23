import * as THREE from 'three';
import { randomFrom } from '../../surfacePaint';
import { MeshBuilder, curve, once, type Placing, type Prefab, type Vec3 } from './mesh';

/**
 * Greenery of the 3D venue, leaf by leaf: domed between the veins, each corner
 * with a colour of its own. Made once, set down many times.
 */

const { sin, cos, PI, abs, exp, floor, max, min, pow, sqrt } = Math;
const clip = (x: number) => min(1, max(0, x));
const linear = (hex: string): Vec3 => new THREE.Color(hex).toArray() as Vec3;
const mix = (a: Vec3, b: Vec3, k: number): Vec3 => [0, 1, 2].map((i) => a[i] + (b[i] - a[i]) * k) as Vec3;

/** Leaves are drawn lying flat: they grow along +y and look towards +z. Stands them up in the room. */
const UPRIGHT = new THREE.Matrix4().makeRotationX(-PI / 2);
/** `out`: which way a leaf grows, about the vertical; `droop`: how far its tip hangs; `roll`: about its own middle. */
function hang(b: MeshBuilder, at: Vec3, out: number, droop: number, roll: number) {
  b.frame.copy(UPRIGHT).setPosition(...at)
    .multiply(new THREE.Matrix4().makeRotationZ(-out - PI / 2))
    .multiply(new THREE.Matrix4().makeRotationX(-droop))
    .multiply(new THREE.Matrix4().makeRotationY(roll));
}

// How a cut leaf is drawn: where its rib is met, and where its rim lies.
const AT = [0, 0.1, 0.24, 0.4, 0.56, 0.72, 0.86, 1];
const RIM_X = [0.095, 0.335, 0.475, 0.49, 0.44, 0.34, 0.215, 0];
const RIM_Y = [-0.235, -0.205, -0.045, 0.175, 0.41, 0.635, 0.82, 1];
const RIB_Y = [0, 0.02, 0.09, 0.2, 0.34, 0.5, 0.66, 0.9];
function along(list: number[], v: number) {
  const i = min(AT.length - 2, max(0, AT.findIndex((a) => a > v) - 1 || 0));
  return list[i] + (list[i + 1] - list[i]) * clip((v - AT[i]) / (AT[i + 1] - AT[i]));
}
const [DARK, MID, RIM, RIB] = ['#2f5a2c', '#4b7d38', '#6a9a45', '#a9c47c'].map(linear);

/** A big leaf with deep slits, every finger a soft cushion; `s` metres long. */
function cutLeaf(b: MeshBuilder, s: number, lobes: number, random: () => number) {
  const down = (x: number, y: number, k: number, sag: number) => 0.13 * pow(abs(x), 1.35) - 0.3 * pow(max(0, y), 1.9) - 0.1 * max(0, -y) - sag * pow(k, 2.4);
  const green = (k: number, tone: number): Vec3 => {
    const c = mix(mix(DARK, MID, k), RIM, 0.35 * k ** 4);
    return [c[0] * tone, c[1] * tone, c[2] * tone];
  };
  const REACH = [0, 0.5, 0.84, 1];
  for (const side of [-1, 1]) {
    for (let i = 0; i < lobes; i++) {
      const [a, z] = [(0.84 * i) / lobes, (0.84 * (i + 1)) / lobes];
      const slit = 0.52 + 0.08 * sin(i * 1.7 + side);
      const gap = 0.18 + random() * 0.08;
      const reach = 0.95 + random() * 0.08;
      const sag = 0.02 + random() * 0.07;
      const tone = 0.8 + random() * 0.18;
      const k = (v: number) => {
        const q = v * 3;
        const n = min(2, floor(q));
        return REACH[n] + (REACH[n + 1] - REACH[n]) * (q - n);
      };
      b.sheet(2, 3, (u, w) => {
        const far = k(w);
        const t = (1 - u * 2) * side;
        const open = clip((far - slit) / (1 - slit));
        const end = clip((far - 0.8) / 0.2);
        const wide = (1 - gap * sqrt(clip(open * 3.2)) * (0.8 + 0.2 * open)) * sqrt(max(0, 1 - pow(end, 2.2)));
        const v = (a + z) / 2 + ((z - a) / 2) * t * wide;
        const m = along(RIB_Y, v);
        const [X, Y] = [along(RIM_X, v) * reach, along(RIM_Y, v) * reach];
        const x = 2 * far * (1 - far) * 0.55 * X + far * far * X;
        const y = (1 - far) ** 2 * m + 2 * far * (1 - far) * (m + (Y - m) * 0.3) + far * far * Y;
        const lift = 0.03 * (1 - (t * wide) ** 2) * sin(PI * clip(far * 0.92 + 0.04));
        return [side * x * s, y * s, (down(x, y, far, sag) + lift) * s];
      }, {}, 'leaf', (u, w) => mix(green(k(w), tone), RIB, abs(u - 0.5) < 0.01 ? 0.2 * (1 - 0.6 * k(w)) : 0));
    }
    // Half of the pointed end.
    b.sheet(1, 4, (u, w) => {
      const n = side > 0 ? u : 1 - u;
      const t = [0, 0.14, 0.42, 0.78, 1][Math.round(w * 4)] + (w * 4 - Math.round(w * 4)) * 0.25;
      const x = n * 0.15 * sqrt(clip(t / 0.3)) * pow(clip(1 - t), 0.62) * (1 + 0.35 * t);
      const y = 0.62 + 0.38 * t - 0.075 * pow(n, 1.6) * pow(clip(1 - t), 1.5) * sqrt(clip(t));
      return [side * x * s, y * s, (down(x, y, 0, 0) + 0.003) * s];
    }, {}, 'leaf', (u) => green(0.85 * (side > 0 ? u : 1 - u), 0.89));
  }
  b.sheet(1, 4, (u, w) => {
    const y = -0.02 + 0.94 * w;
    return [(u - 0.5) * 0.017 * (1.1 - w) * s, y * s, (down(0, y, 0, 0) + 0.009) * s];
  }, {}, false, () => RIB);
}

/** Woven of willow, two handles; returns the height the plant starts at. */
function basket(b: MeshBuilder, r: number, h: number, p: Placing = {}) {
  const at = p.at ?? [0, 0, 0];
  const wide = (t: number) => r * (0.8 + 0.36 * sin(PI * (t * 0.86 + 0.1)) - 0.1 * t);
  b.paint({ tint: '#a07b4f', surface: 'wicker', gloss: 0.15 });
  b.lathe([...Array.from({ length: 7 }, (_, i): [number, number] => [wide(i / 6), (h * i) / 6]), [wide(1) - 0.016, h], [wide(1) - 0.02, h - 0.03]], 22, { at });
  for (const s of [0.5, 0.5 + PI]) {
    b.tube(Array.from({ length: 7 }, (_, i): Vec3 => {
      const a = (i / 6 - 0.5) * 0.72;
      return [at[0] + wide(1) * cos(s + a), at[1] + h - 0.02 + 0.075 * cos((a / 0.36) * (PI / 2)), at[2] + wide(1) * sin(s + a)];
    }), 0.009, 4);
  }
  b.paint({ tint: '#3a2a20' }).lathe([[wide(1) - 0.018, h - 0.03], [0, h - 0.026]], 14, { at });
  return h - 0.03;
}

/** Turn, reach, height, size and slope of its leaves: fuller to one side, like a plant by a window. */
const LEAVES: [number, number, number, number, number][] = [
  [-2.35, 0.2, 0.8, 0.37, 0.75], [-0.75, 0.26, 0.66, 0.36, 0.95], [-1.55, 0.3, 0.44, 0.31, 1.0], [0.35, 0.16, 0.92, 0.32, 0.7], [-2.95, 0.3, 0.55, 0.3, 0.95],
  [2.4, 0.17, 0.74, 0.3, 0.8], [-0.15, 0.31, 0.42, 0.27, 1.05], [1.5, 0.15, 0.62, 0.28, 0.8], [-2.0, 0.27, 0.3, 0.24, 1.1],
  [-1.15, 0.17, 0.98, 0.3, 0.65], [-1.9, 0.12, 1.02, 0.27, 0.55], [0.7, 0.24, 0.66, 0.28, 0.9],
];

/** A monstera in its basket; `seed` makes another one of the same kind. */
export function monstera(seed = 0): Prefab {
  const b = new MeshBuilder();
  const random = randomFrom(71 + seed);
  const top = basket(b, 0.165, 0.29);
  LEAVES.forEach(([turn, reach, height, size, slope], i) => {
    const a = turn + (seed ? (random() - 0.5) * 0.5 : 0);
    const h = height * (seed ? 0.88 + random() * 0.2 : 1);
    const [c, s] = [cos(a), sin(a)];
    const tip: Vec3 = [c * reach, 0.24 + h * 0.78, -s * reach];
    b.frame.identity();
    b.sway = 0;
    b.paint({ tint: '#86a35a', gloss: 0.25 });
    b.tube(curve([[c * 0.03, top, -s * 0.03], [c * 0.05, top + h * 0.35, -s * 0.05], [tip[0] - c * 0.075, tip[1] - 0.03, tip[2] + s * 0.075], tip], 4), (k) => 0.0073 - 0.003 * k, 4);
    b.sway = 0.35;
    b.paint({ tint: '#4b7d38', gloss: 0.4 });
    hang(b, tip, -a, slope - 0.55, (random() - 0.5) * 0.5);
    cutLeaf(b, size * 0.98, i % 3 === 2 ? 4 : 5, random);
  });
  return b.take();
}

const [LEAF, PALE, VEIN] = ['#5f8f3c', '#cbd896', '#b9cb86'].map(linear);
/** A heart shaped leaf, folded along the middle, with soft pale fields. */
function heartLeaf(b: MeshBuilder, s: number, random: () => number) {
  const part = 0.28 + random() * 0.34;
  const waves = Array.from({ length: 4 }, (_, i) => [0.5 + random() * 0.5, 3 + random() * 5, (2 + random() * 3) * (i % 2 ? 1 : -1), random() * 6]);
  const tone = 0.88 + random() * 0.24;
  b.sheet(2, 4, (u, t) => {
    const k = u * 2 - 1;
    const half = 0.44 * pow(sin(PI * clip(t * 0.9 + 0.1)), 0.72) * (1 - 0.24 * t) * sqrt(clip((1 - t) / 0.1)) * sqrt(clip(t / 0.09));
    const x = half * k;
    const y = t - 0.17 * sin(PI * pow(abs(k), 0.8) * 0.72) * (1 - t) ** 4;
    return [x * s, y * s, (0.26 * pow(abs(x), 1.25) - 0.24 * t * t) * s];
  }, {}, false, (u, t) => {
    const k = u * 2 - 1;
    const f = waves.reduce((n, [w, a, c, d]) => n + w * sin(a * t + c * k + d), 0) / 2.2;
    const c = mix(mix(LEAF, PALE, 0.85 / (1 + exp(-(f + (part - 0.5) * 2) * 5))), VEIN, k === 0 ? 0.35 : 0);
    return [c[0] * tone, c[1] * tone, c[2] * tone];
  });
}

/** A dome of heart shaped leaves over a round spot at height `h`; nobody looks at it from below. */
function mound(b: MeshBuilder, n: number, r: number, h: number, size: number, random: () => number) {
  b.sway = 0.3;
  b.paint({ tint: LEAF_TINT, gloss: 0.3 });
  for (let i = 0; i < n; i++) {
    const a = i * 2.4 + (random() - 0.5) * 0.6;
    const k = sqrt((i + 0.5) / n);
    hang(b, [cos(a) * r * k * 0.95, h + 0.085 * (1 - k * k) + 0.012, -sin(a) * r * k * 0.95], -a, 0.75 * k - 0.2, (random() - 0.5) * 0.6);
    heartLeaf(b, size * (0.85 + random() * 0.3), random);
  }
}
const LEAF_TINT = '#5f8f3c';

/** Where vines go and how far they hang. */
const FALLS: [way: number, length: number][][] = [[[0.15, 0.52], [-0.55, 0.3], [1.2, 0.16]], [[0.35, 0.36], [-0.35, 0.5]], [[-0.2, 0.34], [0.7, 0.24]]];

/** In a clay pot, hanging over the edge towards +z. */
export function pothos(kind = 0): Prefab {
  const b = new MeshBuilder();
  const random = randomFrom(31 + kind * 5);
  const [r, h] = [0.092, 0.125];
  pot(b, 'clay', r, h);
  mound(b, 20, r, h, 0.082, random);
  for (const [way, long] of FALLS[kind % 3]) {
    const [c, s] = [cos(way - PI / 2), sin(way - PI / 2)];
    const n = max(3, floor(long / 0.07));
    const path: Vec3[] = [[c * r * 0.6, h * 0.95, -s * r * 0.6], [c * r * 1.05, h * 1.12, -s * r * 1.05], [c * r * 1.3, h * 0.8, -s * r * 1.3]];
    for (let i = 1; i <= n; i++) {
      const [q, w] = [r * (1.32 + 0.05 * sin(i)), 0.018 * sin(i * 1.3 + way)];
      path.push([c * q - s * w, h * 0.8 - (long * i) / n, -(s * q + c * w)]);
    }
    b.frame.identity();
    b.sway = 0.1;
    b.paint({ tint: '#8ea75e' }).tube(path, 0.0028, 3);
    b.sway = 0.25;
    b.paint({ tint: LEAF_TINT, gloss: 0.3 });
    path.slice(1).forEach((at, i) => {
      for (const side of i ? [-1, 1] : [-1]) {
        hang(b, [at[0] + c * 0.004, at[1], at[2] - s * 0.004], -(way - PI / 2 + side * (0.35 + random() * 0.8)), 0.75 + random() * 0.5, (random() - 0.5) * 0.4);
        heartLeaf(b, (0.052 + random() * 0.028) * (1 - (0.25 * i) / path.length), random);
      }
    });
  }
  return b.take();
}

/** Fills a planter; stands on its earth. */
export function bush(kind = 0): Prefab {
  const b = new MeshBuilder();
  mound(b, 25, 0.092, 0.1, 0.086, randomFrom(57 + kind));
  return b.take();
}

interface Cloud {
  at: Vec3;
  r: number;
}
/**
 * Foliage of a tree or a shrub: round clouds, covered with leaves that lie on
 * them like shingles, their tips lifted. The leaves catch the light like the
 * cloud they belong to, not each for itself. `leaf`: metres a leaf is long.
 */
function foliage(b: MeshBuilder, clouds: Cloud[], leaf: number, greens: string[], random: () => number): Prefab {
  const [deep, ...light] = greens.map(linear);
  const parts: { from: number; to: number; at: Vec3 }[] = [];
  b.sway = 0.08;
  b.paint({ tint: greens[0] });
  for (const { at, r } of clouds) b.ball(r * 0.9, r > 0.3 ? 9 : 7, { at, scale: [1, 0.88, 1] });
  b.sway = 0.4;
  b.paint({ tint: greens[1], gloss: 0.15 });
  const [n, t, x] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  for (const { at, r } of clouds) {
    const from = b.corners;
    const count = floor((r / leaf) ** 2 * 27);
    for (let i = 0; i < count; i++) {
      // Spread evenly from the top down; nobody sees a tree from below.
      n.y = 1 - (1.62 * (i + 0.5)) / count;
      const flat = sqrt(1 - n.y * n.y);
      const a = i * 2.39996 + random() * 0.4;
      n.set(cos(a) * flat, n.y, sin(a) * flat);
      const p: Vec3 = [at[0] + n.x * r * 0.9, at[1] + n.y * r * 0.8, at[2] + n.z * r * 0.9];
      if (clouds.some((o) => o.at !== at && Math.hypot(p[0] - o.at[0], (p[1] - o.at[1]) / 0.88, p[2] - o.at[2]) < o.r * 0.86)) continue;
      // It grows down and to one side, and stands off a little.
      t.set(random() - 0.5, -0.45 - random() * 0.5, random() - 0.5);
      t.addScaledVector(n, -t.dot(n)).normalize();
      const lift = 0.2 + random() * 0.4;
      t.multiplyScalar(cos(lift)).addScaledVector(n, sin(lift));
      n.addScaledVector(t, -n.dot(t)).normalize();
      x.crossVectors(t, n);
      b.frame.makeBasis(x, t, n).setPosition(...p);
      const [s, tone] = [leaf * (0.82 + random() * 0.4), 0.86 + random() * 0.22];
      const c = mix(deep, light[floor(random() * light.length)], 0.55 + 0.45 * random()).map((k) => k * tone) as Vec3;
      // Four corners, folded along the middle.
      b.sheet(1, 1, (u, v) => [(u - v) * s * 0.4, ((u + v) / 2 - 0.25) * s, abs(u - v) * s * 0.13], {}, 'leaf', (u, v) => (u + v < 0.5 ? mix(c, deep, 0.35) : c));
    }
    parts.push({ from, to: b.corners, at });
  }
  b.sway = 0;
  b.frame.identity();
  const all = b.take();
  for (const { from, to, at } of parts) {
    for (let i = from; i < to; i++) {
      const out = [0, 1, 2].map((j) => all.position[i * 3 + j] - at[j]);
      const l = Math.hypot(...out) || 1;
      const own = out.map((v, j) => (v / l) * 0.75 + (all.normal[i * 4 + j] / 127) * 0.25);
      const m = 127 / (Math.hypot(...own) || 1);
      for (let j = 0; j < 3; j++) all.normal[i * 4 + j] = Math.round(own[j] * m);
    }
  }
  return all;
}

const TREE_GREENS = [['#45672f', '#5f8a41', '#719a4b', '#82a856'], ['#4b6a30', '#6a9243', '#7da24d', '#8fb05c'], ['#3f6233', '#577f42', '#69914c', '#7a9f57']];
/** A young tree on a pavement, about two and a half metres. */
export const streetTree = (kind: number) => once(`street tree ${kind}`, () => {
  const b = new MeshBuilder();
  const random = randomFrom(83 + kind * 7);
  const fork = 1.02 + 0.08 * kind;
  const lean = (random() - 0.5) * 0.08;
  const top: Vec3 = [lean, fork, -lean];
  b.paint({ tint: '#8a705a', gloss: 0.08 });
  b.tube(curve([[0, -0.04, 0], [lean * 0.2, 0.32, 0.012], [lean * 0.7, fork * 0.7, -0.012], top], 6), (k) => 0.062 - 0.021 * min(1, k * 1.2), 7);
  const clouds: Cloud[] = [{ at: [lean, fork + 0.96, -lean], r: 0.45 }];
  for (let i = 0; i < 5; i++) {
    const a = i * 1.2566 + kind + (random() - 0.5) * 0.4;
    const out = 0.36 + random() * 0.08;
    clouds.push({ at: [lean + cos(a) * out, fork + 0.5 + (i % 2) * 0.16 + random() * 0.08, sin(a) * out - lean], r: 0.36 + random() * 0.06 });
  }
  for (const { at } of clouds) b.tube(curve([top, [(top[0] * 2 + at[0]) / 3, top[1] + (at[1] - top[1]) * 0.45, (top[2] * 2 + at[2]) / 3], at], 3), (k) => 0.03 - 0.016 * k, 5);
  return foliage(b, clouds, 0.18, TREE_GREENS[kind % 3], random);
});

/** Low and round, for a strip of green or a big pot; stands on its earth. */
export const shrub = (kind: number) => once(`shrub ${kind}`, () => foliage(
  new MeshBuilder(),
  [{ at: [0, 0.2, 0], r: 0.23 }, { at: [0.17, 0.15, 0.07], r: 0.17 }, { at: [-0.16, 0.14, 0.09], r: 0.16 }, { at: [0.02, 0.13, -0.17], r: 0.16 }],
  0.115, TREE_GREENS[(kind + 1) % 3], randomFrom(191 + kind * 5),
));

/** A rosette of thick leaves in a small clay pot. */
export const succulent = () => once('succulent', () => {
  const b = new MeshBuilder();
  const h = pot(b, 'clay', 0.045, 0.06);
  b.paint({ tint: '#8aa57c', gloss: 0.3 });
  for (const [n, r, slope] of [[7, 0.03, 0.5], [5, 0.017, 0.9], [3, 0.007, 1.25]]) {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 2 * PI + n;
      b.frame.makeRotationY(a).setPosition(0, h + 0.004, 0);
      b.ball(0.014, 6, { at: [r, 0.008 + 0.012 * slope, 0], turn: [0, 0, slope], scale: [1.6, 0.5, 0.95] });
    }
  }
  return b.take();
});

/** Upright, with a few big smooth leaves. */
export function rubberPlant(): Prefab {
  const b = new MeshBuilder();
  const random = randomFrom(5);
  b.paint({ tint: '#7d6a4e' }).tube([[0, -0.02, 0], [0.012, 0.4, 0.008], [-0.006, 0.86, 0]], (k) => 0.011 - 0.005 * k, 5);
  const [deep, light, vein] = ['#24482c', '#3f6b3b', '#7d9a5e'].map(linear);
  for (let i = 0; i < 15; i++) {
    const k = i / 14;
    const a = i * 2.4 + 0.4;
    const s = 0.27 - 0.1 * k + 0.03 * sin(i * 2.7);
    hang(b, [cos(a) * 0.03, 0.12 + 0.74 * k, -sin(a) * 0.03], -a, 0.34 - 0.95 * k + (random() - 0.5) * 0.2, (random() - 0.5) * 0.4);
    b.sway = 0.3;
    b.paint({ tint: '#3f6b3b', gloss: 0.7 });
    b.sheet(2, 5, (u, t) => {
      const q = u * 2 - 1;
      const w = 0.27 * pow(sin(PI * clip(pow(t, 0.85) * 0.97 + 0.015)), 0.75) * s;
      const y = (0.12 + 0.88 * t) * s;
      return [q * w, y, abs(q) * w * 0.35 - 0.35 * t * t * s];
    }, {}, 'leaf', (u) => (abs(u - 0.5) < 0.01 ? vein : mix(deep, light, 0.35 + 0.65 * k)));
  }
  return b.take();
}

export type Pot = 'white' | 'clay';

/** A pot with earth in it; returns the height the plant starts at. */
export function pot(b: MeshBuilder, kind: Pot, r: number, h: number, p: Placing = {}): number {
  const at = p.at ?? [0, 0, 0];
  b.paint(kind === 'clay' ? { tint: '#b9785a' } : { tint: '#e6ddd1', gloss: 0.4 });
  b.lathe([[r * 0.7, 0], [r * 0.98, h * 0.9], [r, h], [r * 0.9, h], [r * 0.86, h * 0.88]], r > 0.1 ? 22 : 14, { at });
  b.paint({ tint: '#3a2a20' }).lathe([[r * 0.88, h * 0.88], [0, h * 0.89]], 10, { at });
  return h * 0.88;
}
