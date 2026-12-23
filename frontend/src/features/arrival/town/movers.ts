import * as THREE from 'three';
import { LIT, TONES, light, lit, putLight } from '../../floor-plan/venue3d/world/material';
import type { LightPicture } from '../../floor-plan/venue3d/world/light';
import { mood } from '../../floor-plan/venue3d/world/mood';
import { rootTint } from '../../floor-plan/venue3d/world/mesh';
import { ROAD, chance, type Point, type Ring, type TownMap } from './map';
import { TOWN_DUSK, type TownLook } from './material';

/** What moves in a town: cars, a tram, ferries. Seen from the air they are little more than dots, and yet a town without them is a plan. */

/** A way through the town: its corners, metres from the start at each of them, heights. */
interface Way {
  at: Ring;
  up: number[];
  far: number[];
  long: number;
}

const gap = ([a, b]: Point, [c, d]: Point) => Math.hypot(a - c, b - d);

/** Lines that go on where another one ends become one. */
function joined(lines: { at: Ring; oneWay: boolean }[]): { at: Ring; oneWay: boolean }[] {
  const key = ([x, z]: Point) => `${Math.round(x)},${Math.round(z)}`;
  const from = new Map<string, number[]>();
  const add = (k: string, i: number) => from.set(k, [...(from.get(k) ?? []), i]);
  lines.forEach((l, i) => {
    add(key(l.at[0]), i);
    if (!l.oneWay) add(key(l.at[l.at.length - 1]), i);
  });
  const used = new Set<number>();
  const out: { at: Ring; oneWay: boolean }[] = [];
  const order = lines.map((_, i) => i).sort((a, b) => lines[b].at.length - lines[a].at.length);
  for (const first of order) {
    if (used.has(first)) continue;
    used.add(first);
    const { oneWay } = lines[first];
    let at = [...lines[first].at];
    for (let turn = 0; turn < (oneWay ? 1 : 2); turn++) {
      for (let more = true; more;) {
        more = false;
        const end = at[at.length - 1];
        const before = at[at.length - 2];
        const heading = Math.atan2(end[1] - before[1], end[0] - before[0]);
        let best: { i: number; ring: Ring; lean: number } | null = null;
        for (const i of from.get(key(end)) ?? []) {
          if (used.has(i) || lines[i].oneWay !== oneWay) continue;
          const ring = gap(lines[i].at[0], end) < 1.5 ? lines[i].at : [...lines[i].at].reverse();
          const next = Math.atan2(ring[1][1] - ring[0][1], ring[1][0] - ring[0][0]);
          const lean = Math.abs(Math.atan2(Math.sin(next - heading), Math.cos(next - heading)));
          if (lean < 0.9 && (!best || lean < best.lean)) best = { i, ring, lean };
        }
        if (best) {
          used.add(best.i);
          at = [...at, ...best.ring.slice(1)];
          more = true;
        }
      }
      if (!oneWay) at.reverse();
    }
    out.push({ at, oneWay });
  }
  return out;
}

function wayOf(line: Ring, height: (x: number, z: number) => number, aside = 0): Way {
  // Close enough together for hills and bends.
  const fine: Ring = [];
  line.forEach((a, i) => {
    const b = line[i + 1];
    fine.push(a);
    if (!b) return;
    const n = Math.floor(gap(a, b) / 12);
    for (let k = 1; k <= n; k++) fine.push([a[0] + ((b[0] - a[0]) * k) / (n + 1), a[1] + ((b[1] - a[1]) * k) / (n + 1)]);
  });
  const at = aside === 0 ? fine : fine.map((p, i): Point => {
    const [a, b] = [fine[Math.max(0, i - 1)], fine[Math.min(fine.length - 1, i + 1)]];
    const l = gap(a, b) || 1;
    // The right-hand side of whoever drives along it.
    return [p[0] - ((b[1] - a[1]) / l) * aside, p[1] + ((b[0] - a[0]) / l) * aside];
  });
  const far = [0];
  for (let i = 1; i < at.length; i++) far.push(far[i - 1] + gap(at[i - 1], at[i]));
  return { at, far, up: at.map(([x, z]) => height(x, z)), long: far[far.length - 1] };
}

function along(w: Way, s: number): { x: number; y: number; z: number; turn: number } {
  let [lo, hi] = [0, w.far.length - 1];
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (w.far[mid] <= s) lo = mid;
    else hi = mid;
  }
  const [a, b] = [w.at[lo], w.at[hi]];
  const k = Math.min(1, Math.max(0, (s - w.far[lo]) / (w.far[hi] - w.far[lo] || 1)));
  return { x: a[0] + (b[0] - a[0]) * k, z: a[1] + (b[1] - a[1]) * k, y: w.up[lo] + (w.up[hi] - w.up[lo]) * k, turn: Math.atan2(b[1] - a[1], b[0] - a[0]) };
}

