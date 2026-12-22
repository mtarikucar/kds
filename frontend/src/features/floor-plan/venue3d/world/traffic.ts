import * as THREE from 'three';
import { randomFrom } from '../../surfacePaint';
import { figure, guestLook, settle, stride, type Figure } from '../life';
import { PLAIN, lightOfBody, lightOfGround, type Body, type Ground, type LightJob } from './light';
import { bodyMaterial, type BodyMaterial } from './material';
import { geometryOf, join } from './mesh';
import type { Patches } from './marks';
import { PAVEMENT, ROAD, VEHICLES, vehicle, type Island } from './street';

/** Who and what passes by the venue. Company for the picture, no data. */

const { sin, PI, max, min, round, floor, abs } = Math;
const smooth = (k: number) => {
  const t = min(1, max(0, k));
  return t * t * (3 - 2 * t);
};

/** Metres between two vehicles while their light is worked out. */
const SLOT = 5;

/**
 * Every kind of vehicle, looking right and looking left, as one shape. It is
 * lit once, standing in the open; whatever drives by is a stretch of it.
 */
export class Fleet {
  readonly material: BodyMaterial = bodyMaterial();
  private geometry: THREE.BufferGeometry;
  private light: THREE.WebGLRenderTarget;
  private ground: Ground;
  /** Looking right and left in turn: where it stands in the row, and its stretch of the shape. */
  private stretches: { x: number; shape: THREE.BufferGeometry }[];
  ready = false;

  constructor() {
    const ranges: { start: number; count: number }[] = [];
    let start = 0;
    const parts = VEHICLES.flatMap(({ kind, tint }) => [false, true].map((left) => {
      const shape = vehicle(kind, tint);
      // Looking the other way is half a turn, not a mirror: writing stays readable.
      if (left) for (let i = 0; i < shape.position.length; i += 3) {
        shape.position[i] *= -1;
        shape.position[i + 2] *= -1;
      }
      if (left) for (let i = 0; i < shape.normal.length; i += 4) {
        shape.normal[i] *= -1;
        shape.normal[i + 2] *= -1;
      }
      ranges.push({ start, count: shape.index.length });
      start += shape.index.length;
      return { shape, at: [(ranges.length - 1) * SLOT, 0, 0] as [number, number, number], walls: 0 };
    }));
    const all = join(parts);
    this.geometry = geometryOf(all);
    this.geometry.computeBoundingBox();
    this.light = lightOfBody(all.position.length / 3);
    const area = { x: -SLOT, z: -SLOT, width: SLOT * (ranges.length + 1), depth: SLOT * 2 };
    this.ground = { ...area, y: 0, light: lightOfGround(area.width, area.depth, 6, 512) };
    this.material.uniforms.uLight.value = this.material.uniforms.uBefore.value = this.light.texture;
    this.stretches = ranges.map(({ start: from, count }, i) => {
      const g = new THREE.BufferGeometry();
      for (const [name, a] of Object.entries(this.geometry.attributes)) g.setAttribute(name, a);
      g.setIndex(this.geometry.index);
      g.setDrawRange(from, count);
      g.boundingSphere = new THREE.Sphere(new THREE.Vector3(i * SLOT, 0.6, 0), 2);
      return { x: i * SLOT, shape: g };
    });
  }

  job(): LightJob {
    const body: Body = { geometry: this.geometry, matrix: new THREE.Matrix4(), light: this.light, open: [], floor: this.ground };
    return { bodies: [body], grounds: [this.ground], lamps: [], bounds: this.geometry.boundingBox!.clone() };
  }
  readonly care = PLAIN;

  /** A mesh that shows vehicle `kind`; the shape is shared by all of them. */
  mesh(kind: number, left: boolean): { mesh: THREE.Mesh; offset: number } {
    const { x, shape } = this.stretches[kind * 2 + (left ? 1 : 0)];
    return { mesh: new THREE.Mesh(shape, this.material), offset: x };
  }

