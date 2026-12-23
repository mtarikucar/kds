import * as THREE from 'three';
import { randomFrom } from '../../surfacePaint';
import { PAVEMENT, figure, guestLook, settle, stride, type Figure } from '../life';
import { lightOfBody, lightOfFlats, type Lamp, type LightJob } from './light';
import { bodyMaterial, putLight, tableMaterial } from './material';
import { geometryOf, join, nearFirst, type Part, type Prefab } from './mesh';
import { VENUE_VIEW, type LightSet } from './model';
import { SheetBuilder, buildSheets, type Sheets } from './sheets';
import { ROAD, TAR, type StreetPlan } from './street';
import { SADDLE, VEHICLES } from './vehicles';

/** Who and what passes by a venue. Company for the picture, no data. */

const { PI, abs, ceil, exp, floor, max, min, round, sin } = Math;
const smooth = (k: number) => {
  const t = min(1, max(0, k));
  return t * t * (3 - 2 * t);
};

/** How the vehicles stand while their light is worked out: far enough apart to leave each other the sun. */
const COLUMNS = 3;
const [APART, ROWS] = [7, 4.2];
/** How far the shade of one reaches: to the left, where the big lamp throws it, to the right, back and front. */
const SHADE = { left: 2.1, right: 0.9, back: 1.5, front: 1.75 };

/** Looking the other way is half a turn, not a mirror: writing stays readable. */
function turned(s: Prefab): Prefab {
  const [position, normal] = [s.position.slice(), s.normal.slice()];
  for (let i = 0; i < position.length; i += 3) {
    position[i] *= -1;
    position[i + 2] *= -1;
  }
  for (let i = 0; i < normal.length; i += 4) {
    normal[i] *= -1;
    normal[i + 2] *= -1;
  }
  return { ...s, position, normal, index: s.index.slice() };
}

/**
 * Every kind of vehicle, looking right and looking left, in one shape. It is
 * lit once, standing on an open road; whatever drives by is a stretch of it,
 * with the shade it threw there.
 */
export class Fleet {
  readonly geometry: THREE.BufferGeometry;
  readonly sheets: Sheets;
  readonly light: LightSet;
  /** Is its light worked out? */
  ready = false;
  private paint = bodyMaterial();
  private shade = tableMaterial(new THREE.Color(TAR.tint));
  private lamps: Lamp[] = [];
  /** Looking right and left in turn: where it stands, and its stretches of the shapes. */
  private slots: { x: number; z: number; body: THREE.BufferGeometry; shade: THREE.BufferGeometry }[] = [];

  /** All of them at once would hold up the picture: one after the other, a piece each time somebody asks. */
  static *make(): Generator<undefined, Fleet> {
    const shapes: Prefab[] = [];
    for (const { make } of VEHICLES) {
      const right = make();
      yield;
      const left = turned(right);
      for (const shape of [right, left]) nearFirst(shape, VENUE_VIEW.toArray());
      shapes.push(right, left);
      yield;
    }
    return new Fleet(shapes);
  }

  private constructor(shapes: Prefab[]) {
    const ranges: [from: number, count: number][] = [];
    const parts: Part[] = [];
    const ground = new SheetBuilder();
    let from = 0;
    VEHICLES.forEach(({ half }, kind) => [false, true].forEach((left) => {
      const n = kind * 2 + (left ? 1 : 0);
      const [x, z] = [(n % COLUMNS) * APART, floor(n / COLUMNS) * ROWS];
      const shape = shapes[n];
      ranges.push([from, shape.index.length]);
      from += shape.index.length;
      parts.push({ shape, at: [x, 0, z], walls: 0 });
      const [w, d] = [2 * half + SHADE.left + SHADE.right, SHADE.back + SHADE.front];
      ground.patch([x - half - SHADE.left, 0, z + SHADE.front], [1, 0, 0], [0, 0, -1], w, d, 14).fill([0, 0, w, d], TAR);
      // Its lamps shine on the road; a little light comes down from those of the street.
      const way = left ? -1 : 1;
      this.lamps.push({ at: [x + way * (half + 0.42), 0.5, z], day: 0, evening: 0.32 }, { at: [x + way * 0.4, 3.6, z - 1.6], day: 0, evening: 2 });
    }));
    const all = join(parts);
    this.geometry = geometryOf(all);
    this.geometry.computeBoundingBox();
    this.sheets = buildSheets([{ patches: ground.patches, at: [0, 0, 0], walls: 0 }], 512 * 512);
    this.light = { body: lightOfBody(all.position.length / 3), flats: lightOfFlats(this.sheets.width, this.sheets.height) };
    putLight(this.paint.uniforms, this.light.body, null);
    putLight(this.shade.uniforms, this.light.flats, null);
    // Its shade fades out towards the rim: how far along it is, from 0 to 1.
    const { uv } = this.sheets.geometry.attributes;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, i % 4 === 1 || i % 4 === 2 ? 1 : 0, i % 4 > 1 ? 1 : 0);
    ranges.forEach(([start, count], n) => {
      const [x, z] = [(n % COLUMNS) * APART, floor(n / COLUMNS) * ROWS];
      this.slots.push({ x, z, body: stretch(this.geometry, start, count, [x, 0.7, z], 1.9), shade: stretch(this.sheets.geometry, n * 6, 6, [x, 0, z], 4) });
    });
  }

  job(surfaces: THREE.Texture): LightJob {
    const [matrix, open] = [new THREE.Matrix4(), []];
    const { geometry, sheets, light, lamps } = this;
    return {
      bodies: [{ geometry, matrix, light: light.body, open }],
      flats: [{ geometry: sheets.geometry, spots: sheets.spots, matrix, light: light.flats, open }],
      lamps, bounds: geometry.boundingBox!.clone(), surfaces,
    };
  }

  /** Vehicle `kind` for the picture; its shape is shared by all of them. */
  one(kind: number, left: boolean): Ride {
    const { x, z, body, shade } = this.slots[kind * 2 + (left ? 1 : 0)];
    const group = new THREE.Group();
    const under = new THREE.Mesh(shade, this.shade);
    under.renderOrder = 1;
    group.add(new THREE.Mesh(body, this.paint), under);
    return { group, x, z };
  }

  dispose() {
    for (const { body, shade } of this.slots) [body, shade].forEach((g) => g.dispose());
    for (const g of [this.geometry, this.sheets.geometry, this.sheets.spots]) g.dispose();
    for (const t of [this.light.body, this.light.flats]) t.dispose();
    this.paint.dispose();
    this.shade.dispose();
  }
}

