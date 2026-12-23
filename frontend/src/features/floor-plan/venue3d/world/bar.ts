import * as THREE from 'three';
import type { FloorElement, FloorZone } from '../../../../types';
import { BAR_BOARD, behindCounter, counterFrame } from '../life';
import { BRASS, CHINA, METAL, STEEL, books, bottle, bowls, frameAt, jar, stool, vine, type Finish } from './furnish';
import type { Lamp } from './light';
import { MeshBuilder, once, type Paint, type Vec3 } from './mesh';
import { succulent } from './plants';
import { layTop, type SheetBuilder } from './sheets';
import { onto, reserve, shelf, strip, type RaisedWall } from './walls';

/** The bar with everything on it, and what stands and hangs at the barman's back. */

const { sin, cos, PI, floor, max, min, round } = Math;
/** Height of the bar's top. */
export const BAR_TOP = 0.93;
const FOOT = 0.075;

/** Fluted boards, like a cardboard turned to the room; a front of `length` metres facing +z. */
export function flutes(b: MeshBuilder, length: number, y0: number, y1: number, z: number, x = 0) {
  const n = max(2, round(length / 0.053));
  const p = length / n;
  for (let i = 0; i < n; i++) b.sheet(4, 3, (u, v) => [x - length / 2 + p * (i + u), y0 + (y1 - y0) * v, z + 0.02 * Math.sqrt(max(0, 1 - (2 * u - 1) ** 2 * 0.94))]);
}

const cup = (b: MeshBuilder, tint: string, at: Vec3) =>
  b.paint({ ...CHINA, tint }).lathe([[0.022, 0], [0.036, 0.022], [0.041, 0.057], [0.037, 0.057], [0.03, 0.022], [0, 0.012]], 10, { at });

/** Two groups, dark with wooden cheeks, cups warming on top. The barista stands at -z. */
const espresso = (f: Finish) => once(`espresso ${f.dark.tint}`, () => {
  const b = new MeshBuilder();
  const DARK: Paint = { tint: '#3b3635', gloss: 0.6 };
  // Polished steel shows the room, and the room is darker than steel.
  const PANEL: Paint = { tint: '#86736a', gloss: 0.9 };
  b.paint(STEEL).box(0.68, 0.05, 0.41, 0.007, { at: [0, 0.036, 0] });
  b.paint(DARK).box(0.694, 0.222, 0.264, 0.016, { at: [0, 0.167, 0.068] });
  b.box(0.694, 0.107, 0.426, 0.018, { at: [0, 0.3285, 0] });
  b.paint(PANEL).box(0.583, 0.128, 0.008, 0.003, { at: [0, 0.166, 0.203] });
  b.box(0.68, 0.013, 0.008, 0.002, { at: [0, 0.291, 0.213] }).box(0.123, 0.03, 0.008, 0.003, { at: [0, 0.336, 0.214] });
  b.paint(f.dark);
  for (const k of [-1, 1]) b.box(0.016, 0.107, 0.41, 0.006, { at: [k * 0.353, 0.276, 0] });
  for (const x of [-0.146, 0.146]) {
    b.paint(STEEL).cyl(0.042, 0.042, 0.056, 12, { at: [x, 0.219, -0.128] });
    b.paint(f.dark).tube([[x, 0.221, -0.153], [x, 0.209, -0.264]], 0.0125, 6);
  }
  b.paint(STEEL).tube([[-0.327, 0.432, -0.193], [-0.327, 0.432, 0.193], [0.327, 0.432, 0.193], [0.327, 0.432, -0.193], [-0.327, 0.432, -0.193]], 0.0045, 4);
  for (const x of [-0.327, 0.327]) for (const z of [-0.193, 0.193]) b.tube([[x, 0.38, z], [x, 0.432, z]], 0.0045, 4);
  for (let i = 0; i < 15; i++) {
    const [p, q] = [i % 5, floor(i / 5)];
    const tint = (p * 3 + q * 2) % 7 === 3 ? '#c98d6c' : '#efe7dd';
    // Some stand in each other.
    for (let k = 0; k < ((p * 2 + q) % 3 === 1 ? 2 : 1); k++) cup(b, tint, [-0.264 + p * 0.132, 0.382 + k * 0.032, -0.119 + q * 0.119]);
  }
  return b.take();
});

