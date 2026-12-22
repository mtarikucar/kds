import * as THREE from 'three';
import type { FloorElement } from '../../../../types';
import type { LocalBox, WallShape } from '../building';
import type { Lamp } from './light';
import { BRASS, CHINA, METAL, STEEL, WHITE, bottle, once, vine, type Finish } from './furnish';
import type { MeshBuilder, Paint, Vec3 } from './mesh';
import { bush, pot } from './plants';
import type { RaisedWall } from './walls';

/** What is built in: kitchen, stairs, lift, columns, hedges, garden lights. */

const { sin, cos, PI, floor, max, min, round } = Math;
const FRONT: Paint = { tint: '#f3f0ea', gloss: 0.15 };
const STONE: Paint = { tint: '#ece7dd', gloss: 0.4 };
const WORK = 0.82;
const FOOD = ['#c96a35', '#7f9e4c', '#d9a05a', '#a8452f', '#e2b84d'];

const place = (b: MeshBuilder, at: Vec3): Vec3 => new THREE.Vector3(...at).applyMatrix4(b.frame).toArray() as Vec3;

/** A plate with something on it. */
export function meal(b: MeshBuilder, x: number, y: number, z: number, kind: number) {
  b.paint(CHINA).lathe([[0, 0.002], [0.06, 0.002], [0.11, 0.018], [0.104, 0.021], [0.06, 0.009], [0, 0.009]], 18, { at: [x, y, z] });
  if (kind % 3 === 0) {
    // Pasta or rice in a heap, herbs on top.
    b.paint({ tint: FOOD[kind % 5] }).lathe([[0.068, 0.01], [0.06, 0.028], [0.034, 0.044], [0, 0.049]], 10, { at: [x, y, z] });
    b.paint({ tint: '#6f9a45' });
    for (let i = 0; i < 4; i++) b.ball(0.009, 5, { at: [x + cos(i * 2.2 + kind) * 0.026, y + 0.046, z + sin(i * 2.2 + kind) * 0.026] });
  } else if (kind % 3 === 1) {
    b.paint({ tint: '#a5613a' }).slab(0.075, 0.022, 0.055, 0.024, { at: [x - 0.022, y + 0.01, z], turn: [0, kind, 0] }, 0.008);
    b.paint({ tint: '#7f9e4c' });
    for (let i = 0; i < 5; i++) b.ball(0.016, 6, { at: [x + 0.035 + cos(i * 1.7) * 0.018, y + 0.018, z + sin(i * 1.7) * 0.03] });
    b.paint({ tint: '#d9543a' }).ball(0.015, 7, { at: [x + 0.01, y + 0.02, z - 0.05] });
  } else {
    // A pie cut into slices.
    b.paint({ tint: '#d9a860' }).lathe([[0.082, 0.01], [0.085, 0.02], [0.074, 0.024], [0, 0.024]], 16, { at: [x, y, z] });
    b.paint({ tint: '#c8452e' }).lathe([[0.07, 0.0245], [0, 0.0265]], 14, { at: [x, y, z] });
    b.paint({ tint: '#f6ecd6' });
    for (let i = 0; i < 5; i++) b.ball(0.012, 5, { at: [x + cos(i * 1.26) * 0.042, y + 0.026, z + sin(i * 1.26) * 0.042], scale: [1, 0.4, 1] });
  }
}

