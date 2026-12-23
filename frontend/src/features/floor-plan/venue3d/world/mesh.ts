import * as THREE from 'three';

/**
 * Builds the shapes of the 3D venue. Everything that stands still ends up in
 * one mesh with one material, so a furnished floor costs a single draw call.
 *
 * Shapes are meant to be looked at from a few metres: edges are chamfered with
 * normals that lean over the chamfer, which reads as a round edge and costs no
 * extra corners.
 */

export type Vec3 = [x: number, y: number, z: number];

/** Layers of the surface picture, in the order `tools/venue-assets` paints them. `plain` is a corner of the last one. */
export const SURFACE = {
  plaster: 0, brick: 1, oak: 2, wood: 3, boards: 4, tiles: 5, concrete: 6, paving: 7,
  grass: 8, weave: 9, wicker: 10, glazed: 11, painted: 12, art: 13, plain: 13,
} as const;
export type Surface = keyof typeof SURFACE;

/** How many metres one square of the surface covers. */
const COVERS: Record<Surface, number> = {
  plaster: 2.4, brick: 1.62, oak: 1.56, wood: 1.2, boards: 1.2, tiles: 1.6, concrete: 3, paving: 1.6,
  grass: 1.8, weave: 0.5, wicker: 0.346, glazed: 1.2, painted: 1.62, art: 1, plain: 1,
};

export const coversOf = (surface: Surface = 'plaster') => COVERS[surface];

/** Middle of the plain corner. A shape whose corners all look at one spot costs a pixel next to nothing. */
const PLAIN = [448 / 512, 418 / 512];

/** Small pictures on the surface `art`: left, top, right and bottom as parts of the square. */
export const ART = {
  screen: [0, 0, 304, 178], slate: [308, 0, 440, 196], phone: [444, 0, 508, 137], card: [444, 141, 508, 231],
  print0: [0, 182, 124, 364], print1: [128, 182, 252, 364], print2: [256, 200, 380, 382], reserved: [384, 235, 508, 325],
} as const;

export interface Paint {
  /** `#rrggbb`. */
  tint: string;
  /** Shapes are plain without it, floors and walls plastered. */
  surface?: Surface;
  /** 0 matt … 1 polished. */
  gloss?: number;
  /** Shines by itself, like a lamp shade; in the evening all of these are on. */
  glow?: number;
  /** What the glow is, when it is not a lamp. */
  behind?: keyof typeof BEHIND;
}

/** Windows seen from inside show the sky, seen from outside a lit room in the evening. A screen shines in its own colours. */
export const BEHIND = { lamp: 0, sky: 64, room: 128, screen: 192 };

/** For `MeshBuilder.sway`: floors and what is below them do not keep the light of the floor off. */
export const UNDER = -1;

const GROW = 1.6;
const srgb = new Map<string, [number, number, number]>();
/** Tints travel as square roots: eight bits are enough for dark ones too. */
export function rootTint(hex: string): [number, number, number] {
  let t = srgb.get(hex);
  if (!t) {
    const c = new THREE.Color(hex);
    t = [c.r, c.g, c.b].map((v) => Math.round(Math.sqrt(v) * 255)) as [number, number, number];
    srgb.set(hex, t);
  }
  return t;
}

/** The two directions a face of a box spans, by the axis it looks along. */
const SPAN = [[2, 1], [0, 2], [0, 1]];

const helper = new THREE.Object3D();
const local = new THREE.Matrix4();

export interface Placing {
  at?: Vec3;
  /** Radians about x, y and z. */
  turn?: Vec3;
  scale?: Vec3 | number;
}

/** A shape made once and set down many times. */
export interface Prefab {
  position: Float32Array;
  normal: Int8Array;
  tint: Uint8Array;
  aux: Uint8Array;
  uv: Float32Array;
  index: Uint32Array;
}

export class MeshBuilder {
  private position = new Float32Array(3 * 4096);
  private normal = new Int8Array(4 * 4096);
  private tint = new Uint8Array(4 * 4096);
  /** Surface layer, wall, glow, how much it moves in the wind (`UNDER`: lies below the floor). */
  private aux = new Uint8Array(4 * 4096);
  private uv = new Float32Array(2 * 4096);
  private index = new Uint32Array(3 * 8192);
  corners = 0;
  private used = 0;

  /** Where the following shapes go: the frame of a table, a wall, a zone. */
  frame = new THREE.Matrix4();
  /** Wall the following shapes hang on: they sink into the floor along with it. Or a piece of furniture, see `PIECE`. */
  wall = 0;
  /** 0 stands still … 1 leaves at the end of a twig; or `UNDER`. */
  sway = 0;

  private rgb: [number, number, number] = [255, 255, 255];
  private layer: number = SURFACE.plain;
  private per = 1;
  private plain = true;
  private gloss = 0;
  private glow = 0;
  private m = new THREE.Matrix4().elements;
  private flip = false;
  private sx = 1;
  private sy = 1;
  private sz = 1;

  paint({ tint, surface = 'plain', gloss = 0, glow = 0, behind }: Paint): this {
    this.rgb = rootTint(tint);
    this.layer = SURFACE[surface];
    this.plain = surface === 'plain';
    this.per = 1 / COVERS[surface];
    this.gloss = Math.round(gloss * 255);
    this.glow = BEHIND[behind ?? 'lamp'] + Math.round(glow * 63);
    return this;
  }