const grinder = () => once('grinder', () => new MeshBuilder()
  .paint(METAL).box(0.14, 0.03, 0.2, 0.006, { at: [0, 0.015, 0] }).box(0.13, 0.22, 0.12, 0.014, { at: [0, 0.14, 0.035] }).box(0.05, 0.05, 0.08, 0.008, { at: [0, 0.19, -0.06] })
  .paint({ tint: '#4b2d1c', gloss: 0.8 }).lathe([[0.04, 0.25], [0.072, 0.33], [0.074, 0.36]], 14, { at: [0, 0, 0.03] })
  .paint({ tint: '#8f7768', gloss: 1 }).lathe([[0.074, 0.36], [0.076, 0.39]], 14, { at: [0, 0, 0.03] })
  .paint(METAL).lathe([[0.079, 0.39], [0.079, 0.402], [0, 0.406]], 14, { at: [0, 0, 0.03] })
  .take());

/** A cake on its stand: cream runs down the sides, berries on top. */
export const cake = (kind: number, stand = true) => once(`cake ${kind % 2} ${stand}`, () => {
  const b = new MeshBuilder();
  const r = stand ? 0.092 : 0.075;
  let y = 0;
  if (stand) {
    b.paint(CHINA).lathe([[0.058, 0], [0.06, 0.006], [0.016, 0.02], [0.014, 0.075], [0.06, 0.09], [r * 1.33, 0.095], [r * 1.35, 0.104], [r * 1.28, 0.102], [0, 0.099]], 22);
    y = 0.1;
  } else {
    b.paint(CHINA).lathe([[0.06, 0], [r * 1.45, 0.012], [r * 1.45, 0.017], [0, 0.011]], 20);
    y = 0.012;
  }
  const h = r * 0.8;
  b.paint({ tint: kind % 2 ? '#c98f5c' : '#7a4a30' }).lathe([[r, y], [r, y + h * 0.42]], 20);
  b.paint({ tint: '#f1e3d0', gloss: 0.3 }).lathe([[r * 1.012, y + h * 0.42], [r * 1.012, y + h * 0.5]], 20);
  b.paint({ tint: kind % 2 ? '#d9a567' : '#6b3f29' }).lathe([[r, y + h * 0.5], [r, y + h * 0.9]], 20);
  // The icing hangs over the rim in drops.
  b.paint({ tint: '#f1e3d0', gloss: 0.35 });
  b.sheet(28, 3, (u, v) => {
    const a = -u * 2 * PI;
    const drop = 0.32 + 0.24 * sin(a * 7) * sin(a * 3 + 1);
    const q = [[1.03, 0.98 - drop], [1.035, 0.96], [0.97, 1.03], [0, 1.045]];
    const i = min(2, floor(v * 3));
    const k = v * 3 - i;
    const [w, t] = [q[i][0] + (q[i + 1][0] - q[i][0]) * k, q[i][1] + (q[i + 1][1] - q[i][1]) * k];
    return [cos(a) * r * w, y + h * t, sin(a) * r * w];
  });
  b.paint({ tint: '#a3282b', gloss: 0.6 });
  for (let i = 0; i < 8; i++) {
    const [a, q] = i < 7 ? [(i / 7) * 2 * PI, r * 0.62] : [0, 0];
    b.ball(0.0125, 7, { at: [cos(a) * q, y + h * 1.04 + 0.009, sin(a) * q] });
  }
  return b.take();
});

const saucers = () => once('saucers', () => {
  const b = new MeshBuilder().paint(CHINA);
  for (let i = 0; i < 6; i++) b.lathe([[0.03, 0.002], [0.066, 0.011], [0.0655, 0.015]], 14, { at: [0, i * 0.0062, 0] });
  b.lathe([[0.065, 0.045], [0.03, 0.036], [0, 0.036]], 14);
  for (const [x, z] of [[0.13, 0.02], [0.2, -0.03]]) cup(b, '#efe7dd', [x, 0, z]);
  return b.take();
});

