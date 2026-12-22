import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  FloorElementType,
  TableShape,
  type FloorElement,
  type FloorMaterial,
  type FloorPlanTable,
  type FloorZone,
  type FurnitureStyle,
} from '../../../types';
import { computeSeatPositions } from '../geometry';
import { buildWalls, elementCenter, sliceBoxes, upm, type LocalBox, type WallShape } from './building';

/**
 * Meshes for one zone, straight from its 2D plan. Everything static is merged
 * into a handful of vertex-coloured geometries (one draw call each) and chairs
 * are instanced, so a full restaurant stays light enough for a till tablet.
 *
 * Zone space is metres: x to the right, z towards the front, y up; the origin
 * is the plan's top-left corner at floor level.
 */

/** Height at which walls open up when they stand between camera and room. */
export const WALL_CUT = 0.9;

interface FurniturePalette {
  top: string;
  leg: string;
  chair: string;
  bar: string;
  barTop: string;
}

const FURNITURE: Record<FurnitureStyle, FurniturePalette> = {
  WARM: { top: '#8a4a2c', leg: '#3a1a2c', chair: '#d9512c', bar: '#0f6f72', barTop: '#f6e7d5' },
  DARK: { top: '#5b3a29', leg: '#1f1a1a', chair: '#7a2e2e', bar: '#2b2f3a', barTop: '#caa67a' },
  LIGHT: { top: '#e2c79c', leg: '#cfd4da', chair: '#8fb3a5', bar: '#f1ede4', barTop: '#b98d5e' },
  COLORFUL: { top: '#fbfbf7', leg: '#30343b', chair: '#f2a51a', bar: '#d9342b', barTop: '#fff4dc' },
};
export const DEFAULT_WALL = '#efe0cf';

export const paletteOf = (zone: FloorZone): FurniturePalette =>
  FURNITURE[zone.theme?.furniture ?? 'WARM'] ?? FURNITURE.WARM;

type Vec3 = [number, number, number];

/** Collects coloured shapes and merges them into one geometry. */
class Batch {
  private parts: THREE.BufferGeometry[] = [];
  private helper = new THREE.Object3D();
  /** Transform applied to every following shape (an element's own frame). */
  frame = new THREE.Matrix4();

  put(geometry: THREE.BufferGeometry, color: string, at: Vec3, rotation: Vec3 = [0, 0, 0], scale: Vec3 = [1, 1, 1]) {
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    g.deleteAttribute('uv');
    this.helper.position.set(...at);
    this.helper.rotation.set(...rotation);
    this.helper.scale.set(...scale);
    this.helper.updateMatrix();
    g.applyMatrix4(this.helper.matrix).applyMatrix4(this.frame);
    const c = new THREE.Color(color);
    const n = g.attributes.position.count;
    const colors = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) colors.set([c.r, c.g, c.b], i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    this.parts.push(g);
  }

  build(): THREE.BufferGeometry | null {
    if (this.parts.length === 0) return null;
    const merged = mergeGeometries(this.parts);
    this.parts.forEach((p) => p.dispose());
    this.parts = [];
    return merged;
  }
}

const block = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
const soft = (w: number, h: number, d: number, r = 0.03) =>
  new RoundedBoxGeometry(w, h, d, 1, Math.min(r, w / 2.1, h / 2.1, d / 2.1));
const cyl = (top: number, bottom: number, h: number, n = 16) => new THREE.CylinderGeometry(top, bottom, h, n);

const frameAt = (x: number, z: number, angle: number) =>
  new THREE.Matrix4().makeRotationY(-angle).setPosition(x, 0, z);

export interface UpperWall {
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
  dispose: () => void;
}

export interface ZoneModelOptions {
  /** Is there a storey above (stairs climb) or is this the top (stairwell)? */
  hasAbove: boolean;
  /** Keep every wall at cut height (whole-building view). */
  lowWalls: boolean;
}

