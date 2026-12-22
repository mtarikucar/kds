import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  FloorElementType,
  FloorZoneKind,
  TableShape,
  type FloorElement,
  type FloorMaterial,
  type FloorPlanTable,
  type FloorZone,
} from '../../../types';
import { computeSeatPositions, seatOutward } from '../geometry';
import { DEFAULT_WALL, GREENS, paletteOf, type FurniturePalette } from '../palette';
import { floorTile, hashOf, randomFrom } from '../surfacePaint';
import { WALL_CUT, buildWalls, elementCenter, sliceBoxes, upm, type LocalBox, type WallShape } from './building';
import { counterFrame, type Seat } from './life';

/**
 * Meshes for one zone, straight from its 2D plan. Everything static is merged
 * into a handful of vertex-coloured geometries (one draw call each) and chairs
 * are instanced, so a full restaurant stays light enough for a till tablet.
 *
 * Zone space is metres: x to the right, z towards the front, y up; the origin
 * is the plan's top-left corner at floor level.
 */

export type Vec3 = [number, number, number];

const color = new THREE.Color();

/** Collects coloured shapes and merges them into one geometry. */
export class Batch {
  private parts: THREE.BufferGeometry[] = [];
  private helper = new THREE.Object3D();
  /** Transform applied to every following shape (an element's own frame). */
  frame = new THREE.Matrix4();

  /**
   * `ground` is the height at which light gets lost: colours darken towards
   * the floor, the way corners and furniture feet do in a real room.
   */
  constructor(private ground: number | null = 0) {}

  put(geometry: THREE.BufferGeometry, hex: string, at: Vec3, rotation: Vec3 = [0, 0, 0], scale: Vec3 = [1, 1, 1]) {
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    g.deleteAttribute('uv');
    this.helper.position.set(...at);
    this.helper.rotation.set(...rotation);
    this.helper.scale.set(...scale);
    this.helper.updateMatrix();
    g.applyMatrix4(this.helper.matrix).applyMatrix4(this.frame);
    color.set(hex);
    const position = g.attributes.position;
    const colors = new Float32Array(position.count * 3);
    for (let i = 0; i < position.count; i++) {
      const y = this.ground === null ? 1 : position.getY(i) - this.ground;
      const k = y < -0.02 ? 1 : 0.7 + 0.3 * Math.min(1, y / 0.5);
      colors[i * 3] = color.r * k;
      colors[i * 3 + 1] = color.g * k;
      colors[i * 3 + 2] = color.b * k;
    }
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    this.parts.push(g);
  }

  /**
   * `often`: the shape is drawn many times over. Sharing its corners takes a
   * moment here and spares the graphics chip most of the work on them.
   */
  build(often = false): THREE.BufferGeometry | null {
    if (this.parts.length === 0) return null;
    const merged = mergeGeometries(this.parts);
    this.parts.forEach((p) => p.dispose());
    this.parts = [];
    return often ? mergeVertices(merged) : merged;
  }
}

export const block = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
export const soft = (w: number, h: number, d: number, r = 0.03) =>
  new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.1, h / 2.1, d / 2.1));
export const cyl = (top: number, bottom: number, h: number, n = 16) => new THREE.CylinderGeometry(top, bottom, h, n);
export const ball = (r: number, n = 12) => new THREE.SphereGeometry(r, n, Math.ceil(n * 0.7));

const frameAt = (x: number, z: number, angle: number) =>
  new THREE.Matrix4().makeRotationY(-angle).setPosition(x, 0, z);

export interface UpperWall {
  /** Starts at the cut: scale it in y to open the wall. */
  geometry: THREE.BufferGeometry | null;
  glass: THREE.BufferGeometry | null;
  /** Points out of the room; the wall opens when this faces the camera. */
  outward: [number, number];
}

export interface TableModel {
  table: FloorPlanTable;
  x: number;
  z: number;
  /** Rotation about the vertical axis. */
  angle: number;
  width: number;
  depth: number;
  round: boolean;
  seats: Seat[];
}

export interface ZoneModel {
  width: number;
  depth: number;
  base: THREE.BufferGeometry | null;
  uppers: UpperWall[];
  chairs: THREE.Matrix4[];
  tables: TableModel[];
  /** Labels typed on elements, floating above them. */
  signs: { text: string; at: Vec3 }[];
  /** Lamps hanging over the tables, and lamps along the edge of a garden. */
  lamps: THREE.BufferGeometry | null;
  /** Light bulbs: position and radius. */
  bulbs: [x: number, y: number, z: number, r: number][];
  /** Where pots steam: over the stoves and the coffee machine. */
  steam: Vec3[];
  /** Best place for the restaurant's name: on top of the back wall. */
  nameBoard: { at: Vec3; angle: number; width: number } | null;
  dispose: () => void;
}

export interface ZoneModelOptions {
  /** Is there a storey above (stairs climb) or is this the top (stairwell)? */
  hasAbove: boolean;
  /** Keep every wall at cut height (whole-building view). */
  lowWalls: boolean;
}

const BOTTLES = ['#2f7d5b', '#d9512c', '#f0a43a', '#7b2d5b', '#e9d3b5', '#0f8b8d', '#a5342a'];
const CREAM = '#fffaf4';
const STEEL = '#c9c9ca';
const COPPER = '#c56a35';

/** A round clump of leaves; at detail 0 a mere twenty faces, for afar. */
function clump(radius: number, detail: number): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(radius, detail);
  // three.js gives the simplest one facets; with round normals nobody can tell.
  g.setAttribute('normal', g.attributes.position.clone());
  g.normalizeNormals();
  return g;
}

/** A leafy ball made of smaller ones; darker underneath. */
export function foliage(b: Batch, at: Vec3, radius: number, random: () => number, greens = GREENS, detail = 1) {
  const n = 9;
  for (let i = 0; i < n; i++) {
    const a = i * 2.4;
    const q = 0.62 * radius * Math.sqrt((i + 0.3) / n);
    const lift = (1 - q / radius) * 0.7 + random() * 0.35 - 0.25;
    b.put(
      clump(radius * (0.46 + random() * 0.16), detail),
      greens[Math.min(greens.length - 1, Math.floor(random() * greens.length))],
      [at[0] + Math.cos(a) * q, at[1] + lift * radius, at[2] + Math.sin(a) * q],
      [a, a * 1.7, 0],
      [1, 0.82, 1],
    );
  }
}

/** A wall while it is put together: things may still be hung on it. */
interface WallWork {
  shape: WallShape;
  frame: THREE.Matrix4;
  /** +1 when the room is on the wall's own +z side. */
  inner: 1 | -1;
  /** Outward normal on the plan. */
  outward: [number, number];
  /** Null when the wall never rises above the cut. */
  high: Batch | null;
  isBack: boolean;
}