/** Back line, stoves, hood, oven, and the pass towards the room (+z). */
export function kitchen(b: MeshBuilder, w: number, d: number, f: Finish, steam: Vec3[], lamps: Lamp[], random: () => number, low: boolean) {
  b.paint({ tint: '#e6e2da', surface: 'glazed', gloss: 0.2 }).box(w, 0.012, d, 0.003, { at: [0, 0.006, 0] }, 0.35);
  const back = min(0.62, d * 0.45);
  const z = -d / 2 + back / 2;
  let x = -w / 2;
  const room = () => w / 2 - x;

  const unit = (width: number, drawers: number, top = STONE) => {
    const mid = x + width / 2;
    b.paint(METAL).box(width - 0.02, 0.07, back - 0.08, 0.004, { at: [mid, 0.045, z - 0.02] });
    b.paint(FRONT).box(width - 0.012, WORK - 0.12, back - 0.03, 0.008, { at: [mid, 0.08 + (WORK - 0.12) / 2, z - 0.01] }, 0.4);
    const n = max(1, round(width / 0.46));
    for (let i = 0; i < n; i++) {
      const cx = x + (width * (i + 0.5)) / n;
      const wide = width / n - 0.016;
      for (let k = 0; k < drawers; k++) {
        const h = (WORK - 0.14) / drawers;
        b.paint(FRONT).box(wide, h - 0.014, 0.02, 0.005, { at: [cx, 0.09 + h * (k + 0.5), z + back / 2 - 0.018] });
        b.paint(f.wood).box(min(0.16, wide * 0.5), 0.016, 0.02, 0.006, { at: [cx, 0.09 + h * (k + 1) - 0.05, z + back / 2] });
      }
    }
    b.paint(top).box(width, 0.035, back + 0.02, 0.008, { at: [mid, WORK, z + 0.005] }, 0.3);
  };

  // Fridge.
  if (w > 2.6 && !low) {
    const h = 1.66;
    b.paint({ tint: '#d9dbdb', gloss: 0.5 }).slab(0.72, h, back - 0.02, 0.05, { at: [x + 0.37, 0.03, z] }, 0.02);
    b.paint(METAL).box(0.68, 0.05, back - 0.1, 0.004, { at: [x + 0.37, 0.025, z] });
    b.paint({ tint: '#a9adad' }).box(0.006, h - 0.1, 0.006, 0, { at: [x + 0.37, h / 2 + 0.03, z + back / 2 - 0.009] });
    b.paint(METAL);
    for (const k of [-0.045, 0.045]) b.tube([[x + 0.37 + k, 0.62, z + back / 2 + 0.02], [x + 0.37 + k, 1.18, z + back / 2 + 0.02]], 0.01, 6);
    x += 0.76;
  }
  // Tiles and a board with dishes above the worktop.
  const wall = x;
  if (!low) {
    b.paint({ tint: '#f4f1ea', surface: 'glazed', gloss: 0.45 }).box(w / 2 - wall, 0.78, 0.03, 0.004, { at: [(wall + w / 2) / 2, WORK + 0.4, -d / 2 + 0.015] }, 0.3);
    b.paint(WHITE).box(w / 2 - wall + 0.01, 0.02, 0.05, 0.004, { at: [(wall + w / 2) / 2, WORK + 0.8, -d / 2 + 0.02] });
  }
  if (room() > 2.2) {
    const mid = x + 0.4;
    unit(0.8, 1);
    b.paint(STEEL).box(0.5, 0.012, back * 0.6, 0.004, { at: [mid, WORK + 0.016, z] });
    b.paint({ tint: '#8d9294', gloss: 0.4 }).box(0.44, 0.004, back * 0.5, 0, { at: [mid, WORK + 0.0235, z] });
    b.paint(BRASS).tube([[mid, WORK, z - back * 0.36], [mid, WORK + 0.27, z - back * 0.36], [mid, WORK + 0.31, z - back * 0.26], [mid, WORK + 0.24, z - back * 0.14]], 0.012, 7);
    x += 0.8;
  }
  const stove = min(1.7, max(0.6, room() * 0.52));
  const from = x;
  b.paint({ tint: '#d3d5d4', gloss: 0.55 }).box(stove - 0.012, WORK - 0.06, back - 0.02, 0.01, { at: [x + stove / 2, WORK / 2 + 0.02, z] }, 0.4);
  b.paint(METAL).box(stove, 0.03, back + 0.02, 0.006, { at: [x + stove / 2, WORK, z + 0.005] }, 0.3);
  const doors = max(1, round(stove / 0.8));
  for (let i = 0; i < doors; i++) {
    const cx = x + (stove * (i + 0.5)) / doors;
    b.paint({ tint: '#33302f', gloss: 0.8 }).box(stove / doors - 0.14, 0.3, 0.012, 0.004, { at: [cx, 0.34, z + back / 2 - 0.006] });
    b.paint(STEEL).tube([[cx - 0.2, 0.55, z + back / 2 + 0.02], [cx + 0.2, 0.55, z + back / 2 + 0.02]], 0.011, 6);
  }
  b.paint(METAL);
  for (let i = 0; i < floor(stove / 0.17); i++) b.cyl(0.018, 0.02, 0.022, 10, { at: [x + 0.12 + i * 0.17, 0.7, z + back / 2 - 0.012], turn: [PI / 2, 0, 0] }, 0.004);
  const pans = min(4, max(1, floor(stove / 0.4)));
  for (let i = 0; i < pans; i++) {
    const px = x + (stove * (i + 0.5)) / pans;
    const deep = i % 2 === 0;
    const [r, h] = deep ? [0.125, 0.19] : [0.15, 0.06];
    const y = WORK + 0.018;
    b.paint(deep ? { tint: i % 4 ? '#b5654a' : '#c47a4f', gloss: 0.5 } : METAL);
    b.lathe([[0, 0], [r - 0.01, 0], [r, 0.01], [r, h], [r - 0.012, h], [r - 0.016, h - 0.03], [0, h - 0.03]], 18, { at: [px, y, z] });
    b.paint({ tint: FOOD[(i * 2 + 1) % 5] }).lathe([[r - 0.017, h - 0.028], [r * 0.6, h - 0.018], [0, h - 0.016]], 14, { at: [px, y, z] });
    b.paint(deep ? f.wood : METAL).tube([[px + 0.02, y + h - 0.02, z + r - 0.01], [px + 0.04, y + h + 0.02, z + r + 0.17]], 0.012, 6);
    steam.push(place(b, [px, y + h + 0.05, z]));
  }
  if (!low) {
    // Hood with its duct.
    const mid = x + stove / 2;
    const [w0, w1, d1] = [stove * 0.46, stove * 0.3, 0.13];
    b.paint({ tint: '#ecebe8', gloss: 0.4 });
    for (const [i, [x0, z0, x1, z1]] of [[-1, 1, 1, 1], [1, 1, 1, -1], [1, -1, -1, -1], [-1, -1, -1, 1]].entries()) {
      const low = (cx: number, cz: number): Vec3 => [mid + cx * w0, 1.72, z + 0.02 + cz * back * 0.44];
      const high = (cx: number, cz: number): Vec3 => [mid + cx * w1, 1.96, z + 0.02 + cz * d1 - back * 0.1];
      const n: Vec3 = i % 2 ? [i === 1 ? 0.78 : -0.78, 0.62, 0] : [0, 0.5, i ? -0.86 : 0.86];
      b.face([low(x0, z0), low(x1, z1), high(x1, z1), high(x0, z0)], n, [[0, 0.3], [1, 0.3], [0.8, 0], [0.2, 0]]);
    }
    b.box(w0 * 2, 0.05, back * 0.88, 0.008, { at: [mid, 1.7, z + 0.02] });
    b.box(0.34, 0.75, 0.24, 0.01, { at: [mid, 2.32, z - back * 0.08] }, 0.4);
  }
  x += stove;

  if (room() > 1.4) {
    // Stone oven, the fire inside.
    const r = min(0.66, back * 1.02);
    const cx = w / 2 - r - 0.02;
    const cz = -d / 2 + r;
    b.paint({ tint: '#e9e3d8' }).lathe([[r, 0], [r, 0.7], [r + 0.04, 0.72], [r + 0.04, 0.78], [r * 0.4, 0.78]], 28, { at: [cx, 0, cz] });
    b.paint({ tint: '#f2ede4' }).lathe(Array.from({ length: 9 }, (_, i): [number, number] => [cos((i * PI) / 16) * r, 0.78 + sin((i * PI) / 16) * r * 0.86]), 28, { at: [cx, 0, cz] });
    const arch = r * 0.42;
    b.paint({ tint: '#2b2320' }).face(Array.from({ length: 13 }, (_, i): Vec3 => [cx + cos((i * PI) / 12) * arch, 0.79 + sin((i * PI) / 12) * arch * 0.92, cz + r * 0.985]), [0, 0, 1], Array.from({ length: 13 }, (_, i): [number, number] => [cos((i * PI) / 12), sin((i * PI) / 12)]));
    b.paint({ tint: '#ff9440', glow: 1 }).face(Array.from({ length: 9 }, (_, i): Vec3 => [cx + cos((i * PI) / 8) * arch * 0.62, 0.8 + sin((i * PI) / 8) * arch * (0.42 + 0.14 * (i % 2)), cz + r * 0.99]), [0, 0, 1], Array.from({ length: 9 }, (): [number, number] => [0, 0]));
    b.paint({ tint: '#ffd98a', glow: 1 }).face(Array.from({ length: 7 }, (_, i): Vec3 => [cx + cos((i * PI) / 6) * arch * 0.32, 0.8 + sin((i * PI) / 6) * arch * (0.26 + 0.1 * (i % 2)), cz + r * 0.995]), [0, 0, 1], Array.from({ length: 7 }, (): [number, number] => [0, 0]));
    for (let i = 0; i <= 8; i++) {
      const a = (PI * i) / 8;
      b.paint({ tint: i % 2 ? '#b5654a' : '#a4573f' }).box(0.11, 0.1, 0.09, 0.012, { at: [cx + cos(a) * arch * 1.14, 0.8 + sin(a) * arch * 1.06, cz + r * 0.95], turn: [0, 0, a] });
    }
    b.paint({ tint: '#d9d2c6' }).box(arch * 2.6, 0.04, 0.2, 0.01, { at: [cx, 0.77, cz + r + 0.02] });
    if (!low) b.paint({ tint: '#e4ded3' }).cyl(0.09, 0.1, 1.0, 14, { at: [cx, 0.78 + r * 0.8, cz - r * 0.2] });
    lamps.push([...place(b, [cx, 0.95, cz + r + 0.25]), 0.35] as Lamp);
    const gap = w / 2 - 2 * r - 0.04 - x;
    if (gap > 0.3) {
      unit(gap, 3);
      prep(b, x + gap / 2, gap, z, f);
    }
  } else if (room() > 0.3) {
    const last = room();
    unit(last, 3);
    prep(b, x + last / 2, last, z, f);
  }

  if (!low && w > 2.4) {
    // Open board on the tiles: plates, glasses, something green.
    const a = max(wall + 0.1, from - 0.75);
    const long = min(0.7, from - a);
    if (long > 0.4) {
      const y = WORK + 0.5;
      b.paint(f.wood).box(long, 0.035, 0.2, 0.006, { at: [a + long / 2, y, -d / 2 + 0.13] });
      b.paint(CHINA);
      for (let i = 0; i < 5; i++) b.lathe([[0.05, 0], [0.085, 0.012], [0.078, 0.014], [0, 0.006]], 14, { at: [a + 0.14, y + 0.018 + i * 0.012, -d / 2 + 0.13] });
      for (let i = 0; i < 3; i++) b.lathe([[0, 0], [0.028, 0], [0.034, 0.09], [0.03, 0.09], [0.024, 0.01], [0, 0.01]], 10, { at: [a + 0.32 + i * 0.08, y + 0.018, -d / 2 + 0.13] });
    }
  }

  if (d <= 1.5) return;
  // The pass: plates wait here under warm lamps.
  const deep = min(0.5, d * 0.25);
  const wide = w * 0.84;
  const pz = d / 2 - deep / 2;
  b.paint(METAL).box(wide - 0.06, 0.08, deep - 0.1, 0.004, { at: [0, 0.05, pz] });
  b.paint({ tint: '#6a5746' }).box(wide, WORK - 0.1, deep - 0.05, 0.01, { at: [0, 0.08 + (WORK - 0.1) / 2, pz - 0.01] }, 0.4);
  b.paint(f.bar);
  const slats = min(70, round(wide / 0.085));
  for (let i = 0; i < slats; i++) b.box(0.052, WORK - 0.11, 0.032, 0.006, { at: [-wide / 2 + (wide * (i + 0.5)) / slats, 0.08 + (WORK - 0.1) / 2, d / 2 - 0.016] }, 0.5);
  b.paint(f.counter).slab(wide + 0.08, 0.045, deep + 0.06, 0.03, { at: [0, WORK, pz] }, 0.008);
  const y = WORK + 0.046;
  const plates = min(6, floor(wide / 0.42));
  for (let i = 0; i < plates; i++) {
    const px = -wide / 2 + (wide * (i + 0.5)) / plates;
    if (random() < 0.3) {
      b.paint(CHINA);
      for (let k = 0; k < 7; k++) b.lathe([[0.06, 0], [0.105, 0.014], [0.098, 0.017], [0, 0.006]], 16, { at: [px, y + k * 0.013, pz] });
    } else meal(b, px, y, pz, floor(random() * 15));
  }
  if (low) return;
  b.paint(METAL);
  for (const k of [-1, 1]) b.tube([[(k * wide) / 2.1, y, pz], [(k * wide) / 2.1, 1.72, pz]], 0.014, 6);
  b.tube([[-wide / 2.1, 1.72, pz], [wide / 2.1, 1.72, pz]], 0.014, 6);
  const n = max(2, round(wide / 0.8));
  for (let i = 0; i < n; i++) {
    const px = -wide / 2.1 + (wide / 1.05) * ((i + 0.5) / n);
    b.paint(METAL).cyl(0.004, 0.004, 0.2, 4, { at: [px, 1.52, pz] }, 0.001);
    b.paint(BRASS).lathe([[0.085, 0], [0.09, 0.004], [0.03, 0.09], [0.012, 0.105], [0, 0.105]], 16, { at: [px, 1.44, pz] });
    b.paint({ tint: '#ffe6bd', glow: 0.7 }).ball(0.032, 8, { at: [px, 1.452, pz] });
    lamps.push([...place(b, [px, 1.42, pz]), 0.3] as Lamp);
  }
}

