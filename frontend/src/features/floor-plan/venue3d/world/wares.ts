import * as THREE from 'three';
import { TableStatus } from '../../../../types';
import { takenSeats, type Seat } from '../life';
import { CHINA, METAL, STEEL, TABLE_TOP, once } from './furnish';
import { LIGHT_ROW, SUN } from './light';
import { bodyMaterial } from './material';
import { MeshBuilder, geometryOf, type Paint, type Prefab } from './mesh';
import type { TableModel } from './room';
import type { LightField } from './storey';

/**
 * What stands on the tables: plates where people eat, flowers on free tables,
 * a card on reserved ones. Changes with the orders, so it is a small shape of
 * its own that takes its light from the field of the storey.
 */

const { sin, cos, PI, min, max, hypot } = Math;
const GLASS: Paint = { tint: '#dfeaea', gloss: 1 };

const plate = (b: MeshBuilder, r = 0.112) =>
  b.paint(CHINA).lathe([[0, 0], [r * 0.6, 0], [r * 0.68, 0.004], [r * 0.98, 0.013], [r, 0.017], [r * 0.93, 0.0165], [r * 0.66, 0.008], [0, 0.007]], 16);

/** Fork on the left, knife on the right of somebody who sits at +z. */
function cutlery(b: MeshBuilder) {
  b.paint(STEEL);
  for (const s of [-1, 1]) b.box(0.011, 0.004, 0.13, 0, { at: [s * 0.142, 0.003, 0.01] });
  b.box(0.022, 0.004, 0.04, 0, { at: [-0.142, 0.003, -0.07] });
}
const glass = (b: MeshBuilder, x: number, z: number, drink: string) => {
  b.paint(GLASS).lathe([[0, 0], [0.024, 0], [0.027, 0.004], [0.031, 0.088], [0.028, 0.088], [0.026, 0.075]], 9, { at: [x, 0, z] });
  b.paint({ tint: drink, gloss: 0.6 }).lathe([[0.0275, 0.012], [0.0302, 0.07], [0, 0.0705]], 9, { at: [x, 0, z] });
};

const DISHES: ((b: MeshBuilder) => void)[] = [
  // Köfte with rice and salad.
  (b) => {
    plate(b);
    b.paint({ tint: '#7b4427' });
    for (let i = 0; i < 4; i++) b.slab(0.034, 0.02, 0.058, 0.014, { at: [-0.052 + i * 0.03, 0.009, 0.034 - (i % 2) * 0.006], turn: [0, 0.25, 0] }, 0.008, 0.002, 2);
    b.paint({ tint: '#fbf5e6' }).ball(0.036, 8, { at: [0.045, 0.012, -0.03], scale: [1, 0.62, 1] });
    b.paint({ tint: '#5d9b47' });
    for (let i = 0; i < 5; i++) b.ball(0.017, 6, { at: [-0.055 + 0.016 * i, 0.014, -0.045 + 0.012 * (i % 2)], scale: [1.3, 0.5, 1] });
    b.paint({ tint: '#c23b2c', gloss: 0.4 }).ball(0.014, 8, { at: [-0.012, 0.02, -0.056] }).ball(0.012, 8, { at: [-0.04, 0.02, -0.062] });
    cutlery(b);
    glass(b, 0.13, -0.12, '#f7f3ea');
  },
  // Pizza.
  (b) => {
    plate(b, 0.128);
    b.paint({ tint: '#d19a58' }).lathe([[0, 0.009], [0.098, 0.009], [0.106, 0.016], [0.098, 0.024], [0.088, 0.019]], 16);
    b.paint({ tint: '#e9b657' }).lathe([[0.09, 0.0185], [0, 0.0205]], 16);
    b.paint({ tint: '#b8402c' });
    for (let i = 0; i < 7; i++) b.lathe([[0.014, 0], [0.014, 0.003], [0, 0.0032]], 7, { at: [cos(i * 2.4) * 0.027 * Math.sqrt(i + 0.4), 0.0195, sin(i * 2.4) * 0.027 * Math.sqrt(i + 0.4)] });
    b.paint({ tint: '#4d8a3e' });
    for (let i = 0; i < 5; i++) b.ball(0.009, 5, { at: [cos(i * 1.9 + 1) * 0.05, 0.0225, sin(i * 1.9 + 1) * 0.05], scale: [1.5, 0.35, 1] });
    cutlery(b);
    glass(b, 0.14, -0.12, '#a8432a');
  },
  // Burger and chips.
  (b) => {
    plate(b);
    b.paint({ tint: '#c98a45', gloss: 0.2 }).cyl(0.044, 0.042, 0.014, 12, { at: [-0.026, 0.008, 0.012] }, 0.005);
    b.paint({ tint: '#5d9b47' }).lathe([[0, 0.021], [0.05, 0.021], [0.052, 0.025], [0, 0.027]], 12, { at: [-0.026, 0, 0.012] });
    b.paint({ tint: '#5a3220' }).cyl(0.045, 0.045, 0.012, 12, { at: [-0.026, 0.026, 0.012] }, 0.004);
    b.paint({ tint: '#d99a4e', gloss: 0.25 }).lathe([[0.046, 0.038], [0.047, 0.046], [0.036, 0.062], [0.018, 0.069], [0, 0.071]], 12, { at: [-0.026, 0, 0.012] });
    b.paint({ tint: '#ecbd55' });
    for (let i = 0; i < 9; i++) b.box(0.009, 0.009, 0.05, 0, { at: [0.048 + 0.011 * (i % 3), 0.014 + 0.009 * Math.floor(i / 3), -0.008 + 0.01 * (i % 2)], turn: [0, 0.3 * sin(i * 2.1), 0] });
    glass(b, 0.13, -0.11, '#5b2a18');
  },
  // A bowl of salad.
  (b) => {
    b.paint(CHINA).lathe([[0, 0], [0.045, 0], [0.05, 0.004], [0.088, 0.042], [0.095, 0.05], [0.09, 0.05], [0.08, 0.04]], 16);
    ['#5d9b47', '#7db35a', '#4d8a3e'].forEach((tint, k) => {
      b.paint({ tint });
      for (let i = 0; i < 5; i++) b.ball(0.022, 6, { at: [cos(i * 1.26 + k) * (0.024 + 0.016 * k), 0.04 + 0.004 * k, sin(i * 1.26 + k) * (0.024 + 0.016 * k)], scale: [1.35, 0.5, 1] });
    });
    b.paint({ tint: '#c23b2c', gloss: 0.4 });
    for (let i = 0; i < 4; i++) b.ball(0.012, 7, { at: [cos(i * 1.7) * 0.04, 0.054, sin(i * 1.7) * 0.04] });
    cutlery(b);
    glass(b, 0.13, -0.12, '#f2c14b');
  },
];