/** A tablet on a stand; its screen looks to the barman at -z. */
const till = () => once('till', () => {
  const b = new MeshBuilder();
  b.paint(METAL).box(0.19, 0.014, 0.16, 0.005, { at: [0, 0.007, 0] }).cyl(0.02, 0.024, 0.13, 10, { at: [0, 0.01, 0.012] }, 0.003);
  b.frame.makeRotationX(0.34).setPosition(0, 0.23, 0);
  b.box(0.357, 0.247, 0.02, 0.009);
  b.frame.multiply(new THREE.Matrix4().makeRotationY(PI));
  b.art('screen', 0.33, 0.22, { at: [0, 0, 0.0108] }, 0.9);
  return b.take();
});

/** The menu of the day in a small stand. */
const menu = (f: Finish) => once(`menu ${f.wood.tint}`, () => new MeshBuilder()
  .paint(f.wood).box(0.11, 0.022, 0.05, 0.004, { at: [0, 0.011, 0] })
  .paint({ tint: '#f3ece3' }).box(0.1, 0.14, 0.003, 0, { at: [0, 0.088, 0] })
  .art('card', 0.094, 0.132, { at: [0, 0.088, 0.002] }).take());

/** Where things stand on a bar of this length, in metres from its far end. */
function spread(length: number): [what: 'espresso' | 'grinder' | 'cake' | 'saucers' | 'till' | 'jars' | 'bowls' | 'plant' | 'menu', at: number][] {
  if (length < 1.2) return [['till', length / 2]];
  const end = length - 0.67;
  if (length < 2) return [['espresso', 0.5], ['till', end + 0.15]];
  const out: ReturnType<typeof spread> = [['espresso', 0.52], ['grinder', 1.02], ['till', end]];
  if (length > 2.9) out.push(['jars', length - 0.21]);
  // Whatever fits in between, never two of a kind side by side.
  const more = ['cake', 'cake', 'saucers', 'menu', 'plant', 'bowls', 'cake', 'jars', 'saucers', 'cake'] as const;
  let at = 1.46;
  for (const what of more) {
    if (at > end - 0.38) break;
    out.push([what, at]);
    at += what === 'cake' ? 0.36 : 0.42;
  }
  return out;
}

