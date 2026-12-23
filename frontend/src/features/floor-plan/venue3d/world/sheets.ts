import * as THREE from 'three';
import { BEHIND, SURFACE, coversOf, rootTint, type Paint, type Vec3 } from './mesh';

/**
 * Floors, faces of walls and the table of the studio: everything level enough
 * to keep its light as a picture instead of at its corners. All of them share
 * one picture per storey, so shade can be as fine as the leg of a chair while
 * a wall costs a handful of triangles.
 */

/** One flat rectangle with its place in the light picture. `u` × `v` points to the side it is seen from. */
export interface Patch {
  /** Where u = v = 0. */
  at: Vec3;
  /** Which way its two sides run; unit length. */
  u: Vec3;
  v: Vec3;
  /** Metres. */
  width: number;
  height: number;
  /** Points of the light picture for a metre. */
  sharp: number;
  cells: Cell[];
}

/** Points of light for a metre: floors, the side of a wall one looks at, the one that hardly matters, table tops, the table of the studio. */
export const SHARP = { floor: 44, wall: 30, back: 7, top: 56, table: 5 };

interface Cell {
  /** Its four corners along u and v, metres, anticlockwise. */
  at: [u: number, v: number][];
  /** Number of the wall it belongs to; see `MeshBuilder.wall`. */
  wall: number;
  paint: Paint;
  /** Turns and scales the surface: metres to its picture. */
  uv: [a: number, b: number, c: number, d: number];
}

/** Collects the flat faces of a room, in the room's own metres. */
export class SheetBuilder {
  /** Where the next patches go. */
  frame = new THREE.Matrix4();
  readonly patches: Patch[] = [];

  patch(at: Vec3, u: Vec3, v: Vec3, width: number, height: number, sharp: number): PatchPen {
    const m = this.frame;
    const turn = (d: Vec3) => new THREE.Vector3(...d).transformDirection(m).toArray() as Vec3;
    const patch: Patch = { at: new THREE.Vector3(...at).applyMatrix4(m).toArray() as Vec3, u: turn(u), v: turn(v), width, height, sharp, cells: [] };
    this.patches.push(patch);
    return new PatchPen(patch);
  }
}

export class PatchPen {
  constructor(private patch: Patch) {}
  private cell(at: Cell['at'], paint: Paint, wall: number, covers = coversOf(paint.surface), turn = 0): this {
    const [c, s] = [Math.cos(turn) / covers, Math.sin(turn) / covers];
    this.patch.cells.push({ at, wall, paint, uv: [c, -s, s, c] });
    return this;
  }
  /** From and to along both sides. `covers`: metres one square of the surface covers; `turn`: radians. */
  fill([u0, v0, u1, v1]: [u0: number, v0: number, u1: number, v1: number], paint: Paint, wall = 0, covers?: number, turn?: number): this {
    return this.cell([[u0, v0], [u1, v0], [u1, v1], [u0, v1]], paint, wall, covers, turn);
  }
  /** A round one, `r` around the middle of the patch: twice as many corners as `steps`, the same as the table it lies on. */
  disc(r: number, paint: Paint, wall = 0, steps = 18): this {
    const { width, height } = this.patch;
    const on = (i: number, k: number): [number, number] => [width / 2 + Math.cos((i * Math.PI) / steps) * r, height / 2 + k * Math.sin((i * Math.PI) / steps) * r];
    for (let i = 0; i < steps; i++) this.cell([on(i + 1, -1), on(i, -1), on(i, 1), on(i + 1, 1)], paint, wall);
    return this;
  }
}

/** The face of a table or a counter: a cup on it can throw a shade there. `y`: its height. */
export function layTop(flats: SheetBuilder, w: number, d: number, y: number, paint: Paint, { x = 0, z = 0, bevel = 0.007, round = false, wall = 0 } = {}) {
  const [u, v] = [w - 2 * bevel, d - 2 * bevel];
  const pen = flats.patch([x - u / 2, y, z + v / 2], [1, 0, 0], [0, 0, -1], u, v, SHARP.top);
  if (round) pen.disc(u / 2, paint, wall);
  else pen.fill([0, 0, u, v], paint, wall, undefined, d > w ? Math.PI / 2 : 0);
}

/** Patches of one room on their way into a storey. */
export interface SheetPart {
  patches: Patch[];
  at: Vec3;
  /** Added to the numbers of its walls. */
  walls: number;
}

export interface Sheets {
  /** What is drawn. */
  geometry: THREE.BufferGeometry;
  /** One rectangle per patch, laid out in the light picture. */
  spots: THREE.BufferGeometry;
  /** Size of the light picture at its finest. */
  width: number;
  height: number;
}

/** Room around each patch, so that neighbours in the picture do not shine into each other. */
const MARGIN = 2;

