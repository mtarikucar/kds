import * as THREE from 'three';
import { lightOfBody, lightOfFlats, type LightCare, type LightJob, type LightPicture } from '../../floor-plan/venue3d/world/light';
import { putLight, tableMaterial, type BodyMaterial } from '../../floor-plan/venue3d/world/material';
import { rootTint } from '../../floor-plan/venue3d/world/mesh';
import { Neighbours, legs, raise, slabs } from './houses';
import { ROAD, unfold, within, type Point, type TownFile, type TownMap } from './map';
import { NOTHING, groundMaterial, houseMaterial, townLook, waterMaterial, type TownMaterial } from './material';
import { Movers } from './movers';
import { paintGlow, paintGround } from './paint';
import type { Room } from './path';
import { FRONT, TownPen, type Spot } from './pen';
import { fill, landMesh, leaning, reliefOf, type Relief } from './relief';
import { siteOf, type Site } from './site';
import { plant, treesOf } from './trees';

/** The real neighbourhood of a venue as a model on the table of the studio. */

/** Free space around the disc in the pictures of the ground, metres. */
const MARGIN = 20;
const RIM = '#e6ddd3';
/** The disc is this thick under its lowest place. */
const PLATE = 16;
/** The shade of the disc reaches this far over the table. */
const REACH = 260;
/** The ground this far around the venue is painted once more, sharper. */
const NEAR = 120;
export const CITY_CARE: LightCare = { suns: 28, rounds: 0, all: 48 };

/** `fine`: with sharper pictures of the ground, for devices that have room for them. */
export interface TownCare {
  fine: boolean;
}

const patch = (position: number[], normal: number[], spot: number[], tint: [number, number, number], index: number[]) => {
  const g = new THREE.BufferGeometry();
  const n = position.length / 3;
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(position), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(normal), 3));
  g.setAttribute('spot', new THREE.BufferAttribute(new Float32Array(spot), 2));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(spot), 2));
  g.setAttribute('tint', new THREE.BufferAttribute(new Uint8Array(Array.from({ length: n }, () => [...tint, 0]).flat()), 4, true));
  g.setAttribute('aux', new THREE.BufferAttribute(new Uint8Array(n * 4), 4));
  g.setIndex(index);
  return g;
};

/** Some of the faces of a shape by themselves; the corners stay where they are, and with them their light. */
function some(g: THREE.BufferGeometry, from: number, count: number): THREE.BufferGeometry {
  const out = new THREE.BufferGeometry();
  for (const [name, a] of Object.entries(g.attributes)) out.setAttribute(name, a);
  out.setIndex(g.index);
  out.setDrawRange(from, count);
  return out;
}

interface Piece {
  geometry: THREE.BufferGeometry;
  spots: THREE.BufferGeometry;
}

export class Town {
  /** Turned until the street in front of the venue lies towards +z. */
  readonly group = new THREE.Group();
  readonly map: TownMap;
  readonly relief: Relief;
  readonly site: Site;
  readonly look = townLook();
  /** Metres from the ground under the venue up to the roof of its house, and down to the table. */
  readonly roof: number;
  readonly under: number;
  private near: Neighbours;
  private level: number;
  private base: number;
  private houses!: { drawn: THREE.BufferGeometry; lit: THREE.BufferGeometry; material: TownMaterial; own: TownMaterial };
  private ownHouse: THREE.Mesh | null = null;
  private tableMesh!: THREE.Mesh;
  private land!: Piece & { material: TownMaterial };
  private water: (Piece & { material: TownMaterial }) | null = null;
  private table!: Piece & { material: BodyMaterial };
  private pictures: { body: LightPicture; flats: LightPicture[] } | null = null;
  private movers!: Movers;
  private reach: number;
  private bounds = new THREE.Box3();

  private constructor(file: TownFile) {
    const map = (this.map = unfold(file));
    this.relief = reliefOf(map);
    this.near = new Neighbours(map.houses);
    this.site = siteOf(map, this.near);
    this.reach = map.radius + MARGIN;
    const lowest = map.land.flat(2).reduce((n, [x, z]) => Math.min(n, this.relief(x, z)), Infinity);
    this.base = Math.min(lowest, map.sea ?? Infinity) - PLATE;
    this.level = this.relief(...this.site.venue);
    this.under = this.level - this.base;
    this.roof = map.houses[map.own]?.height ?? 0;
    const { look } = this;
    look.uRadius.value = map.radius;
    look.uReach.value = this.reach;
    look.uVenue.value.set(...this.site.venue);
    look.uLevel.value = this.level;
    look.uReachNear.value = NEAR;
    this.group.rotation.y = this.site.turn;
    this.stand(new THREE.Vector3());
  }