/** A board with a knife and vegetables. */
function prep(b: MeshBuilder, x: number, space: number, z: number, f: Finish) {
  const y = WORK + 0.018;
  const w = min(0.36, space * 0.7);
  b.paint(f.wood).slab(w, 0.022, 0.24, 0.03, { at: [x, y, z + 0.03] }, 0.005);
  for (const [k, tint] of [[-0.3, '#cf4a34'], [-0.06, '#6f9a45'], [0.2, '#e0a23c']] as const) b.paint({ tint, gloss: 0.3 }).ball(0.034, 9, { at: [x + k * w, y + 0.052, z + 0.03 + k * 0.1] });
  b.paint(STEEL).box(0.13, 0.003, 0.02, 0, { at: [x + 0.02, y + 0.025, z + 0.11], turn: [0, 0.3, 0] });
  b.paint(METAL).box(0.07, 0.012, 0.018, 0.004, { at: [x - 0.075, y + 0.029, z + 0.14], turn: [0, 0.3, 0] });
}

/** A flight up to the next storey, or the stairwell when there is none above. */
export function stairs(b: MeshBuilder, w: number, d: number, f: Finish, height: number, hasAbove: boolean) {
  const along = d >= w;
  const run = max(w, d);
  const wide = min(w, d);
  if (!along) b.frame = b.frame.clone().multiply(new THREE.Matrix4().makeRotationY(PI / 2));
  const post = (x: number, y: number, z: number, h: number) => b.paint(METAL).cyl(0.011, 0.011, h, 6, { at: [x, y, z] }, 0.002);
  if (hasAbove) {
    const rise = height + 0.3;
    const n = max(6, round(rise / 0.19));
    const step = run / n;
    for (let i = 0; i < n; i++) {
      const top = ((i + 1) * rise) / n;
      const z = run / 2 - step * (i + 0.5);
      b.paint(f.wood).box(wide, 0.045, step + 0.03, 0.008, { at: [0, top - 0.022, z] }, 0.5);
      b.paint(WHITE).box(wide - 0.06, rise / n, 0.02, 0.002, { at: [0, top - rise / n / 2 - 0.02, z + step / 2 - 0.012] });
      if (i % 2 === 0) post(wide / 2 - 0.04, top, z, 0.78);
    }
    // Stringers: white boards that follow the flight.
    for (const s of [-1, 1]) {
      const x = s * (wide / 2 - 0.012);
      b.paint(WHITE).sheet(n, 1, (u, v) => [x, u * rise - 0.26 + 0.29 * v, run / 2 - u * run], {}, true);
      b.sheet(n, 1, (u, v) => [x + (v - 0.5) * 0.024, u * rise + 0.03, run / 2 - u * run], {}, true);
    }
    b.paint(f.wood).tube([[wide / 2 - 0.04, 0.78 + rise / n, run / 2 - step / 2], [wide / 2 - 0.04, 0.78 + rise, -run / 2 + step / 2]], 0.024, 8);
    return;
  }
  b.paint({ tint: '#5a4f47' }).box(wide - 0.08, 0.006, run - 0.08, 0, { at: [0, 0.004, 0] }, 0.4);
  // The first steps down can be seen in the opening.
  for (let i = 0; i < 4; i++) b.paint({ tint: ['#b8936a', '#94765a', '#73604f', '#62554b'][i], surface: 'wood' }).box(wide - 0.1, 0.004, run / 7, 0, { at: [0, 0.0095, -run / 2 + (run * (i + 0.6)) / 7] });
  const bars = round(run / 0.16);
  for (let i = 0; i <= bars; i++) for (const s of [-1, 1]) post((s * wide) / 2, 0, -run / 2 + (run * i) / bars, 0.78);
  const across = max(2, round(wide / 0.16));
  for (let i = 1; i < across; i++) post(-wide / 2 + (wide * i) / across, 0, run / 2, 0.78);
  b.paint(f.wood);
  for (const s of [-1, 1]) b.box(0.045, 0.035, run + 0.045, 0.01, { at: [(s * wide) / 2, 0.79, 0] }, 0.6);
  b.box(wide, 0.035, 0.045, 0.01, { at: [0, 0.79, run / 2] });
}

