import * as THREE from 'three';
import { FloorElementType, FloorZoneKind, TableShape, type FloorElement, type FloorMaterial, type FloorPlanTable, type FloorZone, type FurnitureStyle } from '../../../../types';
import { computeSeatPositions, seatOutward } from '../../geometry';
import { DEFAULT_WALL, FLOOR_TINT, floorOf, furnitureOf, paletteOf } from '../../palette';
import { hashOf, randomFrom } from '../../surfacePaint';
import { buildWalls, elementCenter, upm, type WallShape } from '../building';
import { counterFrame, type Seat } from '../life';
import { MeshBuilder, UNDER, type Paint, type Prefab, type Vec3 } from './mesh';
import { backbar, column, fillOf, garland, hedge, kitchen, lift, sideboard, stairs } from './fittings';
import { BRASS, CHINA, METAL, STEEL, WHITE, once, pendant, potted, railChair, rug, stool, table, tubChair, type Finish } from './furnish';
import { dress, raiseWall, reserve, type RaisedWall } from './walls';
import { PIECE, WALLS, type Lamp } from './light';
import type { FloorLook } from './material';

export interface Style extends Finish {
  /** The wall at the back. */
  accent: Paint;
  shade: Paint;
  rug: string;
}

type Stuff = Omit<Paint, 'tint'>;
const WOODEN: Stuff = { surface: 'wood', gloss: 0.1 };
const PLASTER: Stuff = { surface: 'painted' };
/** What the colours of a style are made of, where it is not wood. */
const STUFF: Record<FurnitureStyle, { top?: Stuff; bar?: Stuff; accent: Stuff; shade?: Stuff }> = {
  WARM: { accent: { surface: 'brick' } },
  DARK: { accent: PLASTER, shade: { gloss: 0.7 } },
  LIGHT: { accent: PLASTER },
  COLORFUL: { top: { gloss: 0.25 }, bar: { surface: 'glazed', gloss: 0.5 }, accent: { surface: 'glazed', gloss: 0.4 } },
};
export function styleOf(zone: FloorZone): Style {
  const p = paletteOf(zone);
  const of = STUFF[furnitureOf(zone)];
  const wood: Paint = { tint: p.wood, ...WOODEN };
  return {
    wood, top: { tint: p.top, ...(of.top ?? WOODEN) }, bar: { tint: p.bar, ...(of.bar ?? WOODEN) }, counter: { tint: p.barTop, gloss: 0.45 },
    leg: { ...METAL, tint: p.leg }, chair: { tint: p.chair, surface: 'weave' }, accent: { tint: p.accent, ...of.accent },
    shade: { tint: p.shade, ...(of.shade ?? { gloss: 0.3 }) }, rug: p.rug,
  };
}

const FLOORS: Record<FloorMaterial, Omit<FloorLook, 'tint'>> = {
  WOOD: { surface: 'oak', covers: 1.7, turn: Math.PI / 4 },
  TILE: { surface: 'tiles', covers: 2.4, turn: 0 },
  CONCRETE: { surface: 'concrete', covers: 3, turn: 0 },
  STONE: { surface: 'paving', covers: 2.4, turn: 0 },
  GRASS: { surface: 'grass', covers: 2, turn: 0 },
};
export const floorLook = (zone: FloorZone): FloorLook => ({ ...FLOORS[floorOf(zone)], tint: FLOOR_TINT[floorOf(zone)] });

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

export interface RoomModel {
  width: number;
  depth: number;
  /** Walls, furniture and the board they stand on. */
  body: Prefab;
  floor: FloorLook;
  /** By number: which way each moving wall faces. Entry 0 is unused. */
  walls: (MovingWall | null)[];
  /** What comes by itself, numbered on after the walls: tables by id, `GREEN` and `LAMPS`. */
  pieces: string[];
  name: NamePlace | null;
  tables: TableModel[];
  lamps: Lamp[];
  signs: { text: string; at: Vec3 }[];
  steam: Vec3[];
}

/** Where the restaurant's name goes: high on the wall at the back. */
export interface NamePlace {
  /** In the middle of what is free up there, on the face of the wall. */
  at: Vec3;
  /** The way letters run on the plan, as read from inside the room. */
  along: [number, number];
  /** Metres there are for them. */
  width: number;
  /** Number of the wall in this room. */
  wall: number;
}