  /** Building it takes a while: a piece at a time, so that no frame has to wait for long. */
  static *build(file: TownFile, care: TownCare): Generator<undefined, Town> {
    const town = new Town(file);
    yield;
    yield* town.make(care);
    return town;
  }

  private *make({ fine }: TownCare): Generator<undefined, void> {
    const { map, relief, reach, base, group, look, near, site: { venue } } = this;
    const spotOf = (x: number, z: number) => [x / (2 * reach) + 0.5, z / (2 * reach) + 0.5];
    const own = map.houses[map.own];

    // ---- everything that stands
    const pen = new TownPen();
    yield* raise(pen, map.houses.filter((h) => h !== own), near, relief, venue);
    yield;
    yield* plant(pen, yield* treesOf(map, near), relief, venue);
    yield;
    const sea = map.sea ?? 0;
    pen.seed = pen.front = 0;
    const wet = (p: Point) => map.water.some((w) => within(p, w));
    slabs(pen, map.decks.filter((d) => d[0].some(wet)), () => sea + 1.1, 1.6, '#d2c8bc', sea - 1);
    // A bridge climbs from the bank to its full height.
    const over = (x: number, z: number) => {
      const bank = Math.min(...map.land.map((s) => distance([x, z], s)));
      const k = Math.min(1, bank / 42);
      return relief(x, z) + (sea + 5.6 - relief(x, z)) * k * k * (3 - 2 * k);
    };
    slabs(pen, map.bridges, over, 1.3, '#c9c0b7', sea - 1);
    legs(pen, map.roads.filter((r) => r.bridge && r.kind !== ROAD.foot), over, sea, wet);
    this.skirt(pen, sea);
    // The house of the venue comes last: it is drawn by itself.
    const others = pen.mark;
    if (own) yield* raise(pen, [own], near, relief, venue);
    yield;
    const { drawn, lit } = pen.done();
    drawn.computeBoundingBox();
    this.bounds.copy(drawn.boundingBox!);
    this.houses = { drawn, lit, material: houseMaterial(look), own: houseMaterial(look, true) };
    yield;

    // ---- the ground
    const { position, normal, index } = yield* landMesh(map, relief);
    yield;
    const spots: number[] = [];
    for (let i = 0; i < position.length; i += 3) spots.push(...spotOf(position[i], position[i + 2]));
    const land = new THREE.BufferGeometry();
    land.setAttribute('position', new THREE.BufferAttribute(position, 3));
    land.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
    land.setAttribute('spot', new THREE.BufferAttribute(new Float32Array(spots), 2));
    const n = position.length / 3;
    const tint = rootTint('#c3b9ae');
    land.setAttribute('tint', new THREE.BufferAttribute(new Uint8Array(Array.from({ length: n }, () => [...tint, 0]).flat()), 4, true));
    land.setAttribute('aux', new THREE.BufferAttribute(new Uint8Array(n * 4), 4));
    land.setIndex(new THREE.BufferAttribute(index, 1));
    this.land = { geometry: land, spots: this.lattice((x, z) => relief(x, z), true), material: groundMaterial(look) };
    yield;
    const painted = (canvas: HTMLCanvasElement) => {
      const t = new THREE.CanvasTexture(canvas);
      t.colorSpace = THREE.SRGBColorSpace;
      t.flipY = false;
      t.anisotropy = 8;
      return t;
    };
    const size = fine ? 2048 : 1024;
    look.uPaint.value = painted(paintGround(map, size, reach));
    yield;
    look.uPaintNear.value = painted(paintGround(map, size, NEAR, venue));
    yield;
    look.uGlow.value = painted(paintGlow(map, size / 2, reach));
    yield;

    // ---- water
    if (map.sea !== null && map.water.length) {
      const at: number[] = [];
      const faces: number[] = [];
      const spot: number[] = [];
      for (const shape of map.water) {
        const { at: corners, faces: f } = fill(shape);
        const first = at.length / 3;
        for (const [x, z] of corners) {
          at.push(x, sea, z);
          spot.push(...spotOf(x, z));
        }
        faces.push(...f.map((i) => i + first));
      }
      const geometry = patch(at, at.map((_, i) => (i % 3 === 1 ? 1 : 0)), spot, rootTint('#5d8a8c'), faces);
      this.water = { geometry, spots: this.lattice(() => sea, false), material: waterMaterial(look) };
    }

    // ---- the table under it
    const wide = map.radius + REACH;
    const quad = [[-wide, wide], [wide, wide], [wide, -wide], [-wide, -wide]];
    const level = (spot: number[]) => patch(quad.flatMap(([x, z]) => [x, base, z]), quad.flatMap(() => [0, 1, 0]), spot, rootTint('#ddd1cc'), [0, 1, 2, 0, 2, 3]);
    this.table = { geometry: level([0, 0, 1, 0, 1, 1, 0, 1]), spots: level([-1, -1, 1, -1, 1, 1, -1, 1]), material: tableMaterial() };
    this.bounds.expandByPoint(new THREE.Vector3(-map.radius, base, -map.radius)).expandByPoint(new THREE.Vector3(map.radius, base, map.radius));

    const add = (geometry: THREE.BufferGeometry, material: THREE.Material, order = 0) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.frustumCulled = false;
      mesh.renderOrder = order;
      group.add(mesh);
      return mesh;
    };
    this.tableMesh = add(this.table.geometry, this.table.material, -1);
    const { drawn: all, material, own: opening } = this.houses;
    add(some(all, 0, others), material);
    if (own) this.ownHouse = add(some(all, others, all.index!.count - others), opening);
    add(this.land.geometry, this.land.material, 1);
    if (this.water) add(this.water.geometry, this.water.material, 2);
    yield;
    this.movers = new Movers(map, venue, look, (x, z) => (map.sea !== null && wet([x, z]) ? over(x, z) : relief(x, z)));
    group.add(this.movers.group);
  }

  /** Puts the ground under the venue at a place of the world. */
  stand(at: THREE.Vector3) {
    const { group, level, site: { venue } } = this;
    group.position.set(venue[0], level, venue[1]).applyEuler(group.rotation).negate().add(at);
    group.updateMatrixWorld(true);
  }

  /** The middle of the disc from the venue, on its ground. */
  get middle(): THREE.Vector3 {
    const { venue: [x, z] } = this.site;
    return new THREE.Vector3(-x, 0, -z).applyEuler(this.group.rotation);
  }

  /** 0: bare ground, 1: all of the town stands. */
  set grown(k: number) {
    this.look.uGrown.value = k;
  }

  /** Makes room for the venue: the houses around it sink, its own is taken down from the roof, and at last the ground goes. */
  clear(room: Room | null) {
    const { look, level, roof, ownHouse } = this;
    look.uSunk.value = room ? room.sunk : NOTHING;
    look.uClear.value = room?.gone || NOTHING;
    const open = room?.open ?? 0;
    // Chimneys and what else stands on the roof are part of it.
    const top = roof + 6;
    look.uCut.value = open ? level + top - open * (top + 1) : 1e4;
    if (ownHouse) ownHouse.visible = open < 1;
    // Through the hole in the ground one would see how dark it is under the disc. Nobody sees past its rim any more by then.
    this.tableMesh.visible = !room?.gone;
  }

  /** One step in time for all that drives and sails. */
  step(dt: number) {
    const { uSunk, uGrown } = this.look;
    this.movers.step(dt, Math.max(0, uSunk.value), uGrown.value > 0.8);
  }

  /** The cut around the disc and the quay along the water. */
  private skirt(pen: TownPen, sea: number) {
    const { map, relief, base } = this;
    pen.floor = base;
    pen.far = -1;
    pen.front = 0;
    const R = map.radius;
    const wall = (a: [number, number], b: [number, number], low: number, topA: number, topB: number) => pen.face([[b[0], low, b[1]], [a[0], low, a[1]], [a[0], topA, a[1]], [b[0], topB, b[1]]] as Spot[]);
    /** The cut runs round without corners. */
    const round = (a: Point, b: Point, low: number, topA: number, topB: number) => {
      const at = ([x, z]: Point, y: number) => pen.corner([x, y, z], [x, 0, z]);
      const [i, j, k, l] = [at(b, low), at(a, low), at(a, topA), at(b, topB)];
      pen.triangle(i, j, k);
      pen.triangle(i, k, l);
    };
    const onRim = ([x, z]: [number, number]) => Math.hypot(x, z) > R - 0.8;
    for (const shape of map.land) for (const ring of shape) ring.forEach((a, i) => {
      const b = ring[(i + 1) % ring.length];
      const rim = onRim(a) && onRim(b);
      const steps = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 16));
      for (let k = 0; k < steps; k++) {
        const at = (s: number): [number, number] => [a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s];
        const [p, q] = [at(k / steps), at((k + 1) / steps)];
        pen.paint(rim ? RIM : '#c7bcb0', 0.12);
        pen.front = rim ? FRONT.cut : FRONT.none;
        (rim ? round : wall)(p, q, rim ? base : sea - 0.5, relief(...p), relief(...q));
      }
    });
    for (const shape of map.water) for (const ring of shape) ring.forEach((a, i) => {
      const b = ring[(i + 1) % ring.length];
      if (!onRim(a) || !onRim(b)) return;
      pen.paint('#6fa3a3', 0.5);
      pen.front = FRONT.cut;
      round(a, b, base, sea, sea);
    });
  }

  /**
   * The whole square as a net, for the light: it goes on under the water and
   * past the rim, so nothing bleeds in from there. A bent one has its knots
   * where the land has its corners: a little beside them it would lie in its
   * own shade.
   */
  private lattice(height: (x: number, z: number) => number, bent: boolean): THREE.BufferGeometry {
    const { reach, relief, map: { ground: { from, step, size } } } = this;
    const knots = bent ? [-reach, ...Array.from({ length: size }, (_, i) => from + i * step).filter((v) => Math.abs(v) < reach), reach] : [-reach, reach];
    const n = knots.length - 1;
    const at: number[] = [];
    const normal: number[] = [];
    const spot: number[] = [];
    const index: number[] = [];
    for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
      const [x, z] = [knots[i], knots[j]];
      at.push(x, height(x, z), z);
      normal.push(...(bent ? leaning(relief, x, z) : [0, 1, 0]));
      spot.push(x / reach, z / reach);
      if (i < n && j < n) {
        const a = j * (n + 1) + i;
        index.push(a, a + 1, a + n + 1, a + 1, a + n + 2, a + n + 1);
      }
    }
    return patch(at, normal, spot, [255, 255, 255], index);
  }

  /** The pictures that have to be on the graphics chip before all of it can be drawn. */
  get paint(): THREE.Texture[] {
    const { uPaint, uPaintNear, uGlow } = this.look;
    return [uPaint, uPaintNear, uGlow].flatMap(({ value }) => value ?? []);
  }

  /** Light for all of it. */
  job(surfaces: THREE.Texture): LightJob {
    const { houses, land, water, table, group } = this;
    const matrix = group.matrixWorld.clone();
    this.pictures = {
      body: lightOfBody(houses.drawn.attributes.position.count),
      flats: [lightOfFlats(1024, 1024), lightOfFlats(512, 512), ...(water ? [lightOfFlats(512, 512)] : [])],
    };
    const flat = (g: Piece, i: number) => ({ geometry: g.geometry, spots: g.spots, matrix, light: this.pictures!.flats[i], open: [] });
    // A disc is as wide whichever way it is turned.
    const bounds = new THREE.Box3().setFromCenterAndSize(this.bounds.getCenter(new THREE.Vector3()).applyMatrix4(matrix), this.bounds.getSize(new THREE.Vector3()));
    return {
      bodies: [{ geometry: houses.lit, matrix, light: this.pictures.body, open: [] }],
      flats: [{ ...flat(land, 0), bent: true }, flat(table, 1), ...(water ? [flat(water, 2)] : [])],
      lamps: [], bounds, surfaces, spread: 2.4,
    };
  }

  /** Puts the finished light on show. */
  shine() {
    const { pictures: p, houses, land, table, water, movers } = this;
    if (!p) return;
    putLight(houses.material.uniforms, p.body, null);
    putLight(houses.own.uniforms, p.body, null);
    putLight(land.material.uniforms, p.flats[0], null);
    putLight(table.material.uniforms, p.flats[1], null);
    if (water) putLight(water.material.uniforms, p.flats[2], null);
    movers.light(p.flats[0], water ? p.flats[2] : null);
  }

  get info() {
    const count = (g?: THREE.BufferGeometry) => (g ? { triangles: g.index!.count / 3, corners: g.attributes.position.count } : null);
    return { houses: count(this.houses.drawn), land: count(this.land.geometry), water: count(this.water?.geometry), base: this.base, ...this.movers.count };
  }

  dispose() {
    this.movers.dispose();
    for (const o of this.group.children) if (o instanceof THREE.Mesh) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); }
    for (const p of [this.houses, this.land, this.table, this.water]) for (const g of Object.values(p ?? {})) if (g instanceof THREE.BufferGeometry) g.dispose();
    for (const t of this.paint) t.dispose();
    this.pictures?.body.dispose();
    for (const f of this.pictures?.flats ?? []) f.dispose();
  }
}

/** Metres from a place to the edge of a shape; 0 on it. */
function distance([x, z]: Point, shape: Point[][]): number {
  if (within([x, z], shape)) return 0;
  let least = Infinity;
  for (const r of shape) r.forEach(([a, b], i) => {
    const [c, d] = r[(i + 1) % r.length];
    const [u, v] = [c - a, d - b];
    const k = Math.max(0, Math.min(1, ((x - a) * u + (z - b) * v) / (u * u + v * v || 1)));
    least = Math.min(least, Math.hypot(x - a - u * k, z - b - v * k));
  });
  return least;
}
