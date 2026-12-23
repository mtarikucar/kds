import { randomFrom } from '../../surfacePaint';
import { PAVEMENT } from '../life';
import { LightField, type Rect } from './field';
import { chalkboard, type Finish } from './furnish';
import { PIECE, type Lamp } from './light';
import { MeshBuilder, UNDER, type Paint, type Prefab } from './mesh';
import { LitModel } from './model';
import { pot, shrub, streetTree } from './plants';
import { SheetBuilder, type Patch, type PatchPen } from './sheets';
import { bench, bicycles, bin, cart, cat, lampPost } from './streetThings';

/**
 * The piece of street a venue can stand on, a model of its own: a thick white
 * plate like the one under the rooms, pavement all around, a road in front and
 * a strip of green behind it. All of it is company for the picture; nothing in
 * the system knows who passes by.
 */

const { abs, floor, max, min, round } = Math;

/** Height of the road; see `PAVEMENT`. */
export const ROAD = -0.14;
/** Where the plate stands on the table. */
const BASE = -0.34;
/** How far it goes beyond the building: to the sides, behind, and in front up to the road. */
const SIDE = 1.7;
const BACK = 1.4;
const FRONT = 2.75;
const WIDE = 3.9;
const GREEN = 1.45;
/** Depth of a kerb stone, and the soft edge of the plate. */
const STONE = 0.15;
const RIM = 0.02;

/** What of the building matters to the street. */
export interface Site {
  /** The rectangle around its ground storey. */
  foot: Rect;
  /** Where one goes in from the front, along x. */
  doors: number[];
  /** How the biggest room is furnished. */
  finish: Finish;
}

export interface StreetPlan {
  body: Prefab;
  flats: Patch[];
  lamps: Lamp[];
  /** Outer edge. */
  edge: Rect;
  /** Middle of the lanes to the right (+x) and to the left. */
  lanes: [number, number];
  /** Where people walk along the pavement, to the right and to the left. */
  paths: [number, number];
  /** Where the simit seller stands, and which way they look. */
  seller: [x: number, z: number, heading: number] | null;
  /** Things come up out of the ground in groups, each this many seconds after the first; by number, see `PIECE`. */
  delays: number[];
}

/** Slabs, each a little different. */
const PAVING: Paint[] = ['#cfc6bd', '#cbc2b9', '#d2c9c0', '#c9c0b6', '#cfc5bb'].map((tint) => ({ tint, surface: 'tiles', gloss: 0.12 }));
const SLAB = 0.55;
export const TAR: Paint = { tint: '#87807b', surface: 'concrete', gloss: 0.1 };
const LINE: Paint = { tint: '#ece6df', surface: 'plaster', gloss: 0.1 };
const LAWN: Paint = { tint: '#87985f', surface: 'grass' };
const CUT: Paint = { tint: '#f6f1ed' };
const KERB: Paint = { tint: '#d9d2ca', gloss: 0.12 };

/** Groups of things along each side of the road. */
const BANDS = 9;

/** Cuts a patch along `us` and `vs`; every field gets the paint for its middle. No line ends halfway along another one, so nothing shines through. */
function fields(pen: PatchPen, us: number[], vs: number[], paint: (u: number, v: number) => Paint, covers?: number) {
  const order = (list: number[]) => [...list].sort((a, b) => a - b).filter((x, i, all) => !i || x - all[i - 1] > 1e-4);
  const [u, v] = [order(us), order(vs)];
  for (let j = 0; j + 1 < v.length; j++) {
    for (let i = 0; i + 1 < u.length; i++) pen.fill([u[i], v[j], u[i + 1], v[j + 1]], paint((u[i] + u[i + 1]) / 2, (v[j] + v[j + 1]) / 2), 0, covers);
  }
}

/** Outline of a kerb whose road lies on the `side` of +z or -z, `grow` larger all around; its foot goes into the road. */
function kerbLine(side: number, grow: number) {
  const [h, w, r] = [PAVEMENT + 0.006 + grow, STONE / 2 + grow, 0.016];
  const over: [y: number, z: number, ny: number, nz: number][] = [
    [h - r, w, 0, 1], [h - r * 0.29, w - r * 0.29, 0.7, 0.7], [h, w - r, 1, 0],
    [h, r - w, 1, 0], [h - r * 0.29, r * 0.29 - w, 0.7, -0.7], [h - r, -w, 0, -1],
  ];
  const foot = [ROAD - 0.01, ROAD + 0.012].map((y): (typeof over)[number] => [y, side * w, 0, side]);
  return side > 0 ? [...foot, ...over] : [...over, ...foot.reverse()];
}