  private place({ at = [0, 0, 0], turn = [0, 0, 0], scale = 1 }: Placing) {
    const s = typeof scale === 'number' ? [scale, scale, scale] : scale;
    helper.position.set(...at);
    helper.rotation.set(...turn);
    helper.scale.set(s[0], s[1], s[2]);
    helper.updateMatrix();
    this.m = local.multiplyMatrices(this.frame, helper.matrix).elements;
    [this.sx, this.sy, this.sz] = s;
    this.flip = s[0] * s[1] * s[2] < 0;
  }

  private room(corners: number, indices: number) {
    if ((this.corners + corners) * 3 > this.position.length) {
      const n = Math.ceil(Math.max(this.corners + corners, (this.position.length / 3) * GROW));
      const grow = <T extends Float32Array | Int8Array | Uint8Array>(a: T, size: number): T => {
        const b = new (a.constructor as new (n: number) => T)(n * size);
        b.set(a);
        return b;
      };
      this.position = grow(this.position, 3);
      this.normal = grow(this.normal, 4);
      this.tint = grow(this.tint, 4);
      this.aux = grow(this.aux, 4);
      this.uv = grow(this.uv, 2);
    }
    if (this.used + indices > this.index.length) {
      const b = new Uint32Array(Math.ceil(Math.max(this.used + indices, this.index.length * GROW)));
      b.set(this.index);
      this.index = b;
    }
  }

  /** One corner in the current placing; `u`, `v` in metres. */
  private corner(x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, v: number): number {
    const { m } = this;
    const i = this.corners++;
    this.position[i * 3] = m[0] * x + m[4] * y + m[8] * z + m[12];
    this.position[i * 3 + 1] = m[1] * x + m[5] * y + m[9] * z + m[13];
    this.position[i * 3 + 2] = m[2] * x + m[6] * y + m[10] * z + m[14];
    // Stretching a shape turns its normals the other way.
    nx /= this.sx * this.sx;
    ny /= this.sy * this.sy;
    nz /= this.sz * this.sz;
    const a = m[0] * nx + m[4] * ny + m[8] * nz;
    const b = m[1] * nx + m[5] * ny + m[9] * nz;
    const c = m[2] * nx + m[6] * ny + m[10] * nz;
    const l = 127 / (Math.hypot(a, b, c) || 1);
    this.normal[i * 4] = Math.round(a * l);
    this.normal[i * 4 + 1] = Math.round(b * l);
    this.normal[i * 4 + 2] = Math.round(c * l);
    this.tint[i * 4] = this.rgb[0];
    this.tint[i * 4 + 1] = this.rgb[1];
    this.tint[i * 4 + 2] = this.rgb[2];
    this.tint[i * 4 + 3] = this.gloss;
    this.aux[i * 4] = this.layer;
    this.aux[i * 4 + 1] = this.wall;
    this.aux[i * 4 + 2] = this.glow;
    this.aux[i * 4 + 3] = this.sway === UNDER ? 255 : Math.round(this.sway * 250);
    this.uv[i * 2] = this.plain ? PLAIN[0] : u * this.per;
    this.uv[i * 2 + 1] = this.plain ? PLAIN[1] : v * this.per;
    return i;
  }

  /** The same corner once more, facing `n` (in the current placing). */
  private twin(i: number, n: THREE.Vector3) {
    const j = this.corner(0, 0, 0, n.x, n.y, n.z, 0, 0);
    this.position.copyWithin(j * 3, i * 3, i * 3 + 3);
  }

  private tri(a: number, b: number, c: number) {
    this.index[this.used++] = a;
    this.index[this.used++] = this.flip ? c : b;
    this.index[this.used++] = this.flip ? b : c;
  }
  private quad(a: number, b: number, c: number, d: number) {
    this.tri(a, b, c);
    this.tri(a, c, d);
  }

