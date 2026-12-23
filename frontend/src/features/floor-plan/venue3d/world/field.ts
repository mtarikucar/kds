import * as THREE from 'three';
import type { Vec3 } from './mesh';
import { mood } from './mood';

/** The six ways a side can face: what comes from there is noted for each of them. */
export const SIDES: Vec3[] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];

/** Lamps hang over the tables, and there is no ceiling that would send their light back: in the evening faces get this much of what falls on heads. */
const FILL = 0.4;

/** Metres on the plan of the building: x to the right, z to the front. */
export interface Rect {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

/**
 * Light at chest height, on a grid over a storey, for people and for what
 * comes and goes: from six sides, by day and in the evening.
 */
export class LightField {
  readonly spots: { at: Vec3; n: Vec3 }[] = [];
  private cols: number;
  private rows: number;
  /** Four numbers for each side of each place; first by day, then in the evening. */
  private values: [Float32Array, Float32Array] | null = null;

  constructor(private area: Rect, cell = 0.7, height = 1.12) {
    this.cols = Math.max(2, Math.ceil((area.x1 - area.x0) / cell) + 1);
    this.rows = Math.max(2, Math.ceil((area.z1 - area.z0) / cell) + 1);
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        const at: Vec3 = [area.x0 + ((area.x1 - area.x0) * c) / (this.cols - 1), height, area.z0 + ((area.z1 - area.z0) * r) / (this.rows - 1)];
        for (const n of SIDES) this.spots.push({ at, n });
      }
    }
  }

  /** Spots inside a wall or a cupboard know nothing: their neighbours answer for them. */
  fill(values: [Float32Array, Float32Array]) {
    const { cols, rows } = this;
    const open = values[1];
    const known = new Set<number>();
    for (let i = 0; i < cols * rows; i++) {
      let free = 0;
      for (let k = 0; k < 6; k++) free += open[(i * 6 + k) * 4 + 3];
      if (free > 1.2) known.add(i);
    }
    while (known.size && known.size < cols * rows) {
      const found: [number, number[]][] = [];
      for (let i = 0; i < cols * rows; i++) {
        if (known.has(i)) continue;
        const [c, r] = [i % cols, Math.floor(i / cols)];
        const near = [[-1, 0], [1, 0], [0, -1], [0, 1]]
          .filter(([dc, dr]) => c + dc >= 0 && c + dc < cols && r + dr >= 0 && r + dr < rows)
          .map(([dc, dr]) => i + dc + dr * cols)
          .filter((j) => known.has(j));
        if (near.length) found.push([i, near]);
      }
      for (const [i, near] of found) {
        for (const v of values) for (let k = 0; k < 24; k++) v[i * 24 + k] = near.reduce((s, j) => s + v[j * 24 + k], 0) / near.length;
      }
      for (const [i] of found) known.add(i);
    }
    values.forEach((v) => this.calm(v));
    this.values = values;
  }

  /** Right next to a lamp the light grows without end. Nobody stands inside a lamp: there it leaves the usual light of the storey only so far. */
  private calm(v: Float32Array) {
    const places = this.cols * this.rows;
    for (let k = 0; k < 24; k++) {
      if (k % 4 === 3) continue;
      const usual = Array.from({ length: places }, (_, i) => v[i * 24 + k]).sort((a, b) => a - b)[places >> 1];
      for (let i = k; i < places * 24; i += 24) if (v[i] > usual) v[i] = usual + (v[i] - usual) / (1 + (v[i] - usual) / 1.1);
    }
  }

  private near(x: number, z: number): [i: number, weight: number][] {
    const { area, cols, rows } = this;
    const u = Math.min(cols - 1.001, Math.max(0, ((x - area.x0) / (area.x1 - area.x0)) * (cols - 1)));
    const w = Math.min(rows - 1.001, Math.max(0, ((z - area.z0) / (area.z1 - area.z0)) * (rows - 1)));
    const [c, r] = [Math.floor(u), Math.floor(w)];
    const [fu, fw] = [u - c, w - r];
    const i = r * cols + c;
    return [[i, (1 - fu) * (1 - fw)], [i + 1, fu * (1 - fw)], [i + cols, (1 - fu) * fw], [i + cols + 1, fu * fw]];
  }

  /**
   * Light at a place of the plan, just now: colour for each of the six sides,
   * with how much of the big lamp arrives in the fourth number.
   */
  at(x: number, z: number, out: Float32Array | Float64Array, o: number) {
    const v = this.values;
    const dusk = mood.uDusk.value;
    if (!v) {
      for (let k = 0; k < 6; k++) out.set([0.7, 0.6, 0.52, 0.8 * (1 - dusk)], o + k * 4);
      return;
    }
    out.fill(0, o, o + 24);
    for (const [i, weight] of this.near(x, z)) {
      const lamp = v[0][(i * 6 + 2) * 4 + 3] * weight * (1 - dusk);
      for (let k = 0; k < 6; k++) {
        const q = (i * 6 + k) * 4;
        const top = (i * 6 + 2) * 4;
        const fill = k === 2 ? 0 : FILL;
        for (let j = 0; j < 3; j++) out[o + k * 4 + j] += weight * (v[0][q + j] * (1 - dusk) + (v[1][q + j] + fill * v[1][top + j]) * dusk);
        out[o + k * 4 + 3] += lamp;
      }
    }
  }

  /** Light on a small thing at a place of the plan, facing `n`; as in the pictures of the light. */
  on(x: number, z: number, n: THREE.Vector3, day: Float32Array, dusk: Float32Array, o: number) {
    const v = this.values;
    const lamp = Math.max(0, n.dot(mood.uToSun.value) * 0.9 + 0.1) / mood.uToSun.value.y;
    if (!v) {
      day.set([0.7, 0.6, 0.52, 0.8 * lamp], o);
      dusk.set([0.3, 0.2, 0.12, 0.8], o);
      return;
    }
    const sides: [number, number][] = [[n.x > 0 ? 0 : 1, n.x * n.x], [n.y > 0 ? 2 : 3, n.y * n.y], [n.z > 0 ? 4 : 5, n.z * n.z]];
    for (const [i, weight] of this.near(x, z)) {
      for (const [k, part] of sides) {
        const q = (i * 6 + k) * 4;
        for (let j = 0; j < 3; j++) day[o + j] += weight * part * v[0][q + j];
        for (let j = 0; j < 4; j++) dusk[o + j] += weight * part * v[1][q + j];
      }
      day[o + 3] += weight * lamp * v[0][(i * 6 + 2) * 4 + 3];
    }
  }
}