/** Along the edge of a garden: a planter box with a hedge in it. */
function plantHedge(b: Batch, boxes: LocalBox[], thickness: number, top: number, random: () => number) {
  for (const s of boxes) {
    const wide = Math.max(0.3, thickness + 0.12);
    b.put(soft(s.length, 0.46, wide, 0.03), '#5a2338', [s.center, 0.23, 0]);
    b.put(block(s.length - 0.08, 0.02, wide - 0.08), '#4a2f25', [s.center, 0.465, 0]);
    const n = Math.max(1, Math.round(s.length / 0.36));
    const r = Math.max(0.2, (top - 0.4) * 0.55);
    for (let i = 0; i < n; i++) {
      b.put(
        new THREE.IcosahedronGeometry(r * (0.95 + random() * 0.3), 1), GREENS[Math.floor(random() * GREENS.length)],
        [s.center - s.length / 2 + (s.length * (i + 0.5)) / n, 0.5 + r * 0.55 + random() * 0.05, (random() - 0.5) * 0.08],
        [i, i * 1.7, 0], [1, 0.95, 0.85],
      );
    }
  }
}

function startWall(w: WallShape, hex: string, accent: string, size: { width: number; depth: number }, low: Batch, lowOnly: boolean, garden: (() => number) | null): WallWork {
  const frame = frameAt(w.cx, w.cy, w.angle);
  const dx = w.cx - size.width / 2;
  const dz = w.cy - size.depth / 2;
  const normal: [number, number] = [-Math.sin(w.angle), Math.cos(w.angle)];
  const side = dx * normal[0] + dz * normal[1];
  const outward: [number, number] = side > 0 ? normal : [-normal[0], -normal[1]];
  const inner = side > 0 ? -1 : 1;
  // Walls through the middle of a room would always hide something.
  const between = Math.abs(side) < Math.min(size.width, size.depth) * 0.2;
  const tall = w.height > WALL_CUT + 0.05;
  const isBack = tall && !between && outward[1] < -0.8;
  const paint = isBack ? accent : hex;

  const parts = sliceBoxes(w.solids, WALL_CUT);
  const boxes = (b: Batch, list: LocalBox[]) => {
    b.frame = frame;
    for (const s of list) b.put(block(s.length, s.z1 - s.z0, w.thickness), paint, [s.center, (s.z0 + s.z1) / 2, 0]);
  };
  if (garden && !tall) {
    low.frame = frame;
    plantHedge(low, parts.low, w.thickness, w.height, garden);
    return { shape: w, frame, inner, outward, high: null, isBack };
  }
  boxes(low, parts.low);
  if (tall) {
    // A light cap makes the cut edge read as a cut, not as a broken wall. It
    // is a hair narrower, so it disappears inside the wall while that is whole.
    for (const s of parts.low.filter((p) => p.z1 >= WALL_CUT - 1e-6)) {
      low.put(block(s.length - 0.006, 0.02, w.thickness - 0.006), CREAM, [s.center, WALL_CUT + 0.01, 0]);
    }
    for (const s of parts.low.filter((p) => p.z0 < 0.01)) {
      low.put(block(s.length, 0.11, 0.02), '#6b3a30', [s.center, 0.055, inner * (w.thickness / 2 + 0.01)]);
    }
  } else {
    // A parapet gets a coping stone.
    for (const s of parts.low.filter((p) => p.z1 >= w.height - 1e-6)) {
      low.put(soft(s.length + 0.04, 0.06, w.thickness + 0.1, 0.02), CREAM, [s.center, w.height + 0.02, 0]);
    }
  }

  let high: Batch | null = null;
  if (tall && !between && !lowOnly) {
    high = new Batch(null);
    boxes(high, parts.high);
    const trim = '#4a2f2a';
    high.put(block(w.length + w.thickness, 0.06, w.thickness + 0.05), '#fff3e2', [0, w.height + 0.02, 0]);
    for (const o of w.windows) {
      const mid = (o.z0 + o.z1) / 2;
      const n = Math.max(1, Math.round(o.length / 0.8));
      for (let i = 0; i <= n; i++) {
        high.put(block(0.05, o.z1 - o.z0, w.thickness * 0.6), trim, [o.center - o.length / 2 + (o.length * i) / n, mid, 0]);
      }
      for (const y of [o.z0 + 0.02, o.z0 + (o.z1 - o.z0) * 0.68, o.z1 - 0.02]) {
        high.put(block(o.length, 0.05, w.thickness * 0.8), trim, [o.center, y, 0]);
      }
      high.put(soft(o.length + 0.16, 0.05, 0.2, 0.02), '#8a4a34', [o.center, o.z0 + 0.03, inner * (w.thickness / 2 + 0.07)]);
    }
    for (const o of w.doors) {
      for (const s of [-1, 1]) {
        high.put(block(0.08, o.z1, w.thickness * 1.2), trim, [o.center + (s * o.length) / 2, o.z1 / 2, 0]);
      }
      high.put(block(o.length, 0.08, w.thickness * 1.2), trim, [o.center, o.z1, 0]);
    }
  }
  return { shape: w, frame, inner, outward, high, isBack };
}

function finishWall(w: WallWork): UpperWall | null {
  if (!w.high) return null;
  const panes = new Batch(null);
  panes.frame = w.frame;
  for (const o of w.shape.windows) {
    panes.put(block(o.length, o.z1 - o.z0, 0.01), '#bfe6e6', [o.center, (o.z0 + o.z1) / 2, 0]);
  }
  const geometry = w.high.build();
  const glass = panes.build();
  geometry?.translate(0, -WALL_CUT, 0);
  glass?.translate(0, -WALL_CUT, 0);
  return { geometry, glass, outward: w.outward };
}