interface Mover {
  way: Way;
  s: number;
  speed: number;
  /** Follows this many metres behind the one before: carriages of a tram. */
  kind: number;
  tint: number[];
}

/** What a box is of: paint takes the colour of the one that drives, windows and lamps are lit in the evening. */
const [PAINT, WINDOW, LAMP, OWN] = [0, 85, 170, 255];
/** A handful of boxes: from, to, colour (`null`: the paint of the one that drives), narrower at the top by that much. */
type Boxes = [x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, tint: string | null, slim?: number, of?: number][];
/** Lights of a car: white in front, red behind. */
const lamps = (long: number, wide: number, up: number): Boxes => [
  [long, up, -wide, long + 0.12, up + 0.25, -wide * 0.55, '#fff3d8', 0, LAMP], [long, up, wide * 0.55, long + 0.12, up + 0.25, wide, '#fff3d8', 0, LAMP],
  [-long - 0.1, up, -wide, -long, up + 0.2, -wide * 0.6, '#d5301f', 0, LAMP], [-long - 0.1, up, wide * 0.6, -long, up + 0.2, wide, '#d5301f', 0, LAMP],
];

const CAR: Boxes = [[-2.1, 0.25, -0.85, 2.1, 0.85, 0.85, null, 0.1], [-1.3, 0.85, -0.76, 0.9, 1.42, 0.76, '#3c444b', 0.35], ...lamps(2.1, 0.8, 0.5)];
const VAN: Boxes = [[-2.7, 0.25, -0.98, 2.7, 1.25, 0.98, null, 0.05], [-2.6, 1.25, -0.94, 2.1, 2.05, 0.94, '#454d54', 0.15], [-2.5, 2.05, -0.84, 1.8, 2.2, 0.84, null, 0.05], ...lamps(2.7, 0.92, 0.6)];
const BUS: Boxes = [[-5.8, 0.3, -1.25, 5.8, 1.35, 1.25, null], [-5.7, 1.35, -1.2, 5.7, 2.5, 1.2, '#3f484f', 0, WINDOW], [-5.8, 2.5, -1.25, 5.8, 3.05, 1.25, null, 0.1], ...lamps(5.8, 1.1, 0.6)];
const TRAM: Boxes = [[-3.3, 0.3, -1.3, 3.3, 1.35, 1.3, null], [-3.25, 1.35, -1.26, 3.25, 2.6, 1.26, '#3a4349', 0, WINDOW], [-3.3, 2.6, -1.3, 3.3, 3.35, 1.3, '#ece9e4', 0.12]];
const HOUSE_WHITE = '#f3efe9';
const FERRY: Boxes = [
  [-30, 0, -5.6, 29, 1.1, 5.6, '#4a4f55', 1.2], [-31, 1.1, -6, 31, 3.4, 6, HOUSE_WHITE, 1], [-26, 3.4, -5.6, 25, 5.7, 5.6, '#59626a', 0, WINDOW], [-27.5, 5.7, -6, 26, 6.4, 6, HOUSE_WHITE],
  [-22, 6.4, -5, 20, 8.5, 5, '#59626a', 0, WINDOW], [-24, 8.5, -5.5, 21, 9.1, 5.5, HOUSE_WHITE], [9, 9.1, -3.2, 16, 11.4, 3.2, HOUSE_WHITE, 0.3], [-5, 9.1, -1.7, -1, 14.6, 1.7, '#d9a441', 0.3], [-5, 13.4, -1.75, -1, 14.8, 1.75, '#3a3b3e', 0.3],
];

/** Every kind lies in one geometry; what a mover is not is folded away. */
function shapes(all: Boxes[]): THREE.BufferGeometry {
  const at: number[] = [];
  const normal: number[] = [];
  const tint: number[] = [];
  const kind: number[] = [];
  const index: number[] = [];
  all.forEach((boxes, k) => {
    for (const [x0, y0, z0, x1, y1, z1, color, slim = 0, of = color ? OWN : PAINT] of boxes) {
      const [r, g, b] = color ? rootTint(color) : [0, 0, 0];
      const p = (i: number): [number, number, number] => {
        const top = i > 3 ? slim : 0;
        const [x, z] = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]][i % 4];
        return [x + (x === x0 ? top : -top), i > 3 ? y1 : y0, z + (z === z0 ? Math.min(top, 0.3) : -Math.min(top, 0.3))];
      };
      const face = (q: number[], n: [number, number, number]) => {
        const first = at.length / 3;
        for (const i of q) {
          at.push(...p(i));
          normal.push(...n);
          tint.push(r, g, b, of);
          kind.push(k);
        }
        index.push(first, first + 1, first + 2, first, first + 2, first + 3);
      };
      face([7, 6, 5, 4], [0, 1, 0]);
      face([1, 0, 4, 5], [0, 0, -1]);
      face([3, 2, 6, 7], [0, 0, 1]);
      face([2, 1, 5, 6], [1, 0, 0]);
      face([0, 3, 7, 4], [-1, 0, 0]);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(at), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(normal.map((v) => v * 127)), 3, true));
  g.setAttribute('tint', new THREE.BufferAttribute(new Uint8Array(tint), 4, true));
  g.setAttribute('kind', new THREE.BufferAttribute(new Float32Array(kind), 1));
  g.setIndex(index);
  return g;
}