  /**
   * A box with chamfered edges. `cell`: longest distance between corners, so
   * that shade can fall across a large top. Wood runs along the longer side.
   */
  box(w: number, h: number, d: number, bevel = 0.012, p: Placing = {}, cell = 0): this {
    this.place(p);
    const size = [w, h, d];
    const r = Math.min(bevel, w / 2.02, h / 2.02, d / 2.02);
    const grain = this.layer === SURFACE.wood || this.layer === SURFACE.boards;
    /** Steps along x, y and z. */
    const steps = size.map((l) => (cell ? Math.max(1, Math.round((l - 2 * r) / cell)) : 1));
    const starts: number[] = [];
    // Faces in the order +x, -x, +y, -y, +z, -z; u and v span the face.
    for (let f = 0; f < 6; f++) {
      const axis = f >> 1;
      const sign = f % 2 ? -1 : 1;
      const [ua, va] = SPAN[axis];
      const [uw, vw, nu, nv] = [size[ua], size[va], steps[ua], steps[va]];
      const n = [0, 0, 0];
      n[axis] = sign;
      this.room((nu + 1) * (nv + 1), nu * nv * 6);
      const start = this.corners;
      starts.push(start);
      const turned = grain && vw > uw;
      const at = [0, 0, 0];
      at[axis] = (sign * size[axis]) / 2;
      for (let j = 0; j <= nv; j++) {
        for (let i = 0; i <= nu; i++) {
          at[ua] = (i / nu - 0.5) * (uw - 2 * r);
          at[va] = (j / nv - 0.5) * (vw - 2 * r);
          // Pictures start at the top: upright faces run downwards.
          const [u, v] = [at[ua], va === 1 ? -at[1] : at[va]];
          this.corner(at[0], at[1], at[2], n[0], n[1], n[2], turned ? v : u, turned ? u : v);
        }
      }
      // Seen from outside, u × v points along +axis for y only when swapped.
      const outwards = (axis === 0 ? -1 : axis === 1 ? -1 : 1) * sign > 0;
      for (let j = 0; j < nv; j++) {
        for (let i = 0; i < nu; i++) {
          const a = start + j * (nu + 1) + i;
          const b = a + 1;
          const c = b + nu + 1;
          const e = a + nu + 1;
          if (outwards) this.quad(a, b, c, e);
          else this.quad(a, e, c, b);
        }
      }
    }
    if (r <= 0) return this;
    this.room(0, (steps[0] + steps[1] + steps[2]) * 24 + 24);
    // The corner of a face at the given steps along x, y and z.
    const pick = (f: number, k: number[]) => {
      const [ua, va] = SPAN[f >> 1];
      return starts[f] + k[va] * (steps[ua] + 1) + k[ua];
    };
    for (let a = 0; a < 3; a++) {
      const [b, c] = [(a + 1) % 3, (a + 2) % 3];
      for (const sb of [0, 1]) {
        for (const sc of [0, 1]) {
          const fb = b * 2 + 1 - sb;
          const fc = c * 2 + 1 - sc;
          const k = [0, 0, 0];
          k[b] = sb * steps[b];
          k[c] = sc * steps[c];
          // The faces on both sides have their corners at the same places: no gap may open between them.
          for (let i = 0; i < steps[a]; i++) {
            const next = [...k];
            k[a] = i;
            next[a] = i + 1;
            if (sb === sc) this.quad(pick(fc, k), pick(fc, next), pick(fb, next), pick(fb, k));
            else this.quad(pick(fb, k), pick(fb, next), pick(fc, next), pick(fc, k));
          }
        }
      }
    }
    for (const x of [0, 1]) for (const y of [0, 1]) for (const z of [0, 1]) {
      const k = [x * steps[0], y * steps[1], z * steps[2]];
      const [p0, p1, p2] = [pick(1 - x, k), pick(3 - y, k), pick(5 - z, k)];
      if ((x + y + z) % 2) this.tri(p0, p1, p2);
      else this.tri(p2, p1, p0);
    }
    return this;
  }

  /**
   * What one sees of a board that something else covers: its four sides, their
   * chamfer, and a narrow lip that goes in underneath. Its top is at y = 0, or
   * a little lower on sides that are `sunk` (left, right, back, front).
   */
  kerb(w: number, h: number, d: number, bevel: number, cell: number, sunk: boolean[] = [], p: Placing = {}): this {
    this.place(p);
    const sides: [nx: number, nz: number, across: number, length: number, side: number][] = [[1, 0, w, d, 1], [0, 1, d, w, 3], [-1, 0, w, d, 0], [0, -1, d, w, 2]];
    // Once around: a place on the outline and which way it faces there.
    const path = sides.flatMap(([nx, nz, across, length, side]) => {
      const n = Math.max(1, Math.round((length - 2 * bevel) / cell));
      return Array.from({ length: n + 1 }, (_, i) => {
        const along = (i / n - 0.5) * (length - 2 * bevel);
        return { x: (nx * across) / 2 - nz * along, z: (nz * across) / 2 + nx * along, nx, nz, top: sunk[side] ? -0.004 : 0, last: i === n };
      });
    });
    const profile = [[0, -h, 1, 0], [0, -bevel, 1, 0], [bevel, 0, 0, 1], [bevel + 0.02, -0.004, 0, 1]];
    const row = profile.length;
    this.room(path.length * row, path.length * row * 6);
    const start = this.corners;
    for (const { x, z, nx, nz, top } of path) {
      for (const [inset, y, out, up] of profile) this.corner(x - nx * inset, y + up * top, z - nz * inset, nx * out, up, nz * out, x * nz + z * nx, y);
    }
    path.forEach(({ last }, i) => {
      const next = ((i + 1) % path.length) * row - i * row;
      for (let j = 0; j < row - (last ? 2 : 1); j++) {
        const a = start + i * row + j;
        this.quad(a, a + 1, a + next + 1, a + next);
      }
    });
    return this;
  }