const dish = (i: number): Prefab => once(`dish ${i}`, () => {
  const b = new MeshBuilder();
  DISHES[i](b);
  return b.take();
});

/** What a table shares: water and bread. */
const middle = () => once('carafe', () => {
  const b = new MeshBuilder();
  b.paint(GLASS).lathe([[0, 0], [0.043, 0], [0.047, 0.006], [0.047, 0.1], [0.022, 0.15], [0.026, 0.19], [0.022, 0.19]], 14, { at: [-0.075, 0, 0] });
  b.paint({ tint: '#c79a62', surface: 'wicker' }).lathe([[0, 0], [0.06, 0], [0.075, 0.034], [0.07, 0.034], [0.058, 0.01], [0, 0.01]], 14, { at: [0.075, 0, 0] });
  b.paint({ tint: '#d9a35c' });
  for (let i = 0; i < 4; i++) b.ball(0.026, 8, { at: [0.075 + cos(i * 1.6) * 0.03, 0.03, sin(i * 1.6) * 0.03], scale: [1.35, 0.7, 0.9], turn: [0, i, 0] });
  return b.take();
});

/** Three stems in a small vase. */
const vase = () => once('vase', () => {
  const b = new MeshBuilder();
  b.paint(CHINA).lathe([[0, 0], [0.026, 0], [0.036, 0.028], [0.03, 0.062], [0.017, 0.088], [0.021, 0.1], [0.015, 0.1]], 14);
  b.sway = 0.15;
  [['#e2703a', 0], ['#f2e6d0', 2.1], ['#d9a441', 4.2]].forEach(([tint, a]) => {
    const [x, z] = [cos(a as number) * 0.034, sin(a as number) * 0.034];
    const y = 0.17 + 0.018 * sin((a as number) * 2);
    b.paint({ tint: '#5f8f4c' }).tube([[0, 0.09, 0], [x * 0.5, 0.14, z * 0.5], [x, y, z]], 0.003, 5);
    b.paint({ tint: tint as string });
    for (let i = 0; i < 6; i++) b.ball(0.012, 6, { at: [x + cos(i * 1.05) * 0.015, y + 0.004, z + sin(i * 1.05) * 0.015], scale: [1, 0.55, 1] });
    b.paint({ tint: '#8a5a2c' }).ball(0.009, 6, { at: [x, y + 0.01, z] });
  });
  return b.take();
});

/** A folded card in a wooden foot. */
const card = () => once('card', () => {
  const b = new MeshBuilder();
  b.paint({ tint: '#a87a50', surface: 'wood' }).slab(0.13, 0.02, 0.045, 0.01, {}, 0.004, 0, 2);
  b.paint({ tint: '#d9862f' }).box(0.11, 0.075, 0.005, 0.001, { at: [0, 0.054, 0] });
  b.paint({ tint: '#fff8ea' });
  for (const s of [-1, 1]) b.box(0.07, 0.011, 0.002, 0, { at: [0, 0.062, s * 0.0035] }).box(0.045, 0.007, 0.002, 0, { at: [0, 0.044, s * 0.0035] });
  b.paint(METAL);
  return b.take();
});