export function lift(b: MeshBuilder, w: number, d: number, height: number) {
  const h = min(2.2, height);
  b.paint({ tint: '#ebe7e0' }).box(w, h, d, 0.02, { at: [0, h / 2, 0] }, 0.4);
  const door = h * 0.84;
  b.paint(METAL).box(w * 0.8, door + 0.04, 0.02, 0.004, { at: [0, door / 2 + 0.02, d / 2] });
  b.paint({ tint: '#cfd1d0', gloss: 0.6 });
  for (const s of [-1, 1]) b.box(w * 0.37, door, 0.02, 0.003, { at: [s * w * 0.188, door / 2, d / 2 + 0.008] }, 0.5);
  b.paint(METAL).box(0.05, 0.13, 0.014, 0.004, { at: [w * 0.45, 1.0, d / 2 + 0.006] });
  b.paint({ tint: '#ffb469', glow: 1 }).ball(0.012, 8, { at: [w * 0.45, 1.02, d / 2 + 0.014] });
}

export function column(b: MeshBuilder, w: number, d: number, height: number, tint = '#f1ede6') {
  b.paint({ tint }).box(w, height, d, 0.015, { at: [0, height / 2, 0] }, 0.35);
  b.paint(WHITE).box(w + 0.05, 0.1, d + 0.05, 0.01, { at: [0, 0.05, 0] });
}