function addWall(w: WallShape, color: string, zone: { width: number; depth: number }, low: Batch, lowOnly: boolean): UpperWall | null {
  const frame = frameAt(w.cx, w.cy, w.angle);
  const parts = sliceBoxes(w.solids, WALL_CUT);
  const boxes = (b: Batch, list: LocalBox[]) => {
    b.frame = frame;
    for (const s of list) {
      b.put(block(s.length, s.z1 - s.z0, w.thickness), color, [s.center, (s.z0 + s.z1) / 2, 0]);
    }
  };
  boxes(low, parts.low);
  // A light cap makes the cut edge read as a cut, not as a broken wall. It is a
  // hair narrower, so it disappears inside the wall while that one is whole.
  if (w.height > WALL_CUT) {
    for (const s of parts.low.filter((p) => p.z1 >= WALL_CUT - 1e-6)) {
      low.put(block(s.length - 0.006, 0.02, w.thickness - 0.006), '#fffaf3', [s.center, WALL_CUT + 0.01, 0]);
    }
  }
  if (lowOnly || w.height <= WALL_CUT) return null;

  // Walls through the middle of a room would always hide something.
  const dx = w.cx - zone.width / 2;
  const dz = w.cy - zone.depth / 2;
  const normal: [number, number] = [-Math.sin(w.angle), Math.cos(w.angle)];
  const side = dx * normal[0] + dz * normal[1];
  if (Math.abs(side) < Math.min(zone.width, zone.depth) * 0.2) return null;

  const high = new Batch();
  boxes(high, parts.high);
  const trim = '#4a2f2a';
  for (const o of w.windows) {
    const mid = (o.z0 + o.z1) / 2;
    const n = Math.max(1, Math.round(o.length / 0.8));
    for (let i = 0; i <= n; i++) {
      high.put(block(0.05, o.z1 - o.z0, w.thickness * 0.6), trim, [o.center - o.length / 2 + (o.length * i) / n, mid, 0]);
    }
    for (const y of [o.z0 + 0.02, o.z1 - 0.02]) high.put(block(o.length, 0.05, w.thickness * 1.3), trim, [o.center, y, 0]);
  }
  for (const o of w.doors) {
    for (const s of [-1, 1]) {
      high.put(block(0.07, o.z1, w.thickness * 1.2), trim, [o.center + (s * o.length) / 2, o.z1 / 2, 0]);
    }
    high.put(block(o.length, 0.07, w.thickness * 1.2), trim, [o.center, o.z1, 0]);
  }
  const panes = new Batch();
  panes.frame = frame;
  for (const o of w.windows) {
    panes.put(block(o.length, o.z1 - o.z0, 0.01), '#bfe6e6', [o.center, (o.z0 + o.z1) / 2, 0]);
  }
  return {
    geometry: high.build(),
    glass: panes.build(),
    outward: side > 0 ? normal : [-normal[0], -normal[1]],
  };
}

const GREENS = ['#4d8a4a', '#6aa454', '#3f7a48', '#7fb35c'];