function layOut(patches: { patch: Patch }[], k: number, across: number) {
  const list = patches.map(({ patch: p }, i) => ({
    i, w: Math.max(3, Math.ceil(p.width * p.sharp * k)) + 2 * MARGIN, h: Math.max(3, Math.ceil(p.height * p.sharp * k)) + 2 * MARGIN, x: 0, y: 0,
  }));
  // Wide ones would not fit into a row: the picture grows to the widest.
  const width = Math.max(across, ...list.map((r) => r.w));
  let [x, y, row] = [0, 0, 0];
  for (const r of [...list].sort((a, b) => b.h - a.h)) {
    if (x + r.w > width) [x, y, row] = [0, y + row, 0];
    r.x = x;
    r.y = y;
    x += r.w;
    row = Math.max(row, r.h);
  }
  return { list, width, height: y + row };
}

/** `most`: points the light picture may have. */
export function buildSheets(parts: SheetPart[], most: number): Sheets {
  const all = parts.flatMap(({ patches, at, walls }) => patches.map((patch) => ({ patch, at, walls })));
  let k = 1;
  let plan = layOut(all, k, 1024);
  while (plan.width * plan.height > most || plan.width > 2048 || plan.height > 2048) plan = layOut(all, (k *= 0.88), 1024);
  const { width, height } = plan;

  const cells = all.reduce((n, { patch }) => n + patch.cells.length, 0);
  const position = new Float32Array(cells * 12);
  const normal = new Int8Array(cells * 16);
  const tint = new Uint8Array(cells * 16);
  const aux = new Uint8Array(cells * 16);
  const uv = new Float32Array(cells * 8);
  const spot = new Float32Array(cells * 8);
  const index = new Uint32Array(cells * 6);
  const own = { position: new Float32Array(all.length * 12), normal: new Int8Array(all.length * 16), spot: new Float32Array(all.length * 8), index: new Uint32Array(all.length * 6) };
  let c = 0;
  all.forEach(({ patch: p, at, walls }, i) => {
    const rect = plan.list[i];
    // Points per metre came out a little different after rounding.
    const [ku, kv] = [(rect.w - 2 * MARGIN) / p.width, (rect.h - 2 * MARGIN) / p.height];
    const n = new THREE.Vector3(...p.u).cross(new THREE.Vector3(...p.v)).normalize().multiplyScalar(127);
    const world = (a: number, b: number): Vec3 => [0, 1, 2].map((k3) => at[k3] + p.at[k3] + p.u[k3] * a + p.v[k3] * b) as Vec3;
    const [mu, mv] = [MARGIN / ku, MARGIN / kv];
    ([[-mu, -mv], [p.width + mu, -mv], [p.width + mu, p.height + mv], [-mu, p.height + mv]] as const).forEach(([a, b], j) => {
      own.position.set(world(a, b), (i * 4 + j) * 3);
      own.normal.set([n.x, n.y, n.z].map(Math.round), (i * 4 + j) * 4);
      own.spot.set([((rect.x + (j === 1 || j === 2 ? rect.w : 0)) / width) * 2 - 1, ((rect.y + (j > 1 ? rect.h : 0)) / height) * 2 - 1], (i * 4 + j) * 2);
    });
    own.index.set([0, 1, 2, 0, 2, 3].map((j) => i * 4 + j), i * 6);
    for (const { at: corners, wall, paint, uv: [ua, ub, uc, ud] } of p.cells) {
      const rgb = rootTint(paint.tint);
      const glow = BEHIND[paint.behind ?? 'lamp'] + Math.round((paint.glow ?? 0) * 63);
      corners.forEach(([a, b], j) => {
        const o = c * 4 + j;
        position.set(world(a, b), o * 3);
        normal.set([n.x, n.y, n.z].map(Math.round), o * 4);
        tint.set([...rgb, Math.round((paint.gloss ?? 0) * 255)], o * 4);
        aux.set([SURFACE[paint.surface ?? 'plaster'], wall ? wall + walls : 0, glow, 0], o * 4);
        // Pictures start at the top.
        uv.set([a * ua + b * ub, -(a * uc + b * ud)], o * 2);
        spot.set([(rect.x + MARGIN + a * ku) / width, (rect.y + MARGIN + b * kv) / height], o * 2);
      });
      index.set([0, 1, 2, 0, 2, 3].map((j) => c * 4 + j), c * 6);
      c++;
    }
  });

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 4, true));
  geometry.setAttribute('tint', new THREE.BufferAttribute(tint, 4, true));
  geometry.setAttribute('aux', new THREE.BufferAttribute(aux, 4));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geometry.setAttribute('spot', new THREE.BufferAttribute(spot, 2));
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  const spots = new THREE.BufferGeometry();
  spots.setAttribute('position', new THREE.BufferAttribute(own.position, 3));
  spots.setAttribute('normal', new THREE.BufferAttribute(own.normal, 4, true));
  spots.setAttribute('spot', new THREE.BufferAttribute(own.spot, 2));
  spots.setIndex(new THREE.BufferAttribute(own.index, 1));
  return { geometry, spots, width, height };
}