export interface MovingWall {
  /** Points out of the room, on the plan. */
  outward: [number, number];
  /** Its middle and half its length along the plan, metres in the zone. */
  x: number;
  z: number;
  along: [number, number];
}

export interface RoomOptions {
  hasAbove: boolean;
  /** Most walls (and pieces) that may move; the rest are cut low. */
  walls?: number;
  /** Tables, plants and lamps can be brought in one after the other. */
  pieces?: boolean;
}
export const GREEN = '*green';
export const LAMPS = '*lamps';

const frameAt = (x: number, z: number, angle: number) => new THREE.Matrix4().makeRotationY(-angle).setPosition(x, 0, z);

export function buildRoom(zone: FloorZone, opts: RoomOptions): RoomModel {
  const s = upm(zone);
  const width = zone.canvasWidth / s;
  const depth = zone.canvasHeight / s;
  const outdoors = zone.kind === FloorZoneKind.OUTDOOR;
  const f = styleOf(zone);
  const random = randomFrom(hashOf(zone.id));
  const b = new MeshBuilder();

  // The board everything stands on ends flush with the walls: one clean white cut.
  b.sway = UNDER;
  b.paint(WHITE).box(width, 0.238, depth, 0, { at: [width / 2, -0.121, depth / 2] }, 0.8);
  b.sway = 0;

  const paintOf = (hex: string | undefined): Paint => ({ tint: hex ?? DEFAULT_WALL });
  const walls: (MovingWall | null)[] = [null];
  const most = opts.walls ?? WALLS - 1;
  const raised: RaisedWall[] = [];
  // A garden is fenced with bushes, not with a wall.
  const bushes = (w: WallShape) => outdoors && w.height <= 1.3;
  const all = buildWalls(zone);
  for (const w of all) {
    if (bushes(w)) continue;
    const r = raiseWall(b, w, walls.length <= most ? walls.length : 0, { width, depth }, (back) => ({ inside: back ? f.accent : paintOf(zone.theme?.wall), outside: WHITE }));
    if (r.id) walls.push({ outward: r.outward, x: w.cx, z: w.cy, along: [(Math.cos(w.angle) * w.length) / 2, (Math.sin(w.angle) * w.length) / 2] });
    raised.push(r);
  }

  const pieces: string[] = [];
  /** Shapes that follow belong to this piece; to none of them without a name. */
  const piece = (id?: string) => {
    b.wall = 0;
    if (!opts.pieces || !id) return;
    if (!pieces.includes(id) && walls.length + pieces.length <= most) pieces.push(id);
    if (pieces.includes(id)) b.wall = PIECE + walls.length + pieces.indexOf(id);
  };
  piece(GREEN);
  for (const w of all) if (bushes(w)) hedge(b, w, w.solids, f, random);
  piece();

  const signs: RoomModel['signs'] = [];
  const steam: Vec3[] = [];
  const lamps: Lamp[] = [];
  const low = outdoors || zone.wallHeight < 2.3;
  const near = (x: number, z: number, r: number) => {
    for (const w of raised) {
      const rx = x - w.shape.cx;
      const rz = z - w.shape.cy;
      const along = rx * Math.cos(w.shape.angle) + rz * Math.sin(w.shape.angle);
      const away = Math.abs(-rx * Math.sin(w.shape.angle) + rz * Math.cos(w.shape.angle));
      if (away < r * 0.75 + 0.6) reserve(w, along - r, along + r);
    }
  };
  /** What reaches up to where the name goes. */
  const tall: { x: number; z: number; r: number }[] = [];
  let plants = 0;
  for (const e of zone.elements) {
    const c = elementCenter(e);
    const [x, z, w, d] = [c.x / s, c.y / s, e.width / s, e.height / s];
    b.frame = frameAt(x, z, (e.rotation * Math.PI) / 180);
    if (e.label?.trim()) signs.push({ text: e.label.trim(), at: [x, e.type === FloorElementType.TEXT ? 0.5 : 1.75, z] });
    switch (e.type) {
      case FloorElementType.PLANT:
        piece(GREEN);
        potted(b, Math.min(w, d) / 2, plants++, { at: [0, 0, 0] });
        piece();
        break;
      case FloorElementType.DECOR:
        rug(b, w, d, f.rug);
        break;
      case FloorElementType.BAR:
        bar(b, e, zone, f, steam);
        if (!low) behindBar(b, e, zone, raised, f, random);
        near(x, z, Math.max(w, d) / 2 + 0.3);
        break;
      case FloorElementType.KITCHEN:
        kitchen(b, w, d, f, steam, lamps, random, low);
        near(x, z, Math.max(w, d) / 2 + 0.3);
        tall.push({ x, z, r: Math.max(w, d) / 2 });
        break;
      case FloorElementType.STAIRS:
        stairs(b, w, d, f, zone.wallHeight, opts.hasAbove);
        near(x, z, Math.max(w, d) / 2 + 0.3);
        tall.push({ x, z, r: Math.max(w, d) / 2 });
        break;
      case FloorElementType.ELEVATOR:
        lift(b, w, d, zone.wallHeight);
        near(x, z, Math.max(w, d) / 2 + 0.3);
        tall.push({ x, z, r: Math.max(w, d) / 2 });
        break;
      case FloorElementType.COLUMN:
        column(b, w, d, zone.wallHeight, fillOf(e));
        break;
      case FloorElementType.RECT:
        sideboard(b, w, d, f, fillOf(e));
        near(x, z, Math.max(w, d) / 2 + 0.2);
        break;
      default:
        break;
    }
  }
  dress(b, raised, (w) => w.outward[1] < -0.8, f, random);

  piece(LAMPS);
  if (outdoors) garland(b, width, depth, lamps);

  const chair = outdoors ? once(`rail ${zone.theme?.furniture}`, () => railChair(f)) : once(`tub ${zone.theme?.furniture}`, () => tubChair(f));
  const tables = zone.tables.map((t) => {
    const m = placeTable(t, s);
    piece(t.id);
    b.frame = frameAt(m.x, m.z, m.angle);
    table(b, m.width, m.depth, m.round, f);
    b.frame = new THREE.Matrix4();
    // Chairs look the other way round than their guests.
    for (const q of m.seats) b.put(chair, { at: [q.x, 0, q.z], turn: [0, q.heading + Math.PI, 0] });
    piece(LAMPS);
    if (!outdoors && zone.wallHeight >= 2.5) {
      const long = Math.max(m.width, m.depth);
      for (const k of long > 1.4 ? [-0.27, 0.27] : [0]) {
        const a = m.angle + (m.width >= m.depth ? 0 : Math.PI / 2);
        const at: Vec3 = [m.x + Math.cos(a) * k * long, 1.92, m.z + Math.sin(a) * k * long];
        pendant(b, at[0], at[1], at[2], zone.wallHeight, METAL);
        lamps.push([at[0], at[1] + 0.02, at[2], 1]);
      }
    }
    return m;
  });

  const back = raised.filter((w) => w.tall && w.outward[1] < -0.8).sort((p, q) => q.shape.length - p.shape.length)[0];
  return { width, depth, body: b.take(), floor: floorLook(zone), walls, pieces, name: back && !outdoors ? placeName(back, tall) : null, tables, lamps, signs, steam };
}