  dispose() {
    for (const { shape } of this.stretches) shape.dispose();
    this.geometry.dispose();
    this.light.dispose();
    this.ground.light.dispose();
    this.material.dispose();
  }
}

interface Walker {
  f: Figure;
  right: boolean;
  phase: number;
  speed: number;
  side: number;
  /** Seconds until this one sets off again. */
  wait: number;
}

interface Driver {
  kind: number;
  right: boolean;
  x: number;
  speed: number;
  mesh: THREE.Mesh;
  offset: number;
  /** Who sits on a scooter. */
  rider: Figure | null;
}

export class Traffic {
  /** In the coordinates of the building; the seller stands still. */
  readonly figures: Figure[] = [];
  readonly group = new THREE.Group();
  private walkers: Walker[] = [];
  private drivers: Driver[] = [];
  private gaps = [0.5, 3];
  private random = randomFrom(7);
  private seller: Figure | null = null;
  private clock = 0;
  private last = -1;

  constructor(private island: Island, private fleet: Fleet, private shade: Patches) {
    const { edge } = island;
    const width = edge.x1 - edge.x0;
    const n = min(9, max(2, round(width / 3)));
    for (let i = 0; i < n; i++) {
      const w = this.walker(i % 2 === 0);
      // Spread out, so that nobody walks through anybody else.
      w.f.x = edge.x0 + (width * (floor(i / 2) + 0.25 + this.random() * 0.5)) / Math.ceil(n / 2);
      this.walkers.push(w);
    }
    if (island.seller) {
      const f = (this.seller = figure({ ...guestLook(this.random), top: '#f3eee5', wear: 'shirt', apron: true, apronTint: '#c23b2c', hat: null, hairStyle: 'crop', beard: true, glasses: false }));
      [f.x, f.z] = island.seller;
      f.y = PAVEMENT;
      f.heading = island.seller[2];
    }
    this.list();
  }

  private walker(right: boolean): Walker {
    const f = figure(guestLook(this.random));
    f.y = PAVEMENT;
    f.heading = right ? PI / 2 : -PI / 2;
    return { f, right, phase: this.random() * 6, speed: right ? 1.12 : 1.02, side: (this.random() - 0.5) * 0.3, wait: 0 };
  }

  private list() {
    const riders = this.drivers.flatMap((d) => (d.rider ? [d.rider] : []));
    this.figures.splice(0, this.figures.length, ...this.walkers.map((w) => w.f), ...(this.seller ? [this.seller] : []), ...riders);
  }

  update(dt: number) {
    this.clock += dt;
    const { edge, paths } = this.island;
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
      // Steps go up and down from the pavement, not from the floor of the house.
      f.y -= PAVEMENT;
      stride(f, w.phase, 1 - Math.exp(-18 * dt));
      f.y += PAVEMENT;
      f.z = paths[right ? 0 : 1] + w.side + sin(f.x * 0.7 + w.side * 20) * 0.05;
      f.turn = sin(this.clock * 0.5 + w.side * 40) * 0.35;
      f.grown = smooth(min(f.x - edge.x0, edge.x1 - f.x) / 0.55);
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
    if (this.seller) {
      const f = this.seller;
      const t = this.clock;
      const calls = sin(t * 0.35) > 0.55;
      settle(f, calls
        ? { armR: 1.9 + sin(t * 5) * 0.2, elbowR: 0.8, armL: 0.7, elbowL: 0.9, turn: sin(t * 0.8) * 0.5, nod: -0.08, y: PAVEMENT }
        : { armL: 0.75 + sin(t * 2) * 0.1, armR: 0.75 - sin(t * 2.3) * 0.12, elbowL: 0.9, elbowR: 1, nod: 0.16, turn: sin(t * 0.4) * 0.3, y: PAVEMENT }, 1 - Math.exp(-6 * dt));
    }
    this.drive(dt);
  }