function addElement(e: FloorElement, zone: FloorZone, size: { width: number; depth: number }, b: Batch, opts: ZoneModelOptions) {
  const s = upm(zone);
  const c = elementCenter(e);
  const w = e.width / s;
  const d = e.height / s;
  const x = c.x / s;
  const z = c.y / s;
  const p = paletteOf(zone);
  b.frame = frameAt(x, z, (e.rotation * Math.PI) / 180);
  const fill = (fallback: string) => (typeof e.style?.fill === 'string' && /^#[0-9a-f]{6}$/i.test(e.style.fill) ? e.style.fill : fallback);

  switch (e.type) {
    case FloorElementType.BAR: {
      const along = w >= d;
      const len = Math.max(w, d);
      const dep = Math.min(w, d);
      // Work in the counter's own frame: guests sit on the side of the room.
      const base = b.frame.clone();
      const angle = along ? 0 : Math.PI / 2;
      b.frame = base.multiply(new THREE.Matrix4().makeRotationY(-angle));
      const front = new THREE.Vector3(0, 0, 1).transformDirection(b.frame);
      const guest = front.x * (size.width / 2 - x) + front.z * (size.depth / 2 - z) >= 0 ? 1 : -1;
      b.put(soft(len, 1.02, dep * 0.8, 0.05), p.bar, [0, 0.51, -guest * dep * 0.06]);
      b.put(soft(len + 0.08, 0.07, dep, 0.03), p.barTop, [0, 1.06, 0]);
      const slats = Math.min(60, Math.floor(len / 0.2));
      for (let i = 0; i < slats; i++) {
        b.put(block(0.05, 0.84, 0.03), p.barTop, [-len / 2 + (len * (i + 0.5)) / slats, 0.5, guest * dep * 0.35]);
      }
      const stools = Math.min(20, Math.floor(len / 0.75));
      for (let i = 0; i < stools; i++) {
        const sx = -len / 2 + (len * (i + 0.5)) / stools;
        const sz = guest * (dep / 2 + 0.24);
        b.put(cyl(0.17, 0.17, 0.07), p.chair, [sx, 0.74, sz]);
        b.put(cyl(0.025, 0.025, 0.7, 6), p.leg, [sx, 0.36, sz]);
        b.put(cyl(0.16, 0.18, 0.03), p.leg, [sx, 0.02, sz]);
      }
      // Coffee machine, till and a row of glasses.
      const bz = -guest * dep * 0.08;
      if (len > 1.4) {
        b.put(soft(0.62, 0.4, 0.4, 0.05), '#d7d2cf', [-len / 2 + 0.6, 1.3, bz]);
        b.put(soft(0.56, 0.08, 0.44, 0.02), p.leg, [-len / 2 + 0.6, 1.13, bz]);
        b.put(soft(0.32, 0.24, 0.04, 0.01), '#1f2937', [len / 2 - 0.45, 1.27, bz], [-0.35 * guest, 0, 0]);
      }
      for (let i = 0; i < Math.min(8, Math.floor(len * 2) - 2); i++) {
        b.put(cyl(0.035, 0.028, 0.13, 8), '#ffffff', [-0.2 + i * 0.1, 1.16, bz]);
      }
      break;
    }
    case FloorElementType.KITCHEN: {
      b.put(block(w, 0.02, d), '#d9dde0', [0, 0.025, 0]);
      const back = Math.min(0.65, d * 0.45);
      b.put(soft(w, 0.9, back, 0.03), '#c3c8cc', [0, 0.45, -d / 2 + back / 2]);
      b.put(block(w, 0.04, back), '#3b4046', [0, 0.92, -d / 2 + back / 2]);
      const pans = Math.min(5, Math.floor(w / 0.6));
      for (let i = 0; i < pans; i++) {
        const px = -w / 2 + (w * (i + 0.5)) / pans;
        b.put(cyl(0.17, 0.15, i % 2 ? 0.24 : 0.12), i % 2 ? '#d9d3cf' : '#c56a35', [px, 1.03, -d / 2 + back / 2]);
      }
      if (d > 1.5) {
        // Pass towards the room, plates waiting on it.
        const pass = Math.min(0.55, d * 0.25);
        b.put(soft(w * 0.8, 0.92, pass, 0.03), p.bar, [0, 0.46, d / 2 - pass / 2]);
        b.put(soft(w * 0.82, 0.05, pass + 0.06, 0.02), p.barTop, [0, 0.95, d / 2 - pass / 2]);
        for (let i = 0; i < Math.min(5, Math.floor(w)); i++) {
          b.put(cyl(0.13, 0.08, 0.03), '#ffffff', [-w * 0.3 + i * 0.4, 0.99, d / 2 - pass / 2]);
        }
      }
      if (!opts.lowWalls) {
        b.put(new THREE.CylinderGeometry(0.3, 0.75, 0.4, 4, 1, false, Math.PI / 4), '#9aa1a7', [0, 2.15, -d / 2 + back / 2 + 0.05], [0, 0, 0], [Math.min(1.6, w * 0.55), 1, 0.6]);
      }
      break;
    }
    case FloorElementType.PLANT: {
      const r = Math.min(w, d);
      b.put(cyl(0.42 * r, 0.32 * r, 0.75 * r), '#f1e4d3', [0, 0.375 * r, 0]);
      for (let i = 0; i < 9; i++) {
        const a = i * 2.4;
        const q = 0.36 * r * Math.sqrt(i / 9);
        b.put(new THREE.IcosahedronGeometry(0.3 * r, 1), GREENS[i % 4], [Math.cos(a) * q, r * (1.05 + ((i * 7) % 5) * 0.16), Math.sin(a) * q], [a, a, 0], [1, 0.8, 1]);
      }
      break;
    }
    case FloorElementType.STAIRS: {
      const along = d >= w; // climbs along the longer side, towards the back
      const run = Math.max(w, d);
      const wide = Math.min(w, d);
      b.frame = b.frame.clone().multiply(new THREE.Matrix4().makeRotationY(along ? 0 : Math.PI / 2));
      const rail = p.leg;
      if (opts.hasAbove) {
        const rise = zone.wallHeight + 0.3;
        const n = Math.max(6, Math.round(rise / 0.19));
        for (let i = 0; i < n; i++) {
          const top = ((i + 1) * rise) / n;
          const at = run / 2 - (run * (i + 0.5)) / n;
          b.put(block(wide, 0.06, run / n + 0.03), p.top, [0, top - 0.03, at]);
          b.put(block(wide * 0.9, Math.min(0.24, top - 0.05), 0.04), '#f1e9df', [0, top - 0.06 - Math.min(0.24, top - 0.05) / 2, at + run / n / 2 - 0.02]);
          if (i % 2 === 0) b.put(cyl(0.015, 0.015, 0.9, 6), rail, [wide / 2 - 0.03, top + 0.45, at]);
        }
        const length = Math.hypot(run, rise);
        const pitch = Math.atan2(rise, run);
        for (const sx of [-1, 1]) {
          b.put(block(0.05, 0.22, length), rail, [(sx * (wide - 0.04)) / 2, rise / 2 - 0.12, 0], [pitch, 0, 0]);
        }
        b.put(block(0.05, 0.05, length), p.top, [wide / 2 - 0.03, rise / 2 + 0.95, 0], [pitch, 0, 0]);
      } else {
        // Top storey: the stairwell with a railing on three sides.
        b.put(block(wide - 0.1, 0.01, run - 0.1), '#3b3230', [0, 0.02, 0]);
        const bars = Math.round(run / 0.3);
        for (let i = 0; i <= bars; i++) {
          b.put(cyl(0.015, 0.015, 0.9, 6), rail, [wide / 2, 0.45, -run / 2 + (run * i) / bars]);
        }
        b.put(block(0.05, 0.05, run), p.top, [wide / 2, 0.92, 0]);
        b.put(block(wide, 0.05, 0.05), p.top, [0, 0.92, run / 2]);
        b.put(cyl(0.015, 0.015, 0.9, 6), rail, [-wide / 2 + 0.03, 0.45, run / 2]);
      }
      break;
    }
    case FloorElementType.ELEVATOR: {
      const h = opts.lowWalls ? WALL_CUT : Math.min(2.4, zone.wallHeight);
      b.put(soft(w, h, d, 0.03), '#cfd4da', [0, h / 2, 0]);
      // Doors on the front (the bottom edge on the plan); rotate it to turn them.
      const doorH = h * 0.88;
      b.put(block(w * 0.8, doorH + 0.06, 0.02), '#5b6670', [0, doorH / 2 + 0.03, d / 2]);
      for (const side of [-1, 1]) b.put(block(w * 0.37, doorH, 0.03), '#9aa5ae', [side * w * 0.19, doorH / 2, d / 2 + 0.01]);
      break;
    }
    case FloorElementType.COLUMN: {
      const h = opts.lowWalls ? WALL_CUT : zone.wallHeight;
      b.put(soft(w, h, d, 0.04), fill('#cbd5e1'), [0, h / 2, 0]);
      break;
    }
    case FloorElementType.DECOR: // a rug, as on the 2D plan
      b.put(block(w, 0.015, d), '#a83f34', [0, 0.012, 0]);
      b.put(block(w * 0.86, 0.015, d * 0.86), '#f0b48a', [0, 0.016, 0]);
      b.put(block(w * 0.72, 0.015, d * 0.72), '#c9553a', [0, 0.02, 0]);
      b.put(cyl(0.22 * Math.min(w, d), 0.22 * Math.min(w, d), 0.015, 4), '#f0b48a', [0, 0.024, 0]);
      break;
    case FloorElementType.RECT:
      b.put(soft(w, 0.85, d, 0.04), fill('#e2e8f0'), [0, 0.425, 0]);
      break;
    default: // WALL, DOOR and WINDOW are handled with the walls; TEXT is a sign
      break;
  }
}

/** Direction a seat faces away from the table, in the table's own frame. */
function seatOutward(shape: TableShape, w: number, h: number, p: { x: number; y: number }): [number, number] {
  if (shape === TableShape.ROUND) {
    const l = Math.hypot(p.x - w / 2, p.y - h / 2) || 1;
    return [(p.x - w / 2) / l, (p.y - h / 2) / l];
  }
  if (p.y < 0) return [0, -1];
  if (p.y > h) return [0, 1];
  return p.x < 0 ? [-1, 0] : [1, 0];
}

function addTable(t: FloorPlanTable, zone: FloorZone, b: Batch, chairs: THREE.Matrix4[]): TableModel {
  const s = upm(zone);
  const w = t.width / s;
  const d = t.height / s;
  const c = elementCenter({ x: t.posX, y: t.posY, width: t.width, height: t.height, rotation: t.rotation });
  const angle = (t.rotation * Math.PI) / 180;
  const p = paletteOf(zone);
  const frame = frameAt(c.x / s, c.y / s, angle);
  b.frame = frame;
  const round = t.tableShape === TableShape.ROUND;

  if (round) {
    const r = Math.min(w, d) / 2;
    b.put(cyl(r, r, 0.05, 32), p.top, [0, 0.74, 0]);
    b.put(cyl(0.04, 0.04, 0.7, 10), p.leg, [0, 0.37, 0]);
    b.put(cyl(r * 0.5, r * 0.55, 0.03, 20), p.leg, [0, 0.03, 0]);
  } else {
    b.put(soft(w, 0.05, d, 0.02), p.top, [0, 0.74, 0]);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        b.put(block(0.05, 0.72, 0.05), p.leg, [sx * (w / 2 - 0.07), 0.36, sz * (d / 2 - 0.07)]);
      }
    }
  }

  // Same seats as the 2D plan (which works in centimetres), chairs tucked in.
  const helper = new THREE.Object3D();
  for (const seat of computeSeatPositions(t.tableShape, w * 100, d * 100, Math.min(t.capacity, 40))) {
    const [ox, oz] = seatOutward(t.tableShape, w * 100, d * 100, seat);
    helper.position.set(seat.x / 100 - w / 2 + ox * 0.05, 0, seat.y / 100 - d / 2 + oz * 0.05);
    helper.rotation.set(0, Math.atan2(ox, oz), 0);
    helper.updateMatrix();
    chairs.push(helper.matrix.clone().premultiply(frame));
  }
  return { table: t, x: c.x / s, z: c.y / s, angle, width: w, depth: d, round };
}