/** Pictures on the free stretches of a wall. */
function hangPictures(w: WallWork, taken: { x: number; z: number; r: number }[], accent: string, random: () => number) {
  if (!w.high || w.shape.height < 2.4) return;
  const { shape, inner } = w;
  const tones = ['#0f8b8d', '#f6e7d5', '#f0a43a', '#c2185b', '#2f6f62', '#e9d3b5'].filter((t) => t !== accent);
  for (const s of shape.solids) {
    if (s.z0 > 0.01 || s.z1 < shape.height - 0.01 || s.length < 1.3) continue;
    const n = Math.min(4, Math.floor(s.length / 2.1) || 1);
    for (let i = 0; i < n; i++) {
      const along = s.center - s.length / 2 + (s.length * (i + 0.5)) / n;
      const x = shape.cx + Math.cos(shape.angle) * along - w.outward[0] * 0.5;
      const z = shape.cy + Math.sin(shape.angle) * along - w.outward[1] * 0.5;
      if (taken.some((t) => Math.hypot(t.x - x, t.z - z) < t.r)) continue;
      const wide = 0.62 + random() * 0.3;
      const high = 0.8 + random() * 0.25;
      const at = inner * (shape.thickness / 2);
      w.high.put(soft(wide, high, 0.05, 0.015), '#3a1a2c', [along, 1.75, at + inner * 0.03]);
      w.high.put(block(wide - 0.1, high - 0.1, 0.05), tones[Math.floor(random() * tones.length)], [along, 1.75, at + inner * 0.036]);
      const second = tones[Math.floor(random() * tones.length)];
      if (random() < 0.5) w.high.put(cyl(wide * 0.24, wide * 0.24, 0.05, 24), second, [along, 1.82, at + inner * 0.042], [Math.PI / 2, 0, 0]);
      else for (const k of [-1, 0, 1]) w.high.put(block(wide * 0.5, 0.07, 0.05), second, [along, 1.75 + k * 0.16, at + inner * 0.042]);
    }
  }
}

/** Shelves with bottles on the wall behind a bar. */
function hangShelves(w: WallWork, along: number, length: number, random: () => number) {
  if (!w.high) return;
  const at = w.inner * (w.shape.thickness / 2 + 0.15);
  for (const y of [1.3, 1.72, 2.14]) {
    if (y + 0.4 > w.shape.height) break;
    w.high.put(soft(length, 0.05, 0.28, 0.015), '#7a3a2a', [along, y, at]);
    const n = Math.floor(length / 0.19);
    for (let i = 0; i < n; i++) {
      if (random() < 0.12) continue;
      const h = 0.18 + random() * 0.11;
      const tone = BOTTLES[Math.floor(random() * BOTTLES.length)];
      const x = along - length / 2 + 0.1 + i * 0.19;
      w.high.put(cyl(0.042, 0.046, h, 8), tone, [x, y + 0.025 + h / 2, at]);
      w.high.put(cyl(0.014, 0.018, 0.08, 6), tone, [x, y + 0.06 + h, at]);
    }
  }
}

interface Service {
  steam: Vec3[];
  random: () => number;
  opts: ZoneModelOptions;
}

const local = (frame: THREE.Matrix4, at: Vec3): Vec3 => new THREE.Vector3(...at).applyMatrix4(frame).toArray() as Vec3;

function addBar(e: FloorElement, zone: FloorZone, b: Batch, p: FurniturePalette, sv: Service) {
  const f = counterFrame(e, zone);
  b.frame = frameAt(f.x, f.z, f.angle);
  const { length: len, depth: dep, guest: g } = f;
  b.put(soft(len, 1.02, dep * 0.78, 0.05), p.bar, [0, 0.53, -g * dep * 0.06]);
  b.put(soft(len + 0.12, 0.07, dep + 0.06, 0.03), p.barTop, [0, 1.07, 0]);
  const slats = Math.min(80, Math.floor(len / 0.17));
  for (let i = 0; i < slats; i++) {
    b.put(soft(0.11, 0.86, 0.045, 0.015), p.bar, [-len / 2 + (len * (i + 0.5)) / slats, 0.52, g * dep * 0.345]);
  }
  b.put(cyl(0.02, 0.02, len - 0.1, 8), '#d6a44c', [0, 0.2, g * (dep * 0.4 + 0.09)], [0, 0, Math.PI / 2]);
  const stools = Math.min(20, Math.floor(len / 0.8));
  for (let i = 0; i < stools; i++) {
    const x = -len / 2 + (len * (i + 0.5)) / stools;
    const z = g * (dep / 2 + 0.26);
    b.put(cyl(0.18, 0.17, 0.08, 20), p.chair, [x, 0.75, z]);
    b.put(cyl(0.025, 0.025, 0.7, 8), p.leg, [x, 0.37, z]);
    b.put(cyl(0.17, 0.19, 0.03, 20), p.leg, [x, 0.02, z]);
    b.put(new THREE.TorusGeometry(0.13, 0.012, 6, 20), '#d6a44c', [x, 0.3, z], [Math.PI / 2, 0, 0]);
  }
  const back = -g * dep * 0.1;
  if (len > 1.4) {
    // Espresso machine with its cups on top.
    const x = -len / 2 + 0.62;
    b.put(soft(0.72, 0.34, 0.42, 0.05), '#dcd8d4', [x, 1.34, back]);
    b.put(soft(0.68, 0.09, 0.46, 0.02), p.leg, [x, 1.14, back]);
    b.put(soft(0.6, 0.12, 0.05, 0.02), '#c94a2a', [x, 1.36, back + g * 0.21]);
    for (let i = 0; i < 5; i++) b.put(cyl(0.035, 0.028, 0.05, 10), CREAM, [x - 0.24 + i * 0.12, 1.54, back]);
    b.put(cyl(0.09, 0.07, 0.2, 12), '#3a1a2c', [x + 0.55, 1.2, back]);
    b.put(cyl(0.07, 0.09, 0.16, 12), '#cfe3df', [x + 0.55, 1.38, back]);
    sv.steam.push(local(b.frame, [x, 1.62, back]));
    // The till.
    b.put(soft(0.4, 0.27, 0.035, 0.015), '#241526', [len / 2 - 0.5, 1.3, back], [-0.3 * -g, 0, 0]);
    b.put(block(0.35, 0.22, 0.01), '#ff8a3c', [len / 2 - 0.5, 1.305, back - g * 0.024], [-0.3 * -g, 0, 0]);
    b.put(cyl(0.08, 0.1, 0.05), '#241526', [len / 2 - 0.5, 1.13, back]);
  }
  if (len > 2.6) {
    // Cakes under glass domes, on stands.
    for (const [k, tone] of [[0, '#b8492e'], [1, '#f3d9a4'], [2, '#7b3b2a']] as const) {
      const x = -0.35 + k * 0.42;
      if (x > len / 2 - 0.9) break;
      b.put(cyl(0.16, 0.05, 0.06, 20), CREAM, [x, 1.15, g * dep * 0.05]);
      b.put(cyl(0.12, 0.125, 0.09, 20), tone, [x, 1.22, g * dep * 0.05]);
      b.put(cyl(0.12, 0.12, 0.012, 20), '#fff3e2', [x, 1.27, g * dep * 0.05]);
      b.put(ball(0.02, 8), '#c2185b', [x, 1.285, g * dep * 0.05]);
    }
  }
}

