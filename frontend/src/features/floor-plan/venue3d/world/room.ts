import * as THREE from 'three';
import { FloorElementType, FloorZoneKind, TableShape, type FloorMaterial, type FloorPlanTable, type FloorZone, type FurnitureStyle } from '../../../../types';
import { computeSeatPositions, seatOutward } from '../../geometry';
import { DEFAULT_WALL, FLOOR_TINT, floorOf, furnitureOf, paletteOf } from '../../palette';
import { hashOf, randomFrom } from '../../surfacePaint';
import { buildWalls, elementCenter, upm } from '../building';
import type { Seat } from '../life';
import { bar, behindBar } from './bar';
import { MeshBuilder, UNDER, once, type Paint, type Prefab, type Surface, type Vec3 } from './mesh';
import { column, fillOf, kitchen, lift, sideboard, stairs, terrace } from './fittings';
import { CHAIR_AT, TABLE_TOP, WHITE, bench, chair, frameAt, potted, rug, table, type Finish } from './furnish';
import { board, daylight, dress, onto, raiseWall, reserve, type RaisedWall } from './walls';
import { PIECE, WALLS, type Lamp } from './light';
import { SHARP, SheetBuilder, layTop, type Patch } from './sheets';

export interface Style extends Finish {
  /** The wall at the back. */
  accent: Paint;
  rug: string;
}

/** What the wall at the back is made of. */
const ACCENT: Record<FurnitureStyle, Omit<Paint, 'tint'>> = {
  WARM: { surface: 'brick', gloss: 0.12 }, DARK: { surface: 'painted', gloss: 0.15 }, LIGHT: { surface: 'painted', gloss: 0.15 }, COLORFUL: { surface: 'glazed', gloss: 0.5 },
};
export function styleOf(zone: FloorZone): Style {
  const p = paletteOf(zone);
  return {
    wood: { tint: p.wood, surface: 'wood', gloss: 0.3 }, dark: { tint: p.dark, surface: 'wood', gloss: 0.3 }, leg: { tint: p.leg, gloss: 0.4 },
    chair: { tint: p.chair, gloss: 0.35 }, bench: { tint: p.bench, gloss: 0.12 }, front: { tint: p.front, gloss: 0.35 },
    accent: { tint: p.accent, ...ACCENT[furnitureOf(zone)] }, rug: p.rug,
  };
}

/** What a floor is laid with. */
const FLOORS: Record<FloorMaterial, { surface: Surface; turn?: number; gloss?: number }> = {
  WOOD: { surface: 'oak', turn: Math.PI / 4, gloss: 0.25 },
  TILE: { surface: 'tiles', gloss: 0.3 },
  CONCRETE: { surface: 'concrete', gloss: 0.1 },
  STONE: { surface: 'paving', gloss: 0.1 },
  GRASS: { surface: 'grass' },
};
/** What plans of the first days had for a white wall. */
const OLD_WHITE = '#f4f0ea';
const wallPaint = (hex: string | undefined): Paint => ({ tint: !hex || hex.toLowerCase() === OLD_WHITE ? DEFAULT_WALL : hex, gloss: 0.12 });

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
  /** Seats without a chair of their own: somebody sits there on a bench. */
  benched: Set<Seat>;
}