/** Letters stand between these heights. */
const NAME_FROM = 2.2;
const NAME_MIDDLE = 2.46;

function placeName(w: RaisedWall, tall: { x: number; z: number; r: number }[]): NamePlace | null {
  const { shape: s, inner } = w;
  if (s.height < 2.6) return null;
  const [c, n] = [Math.cos(s.angle), Math.sin(s.angle)];
  let free: [number, number][] = [[-s.length / 2, s.length / 2]];
  const without = (from: number, to: number) => {
    free = free.flatMap((f): [number, number][] => [[f[0], Math.min(f[1], from)], [Math.max(f[0], to), f[1]]]).filter((f) => f[1] > f[0]);
  };
  for (const o of [...s.windows, ...s.doors]) if (o.z1 > NAME_FROM) without(o.center - o.length / 2 - 0.1, o.center + o.length / 2 + 0.1);
  for (const { x, z, r } of tall) {
    const [dx, dz] = [x - s.cx, z - s.cy];
    if (Math.abs(dz * c - dx * n) < r + 0.6) without(dx * c + dz * n - r, dx * c + dz * n + r);
  }
  const best = free.sort((p, q) => q[1] - q[0] - (p[1] - p[0]))[0];
  if (!best || best[1] - best[0] < 1.4) return null;
  const middle = (best[0] + best[1]) / 2;
  const out = inner * (s.thickness / 2 + 0.02);
  return { at: [s.cx + c * middle - n * out, NAME_MIDDLE, s.cy + n * middle + c * out], along: [c * inner, n * inner], width: best[1] - best[0] - 0.4, wall: w.id };
}