/** A plain piece of furniture the plan calls "rect": a sideboard. */
export function sideboard(b: MeshBuilder, w: number, d: number, f: Finish, tint = '#efebe4') {
  const h = 0.74;
  b.paint(METAL).box(w - 0.06, 0.07, d - 0.06, 0.004, { at: [0, 0.04, 0] });
  b.paint({ tint }).box(w, h - 0.09, d, 0.012, { at: [0, 0.07 + (h - 0.09) / 2, 0] }, 0.4);
  b.paint(f.wood).slab(w + 0.03, 0.035, d + 0.03, 0.02, { at: [0, h, 0] }, 0.006);
}

/** Along the edge of a garden: a planter with a row of bushes. */
export function hedge(b: MeshBuilder, w: WallShape, boxes: LocalBox[], f: Finish, random: () => number) {
  b.frame = new THREE.Matrix4().makeRotationY(-w.angle).setPosition(w.cx, 0, w.cy);
  const green = [0, 1, 2].map((k) => once(`bush ${k}`, () => bush(0.3, 40 + k * 5)));
  const wide = max(0.26, w.thickness + 0.1);
  for (const s of boxes) {
    b.paint(f.wood);
    for (const y of [0.09, 0.2, 0.31]) b.box(s.length, 0.1, wide, 0.01, { at: [s.center, y, 0] }, 0.5);
    b.paint({ tint: '#4f3a2c' }).box(s.length - 0.06, 0.02, wide - 0.05, 0, { at: [s.center, 0.36, 0] });
    const n = max(1, round(s.length / 0.33));
    for (let i = 0; i < n; i++) {
      b.put(green[floor(random() * 3)], { at: [s.center - s.length / 2 + (s.length * (i + 0.5)) / n, 0.3, (random() - 0.5) * 0.05], turn: [0, random() * 6, 0], scale: [0.68 + random() * 0.1, 0.68 + random() * 0.16, 0.6] });
    }
  }
}