/** From a chair onto the table top: a plate's width in from its edge. */
function onto(t: TableModel, s: Seat): [x: number, z: number] {
  const [c, n] = [cos(t.angle), sin(t.angle)];
  const [dx, dz] = [s.x - t.x, s.z - t.z];
  let u = dx * c + dz * n;
  let v = -dx * n + dz * c;
  const edge = 0.16;
  if (t.round) {
    const k = max(0.1, min(t.width, t.depth) / 2 - edge) / (hypot(u, v) || 1);
    u *= k;
    v *= k;
  } else {
    u = min(t.width / 2 - edge, max(edge - t.width / 2, u));
    v = min(t.depth / 2 - edge, max(edge - t.depth / 2, v));
  }
  return [t.x + u * c - v * n, t.z + u * n + v * c];
}

export interface Laid {
  x: number;
  z: number;
  tables: TableModel[];
}

/** Tables whose food is still on its way. */
type Waits = (id: string) => boolean;
const eats = (t: TableModel, waits: Waits) => t.table.activeOrderCount > 0 && !waits(t.table.id);

/** Tells whether `Wares.lay` would make something else. */
export const waresKey = (rooms: Laid[], waits: Waits) =>
  rooms.map((r) => `${r.x},${r.z}:${r.tables.map((t) => `${t.table.id}${t.table.status}${eats(t, waits) ? 1 : 0}`).join()}`).join('|');

export class Wares {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, ReturnType<typeof bodyMaterial>>;
  private light = new THREE.DataTexture(new Float32Array(4), 1, 1, THREE.RGBAFormat, THREE.FloatType);

  constructor() {
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), bodyMaterial(this.light));
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  lay(rooms: Laid[], waits: Waits) {
    const b = new MeshBuilder();
    for (const r of rooms) {
      for (const t of r.tables) {
        const at = (x: number, z: number, turn: number) => ({ at: [r.x + x, TABLE_TOP, r.z + z] as [number, number, number], turn: [0, turn, 0] as [number, number, number] });
        const { table } = t;
        if (table.status === TableStatus.OCCUPIED && eats(t, waits)) {
          const taken = takenSeats({ id: table.id, seats: t.seats }, table.capacity);
          taken.forEach((s, i) => {
            const [x, z] = onto(t, s);
            // A dish is laid for somebody at +z; the guest looks at it from the chair.
            b.put(dish((i + table.number.length + table.capacity) % DISHES.length), at(x, z, s.heading + PI));
          });
          if (min(t.width, t.depth) > 0.7 || t.width * t.depth > 0.9) b.put(middle(), at(t.x, t.z, -t.angle + (t.width >= t.depth ? 0 : PI / 2)));
        } else if (table.status === TableStatus.RESERVED) b.put(card(), at(t.x, t.z, -t.angle));
        else if (table.status === TableStatus.AVAILABLE) b.put(vase(), at(t.x, t.z, t.x * 3));
      }
    }
    this.mesh.geometry.dispose();
    this.mesh.geometry = geometryOf(b.take());
    this.mesh.geometry.boundingSphere = new THREE.Sphere();
    this.mesh.visible = this.mesh.geometry.index!.count > 0;
  }

  /** Works out the light of every corner from the light of the room. */
  shine(field: LightField) {
    const { position, normal } = this.mesh.geometry.attributes;
    if (!position) return;
    const n = position.count;
    const rows = max(1, Math.ceil(n / LIGHT_ROW));
    const out = new Float32Array(LIGHT_ROW * rows * 4);
    const [p, q] = [position.array, normal.array];
    for (let i = 0; i < n; i++) {
      const o = i * 4;
      field.at(p[i * 3], p[i * 3 + 2], out, o);
      const [nx, ny, nz] = [q[o] / 127, q[o + 1] / 127, q[o + 2] / 127];
      out[o] *= 0.62 + 0.38 * ny;
      out[o + 1] *= max(0, nx * SUN.x + ny * SUN.y + nz * SUN.z) / SUN.y;
      out[o + 2] *= 0.6 + 0.4 * ny;
    }
    this.light.dispose();
    this.light = new THREE.DataTexture(out, LIGHT_ROW, rows, THREE.RGBAFormat, THREE.FloatType);
    this.light.needsUpdate = true;
    const { uLight, uBefore } = this.mesh.material.uniforms;
    uLight.value = uBefore.value = this.light;
  }

  dispose() {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.light.dispose();
  }
}
