import * as THREE from 'three';
import { floorSurface, foliage, Batch, ball, block, cyl, soft, type Vec3 } from './venueModel';
import { randomFrom } from '../surfacePaint';
import { planCity, STREET, Traffic, type CityPlan, type Rect, type VehicleKind } from './cityPlan';
import { figure, guestLook, stride, type Figure } from './life';
import { Crowd } from './figures';
import type { Spot } from './nav';

/**
 * Draws the neighbourhood of `cityPlan`: a few dozen instanced meshes, so the
 * whole quarter with its traffic, trees and passers-by costs about as much as
 * one furnished room.
 */

/** Height of the pavement and of the road; the venue's floor is at 0. */
export const PAVEMENT = -0.1;
export const ROAD = -0.24;

const shared = { value: 0 };
/** Seconds, for everything that sways. */
const time = { value: 0 };

/** Houses are one box each; doors, windows, shops and balconies are painted by the shader. */
function houseMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.85 });
  m.onBeforeCompile = (s) => {
    s.uniforms.uEvening = shared;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec4 iHouse; // width, depth, seed, height it was built with
        varying vec3 vAt; varying vec3 vFace; varying vec4 vHouse;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vAt = position * vec3(iHouse.x, length(instanceMatrix[1].xyz), iHouse.y);
        vFace = normal; vHouse = iHouse;`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float uEvening;
        varying vec3 vAt; varying vec3 vFace; varying vec4 vHouse;
        float rnd(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
        // 1 inside the box, with edges as soft as a pixel.
        float inside(vec2 p, vec2 lo, vec2 hi, vec2 soft) {
          vec2 a = smoothstep(lo - soft, lo + soft, p) * (1.0 - smoothstep(hi - soft, hi + soft, p));
          return a.x * a.y;
        }
        vec3 glow = vec3(0.0);
        float glassy = 0.0;
        vec3 house(vec3 wall) {
          float seed = floor(vHouse.z + 0.5); // interpolation leaves dust that a hash would blow up
          if (vFace.y > 0.5) {
            vec2 edge = vHouse.xy * 0.5 - abs(vAt.xz);
            float rim = 1.0 - smoothstep(0.28, 0.34, min(edge.x, edge.y));
            return mix(vec3(0.42, 0.33, 0.31) * (0.9 + 0.2 * rnd(vec2(seed, 1.0))), wall * 1.02, rim);
          }
          bool turned = abs(vFace.x) > 0.5;
          float len = turned ? vHouse.y : vHouse.x;
          float u = (turned ? vAt.z : vAt.x) + len * 0.5;
          float v = vAt.y;
          vec2 fw = vec2(fwidth(u), fwidth(v)) * 0.75;
          vec3 c = wall * mix(0.72, 1.0, smoothstep(0.0, 2.8, v));
          float side = turned ? 7.0 : 3.0;
          vec3 frame = vec3(0.93, 0.87, 0.79);
          if (v < 3.4) {
            float bays = max(1.0, floor(len / 3.4));
            float bw = len / bays;
            float id = floor(u / bw);
            vec2 q = vec2(u - id * bw, v);
            float shop = inside(q, vec2(0.3, 0.42), vec2(bw - 0.3, 2.42), fw);
            float h = rnd(vec2(id + seed, side));
            vec3 room = mix(vec3(0.10, 0.09, 0.12), vec3(0.30, 0.22, 0.17), smoothstep(0.4, 2.4, v) * 0.7);
            c = mix(c, frame * 0.8, inside(q, vec2(0.2, 0.32), vec2(bw - 0.2, 2.5), fw));
            c = mix(c, room, shop);
            c = mix(c, frame * 0.55, inside(q, vec2(bw * 0.5 - 0.04, 0.42), vec2(bw * 0.5 + 0.04, 2.42), fw));
            glassy = shop;
            glow += vec3(1.0, 0.62, 0.30) * shop * step(0.35, h) * (0.45 + 0.35 * smoothstep(0.4, 2.4, v));
            // Striped awning over the window.
            float awn = inside(q, vec2(0.12, 2.36), vec2(bw - 0.12, 3.02), fw);
            vec3 cloth = h < 0.25 ? vec3(0.70, 0.13, 0.07) : h < 0.5 ? vec3(0.03, 0.26, 0.27) : h < 0.75 ? vec3(0.76, 0.35, 0.05) : vec3(0.13, 0.22, 0.13);
            float w2 = fwidth(u / 0.42);
            float stripe = smoothstep(0.25 - w2, 0.25 + w2, abs(fract(u / 0.42) - 0.5));
            c = mix(c, mix(cloth, vec3(0.92, 0.86, 0.77), stripe) * mix(0.72, 1.05, smoothstep(2.36, 3.02, v)), awn * step(0.2, rnd(vec2(id, seed))));
            return c;
          }
          float up = v - 3.4;
          float row = floor(up / 3.0);
          float bays = max(2.0, floor(len / 2.35));
          float bw = len / bays;
          float id = floor(u / bw);
          vec2 q = vec2(u - id * bw, up - row * 3.0);
          float m = bw * 0.5;
          bool balcony = mod(id + floor(seed), 3.0) < 1.0 && rnd(vec2(seed, side)) > 0.35;
          float half_ = balcony ? 0.62 : 0.46;
          float low = balcony ? 0.12 : 0.85;
          c = mix(c, wall * 0.78, inside(q, vec2(-1.0, -0.05), vec2(bw + 1.0, 0.07), fw)); // floor line
          c = mix(c, frame, inside(q, vec2(m - half_ - 0.09, low - 0.09), vec2(m + half_ + 0.09, 2.44), fw));
          float pane = inside(q, vec2(m - half_, low), vec2(m + half_, 2.35), fw);
          float h = rnd(vec2(id * 3.1 + seed, row * 7.7 + side));
          vec3 glass = mix(vec3(0.15, 0.18, 0.24), vec3(0.42, 0.43, 0.46), smoothstep(low, 2.35, q.y) * (0.35 + 0.5 * h));
          c = mix(c, glass, pane);
          // Curtains, and the bar down the middle.
          c = mix(c, vec3(0.86, 0.78, 0.68), pane * step(0.62, h) * smoothstep(half_ * 0.45, half_ * 0.55, abs(q.x - m)) * 0.8);
          c = mix(c, frame, inside(q, vec2(m - 0.03, low), vec2(m + 0.03, 2.35), fw));
          glassy = pane;
          glow += mix(vec3(1.0, 0.66, 0.34), vec3(1.0, 0.82, 0.55), h) * pane * step(0.56, rnd(vec2(row + seed, id * 1.7 + side))) * 0.75;
          if (balcony) {
            float rail = inside(q, vec2(m - 0.95, 0.0), vec2(m + 0.95, 1.0), fw);
            float w2 = fwidth(u / 0.16);
            float bars = 1.0 - smoothstep(0.16 - w2, 0.16 + w2, abs(fract(u / 0.16) - 0.5));
            float hand = inside(q, vec2(m - 0.95, 0.92), vec2(m + 0.95, 1.0), fw) + inside(q, vec2(m - 0.95, 0.0), vec2(m + 0.95, 0.14), fw);
            c = mix(c, vec3(0.13, 0.09, 0.11), rail * clamp(bars * 0.75 + hand, 0.0, 1.0));
          }
          return c;
        }`)
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = house(diffuseColor.rgb);')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.12, glassy);')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += glow * uEvening;');
  };
  return m;
}