  /**
   * A turned shape: `outline` runs from the bottom to the top as radius and
   * height. Edges sharper than 50° stay edges, the rest is smooth.
   */
  lathe(outline: [r: number, y: number][], n = 16, p: Placing = {}, from = 0, sweep = Math.PI * 2): this {
    this.place(p);
    // A rim without a chamfer names the same point twice: between those two there is no side that could face anywhere.
    const profile = outline.filter(([r, y], i) => !i || Math.hypot(r - outline[i - 1][0], y - outline[i - 1][1]) > 1e-6);
    const rings: { r: number; y: number; nr: number; ny: number; v: number }[] = [];
    const normals = profile.slice(1).map(([r, y], i) => {
      const [r0, y0] = profile[i];
      const l = Math.hypot(r - r0, y - y0);
      return [(y - y0) / l, (r0 - r) / l];
    });
    let v = 0;
    const joins: [number, number][] = [];
    profile.forEach(([r, y], i) => {
      if (i) v += Math.hypot(r - profile[i - 1][0], y - profile[i - 1][1]);
      const before = normals[i - 1];
      const after = normals[i];
      if (before && after && before[0] * after[0] + before[1] * after[1] > 0.64) {
        const l = Math.hypot(before[0] + after[0], before[1] + after[1]);
        rings.push({ r, y, nr: (before[0] + after[0]) / l, ny: (before[1] + after[1]) / l, v });
      } else {
        if (before) rings.push({ r, y, nr: before[0], ny: before[1], v });
        if (after) rings.push({ r, y, nr: after[0], ny: after[1], v });
      }
      if (after) joins.push([rings.length - 1, 0]);
      if (before) joins[i - 1][1] = rings.length - (after && !(before[0] * after[0] + before[1] * after[1] > 0.64) ? 2 : 1);
    });
    this.room(rings.length * (n + 1), joins.length * n * 6);
    const start = this.corners;
    const wide = Math.max(...profile.map(([r]) => r));
    for (const k of rings) {
      for (let i = 0; i <= n; i++) {
        const a = from + (sweep * i) / n;
        const c = Math.cos(a);
        const s = Math.sin(a);
        // A lid shows its surface flat, a side wrapped around.
        const lid = Math.abs(k.ny) > 0.8;
        this.corner(k.r * c, k.y, k.r * s, k.nr * c, k.ny, k.nr * s, lid ? k.r * c : a * wide, lid ? k.r * s : -k.v);
      }
    }
    for (const [lo, hi] of joins) {
      for (let i = 0; i < n; i++) {
        const a = start + lo * (n + 1) + i;
        const b = start + hi * (n + 1) + i;
        if (rings[lo].r > 1e-5) this.tri(a, b, a + 1);
        if (rings[hi].r > 1e-5) this.tri(a + 1, b, b + 1);
      }
    }
    return this;
  }

  /** A post, a pot, a plate: straight sides and chamfered rims. */
  cyl(top: number, bottom: number, h: number, n = 14, p: Placing = {}, bevel = 0.008): this {
    const b = Math.min(bevel, h / 2.1, top / 1.5 || bevel, bottom / 1.5 || bevel);
    return this.lathe([[0, 0], [Math.max(0, bottom - b), 0], [bottom, b], [top, h - b], [Math.max(0, top - b), h], [0, h]], n, p);
  }

  ball(r: number, n = 12, p: Placing = {}): this {
    const k = Math.max(3, Math.round(n * 0.6));
    const profile = Array.from({ length: k + 1 }, (_, i): [number, number] => {
      const a = (Math.PI * i) / k;
      return [i === 0 || i === k ? 0 : Math.sin(a) * r, -Math.cos(a) * r];
    });
    return this.lathe(profile, n, p);
  }

  /**
   * A board with rounded corners, lying flat: a table top, a cushion, a rug.
   * Stands on y = 0; `puff` lifts the middle of the top.
   */
  slab(w: number, h: number, d: number, corner: number, p: Placing = {}, bevel = 0.008, puff = 0, steps = 4): this {
    this.place(p);
    const r = Math.min(corner, w / 2 - 1e-4, d / 2 - 1e-4);
    const b = Math.min(bevel, h / 2.02, r);
    const rim: [x: number, z: number, nx: number, nz: number][] = [];
    [[1, 1, 0], [-1, 1, 1], [-1, -1, 2], [1, -1, 3]].forEach(([sx, sz, q]) => {
      for (let i = 0; i <= steps; i++) {
        const a = ((q + i / steps) * Math.PI) / 2;
        const [c, s] = [Math.cos(a), Math.sin(a)];
        rim.push([sx * (w / 2 - r) + c * r, sz * (d / 2 - r) + s * r, c, s]);
      }
    });
    const n = rim.length;
    const long = d > w && (this.layer === SURFACE.wood || this.layer === SURFACE.boards);
    // Underside, side low, side high, top; the chamfers join them up.
    const rings: [y: number, inset: number, ny: number][] = [[0, b, -1], [b, 0, 0], [h - b, 0, 0], [h, b, 1]];
    this.room(4 * (n + 1) + 2, n * 24);
    const start = this.corners;
    for (const [y, inset, ny] of rings) {
      let run = 0;
      for (let i = 0; i <= n; i++) {
        const [x, z, nx, nz] = rim[i % n];
        if (i) run += Math.hypot(x - rim[i - 1][0], z - rim[i - 1][1]);
        const [px, pz] = [x - nx * inset, z - nz * inset];
        const lean = ny && puff ? 0.35 : 0;
        if (ny) this.corner(px, y, pz, nx * lean, ny, nz * lean, long ? pz : px, long ? px : pz);
        else this.corner(px, y, pz, nx, 0, nz, run, -y);
      }
    }
    for (let k = 0; k < 3; k++) {
      for (let i = 0; i < n; i++) {
        const a = start + k * (n + 1) + i;
        this.quad(a, a + n + 1, a + n + 2, a + 1);
      }
    }
    const under = this.corner(0, 0, 0, 0, -1, 0, 0, 0);
    const over = this.corner(0, h + puff, 0, 0, 1, 0, 0, 0);
    for (let i = 0; i < n; i++) {
      this.tri(under, start + i, start + i + 1);
      this.tri(over, start + 3 * (n + 1) + i + 1, start + 3 * (n + 1) + i);
    }
    return this;
  }