function addKitchen(e: FloorElement, zone: FloorZone, b: Batch, p: FurniturePalette, sv: Service) {
  const s = upm(zone);
  const c = elementCenter(e);
  const w = e.width / s;
  const d = e.height / s;
  b.frame = frameAt(c.x / s, c.y / s, (e.rotation * Math.PI) / 180);
  b.put(block(w, 0.02, d), '#e4ddd3', [0, 0.012, 0]);
  for (let i = 0; i < Math.floor(w / 0.4); i++) {
    for (let j = 0; j < Math.floor(d / 0.4); j++) {
      if ((i + j) % 2) b.put(block(0.38, 0.02, 0.38), '#c4d3cf', [-w / 2 + 0.2 + i * 0.4, 0.014, -d / 2 + 0.2 + j * 0.4]);
    }
  }
  const back = Math.min(0.65, d * 0.45);
  const z = -d / 2 + back / 2;
  const top = 0.92;
  const { random, opts } = sv;

  // Left to right along the back: fridge, sink, stove, oven, worktop.
  let x = -w / 2;
  const room = () => w / 2 - x;
  if (w > 2.6 && !opts.lowWalls) {
    b.put(soft(0.74, 1.95, back, 0.04), '#d7dadc', [x + 0.38, 0.98, z]);
    b.put(block(0.02, 1.8, 0.02), '#9aa1a7', [x + 0.38, 0.98, z + back / 2]);
    for (const k of [-0.07, 0.07]) b.put(cyl(0.012, 0.012, 0.5, 6), '#5b6670', [x + 0.38 + k, 1.1, z + back / 2 + 0.03]);
    x += 0.8;
  }
  const counter = (width: number, tone: string, sheet: string) => {
    b.put(soft(width - 0.02, top - 0.04, back, 0.03), tone, [x + width / 2, top / 2, z]);
    b.put(block(width, 0.04, back + 0.03), sheet, [x + width / 2, top, z]);
  };
  if (room() > 2.2) {
    counter(0.8, STEEL, '#e3e5e6');
    b.put(block(0.5, 0.02, back * 0.6), '#8b9298', [x + 0.4, top + 0.015, z]);
    b.put(cyl(0.015, 0.015, 0.26, 8), '#8b9298', [x + 0.4, top + 0.14, z - back * 0.36]);
    x += 0.8;
  }
  const stove = Math.min(1.7, Math.max(0.6, room() * 0.55));
  counter(stove, '#bfb9b6', '#2c1e25');
  for (let i = 0; i < Math.floor(stove / 0.3) - 1; i++) b.put(cyl(0.02, 0.02, 0.03, 8), CREAM, [x + 0.3 + i * 0.3, 0.8, z + back / 2 + 0.01], [Math.PI / 2, 0, 0]);
  const pans = Math.min(4, Math.max(1, Math.floor(stove / 0.42)));
  for (let i = 0; i < pans; i++) {
    const px = x + (stove * (i + 0.5)) / pans;
    const r = i % 2 ? 0.17 : 0.14;
    const h = i % 2 ? 0.11 : 0.22;
    const tone = i % 2 ? '#3b3338' : COPPER;
    b.put(cyl(r, r * 0.92, h, 20), tone, [px, top + 0.02 + h / 2, z]);
    b.put(cyl(r * 0.9, r * 0.9, 0.02, 20), ['#e5542a', '#f0a43a', '#7fae4c', '#c98a4b'][i % 4], [px, top + 0.02 + h, z]);
    b.put(soft(0.035, 0.025, 0.24, 0.01), tone, [px + 0.02, top + 0.04 + h * 0.7, z + r + 0.1]);
    sv.steam.push(local(b.frame, [px, top + 0.3, z]));
  }
  if (!opts.lowWalls) {
    b.put(new THREE.CylinderGeometry(0.34, 0.8, 0.45, 4, 1, false, Math.PI / 4), '#b86a3c', [x + stove / 2, 2.2, z + 0.03], [0, 0, 0], [stove * 0.75, 1, back * 0.9]);
    b.put(soft(0.4, 0.62, 0.3, 0.02), '#a85f35', [x + stove / 2, 2.7, z - 0.04]);
  }
  x += stove;
  if (room() > 1.5) {
    // Stone oven with a fire in it.
    const r = Math.min(0.72, back * 1.02);
    const cx = w / 2 - r - 0.02;
    const cz = -d / 2 + r * 0.92;
    b.put(cyl(r, r * 1.05, 0.86, 28), '#d9b08c', [cx, 0.43, cz]);
    b.put(new THREE.SphereGeometry(r, 28, 12, 0, Math.PI * 2, 0, Math.PI / 2), '#e8c39e', [cx, 0.84, cz], [0, 0, 0], [1, 0.95, 1]);
    for (let i = 0; i < 9; i++) {
      const a = (Math.PI * i) / 8;
      b.put(soft(0.13, 0.12, 0.12, 0.02), i % 2 ? '#a5452f' : '#bf5a3b', [cx + Math.cos(a) * r * 0.46, 0.94 + Math.sin(a) * r * 0.42, cz + r * 0.92], [0, 0, a]);
    }
    b.put(new THREE.CircleGeometry(r * 0.4, 20, 0, Math.PI), '#ff9d3c', [cx, 0.94, cz + r * 0.97]);
    b.put(new THREE.CircleGeometry(r * 0.22, 16, 0, Math.PI), '#ffe08a', [cx, 0.94, cz + r * 0.98]);
    const gap = w / 2 - 2 * r - 0.04 - x;
    if (gap > 0.3) {
      counter(gap, STEEL, '#e3e5e6');
      b.put(soft(Math.min(0.42, gap * 0.7), 0.03, 0.28, 0.01), '#a8683a', [x + gap / 2, top + 0.035, z]);
    }
  } else if (room() > 0.3) {
    const last = room();
    counter(last, STEEL, '#e3e5e6');
    b.put(soft(Math.min(0.42, last * 0.7), 0.03, 0.28, 0.01), '#a8683a', [x + last / 2, top + 0.035, z]);
    for (const [k, tone] of [[-0.08, '#e5542a'], [0.03, '#7fae4c'], [0.11, '#f0a43a']] as const) b.put(ball(0.04, 8), tone, [x + last / 2 + k, top + 0.08, z]);
  }

  if (d > 1.5) {
    // The pass towards the room, plates waiting on it.
    const pass = Math.min(0.55, d * 0.25);
    const wide = w * 0.84;
    const pz = d / 2 - pass / 2;
    b.put(soft(wide, 0.92, pass, 0.04), CREAM, [0, 0.47, pz]);
    b.put(soft(wide + 0.1, 0.07, pass + 0.1, 0.025), '#4a2136', [0, 0.96, pz]);
    const cols = Math.floor(wide / 0.2);
    for (let i = 0; i < cols; i++) {
      for (let j = 0; j < 4; j++) {
        b.put(block(wide / cols - 0.012, 0.19, 0.02), (i + j) % 2 ? p.bar : CREAM, [-wide / 2 + (wide * (i + 0.5)) / cols, 0.18 + j * 0.2, d / 2 + 0.005]);
      }
    }
    const plates = Math.min(6, Math.floor(wide / 0.42));
    for (let i = 0; i < plates; i++) {
      const px = -wide / 2 + (wide * (i + 0.5)) / plates;
      if (random() < 0.35) {
        for (let k = 0; k < 6; k++) b.put(cyl(0.13, 0.09, 0.02), CREAM, [px, 1.01 + k * 0.022, pz]);
        continue;
      }
      b.put(cyl(0.15, 0.1, 0.028, 20), CREAM, [px, 1.01, pz]);
      b.put(ball(0.085, 10), ['#c96a35', '#7fae4c', '#e5a45a', '#b8412c'][Math.floor(random() * 4)], [px, 1.03, pz], [0, random() * 3, 0], [1.1, 0.5, 0.9]);
    }
    if (!opts.lowWalls) {
      for (const k of [-1, 1]) b.put(cyl(0.02, 0.02, 0.95, 8), '#3a1a2c', [(k * wide) / 2.1, 1.44, pz]);
      b.put(cyl(0.02, 0.02, wide * 0.96, 8), '#3a1a2c', [0, 1.9, pz], [0, 0, Math.PI / 2]);
      for (let i = 0; i < 3; i++) {
        const px = -wide / 2 + (wide * (i + 0.5)) / 3;
        b.put(new THREE.ConeGeometry(0.13, 0.15, 18, 1, true), COPPER, [px, 1.79, pz]);
      }
    }
  }
}