/** Something to drive with; `x`, `z`: its middle in its own coordinates. */
interface Ride {
  group: THREE.Group;
  x: number;
  z: number;
}

function stretch(all: THREE.BufferGeometry, from: number, count: number, middle: [number, number, number], r: number) {
  const g = new THREE.BufferGeometry();
  for (const [name, a] of Object.entries(all.attributes)) g.setAttribute(name, a);
  g.setIndex(all.index);
  g.setDrawRange(from, count);
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(...middle), r);
  return g;
}

interface Walker {
  f: Figure;
  right: boolean;
  phase: number;
  speed: number;
  /** How far beside the usual path. */
  side: number;
  /** Seconds until this one sets off again. */
  wait: number;
}

interface Driver {
  kind: number;
  right: boolean;
  x: number;
  speed: number;
  ride: Ride;
  rider: Figure | null;
}

/** Metres between the middles of two vehicles in one lane. */
const GAP = 3.7;

export class Traffic {
  /** In the coordinates of the building. */
  readonly figures: Figure[] = [];
  /** 0..1: everybody grows out of the ground when the street appears. */
  here = 1;
  readonly group = new THREE.Group();
  readonly drivers: Driver[] = [];
  private walkers: Walker[] = [];
  private seller: Figure | null = null;
  /** Seconds until the next one comes, by lane. */
  private gaps = [0.5, 3];
  private random = randomFrom(7);
  private clock = 0;
  private last = -1;

  constructor(private plan: Pick<StreetPlan, 'edge' | 'lanes' | 'paths' | 'seller'>, private fleet: Pick<Fleet, 'one'>) {
    const { edge, seller } = plan;
    const width = edge.x1 - edge.x0;
    const n = min(9, max(2, round(width / 3)));
    for (let i = 0; i < n; i++) {
      const w = this.walker(i % 2 === 0);
      // Spread out, so that nobody walks through anybody else.
      w.f.x = edge.x0 + (width * (floor(i / 2) + 0.25 + this.random() * 0.5)) / ceil(n / 2);
      this.walkers.push(w);
    }
    if (seller) {
      const f = (this.seller = figure({ ...guestLook(this.random), top: '#f0e8dc', wear: 'shirt', apron: true, apronTint: '#a8402f', hairStyle: 'crop', beard: true, glasses: false }));
      [f.x, f.z, f.heading] = seller;
      f.floor = PAVEMENT;
    }
    this.list();
  }

  private walker(right: boolean): Walker {
    const f = figure(guestLook(this.random));
    f.floor = PAVEMENT;
    f.heading = right ? PI / 2 : -PI / 2;
    return { f, right, phase: this.random() * 6, speed: right ? 1.12 : 1.02, side: (this.random() - 0.5) * 0.24, wait: 0 };
  }

  private list() {
    const riders = this.drivers.flatMap((d) => d.rider ?? []);
    this.figures.splice(0, this.figures.length, ...this.walkers.map((w) => w.f), ...(this.seller ? [this.seller] : []), ...riders);
  }

  update(dt: number) {
    this.clock += dt;
    this.walk(dt);
    if (this.seller) this.sell(this.seller, dt);
    this.drive(dt);
    for (const f of this.figures) f.blink = max(0, 1 - abs(((this.clock + f.look.size * 997) % (3.4 + ((f.look.size * 31) % 1.6))) - 0.09) / 0.09);
  }

