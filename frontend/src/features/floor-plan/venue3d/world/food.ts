import * as THREE from 'three';
import { randomFrom } from '../../surfacePaint';
import { CHINA, CORK, METAL } from './furnish';
import { MeshBuilder, once, type Paint, type Vec3 } from './mesh';

/** What people eat and drink, and the small things that stand on a table. Each around the origin, on y = 0. */

const { sin, cos, PI, floor, min, max, sqrt, pow } = Math;
const clip = (x: number) => min(1, max(0, x));
const linear = (hex: string): Vec3 => new THREE.Color(hex).toArray() as Vec3;
const mix = (a: Vec3, b: Vec3, k: number): Vec3 => [0, 1, 2].map((i) => a[i] + (b[i] - a[i]) * k) as Vec3;

const [CRUST, BAKED, CHEESE, MOLTEN] = ['#dca765', '#b87a3e', '#f0cc84', '#e2a04a'].map(linear);
/** On a round board, one slice gone. */
const pizza = () => once('pizza', () => {
  const b = new MeshBuilder();
  const r = 0.128;
  b.paint({ tint: '#a97b51', surface: 'wood', gloss: 0.3 }).lathe([[r * 1.13, 0], [r * 1.17, 0.006], [r * 1.16, 0.014], [0, 0.0145]], 22);
  const [from, sweep] = [0.35, (2 * PI * 7) / 8];
  const rim: [k: number, y: number][] = [[0, 0.019], [0.8, 0.019], [0.88, 0.031], [0.96, 0.031], [1, 0.015]];
  b.paint({ tint: '#f0cc84', gloss: 0.35 });
  b.sheet(24, 8, (u, v) => {
    const a = -(from + sweep * u);
    const i = min(3, floor((1 - v) * 4));
    const t = (1 - v) * 4 - i;
    const w = 1 + 0.018 * sin(3 * a) + 0.014 * sin(7 * a + 1);
    const puff = i > 0 ? 0.004 * sin(9 * a) : 0;
    const k = rim[i][0] + (rim[i + 1][0] - rim[i][0]) * t;
    return [cos(a) * k * r * w, rim[i][1] + (rim[i + 1][1] - rim[i][1]) * t + puff, sin(a) * k * r * w];
  }, {}, false, (u, v) => {
    const k = 1 - v;
    const n = 0.5 + 0.5 * sin(u * 41) * sin(k * 17 + u * 9);
    return k > 0.4 ? mix(CRUST, BAKED, 0.6 * n) : mix(CHEESE, MOLTEN, 0.55 * n);
  });
  b.paint({ tint: '#a63d2a', gloss: 0.5 });
  for (let i = 0; i < 9; i++) {
    const a = -(from + sweep * (((i * 0.618) % 1) * 0.92 + 0.05));
    const d = r * (0.28 + 0.44 * ((i * 0.37 + 0.2) % 1));
    b.lathe([[0.0175, 0], [0.0165, 0.003], [0, 0.0032]], 8, { at: [cos(a) * d, 0.0195, sin(a) * d] });
  }
  b.paint({ tint: '#4c7a34', gloss: 0.2 });
  for (let i = 0; i < 5; i++) {
    const a = -(from + sweep * (((i * 0.618 + 0.3) % 1) * 0.9 + 0.06));
    const d = r * (0.2 + 0.5 * ((i * 0.53 + 0.45) % 1));
    b.ball(0.011, 5, { at: [cos(a) * d, 0.0245, sin(a) * d], scale: [1.25, 0.28, 0.8], turn: [0, i * 2, 0] });
  }
  return b.take();
});