export function buildZoneModel(zone: FloorZone, opts: ZoneModelOptions): ZoneModel {
  const s = upm(zone);
  const width = zone.canvasWidth / s;
  const depth = zone.canvasHeight / s;
  const base = new Batch();
  const wallColor = zone.theme?.wall ?? DEFAULT_WALL;

  // Slab under the floor surface.
  base.put(block(width + 0.1, 0.24, depth + 0.1), '#b08968', [width / 2, -0.13, depth / 2]);

  const uppers = buildWalls(zone)
    .map((w) => addWall(w, wallColor, { width, depth }, base, opts.lowWalls))
    .filter((w): w is UpperWall => w !== null);

  const signs: ZoneModel['signs'] = [];
  for (const e of zone.elements) {
    addElement(e, zone, { width, depth }, base, opts);
    if (e.label?.trim()) {
      const c = elementCenter(e);
      signs.push({ text: e.label.trim(), at: [c.x / s, e.type === FloorElementType.TEXT ? 0.5 : 1.75, c.y / s] });
    }
  }

  const chairs: THREE.Matrix4[] = [];
  const tables = zone.tables.map((t) => addTable(t, zone, base, chairs));
  const geometry = base.build();
  return {
    width,
    depth,
    base: geometry,
    uppers,
    chairs,
    tables,
    signs,
    dispose: () => {
      geometry?.dispose();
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
  b.put(soft(0.4, 0.06, 0.38, 0.025), p.chair, [0, 0.45, 0]);
  b.put(soft(0.38, 0.3, 0.04, 0.02), p.chair, [0, 0.76, 0.19], [0.1, 0, 0]);
  for (const x of [-0.16, 0.16]) {
    for (const z of [-0.15, 0.16]) b.put(cyl(0.016, 0.013, 0.43, 6), p.leg, [x, 0.215, z]);
    b.put(cyl(0.013, 0.013, 0.22, 6), p.leg, [x, 0.57, 0.18]);
  }
  return b.build()!;
}

/** Tileable floor surfaces, drawn once; `size` is how many metres one tile covers. */
const surfaces = new Map<FloorMaterial, { texture: THREE.CanvasTexture; size: number }>();

export function floorSurface(material: FloorMaterial): { texture: THREE.CanvasTexture; size: number } {
  const cached = surfaces.get(material);
  if (cached) return cached;
  const px = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = px;
  const g = canvas.getContext('2d')!;
  // Deterministic noise: the same floor every time.
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const pick = (list: string[]) => list[Math.floor(rnd() * list.length)];
  let size = 2;

  if (material === 'WOOD') {
    const shades = ['#c58a5a', '#b67848', '#cf9766', '#ad7040', '#bd8253'];
    for (let r = 0; r < 8; r++) {
      const y = r * 32;
      const offset = (r % 2) * 64;
      for (let i = -1; i < 2; i++) {
        g.fillStyle = shades[(r * 2 + i + 6) % shades.length];
        g.fillRect(i * 128 + offset, y, 127, 31);
      }
      // The plank wrapping over the edge must match itself on both sides.
      if (offset) {
        g.fillStyle = shades[(r * 2 + 5) % shades.length];
        g.fillRect(192, y, 64, 31);
      }
    }
  } else if (material === 'TILE') {
    size = 1.2;
    g.fillStyle = '#d8cfc3';
    g.fillRect(0, 0, px, px);
    for (let x = 0; x < 2; x++) {
      for (let y = 0; y < 2; y++) {
        g.fillStyle = (x + y) % 2 ? '#f6efe4' : '#a9c4bf';
        g.fillRect(x * 128 + 2, y * 128 + 2, 124, 124);
      }
    }
  } else if (material === 'STONE') {
    size = 1.6;
    g.fillStyle = '#b8a893';
    g.fillRect(0, 0, px, px);
    for (let x = 0; x < 4; x++) {
      for (let y = 0; y < 4; y++) {
        g.fillStyle = pick(['#d8c9b4', '#cfbfa8', '#e0d3c0', '#c9b9a3']);
        g.fillRect(x * 64 + 2, y * 64 + 2, 60, 60);
      }
    }
  } else {
    const grass = material === 'GRASS';
    g.fillStyle = grass ? '#7fae63' : '#c9c6c1';
    g.fillRect(0, 0, px, px);
    const shades = grass ? ['#74a35a', '#8bba6e', '#6b9a52'] : ['#c4c1bc', '#cecbc6', '#bfbcb7'];
    for (let i = 0; i < 900; i++) {
      g.fillStyle = pick(shades);
      const r = grass ? 3 : 5;
      g.fillRect(rnd() * (px - r), rnd() * (px - r), r, r);
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 4;
  const surface = { texture, size };
  surfaces.set(material, surface);
  return surface;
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