  /** A round bar bent along a line; `r` may differ from start to end. */
  tube(path: Vec3[], r: number | ((k: number) => number), n = 8, p: Placing = {}, flat = 1): this {
    this.place(p);
    const radius = typeof r === 'number' ? () => r : r;
    const pts = path.map((q) => new THREE.Vector3(...q));
    const last = pts.length - 1;
    this.room((pts.length + 2) * (n + 1) + 2, pts.length * n * 6 + n * 6);
    const side = new THREE.Vector3();
    const up = new THREE.Vector3();
    const dir = new THREE.Vector3();
    const first = pts[1].clone().sub(pts[0]).normalize();
    side.set(Math.abs(first.y) > 0.9 ? 1 : 0, Math.abs(first.y) > 0.9 ? 0 : 1, 0).cross(first).normalize();
    const start = this.corners;
    let run = 0;
    pts.forEach((q, i) => {
      dir.copy(pts[Math.min(last, i + 1)]).sub(pts[Math.max(0, i - 1)]).normalize();
      side.addScaledVector(dir, -side.dot(dir)).normalize();
      up.copy(dir).cross(side);
      if (i) run += q.distanceTo(pts[i - 1]);
      const k = radius(last ? i / last : 0);
      for (let j = 0; j <= n; j++) {
        const a = (2 * Math.PI * j) / n;
        const c = Math.cos(a);
        const s = Math.sin(a) * flat;
        const x = side.x * c + up.x * s;
        const y = side.y * c + up.y * s;
        const z = side.z * c + up.z * s;
        const nl = Math.hypot(c, Math.sin(a) / flat);
        const nx = (side.x * c + (up.x * Math.sin(a)) / flat) / nl;
        const ny = (side.y * c + (up.y * Math.sin(a)) / flat) / nl;
        const nz = (side.z * c + (up.z * Math.sin(a)) / flat) / nl;
        this.corner(q.x + x * k, q.y + y * k, q.z + z * k, nx, ny, nz, run, (j / n) * k * 6);
      }
    });
    for (let i = 0; i < last; i++) {
      for (let j = 0; j < n; j++) {
        const a = start + i * (n + 1) + j;
        this.quad(a, a + 1, a + n + 2, a + n + 1);
      }
    }
    for (const end of [0, last]) {
      dir.copy(pts[end ? last : 1]).sub(pts[end ? last - 1 : 0]).normalize().multiplyScalar(end ? 1 : -1);
      const ring = start + end * (n + 1);
      const base = this.corners;
      for (let j = 0; j < n; j++) this.twin(ring + j, dir);
      for (let j = 1; j < n - 1; j++) {
        if (end) this.tri(base, base + j, base + j + 1);
        else this.tri(base, base + j + 1, base + j);
      }
    }
    return this;
  }

  /**
   * A grid of points given by a function of 0..1, 0..1: leaves, cushions, drapes.
   * `both`: seen from behind as well; a thin leaf looks the same from there.
   * `dye` gives each corner a colour of its own, linear.
   */
  sheet(nu: number, nv: number, at: (u: number, v: number) => Vec3, p: Placing = {}, both: boolean | 'leaf' = false, dye?: (u: number, v: number) => Vec3): this {
    this.place(p);
    this.room((nu + 1) * (nv + 1) * 2, nu * nv * 12);
    const e = 1e-3;
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const c = new THREE.Vector3();
    for (const side of both === true ? [1, -1] : [1]) {
      const start = this.corners;
      for (let j = 0; j <= nv; j++) {
        for (let i = 0; i <= nu; i++) {
          const u = i / nu;
          const v = j / nv;
          const q = at(u, v);
          // Where the sheet runs into a point, a spot next to it tells which way it faces.
          const [iu, iv] = [u < 0.5 ? 0.02 : -0.02, v < 0.5 ? 0.02 : -0.02];
          for (const [du, dv] of [[0, 0], [0, iv], [iu, 0], [3 * iu, 3 * iv]]) {
            const [s, t] = [u + du, v + dv];
            a.set(...at(Math.min(1, s + e), t)).sub(c.set(...at(Math.max(0, s - e), t)));
            b.set(...at(s, Math.min(1, t + e))).sub(c.set(...at(s, Math.max(0, t - e))));
            const size = a.length() * b.length();
            if (a.cross(b).length() > size * 1e-3 && size > 0) break;
          }
          a.normalize().multiplyScalar(side);
          const o = this.corner(q[0], q[1], q[2], a.x, a.y, a.z, u, v) * 4;
          if (dye) dye(u, v).forEach((x, n) => (this.tint[o + n] = Math.round(Math.sqrt(Math.min(1, x)) * 255)));
        }
      }
      for (let j = 0; j < nv; j++) {
        for (let i = 0; i < nu; i++) {
          const k = start + j * (nu + 1) + i;
          if (side > 0) this.quad(k, k + 1, k + nu + 2, k + nu + 1);
          if (side < 0 || both === 'leaf') this.quad(k, k + nu + 1, k + nu + 2, k + 1);
        }
      }
    }
    return this;
  }