const [HEART, LEAF, FRILL] = ['#cfdc95', '#6f9f3d', '#4d8431'].map(linear);
/** Curly leaves and tomatoes in a stoneware bowl. */
const salad = () => once('salad', () => {
  const b = new MeshBuilder();
  const random = randomFrom(4);
  b.paint({ tint: '#7e8c86', gloss: 0.55 }).lathe([[0.04, 0], [0.076, 0.028], [0.094, 0.062], [0.089, 0.063], [0.07, 0.034]], 18);
  b.paint({ tint: '#5f8f38' }).lathe([[0.084, 0.05], [0.04, 0.056], [0, 0.058]], 10);
  b.paint({ tint: '#6f9f3d', gloss: 0.25 });
  for (const [n, d, slope, size] of [[8, 0.03, 0.5, 0.056], [6, 0.016, 0.95, 0.05]]) {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 2 * PI + n + random() * 0.3;
      const s = size * (0.92 + random() * 0.16);
      b.frame.makeRotationY(a).setPosition(cos(a) * d, 0.05, -sin(a) * d).multiply(new THREE.Matrix4().makeRotationZ(slope - 0.35));
      const wave = random() * 6;
      b.sheet(3, 3, (u, v) => {
        const k = u * 2 - 1;
        const w = 0.55 * sqrt(clip(v * 1.4)) * (1 - 0.35 * pow(v, 3));
        return [v * s, (0.16 * k * k * v + 0.07 * sin(k * 5 + wave + v * 3) * v * v) * s, k * w * s];
      }, {}, 'leaf', (u, v) => mix(mix(HEART, LEAF, clip(v * 1.7)), FRILL, clip(v * 2 - 1.1) * (0.6 + 0.4 * sin(u * 9))));
    }
  }
  b.frame.identity();
  b.paint({ tint: '#c2412c', gloss: 0.8 });
  for (let i = 0; i < 5; i++) b.ball(0.0145, 7, { at: [cos(i * 1.3 + 0.4) * (0.028 + 0.026 * (i % 2)), 0.079, sin(i * 1.3 + 0.4) * (0.028 + 0.026 * (i % 2))] });
  return b.take();
});

/** Meatballs with rice and something green. */
const meatballs = () => once('meatballs', () => {
  const b = new MeshBuilder();
  b.paint(CHINA).lathe([[0.07, 0.002], [0.122, 0.018], [0.121, 0.023], [0.082, 0.0115], [0, 0.0105]], 22);
  b.paint({ tint: '#7c4629', gloss: 0.4 });
  for (let i = 0; i < 5; i++) b.ball(0.0215, 8, { at: [-0.05 + 0.03 * (i % 3) + 0.012 * floor(i / 3), 0.024, 0.038 - 0.036 * floor(i / 3)], scale: [1.05, 0.72, 1.05] });
  b.paint({ tint: '#f3e9d2', gloss: 0.1 }).ball(0.04, 10, { at: [0.045, 0.016, -0.034], scale: [1.05, 0.72, 1] });
  b.paint({ tint: '#6f9f3d', gloss: 0.2 });
  for (let i = 0; i < 6; i++) b.ball(0.018, 6, { at: [-0.062 + 0.017 * i, 0.021 + 0.003 * (i % 2), -0.052 + 0.014 * (i % 2)], scale: [1.2, 0.55, 1], turn: [0, i, 0.2] });
  b.paint({ tint: '#c2412c', gloss: 0.8 });
  for (const [x, z] of [[0.076, 0.028], [0.058, 0.05]]) b.ball(0.0155, 8, { at: [x, 0.027, z] });
  return b.take();
});

/** A small cake with berries. */
const sweet = () => once('sweet', () => {
  const b = new MeshBuilder();
  const [r, h] = [0.066, 0.058];
  b.paint(CHINA).lathe([[0.06, 0.001], [0.104, 0.012], [0.104, 0.017], [0.06, 0.011], [0, 0.011]], 20);
  b.paint({ tint: '#7a4a30' }).lathe([[r, 0.012], [r, 0.012 + h * 0.9]], 18);
  b.paint({ tint: '#f1e3d0', gloss: 0.35 });
  b.sheet(24, 3, (u, v) => {
    const a = -u * 2 * PI;
    const q = [[1.03, 0.62 - 0.22 * sin(a * 7) * sin(a * 3 + 1)], [1.03, 0.97], [0.96, 1.04], [0, 1.05]];
    const i = min(2, floor(v * 3));
    const k = v * 3 - i;
    const w = (q[i][0] + (q[i + 1][0] - q[i][0]) * k) * r;
    return [cos(a) * w, 0.012 + h * (q[i][1] + (q[i + 1][1] - q[i][1]) * k), sin(a) * w];
  });
  b.paint({ tint: '#a3282b', gloss: 0.7 });
  for (let i = 0; i < 6; i++) b.ball(0.0125, 6, { at: i ? [cos(i * 1.257) * 0.034, 0.083, sin(i * 1.257) * 0.034] : [0, 0.086, 0] });
  return b.take();
});