/** Leaves that move with the wind: more at the top than at the stem. */
function leafMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
  m.onBeforeCompile = (s) => {
    s.uniforms.uTime = time;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef USE_INSTANCING
          float gust = uTime * 1.1 + instanceMatrix[3].x * 0.35 + instanceMatrix[3].z * 0.21;
          float bendy = smoothstep(1.0, 5.0, position.y);
          transformed.x += (sin(gust) * 0.10 + sin(gust * 2.7 + position.z * 2.0) * 0.035) * bendy;
          transformed.z += cos(gust * 0.8) * 0.07 * bendy;
        #endif`);
  };
  return m;
}

const vehicleSize: Record<VehicleKind, Vec3> = { car: [4.2, 1.45, 1.8], taxi: [4.2, 1.45, 1.8], van: [5.2, 2.25, 2], scooter: [1.9, 1.3, 0.7] };

/** Vehicles look along +z; white parts take the colour of the car. */
function vehicle(kind: VehicleKind): THREE.BufferGeometry {
  const b = new Batch(null);
  const wheel = (x: number, z: number, r: number, w: number) => {
    b.put(cyl(r, r, w, 18), '#1a1518', [x, r, z], [0, 0, Math.PI / 2]);
    b.put(cyl(r * 0.55, r * 0.55, w + 0.01, 12), '#b9b4b0', [x, r, z], [0, 0, Math.PI / 2]);
  };
  if (kind === 'scooter') {
    wheel(0, 0.68, 0.26, 0.1);
    wheel(0, -0.62, 0.26, 0.12);
    b.put(soft(0.28, 0.24, 1.0, 0.08), '#ffffff', [0, 0.42, -0.3]);
    b.put(soft(0.4, 0.62, 0.1, 0.04), '#ffffff', [0, 0.62, 0.42], [-0.25, 0, 0]);
    b.put(cyl(0.02, 0.02, 0.62, 8), '#221a20', [0, 0.98, 0.42], [0, 0, Math.PI / 2]);
    b.put(soft(0.5, 0.46, 0.46, 0.04), '#ffffff', [0, 0.98, -0.62]);
    b.put(block(0.3, 0.16, 0.01), '#fffaf4', [0, 1, -0.86]);
    // The rider.
    b.put(new THREE.CapsuleGeometry(0.16, 0.34, 4, 10), '#2b3350', [0, 1.02, -0.18], [0.18, 0, 0]);
    b.put(ball(0.16, 14), '#fffaf4', [0, 1.46, -0.08]);
    b.put(soft(0.2, 0.09, 0.08, 0.03), '#1d1418', [0, 1.46, 0.05]);
    for (const x of [-0.13, 0.13]) {
      b.put(soft(0.13, 0.13, 0.42, 0.05), '#3a2a35', [x, 0.72, 0.02]);
      b.put(soft(0.11, 0.4, 0.12, 0.05), '#3a2a35', [x, 0.48, 0.24]);
      b.put(soft(0.08, 0.08, 0.46, 0.03), '#2b3350', [x * 1.7, 1.12, 0.14], [0.25, 0, 0]);
    }
    return b.build(true)!;
  }
  const van = kind === 'van';
  const [length, , width] = vehicleSize[kind];
  const half = length / 2;
  for (const x of [-width / 2 + 0.12, width / 2 - 0.12]) for (const z of [-half + 0.85, half - 0.82]) wheel(x, z, 0.33, 0.24);
  if (van) {
    b.put(soft(width, 1.62, length, 0.18), '#ffffff', [0, 1.13, 0]);
    b.put(soft(width + 0.02, 0.6, length * 0.72, 0.08), '#1d2430', [0, 1.45, -0.25]);
    b.put(soft(width * 0.86, 0.66, 0.1, 0.05), '#1d2430', [0, 1.42, half - 0.04], [-0.12, 0, 0]);
    b.put(soft(width * 0.96, 0.12, length * 0.9, 0.05), '#ffffff', [0, 1.95, -0.1]);
  } else {
    b.put(soft(width, 0.56, length, 0.2), '#ffffff', [0, 0.58, 0]);
    b.put(soft(width * 0.98, 0.3, length * 0.86, 0.14), '#ffffff', [0, 0.78, -0.08]);
    // Cabin: glass all round under a painted roof.
    b.put(new THREE.CylinderGeometry(0.98, 1.36, 0.5, 4, 1, false, Math.PI / 4), '#1d2430', [0, 1.13, -0.22], [0, 0, 0], [0.86, 1, 1.12]);
    b.put(soft(width * 0.68, 0.07, 1.52, 0.03), '#ffffff', [0, 1.4, -0.22]);
    if (kind === 'taxi') {
      b.put(soft(0.62, 0.17, 0.2, 0.04), '#fffaf4', [0, 1.52, -0.1]);
      for (let i = 0; i < 12; i++) for (const x of [-1, 1]) b.put(block(0.01, 0.09, 0.14), i % 2 ? '#1d1418' : '#fffaf4', [x * (width / 2 + 0.002), 0.72, -0.85 + i * 0.14]);
    }
  }
  for (const x of [-width / 2 + 0.28, width / 2 - 0.28]) {
    b.put(soft(0.34, 0.14, 0.06, 0.03), '#fff6dc', [x, 0.66, half - 0.01]);
    b.put(soft(0.32, 0.14, 0.06, 0.03), '#b3202a', [x, 0.7, -half + 0.01]);
  }
  b.put(block(0.5, 0.12, 0.02), '#fffaf4', [0, 0.42, half + 0.005]);
  b.put(block(0.5, 0.12, 0.02), '#fffaf4', [0, 0.5, -half - 0.005]);
  return b.build(true)!;
}