function addStairs(e: FloorElement, zone: FloorZone, b: Batch, p: FurniturePalette, opts: ZoneModelOptions) {
  const s = upm(zone);
  const c = elementCenter(e);
  const w = e.width / s;
  const d = e.height / s;
  const along = d >= w; // climbs along the longer side, towards the back
  const run = Math.max(w, d);
  const wide = Math.min(w, d);
  b.frame = frameAt(c.x / s, c.y / s, (e.rotation * Math.PI) / 180).multiply(new THREE.Matrix4().makeRotationY(along ? 0 : Math.PI / 2));
  const rail = p.leg;
  if (opts.hasAbove) {
    const rise = zone.wallHeight + 0.3;
    const n = Math.max(6, Math.round(rise / 0.19));
    for (let i = 0; i < n; i++) {
      const top = ((i + 1) * rise) / n;
      const at = run / 2 - (run * (i + 0.5)) / n;
      b.put(soft(wide, 0.06, run / n + 0.04, 0.02), p.top, [0, top - 0.03, at]);
      b.put(block(wide * 0.9, Math.min(0.24, top - 0.05), 0.04), '#f1e9df', [0, top - 0.06 - Math.min(0.24, top - 0.05) / 2, at + run / n / 2 - 0.02]);
      if (i % 2 === 0) b.put(cyl(0.015, 0.015, 0.9, 6), rail, [wide / 2 - 0.03, top + 0.45, at]);
    }
    const length = Math.hypot(run, rise);
    const pitch = Math.atan2(rise, run);
    for (const sx of [-1, 1]) {
      b.put(block(0.05, 0.22, length), rail, [(sx * (wide - 0.04)) / 2, rise / 2 - 0.12, 0], [pitch, 0, 0]);
    }
    b.put(soft(0.06, 0.06, length, 0.025), p.top, [wide / 2 - 0.03, rise / 2 + 0.95, 0], [pitch, 0, 0]);
    return;
  }
  // Top storey: the stairwell with a railing on three sides.
  b.put(block(wide - 0.1, 0.01, run - 0.1), '#3b2a2c', [0, 0.02, 0]);
  const bars = Math.round(run / 0.25);
  for (let i = 0; i <= bars; i++) {
    b.put(cyl(0.015, 0.015, 0.9, 6), rail, [wide / 2, 0.45, -run / 2 + (run * i) / bars]);
  }
  b.put(soft(0.06, 0.05, run, 0.02), p.top, [wide / 2, 0.92, 0]);
  b.put(soft(wide, 0.05, 0.06, 0.02), p.top, [0, 0.92, run / 2]);
  b.put(cyl(0.015, 0.015, 0.9, 6), rail, [-wide / 2 + 0.03, 0.45, run / 2]);
}