export function placeTable(t: FloorPlanTable, s: number): TableModel {
  const w = t.width / s;
  const d = t.height / s;
  const c = elementCenter({ x: t.posX, y: t.posY, width: t.width, height: t.height, rotation: t.rotation });
  const angle = (t.rotation * Math.PI) / 180;
  const frame = frameAt(c.x / s, c.y / s, angle);
  const spot = new THREE.Vector3();
  // Same seats as the 2D plan (which works in centimetres), chairs tucked in.
  const seats = computeSeatPositions(t.tableShape, w * 100, d * 100, Math.min(t.capacity, 40)).map((seat): Seat => {
    const [ox, oz] = seatOutward(t.tableShape, w * 100, d * 100, seat);
    spot.set(seat.x / 100 - w / 2 + ox * 0.1, 0, seat.y / 100 - d / 2 + oz * 0.1).applyMatrix4(frame);
    return { x: spot.x, z: spot.z, heading: Math.atan2(ox, oz) - angle + Math.PI };
  });
  return { table: t, x: c.x / s, z: c.y / s, angle, width: w, depth: d, round: t.tableShape === TableShape.ROUND, seats };
}

/** Bottles on the wall at the barman's back, when there is one within reach. */
function behindBar(b: MeshBuilder, e: FloorElement, zone: FloorZone, walls: RaisedWall[], f: Finish, random: () => number) {
  const c = counterFrame(e, zone);
  for (const w of walls) {
    if (!w.tall) continue;
    const s = w.shape;
    if (Math.abs(Math.sin(s.angle - c.angle)) > 0.1) continue;
    const [dx, dz] = [s.cx - c.x, s.cy - c.z];
    const away = (dx * c.nx + dz * c.nz) * -c.guest;
    const along = -dx * Math.cos(s.angle) - dz * Math.sin(s.angle);
    if (away < c.depth / 2 || away > c.depth / 2 + 1.7 || Math.abs(along) > s.length / 2) continue;
    const free = w.free.map((r): [number, number] => [Math.max(r[0], along - c.length / 2), Math.min(r[1], along + c.length / 2)]).sort((p, q) => q[1] - q[0] - (p[1] - p[0]))[0];
    if (!free || free[1] - free[0] < 0.9) continue;
    const length = Math.min(free[1] - free[0], 3.2);
    const middle = (free[0] + free[1]) / 2;
    backbar(b, w, middle, length, f, random);
    reserve(w, middle - length / 2 - 0.2, middle + length / 2 + 0.2);
    return;
  }
}

