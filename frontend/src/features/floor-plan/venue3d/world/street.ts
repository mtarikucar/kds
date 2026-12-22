import * as THREE from 'three';
import { randomFrom } from '../../surfacePaint';
import type { Lamp } from './light';
import type { FloorLook, Tile } from './material';
import { BRASS, CHINA, METAL, WHITE, once, type Finish } from './furnish';
import { MeshBuilder, UNDER, rounded, type Paint, type Placing, type Prefab, type Vec3 } from './mesh';
import { bush, pot, streetTree } from './plants';

/**
 * The piece of street the venue stands on, cut out of the town like the room
 * is cut out of its house: pavement all around, a road in front with a strip
 * of green behind it. Everything here only makes company for the picture.
 */

const { PI, max, min, round, floor } = Math;

/** Heights; the floors of the ground storey are at 0. */
export const PAVEMENT = -0.1;
export const ROAD = -0.21;
const DEEP = -0.62;
const SIDE = 1.7;
const BACK = 1.4;
const FRONT = 2.5;
const WIDE = 3.9;
const GREEN = 1.25;

export interface Rect {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

export interface Island {
  body: Prefab;
  tiles: Tile[];
  lamps: Lamp[];
  /** Outer edge. */
  edge: Rect;
  /** Middle of the lanes to the right (+x) and to the left. */
  lanes: [number, number];
  /** Where people walk along the pavement, to the right and to the left. */
  paths: [number, number];
  steam: Vec3[];
  /** Where the simit seller stands, and which way they look. */
  seller: [x: number, z: number, heading: number] | null;
}

const PAVING: FloorLook = { surface: 'paving', covers: 2.1, turn: 0, tint: '#d9d2c6' };
const TAR: FloorLook = { surface: 'asphalt', covers: 1.7, turn: 0, tint: '#8f8d8c' };
const LAWN: FloorLook = { surface: 'grass', covers: 1.9, turn: 0.3, tint: '#8fae62' };
const LINE: FloorLook = { surface: 'plaster', covers: 2.4, turn: 0, tint: '#f1eee7' };
const CUT: Paint = { tint: '#efeae1' };
const KERB: Paint = { tint: '#e4ded3' };

/** `doors`: where the way in is, along the front (metres). */
export function buildIsland(foot: Rect, doors: number[], f: Finish): Island {
  const random = randomFrom(29);
  const b = new MeshBuilder();
  const edge: Rect = { x0: foot.x0 - SIDE, z0: foot.z0 - BACK, x1: foot.x1 + SIDE, z1: foot.z1 + FRONT + WIDE + GREEN };
  const width = edge.x1 - edge.x0;
  const mid = (edge.x0 + edge.x1) / 2;
  const kerb = foot.z1 + FRONT;
  const far = kerb + WIDE;
  const lamps: Lamp[] = [];
  const steam: Vec3[] = [];

  // The ground itself, white where it is cut.
  b.sway = UNDER;
  const block = (z0: number, z1: number, top: number) =>
    b.paint(CUT).box(width, top - DEEP, z1 - z0, 0.02, { at: [mid, (top + DEEP) / 2, (z0 + z1) / 2] }, 1.2);
  block(edge.z0, kerb, PAVEMENT - 0.004);
  block(kerb, far, ROAD - 0.004);
  block(far, edge.z1, PAVEMENT - 0.004);
  b.sway = 0;
  // Kerbs, stone by stone, and the frame around the whole.
  const stones = (z: number) => {
    const n = round(width / 0.95);
    for (let i = 0; i < n; i++) b.paint(KERB).box(width / n - 0.012, 0.14, 0.17, 0.018, { at: [edge.x0 + (width * (i + 0.5)) / n, PAVEMENT - 0.055, z] });
  };
  stones(kerb - 0.085);
  stones(far + 0.085);

  const inner = { x: edge.x0 + 0.02, width: width - 0.04 };
  const tiles: Tile[] = [
    { ...inner, z: edge.z0 + 0.02, depth: kerb - edge.z0 - 0.19, y: PAVEMENT, look: PAVING },
    { ...inner, z: kerb, depth: WIDE, y: ROAD, look: TAR },
    { ...inner, z: far + 0.17, depth: GREEN - 0.19, y: PAVEMENT, look: LAWN },
  ];
  // Dashes down the middle, a zebra in front of the door.
  const door = doors.length ? doors.reduce((a, c) => a + c, 0) / doors.length : mid;
  const cross = min(edge.x1 - 2.4, max(edge.x0 + 2.4, door));
  const lift = ROAD + 0.004;
  for (let x = edge.x0 + 0.5; x < edge.x1 - 0.9; x += 1.7) {
    if (Math.abs(x + 0.45 - cross) > 2) tiles.push({ x, z: kerb + WIDE / 2 - 0.05, width: 0.9, depth: 0.1, y: lift, look: LINE });
  }
  for (let i = 0; i < 7; i++) tiles.push({ x: cross - 1.24 + i * 0.375, z: kerb + 0.3, width: 0.215, depth: WIDE - 0.6, y: lift, look: LINE });

  // Green: a row of trees between the road and the viewer, low and loose, and two behind the house.
  const trees = [1, 2, 3].map((k) => once(`street tree ${k}`, () => streetTree(2.5 + k * 0.12, 0.78 + k * 0.05, k)));
  const tree = (x: number, z: number, size: number, y = PAVEMENT) => b.put(trees[floor(random() * 3)], { at: [x, y, z], turn: [0, random() * 6, 0], scale: size });
  const pit = (x: number, z: number) => {
    b.paint(KERB);
    for (const s of [-1, 1]) {
      b.box(0.86, 0.06, 0.07, 0.01, { at: [x, PAVEMENT + 0.015, z + s * 0.4] });
      b.box(0.07, 0.06, 0.74, 0.01, { at: [x + s * 0.4, PAVEMENT + 0.015, z] });
    }
    b.paint({ tint: '#5a4433' }).box(0.74, 0.03, 0.74, 0, { at: [x, PAVEMENT + 0.008, z] });
  };
  const row = max(2, round(width / 6.2));
  for (let i = 0; i < row; i++) {
    const x = edge.x0 + (width * (i + 0.5)) / row + (random() - 0.5) * 1.2;
    if (Math.abs(x - cross) > 1.5) tree(x, far + 0.95, 0.72 + random() * 0.16);
  }
  const shrubs = [0, 1, 2].map((k) => once(`bush ${k}`, () => bush(0.3, 40 + k * 5)));
  for (let x = edge.x0 + 0.5; x < edge.x1 - 0.3; x += 0.75 + random() * 1.1) {
    if (random() < 0.62) b.put(shrubs[floor(random() * 3)], { at: [x, PAVEMENT - 0.03, far + (random() < 0.5 ? 0.45 : 1.35)], turn: [0, random() * 6, 0], scale: 0.7 + random() * 0.5 });
  }
  for (const [x, z] of [[edge.x0 + 0.85, foot.z0 - 0.5], [edge.x1 - 0.85, foot.z0 - 0.55], [edge.x0 + 0.85, foot.z0 + (foot.z1 - foot.z0) * 0.62], [edge.x1 - 0.85, foot.z0 + (foot.z1 - foot.z0) * 0.5]]) {
    pit(x, z);
    tree(x, z, 0.92 + random() * 0.14);
  }

  // Along the kerb: lamps, and what people leave on a pavement.
  const posts = max(2, round(width / 7.5));
  for (let i = 0; i < posts; i++) {
    let x = edge.x0 + (width * (i + 0.5)) / posts;
    if (Math.abs(x - cross) < 1.6) x = cross + (x < cross ? -1.7 : 1.7);
    lampPost(b, x, PAVEMENT, kerb - 0.42);
    lamps.push([x, 2.45, kerb - 0.42, 1.5]);
  }
  bench(b, edge.x0 + 1.9, PAVEMENT, kerb - 0.55, PI, f);
  bench(b, min(edge.x1 - 1.6, cross + 3.4), PAVEMENT, far + 0.75, PI, f);
  let seller: Island['seller'] = null;
  if (width > 13) {
    cart(b, edge.x1 - 1.9, PAVEMENT, kerb - 0.62);
    seller = [edge.x1 - 0.95, kerb - 0.66, -PI / 2 - 0.35];
  }
  bin(b, edge.x0 + 3.1, PAVEMENT, kerb - 0.45);

  for (const x of doors) {
    // Flower pots on both sides of the way in, the menu on a stand.
    for (const s of [-1, 1]) {
      const at: Vec3 = [x + s * 0.92, PAVEMENT, foot.z1 + 0.3];
      const h = pot(b, 'black', 0.2, 0.34, { at });
      b.put(shrubs[s > 0 ? 0 : 1], { at: [at[0], at[1] + h - 0.06, at[2]], turn: [0, x + s, 0], scale: 0.86 });
    }
    menuStand(b, x + 1.55, PAVEMENT, foot.z1 + 0.62, f);
  }
  return {
    body: b.take(), tiles, lamps, edge, steam, seller,
    lanes: [far - WIDE * 0.25, kerb + WIDE * 0.25],
    paths: [foot.z1 + 1.72, foot.z1 + 1.12],
  };
}

function lampPost(b: MeshBuilder, x: number, y: number, z: number) {
  b.paint(METAL).lathe([[0, 0], [0.1, 0], [0.1, 0.05], [0.065, 0.1], [0.055, 0.34], [0.034, 0.42], [0.026, 2.36], [0.05, 2.4], [0.055, 2.43], [0, 2.43]], 12, { at: [x, y, z] });
  b.paint({ tint: '#fff6e6', gloss: 0.4, glow: 0.35 }).ball(0.13, 14, { at: [x, y + 2.54, z] });
  b.paint(METAL).lathe([[0.075, 0], [0.05, 0.05], [0, 0.06]], 12, { at: [x, y + 2.635, z] });
}

/** `turn`: which way it looks; 0 is towards the viewer. */
function bench(b: MeshBuilder, x: number, y: number, z: number, turn: number, f: Finish) {
  const before = b.frame;
  b.frame = new THREE.Matrix4().makeRotationY(turn).setPosition(x, y, z);
  b.paint(METAL);
  for (const s of [-0.5, 0.5]) {
    b.box(0.045, 0.36, 0.34, 0.008, { at: [s, 0.18, 0] });
    b.box(0.045, 0.36, 0.04, 0.008, { at: [s, 0.5, -0.17], turn: [-0.16, 0, 0] });
  }
  b.paint(f.wood);
  for (const k of [-0.12, 0, 0.12]) b.box(1.3, 0.035, 0.1, 0.01, { at: [0, 0.38, k] });
  for (const k of [0.5, 0.62]) b.box(1.3, 0.085, 0.03, 0.01, { at: [0, k, -0.185 - (k - 0.5) * 0.16], turn: [-0.16, 0, 0] });
  b.frame = before;
}

function bin(b: MeshBuilder, x: number, y: number, z: number) {
  b.paint({ tint: '#4d5a52', gloss: 0.2 }).lathe([[0, 0], [0.13, 0], [0.15, 0.02], [0.16, 0.44], [0.15, 0.46]], 16, { at: [x, y, z] });
  b.paint(METAL).lathe([[0.165, 0.45], [0.17, 0.47], [0.14, 0.53], [0.05, 0.56], [0, 0.56]], 16, { at: [x, y, z] });
}

function menuStand(b: MeshBuilder, x: number, y: number, z: number, f: Finish) {
  const before = b.frame;
  b.frame = new THREE.Matrix4().makeRotationY(-0.35).setPosition(x, y, z);
  for (const s of [-1, 1]) {
    b.paint(f.wood).box(0.42, 0.68, 0.03, 0.006, { at: [0, 0.34, s * 0.1], turn: [-s * 0.27, 0, 0] });
    b.paint({ tint: '#33383a' }).box(0.35, 0.52, 0.034, 0.002, { at: [0, 0.36, s * 0.103], turn: [-s * 0.27, 0, 0] });
    b.paint({ tint: '#f3efe6' });
    for (const [k, w] of [0.2, 0.26, 0.22, 0.16].entries()) b.box(w, 0.02, 0.036, 0, { at: [0, 0.5 - k * 0.085, s * (0.066 + k * 0.0235)], turn: [-s * 0.27, 0, 0] });
  }
  b.frame = before;
}

/** The simit seller's red cart. */
function cart(b: MeshBuilder, x: number, y: number, z: number) {
  const before = b.frame;
  b.frame = new THREE.Matrix4().makeTranslation(x, y, z);
  const red: Paint = { tint: '#c23b2c', gloss: 0.25 };
  b.paint(red).box(1.05, 0.4, 0.5, 0.025, { at: [0, 0.52, 0] });
  b.paint({ tint: '#f3e6c4' });
  for (const s of [-1, 1]) b.box(0.94, 0.045, 0.012, 0.002, { at: [0, 0.62, s * 0.252] }).box(0.94, 0.045, 0.012, 0.002, { at: [0, 0.42, s * 0.252] });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    // Spoked wheels.
    const at: Vec3 = [sx * 0.33, 0.2, sz * 0.27];
    b.paint(METAL).lathe([[0.17, -0.02], [0.2, -0.018], [0.2, 0.018], [0.17, 0.02]], 18, { at, turn: [PI / 2, 0, 0] });
    b.paint(BRASS);
    for (let i = 0; i < 3; i++) b.box(0.34, 0.016, 0.012, 0, { at, turn: [0, 0, (i * PI) / 3] });
    b.cyl(0.03, 0.03, 0.05, 8, { at: [at[0], at[1], at[2] - 0.025], turn: [PI / 2, 0, 0] });
  }
  b.paint(WHITE).box(1.12, 0.035, 0.56, 0.01, { at: [0, 0.735, 0] });
  // Simit in stacks, some on a stick.
  b.paint({ tint: '#b5702f' });
  const ring: [number, number][] = [[0.045, 0.012], [0.058, 0.002], [0.076, 0.002], [0.088, 0.014], [0.077, 0.03], [0.057, 0.03], [0.045, 0.012]];
  for (let i = 0; i < 4; i++) for (let k = 0; k < 4 + (i % 2) * 2; k++) b.lathe(ring, 12, { at: [-0.36 + i * 0.2, 0.755 + k * 0.03, 0.06 - (i % 2) * 0.13] });
  for (let i = 0; i < 3; i++) b.lathe(ring, 12, { at: [0.36, 0.93, -0.12 + i * 0.12], turn: [PI / 2 - 0.3, 0, 0] });
  b.paint(METAL);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.cyl(0.012, 0.012, 0.75, 6, { at: [sx * 0.5, 0.75, sz * 0.23] }, 0.001);
  // Striped roof.
  const n = 8;
  for (let i = 0; i < n; i++) {
    b.paint({ tint: i % 2 ? '#f6f0e4' : '#c23b2c' });
    const [x0, x1] = [-0.6 + (1.2 * i) / n, -0.6 + (1.2 * (i + 1)) / n];
    for (const s of [-1, 1]) {
      const [low, high] = [1.44, 1.62];
      const p: Vec3[] = [[x0, low, s * 0.36], [x1, low, s * 0.36], [x1, high, 0], [x0, high, 0]];
      const uv: [number, number][] = [[0, 0], [1, 0], [1, 1], [0, 1]];
      b.face(s > 0 ? p : [...p].reverse(), [0, 0.89, s * 0.45], uv);
      b.face(s > 0 ? [...p].reverse() : p, [0, -0.89, -s * 0.45], uv);
      const flap: Vec3[] = [[x0, low - 0.1, s * 0.365], [x1, low - 0.1, s * 0.365], [x1, low, s * 0.36], [x0, low, s * 0.36]];
      b.face(s > 0 ? flap : [...flap].reverse(), [0, 0, s], uv);
      b.face(s > 0 ? [...flap].reverse() : flap, [0, 0, -s], uv);
    }
  }
  b.frame = before;
}