function addElement(e: FloorElement, zone: FloorZone, b: Batch, p: FurniturePalette, sv: Service) {
  const s = upm(zone);
  const c = elementCenter(e);
  const w = e.width / s;
  const d = e.height / s;
  b.frame = frameAt(c.x / s, c.y / s, (e.rotation * Math.PI) / 180);
  const { opts, random } = sv;
  const fill = (fallback: string) => (typeof e.style?.fill === 'string' && /^#[0-9a-f]{6}$/i.test(e.style.fill) ? e.style.fill : fallback);

  switch (e.type) {
    case FloorElementType.BAR:
      addBar(e, zone, b, p, sv);
      break;
    case FloorElementType.KITCHEN:
      addKitchen(e, zone, b, p, sv);
      break;
    case FloorElementType.STAIRS:
      addStairs(e, zone, b, p, opts);
      break;
    case FloorElementType.PLANT: {
      const r = Math.min(w, d);
      // Half of them grow into small trees.
      const tree = random() < 0.5 && !opts.lowWalls;
      b.put(cyl(0.48 * r, 0.36 * r, 0.8 * r, 20), tree ? '#5a2338' : '#f1e4d3', [0, 0.4 * r, 0]);
      b.put(cyl(0.44 * r, 0.44 * r, 0.04, 20), '#4a2f25', [0, 0.8 * r, 0]);
      if (tree) {
        b.put(cyl(0.05 * r, 0.08 * r, 2.2 * r, 8), '#7a4a2c', [0, 1.8 * r, 0]);
        foliage(b, [0, 3.1 * r, 0], 1.05 * r, random);
      } else foliage(b, [0, 1.35 * r, 0], 0.85 * r, random);
      break;
    }
    case FloorElementType.ELEVATOR: {
      const h = opts.lowWalls ? WALL_CUT : Math.min(2.4, zone.wallHeight);
      b.put(soft(w, h, d, 0.03), '#cfd4da', [0, h / 2, 0]);
      // Doors on the front (the bottom edge on the plan); rotate it to turn them.
      const doorH = h * 0.88;
      b.put(block(w * 0.8, doorH + 0.06, 0.02), '#5b6670', [0, doorH / 2 + 0.03, d / 2]);
      for (const side of [-1, 1]) b.put(block(w * 0.37, doorH, 0.03), '#9aa5ae', [side * w * 0.19, doorH / 2, d / 2 + 0.01]);
      b.put(cyl(0.03, 0.03, 0.02, 12), '#ff8a3c', [w * 0.45, 1.1, d / 2 + 0.01], [Math.PI / 2, 0, 0]);
      break;
    }
    case FloorElementType.COLUMN: {
      const h = opts.lowWalls ? WALL_CUT : zone.wallHeight;
      b.put(soft(w, h, d, 0.04), fill('#e7d8c6'), [0, h / 2, 0]);
      b.put(soft(w + 0.08, 0.16, d + 0.08, 0.02), '#6b3a30', [0, 0.08, 0]);
      break;
    }
    case FloorElementType.DECOR: { // a rug, as on the 2D plan
      b.put(soft(w, 0.02, d, 0.01), '#a83f34', [0, 0.014, 0]);
      b.put(block(w * 0.88, 0.02, d * 0.88), '#f0b48a', [0, 0.017, 0]);
      b.put(block(w * 0.78, 0.02, d * 0.78), '#c9553a', [0, 0.02, 0]);
      const r = 0.2 * Math.min(w, d);
      b.put(cyl(r, r, 0.02, 4), '#f0b48a', [0, 0.023, 0]);
      b.put(cyl(r * 0.6, r * 0.6, 0.02, 4), '#0f6f72', [0, 0.026, 0]);
      break;
    }
    case FloorElementType.RECT:
      b.put(soft(w, 0.85, d, 0.04), fill('#e2e8f0'), [0, 0.425, 0]);
      b.put(soft(w + 0.05, 0.05, d + 0.05, 0.02), p.barTop, [0, 0.87, 0]);
      break;
    default: // WALL, DOOR and WINDOW are handled with the walls; TEXT is a sign
      break;
  }
}

function addTable(t: FloorPlanTable, zone: FloorZone, b: Batch, p: FurniturePalette, chairs: THREE.Matrix4[]): TableModel {
  const s = upm(zone);
  const w = t.width / s;
  const d = t.height / s;
  const c = elementCenter({ x: t.posX, y: t.posY, width: t.width, height: t.height, rotation: t.rotation });
  const angle = (t.rotation * Math.PI) / 180;
  const frame = frameAt(c.x / s, c.y / s, angle);
  b.frame = frame;
  const round = t.tableShape === TableShape.ROUND;

  if (round) {
    const r = Math.min(w, d) / 2;
    b.put(cyl(r, r - 0.012, 0.05, 36), p.top, [0, 0.74, 0]);
    b.put(cyl(0.042, 0.042, 0.7, 12), p.leg, [0, 0.37, 0]);
    b.put(cyl(0.05, r * 0.6, 0.04, 28), p.leg, [0, 0.03, 0]);
  } else {
    b.put(soft(w, 0.055, d, 0.025), p.top, [0, 0.74, 0]);
    // Two trestles for a long table, four legs for a small one.
    if (w > 1.2 || d > 1.2) {
      const long = w >= d;
      for (const k of [-1, 1]) {
        const off = k * (Math.max(w, d) / 2 - 0.28);
        b.put(soft(0.08, 0.7, 0.08, 0.02), p.leg, [long ? off : 0, 0.36, long ? 0 : off]);
        b.put(soft(long ? 0.1 : w * 0.7, 0.05, long ? d * 0.7 : 0.1, 0.02), p.leg, [long ? off : 0, 0.035, long ? 0 : off]);
        b.put(soft(long ? 0.07 : w * 0.7, 0.05, long ? d * 0.7 : 0.07, 0.02), p.leg, [long ? off : 0, 0.69, long ? 0 : off]);
      }
    } else {
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) b.put(cyl(0.028, 0.02, 0.72, 8), p.leg, [sx * (w / 2 - 0.08), 0.36, sz * (d / 2 - 0.08)]);
      }
    }
  }

  // Same seats as the 2D plan (which works in centimetres), chairs tucked in.
  const helper = new THREE.Object3D();
  const spot = new THREE.Vector3();
  const seats: Seat[] = [];
  for (const seat of computeSeatPositions(t.tableShape, w * 100, d * 100, Math.min(t.capacity, 40))) {
    const [ox, oz] = seatOutward(t.tableShape, w * 100, d * 100, seat);
    const turn = Math.atan2(ox, oz);
    helper.position.set(seat.x / 100 - w / 2 + ox * 0.1, 0, seat.y / 100 - d / 2 + oz * 0.1);
    helper.rotation.set(0, turn, 0);
    helper.updateMatrix();
    chairs.push(helper.matrix.clone().premultiply(frame));
    spot.copy(helper.position).applyMatrix4(frame);
    seats.push({ x: spot.x, z: spot.z, heading: turn - angle + Math.PI });
  }
  return { table: t, x: c.x / s, z: c.y / s, angle, width: w, depth: d, round, seats };
}

