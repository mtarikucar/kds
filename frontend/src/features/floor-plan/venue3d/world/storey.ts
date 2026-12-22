import * as THREE from 'three';
import { FloorZoneKind } from '../../../../types';
import type { ZoneMode } from '../arrange';
import { SLAB, buildWalls, type PlacedZone } from '../building';
import { WHITE } from './furnish';
import { lightOfBody, lightOfGround, type Ground, type Lamp } from './light';
import { bodyMaterial, groundGeometry, groundMaterial, type BodyMaterial, type GroundMaterial, type Tile } from './material';
import { MeshBuilder, UNDER, geometryOf, join, type Part, type Vec3 } from './mesh';
import type { RoomModel } from './room';
import type { Island, Rect } from './street';
import { raiseWall } from './walls';

/**
 * Everything of one storey that stands still, as one shape with one light: its
 * rooms, and on the ground the street around them.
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

/** Light at chest height, on a grid over the storey. */
export class LightField {
  readonly spots: Vec3[] = [];
  private cols: number;
  private rows: number;
  private values: Float32Array | null = null;

  constructor(private area: Rect, cell = 0.7, height = 1.12) {
    this.cols = Math.max(2, Math.ceil((area.x1 - area.x0) / cell) + 1);
    this.rows = Math.max(2, Math.ceil((area.z1 - area.z0) / cell) + 1);
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        this.spots.push([area.x0 + ((area.x1 - area.x0) * c) / (this.cols - 1), height, area.z0 + ((area.z1 - area.z0) * r) / (this.rows - 1)]);
      }
    }
  }

  /** Four numbers for each spot. Spots inside a wall know nothing: their neighbours answer for them. */
  fill(values: Float32Array) {
    const { cols, rows } = this;
    const known = (i: number) => values[i * 4] > 0.03;
    for (let turn = 0; turn < 4; turn++) {
      const found: [number, number[]][] = [];
      for (let i = 0; i < cols * rows; i++) {
        if (known(i)) continue;
        const [c, r] = [i % cols, Math.floor(i / cols)];
        const near = [[-1, 0], [1, 0], [0, -1], [0, 1]]
          .filter(([dc, dr]) => c + dc >= 0 && c + dc < cols && r + dr >= 0 && r + dr < rows)
          .map(([dc, dr]) => i + dc + dr * cols)
          .filter(known);
        if (near.length) found.push([i, [0, 1, 2, 3].map((k) => near.reduce((s, j) => s + values[j * 4 + k], 0) / near.length)]);
      }
      if (!found.length) break;
      for (const [i, v] of found) values.set(v, i * 4);
    }
    this.values = values;
  }

  /** Light at a place of the plan: sky, sun, lamps, thrown back. */
  at(x: number, z: number, out: Float32Array, o: number) {
    const v = this.values;
    if (!v) {
      out[o] = 0.72;
      out[o + 1] = 0.55;
      out[o + 2] = 0.6;
      out[o + 3] = 0.2;
      return;
    }
    const { area, cols, rows } = this;
    const u = Math.min(cols - 1.001, Math.max(0, ((x - area.x0) / (area.x1 - area.x0)) * (cols - 1)));
    const w = Math.min(rows - 1.001, Math.max(0, ((z - area.z0) / (area.z1 - area.z0)) * (rows - 1)));
    const [c, r] = [Math.floor(u), Math.floor(w)];
    const [fu, fw] = [u - c, w - r];
    const i = (r * cols + c) * 4;
    const j = i + cols * 4;
    for (let k = 0; k < 4; k++) {
      out[o + k] = (v[i + k] * (1 - fu) + v[i + 4 + k] * fu) * (1 - fw) + (v[j + k] * (1 - fu) + v[j + 4 + k] * fu) * fw;
    }
  }
}

/** One set of light pictures; a new one is worked out while the old one shows. */
export interface LightSet {
  body: THREE.WebGLRenderTarget;
  grounds: THREE.WebGLRenderTarget[];
}

