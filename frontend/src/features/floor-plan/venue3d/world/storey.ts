import * as THREE from 'three';
import { FloorZoneKind } from '../../../../types';
import type { ZoneMode } from '../arrange';
import { SLAB, buildWalls, type PlacedZone } from '../building';
import { LightField } from './field';
import { WHITE } from './furnish';
import { WALLS, lightOfBody, lightOfFlats, type Lamp, type LightPicture } from './light';
import { bodyMaterial, flatMaterial, putLight, tableMaterial, type BodyMaterial } from './material';
import { MeshBuilder, UNDER, geometryOf, join, nearFirst, type Part } from './mesh';
import { mood } from './mood';
import type { RoomModel } from './room';
import { SHARP, SheetBuilder, buildSheets, type SheetPart, type Sheets } from './sheets';
import { raiseWall } from './walls';

/**
 * Everything of one storey that stands still: furniture as one shape, floors
 * and walls as another, and the light that lies on them.
 */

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

/** One set of light pictures; a new one is worked out while the old one shows. */
export interface LightSet {
  body: LightPicture;
  flats: LightPicture;
}
const forget = (set: LightSet | null) => {
  set?.body.dispose();
  set?.flats.dispose();
};

/** Points the picture of the light on floors and walls may have. */
const MOST = 1024 * 1200;
/** How far the shade of a building reaches over the table, metres, and its lamps in the evening. */
const REACH = 5.5;
/** By day nothing falls on the side of the big lamp: there this much of the table is enough. */
const SUNNY = 0.6;
/** Over a corner and from not very high up, as one looks at a model on a table: from here one sees a storey first. */
export const VENUE_VIEW = new THREE.Vector3(0.624, 0.469, 0.624);
/** The table lies this far below the floor. */
const TABLE_AT = -0.158;

/** One storey as it is drawn. */
export class Storey {
  readonly group = new THREE.Group();
  readonly bounds: THREE.Box3;
  readonly walls: (MovingWall | null)[];
  /** Furniture that comes by itself, by the same numbers; see `RoomModel.pieces`. */
  readonly pieces: (string | undefined)[] = [];
  /** How far each wall stands right now. */
  readonly open: number[];
  readonly field: LightField;
  readonly lamps: Lamp[];
  readonly geometry: THREE.BufferGeometry;
  readonly material: BodyMaterial;
  readonly sheets: Sheets;
  light: LightSet | null = null;
  /** The light this one replaces, until it has faded. */
  before: LightSet | null = null;
  /** Which light is on show or on its way: the walls that stood when it was asked for. */
  lit = '';
  private looks: BodyMaterial[];
  private corners: number;
  /** Where the corners of the light field begin. */
  readonly spots: number;