/** Trees farther than this from the venue are small in the picture and out of reach of its shadows. */
const FAR_TREE = 28;

function tree(seed: number, detail: number): THREE.BufferGeometry {
  const random = randomFrom(seed);
  const b = new Batch(null);
  b.put(cyl(0.1, 0.17, 2.4, 9), '#7a5238', [0, 1.2, 0]);
  b.put(cyl(0.05, 0.08, 1.2, 7), '#7a5238', [0.25, 2.6, 0.05], [0, 0, -0.55]);
  b.put(cyl(0.05, 0.08, 1.1, 7), '#7a5238', [-0.22, 2.5, -0.06], [0.2, 0, 0.5]);
  const greens = [['#5d8f4c', '#78ab58', '#8fbd66'], ['#7d9c46', '#a3b553', '#c0c561']][seed % 2];
  foliage(b, [0, 3.7, 0], 1.45, random, greens, detail);
  foliage(b, [0.75, 3.1, 0.3], 0.95, random, greens, detail);
  foliage(b, [-0.7, 3.2, -0.35], 1.0, random, greens, detail);
  foliage(b, [0.05, 4.6, -0.1], 1.0, random, greens, detail);
  return b.build(true)!;
}

function softSpot(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const d = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  d.addColorStop(0, 'rgba(255,255,255,1)');
  d.addColorStop(0.35, 'rgba(255,255,255,.4)');
  d.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = d;
  g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}
