import * as THREE from 'three';
import type { FloorElement } from '../../../../types';
import { flutes } from './bar';
import { plate } from './food';
import type { Lamp } from './light';
import { BRASS, CHINA, METAL, STEEL, TRIM, WHITE, type Finish } from './furnish';
import { once, type MeshBuilder, type Paint, type Vec3 } from './mesh';
import { bush } from './plants';
import { layTop, type SheetBuilder } from './sheets';
import type { RaisedWall } from './walls';

/** What is built in: kitchen, stairs, lift, columns, and all around a terrace. */

const { sin, cos, PI, abs, floor, max, min, round } = Math;
const STONE: Paint = { tint: '#e4dcd1', gloss: 0.5 };
const WORK = 0.82;
const FOOD = ['#c96a35', '#7f9e4c', '#d9a05a', '#a8452f', '#e2b84d'];

const place = (b: MeshBuilder, at: Vec3): Vec3 => new THREE.Vector3(...at).applyMatrix4(b.frame).toArray() as Vec3;

/** Back line, stoves, hood, oven, and the pass towards the room (+z). */
export function kitchen(b: MeshBuilder, flats: SheetBuilder, w: number, d: number, f: Finish, steam: Vec3[], lamps: Lamp[], random: () => number, low: boolean) {
  b.paint({ tint: '#d9d2c7', surface: 'glazed', gloss: 0.3 }).box(w, 0.012, d, 0.003, { at: [0, 0.006, 0] }, 0.35);
  const back = min(0.62, d * 0.45);
  const z = -d / 2 + back / 2;
  let x = -w / 2;
  const room = () => w / 2 - x;

  const unit = (width: number, drawers: number, top = STONE) => {
    const mid = x + width / 2;
    b.paint(METAL).box(width - 0.02, 0.07, back - 0.08, 0.004, { at: [mid, 0.045, z - 0.02] });
    b.paint(f.front).box(width - 0.012, WORK - 0.12, back - 0.03, 0.008, { at: [mid, 0.08 + (WORK - 0.12) / 2, z - 0.01] }, 0.4);
    const n = max(1, round(width / 0.46));
    for (let i = 0; i < n; i++) {
      const cx = x + (width * (i + 0.5)) / n;
      const wide = width / n - 0.016;
      for (let k = 0; k < drawers; k++) {
        const h = (WORK - 0.14) / drawers;
        b.paint(f.front).box(wide, h - 0.014, 0.02, 0.005, { at: [cx, 0.09 + h * (k + 0.5), z + back / 2 - 0.018] });
        b.paint(BRASS).box(min(0.16, wide * 0.5), 0.012, 0.018, 0.005, { at: [cx, 0.09 + h * (k + 1) - 0.05, z + back / 2] });
      }
    }
    b.paint(top).box(width, 0.035, back + 0.02, 0.008, { at: [mid, WORK, z + 0.005] }, 0.3);
  };

  // Fridge.
  if (w > 2.6 && !low) {
    const h = 1.66;
    b.paint({ ...STEEL, gloss: 0.6 }).slab(0.72, h, back - 0.02, 0.05, { at: [x + 0.37, 0.03, z] }, 0.02);
    b.paint(METAL).box(0.68, 0.05, back - 0.1, 0.004, { at: [x + 0.37, 0.025, z] });
    b.paint({ tint: '#a9adad' }).box(0.006, h - 0.1, 0.006, 0, { at: [x + 0.37, h / 2 + 0.03, z + back / 2 - 0.009] });
    b.paint(METAL);
    for (const k of [-0.045, 0.045]) b.tube([[x + 0.37 + k, 0.62, z + back / 2 + 0.02], [x + 0.37 + k, 1.18, z + back / 2 + 0.02]], 0.01, 6);
    x += 0.76;
  }
  // Tiles and a board with dishes above the worktop.
  const wall = x;
  if (!low) {
    b.paint({ tint: '#d9d2c7', surface: 'glazed', gloss: 0.6 }).box(w / 2 - wall, 0.78, 0.03, 0.004, { at: [(wall + w / 2) / 2, WORK + 0.4, -d / 2 + 0.015] }, 0.3);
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
  b.paint({ ...STEEL, gloss: 0.6 }).box(stove - 0.012, WORK - 0.06, back - 0.02, 0.01, { at: [x + stove / 2, WORK / 2 + 0.02, z] }, 0.4);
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
    b.paint({ ...STEEL, gloss: 0.6 });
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
    fire(b, cx, 0.79, cz + r * 0.985, arch);
    for (let i = 0; i <= 8; i++) {
      const a = (PI * i) / 8;
      b.paint({ tint: i % 2 ? '#b5654a' : '#a4573f' }).box(0.11, 0.1, 0.09, 0.012, { at: [cx + cos(a) * arch * 1.14, 0.8 + sin(a) * arch * 1.06, cz + r * 0.95], turn: [0, 0, a] });
    }
    b.paint({ tint: '#d9d2c6' }).box(arch * 2.6, 0.04, 0.2, 0.01, { at: [cx, 0.77, cz + r + 0.02] });
    if (!low) b.paint({ tint: '#e4ded3' }).cyl(0.09, 0.1, 1.0, 14, { at: [cx, 0.78 + r * 0.8, cz - r * 0.2] });
    lamps.push({ at: place(b, [cx, 0.95, cz + r + 0.25]), day: 0.12, evening: 0.45 });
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
  b.paint(f.front).box(wide, WORK - 0.1, deep - 0.05, 0.006, { at: [0, 0.08 + (WORK - 0.1) / 2, pz - 0.025] }, 0.4);
  flutes(b, wide, 0.09, WORK - 0.02, d / 2 - 0.05);
  b.paint(f.wood).box(wide + 0.08, 0.042, deep + 0.06, 0.008, { at: [0, WORK + 0.021, pz] }, 0.8);
  layTop(flats, wide + 0.08, deep + 0.06, WORK + 0.0425, f.wood, { z: pz, bevel: 0.008 });
  const y = WORK + 0.043;
  const plates = min(6, floor(wide / 0.42));
  for (let i = 0; i < plates; i++) {
    const px = -wide / 2 + (wide * (i + 0.5)) / plates;
    if (random() < 0.3) {
      b.paint(CHINA);
      for (let k = 0; k < 7; k++) b.lathe([[0.06, 0], [0.105, 0.014], [0.098, 0.017], [0, 0.006]], 16, { at: [px, y + k * 0.013, pz] });
    } else b.put(plate(i + floor(random() * 4)), { at: [px, y, pz], turn: [0, random() * 6, 0] });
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
    lamps.push({ at: place(b, [px, 1.42, pz]), day: 0.06, evening: 0.4 });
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
    const BOARD = 0.026;
    const inner = wide - 2 * BOARD;
    for (let i = 0; i < n; i++) {
      const top = ((i + 1) * rise) / n;
      const z = run / 2 - step * (i + 0.5);
      b.paint(f.wood).box(inner, 0.045, step + 0.03, 0.008, { at: [0, top - 0.022, z] }, 0.5);
      b.paint(WHITE).box(inner, rise / n, 0.02, 0.002, { at: [0, top - rise / n / 2 - 0.02, z + step / 2 - 0.012] });
      if (i % 2 === 0) post(wide / 2 - 0.045, top, z, 0.78);
    }
    // Stringers: white boards that follow the flight and hold the steps between them.
    b.paint(WHITE);
    for (const s of [-1, 1]) {
      const [x, y] = [(k: number) => s * (wide / 2 - k * BOARD), (u: number) => u * rise + 0.03];
      for (const k of [0, 1]) b.sheet(n, 1, (u, v) => [x(k), y(u) - 0.29 * (1 - v), run / 2 - u * run], {}, true);
      b.sheet(n, 1, (u, v) => [x(v), y(u), run / 2 - u * run], {}, true);
    }
    b.paint(f.wood).tube([[wide / 2 - 0.045, 0.78 + rise / n, run / 2 - step / 2], [wide / 2 - 0.045, 0.78 + rise, -run / 2 + step / 2]], 0.024, 8);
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
  b.paint(WHITE).box(w, h, d, 0.012, { at: [0, h / 2, 0] }, 0.4);
  const door = h * 0.84;
  b.paint(METAL).box(w * 0.8, door + 0.04, 0.02, 0.004, { at: [0, door / 2 + 0.02, d / 2] });
  b.paint({ tint: '#cfd1d0', gloss: 0.6 });
  for (const s of [-1, 1]) b.box(w * 0.37, door, 0.02, 0.003, { at: [s * w * 0.188, door / 2, d / 2 + 0.008] }, 0.5);
  b.paint(METAL).box(0.05, 0.13, 0.014, 0.004, { at: [w * 0.45, 1.0, d / 2 + 0.006] });
  b.paint({ tint: '#ffb469', glow: 1 }).ball(0.012, 8, { at: [w * 0.45, 1.02, d / 2 + 0.014] });
}

export function column(b: MeshBuilder, w: number, d: number, height: number, tint = WHITE.tint) {
  b.paint({ tint }).box(w, height, d, 0.015, { at: [0, height / 2, 0] }, 0.35);
  b.paint(TRIM).box(w + 0.04, 0.09, d + 0.04, 0.008, { at: [0, 0.045, 0] });
}

const [DEEP, EMBER, FLAME, HOT] = ['#1f0f0b', '#b8431a', '#ff9238', '#ffe3a0'].map((c) => new THREE.Color(c).toArray() as Vec3);
const blend = (a: Vec3, c: Vec3, k: number) => a.map((v, i) => v + (c[i] - v) * min(1, max(0, k))) as Vec3;
/** The mouth of an oven, `r` wide to both sides: embers that glow into the dark, and three flames. */
function fire(b: MeshBuilder, x: number, y: number, z: number, r: number) {
  b.paint({ tint: '#ffffff', glow: 1 });
  b.sheet(12, 4, (u, v) => [x + cos(u * PI) * r * (1 - v), y + sin(u * PI) * r * 0.92 * (1 - v), z], {}, false, (_, v) => (v < 0.5 ? blend(DEEP, EMBER, v * 1.1) : blend(EMBER, FLAME, v * 1.6 - 0.85)));
  for (const [at, tall, wide, lean] of [[-0.3, 0.42, 0.3, 0.05], [0.26, 0.5, 0.32, -0.04], [0, 0.66, 0.4, 0.06]]) {
    b.sheet(2, 5, (u, v) => {
      const half = wide * r * 0.5 * Math.sqrt(sin(PI * min(1, v * 0.8 + 0.2))) * (1 - v * v) ** 0.7;
      return [x + (at + lean * sin(v * 5)) * r + (u * 2 - 1) * half, y + 0.012 + v * tall * r, z + 0.004 + tall * 0.006];
    }, {}, false, (u, v) => blend(HOT, FLAME, v * 1.15 + abs(u - 0.5) * 0.9));
  }
  b.paint({ tint: '#4a2f22' });
  const log = r * 1.1;
  b.cyl(0.026, 0.026, log, 7, { at: [x + log / 2, y + 0.027, z + 0.035], turn: [0, 0, PI / 2] });
  b.cyl(0.023, 0.026, log * 0.8, 7, { at: [x + log * 0.36, y + 0.055, z + 0.02], turn: [0, 0, PI / 2 - 0.16] });
}

/** A plain piece of furniture the plan calls "rect": a sideboard. */
export function sideboard(b: MeshBuilder, flats: SheetBuilder, w: number, d: number, f: Finish, tint = f.front.tint) {
  const h = 0.74;
  b.paint(METAL).box(w - 0.06, 0.07, d - 0.06, 0.004, { at: [0, 0.04, 0] });
  b.paint({ ...f.front, tint }).box(w, h - 0.08, d, 0.008, { at: [0, 0.07 + (h - 0.08) / 2, 0] }, 0.4);
  b.paint(f.wood).box(w + 0.03, 0.035, d + 0.03, 0.007, { at: [0, h + 0.0075, 0] }, 0.8);
  layTop(flats, w + 0.03, d + 0.03, h + 0.0255, f.wood);
}

/**
 * All around a terrace: caps of oak on its low walls, planters behind them and
 * bulbs on a string above. It comes and goes with its wall.
 */
export function terrace(b: MeshBuilder, walls: RaisedWall[], f: Finish, lamps: Lamp[], random: () => number, green: () => void, lights: () => void) {
  const leaves = [0, 1, 2].map((k) => once(`bush ${k}`, () => bush(k)));
  for (const w of walls) {
    const { length, thickness, doors } = w.shape;
    // Stretches without a way through, along its face.
    let runs: [number, number][] = [[-length / 2, length / 2]];
    for (const o of doors) {
      const at = o.center * w.inner;
      runs = runs.flatMap((r): [number, number][] => [[r[0], min(r[1], at - o.length / 2)], [max(r[0], at + o.length / 2), r[1]]]).filter((r) => r[1] - r[0] > 0.2);
    }
    const own = (make: () => void) => {
      make();
      if (!b.wall) b.wall = w.id;
      b.frame = w.face;
    };
    if (w.height < 1.3) {
      own(() => undefined);
      for (const [x0, x1] of runs) b.paint(f.wood).box(x1 - x0, 0.032, thickness + 0.05, 0.008, { at: [(x0 + x1) / 2, w.height + 0.016, -thickness / 2] }, 0.8);
    }
    own(green);
    for (const [x0, x1] of runs) {
      const n = floor((x1 - x0 - 0.5) / 1.35);
      for (let i = 0; i < n; i++) {
        const x = (x0 + x1) / 2 + (i - (n - 1) / 2) * min(1.75, (x1 - x0 - 0.4) / n);
        b.paint(f.dark).box(1.35, 0.3, 0.25, 0.008, { at: [x, 0.15, 0.145] }, 0.5);
        b.paint({ tint: '#3a2a20' }).face([[x - 0.65, 0.302, 0.25], [x + 0.65, 0.302, 0.25], [x + 0.65, 0.302, 0.04], [x - 0.65, 0.302, 0.04]], [0, 1, 0], [[0, 0], [1, 0], [1, 1], [0, 1]]);
        for (let k = 0; k < 5; k++) b.put(leaves[(i + k) % 3], { at: [x - 0.52 + k * 0.26, 0.215, 0.145 + (random() - 0.5) * 0.03], turn: [0, random() * 6, 0], scale: 1.18 + random() * 0.14 });
      }
    }
    own(lights);
    garland(b, -length / 2 + thickness / 2, length / 2 - thickness / 2, -thickness / 2, w.face, lamps);
    b.wall = 0;
  }
}

/** Slim posts along a wall and a string of bulbs from one to the next. */
function garland(b: MeshBuilder, x0: number, x1: number, z: number, face: THREE.Matrix4, lamps: Lamp[]) {
  const n = max(1, round((x1 - x0) / 3.2));
  const top = 2.32;
  for (let i = 0; i <= n; i++) {
    const x = x0 + ((x1 - x0) * i) / n;
    b.paint({ tint: '#a97b51', surface: 'wood', gloss: 0.3 }).cyl(0.016, 0.018, top, 8, { at: [x, 0, z] }, 0.003);
    if (!i) continue;
    const from = x0 + ((x1 - x0) * (i - 1)) / n;
    const count = max(4, round((x - from) / 0.42));
    const on = (k: number): Vec3 => [from + (x - from) * k, top - 0.02 - sin(k * PI) * (x - from) * 0.08, z];
    const under = ([px, py, pz]: Vec3): Vec3 => new THREE.Vector3(px, py - 0.055, pz).applyMatrix4(face).toArray();
    b.paint(METAL).tube(Array.from({ length: count + 1 }, (_, j) => on(j / count)), 0.0045, 3);
    // Every few bulbs give their light as one.
    const pools: Vec3[][] = Array.from({ length: max(1, round((x - from) / 1.7)) }, () => []);
    for (let j = 1; j < count; j++) {
      const [bx, by, bz] = on(j / count);
      b.paint(METAL).cyl(0.009, 0.009, 0.03, 5, { at: [bx, by - 0.03, bz] }, 0);
      b.paint({ tint: '#ffcf96', glow: 0.75 }).ball(0.03, 7, { at: [bx, by - 0.055, bz] });
      pools[floor((j / count) * pools.length)].push(under([bx, by, bz]));
    }
    pools.forEach((bulbs, j) => lamps.push({ at: under(on((j + 0.5) / pools.length)), bulbs, day: 0, evening: 1.05, wall: b.wall }));
  }
}

/** Colour somebody chose for an element, if it is one. */
export const fillOf = (e: FloorElement): string | undefined => (typeof e.style?.fill === 'string' && /^#[0-9a-f]{6}$/i.test(e.style.fill) ? e.style.fill : undefined);