export interface RoomModel {
  width: number;
  depth: number;
  /** Furniture, rims of walls and the board all of it stands on. */
  body: Prefab;
  /** The floor and the faces of the walls. */
  flats: Patch[];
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

/** Where the restaurant's name goes: on top of the wall at the back. */
export interface NamePlace {
  /** What the letters stand on, in the middle of the wall. */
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
  /** Where the floor of another room begins right behind this one: at x = 0, at its width, at z = 0, at its depth. */
  joins?: boolean[];
  /** On a storey with a great many tables the chairs are plainer: one sees them from further away. */
  crowded?: boolean;
}
export const GREEN = '*green';
export const LAMPS = '*lamps';

/** The board everything stands on is this thick, and its rim this round. */
const BOARD = 0.155;
const RIM = 0.011;

export function buildRoom(zone: FloorZone, opts: RoomOptions): RoomModel {
  const s = upm(zone);
  const width = zone.canvasWidth / s;
  const depth = zone.canvasHeight / s;
  const outdoors = zone.kind === FloorZoneKind.OUTDOOR;
  const f = styleOf(zone);
  const random = randomFrom(hashOf(zone.id));
  const b = new MeshBuilder();
  const flats = new SheetBuilder();
  const { turn, ...ground } = FLOORS[floorOf(zone)];
  // Floors that meet leave no rim of the board between them.
  const [x0, x1, z0, z1] = [RIM, width - RIM, RIM, depth - RIM].map((v, k) => (opts.joins?.[k] ? [0, width, 0, depth][k] : v));
  flats.patch([x0, 0, z1], [1, 0, 0], [0, 0, -1], x1 - x0, z1 - z0, SHARP.floor)
    .fill([0, 0, x1 - x0, z1 - z0], { ...ground, tint: FLOOR_TINT[floorOf(zone)] }, 0, undefined, turn);
  b.sway = UNDER;
  b.paint({ tint: '#f6f1ed' }).kerb(width, BOARD, depth, RIM, 0.5, opts.joins, { at: [width / 2, 0, depth / 2] });
  b.sway = 0;

  const walls: (MovingWall | null)[] = [null];
  const most = opts.walls ?? WALLS - 1;
  const raised: RaisedWall[] = [];
  const all = buildWalls(zone);
  for (const w of all) {
    const taken = (x: number, z: number) => all.some((o) => {
      const [dx, dz, c, n] = [x - o.cx, z - o.cy, Math.cos(o.angle), Math.sin(o.angle)];
      return o !== w && Math.abs(dx * c + dz * n) < o.length / 2 && Math.abs(dz * c - dx * n) < o.thickness / 2;
    });
    const r = raiseWall(b, flats, w, walls.length <= most ? walls.length : 0, { width, depth, taken }, (back) => ({ inside: back && !outdoors ? f.accent : wallPaint(zone.theme?.wall), outside: WHITE }));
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

  const signs: RoomModel['signs'] = [];
  const steam: Vec3[] = [];
  const lamps: Lamp[] = raised.flatMap(daylight);
  const low = outdoors || zone.wallHeight < 2.3;
  /** Something stands there: what hangs on the wall behind it would be lost. */
  const near = (x: number, z: number, r: number) => {
    for (const w of raised) {
      const { along, away } = onto(w, x, z);
      if (away < r * 0.75 + 0.6) reserve(w, along - r, along + r);
    }
  };
  /** What stands on the floor. */
  const solid: Thing[] = [];
  let plants = 0;
  for (const e of zone.elements) {
    const c = elementCenter(e);
    const [x, z, w, d] = [c.x / s, c.y / s, e.width / s, e.height / s];
    const r = Math.max(w, d) / 2;
    b.frame = flats.frame = frameAt(x, z, (e.rotation * Math.PI) / 180);
    if (e.label?.trim()) signs.push({ text: e.label.trim(), at: [x, e.type === FloorElementType.TEXT ? 0.5 : 1.75, z] });
    switch (e.type) {
      case FloorElementType.PLANT:
        piece(GREEN);
        potted(b, Math.min(w, d) / 2, plants++, { at: [0, 0, 0] });
        piece();
        solid.push({ x, z, r: 0.25 });
        break;
      case FloorElementType.DECOR:
        rug(b, w, d, f.rug);
        break;
      case FloorElementType.BAR:
        bar(b, flats, e, zone, f, steam);
        if (!low) behindBar(b, flats, e, zone, raised, f, lamps, random);
        near(x, z, r + 0.3);
        solid.push({ x, z, r });
        break;
      case FloorElementType.KITCHEN:
        kitchen(b, flats, w, d, f, steam, lamps, random, low);
        near(x, z, r + 0.3);
        solid.push({ x, z, r });
        break;
      case FloorElementType.STAIRS:
        stairs(b, w, d, f, zone.wallHeight, opts.hasAbove);
        near(x, z, r + 0.3);
        solid.push({ x, z, r });
        break;
      case FloorElementType.ELEVATOR:
        lift(b, w, d, zone.wallHeight);
        near(x, z, r + 0.3);
        solid.push({ x, z, r });
        break;
      case FloorElementType.COLUMN:
        column(b, w, d, zone.wallHeight, fillOf(e));
        break;
      case FloorElementType.RECT:
        sideboard(b, flats, w, d, f, fillOf(e));
        near(x, z, r + 0.2);
        solid.push({ x, z, r });
        break;
      default:
        break;
    }
  }

  const tables = zone.tables.map((t) => placeTable(t, s));
  if (!outdoors) for (const seat of benchesOf(raised, tables, solid)) {
    b.frame = seat.wall.face;
    // A bench is built with its back at z = 0.25, looking the other way.
    b.frame = b.frame.clone().multiply(new THREE.Matrix4().makeRotationY(Math.PI)).multiply(new THREE.Matrix4().makeTranslation(-(seat.from + seat.to) / 2, 0, -0.25));
    bench(b, seat.to - seat.from, f, seat.deep);
    seat.wall.bench = true;
  }
  if (!outdoors) {
    const slatted = dress(b, raised, (w) => w.outward[1] < -0.8, f, lamps, random);
    /** Is there room for a board on the floor in front of this place along a wall? */
    const room = (w: RaisedWall, along: number) => {
      const at = new THREE.Vector3(along, 0, 0.42).applyMatrix4(w.face);
      return at.x > 0.4 && at.z > 0.4 && at.x < width - 0.4 && at.z < depth - 0.4
        && !solid.some((q) => Math.hypot(q.x - at.x, q.z - at.z) < q.r + 0.35)
        && !tables.some((m) => Math.hypot(m.x - at.x, m.z - at.z) < Math.max(m.width, m.depth) / 2 + 0.75);
    };
    // What there is today stands next to a way in, or else in front of the slats.
    const doors = raised.filter((w) => w.tall && w.height > 2).flatMap((w) => w.shape.doors.flatMap((o) => [1, -1].map((k) => ({ w, along: o.center * w.inner + k * (o.length / 2 + 0.42) }))));
    const place = [...doors, ...slatted].find((q) => room(q.w, q.along));
    if (place) board(b, place.w, place.along, f);
  } else terrace(b, raised, f, lamps, random, () => piece(GREEN), () => piece(LAMPS));

  const seat = once(`chair ${f.dark.tint}${f.chair.tint}${f.leg.tint}${opts.crowded}`, () => chair(f, opts.crowded));
  for (const m of tables) {
    piece(m.table.id);
    b.frame = flats.frame = frameAt(m.x, m.z, m.angle);
    table(b, m.width, m.depth, m.round, f);
    layTop(flats, m.width, m.depth, TABLE_TOP, f.wood, { bevel: 0.006, round: m.round, wall: b.wall });
    b.frame = new THREE.Matrix4();
    // Chairs look the other way round than their guests, and nobody sets them down quite straight.
    for (const q of m.seats) if (!m.benched.has(q)) b.put(seat, { at: [q.x, 0, q.z], turn: [0, q.heading + Math.PI + (random() - 0.5) * 0.22, 0] });
  }
  piece();
  if (!outdoors) lamps.push(...spots(width, depth, tables));

  const back = raised.filter((w) => w.tall && w.height > 2 && w.outward[1] < -0.8).sort((p, q) => q.shape.length - p.shape.length)[0];
  return { width, depth, body: b.take(), flats: flats.patches, walls, pieces, name: back && !outdoors ? placeName(back) : null, tables, lamps, signs, steam };
}

interface Thing {
  x: number;
  z: number;
  r: number;
}

/** Lamps in a ceiling nobody sees: over the tables, or evenly where there are many. */
function spots(width: number, depth: number, tables: TableModel[]): Lamp[] {
  const most = 14;
  const at = tables.length && tables.length <= most ? tables.map((m) => [m.x, m.z]) : (() => {
    const n = Math.max(1, Math.round(Math.sqrt((most * width) / depth)));
    const k = Math.max(1, Math.floor(most / n));
    return Array.from({ length: n * k }, (_, i) => [((i % n) + 0.5) * (width / n), (Math.floor(i / n) + 0.5) * (depth / k)]);
  })();
  return at.map(([x, z]) => ({ at: [x, 2.35, z] as Vec3, day: 0, evening: 3.3, unseen: true }));
}

/** Where a table stands along a wall, close enough to sit on a bench there. Its seats on that side need no chair. */
function benchesOf(walls: RaisedWall[], tables: TableModel[], things: Thing[]) {
  const out: { wall: RaisedWall; from: number; to: number; deep: number }[] = [];
  for (const wall of walls) {
    if (!wall.tall || wall.height < 2) continue;
    const end = wall.shape.length / 2 - 0.02;
    const here = tables.flatMap((m) => {
      const turn = m.angle - wall.shape.angle;
      if (m.round || Math.abs(Math.sin(2 * turn)) > 0.1) return [];
      const straight = Math.abs(Math.cos(turn)) > 0.7;
      const [wide, across] = straight ? [m.width, m.depth] : [m.depth, m.width];
      const { along, away } = onto(wall, m.x, m.z);
      const gap = away - across / 2;
      const [from, to] = [Math.max(-end, along - wide / 2 - 0.12), Math.min(end, along + wide / 2 + 0.12)];
      if (gap < 0.42 || gap > 0.85 || to - from < wide * 0.9) return [];
      const seats = m.seats.filter((q) => onto(wall, q.x, q.z).away < gap);
      if (!seats.length || wall.shape.doors.some((o) => Math.abs(o.center * wall.inner - along) < (o.length + wide) / 2 + 0.1)) return [];
      if (things.some((q) => {
        const p = onto(wall, q.x, q.z);
        return p.away < 0.4 + q.r && p.along > from - q.r && p.along < to + q.r;
      })) return [];
      return [{ m, seats, from, to, gap }];
    }).sort((p, q) => p.from - q.from);
    let last: (typeof out)[number] | null = null;
    for (const t of here) {
      const deep = Math.min(0.6, Math.max(0.4, t.gap - 0.07));
      if (last && t.from - last.to < 0.7 && Math.abs(last.deep - deep) < 0.12) {
        last.to = Math.max(last.to, t.to);
        last.deep = Math.min(last.deep, deep);
      } else out.push((last = { wall, from: t.from, to: t.to, deep }));
      for (const q of t.seats) t.m.benched.add(q);
    }
  }
  return out;
}

/** Letters stand on the cut of the wall, like those on the roof of a cinema. */
function placeName({ shape: s, inner, id, height }: RaisedWall): NamePlace {
  return { at: [s.cx, height, s.cy], along: [Math.cos(s.angle) * inner, Math.sin(s.angle) * inner], width: s.length - 0.6, wall: id };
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
    spot.set(seat.x / 100 - w / 2 + ox * (CHAIR_AT - 0.1), 0, seat.y / 100 - d / 2 + oz * (CHAIR_AT - 0.1)).applyMatrix4(frame);
    return { x: spot.x, z: spot.z, heading: Math.atan2(ox, oz) - angle + Math.PI };
  });
  return { table: t, x: c.x / s, z: c.y / s, angle, width: w, depth: d, round: t.tableShape === TableShape.ROUND, seats, benched: new Set() };
}