const PAINTS = ['#f2efea', '#e9e6e1', '#5a6067', '#33373c', '#b9bdc0', '#8f3b30', '#3f5a73', '#e0b33c', '#d8d2c8', '#7b8288'];

function material(look: TownLook): THREE.RawShaderMaterial {
  return new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: { ...mood, ...look, ...lit() },
    vertexShader: /* glsl */ `
      precision highp float; precision highp int; precision highp sampler2D;
      ${LIT}
      in vec3 position; in vec3 normal; in vec4 tint; in float kind;
      in vec4 place; in vec4 dress; in vec2 which;
      uniform mat4 viewMatrix, projectionMatrix, modelMatrix; uniform vec3 cameraPosition, uToSun, uSun; uniform float uReach; uniform sampler2D uGlow;
      out vec3 vColor; out float vAway;
      void main() {
        float show = abs(kind - which.x) < 0.5 ? which.y : 0.0;
        vec2 d = vec2(cos(place.w), sin(place.w));
        vec3 q = position * show;
        vec3 p = vec3(place.x + q.x * d.x - q.z * d.y, place.y + q.y, place.z + q.x * d.y + q.z * d.x);
        vec3 n = vec3(normal.x * d.x - normal.z * d.y, normal.y, normal.x * d.y + normal.z * d.x);
        vec2 spot = place.xz / (2.0 * uReach) + 0.5;
        ${light((picture) => `textureLod(${picture}, spot, 0.0)`)}
        vec3 albedo = tint.a > 0.1 ? tint.rgb * tint.rgb : dress.rgb * dress.rgb;
        float lamp = light.a * max(0.0, dot(mat3(modelMatrix) * n, uToSun)) / uToSun.y;
        if (uDusk > 0.0) light.rgb += uDusk * (${TOWN_DUSK} + 0.7 * textureLod(uGlow, spot, 1.0).rgb);
        vColor = albedo * (light.rgb * (0.6 + 0.4 * n.y) + uSun * lamp);
        if (tint.a > 0.2 && tint.a < 0.45) vColor += uDusk * vec3(1.9, 1.2, 0.6);
        if (tint.a > 0.55 && tint.a < 0.8) vColor += uDusk * 7.0 * albedo;
        vec4 w = modelMatrix * vec4(p, 1.0);
        vAway = distance(w.xyz, cameraPosition);
        gl_Position = projectionMatrix * viewMatrix * w;
        if (show <= 0.0) gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform float uDusk; uniform vec2 uHaze; uniform vec3 uHazeDay, uHazeDusk;
      ${TONES}
      in vec3 vColor; in float vAway; out vec4 color;
      void main() {
        vec3 c = mix(vColor, mix(uHazeDay, uHazeDusk, uDusk), 1.0 - exp(-max(0.0, vAway - uHaze.x) * uHaze.y));
        color = vec4(shown(c), 1.0);
      }`,
  });
}

class Troop {
  readonly mesh: THREE.InstancedMesh;
  private place: THREE.InstancedBufferAttribute;
  private which: THREE.InstancedBufferAttribute;
  constructor(readonly movers: Mover[], boxes: Boxes[], look: TownLook) {
    const g = shapes(boxes);
    const n = Math.max(1, movers.length);
    this.place = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4);
    this.which = new THREE.InstancedBufferAttribute(new Float32Array(n * 2), 2);
    const dress = new THREE.InstancedBufferAttribute(new Uint8Array(n * 4), 4, true);
    movers.forEach((m, i) => dress.setXYZW(i, m.tint[0] / 255, m.tint[1] / 255, m.tint[2] / 255, 1));
    this.place.usage = this.which.usage = THREE.DynamicDrawUsage;
    g.setAttribute('place', this.place);
    g.setAttribute('dress', dress);
    g.setAttribute('which', this.which);
    this.mesh = new THREE.InstancedMesh(g, material(look), movers.length);
    this.mesh.frustumCulled = false;
  }
  light(p: LightPicture) {
    putLight((this.mesh.material as unknown as { uniforms: Parameters<typeof putLight>[0] }).uniforms, p, null);
  }
  /** `clear`: metres around `venue` that are left to it. `fade`: metres at the ends of a way over which one comes and goes. */
  step(dt: number, fade: number, [x0, z0]: Point, clear: number, grown: boolean) {
    this.movers.forEach((m, i) => {
      m.s = (m.s + m.speed * dt) % m.way.long;
      const p = along(m.way, m.s);
      this.place.setXYZW(i, p.x, p.y, p.z, p.turn);
      const edge = Math.min(m.s, m.way.long - m.s) / fade;
      const stands = grown ? Math.min(1, Math.max(0, (Math.hypot(p.x - x0, p.z - z0) - clear) / 12)) : 0;
      this.which.setXY(i, m.kind, Math.min(1, Math.max(0, edge)) * stands);
    });
    this.place.needsUpdate = this.which.needsUpdate = true;
  }
  dispose() {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
  }
}