export type VehicleKind = 'car' | 'taxi' | 'van' | 'scooter';
export const VEHICLES: { kind: VehicleKind; tint: string }[] = [
  { kind: 'car', tint: '#7fa0a6' }, { kind: 'taxi', tint: '#f2b92c' }, { kind: 'car', tint: '#c75a42' }, { kind: 'van', tint: '#f2eee6' }, { kind: 'scooter', tint: '#e8662c' }, { kind: 'car', tint: '#e9e2d4' },
];

/** One vehicle, on y = 0, looking along +x: a toy with round edges. */
export function vehicle(kind: VehicleKind, tint: string): Prefab {
  const b = new MeshBuilder();
  const body: Paint = { tint, gloss: 0.6 };
  const glass: Paint = { tint: '#4a585e', gloss: 1 };
  const dark: Paint = { tint: '#38342f' };
  const bright: Paint = { tint: '#fff3d6', glow: 0.75, gloss: 0.4 };
  const wheel = (x: number, z: number, r: number, w: number) => {
    const p: Placing = { at: [x, r, z], turn: [z < 0 ? -PI / 2 : PI / 2, 0, 0] };
    b.paint(dark).lathe([[r - 0.03, -w / 2], [r, -w / 2 + 0.03], [r, w / 2 - 0.03], [r - 0.03, w / 2], [r * 0.6, w / 2]], 16, p);
    b.paint({ tint: '#e6e2da', gloss: 0.5 }).lathe([[r * 0.62, w / 2 - 0.004], [r * 0.5, w / 2 + 0.014], [0, w / 2 + 0.02]], 12, p);
  };
  if (kind === 'scooter') {
    wheel(0.5, 0.0001, 0.17, 0.11);
    wheel(-0.42, 0.0001, 0.17, 0.12);
    b.paint(body).tube([[0.5, 0.2, 0], [0.42, 0.52, 0], [0.33, 0.8, 0]], 0.03, 8);
    b.slab(0.1, 0.42, 0.34, 0.05, { at: [0.4, 0.28, 0], turn: [0, 0, 0.24] }, 0.03);
    b.slab(0.5, 0.06, 0.3, 0.06, { at: [0.12, 0.17, 0] }, 0.02);
    b.extrude(rounded([[0.02, 0.2, 0.05], [-0.02, 0.5, 0.12], [-0.52, 0.52, 0.1], [-0.66, 0.36, 0.1], [-0.5, 0.21, 0.08]]), 0.15, 0.05);
    b.paint(dark).slab(0.46, 0.07, 0.24, 0.09, { at: [-0.2, 0.5, 0] }, 0.025, 0.02);
    b.tube([[0.3, 0.84, -0.24], [0.33, 0.82, 0], [0.3, 0.84, 0.24]], 0.016, 6);
    b.paint(bright).ball(0.05, 10, { at: [0.45, 0.66, 0] });
    // The box with the food.
    b.paint(body).slab(0.4, 0.38, 0.42, 0.05, { at: [-0.56, 0.6, 0] }, 0.03);
    b.paint({ tint: '#fbf6ec' }).box(0.26, 0.12, 0.426, 0.004, { at: [-0.56, 0.8, 0] });
    return b.take();
  }
  const van = kind === 'van';
  const l = van ? 1.42 : 1.2;
  const half = van ? 0.62 : 0.58;
  const [front, back] = [l * 0.6, -l * 0.6];
  for (const x of [front, back]) {
    for (const s of [-1, 1]) {
      wheel(x, s * (half - 0.06), 0.225, 0.18);
      // The arch over the wheel.
      b.paint(dark).lathe([[0.275, -0.004], [0.275, 0.004], [0, 0.004]], 14, { at: [x, 0.225, s * half], turn: [(s * PI) / 2, 0, 0] }, s > 0 ? PI : 0, PI);
    }
  }
  b.box(l * 1.6, 0.12, half * 1.6, 0.02, { at: [0, 0.2, 0] });
  if (van) {
    b.paint(body).extrude(rounded([[l, 0.2, 0.06], [l, 0.7, 0.14], [l * 0.74, 1.42, 0.24], [-l, 1.42, 0.14], [-l, 0.2, 0.06]]), half, 0.09);
    b.paint(glass).extrude(rounded([[l * 0.955, 0.84, 0.04], [l * 0.8, 1.27, 0.1], [l * 0.34, 1.27, 0.06], [l * 0.34, 0.84, 0.06]]), half + 0.006, 0.05);
    b.paint({ tint: '#e8662c' });
    for (const s of [-1, 1]) b.box(l * 1.2, 0.1, 0.012, 0.002, { at: [-l * 0.36, 0.62, s * (half + 0.003)] });
  } else {
    b.paint(body).extrude(rounded([[l - 0.03, 0.2, 0.06], [l, 0.6, 0.2], [l * 0.52, 0.76, 0.3], [-l * 0.8, 0.79, 0.3], [-l, 0.62, 0.2], [-l + 0.03, 0.2, 0.06]]), half, 0.1);
    b.paint(glass).extrude(rounded([[l * 0.5, 0.7, 0.04], [l * 0.2, 1.24, 0.14], [-l * 0.54, 1.24, 0.18], [-l * 0.82, 0.7, 0.04]]), half * 1.14, 0.07, {}, 0.26);
    b.paint(body).extrude(rounded([[l * 0.255, 1.14, 0.02], [l * 0.18, 1.26, 0.1], [-l * 0.52, 1.26, 0.12], [-l * 0.61, 1.14, 0.02]]), half * 1.17, 0.07, {}, 0.26);
    // Posts between the windows.
    const post = (x0: number, x1: number, w: number) => {
      for (const s of [-1, 1]) {
        const at = (x: number, y: number): Vec3 => [x, y, s * half * 1.145 * (1 - 0.26 * y)];
        const q = [at(x0 - w / 2, 0.74), at(x0 + w / 2, 0.74), at(x1 + w / 2, 1.16), at(x1 - w / 2, 1.16)];
        b.face(s > 0 ? q : q.reverse(), [0, 0.26, s], [[0, 0], [w, 0], [w, 0.4], [0, 0.4]]);
      }
    };
    post(-l * 0.12, -l * 0.14, 0.06);
    post(-l * 0.66, -l * 0.53, 0.14);
    if (kind === 'taxi') {
      b.paint({ tint: '#fff8ea', glow: 0.5 }).slab(0.16, 0.11, 0.36, 0.03, { at: [-0.12, 1.25, 0] }, 0.012);
      b.paint(dark);
      for (let i = 0; i < 12; i++) for (const s of [-1, 1]) b.box(0.07, 0.045, 0.008, 0, { at: [-0.4 + i * 0.075, 0.57 + (i % 2) * 0.046, s * (half + 0.001)] });
    }
  }
  const [low, high] = van ? [0.42, 0.44] : [0.46, 0.5];
  for (const s of [-1, 1]) {
    b.paint(bright).ball(0.085, 12, { at: [l - 0.02, high, s * half * 0.66], scale: [0.45, 1, 1] });
    b.paint({ tint: '#c2382c', glow: 0.35 }).ball(0.065, 10, { at: [-l + 0.02, high, s * half * 0.72], scale: [0.45, 1.2, 1] });
    b.paint(body).ball(0.06, 8, { at: [van ? l * 0.84 : l * 0.42, 0.82, s * (half + 0.04)], scale: [0.6, 0.9, 1] });
  }
  b.paint({ tint: '#d9d5cd', gloss: 0.4 });
  for (const s of [-1, 1]) b.slab(0.1, 0.09, half * 1.9, 0.04, { at: [s * (l - 0.005), 0.23, 0] }, 0.03);
  b.paint(dark).box(0.02, 0.07, half * 0.62, 0.006, { at: [l - 0.012, low - 0.02, 0] });
  b.paint(CHINA).box(0.02, 0.07, 0.28, 0.003, { at: [l + 0.045, 0.275, 0] }).box(0.02, 0.07, 0.28, 0.003, { at: [-l - 0.045, 0.275, 0] });
  return b.take();
}