export function bar(b: MeshBuilder, flats: SheetBuilder, e: FloorElement, zone: FloorZone, f: Finish, steam: Vec3[]) {
  const c = counterFrame(e, zone);
  const l = c.length;
  // From here on guests stand at +z, and the barman at -z, on a low board.
  const turn = c.guest > 0 ? c.angle : c.angle + PI;
  b.frame = flats.frame = frameAt(c.x, c.z, turn);
  const deep = min(0.72, max(0.36, c.depth - 0.03));
  const body = BAR_TOP - 0.045;
  b.paint(f.front).box(l, body, deep, 0.005, { at: [0, body / 2, 0] }, 0.5);
  flutes(b, l, FOOT, body, deep / 2);
  const was = b.frame;
  for (const k of [-1, 1]) {
    b.frame = was.clone().multiply(new THREE.Matrix4().makeTranslation((k * l) / 2, 0, 0)).multiply(new THREE.Matrix4().makeRotationY((k * PI) / 2));
    flutes(b, deep, FOOT, body, 0);
  }
  b.frame = was;
  if (behindCounter(e, zone)) b.paint(f.dark).box(l, BAR_BOARD, 0.52, 0.008, { at: [0, BAR_BOARD / 2, -c.depth / 2 - 0.3] }, 0.5);
  b.paint(f.wood).box(l + 0.08, 0.045, deep + 0.09, 0.009, { at: [0, BAR_TOP - 0.0235, 0.005] }, 0.8);
  layTop(flats, l + 0.08, deep + 0.09, BAR_TOP, f.wood, { bevel: 0.009, z: 0.005 });
  const rail = deep / 2 + 0.09;
  b.paint(BRASS).tube([[-l / 2 + 0.05, 0.17, rail], [0, 0.17, rail], [l / 2 - 0.05, 0.17, rail]], 0.012, 6);
  for (let i = 0, n = max(1, round(l / 1.1)); i <= n; i++) b.tube([[(i / n - 0.5) * (l - 0.2), 0.17, rail], [(i / n - 0.5) * (l - 0.2), 0.17, deep / 2]], 0.007, 4);

  const stools = min(20, floor((l + 0.1) / 0.7));
  const seat = once(`stool ${f.chair.tint}${f.leg.tint}`, () => stool(f));
  for (let i = 0; i < stools; i++) b.put(seat, { at: [(i - (stools - 1) / 2) * min(0.8, l / stools), 0, deep / 2 + 0.38], turn: [0, i * 1.3, 0] });

  // Things line up from the end that is further from the viewer.
  const far = cos(turn) + sin(turn) > 0 ? -1 : 1;
  const y = BAR_TOP;
  let cakes = 0;
  for (const [what, d] of spread(l)) {
    const x = far * (l / 2 - d);
    switch (what) {
      case 'espresso':
        b.put(espresso(f), { at: [x, y, 0] });
        steam.push(new THREE.Vector3(x, y + 0.5, -0.1).applyMatrix4(b.frame).toArray() as Vec3);
        break;
      case 'grinder':
        b.put(grinder(), { at: [x, y, -0.03] });
        break;
      case 'cake':
        b.put(cake(cakes), { at: [x, y, cakes++ % 2 ? 0.03 : -0.02] });
        break;
      case 'saucers':
        b.put(saucers(), { at: [x, y, -0.03], scale: [far, 1, 1] });
        break;
      case 'till':
        b.put(till(), { at: [x, y, -0.03], turn: [0, far * 0.2, 0] });
        break;
      case 'jars':
        b.put(jar(1), { at: [x - 0.05, y, -0.04] }).put(jar(2), { at: [x + 0.06, y, 0.03], scale: 0.85 });
        break;
      case 'bowls':
        b.put(bowls(), { at: [x, y, 0] });
        break;
      case 'plant':
        b.put(succulent(), { at: [x, y, 0.02], scale: 1.3 });
        break;
      case 'menu':
        b.put(menu(f), { at: [x, y, 0.06] });
        break;
    }
  }
}

/** Counter, bottles, jars and the screen with the orders on the wall behind the bar, when there is one within reach. */
export function behindBar(b: MeshBuilder, flats: SheetBuilder, e: FloorElement, zone: FloorZone, walls: RaisedWall[], f: Finish, lamps: Lamp[], random: () => number) {
  const c = counterFrame(e, zone);
  for (const w of walls) {
    if (!w.tall || w.height < 2 || Math.abs(sin(w.shape.angle - c.angle)) > 0.1) continue;
    const { along, away } = onto(w, c.x, c.z);
    const gap = away - c.depth / 2;
    // The wall is behind the barman, not behind the guests.
    const back = (w.outward[0] * c.nx + w.outward[1] * c.nz) * -c.guest;
    if (back < 0.9 || gap < 0.05 || gap > 1.9) continue;
    const free = w.free.map((r): [number, number] => [max(r[0], along - c.length / 2 + 0.05), min(r[1], along + c.length / 2 - 0.05)]).sort((p, q) => q[1] - q[0] - (p[1] - p[0]))[0];
    if (!free || free[1] - free[0] < 0.9) continue;
    b.frame = flats.frame = w.face;
    // From the end that is further from the viewer.
    const ax = new THREE.Vector3(1, 0, 0).transformDirection(w.face);
    const far = ax.x + ax.z > 0 ? -1 : 1;
    const all = free[1] - free[0];
    const from = far > 0 ? free[1] : free[0];
    const at = (d: number) => from - far * d;
    if (gap > 0.8) counter(b, flats, at(all / 2), all, f, far);
    b.wall = w.id;
    let d = 0;
    for (let k = 0; all - d > 0.85 && k < 6; k++) {
      const rest = all - d;
      if (k % 2) {
        const long = min(1.2, rest);
        orders(b, w, at(d + long / 2), long, f, lamps, random, far);
        d += long + 0.09;
      } else {
        const long = rest < 1.95 ? rest : min(1.62, rest - 1);
        bottles(b, w, at(d + long / 2), long, f, lamps, far, k);
        d += long + 0.09;
      }
    }
    b.wall = 0;
    reserve(w, free[0] - 0.2, free[1] + 0.2);
    return;
  }
}

