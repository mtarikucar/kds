import * as THREE from 'three';
import { TableStatus } from '../../../../types';
import { takenSeats, type Seat } from '../life';
import { meal, mug, phone, stand } from './food';
import { TABLE_TOP } from './furnish';
import { LIGHT_ROW } from './light';
import { bodyMaterial } from './material';
import { MeshBuilder, geometryOf } from './mesh';
import { Patches } from './marks';
import type { TableModel } from './room';
import type { LightField } from './field';

/**
 * What stands on the tables: plates where people eat, a card with the menu on
 * each of them, a sign on reserved ones. Changes with the orders, so it is a
 * small shape of its own that takes its light from the field of the storey.
 */

const { sin, cos, PI, min, max, hypot } = Math;

/** From a chair onto the table top: a plate's width in from its edge. */
function onto(t: TableModel, s: Seat): [x: number, z: number] {
  const [c, n] = [cos(t.angle), sin(t.angle)];
  const [dx, dz] = [s.x - t.x, s.z - t.z];
  let u = dx * c + dz * n;
  let v = -dx * n + dz * c;
  const edge = 0.165;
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
  /** By day, and in the evening. */
  private light: THREE.DataTexture[] = [];
  private shade = new Patches(0.07, 0.5, 1);

  constructor() {
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), bodyMaterial());
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.add(this.shade.mesh);
  }

  lay(rooms: Laid[], waits: Waits) {
    const b = new MeshBuilder();
    const spots: Parameters<Patches['set']>[0] = [];
    for (const r of rooms) {
      for (const t of r.tables) {
        const at = (x: number, z: number, turn: number) => ({ at: [r.x + x, TABLE_TOP, r.z + z] as [number, number, number], turn: [0, turn, 0] as [number, number, number] });
        const { table } = t;
        /** Under something round, a little on the side away from the sun. */
        const spot = (x: number, z: number, size: number) => spots.push({ at: [r.x + x - 0.012, TABLE_TOP + 0.002, r.z + z], width: size, depth: size, strong: 1 });
        if (table.status === TableStatus.OCCUPIED) {
          const taken = takenSeats({ id: table.id, seats: t.seats }, table.capacity);
          const kind = table.number.length + table.capacity + [...table.id].reduce((n, c) => n + c.charCodeAt(0), 0);
          if (!eats(t, waits)) taken.slice(0, 1).forEach((s) => {
            const [x, z] = onto(t, s);
            b.put(phone(), at(x, z, s.heading + PI + 0.15));
            spot(x, z, 0.03);
          });
          else taken.forEach((s, i) => {
            const [x, z] = onto(t, s);
            // Laid for somebody at +z; the guest looks at it from the chair. Two pizzas on one table are one too many.
            const what = i % 2 && (kind + i) % 4 === 0 ? mug() : meal(kind + i * 3);
            b.put(what, at(x, z, s.heading + PI));
            spot(x, z, 0.075);
            // The glass stands to the right of the plate.
            const [c, n] = [cos(s.heading), sin(s.heading)];
            spot(x - 0.15 * c + 0.1 * n, z + 0.15 * n + 0.1 * c, 0.012);
          });
        }
        const sign = table.status === TableStatus.RESERVED ? 'reserved' : 'card';
        // Small tables have no room for the card while people eat.
        if (table.status !== TableStatus.OCCUPIED || t.width * t.depth > 1) {
          b.put(stand(sign), at(t.x, t.z, PI / 4));
          spot(t.x, t.z, 0.018);
        }
      }
    }
    this.mesh.geometry.dispose();
    this.mesh.geometry = geometryOf(b.take());
    this.mesh.geometry.boundingSphere = new THREE.Sphere();
    this.mesh.visible = this.mesh.geometry.index!.count > 0;
    this.shade.set(spots);
  }

  /** Works out the light of every corner from the light of the room. */
  shine(field: LightField) {
    const { position, normal } = this.mesh.geometry.attributes;
    if (!position) return;
    const count = position.count;
    const rows = max(1, Math.ceil(count / LIGHT_ROW));
    const [day, dusk] = [new Float32Array(LIGHT_ROW * rows * 4), new Float32Array(LIGHT_ROW * rows * 4)];
    const [p, q] = [position.array, normal.array];
    const n = new THREE.Vector3();
    for (let i = 0; i < count; i++) field.on(p[i * 3], p[i * 3 + 2], n.set(q[i * 4], q[i * 4 + 1], q[i * 4 + 2]).divideScalar(127), day, dusk, i * 4);
    this.forget();
    this.light = [day, dusk].map((values) => {
      const t = new THREE.DataTexture(values, LIGHT_ROW, rows, THREE.RGBAFormat, THREE.FloatType);
      t.needsUpdate = true;
      return t;
    });
    const u = this.mesh.material.uniforms;
    [u.uDay.value, u.uEvening.value] = this.light;
  }

  private forget() {
    for (const t of this.light) t.dispose();
    this.light = [];
  }

  dispose() {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.shade.dispose();
    this.forget();
  }
}