let spot: THREE.CanvasTexture | null = null;
/** Round soft light, shared by lamps, headlights and the pools under them. */
export const lightSpot = () => (spot ??= softSpot());

interface Stroller {
  f: Figure;
  way: Spot[];
  marks: number[];
  at: number;
  speed: number;
  aside: number;
}

export interface CityOptions {
  /** Ground floor of the venue, in building coordinates. */
  foot: Rect;
  /** Fewer things that move, for weak devices. */
  light: boolean;
}

export class City {
  readonly group = new THREE.Group();
  readonly plan: CityPlan;
  private trash: { dispose: () => void }[] = [];
  private houses: THREE.InstancedMesh;
  private hips: THREE.InstancedMesh;
  private extras: THREE.InstancedMesh;
  private extraSpots: { house: number; at: Vec3; size: Vec3 }[] = [];
  private raised: number[];
  private traffic: Traffic;
  private vehicles = new Map<VehicleKind, THREE.InstancedMesh>();
  private beams: THREE.InstancedMesh;
  private lit: THREE.MeshBasicMaterial[] = [];
  private bulbs: THREE.MeshBasicMaterial;
  private crowd: Crowd;
  private strollers: Stroller[] = [];
  private gulls: THREE.InstancedMesh;
  private helper = new THREE.Object3D();
  private clock = 0;