/** Posts along the long sides of a garden and strings of bulbs between them. */
export function garland(b: MeshBuilder, width: number, depth: number, lamps: Lamp[]) {
  b.frame = new THREE.Matrix4();
  const long = width >= depth;
  const [a, c] = long ? [width, depth] : [depth, width];
  const n = max(1, round(a / 4.5));
  const at = (along: number, across: number): [number, number] => (long ? [along, across] : [across, along]);
  const posts = Array.from({ length: n + 1 }, (_, i) => [0.1, c - 0.1].map((q) => at(0.1 + ((a - 0.2) * i) / n, q)));
  const top = 2.45;
  for (const [x, z] of posts.flat()) {
    b.paint(METAL).cyl(0.018, 0.024, top, 8, { at: [x, 0, z] });
    b.cyl(0.06, 0.07, 0.03, 12, { at: [x, 0, z] });
  }
  const string = (from: [number, number], to: [number, number]) => {
    const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
    const count = max(4, round(length / 0.55));
    const on = (k: number): Vec3 => [from[0] + (to[0] - from[0]) * k, top - 0.03 - sin(k * PI) * length * 0.075, from[1] + (to[1] - from[1]) * k];
    b.paint(METAL).tube(Array.from({ length: count + 1 }, (_, i) => on(i / count)), 0.005, 4);
    for (let i = 1; i < count; i++) {
      const [x, y, z] = on(i / count);
      b.paint({ tint: '#fff1d2', glow: 0.75 }).ball(0.036, 6, { at: [x, y - 0.045, z] });
    }
    // Every few bulbs one stands for its neighbours too.
    const pools = max(1, round(length / 2.6));
    for (let i = 0; i < pools; i++) {
      const [x, y, z] = on(min(count - 1, max(1, round(((i + 0.5) * count) / pools))) / count);
      lamps.push([x, y - 0.045, z, 0.7]);
    }
  };
  for (let i = 0; i <= n; i++) {
    string(posts[i][0], posts[i][1]);
    if (i < n) string(posts[i][i % 2], posts[i + 1][(i + 1) % 2]);
  }
}