/** Cupboards along the wall. */
function counter(b: MeshBuilder, flats: SheetBuilder, x: number, l: number, f: Finish, far: number) {
  const deep = 0.34;
  b.paint(f.front).box(l, 0.84, deep, 0.006, { at: [x, 0.42, deep / 2] }, 0.5);
  const doors = max(2, round(l / 0.5));
  for (let i = 0; i < doors; i++) {
    const at = x - l / 2 + (l * (i + 0.5)) / doors;
    b.paint(f.front).box(l / doors - 0.006, 0.74, 0.012, 0.004, { at: [at, 0.45, deep + 0.006] });
    b.paint(BRASS).ball(0.012, 6, { at: [at + (i % 2 ? -1 : 1) * (l / doors / 2 - 0.05), 0.72, deep + 0.024] });
  }
  b.paint(f.wood).box(l + 0.02, 0.035, deep + 0.03, 0.007, { at: [x, 0.8575, deep / 2 + 0.01] }, 0.8);
  layTop(flats, l + 0.02, deep + 0.03, 0.876, f.wood, { x, z: deep / 2 + 0.01, bevel: 0.007 });
  const y = 0.876;
  b.put(saucers(), { at: [x + far * (l / 2 - 0.55), y, 0.16] });
  if (l > 1.8) b.put(bowls(), { at: [x - far * (l / 2 - 0.35), y, 0.17] }).put(jar(4), { at: [x - far * (l / 2 - 0.55), y, 0.14] });
}

/** Two boards: bottles above, jars and bowls below, a warm light under each. */
function bottles(b: MeshBuilder, w: RaisedWall, x: number, long: number, f: Finish, lamps: Lamp[], far: number, k: number) {
  for (const y of [1.42, 1.8]) {
    shelf(b, x, y, long, f);
    strip(b, x, y, long, w.face, lamps, y < 1.5 ? 3.6 : 2.9);
  }
  const on = (d: number) => x + far * (long / 2 - d);
  const green = long > 1.15 && !(k % 4);
  if (green) b.put(vine(1), { at: [on(0.13), 1.816, 0.11] });
  const start = green ? 0.38 : 0.1;
  for (let i = 0, n = floor((long - start - 0.06) / 0.088); i < n; i++) b.put(bottle(i + k), { at: [on(start + i * 0.088), 1.816, 0.1], turn: [0, i, 0] });
  const jars = max(2, floor((long - 0.1) * 0.42 / 0.125));
  let d = long - 0.09;
  for (let i = 0; i < jars; i++, d -= 0.125) b.put(jar(i), { at: [on(d), 1.436, 0.1] });
  for (d -= 0.02; d > 0.08; d -= 0.15) b.put(bowls(), { at: [on(d), 1.436, 0.1] });
}

/** What the kitchen has to do, on a screen; books above it. */
function orders(b: MeshBuilder, w: RaisedWall, x: number, long: number, f: Finish, lamps: Lamp[], random: () => number, far: number) {
  const wide = min(0.98, long - 0.1);
  const tall = wide * 0.592;
  b.paint(METAL).box(wide + 0.024, tall + 0.024, 0.03, 0.006, { at: [x, 1.42, 0.022] });
  b.art('screen', wide, tall, { at: [x, 1.42, 0.0378] }, 0.75);
  shelf(b, x, 1.88, long, f);
  strip(b, x, 1.88, long, w.face, lamps, 3.6);
  const on = (d: number) => x + far * (long / 2 - d);
  b.put(vine(0), { at: [on(0.16), 1.896, 0.11] });
  const [p, q] = [on(long - 0.06), on(long - 0.36)];
  books(b, min(p, q), max(p, q), 1.896, 0.105, random);
  if (long > 0.95) for (const d of [0.42, 0.54]) b.put(succulent(), { at: [on(d), 1.896, 0.1] });
}