const boundsOf = (g: THREE.BufferGeometry) => {
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g.boundingBox!;
};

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
  light: LightSet | null = null;
  /** The light this one replaces, until it has faded. */
  before: LightSet | null = null;
  /** Which light is on show or on its way: the walls that stood when it was asked for. */
  lit = '';
  private grounds: { area: Rect; y: number; mesh: THREE.Mesh<THREE.BufferGeometry, GroundMaterial> }[] = [];
  private corners: number;
  /** Where the corners of the light field begin. */
  readonly spots: number;

  constructor(readonly rooms: RoomIn[], readonly island: Island | null) {
    const parts: Part[] = [];
    const walls: (MovingWall | null)[] = [null];
    const tiles: Tile[] = [];
    const lamps: Lamp[] = [];
    for (const { placed: p, mode, room } of rooms) {
      const closed = mode === 'closed' && p.zone.kind !== FloorZoneKind.OUTDOOR;
      parts.push({ shape: closed ? shellOf(p) : room.body, at: [p.x, 0, p.y], walls: closed ? 0 : walls.length - 1 });
      if (closed) continue;
      for (const w of room.walls) {
        if (w) walls.push({ outward: w.outward, shared: leadsTo(p, w, rooms) });
      }
      for (const id of room.pieces) this.pieces[walls.push(null) - 1] = id;
      tiles.push({ x: p.x, z: p.y, width: room.width, depth: room.depth, y: 0, look: room.floor });
      for (const [x, y, z, power] of room.lamps) lamps.push([p.x + x, y, p.y + z, power]);
    }
    if (island) {
      parts.push({ shape: island.body, at: [0, 0, 0], walls: 0 });
      lamps.push(...island.lamps);
    }
    this.walls = walls;
    this.open = walls.map(() => 1);
    this.lamps = lamps;
    const own = around(rooms);
    const area = island?.edge ?? own;
    this.field = new LightField(area);
    const shape = join(parts, this.field.spots);
    this.corners = shape.position.length / 3;
    this.spots = this.corners - this.field.spots.length;
    this.geometry = geometryOf(shape);
    this.bounds = boundsOf(this.geometry).clone();
    this.material = bodyMaterial();
    const body = new THREE.Mesh(this.geometry, this.material);
    body.frustumCulled = false;
    this.group.add(body);
    if (tiles.length) this.ground(tiles, own, 0);
    if (island) this.ground(island.tiles, island.edge, island.tiles[0].y);
  }

  private ground(tiles: Tile[], area: Rect, y: number) {
    const mesh = new THREE.Mesh(groundGeometry(tiles), groundMaterial({ x: area.x0, z: area.z0, width: area.x1 - area.x0, depth: area.z1 - area.z0 }));
    this.grounds.push({ area, y, mesh });
    this.group.add(mesh);
  }

  /** Empty pictures for the next light. */
  blank(sharp: boolean): LightSet {
    return {
      body: lightOfBody(this.corners),
      grounds: this.grounds.map(({ area }) => lightOfGround(area.x1 - area.x0, area.z1 - area.z0, sharp ? 64 : 36, sharp ? 1024 : 512)),
    };
  }

  groundsFor(set: LightSet, y: number): Ground[] {
    return this.grounds.map(({ area, y: own }, i) => ({ x: area.x0, z: area.z0, width: area.x1 - area.x0, depth: area.z1 - area.z0, y: y + own, light: set.grounds[i] }));
  }

  /** Puts a finished light on show. */
  shine(set: LightSet) {
    this.before?.body.dispose();
    this.before?.grounds.forEach((g) => g.dispose());
    this.before = this.light;
    this.light = set;
    const old = this.before ?? set;
    const put = (u: BodyMaterial['uniforms'] | GroundMaterial['uniforms'], now: THREE.WebGLRenderTarget, then: THREE.WebGLRenderTarget) => {
      u.uLight.value = now.texture;
      u.uBefore.value = then.texture;
      u.uFade.value = this.before ? 0 : 1;
    };
    put(this.material.uniforms, set.body, old.body);
    this.grounds.forEach((g, i) => put(g.mesh.material.uniforms, set.grounds[i], old.grounds[i]));
  }

  /** Lets the old light fade; true while it does. */
  fade(by: number): boolean {
    if (!this.before) return false;
    const { uFade } = this.material.uniforms;
    uFade.value = Math.min(1, uFade.value + by);
    for (const g of this.grounds) g.mesh.material.uniforms.uFade.value = uFade.value;
    if (uFade.value < 1) return true;
    this.before.body.dispose();
    this.before.grounds.forEach((g) => g.dispose());
    this.before = null;
    return false;
  }

  dispose() {
    for (const set of [this.light, this.before]) {
      set?.body.dispose();
      set?.grounds.forEach((g) => g.dispose());
    }
    this.light = this.before = null;
    this.geometry.dispose();
    this.material.dispose();
    for (const g of this.grounds) {
      g.mesh.geometry.dispose();
      g.mesh.material.dispose();
    }
  }
}

const around = (rooms: RoomIn[]): Rect => ({
  x0: Math.min(...rooms.map((r) => r.placed.x)),
  z0: Math.min(...rooms.map((r) => r.placed.y)),
  x1: Math.max(...rooms.map((r) => r.placed.x + r.placed.width)),
  z1: Math.max(...rooms.map((r) => r.placed.y + r.placed.depth)),
});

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

/** A storey underneath another one: its walls from the outside, and the lid on them. */
function shellOf(p: PlacedZone) {
  const b = new MeshBuilder();
  const { zone, width, depth } = p;
  const wall = { tint: '#f0ebe2' };
  for (const w of buildWalls(zone)) raiseWall(b, w, 0, { width, depth }, () => ({ inside: wall, outside: wall, pane: { tint: '#8ea3aa', gloss: 0.9, glow: 1, behind: 'room' } }), true);
  b.frame = new THREE.Matrix4();
  b.sway = UNDER;
  b.paint(WHITE).box(width + 0.1, 0.24, depth + 0.1, 0.012, { at: [width / 2, -0.125, depth / 2] }, 0.8);
  b.paint(WHITE).box(width + 0.24, SLAB - 0.06, depth + 0.24, 0.015, { at: [width / 2, zone.wallHeight + SLAB / 2 - 0.05, depth / 2] }, 0.8);
  return b.take();
}