  constructor({ foot, light }: CityOptions) {
    const plan = (this.plan = planCity(foot));
    const { helper } = this;
    const random = randomFrom(3);
    const paint = this.keep(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }));

    /* ground */
    const road = new THREE.Mesh(this.keep(new THREE.CircleGeometry(230, 48)), this.keep(new THREE.MeshStandardMaterial({ color: '#5e5a62', roughness: 0.95 })));
    road.rotation.x = -Math.PI / 2;
    road.position.set((foot.x0 + foot.x1) / 2, ROAD, (foot.z0 + foot.z1) / 2);
    road.receiveShadow = true;
    this.group.add(road);

    const slab = (b: Batch, r: Rect, tone: string, y: number, inset = 0) =>
      b.put(soft(r.x1 - r.x0 - 2 * inset, 0.4, r.z1 - r.z0 - 2 * inset, 0.1), tone, [(r.x0 + r.x1) / 2, y - 0.2, (r.z0 + r.z1) / 2]);
    const ground = new Batch(null);
    for (const r of plan.pavements) slab(ground, r, '#dcc2a8', PAVEMENT);
    slab(ground, plan.block, '#d3b9a2', PAVEMENT - 0.004);
    for (const r of plan.parks) this.park(ground, r);
    // Markings: dashes along the streets, stripes where people cross.
    for (const s of plan.streets) {
      for (let k = -s.length / 2; k < s.length / 2; k += 5) {
        const at: Vec3 = s.alongX ? [s.x + k, ROAD + 0.006, s.z] : [s.x, ROAD + 0.006, s.z + k];
        if (Math.hypot(at[0] - plan.block.x1, at[2] - plan.block.z1) > 95) continue;
        ground.put(block(s.alongX ? 2 : 0.13, 0.01, s.alongX ? 0.13 : 2), '#efe3d6', at);
      }
    }
    for (const z of plan.zebras) {
      for (let k = -4; k <= 4; k++) {
        ground.put(block(z.alongX ? 2.2 : 0.5, 0.014, z.alongX ? 0.5 : 2.2), '#fbf3e8', [z.x + (z.alongX ? 0 : k * 0.95), ROAD + 0.008, z.z + (z.alongX ? k * 0.95 : 0)]);
      }
    }
    this.solid(ground, paint, false);

    // Pavers around the venue itself.
    const { texture, size } = floorSurface('STONE');
    const pavers = this.keep(texture.clone());
    const w = plan.block.x1 - plan.block.x0 - 0.5;
    const d = plan.block.z1 - plan.block.z0 - 0.5;
    pavers.repeat.set(w / size, d / size);
    const paving = new THREE.Mesh(this.keep(new THREE.PlaneGeometry(w, d)), this.keep(new THREE.MeshStandardMaterial({ map: pavers, color: '#edd2b8', roughness: 0.9 })));
    paving.rotation.x = -Math.PI / 2;
    paving.position.set((plan.block.x0 + plan.block.x1) / 2, PAVEMENT + 0.004, (plan.block.z0 + plan.block.z1) / 2);
    paving.receiveShadow = true;
    this.group.add(paving);

    /* houses */
    const unit = this.keep(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0));
    this.raised = plan.buildings.map((b) => b.h);
    this.houses = this.instances(unit.clone(), this.keep(houseMaterial()), plan.buildings.length);
    const info = new Float32Array(plan.buildings.length * 4);
    plan.buildings.forEach((b, i) => info.set([b.x1 - b.x0, b.z1 - b.z0, b.seed, b.h], i * 4));
    this.houses.geometry.setAttribute('iHouse', new THREE.InstancedBufferAttribute(info, 4));
    const tone = new THREE.Color();
    plan.buildings.forEach((b, i) => this.houses.setColorAt(i, tone.set(b.tone)));
    this.hips = this.instances(
      new THREE.ConeGeometry(Math.SQRT1_2, 1, 4, 1).rotateY(Math.PI / 4).translate(0, 0.5, 0).toNonIndexed(),
      this.keep(new THREE.MeshStandardMaterial({ roughness: 0.9, flatShading: true })), plan.buildings.length,
    );
    plan.buildings.forEach((_, i) => this.hips.setColorAt(i, tone.set(['#b8573a', '#c4694a', '#a94d38', '#bf7350'][i % 4])));
    // Things on flat roofs: water tanks, air conditioners, solar panels.
    plan.buildings.forEach((b, house) => {
      if (b.roof === 'hip') return;
      const n = 2 + Math.floor(random() * 3);
      for (let i = 0; i < n; i++) {
        const s: Vec3 = random() < 0.4 ? [1.6, 0.12, 0.9] : [0.8 + random() * 0.8, 0.6 + random() * 0.7, 0.8 + random() * 0.5];
        this.extraSpots.push({
          house, size: s,
          at: [(b.x0 + b.x1) / 2 + (random() - 0.5) * (b.x1 - b.x0 - 3), s[1] < 0.2 ? 0.45 : 0, (b.z0 + b.z1) / 2 + (random() - 0.5) * (b.z1 - b.z0 - 3)],
        });
      }
    });
    this.extras = this.instances(unit.clone(), this.keep(new THREE.MeshStandardMaterial({ roughness: 0.8 })), this.extraSpots.length);
    this.extraSpots.forEach((e, i) => this.extras.setColorAt(i, tone.set(e.size[1] < 0.2 ? '#2c3a55' : i % 2 ? '#e6ddd2' : '#a9a0a0')));
    plan.buildings.forEach((_, i) => this.placeHouse(i));

    /* trees, lamps */
    const leaves = this.keep(leafMaterial());
    const isFar = (t: { x: number; z: number }) =>
      light || Math.hypot(Math.max(foot.x0 - t.x, 0, t.x - foot.x1), Math.max(foot.z0 - t.z, 0, t.z - foot.z1)) > FAR_TREE;
    for (const [kind, far] of [[0, false], [1, false], [0, true], [1, true]] as const) {
      const spots = plan.trees.filter((t, i) => (i % 3 === 0 ? 1 : 0) === kind && isFar(t) === far);
      if (!spots.length) continue;
      const mesh = this.instances(tree(20 + kind, far ? 0 : 1), leaves, spots.length);
      mesh.castShadow = !far;
      spots.forEach((t, i) => {
        helper.position.set(t.x, PAVEMENT, t.z);
        helper.rotation.set(0, random() * 6, 0);
        helper.scale.setScalar(t.size * (0.88 + random() * 0.25));
        helper.updateMatrix();
        mesh.setMatrixAt(i, helper.matrix);
      });
    }
    const pole = new Batch(null);
    pole.put(cyl(0.045, 0.07, 4.4, 8), '#3a2a35', [0, 2.2, 0]);
    pole.put(cyl(0.12, 0.15, 0.3, 10), '#3a2a35', [0, 0.15, 0]);
    pole.put(cyl(0.2, 0.07, 0.1, 10), '#3a2a35', [0, 4.42, 0]);
    pole.put(new THREE.ConeGeometry(0.24, 0.2, 10), '#3a2a35', [0, 4.98, 0]);
    const poles = this.instances(pole.build(true)!, paint, plan.lamps.length);
    this.bulbs = this.keep(new THREE.MeshBasicMaterial({ color: '#fff1d6' }));
    const heads = this.instances(new THREE.CylinderGeometry(0.19, 0.13, 0.42, 10).translate(0, 4.68, 0), this.bulbs, plan.lamps.length);
    heads.castShadow = false;
    const pools = this.glows(plan.lamps.length, '#ffb163', 0.42);
    const halos = this.keep(new THREE.SpriteMaterial({ map: lightSpot(), color: '#ffbe73', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0 }));
    this.lit.push(Object.assign(halos as unknown as THREE.MeshBasicMaterial, { userData: { full: 0.8 } }));
    plan.lamps.forEach((l, i) => {
      helper.position.set(l.x, PAVEMENT, l.z);
      helper.rotation.set(0, 0, 0);
      helper.scale.setScalar(1);
      helper.updateMatrix();
      poles.setMatrixAt(i, helper.matrix);
      heads.setMatrixAt(i, helper.matrix);
      this.flat(pools, i, l.x, PAVEMENT + 0.02, l.z, 9, 9, 0);
      const s = new THREE.Sprite(halos);
      s.position.set(l.x, PAVEMENT + 4.7, l.z);
      s.scale.setScalar(2.4);
      this.group.add(s);
    });

    /* traffic */
    this.traffic = new Traffic(plan.lanes, light ? 2 : 4);
    for (const kind of ['car', 'taxi', 'van', 'scooter'] as const) {
      const parked = plan.parked.filter((p) => p.kind === kind);
      const moving = this.traffic.cars.filter((c) => c.kind === kind);
      if (!parked.length && !moving.length) continue;
      const mesh = this.instances(vehicle(kind), this.keep(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.05 })), parked.length + moving.length);
      moving.forEach((c, i) => mesh.setColorAt(i, tone.set(c.tone)));
      parked.forEach((p, i) => {
        mesh.setColorAt(moving.length + i, tone.set(p.tone));
        helper.position.set(p.x, ROAD, p.z);
        helper.rotation.set(0, p.heading, 0);
        helper.scale.setScalar(1);
        helper.updateMatrix();
        mesh.setMatrixAt(moving.length + i, helper.matrix);
      });
      this.vehicles.set(kind, mesh);
    }
    this.beams = this.glows(this.traffic.cars.length, '#ffe2ae', 0.5);

    /* people passing by */
    const strolls = plan.strolls;
    const people = light ? 12 : 48;
    for (let i = 0; i < people; i++) {
      // Most of them on the venue's own pavement and across the road.
      const own = strolls.findIndex((s) => Math.abs(s[0][0] - plan.block.x0) < 3 && Math.abs(s[0][1] - plan.block.z1) < 3);
      const loop = strolls[i % 2 === 0 ? own : Math.floor(random() * strolls.length)];
      const way = random() < 0.5 ? loop : [...loop].reverse();
      const marks = [0];
      for (let k = 1; k < way.length; k++) marks.push(marks[k - 1] + Math.hypot(way[k][0] - way[k - 1][0], way[k][1] - way[k - 1][1]));
      this.strollers.push({ f: figure(guestLook(random)), way, marks, at: random() * marks[marks.length - 1], speed: 1.05 + random() * 0.45, aside: random() * 0.9 - 0.45 });
    }
    this.crowd = new Crowd(people);
    this.group.add(this.crowd.mesh);

    /* gulls */
    const wing = new THREE.BufferGeometry();
    wing.setAttribute('position', new THREE.Float32BufferAttribute([
      0, 0, 0.22, 0, 0, -0.2, 0.62, 0.3, 0.02, 0.62, 0.3, 0.02, 0, 0, -0.2, 1.25, 0.12, -0.16,
      0, 0, 0.22, -0.62, 0.3, 0.02, 0, 0, -0.2, -0.62, 0.3, 0.02, -1.25, 0.12, -0.16, 0, 0, -0.2,
    ], 3));
    wing.computeVertexNormals();
    this.gulls = this.instances(wing, this.keep(new THREE.MeshStandardMaterial({ color: '#fffaf4', side: THREE.DoubleSide, roughness: 1 })), light ? 0 : 7);
    this.gulls.castShadow = false;
    this.group.traverse((o) => {
      if (o instanceof THREE.InstancedMesh) o.raycast = () => undefined;
    });
  }

  private keep<T extends { dispose: () => void }>(x: T): T {
    this.trash.push(x);
    return x;
  }

  private solid(b: Batch, material: THREE.Material, casts: boolean) {
    const mesh = new THREE.Mesh(this.keep(b.build()!), material);
    mesh.receiveShadow = true;
    mesh.castShadow = casts;
    this.group.add(mesh);
  }

  private instances(geometry: THREE.BufferGeometry, material: THREE.Material, count: number): THREE.InstancedMesh {
    const mesh = this.keep(new THREE.InstancedMesh(this.keep(geometry), material, count));
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    this.group.add(mesh);
    return mesh;
  }

  /** Flat pools of light on the ground; they only show in the evening. */
  private glows(count: number, tone: string, full: number): THREE.InstancedMesh {
    const material = this.keep(new THREE.MeshBasicMaterial({ map: lightSpot(), color: tone, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0, polygonOffset: true, polygonOffsetFactor: -2 }));
    material.userData.full = full;
    this.lit.push(material);
    const mesh = this.instances(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), material, count);
    mesh.castShadow = mesh.receiveShadow = false;
    return mesh;
  }

  private flat(mesh: THREE.InstancedMesh, i: number, x: number, y: number, z: number, w: number, d: number, heading: number) {
    const { helper } = this;
    helper.position.set(x, y, z);
    helper.rotation.set(0, heading, 0);
    helper.scale.set(w, 1, d);
    helper.updateMatrix();
    mesh.setMatrixAt(i, helper.matrix);
  }

  private park(b: Batch, r: Rect) {
    const w = r.x1 - r.x0;
    const d = r.z1 - r.z0;
    const cx = (r.x0 + r.x1) / 2;
    const cz = (r.z0 + r.z1) / 2;
    b.put(soft(w, 0.3, d, 0.12), '#93bd74', [cx, PAVEMENT - 0.05, cz]);
    for (const s of [-1, 1]) b.put(block(Math.hypot(w, d) * 0.94, 0.02, 1.5), '#ead6bf', [cx, PAVEMENT + 0.1, cz], [0, s * Math.atan2(d, w), 0]);
    b.put(cyl(3.2, 3.2, 0.03, 40), '#ead6bf', [cx, PAVEMENT + 0.105, cz]);
    // A fountain in the middle, benches around it.
    b.put(cyl(1.7, 1.8, 0.42, 36), '#cfb7a2', [cx, PAVEMENT + 0.3, cz]);
    b.put(cyl(1.5, 1.5, 0.02, 36), '#8fd0d0', [cx, PAVEMENT + 0.5, cz]);
    b.put(cyl(0.16, 0.24, 0.9, 16), '#cfb7a2', [cx, PAVEMENT + 0.75, cz]);
    b.put(cyl(0.62, 0.2, 0.18, 28), '#cfb7a2', [cx, PAVEMENT + 1.25, cz]);
    b.put(cyl(0.55, 0.55, 0.02, 28), '#a9dcdb', [cx, PAVEMENT + 1.35, cz]);
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      const x = cx + Math.sin(a) * 2.75;
      const z = cz + Math.cos(a) * 2.75;
      b.put(soft(1.5, 0.07, 0.42, 0.03), '#a8683a', [x, PAVEMENT + 0.5, z], [0, a, 0]);
      b.put(soft(1.5, 0.32, 0.06, 0.03), '#a8683a', [x + Math.sin(a) * 0.2, PAVEMENT + 0.76, z + Math.cos(a) * 0.2], [0, a, 0]);
      for (const k of [-0.6, 0.6]) b.put(block(0.06, 0.4, 0.36), '#3a2a35', [x + Math.cos(a) * k, PAVEMENT + 0.3, z - Math.sin(a) * k], [0, a, 0]);
    }
    const random = randomFrom(17);
    for (let i = 0; i < 16; i++) {
      const x = r.x0 + 2 + random() * (w - 4);
      const z = r.z0 + 2 + random() * (d - 4);
      const onPath = [-1, 1].some((s) => Math.abs((x - cx) * d + s * (z - cz) * w) / Math.hypot(w, d) < 2.2);
      if (onPath || Math.hypot(x - cx, z - cz) < 5) continue;
      this.plan.trees.push({ x, z, size: 0.8 + random() * 0.4 });
    }
  }

  /** Puts a house, its roof and what stands on it at its present height. */
  private placeHouse(i: number) {
    const b = this.plan.buildings[i];
    const h = this.raised[i];
    const { helper } = this;
    const w = b.x1 - b.x0;
    const d = b.z1 - b.z0;
    helper.rotation.set(0, 0, 0);
    helper.position.set((b.x0 + b.x1) / 2, PAVEMENT, (b.z0 + b.z1) / 2);
    helper.scale.set(w, h, d);
    helper.updateMatrix();
    this.houses.setMatrixAt(i, helper.matrix);
    const hip = b.roof === 'hip' && h > b.h * 0.6;
    helper.position.y = PAVEMENT + h;
    helper.scale.set((w + 0.7) * (hip ? 1 : 0), Math.min(w, d) * 0.26, (d + 0.7) * (hip ? 1 : 0));
    helper.updateMatrix();
    this.hips.setMatrixAt(i, helper.matrix);
    this.extraSpots.forEach((e, k) => {
      if (e.house !== i) return;
      helper.position.set(e.at[0], PAVEMENT + h + e.at[1], e.at[2]);
      helper.scale.set(...(h > b.h * 0.6 ? e.size : ([0, 0, 0] as Vec3)));
      helper.updateMatrix();
      this.extras.setMatrixAt(k, helper.matrix);
    });
    this.houses.instanceMatrix.needsUpdate = this.hips.instanceMatrix.needsUpdate = this.extras.instanceMatrix.needsUpdate = true;
  }

  /**
   * Houses that would stand between the camera and the venue sink to their
   * ground floor and rise again once the camera has passed.
   */
  private clearView(dt: number, eye: THREE.Vector3, venue: { center: THREE.Vector3; radius: number }) {
    const dx = venue.center.x - eye.x;
    const dz = venue.center.z - eye.z;
    const far = Math.hypot(dx, dz) || 1;
    this.plan.buildings.forEach((b, i) => {
      const x = (b.x0 + b.x1) / 2 - eye.x;
      const z = (b.z0 + b.z1) / 2 - eye.z;
      const along = (x * dx + z * dz) / far;
      const aside = Math.abs(x * dz - z * dx) / far;
      const size = Math.hypot(b.x1 - b.x0, b.z1 - b.z0) / 2;
      let want = b.h;
      if (along > -size && along < far - 1) {
        // The view narrows from the whole venue to a point at the camera.
        const wide = Math.max(3, (venue.radius * 1.15 * Math.max(0, along)) / far) + size;
        if (aside < wide) {
          const k = Math.min(1, Math.max(0, along + size) / far);
          const sight = eye.y + (venue.center.y - 1 - eye.y) * k;
          if (sight < b.h + 2) want = Math.min(b.h, 0.5);
        }
      }
      const now = this.raised[i];
      if (Math.abs(want - now) < 0.01) return;
      // No running clock: nothing may move by itself, so it jumps.
      this.raised[i] = dt === 0 ? want : now + (want - now) * (1 - Math.exp(-6 * dt));
      this.placeHouse(i);
    });
  }

  update(dt: number, eye: THREE.Vector3, venue: { center: THREE.Vector3; radius: number }, evening: number) {
    this.clock += dt;
    time.value = this.clock;
    shared.value = evening;
    const { helper } = this;
    for (const m of this.lit) {
      m.opacity = (m.userData.full as number) * evening;
      m.visible = evening > 0.03;
    }
    this.bulbs.color.set('#fff1d6').multiplyScalar(0.75 + evening * 0.6);
    this.clearView(dt, eye, venue);

    this.traffic.update(Math.min(dt, 0.05));
    const used = new Map<VehicleKind, number>();
    this.traffic.cars.forEach((c, i) => {
      const mesh = this.vehicles.get(c.kind)!;
      const n = used.get(c.kind) ?? 0;
      used.set(c.kind, n + 1);
      const { from, dir } = c.lane;
      const x = from[0] + dir[0] * c.at;
      const z = from[1] + dir[1] * c.at;
      const heading = Math.atan2(dir[0], dir[1]);
      helper.position.set(x, ROAD, z);
      helper.rotation.set(0, heading, 0);
      helper.scale.setScalar(1);
      helper.updateMatrix();
      mesh.setMatrixAt(n, helper.matrix);
      const ahead = c.length / 2 + 2.4;
      this.flat(this.beams, i, x + dir[0] * ahead, ROAD + 0.03, z + dir[1] * ahead, 3, 6.4, heading);
    });
    for (const mesh of this.vehicles.values()) mesh.instanceMatrix.needsUpdate = true;
    this.beams.instanceMatrix.needsUpdate = true;

    for (const s of this.strollers) {
      const total = s.marks[s.marks.length - 1];
      s.at = (s.at + s.speed * dt) % total;
      let k = 1;
      while (s.marks[k] < s.at) k++;
      const [a, b] = [s.way[k - 1], s.way[k]];
      const q = (s.at - s.marks[k - 1]) / (s.marks[k] - s.marks[k - 1]);
      const heading = Math.atan2(b[0] - a[0], b[1] - a[1]);
      s.f.x = a[0] + (b[0] - a[0]) * q + Math.cos(heading) * s.aside;
      s.f.z = a[1] + (b[1] - a[1]) * q - Math.sin(heading) * s.aside;
      const turn = ((((heading - s.f.heading + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI;
      s.f.heading += turn * Math.min(1, dt * 7);
      stride(s.f, s.at * 4.4, 1);
      s.f.y += PAVEMENT;
    }
    this.crowd.draw(this.strollers.map((s) => s.f));

    for (let i = 0; i < this.gulls.count; i++) {
      const a = this.clock * 0.13 + i * 0.24 + (i % 3) * 0.05;
      const r = 15 + (i % 4) * 2.4;
      // Over the roofs behind the venue: nearer they would fly through the numbers.
      helper.position.set(venue.center.x + Math.cos(a) * r * 1.8, 21 + (i % 3) * 1.6 + Math.sin(this.clock * 0.6 + i), venue.center.z - 34 + Math.sin(a) * r * 0.6);
      helper.rotation.set(0, -a, 0.25);
      const glide = Math.sin(this.clock * 0.35 + i * 1.3) > 0.2 ? 0.25 : 1;
      helper.scale.set(0.7, 0.4 + Math.sin(this.clock * 7 + i * 2) * glide * 0.8, 0.7);
      helper.updateMatrix();
      this.gulls.setMatrixAt(i, helper.matrix);
    }
    this.gulls.instanceMatrix.needsUpdate = true;
  }

  /** Width of the streets around the venue, for framing the camera. */
  static readonly street = STREET;

  dispose() {
    this.crowd.dispose();
    this.trash.forEach((t) => t.dispose());
  }
}