  /**
   * An outline (see `rounded`) in x and y, `half` deep to both sides of z = 0,
   * with rims rounded by `round`. `lean`: how much narrower it gets per metre
   * above the origin.
   */
  extrude(outline: OutlinePoint[], half: number, round: number, p: Placing = {}, lean = 0, steps = 2): this {
    this.place(p);
    const n = outline.length;
    const rings: [z: number, inset: number, out: number, side: number][] = [];
    for (const s of [-1, 1]) {
      for (let i = 0; i <= steps; i++) {
        const a = ((s < 0 ? i / steps - 1 : i / steps) * Math.PI) / 2;
        rings.push([s * (half - round) + Math.sin(a) * round, round * (1 - Math.cos(a)), Math.cos(a), Math.sin(a)]);
      }
    }
    this.room(rings.length * (n + 1) + 2, (rings.length * n * 2 + n * 2) * 3);
    const start = this.corners;
    for (const [z, inset, out, side] of rings) {
      let run = 0;
      for (let i = 0; i <= n; i++) {
        const [x, y, nx, ny, bend] = outline[i % n];
        if (i) run += Math.hypot(x - outline[i - 1][0], y - outline[i - 1][1]);
        // A corner sharper than the rim cannot step back as far as its sides.
        const back = Math.min(inset, bend);
        const [px, py] = [x - nx * back, y - ny * back];
        const flat = Math.abs(side) > 0.99;
        this.corner(px, py, z * (1 - lean * py), nx * out, ny * out + lean * Math.abs(z) * Math.abs(side), side, flat ? px : run, flat ? -py : z);
      }
    }
    for (let k = 0; k + 1 < rings.length; k++) {
      for (let i = 0; i < n; i++) {
        const a = start + k * (n + 1) + i;
        this.quad(a, a + 1, a + n + 2, a + n + 1);
      }
    }
    const [cx, cy] = [0, 1].map((k) => outline.reduce((sum, q) => sum + q[k], 0) / n);
    for (const s of [-1, 1]) {
      const mid = this.corner(cx, cy, s * half * (1 - lean * cy), 0, lean * half, s, cx, -cy);
      const ring = start + (s < 0 ? 0 : (rings.length - 1) * (n + 1));
      for (let i = 0; i < n; i++) {
        if (s < 0) this.tri(mid, ring + i + 1, ring + i);
        else this.tri(mid, ring + i, ring + i + 1);
      }
    }
    return this;
  }

  /**
   * An upright board of many corners with holes in it: `xs` and `ys` are its
   * grid lines, `solid` tells which cells exist. Faces +z, or -z when `back`.
   */
  screen(xs: number[], ys: number[], z: number, back: boolean, solid: (i: number, j: number) => boolean): this {
    this.place({});
    this.room(xs.length * ys.length, xs.length * ys.length * 6);
    const start = this.corners;
    for (const y of ys) for (const x of xs) this.corner(x, y, z, 0, 0, back ? -1 : 1, back ? -x : x, -y);
    for (let j = 0; j + 1 < ys.length; j++) {
      for (let i = 0; i + 1 < xs.length; i++) {
        if (!solid(i, j)) continue;
        const a = start + j * xs.length + i;
        const c = a + xs.length;
        if (back) this.quad(a + 1, a, c, c + 1);
        else this.quad(a, a + 1, c + 1, c);
      }
    }
    return this;
  }

  /**
   * A moulding along x: `profile` gives the points of its outline in y and z
   * with their normals, over the top from +z to -z; `xs` where it has corners.
   */
  run(profile: [y: number, z: number, ny: number, nz: number][], xs: number[], p: Placing = {}): this {
    this.place(p);
    this.room(profile.length * xs.length, profile.length * xs.length * 6);
    const start = this.corners;
    let run = 0;
    profile.forEach(([y, z, ny, nz], i) => {
      if (i) run += Math.hypot(y - profile[i - 1][0], z - profile[i - 1][1]);
      for (const x of xs) this.corner(x, y, z, 0, ny, nz, x, run);
    });
    for (let j = 0; j + 1 < profile.length; j++) {
      // The same place twice is a sharp edge.
      if (Math.hypot(profile[j + 1][0] - profile[j][0], profile[j + 1][1] - profile[j][1]) < 1e-6) continue;
      for (let i = 0; i + 1 < xs.length; i++) {
        const a = start + j * xs.length + i;
        this.quad(a, a + 1, a + xs.length + 1, a + xs.length);
      }
    }
    return this;
  }