/** Lamps: a shade over every table indoors, strings of bulbs over a garden. */
function hangLamps(zone: FloorZone, tables: TableModel[], width: number, depth: number, p: FurniturePalette) {
  const b = new Batch(null);
  const bulbs: ZoneModel['bulbs'] = [];
  if (zone.kind !== FloorZoneKind.OUTDOOR) {
    if (zone.wallHeight < 2.5) return { lamps: null, bulbs };
    const shade = p.accent === '#c9553a' ? '#f0a43a' : p.accent;
    for (const t of tables) {
      const spots = Math.max(t.width, t.depth) > 1.4 ? [-0.28, 0.28] : [0];
      for (const k of spots) {
        const off = k * Math.max(t.width, t.depth);
        const long = t.width >= t.depth;
        const x = t.x + (long ? Math.cos(t.angle) : -Math.sin(t.angle)) * off;
        const z = t.z + (long ? Math.sin(t.angle) : Math.cos(t.angle)) * off;
        b.put(cyl(0.007, 0.007, zone.wallHeight - 2, 4), '#3a1a2c', [x, (zone.wallHeight + 2.05) / 2, z]);
        b.put(new THREE.SphereGeometry(0.2, 20, 8, 0, Math.PI * 2, 0, Math.PI / 2), shade, [x, 1.96, z]);
        bulbs.push([x, 1.95, z, 0.065]);
      }
    }
    return { lamps: b.build(), bulbs };
  }
  // Posts every few metres along the two long sides, strings zigzagging over.
  const long = width >= depth;
  const [a, c] = long ? [width, depth] : [depth, width];
  const n = Math.max(1, Math.round(a / 4.5));
  const at = (along: number, across: number): [number, number] => (long ? [along, across] : [across, along]);
  const posts = Array.from({ length: n + 1 }, (_, i) => [0.12, c - 0.12].map((q) => at(0.12 + ((a - 0.24) * i) / n, q)));
  const top = 2.75;
  for (const pair of posts) {
    for (const [x, z] of pair) {
      b.put(cyl(0.03, 0.036, top, 8), '#3a1a2c', [x, top / 2, z]);
      b.put(ball(0.05, 8), '#d6a44c', [x, top + 0.02, z]);
    }
  }
  const string = (from: [number, number], to: [number, number]) => {
    const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
    const count = Math.max(4, Math.round(length / 0.6));
    let before: THREE.Vector3 | null = null;
    for (let i = 0; i <= count; i++) {
      const k = i / count;
      const y = top - 0.04 - Math.sin(k * Math.PI) * length * 0.07;
      const here = new THREE.Vector3(from[0] + (to[0] - from[0]) * k, y, from[1] + (to[1] - from[1]) * k);
      if (before) {
        const mid = before.clone().add(here).multiplyScalar(0.5);
        const dir = here.clone().sub(before);
        const turn = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize()));
        b.put(cyl(0.006, 0.006, dir.length(), 3), '#3a1a2c', mid.toArray() as Vec3, [turn.x, turn.y, turn.z]);
      }
      if (i > 0 && i < count) bulbs.push([here.x, here.y - 0.05, here.z, 0.04]);
      before = here;
    }
  };
  for (let i = 0; i <= n; i++) {
    string(posts[i][0], posts[i][1]);
    if (i < n) string(posts[i][i % 2], posts[i + 1][(i + 1) % 2]);
  }
  return { lamps: b.build(), bulbs };
}

export function buildZoneModel(zone: FloorZone, opts: ZoneModelOptions): ZoneModel {
  const s = upm(zone);
  const width = zone.canvasWidth / s;
  const depth = zone.canvasHeight / s;
  const base = new Batch();
  const p = paletteOf(zone);
  const wallColor = zone.theme?.wall ?? DEFAULT_WALL;
  const random = randomFrom(hashOf(zone.id));
  const service: Service = { steam: [], random, opts };

  // Slab under the floor surface.
  const over = zone.level === 0 ? 0.5 : 0.16;
  base.put(soft(width + over, 0.34, depth + over, 0.07), zone.level === 0 ? p.base : '#d9bfa4', [width / 2, -0.18, depth / 2]);

  const walls = buildWalls(zone).map((w) => startWall(w, wallColor, p.accent, { width, depth }, base, opts.lowWalls, zone.kind === FloorZoneKind.OUTDOOR ? random : null));

  const signs: ZoneModel['signs'] = [];
  const taken: { x: number; z: number; r: number }[] = [];
  for (const e of zone.elements) {
    addElement(e, zone, base, p, service);
    const c = elementCenter(e);
    if (e.label?.trim()) {
      signs.push({ text: e.label.trim(), at: [c.x / s, e.type === FloorElementType.TEXT ? 0.5 : 1.75, c.y / s] });
    }
    if (e.type === FloorElementType.KITCHEN || e.type === FloorElementType.STAIRS || e.type === FloorElementType.ELEVATOR) {
      taken.push({ x: c.x / s, z: c.y / s, r: Math.max(e.width, e.height) / s / 2 + 0.5 });
    }
    if (e.type === FloorElementType.BAR) {
      const f = counterFrame(e, zone);
      const wall = walls.find((w) => {
        if (!w.high || w.shape.windows.length) return false;
        const away = (f.x - w.shape.cx) * w.outward[0] + (f.z - w.shape.cy) * w.outward[1];
        const parallel = Math.abs(w.outward[0] * f.nx + w.outward[1] * f.nz) > 0.95;
        return parallel && away < 0 && away > -3.4 && w.outward[0] * f.nx * f.guest + w.outward[1] * f.nz * f.guest < 0;
      });
      if (wall) {
        const dx = f.x - wall.shape.cx;
        const dz = f.z - wall.shape.cy;
        const along = dx * Math.cos(wall.shape.angle) + dz * Math.sin(wall.shape.angle);
        hangShelves(wall, along, f.length * 0.94, random);
        taken.push({ x: f.x - f.nx * f.guest * 1.5, z: f.z - f.nz * f.guest * 1.5, r: f.length / 2 + 0.6 });
      }
    }
  }
  for (const w of walls) hangPictures(w, taken, p.accent, random);

  const chairs: THREE.Matrix4[] = [];
  const tables = zone.tables.map((t) => addTable(t, zone, base, p, chairs));
  const { lamps, bulbs } = opts.lowWalls ? { lamps: null, bulbs: [] } : hangLamps(zone, tables, width, depth, p);

  const board = walls.filter((w) => w.isBack && w.high).sort((a, b) => b.shape.length - a.shape.length)[0];
  const nameBoard: ZoneModel['nameBoard'] = board
    ? {
        at: [board.shape.cx, board.shape.height, board.shape.cy],
        angle: Math.atan2(-board.outward[0], -board.outward[1]),
        width: Math.min(7.5, board.shape.length * 0.62),
      }
    : null;

  const uppers = walls.map(finishWall).filter((w): w is UpperWall => w !== null);
  const geometry = base.build();
  return {
    width,
    depth,
    base: geometry,
    uppers,
    chairs,
    tables,
    signs,
    lamps,
    bulbs,
    steam: service.steam,
    nameBoard,
    dispose: () => {
      geometry?.dispose();
      lamps?.dispose();
      uppers.forEach((u) => {
        u.geometry?.dispose();
        u.glass?.dispose();
      });
    },
  };
}

/** One chair, back towards +z, for instancing. */
export function buildChair(zone: FloorZone): THREE.BufferGeometry {
  const p = paletteOf(zone);
  const b = new Batch();
  b.put(soft(0.42, 0.065, 0.41, 0.03), p.chair, [0, 0.45, 0]);
  b.put(soft(0.4, 0.3, 0.045, 0.022), p.chair, [0, 0.79, 0.2], [0.1, 0, 0]);
  for (const x of [-0.165, 0.165]) {
    for (const z of [-0.16, 0.165]) b.put(cyl(0.018, 0.013, 0.43, 7), p.leg, [x, 0.215, z]);
    b.put(cyl(0.015, 0.015, 0.26, 6), p.leg, [x, 0.59, 0.19]);
  }
  return b.build(true)!;
}