export class Movers {
  readonly group = new THREE.Group();
  private road: Troop;
  private sea: Troop;
  constructor(map: TownMap, private venue: Point, look: TownLook, height: (x: number, z: number) => number) {
    const R = map.radius;
    const cars: Mover[] = [];
    const inDisc = (line: Ring): Ring[] => {
      const out: Ring[] = [[]];
      for (const p of line) {
        if (Math.hypot(...p) < R - 3) out[out.length - 1].push(p);
        else if (out[out.length - 1].length) out.push([]);
      }
      return out.filter((l) => l.length > 1);
    };
    // A line may run far between two of its corners: more of them, so that it ends at the rim.
    const dense = (line: Ring) => line.flatMap((a, i): Ring => {
      const b = line[i + 1];
      if (!b) return [a];
      const n = Math.ceil(gap(a, b) / 10);
      return Array.from({ length: n }, (_, k): Point => [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
    });
    const driven = map.roads.filter((r) => r.kind === ROAD.main || r.kind === ROAD.street);
    for (const kind of [ROAD.main, ROAD.street]) {
      const roads = driven.filter((r) => r.kind === kind);
      const width = roads.reduce((n, r) => n + r.width, 0) / (roads.length || 1);
      for (const { at, oneWay } of joined(roads)) for (const line of inDisc(dense(at))) {
        const every = kind === ROAD.main ? 34 : 120;
        for (const back of oneWay ? [false] : [false, true]) {
          const way = wayOf(back ? [...line].reverse() : line, height, oneWay ? (kind === ROAD.main ? width / 5 : 0) : width / 4);
          if (way.long < 50) continue;
          for (let s = chance(line[0][0], back ? 1 : 0) * every; s < way.long; s += every * (0.5 + chance(s, line[0][1]) * 1.1)) {
            const luck = chance(s, line[0][0], 5);
            cars.push({ way, s, speed: kind === ROAD.main ? 9 : 5.5, kind: luck < 0.76 || kind === ROAD.street ? 0 : luck < 0.92 ? 1 : 2, tint: rootTint(PAINTS[Math.floor(chance(s, line[0][1], 6) * PAINTS.length)]) });
          }
        }
      }
    }
    for (const { at } of joined(map.roads.filter((r) => r.kind === ROAD.tram))) for (const line of inDisc(dense(at))) {
      const way = wayOf(line, height);
      if (way.long < 220) continue;
      for (let s = chance(line[0][0], 8) * 200 + 40; s < way.long; s += 420) for (let k = 0; k < 5; k++) cars.push({ way, s: s + k * 6.75, speed: 8, kind: 3, tint: rootTint('#b8433a') });
    }
    this.road = new Troop(cars.slice(0, 420), [CAR, VAN, BUS, TRAM], look);
    const boats: Mover[] = [];
    const level = (map.sea ?? 0) - 0.3;
    joined(map.routes.map((at) => ({ at, oneWay: false }))).forEach(({ at }, i) => {
      for (const line of inDisc(dense(at))) {
        const way = wayOf(chance(i, 3) > 0.5 ? line : [...line].reverse(), () => level);
        if (way.long < 160 || boats.length > 7) continue;
        boats.push({ way, s: chance(i, 7) * way.long, speed: 7, kind: 0, tint: rootTint(HOUSE_WHITE) });
      }
    });
    this.sea = new Troop(boats, [FERRY], look);
    this.group.add(this.road.mesh, this.sea.mesh);
    this.step(0, 0, true);
  }
  get count() {
    return { cars: this.road.movers.length, boats: this.sea.movers.length };
  }
  light(land: LightPicture, water: LightPicture | null) {
    this.road.light(land);
    this.sea.light(water ?? land);
  }
  /** `clear`: metres around the venue that are left to it. */
  step(dt: number, clear: number, grown: boolean) {
    this.road.step(dt, 6, this.venue, clear, grown);
    this.sea.step(dt, 60, this.venue, clear, grown);
  }
  dispose() {
    this.road.dispose();
    this.sea.dispose();
  }
}