  /**
   * The cut of a wall that stands on the x axis, `half` thick to both sides:
   * up one end, along the top and down the other, with soft edges all the way.
   */
  rim(x0: number, x1: number, foot: [number, number], top: number, half: number, r: number, cell: number): this {
    this.place({});
    // Points of the outline, and which way it faces there.
    const line = (a: number, b: number) => {
      const n = Math.max(1, Math.round(Math.abs(b - a) / cell));
      return Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n);
    };
    const k = Math.SQRT1_2;
    const path: [x: number, y: number, nx: number, ny: number][] = [
      ...line(foot[0], top - r).map((y): [number, number, number, number] => [x0, y, -1, 0]),
      [x0 + r - k * r, top - r + k * r, -k, k],
      ...line(x0 + r, x1 - r).map((x): [number, number, number, number] => [x, top, 0, 1]),
      [x1 - r + k * r, top - r + k * r, k, k],
      ...line(top - r, foot[1]).map((y): [number, number, number, number] => [x1, y, 1, 0]),
    ];
    // Its first and last lines lie behind the faces of the wall, so that nothing shines through where the two meet.
    const ring: [s: number, c: number, z: number][] = [[-1, 1, half - 0.002], [0, 1, half], [k, k, half - r + k * r], [1, 0, half - r], [1, 0, r - half], [k, -k, r - half - k * r], [0, -1, -half], [-1, -1, 0.002 - half]];
    this.room(path.length * ring.length, path.length * ring.length * 6);
    const start = this.corners;
    for (const [x, y, nx, ny] of path) {
      for (const [s, c, z] of ring) {
        const [px, py] = [x - nx * r * (1 - s), y - ny * r * (1 - s)];
        if (s >= 0) this.corner(px, py, z, nx * s, ny * s, c, x, z);
        else this.corner(Math.min(x1 - 2 * r, Math.max(x0 + 2 * r, px)), Math.min(top - 2 * r, py), z, 0, 0, c, x, z);
      }
    }
    for (let i = 0; i + 1 < path.length; i++) {
      for (let j = 0; j + 1 < ring.length; j++) {
        const a = start + i * ring.length + j;
        this.quad(a, a + ring.length, a + ring.length + 1, a + 1);
      }
    }
    return this;
  }

  /** One of the small pictures of `ART`, upright, facing +z. */
  art(name: keyof typeof ART, w: number, h: number, p: Placing = {}, glow = 0): this {
    const [x0, y0, x1, y1] = ART[name].map((v) => v / 512);
    this.paint({ tint: '#ffffff', surface: 'art', gloss: glow ? 0.4 : 0, glow, behind: 'screen' });
    return this.face([[-w / 2, -h / 2, 0], [w / 2, -h / 2, 0], [w / 2, h / 2, 0], [-w / 2, h / 2, 0]], [0, 0, 1], [[x0, y1], [x1, y1], [x1, y0], [x0, y0]], p);
  }

  /** Any four corners, given in order around it; seen from the side of `n`. */
  face(points: Vec3[], n: Vec3, uv: [number, number][], p: Placing = {}): this {
    this.place(p);
    this.room(points.length, points.length * 3);
    const ids = points.map((q, i) => this.corner(q[0], q[1], q[2], n[0], n[1], n[2], uv[i][0], uv[i][1]));
    for (let i = 2; i < ids.length; i++) this.tri(ids[0], ids[i - 1], ids[i]);
    return this;
  }

  /** Keeps what was built so far as a shape of its own and starts over. */
  take(): Prefab {
    const n = this.corners;
    const out: Prefab = {
      position: this.position.slice(0, n * 3),
      normal: this.normal.slice(0, n * 4),
      tint: this.tint.slice(0, n * 4),
      aux: this.aux.slice(0, n * 4),
      uv: this.uv.slice(0, n * 2),
      index: this.index.slice(0, this.used),
    };
    this.corners = this.used = 0;
    return out;
  }

  /** Sets a ready shape down. */
  put(s: Prefab, p: Placing = {}): this {
    this.place(p);
    const n = s.position.length / 3;
    this.room(n, s.index.length);
    const { m } = this;
    const from = this.corners;
    const scale = 1 / (Math.hypot(m[0], m[1], m[2]) || 1);
    for (let i = 0; i < n; i++) {
      const x = s.position[i * 3];
      const y = s.position[i * 3 + 1];
      const z = s.position[i * 3 + 2];
      const o = from + i;
      this.position[o * 3] = m[0] * x + m[4] * y + m[8] * z + m[12];
      this.position[o * 3 + 1] = m[1] * x + m[5] * y + m[9] * z + m[13];
      this.position[o * 3 + 2] = m[2] * x + m[6] * y + m[10] * z + m[14];
      const a = s.normal[i * 4] * scale;
      const b = s.normal[i * 4 + 1] * scale;
      const c = s.normal[i * 4 + 2] * scale;
      this.normal[o * 4] = Math.round(m[0] * a + m[4] * b + m[8] * c);
      this.normal[o * 4 + 1] = Math.round(m[1] * a + m[5] * b + m[9] * c);
      this.normal[o * 4 + 2] = Math.round(m[2] * a + m[6] * b + m[10] * c);
      this.aux[o * 4 + 1] = this.wall;
    }
    this.tint.set(s.tint, from * 4);
    this.uv.set(s.uv, from * 2);
    for (let i = 0; i < n; i++) {
      this.aux[(from + i) * 4] = s.aux[i * 4];
      this.aux[(from + i) * 4 + 2] = s.aux[i * 4 + 2];
      this.aux[(from + i) * 4 + 3] = s.aux[i * 4 + 3];
    }
    for (let i = 0; i < s.index.length; i += 3) {
      this.index[this.used + i] = s.index[i] + from;
      this.index[this.used + i + 1] = s.index[i + (this.flip ? 2 : 1)] + from;
      this.index[this.used + i + 2] = s.index[i + (this.flip ? 1 : 2)] + from;
    }
    this.used += s.index.length;
    this.corners += n;
    return this;
  }

  get triangles() {
    return this.used / 3;
  }

  build(): THREE.BufferGeometry {
    return geometryOf(this.take());
  }
}

const cache = new Map<string, Prefab>();
/** Shapes that look the same everywhere are made once. */
export function once(key: string, make: () => Prefab): Prefab {
  let s = cache.get(key);
  if (!s) cache.set(key, (s = make()));
  return s;
}

/** A soft line through a few places. */
export const curve = (places: Vec3[], steps: number, closed = false): Vec3[] =>
  new THREE.CatmullRomCurve3(places.map((q) => new THREE.Vector3(...q)), closed).getPoints(steps).map((q) => q.toArray() as Vec3);