  private walk(dt: number) {
    const { edge, paths } = this.plan;
    for (const w of this.walkers) {
      const { f, right } = w;
      if (w.wait > 0) {
        w.wait -= dt;
        f.grown = 0;
        continue;
      }
      const step = w.speed * f.look.size * dt;
      f.x += right ? step : -step;
      w.phase += step * 6.2;
      stride(f, w.phase, 1 - exp(-18 * dt));
      f.z = paths[right ? 0 : 1] + w.side + sin(f.x * 0.7 + w.side * 20) * 0.05;
      f.turn = sin(this.clock * 0.5 + w.side * 40) * 0.35;
      f.grown = this.here * smooth(min(f.x - edge.x0, edge.x1 - f.x) / 0.55);
      if (right ? f.x > edge.x1 : f.x < edge.x0) {
        const next = this.walker(right);
        next.f.x = right ? edge.x0 : edge.x1;
        next.f.z = f.z;
        next.f.grown = 0;
        next.wait = 0.5 + this.random() * 3;
        Object.assign(w, next);
        this.list();
      }
    }
  }

  private sell(f: Figure, dt: number) {
    const t = this.clock;
    f.grown = this.here;
    settle(f, sin(t * 0.35) > 0.55
      ? { armR: 1.9 + sin(t * 5) * 0.2, elbowR: 0.8, armL: 0.7, elbowL: 0.9, turn: sin(t * 0.8) * 0.5, nod: -0.08 }
      : { armL: 0.75 + sin(t * 2) * 0.1, armR: 0.75 - sin(t * 2.3) * 0.12, elbowL: 0.9, elbowR: 1, nod: 0.16, turn: sin(t * 0.4) * 0.3 }, 1 - exp(-6 * dt));
  }

  /** Brings the food. */
  private rider(right: boolean): Figure {
    const f = figure({ ...guestLook(this.random), top: '#c8612f', wear: 'hoodie', hat: 'helmet', glasses: false });
    f.heading = right ? PI / 2 : -PI / 2;
    f.grown = 0;
    f.rides = true;
    settle(f, { hipL: 1.15, hipR: 1.15, kneeL: 1.25, kneeR: 1.25, armL: 1.4, armR: 1.4, elbowL: 0.2, elbowR: 0.2, spreadL: 0.05, spreadR: 0.05, lean: 0.12 }, 1);
    return f;
  }

  private setOff(right: boolean) {
    const { edge } = this.plan;
    // Not two of a kind in a row.
    const kind = (this.last + 1 + floor(this.random() * (VEHICLES.length - 1))) % VEHICLES.length;
    this.last = kind;
    const { open } = VEHICLES[kind];
    const ride = this.fleet.one(kind, !right);
    this.group.add(ride.group);
    this.drivers.push({ kind, right, x: right ? edge.x0 : edge.x1, speed: open ? 4.6 : 3.4 + this.random() * 0.5, ride, rider: open ? this.rider(right) : null });
    if (open) this.list();
  }

  private drive(dt: number) {
    const { edge, lanes } = this.plan;
    const { drivers } = this;
    for (const right of [true, false]) {
      const lane = right ? 0 : 1;
      if ((this.gaps[lane] -= dt) <= 0) {
        this.setOff(right);
        this.gaps[lane] = (edge.x1 - edge.x0) / 9 + 2 + this.random() * 6;
      }
      // Who is in front sets the pace.
      drivers.filter((d) => d.right === right).sort((a, b) => (right ? b.x - a.x : a.x - b.x)).forEach((d, i, row) => {
        const ahead = row[i - 1];
        const free = ahead ? max(0, (abs(ahead.x - d.x) - GAP) * 2 + ahead.speed) : d.speed;
        d.x += (right ? 1 : -1) * min(d.speed, free) * dt;
      });
    }
    for (let i = drivers.length - 1; i >= 0; i--) {
      const d = drivers[i];
      if (d.right ? d.x < edge.x1 : d.x > edge.x0) continue;
      this.group.remove(d.ride.group);
      drivers.splice(i, 1);
      if (d.rider) this.list();
    }
    for (const { kind, right, x, ride, rider } of drivers) {
      // Out of nothing at one end of the street and back into it at the other.
      const grown = this.here * smooth(min(x - edge.x0, edge.x1 - x) / (VEHICLES[kind].half * 1.7) - 0.12);
      const z = lanes[right ? 0 : 1];
      const { group } = ride;
      group.visible = grown > 0.01;
      group.scale.setScalar(max(0.01, grown));
      group.position.set(x - ride.x * grown, ROAD + 0.004, z - ride.z * grown);
      if (!rider) continue;
      rider.x = x + (right ? 1 : -1) * SADDLE[0] * grown;
      rider.floor = ROAD + SADDLE[1] * grown;
      rider.z = z;
      rider.grown = grown;
    }
  }

  /** Runs the street for a while, so that it is not empty at first sight. */
  warm(seconds: number) {
    for (let t = 0; t < seconds; t += 0.1) this.update(0.1);
  }
}