/** What lies on the tables, one geometry per kind, for instancing. */
export function buildTableware() {
  const setting = (food: string, side: string, drink: string) => {
    const b = new Batch(null);
    b.put(cyl(0.125, 0.085, 0.024, 22), CREAM, [0, 0.782, 0]);
    b.put(cyl(0.085, 0.085, 0.006, 20), '#efe2d2', [0, 0.795, 0]);
    b.put(ball(0.066, 10), food, [0.012, 0.802, 0], [0, 0.6, 0], [1.1, 0.5, 0.9]);
    b.put(ball(0.034, 8), side, [-0.05, 0.804, 0.03], [0, 0, 0], [1, 0.6, 1]);
    b.put(cyl(0.032, 0.026, 0.12, 12), drink, [0.17, 0.83, -0.06]);
    b.put(block(0.012, 0.006, 0.15), '#b9bec4', [0.155, 0.772, 0.03]);
    b.put(block(0.012, 0.006, 0.15), '#b9bec4', [-0.155, 0.772, 0.0]);
    return b.build(true)!;
  };
  const vase = new Batch(null);
  vase.put(cyl(0.045, 0.036, 0.1, 14), '#0f8b8d', [0, 0.82, 0]);
  for (let i = 0; i < 5; i++) {
    vase.put(new THREE.IcosahedronGeometry(0.032, 1), ['#c2185b', '#f0a43a', CREAM, '#e5542a', '#6aa454'][i], [Math.cos(i * 1.3) * 0.036, 0.9 + (i % 2) * 0.02, Math.sin(i * 1.3) * 0.036]);
  }
  vase.put(cyl(0.022, 0.026, 0.06, 10), '#f6efe4', [0.13, 0.8, 0.04]);
  vase.put(cyl(0.022, 0.026, 0.06, 10), '#4a2f2a', [0.16, 0.8, -0.02]);
  // Reserved: a folded card and a candle.
  const card = new Batch(null);
  for (const k of [-1, 1]) card.put(block(0.24, 0.15, 0.006), '#ffb020', [0, 0.835, k * 0.035], [k * 0.45, 0, 0]);
  for (const k of [-1, 1]) card.put(block(0.15, 0.02, 0.007), '#5a2338', [0, 0.84, k * 0.037], [k * 0.45, 0, 0]);
  card.put(cyl(0.024, 0.026, 0.07, 12), CREAM, [0.2, 0.805, 0]);
  card.put(ball(0.013, 8), '#ffb347', [0.2, 0.855, 0], [0, 0, 0], [1, 1.7, 1]);
  return {
    settings: [setting('#c96a35', '#7fae4c', '#f7d774'), setting('#7fae4c', '#e5542a', '#ffffff'), setting('#e5a45a', '#6c9a58', '#e6733a')],
    vase: vase.build(true)!,
    card: card.build(true)!,
  };
}

/** Tileable floor texture; `size` is how many metres one tile covers. */
const surfaces = new Map<FloorMaterial, { texture: THREE.CanvasTexture; size: number }>();

export function floorSurface(material: FloorMaterial): { texture: THREE.CanvasTexture; size: number } {
  const cached = surfaces.get(material);
  if (cached) return cached;
  const { canvas, size } = floorTile(material);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 8;
  const surface = { texture, size };
  surfaces.set(material, surface);
  return surface;
}

/**
 * Soft darkness where things touch the floor: painted once per zone, so that
 * furniture stands on the ground on every device, shadows or not.
 */
export function contactShade(zone: FloorZone, tables: TableModel[]): THREE.CanvasTexture {
  const s = upm(zone);
  const width = zone.canvasWidth / s;
  const depth = zone.canvasHeight / s;
  const k = Math.min(48, 1024 / Math.max(width, depth));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(8, Math.round(width * k));
  canvas.height = Math.max(8, Math.round(depth * k));
  const g = canvas.getContext('2d')!;
  g.scale(k, k);
  // Only the blurred shadow is wanted: the shape itself is drawn off the canvas.
  const far = 4000;
  const box = (x: number, z: number, w: number, d: number, angle: number, blur: number, alpha: number) => {
    g.save();
    g.shadowColor = `rgba(38,12,26,${alpha})`;
    g.shadowBlur = blur * k;
    g.shadowOffsetX = far * k;
    g.fillStyle = '#000';
    g.translate(x - far, z);
    g.rotate(angle);
    g.fillRect(-w / 2, -d / 2, w, d);
    g.restore();
  };
  for (const w of buildWalls(zone)) box(w.cx, w.cy, w.length, w.thickness, w.angle, 1.1, 0.6);
  for (const e of zone.elements) {
    if (![FloorElementType.BAR, FloorElementType.KITCHEN, FloorElementType.PLANT, FloorElementType.COLUMN, FloorElementType.ELEVATOR, FloorElementType.RECT, FloorElementType.STAIRS].includes(e.type)) continue;
    const c = elementCenter(e);
    box(c.x / s, c.y / s, e.width / s, e.height / s, (e.rotation * Math.PI) / 180, 0.55, 0.6);
  }
  for (const t of tables) {
    box(t.x, t.z, t.width * 0.8, t.depth * 0.8, t.angle, 0.6, 0.5);
    for (const c of t.seats) box(c.x, c.z, 0.36, 0.36, -c.heading, 0.22, 0.42);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** Distance along `dir` at which every corner of the box is inside the view. */
export function fitDistance(size: THREE.Vector3, dir: THREE.Vector3, fovDeg: number, aspect: number): number {
  const tanV = Math.tan((fovDeg * Math.PI) / 360);
  const tanH = tanV * aspect;
  const forward = dir.clone().normalize();
  const right = new THREE.Vector3(0, 1, 0).cross(forward).normalize();
  const up = forward.clone().cross(right);
  let distance = 1;
  for (const x of [-0.5, 0.5]) {
    for (const y of [-0.5, 0.5]) {
      for (const z of [-0.5, 0.5]) {
        const corner = new THREE.Vector3(x * size.x, y * size.y, z * size.z);
        const near = corner.dot(forward);
        distance = Math.max(
          distance,
          near + Math.abs(corner.dot(right)) / tanH,
          near + Math.abs(corner.dot(up)) / tanV,
        );
      }
    }
  }
  return distance;
}