const COFFEE: Paint = { tint: '#4a2c1c', gloss: 0.8 };
const mug = () => once('mug', () => {
  const b = new MeshBuilder();
  b.paint(CHINA).lathe([[0.04, 0.002], [0.074, 0.013], [0.073, 0.017], [0, 0.0085]], 16);
  b.paint({ tint: '#d9cbbb', gloss: 0.6 }).lathe([[0.034, 0.008], [0.0415, 0.02], [0.0425, 0.086], [0.0385, 0.087], [0.037, 0.072]], 14);
  b.tube([[0.038, 0.07, 0], [0.063, 0.068, 0], [0.066, 0.045, 0], [0.04, 0.028, 0]], 0.006, 5);
  b.paint(COFFEE).lathe([[0.0378, 0.073], [0, 0.0732]], 12);
  return b.take();
});

/** Something cold with ice, a slice of lemon and a straw. */
const drink = () => once('drink', () => {
  const b = new MeshBuilder();
  b.paint({ tint: '#e8b64c', gloss: 1 }).lathe([[0.029, 0.002], [0.031, 0.008], [0.0375, 0.1], [0, 0.101]], 12);
  b.paint({ tint: '#efe9e2', gloss: 1 }).lathe([[0.0378, 0.1], [0.0402, 0.128], [0.0382, 0.128], [0.0366, 0.102]], 12);
  b.paint({ tint: '#f6efe2', gloss: 0.9 }).box(0.022, 0.018, 0.022, 0.003, { at: [-0.008, 0.106, 0.006], turn: [0.3, 0.5, 0.2] });
  b.paint({ tint: '#c46a4a', gloss: 0.4 }).tube([[-0.012, 0.09, 0], [0.012, 0.146, 0.004], [0.036, 0.186, 0.006]], 0.0036, 4);
  b.paint({ tint: '#efcf5a', gloss: 0.3 }).cyl(0.023, 0.023, 0.006, 12, { at: [0.036, 0.124, -0.01], turn: [PI / 2, 0, 0.3] }, 0.001);
  return b.take();
});

const water = () => once('water', () => new MeshBuilder()
  .paint({ tint: '#d5dbd9', gloss: 1 }).lathe([[0.038, 0], [0.041, 0.006], [0.041, 0.165]], 14)
  .paint({ tint: '#e6e6e2', gloss: 1 }).lathe([[0.041, 0.165], [0.035, 0.2], [0.0195, 0.23], [0.0185, 0.268]], 14)
  .paint(CORK).lathe([[0.0165, 0.262], [0.02, 0.298], [0, 0.299]], 10)
  .take());

const phone = () => once('phone', () => new MeshBuilder().paint(METAL).box(0.084, 0.009, 0.17, 0.004, { at: [0, 0.0045, 0] })
  .art('phone', 0.078, 0.164, { at: [0, 0.0095, 0], turn: [-PI / 2, 0, 0] }, 0.4).take());

/** A card in a block of oak: the menu to scan, or a table that is kept for somebody. */
const stand = (what: 'card' | 'reserved') => once(`stand ${what}`, () => {
  const b = new MeshBuilder();
  const [w, h] = what === 'card' ? [0.094, 0.132] : [0.17, 0.123];
  b.paint({ tint: '#d2ac81', surface: 'wood', gloss: 0.3 }).box(w + 0.006, 0.024, 0.042, 0.004, { at: [0, 0.012, 0] });
  b.paint({ tint: what === 'card' ? '#f3ece3' : '#a4573c' }).box(w, h, 0.003, 0, { at: [0, 0.02 + h / 2, 0] });
  for (const k of [0, 1]) b.art(what, w - 0.004, h - 0.004, { at: [0, 0.02 + h / 2, (k ? -1 : 1) * 0.002], turn: [0, k * PI, 0] });
  return b.take();
});

/** What one guest has: a plate in front of them and something to the right, for somebody who sits at +z. */
const MEALS: ((b: MeshBuilder) => void)[] = [
  (b) => b.put(pizza(), { at: [0, 0, -0.02] }).put(drink(), { at: [0.17, 0, -0.1] }),
  (b) => b.put(salad(), { at: [0, 0, -0.01] }).put(water(), { at: [0.14, 0, -0.12], scale: 0.85 }),
  (b) => b.put(sweet(), { at: [-0.03, 0, -0.02] }).put(mug(), { at: [0.13, 0, -0.04], turn: [0, -0.6, 0] }),
  (b) => b.put(meatballs(), { at: [0, 0, 0] }).put(drink(), { at: [0.15, 0, -0.12], turn: [0, 2, 0] }),
];
export const meal = (kind: number) => once(`meal ${kind % 4}`, () => {
  const b = new MeshBuilder();
  MEALS[kind % 4](b);
  return b.take();
});
/** Only what is on the plate. */
export const plate = (kind: number) => [pizza, meatballs, salad, sweet][kind % 4]();
export { mug, phone, stand };
