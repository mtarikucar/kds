import * as THREE from 'three';
import { rootTint } from '../../floor-plan/venue3d/world/mesh';

export type Spot = [x: number, y: number, z: number];

/** Windows of a wall; `none` is plain plaster, `cut` the edge of the disc. */
export const FRONT = { none: 0, tall: 1, wide: 2, glass: 3, cut: 5 } as const;

const GROW = 1.7;

/** Collects the faces of a town: everything that stands on the ground goes into one shape. */
export class TownPen {
  private position = new Float32Array(3 * 65536);
  /** The same corners where light is worked out for them: feet of walls a little above the ground. */
  private lit = new Float32Array(3 * 65536);
  private normal = new Int8Array(4 * 65536);
  private tint = new Uint8Array(4 * 65536);
  private aux = new Uint8Array(4 * 65536);
  private uv = new Float32Array(2 * 65536);
  /** How far from the place the thing stands, and the height of its foot: it grows from there. */
  private foot = new Float32Array(2 * 65536);
  private index = new Uint32Array(3 * 65536);
  corners = 0;
  private used = 0;
  private rgb = [255, 255, 255];
  private gloss = 0;
  front = 0;
  seed = 0;
  /** Of the thing that is being drawn; below 0 for what is there from the start. */
  far = 0;
  floor = 0;

  paint(tint: string, gloss = 0.1): this {
    this.rgb = rootTint(tint);
    this.gloss = Math.round(gloss * 255);
    return this;
  }

  /** `lift`: metres its light is looked for higher up than it is. */
  corner([x, y, z]: Spot, [nx, ny, nz]: Spot, u = 0, v = 0, lift = 0): number {
    const i = this.corners++;
    if (i * 3 >= this.position.length) {
      // All of them hold the same number of corners.
      const n = Math.ceil((this.position.length / 3) * GROW);
      const to = <T extends Float32Array | Int8Array | Uint8Array>(a: T, size: number): T => {
        const b = new (a.constructor as new (n: number) => T)(n * size);
        b.set(a);
        return b;
      };
      this.position = to(this.position, 3);
      this.lit = to(this.lit, 3);
      this.normal = to(this.normal, 4);
      this.tint = to(this.tint, 4);
      this.aux = to(this.aux, 4);
      this.uv = to(this.uv, 2);
      this.foot = to(this.foot, 2);
    }
    this.position[i * 3] = this.lit[i * 3] = x;
    this.position[i * 3 + 1] = y;
    this.lit[i * 3 + 1] = y + lift;
    this.position[i * 3 + 2] = this.lit[i * 3 + 2] = z;
    const l = 127 / (Math.hypot(nx, ny, nz) || 1);
    this.normal[i * 4] = Math.round(nx * l);
    this.normal[i * 4 + 1] = Math.round(ny * l);
    this.normal[i * 4 + 2] = Math.round(nz * l);
    this.tint[i * 4] = this.rgb[0];
    this.tint[i * 4 + 1] = this.rgb[1];
    this.tint[i * 4 + 2] = this.rgb[2];
    this.tint[i * 4 + 3] = this.gloss;
    this.aux[i * 4] = this.front;
    this.aux[i * 4 + 2] = this.seed;
    this.uv[i * 2] = u;
    this.uv[i * 2 + 1] = v;
    this.foot[i * 2] = this.far;
    this.foot[i * 2 + 1] = this.floor;
    return i;
  }

  triangle(a: number, b: number, c: number) {
    if (this.used + 3 > this.index.length) {
      const next = new Uint32Array(Math.ceil((this.index.length / 3) * GROW) * 3);
      next.set(this.index);
      this.index = next;
    }
    this.index[this.used++] = a;
    this.index[this.used++] = b;
    this.index[this.used++] = c;
  }

  /** A flat face with its corners anticlockwise as seen from outside; it finds out itself where it looks. */
  face(at: Spot[], lift = 0) {
    const n: Spot = [0, 0, 0];
    for (let i = 0; i < at.length; i++) {
      const [a, b, c] = at[i];
      const [d, e, f] = at[(i + 1) % at.length];
      n[0] += (b - e) * (c + f);
      n[1] += (c - f) * (a + d);
      n[2] += (a - d) * (b + e);
    }
    if (Math.hypot(...n) < 1e-3) return;
    const first = this.corners;
    for (const p of at) this.corner(p, n, 0, 0, lift);
    for (let i = 2; i < at.length; i++) this.triangle(first, first + i - 1, first + i);
  }

  /** Numbers of the faces so far: a mark to draw some of them by themselves. */
  get mark() {
    return this.used;
  }

  /** `drawn`: as it is looked at; `lit`: as light is worked out for it. */
  done(): { drawn: THREE.BufferGeometry; lit: THREE.BufferGeometry } {
    const n = this.corners;
    const drawn = new THREE.BufferGeometry();
    const put = (name: string, a: THREE.TypedArray, size: number, unit = false) => {
      const attribute = new THREE.BufferAttribute(a.slice(0, n * size), size, unit);
      drawn.setAttribute(name, attribute);
      return attribute;
    };
    put('position', this.position, 3);
    const normal = put('normal', this.normal, 4, true);
    put('tint', this.tint, 4, true);
    const aux = put('aux', this.aux, 4);
    put('uv', this.uv, 2);
    put('foot', this.foot, 2);
    drawn.setIndex(new THREE.BufferAttribute(this.index.slice(0, this.used), 1));
    const lit = new THREE.BufferGeometry();
    lit.setAttribute('position', new THREE.BufferAttribute(this.lit.slice(0, n * 3), 3));
    lit.setAttribute('normal', normal);
    lit.setAttribute('aux', aux);
    lit.setIndex(drawn.index);
    return { drawn, lit };
  }
}