  /** `stands`: right on the table, not on another storey. */
  constructor(readonly rooms: RoomIn[], stands: boolean) {
    const parts: Part[] = [];
    const flats: SheetPart[] = [];
    const walls: (MovingWall | null)[] = [null];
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
      for (const id of room.pieces) this.pieces[walls.push(null) - 1] = id;
      const move = (q: readonly number[]): [number, number, number] => [p.x + q[0], q[1], p.y + q[2]];
      for (const l of room.lamps) lamps.push({ ...l, at: move(l.at), to: l.to && move(l.to) });
    }
    this.walls = walls;
    this.open = walls.map(() => 1);
    this.lamps = lamps;
    const area = {
      x0: Math.min(...rooms.map((r) => r.placed.x)), z0: Math.min(...rooms.map((r) => r.placed.y)),
      x1: Math.max(...rooms.map((r) => r.placed.x + r.placed.width)), z1: Math.max(...rooms.map((r) => r.placed.y + r.placed.depth)),
    };
    this.field = new LightField(area);
    const shape = join(parts, this.field.spots.map((q) => q.at), this.field.spots.map((q) => q.n));
    this.corners = shape.position.length / 3;
    this.spots = this.corners - this.field.spots.length;
    nearFirst(shape, VENUE_VIEW.toArray());
    this.geometry = geometryOf(shape);
    this.geometry.computeBoundingBox();
    this.bounds = this.geometry.boundingBox!.clone();
    if (stands) {
      const table = new SheetBuilder();
      const [w, d] = [area.x1 - area.x0 + 2 * REACH, area.z1 - area.z0 + 2 * REACH];
      const pen = table.patch([area.x0 - REACH, TABLE_AT, area.z1 + REACH], [1, 0, 0], [0, 0, -1], w, d, SHARP.table);
      const sunny = w - REACH + SUNNY;
      pen.fill([0, 0, sunny, d], { tint: TABLE_TINT }, 0, 1).fill([sunny, 0, w, d], { tint: TABLE_TINT }, 0, 1);
      flats.push({ patches: table.patches, at: [0, 0, 0], walls: 0 });
    }
    this.sheets = buildSheets(flats, MOST);
    const open = { value: Array.from({ length: WALLS }, (_, i) => this.open[i] ?? 1) };
    this.material = bodyMaterial(open);
    this.looks = [this.material, flatMaterial(open)];
    const all = this.sheets.geometry.index!.count;
    this.add(this.geometry, this.looks[0]);
    this.add(this.part(0, all - (stands ? 12 : 0)), this.looks[1]);
    if (!stands) return;
    this.looks.push(tableMaterial());
    // Its shade fades out towards the rim: how far along it is, from 0 to 1.
    const { uv } = this.sheets.geometry.attributes;
    for (let i = uv.count - 8; i < uv.count; i++) uv.setXY(i, uv.getX(i) / (area.x1 - area.x0 + 2 * REACH), -uv.getY(i) / (area.z1 - area.z0 + 2 * REACH));
    const table = this.add(this.part(all - 12, 12), this.looks[2]);
    table.renderOrder = -1;
    table.onBeforeRender = () => table.geometry.setDrawRange(all - 12, mood.uDusk.value > 0 ? 12 : 6);
  }

  /** Some of the floors and walls by themselves. */
  private part(from: number, count: number): THREE.BufferGeometry {
    const { geometry: g } = this.sheets;
    const part = new THREE.BufferGeometry();
    for (const [name, a] of Object.entries(g.attributes)) part.setAttribute(name, a);
    part.setIndex(g.index);
    part.setDrawRange(from, count);
    return part;
  }

  private add(geometry: THREE.BufferGeometry, material: THREE.Material) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    this.group.add(mesh);
    return mesh;
  }

  /** Empty pictures for the next light. */
  blank(sharp: boolean): LightSet {
    const k = sharp ? 1 : 0.6;
    return { body: lightOfBody(this.corners), flats: lightOfFlats(this.sheets.width * k, this.sheets.height * k) };
  }

  /** Puts a finished light on show. */
  shine(set: LightSet) {
    forget(this.before);
    this.before = this.light;
    this.light = set;
    this.looks.forEach((m, i) => (i ? putLight(m.uniforms, set.flats, this.before?.flats ?? null) : putLight(m.uniforms, set.body, this.before?.body ?? null)));
  }

  /** Lets the old light fade; true while it does. */
  fade(by: number): boolean {
    if (!this.before) return false;
    const k = Math.min(1, this.material.uniforms.uFade.value + by);
    for (const m of this.looks) m.uniforms.uFade.value = k;
    if (k < 1) return true;
    forget(this.before);
    this.before = null;
    return false;
  }

  dispose() {
    forget(this.light);
    forget(this.before);
    this.light = this.before = null;
    for (const o of this.group.children) if (o instanceof THREE.Mesh && this.looks.includes(o.material)) o.geometry.dispose();
    this.sheets.geometry.dispose();
    this.sheets.spots.dispose();
    for (const m of this.looks) m.dispose();
  }
}
const TABLE_TINT = '#ddd1cc';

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