function bar(b: MeshBuilder, e: FloorElement, zone: FloorZone, f: Finish, steam: Vec3[]) {
  const { x, z, angle, length: len, depth: dep, guest: g } = counterFrame(e, zone);
  b.frame = frameAt(x, z, angle);
  const front = g * dep * 0.36;
  // A plinth, slats along the front, a stone top.
  b.paint({ tint: '#3a3633' }).box(len - 0.06, 0.1, dep * 0.7, 0.01, { at: [0, 0.05, 0] });
  b.paint({ tint: '#5b4a3b' }).box(len, 0.78, dep * 0.7, 0.012, { at: [0, 0.49, 0] }, 0.5);
  if (f.bar.surface === 'glazed') b.paint(f.bar).box(len + 0.02, 0.76, 0.03, 0.006, { at: [0, 0.49, front] }, 0.4);
  else {
    b.paint(f.bar);
    const n = Math.min(90, Math.round(len / 0.085));
    for (let i = 0; i < n; i++) b.box(0.052, 0.76, 0.036, 0.007, { at: [-len / 2 + (len * (i + 0.5)) / n, 0.49, front + g * 0.012] }, 0.5);
    for (const k of [-1, 1]) b.box(0.03, 0.76, dep * 0.7, 0.006, { at: [(k * len) / 2, 0.49, 0] }, 0.4);
  }
  b.paint(f.counter).slab(len + 0.1, 0.055, dep + 0.04, 0.05, { at: [0, 0.88, 0] }, 0.01);
  b.paint(BRASS).cyl(0.018, 0.018, len - 0.1, 8, { at: [-len / 2 + 0.05, 0.2, front + g * 0.13], turn: [0, 0, -Math.PI / 2] });
  const stools = Math.min(20, Math.floor(len / 0.85));
  const seat = once(`stool ${f.chair.tint}${f.leg.tint}`, () => stool(f));
  for (let i = 0; i < stools; i++) b.put(seat, { at: [-len / 2 + (len * (i + 0.5)) / stools, 0, g * (dep / 2 + 0.3)] });
  const y = 0.935;
  const back = -g * dep * 0.12;
  if (len > 1.4) {
    const mx = -len / 2 + 0.62;
    b.paint({ tint: '#e8e4dc', gloss: 0.5 }).slab(0.66, 0.3, 0.4, 0.05, { at: [mx, y + 0.06, back] }, 0.03);
    b.paint(METAL).box(0.6, 0.06, 0.42, 0.01, { at: [mx, y + 0.03, back] });
    b.paint(STEEL).box(0.62, 0.02, 0.36, 0.004, { at: [mx, y + 0.37, back] });
    for (const k of [-0.15, 0.15]) {
      b.paint(METAL).cyl(0.035, 0.035, 0.05, 12, { at: [mx + k, y + 0.17, back - g * 0.21] });
      b.tube([[mx + k, y + 0.18, back - g * 0.23], [mx + k, y + 0.17, back - g * 0.36]], 0.012, 6);
    }
    b.paint(CHINA);
    for (let i = 0; i < 8; i++) b.lathe([[0, 0], [0.026, 0], [0.036, 0.05], [0.031, 0.05], [0.022, 0.012], [0, 0.012]], 10, { at: [mx - 0.24 + (i % 4) * 0.15, y + 0.38, back + (i < 4 ? -0.08 : 0.07)] });
    b.paint(METAL).cyl(0.07, 0.055, 0.2, 14, { at: [mx + 0.52, y, back] });
    b.paint({ tint: '#d9d2c4', gloss: 0.6 }).cyl(0.085, 0.05, 0.13, 14, { at: [mx + 0.52, y + 0.2, back] });
    steam.push(new THREE.Vector3(mx, y + 0.5, back).applyMatrix4(b.frame).toArray() as Vec3);
    // The till.
    const tx = len / 2 - 0.5;
    b.paint(METAL).slab(0.2, 0.02, 0.18, 0.03, { at: [tx, y, back] });
    b.cyl(0.018, 0.018, 0.12, 8, { at: [tx, y + 0.015, back] });
    b.box(0.34, 0.23, 0.02, 0.008, { at: [tx, y + 0.23, back], turn: [g * 0.28, 0, 0] });
    b.paint({ tint: '#ffd9ae', glow: 0.8 }).box(0.31, 0.2, 0.004, 0, { at: [tx, y + 0.233, back - g * 0.011], turn: [g * 0.28, 0, 0] });
  }
  if (len > 2.6) {
    // Cakes on stands, and a jar.
    ['#a9623f', '#ecd8ad', '#6e3f2c'].forEach((tint, k) => {
      const cx = -0.25 + k * 0.4;
      if (cx > len / 2 - 0.9) return;
      b.paint(CHINA).lathe([[0, 0], [0.07, 0], [0.075, 0.008], [0.018, 0.022], [0.018, 0.085], [0.15, 0.096], [0.155, 0.106], [0, 0.108]], 18, { at: [cx, y, 0] });
      b.paint({ tint }).lathe([[0.112, 0.107], [0.115, 0.115], [0.115, 0.18], [0.105, 0.188], [0, 0.19]], 18, { at: [cx, y, 0] });
      b.paint({ tint: '#fff6ea' }).lathe([[0.085, 0.189], [0.09, 0.196], [0.07, 0.207], [0, 0.209]], 14, { at: [cx, y, 0] });
      b.paint({ tint: '#b8322f', gloss: 0.5 }).ball(0.017, 7, { at: [cx, y + 0.222, 0] });
    });
  }
}
