import * as THREE from 'three';
import { FloorZoneKind } from '../../../../types';
import type { ZoneMode } from '../arrange';
import { SLAB, buildWalls, type PlacedZone } from '../building';
import { LightField, type Rect } from './field';
import { WHITE } from './furnish';
import type { Lamp } from './light';
import { MeshBuilder, UNDER, type Part } from './mesh';
import { LitModel } from './model';
import type { RoomModel } from './room';
import { SheetBuilder, type SheetPart } from './sheets';
import { raiseWall } from './walls';

export interface RoomIn {
  placed: PlacedZone;
  mode: ZoneMode;
  room: RoomModel;
}

/** A wall that can sink, in the coordinates of the building. */
export interface MovingWall {
  outward: [number, number];
  /** Another room lies right behind it. */
  shared: boolean;
}

/** Points the picture of the light on floors and walls may have. */
const MOST = 1024 * 1200;
/** How far its shade reaches over the table, metres. */
const REACH = 5.5;
/** The table lies this far below the floor. */
const TABLE_AT = -0.158;

/** The rectangle around some zones of a storey. */
export const areaOf = (zones: PlacedZone[]): Rect => ({
  x0: Math.min(...zones.map((p) => p.x)), z0: Math.min(...zones.map((p) => p.y)),
  x1: Math.max(...zones.map((p) => p.x + p.width)), z1: Math.max(...zones.map((p) => p.y + p.depth)),
});

/** Everything of one storey that stands still. */
export class Storey extends LitModel {
  readonly walls: (MovingWall | null)[];
  /** Furniture that comes by itself, by the same numbers; see `RoomModel.pieces`. */
  readonly pieces: (string | undefined)[];
  /** How far each wall stands right now. */
  readonly open: number[];
  readonly lamps: Lamp[];

  /** `stands`: right on the table, not on another storey. */
  constructor(readonly rooms: RoomIn[], stands: boolean) {
    const parts: Part[] = [];
    const flats: SheetPart[] = [];
    const walls: (MovingWall | null)[] = [null];
    const pieces: (string | undefined)[] = [];
    const lamps: Lamp[] = [];
    for (const { placed: p, mode, room } of rooms) {
      const at: [number, number, number] = [p.x, 0, p.y];
      if (mode === 'closed' && p.zone.kind !== FloorZoneKind.OUTDOOR) {
        const shell = shellOf(p);
        parts.push({ shape: shell.body, at, walls: 0 });
        flats.push({ patches: shell.flats, at, walls: 0 });
        continue;
      }
      parts.push({ shape: room.body, at, walls: walls.length - 1 });
      flats.push({ patches: room.flats, at, walls: walls.length - 1 });
      for (const w of room.walls) {
        if (w) walls.push({ outward: w.outward, shared: leadsTo(p, w, rooms) });
      }
      for (const id of room.pieces) pieces[walls.push(null) - 1] = id;
      const move = (q: readonly number[]): [number, number, number] => [p.x + q[0], q[1], p.y + q[2]];
      for (const l of room.lamps) lamps.push({ ...l, at: move(l.at), to: l.to && move(l.to) });
    }
    const area = areaOf(rooms.map((r) => r.placed));
    super(parts, flats, new LightField(area), MOST, stands ? { area, y: TABLE_AT, reach: REACH } : null);
    this.walls = walls;
    this.pieces = pieces;
    this.open = walls.map(() => 1);
    this.lamps = lamps;
  }
}

/** Is there a room right behind this wall? Then it may not hide it. */
function leadsTo(p: PlacedZone, w: { outward: [number, number]; x: number; z: number; along: [number, number] }, rooms: RoomIn[]): boolean {
  let hits = 0;
  for (const k of [-0.8, -0.4, 0, 0.4, 0.8]) {
    const x = p.x + w.x + w.along[0] * k + w.outward[0] * 0.6;
    const z = p.y + w.z + w.along[1] * k + w.outward[1] * 0.6;
    if (rooms.some(({ placed: o }) => o !== p && x > o.x && x < o.x + o.width && z > o.y && z < o.y + o.depth)) hits++;
  }
  return hits >= 2;
}

/** Sides on which another floor of the storey begins right behind this one; see `RoomOptions.joins`. */
export function joinsOf(p: PlacedZone, all: PlacedZone[]): boolean[] {
  const ends = (o: PlacedZone) => [[o.x, o.x + o.width], [o.y, o.y + o.depth]];
  return [0, 1, 2, 3].map((side) => {
    const [across, far] = [side >> 1, side % 2];
    return all.some((o) => {
      const [a, b] = [ends(p), ends(o)];
      const [from, to] = [Math.max(a[1 - across][0], b[1 - across][0]), Math.min(a[1 - across][1], b[1 - across][1])];
      return Math.abs(a[across][far] - b[across][1 - far]) < 0.005 && to - from > 0.3;
    });
  });
}

/** A storey underneath another one: its walls from the outside, and the lid on them. */
function shellOf(p: PlacedZone) {
  const b = new MeshBuilder();
  const flats = new SheetBuilder();
  const { zone, width, depth } = p;
  for (const w of buildWalls(zone)) raiseWall(b, flats, w, 0, { width, depth, fixed: true }, () => ({ inside: WHITE, outside: WHITE, pane: { tint: '#8ea3aa', gloss: 0.9, glow: 1, behind: 'room' } }));
  b.frame = new THREE.Matrix4();
  b.sway = UNDER;
  b.paint(WHITE).box(width + 0.06, 0.155, depth + 0.06, 0.012, { at: [width / 2, -0.0785, depth / 2] }, 0.8);
  b.paint(WHITE).box(width + 0.14, SLAB - 0.12, depth + 0.14, 0.015, { at: [width / 2, zone.wallHeight + SLAB / 2 - 0.02, depth / 2] }, 0.8);
  return { body: b.take(), flats: flats.patches };
}