/** All of it at once would hold up the picture: one piece each time somebody asks, and at last the plan. */
export function* planStreet({ foot, doors, finish: f }: Site): Generator<undefined, StreetPlan> {
  for (const kind of [0, 1, 2]) {
    streetTree(kind);
    yield;
    shrub(kind);
    yield;
  }
  const random = randomFrom(29);
  const b = new MeshBuilder();
  const flats = new SheetBuilder();
  const edge: Rect = { x0: foot.x0 - SIDE, z0: foot.z0 - BACK, x1: foot.x1 + SIDE, z1: foot.z1 + FRONT + WIDE + GREEN };
  const width = edge.x1 - edge.x0;
  const mid = (edge.x0 + edge.x1) / 2;
  const kerb = foot.z1 + FRONT;
  const far = kerb + WIDE;

  // The plate, white where it is cut.
  b.sway = UNDER;
  for (const [z0, z1, top] of [[edge.z0, kerb, PAVEMENT], [kerb, far, ROAD], [far, edge.z1, PAVEMENT]]) {
    b.paint(CUT).kerb(width, top - BASE, z1 - z0, RIM, 0.5, [false, false, z0 !== edge.z0, z1 !== edge.z1], { at: [mid, top, (z0 + z1) / 2] });
  }
  const level = (z0: number, z1: number, y: number, sharp: number) => flats.patch([edge.x0 + RIM, y, z1], [1, 0, 0], [0, 0, -1], width - 2 * RIM, z1 - z0, sharp);
  // Each ends underneath its kerb.
  const under = STONE - 0.02;
  const steps = (long: number) => [...Array.from({ length: floor(long / SLAB) + 1 }, (_, i) => i * SLAB), long];
  const deep = kerb - under - edge.z0 - RIM;
  fields(level(edge.z0 + RIM, kerb - under, PAVEMENT, 22), steps(width - 2 * RIM), steps(deep), () => PAVING[floor(random() * PAVING.length)], SLAB * 4);
  level(far + under, edge.z1 - RIM, PAVEMENT, 16).fill([0, 0, width - 2 * RIM, GREEN - under - RIM], LAWN, 0, 1.9, 0.3);
  yield;

  // Dashes down the middle, a zebra in front of the door.
  const door = doors.length ? doors.reduce((a, c) => a + c, 0) / doors.length : mid;
  const cross = min(edge.x1 - 2.6, max(edge.x0 + 2.6, door));
  const stripes = Array.from({ length: 7 }, (_, i) => cross - 1.24 + i * 0.375 - edge.x0 - RIM);
  const dashes: number[] = [];
  for (let x = 0.55; x < width - 1.4; x += 1.75) if (abs(x + 0.45 - (cross - edge.x0)) > 2.1) dashes.push(x);
  const on = (list: number[], long: number, u: number) => list.some((x) => u > x && u < x + long);
  const [near, off] = [0.34, WIDE - 0.34];
  fields(
    level(kerb, far, ROAD, 16),
    [0, width - 2 * RIM, ...stripes.flatMap((x) => [x, x + 0.215]), ...dashes.flatMap((x) => [x, x + 0.9])],
    [0, near, WIDE / 2 - 0.05, WIDE / 2 + 0.05, off, WIDE],
    (u, v) => ((v > near && v < off && on(stripes, 0.215, u)) || (abs(v - WIDE / 2) < 0.05 && on(dashes, 0.9, u)) ? LINE : TAR),
  );

  // Kerbs in one piece, their joints drawn on; no corner of a kerb lies under a joint, it would be in the dark.
  const n = round(width / 0.92);
  const joints = Array.from({ length: n - 1 }, (_, i) => edge.x0 + (width * (i + 1)) / n);
  const stones = [edge.x0, ...Array.from({ length: 2 * n }, (_, i) => edge.x0 + (width * (i + 0.5)) / (2 * n)), edge.x1];
  // Their faces stand a little in front of the plate's, never in the same plane.
  for (const [z, side] of [[kerb + 0.004 - STONE / 2, 1], [far - 0.004 + STONE / 2, -1]]) {
    b.paint(KERB).run(kerbLine(side, 0), stones, { at: [0, 0, z] });
    b.paint({ tint: '#a89f97' });
    for (const x of joints) b.run(kerbLine(side, 0.0012), [x - 0.005, x + 0.005], { at: [0, 0, z] });
  }
  yield;

  // Things come up in groups, those by the door first.
  const delays: number[] = [0];
  const group = (x: number, across: boolean) => {
    const band = min(BANDS - 1, max(0, floor(((x - edge.x0) / width) * BANDS)));
    const n = 1 + band + (across ? BANDS : 0);
    delays[n] = (across ? 0.22 : 0.05) + (abs(x - cross) / width) * 0.55;
    b.wall = PIECE + n;
    return n;
  };
  const lamps: Lamp[] = [];

  // Across the road: a row of young trees, low green between them.
  const row = max(2, round(width / 4.6));
  const trunks = Array.from({ length: row }, (_, i) => edge.x0 + (width * (i + 0.5)) / row + (random() - 0.5) * 0.9);
  trunks.forEach((x, i) => {
    group(x, true);
    b.put(streetTree(i % 3), { at: [x, PAVEMENT, far + 0.8], turn: [0, random() * 6, 0], scale: 0.84 + random() * 0.16 });
    // The lamps over there are not in the picture, their light is.
    lamps.push({ at: [x + 1.3, PAVEMENT + 3.2, far + 0.2], day: 0, evening: 1.5, unseen: true });
  });
  for (let x = edge.x0 + 0.45, i = 0; x < edge.x1 - 0.35; x += 0.5 + random() * 0.5, i++) {
    if (random() < 0.22) continue;
    group(x, true);
    b.put(shrub(i % 3), { at: [x, PAVEMENT - 0.02, far + 0.5 + random() * 0.62], turn: [0, random() * 6, 0], scale: 0.8 + random() * 0.45 });
  }
  yield;

  // Along the kerb: lamps, and what stands about on a pavement, each where there is room; the crossing stays free.
  const by = kerb - 0.46;
  const taken: [from: number, to: number][] = [[cross - 1.4, cross + 1.4]];
  const place = (want: number, half: number): number | null => {
    for (let off = 0; off < 3; off += 0.1) {
      for (const x of [want - off, want + off]) {
        if (x - half < edge.x0 + 0.3 || x + half > edge.x1 - 0.3 || taken.some(([from, to]) => x + half > from && x - half < to)) continue;
        taken.push([x - half, x + half]);
        group(x, false);
        return x;
      }
    }
    return null;
  };
  const posts = max(2, round(width / 6));
  for (let i = 0; i < posts; i++) {
    const x = place(edge.x0 + (width * (i + 0.5)) / posts, 0.2);
    if (x === null) continue;
    lampPost(b, x, PAVEMENT, by);
    lamps.push({ at: [x, PAVEMENT + 2.4, by], day: 0, evening: 2.6, wall: b.wall });
  }
  yield;
  let seller: StreetPlan['seller'] = null;
  const stall = width > 13 ? place(edge.x1 - 2, 1.1) : null;
  if (stall !== null) {
    cart(b, stall, PAVEMENT, by);
    seller = [stall + 1.02, by + 0.04, -Math.PI / 2 - 0.35];
  }
  yield;
  const seat = place(edge.x0 + 1.6, 0.8);
  if (seat !== null) bench(b, seat, PAVEMENT, by, f);
  const rack = width > 17 ? place(cross < mid ? cross + 3.3 : cross - 3.3, 0.85) : null;
  if (rack !== null) bicycles(b, rack, PAVEMENT, by);
  yield;
  const litter = place((seat ?? mid) + 1.1, 0.24);
  if (litter !== null) bin(b, litter, PAVEMENT, by);

  for (const x of doors) {
    // Green on both sides of the way in, the menu next to it.
    for (const s of [-1, 1]) {
      const [px, pz] = [x + s * 0.98, foot.z1 + 0.36];
      group(px, false);
      const h = pot(b, 'white', 0.21, 0.34, { at: [px, PAVEMENT, pz] });
      b.put(shrub(s > 0 ? 0 : 1), { at: [px, PAVEMENT + h - 0.05, pz], turn: [0, x + s, 0], scale: 0.86 });
    }
    group(x + 1.75, false);
    b.put(chalkboard(f), { at: [x + 1.75, PAVEMENT, foot.z1 + 0.48], turn: [0, 0.4, 0] });
  }
  const sill = doors.length ? doors[0] - 1.6 : mid;
  group(sill, false);
  cat(b, sill, PAVEMENT, foot.z1 + 0.55);
  b.wall = 0;

  return {
    body: b.take(), flats: flats.patches, lamps, edge, seller, delays: Array.from(delays, (d) => d ?? 0),
    lanes: [far - WIDE * 0.25, kerb + WIDE * 0.25],
    paths: [foot.z1 + 1.58, foot.z1 + 1],
  };
}

/** Points the picture of the light on the ground may have. */
const MOST = 1024 * 700;
/** How far its shade reaches over the table, metres. */
const REACH = 5;

/** The street as it is drawn. */
export class Street extends LitModel {
  constructor(readonly plan: StreetPlan) {
    const { edge } = plan;
    const at: [number, number, number] = [0, 0, 0];
    // People are only out in front of the building.
    const strip: Rect = { ...edge, z0: Math.min(...plan.paths) - 1.4 };
    super([{ shape: plan.body, at, walls: 0 }], [{ patches: plan.flats, at, walls: 0 }], new LightField(strip, 1, 1.05), MOST, { area: edge, y: BASE - 0.003, reach: REACH });
    // After the rooms, which hide a good part of it.
    for (const mesh of this.group.children) if (!mesh.renderOrder) mesh.renderOrder = 1;
  }
}