/** A point of an outline, which way the outline faces there, and the radius of an outer corner. */
export type OutlinePoint = [x: number, y: number, nx: number, ny: number, bend: number];

/** An outline from its corners, anticlockwise; the third number rounds a corner. */
export function rounded(corners: [x: number, y: number, r: number][], steps = 3): OutlinePoint[] {
  const out: OutlinePoint[] = [];
  corners.forEach(([x, y, r], i) => {
    const [ax, ay] = corners[(i + corners.length - 1) % corners.length];
    const [bx, by] = corners[(i + 1) % corners.length];
    const la = Math.hypot(x - ax, y - ay);
    const lb = Math.hypot(bx - x, by - y);
    const before = Math.atan2(-(x - ax), y - ay);
    let bend = Math.atan2(-(bx - x), by - y) - before;
    if (bend > Math.PI) bend -= 2 * Math.PI;
    if (bend < -Math.PI) bend += 2 * Math.PI;
    // How far from the corner the bend begins; no further than half a side.
    const cut = Math.min(r * Math.tan(Math.abs(bend) / 2), la / 2, lb / 2);
    const size = cut / (Math.tan(Math.abs(bend) / 2) || 1);
    const sign = bend < 0 ? -1 : 1;
    const [sx, sy] = [x - ((x - ax) / la) * cut, y - ((y - ay) / la) * cut];
    const [cx, cy] = [sx - Math.cos(before) * size * sign, sy - Math.sin(before) * size * sign];
    for (let k = 0; k <= steps; k++) {
      const a = before + (bend * k) / steps;
      out.push([cx + Math.cos(a) * size * sign, cy + Math.sin(a) * size * sign, Math.cos(a), Math.sin(a), bend > 0.01 ? size : Infinity]);
    }
  });
  return out;
}

export interface Part {
  shape: Prefab;
  /** Where its origin goes; parts are never turned. */
  at: Vec3;
  /** Added to the numbers of its walls. */
  walls: number;
}

/**
 * Puts finished parts into one shape. `spots` are corners that belong to no
 * triangle: nobody sees them, but light is worked out for them as well, as it
 * falls on something `facing` that way.
 */
export function join(parts: Part[], spots: Vec3[] = [], facing: Vec3[] = []): Prefab {
  const corners = parts.reduce((n, p) => n + p.shape.position.length / 3, 0);
  const n = corners + spots.length;
  const out: Prefab = {
    position: new Float32Array(n * 3),
    normal: new Int8Array(n * 4),
    tint: new Uint8Array(n * 4),
    aux: new Uint8Array(n * 4),
    uv: new Float32Array(n * 2),
    index: new Uint32Array(parts.reduce((m, p) => m + p.shape.index.length, 0)),
  };
  let at = 0;
  let used = 0;
  for (const { shape: s, at: [x, y, z], walls } of parts) {
    const m = s.position.length / 3;
    for (let i = 0; i < m; i++) {
      out.position[(at + i) * 3] = s.position[i * 3] + x;
      out.position[(at + i) * 3 + 1] = s.position[i * 3 + 1] + y;
      out.position[(at + i) * 3 + 2] = s.position[i * 3 + 2] + z;
    }
    out.normal.set(s.normal, at * 4);
    out.tint.set(s.tint, at * 4);
    out.aux.set(s.aux, at * 4);
    if (walls) for (let i = 0; i < m; i++) if (s.aux[i * 4 + 1]) out.aux[(at + i) * 4 + 1] = s.aux[i * 4 + 1] + walls;
    out.uv.set(s.uv, at * 2);
    for (let i = 0; i < s.index.length; i++) out.index[used + i] = s.index[i] + at;
    used += s.index.length;
    at += m;
  }
  spots.forEach((q, i) => {
    out.position.set(q, (corners + i) * 3);
    out.normal.set((facing[i] ?? [0, 1, 0]).map((v) => v * 127), (corners + i) * 4);
  });
  return out;
}

/** Triangles that stay together when a shape is put in order. */
const RUN = 96;

/**
 * Puts what is nearest to somebody looking from `from` first, so that few
 * points are painted twice. The corners keep their numbers: the light is
 * noted down by them.
 */
export function nearFirst({ position: p, index }: Pick<Prefab, 'position' | 'index'>, [dx, dy, dz]: Vec3) {
  const old = index.slice();
  const runs: { from: number; to: number; near: number }[] = [];
  for (let from = 0; from < old.length; from += RUN * 3) {
    const to = Math.min(old.length, from + RUN * 3);
    let near = 0;
    for (let i = from; i < to; i++) near += p[old[i] * 3] * dx + p[old[i] * 3 + 1] * dy + p[old[i] * 3 + 2] * dz;
    runs.push({ from, to, near: near / (to - from) });
  }
  runs.sort((a, b) => b.near - a.near);
  let at = 0;
  for (const { from, to } of runs) {
    index.set(old.subarray(from, to), at);
    at += to - from;
  }
}

export function geometryOf(s: Prefab): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(s.position, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(s.normal, 4, true));
  g.setAttribute('tint', new THREE.BufferAttribute(s.tint, 4, true));
  g.setAttribute('aux', new THREE.BufferAttribute(s.aux, 4));
  g.setAttribute('uv', new THREE.BufferAttribute(s.uv, 2));
  const wide = s.position.length / 3 > 65535;
  g.setIndex(new THREE.BufferAttribute(wide ? s.index : new Uint16Array(s.index), 1));
  return g;
}