  /** Brings the food. */
  private rider(right: boolean): Figure {
    const f = figure({ ...guestLook(this.random), top: '#e8662c', wear: 'hoodie', hat: 'helmet', glasses: false });
    f.heading = right ? PI / 2 : -PI / 2;
    f.grown = 0;
    settle(f, { hipL: 1.15, hipR: 1.15, kneeL: 1.25, kneeR: 1.25, armL: 1.05, armR: 1.05, elbowL: 0.35, elbowR: 0.35, spreadL: 0.12, spreadR: 0.12, lean: 0.12 }, 1);
    return f;
  }

  private drive(dt: number) {
    const { edge, lanes } = this.island;
    const width = edge.x1 - edge.x0;
    if (this.fleet.ready) {
      for (const lane of [0, 1]) {
        if ((this.gaps[lane] -= dt) > 0) continue;
        const right = lane === 0;
        // Not two of a kind in a row.
        const kind = (this.last + 1 + floor(this.random() * (VEHICLES.length - 1))) % VEHICLES.length;
        this.last = kind;
        const scooter = VEHICLES[kind].kind === 'scooter';
        const speed = scooter ? 4.6 : 3.4 + this.random() * 0.5;
        const rider = scooter ? this.rider(right) : null;
        const { mesh, offset } = this.fleet.mesh(kind, !right);
        this.drivers.push({ kind, right, x: right ? edge.x0 : edge.x1, speed, mesh, offset, rider });
        this.group.add(mesh);
        if (rider) this.list();
        this.gaps[lane] = width / 9 + 2 + this.random() * 6;
      }
    }
    for (const right of [true, false]) {
      const lane = this.drivers.filter((d) => d.right === right).sort((a, b) => (right ? b.x - a.x : a.x - b.x));
      lane.forEach((d, i) => {
        const ahead = lane[i - 1];
        const free = ahead ? abs(ahead.x - d.x) - 3.4 : Infinity;
        d.x += (right ? 1 : -1) * min(d.speed, max(0, free * 2 + (ahead?.speed ?? 0))) * dt;
      });
    }
    for (const d of this.drivers) {
      const { kind } = VEHICLES[d.kind];
      const long = kind === 'scooter' ? 0.8 : 1.5;
      // Out of nothing at one end of the street and back into it at the other.
      const grown = smooth(min(d.x - edge.x0, edge.x1 - d.x) / (long * 1.5) - 0.12);
      const s = max(1e-4, grown);
      const { mesh } = d;
      mesh.scale.setScalar(s);
      mesh.rotation.z = sin(this.clock * 9 + d.kind) * 0.004;
      mesh.position.set(d.x - d.offset * s, ROAD, lanes[d.right ? 0 : 1]);
      mesh.visible = grown > 0;
      if (d.rider) {
        d.rider.x = d.x + (d.right ? -0.22 : 0.22) * s;
        d.rider.y = ROAD + 0.13 * s;
        d.rider.z = lanes[d.right ? 0 : 1];
        d.rider.grown = grown;
      }
    }
    const gone = this.drivers.filter((d) => (d.right ? d.x > edge.x1 : d.x < edge.x0));
    for (const d of gone) this.group.remove(d.mesh);
    if (gone.length) {
      this.drivers = this.drivers.filter((d) => !gone.includes(d));
      if (gone.some((d) => d.rider)) this.list();
    }
    this.shade.set(this.drivers.filter((d) => d.mesh.visible).map((d) => {
      const s = d.mesh.scale.x;
      const scooter = VEHICLES[d.kind].kind === 'scooter';
      return { at: [d.x - 0.08 * s, ROAD + 0.006, lanes[d.right ? 0 : 1] - 0.03], width: (scooter ? 0.6 : 1.35) * s, depth: (scooter ? 0.14 : 0.58) * s, strong: s };
    }));
  }

  /** Runs the street for a while, so that it is not empty at first sight. */
  warm(seconds: number) {
    for (let t = 0; t < seconds; t += 0.1) this.update(0.1);
  }

  dispose() {
    this.group.clear();
    this.shade.set([]);
  }
}