/** Two boards with bottles and glasses on the wall behind a bar. */
export function backbar(b: MeshBuilder, w: RaisedWall, middle: number, length: number, f: Finish, random: () => number) {
  b.frame = w.frame;
  b.wall = w.id;
  const z = w.inner * (w.shape.thickness / 2 + 0.11);
  for (const [k, y] of [1.32, 1.72].entries()) {
    const long = length * (k ? 0.8 : 1);
    b.paint(f.wood).box(long, 0.04, 0.21, 0.007, { at: [middle, y, z] }, 0.35);
    b.paint(METAL);
    for (const s of [-1, 1]) b.box(0.018, 0.12, 0.18, 0.003, { at: [middle + s * (long / 2 - 0.16), y - 0.075, z] });
    let x = middle - long / 2 + 0.09;
    const end = middle + long / 2 - 0.09;
    while (x < end) {
      const what = random();
      if (what < 0.62) {
        bottle(b, x, y + 0.02, z, random);
        x += 0.088;
      } else if (what < 0.9 || k === 0) {
        b.paint(CHINA);
        for (let i = 0; i < 2; i++) b.lathe([[0, 0], [0.026, 0], [0.034, 0.075], [0.03, 0.075], [0.022, 0.01], [0, 0.01]], 9, { at: [x + i * 0.08, y + 0.02, z] });
        x += 0.17;
      } else {
        const h = pot(b, 'white', 0.06, 0.1, { at: [x + 0.04, y + 0.02, z] });
        b.put(vine(), { at: [x + 0.04, y + 0.02 + h, z], turn: [0, w.inner > 0 ? 0 : PI, 0], scale: 0.6 });
        x += 0.24;
      }
    }
  }
  b.wall = 0;
}

/** Colour somebody chose for an element, if it is one. */
export const fillOf = (e: FloorElement): string | undefined => (typeof e.style?.fill === 'string' && /^#[0-9a-f]{6}$/i.test(e.style.fill) ? e.style.fill : undefined);
