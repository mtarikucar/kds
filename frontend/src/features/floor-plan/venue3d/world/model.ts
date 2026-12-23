import * as THREE from 'three';
import type { LightField, Rect } from './field';
import { WALLS, lightOfBody, lightOfFlats, type LightPicture } from './light';
import { bodyMaterial, flatMaterial, putLight, tableMaterial, type BodyMaterial } from './material';
import { geometryOf, join, nearFirst, type Part } from './mesh';
import { mood } from './mood';
import { SHARP, SheetBuilder, buildSheets, type SheetPart, type Sheets } from './sheets';

/**
 * Whatever stands still in one piece, a storey or the street in front of it:
 * things as one shape, floors and walls as another, the table underneath, and
 * the light that lies on all of them.
 */

/** One set of light pictures; a new one is worked out while the old one shows. */
export interface LightSet {
  body: LightPicture;
  flats: LightPicture;
}
const forget = (set: LightSet | null) => {
  set?.body.dispose();
  set?.flats.dispose();
};

/** Over a corner and from not very high up, as one looks at a model on a table: from here one sees a storey first. */
export const VENUE_VIEW = new THREE.Vector3(0.624, 0.469, 0.624);

/** By day nothing falls on the side of the big lamp: there this much of the table is enough. */
const SUNNY = 0.6;
const TABLE_TINT = '#ddd1cc';

/** The table right under a model. */
export interface TableUnder {
  /** What stands on it. */
  area: Rect;
  /** Its height. */
  y: number;
  /** How far the shade of the model reaches over it, metres, and its lamps in the evening. */
  reach: number;
}

export class LitModel {
  readonly group = new THREE.Group();
  readonly bounds: THREE.Box3;
  readonly geometry: THREE.BufferGeometry;
  readonly material: BodyMaterial;
  readonly sheets: Sheets;
  /** Floors and walls without the table. */
  readonly flats: THREE.BufferGeometry;
  light: LightSet | null = null;
  /** The light this one replaces, until it has faded. */
  before: LightSet | null = null;
  /** Which light is on show or on its way: what it was worked out for. */
  lit = '';
  /** Where the corners of the light field begin. */
  readonly spots: number;
  private looks: BodyMaterial[];
  private corners: number;
  private table: THREE.Mesh | null = null;
  /** The light on level ground in the open, by day and in the evening. */
  private openAir: THREE.DataTexture[] = [];

  /** `most`: points the picture of the light on floors and walls may have. */
  constructor(parts: Part[], flats: SheetPart[], readonly field: LightField, most: number, under: TableUnder | null) {
    const shape = join(parts, field.spots.map((q) => q.at), field.spots.map((q) => q.n));
    this.corners = shape.position.length / 3;
    this.spots = this.corners - field.spots.length;
    nearFirst(shape, VENUE_VIEW.toArray());
    this.geometry = geometryOf(shape);
    this.geometry.computeBoundingBox();
    this.bounds = this.geometry.boundingBox!.clone();
    this.sheets = buildSheets(under ? [...flats, { patches: tableOf(under), at: [0, 0, 0], walls: 0 }] : flats, most);
    const open = { value: new Array<number>(WALLS).fill(1) };
    this.material = bodyMaterial(open);
    this.looks = [this.material, flatMaterial(open)];
    const all = this.sheets.geometry.index!.count;
    this.flats = this.part(0, all - (under ? 12 : 0));
    this.add(this.geometry, this.looks[0]);
    this.add(this.flats, this.looks[1]);
    if (!under) return;
    this.looks.push(tableMaterial());
    // Its shade fades out towards the rim: how far along it is, from 0 to 1.
    const { uv } = this.sheets.geometry.attributes;
    const { area: a, reach } = under;
    for (let i = uv.count - 8; i < uv.count; i++) uv.setXY(i, uv.getX(i) / (a.x1 - a.x0 + 2 * reach), -uv.getY(i) / (a.z1 - a.z0 + 2 * reach));
    const table = (this.table = this.add(this.part(all - 12, 12), this.looks[2]));
    table.renderOrder = -1;
    table.onBeforeRender = () => table.geometry.setDrawRange(all - 12, mood.uDusk.value > 0 ? 12 : 6);
  }

  /** Some of the floors and walls by themselves. */
  private part(from: number, count: number): THREE.BufferGeometry {
    const { geometry: g } = this.sheets;
    const part = new THREE.BufferGeometry();
    for (const [name, a] of Object.entries(g.attributes)) part.setAttribute(name, a);
    part.setIndex(g.index);
    part.setDrawRange(from, count);
    return part;
  }

  private add(geometry: THREE.BufferGeometry, material: THREE.Material) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    this.group.add(mesh);
    return mesh;
  }

  /** How much of its shade lies on the table, 0..1: less while it stands on something else. */
  set stands(k: number) {
    if (!this.table) return;
    this.table.visible = k > 0;
    this.looks[2].uniforms.uStands.value = k;
  }

  /** 1: its floors look as if nothing stood on them, 0: as they are. So the shade can come along with what throws it. */
  set bare(k: number) {
    if (this.before) return;
    const u = this.looks[1].uniforms;
    if (k && !this.openAir.length) {
      this.openAir = [mood.uSkyDay, mood.uSkyDusk].map(({ value: c }) => new THREE.DataTexture(new Float32Array([c.r, c.g, c.b, 1]), 1, 1, THREE.RGBAFormat, THREE.FloatType));
      for (const t of this.openAir) t.needsUpdate = true;
    }
    if (k) [u.uDayBefore.value, u.uEveningBefore.value] = this.openAir;
    u.uFade.value = 1 - k;
  }

  /** Empty pictures for the next light. */
  blank(sharp: boolean): LightSet {
    const k = sharp ? 1 : 0.6;
    return { body: lightOfBody(this.corners), flats: lightOfFlats(this.sheets.width * k, this.sheets.height * k) };
  }

  /** Puts a finished light on show. */
  shine(set: LightSet) {
    forget(this.before);
    this.before = this.light;
    this.light = set;
    this.looks.forEach((m, i) => (i ? putLight(m.uniforms, set.flats, this.before?.flats ?? null) : putLight(m.uniforms, set.body, this.before?.body ?? null)));
  }

  /** Lets the old light fade; true while it does. */
  fade(by: number): boolean {
    if (!this.before) return false;
    const k = Math.min(1, this.material.uniforms.uFade.value + by);
    for (const m of this.looks) m.uniforms.uFade.value = k;
    if (k < 1) return true;
    forget(this.before);
    this.before = null;
    return false;
  }

  dispose() {
    forget(this.light);
    forget(this.before);
    this.light = this.before = null;
    for (const o of this.group.children) if (o instanceof THREE.Mesh && this.looks.includes(o.material)) o.geometry.dispose();
    this.sheets.geometry.dispose();
    this.sheets.spots.dispose();
    for (const t of this.openAir) t.dispose();
    for (const m of this.looks) m.dispose();
  }
}

/** The table as far as the shade reaches: what matters by day, then the rest. */
function tableOf({ area: a, y, reach }: TableUnder) {
  const table = new SheetBuilder();
  const [w, d] = [a.x1 - a.x0 + 2 * reach, a.z1 - a.z0 + 2 * reach];
  const sunny = w - reach + SUNNY;
  table.patch([a.x0 - reach, y, a.z1 + reach], [1, 0, 0], [0, 0, -1], w, d, SHARP.table)
    .fill([0, 0, sunny, d], { tint: TABLE_TINT }, 0, 1).fill([sunny, 0, w, d], { tint: TABLE_TINT }, 0, 1);
  return table.patches;
}
