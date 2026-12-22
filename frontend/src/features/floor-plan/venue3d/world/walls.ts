import * as THREE from 'three';
import type { WallShape } from '../building';
import { MeshBuilder, type Paint } from './mesh';
import { CUT } from './light';
import { METAL, WHITE, books, picture, vine, type Finish } from './furnish';
import { pot } from './plants';

/**
 * Walls as in an architect's model: thick, white where they are cut, with
 * paint, brick or slats on the side of the room. A wall between the viewer and
 * the room folds down to a kerb (see `STANDING` in `light.ts`).
 */

export interface RaisedWall {
  shape: WallShape;
  /** Its frame: x along the wall, y up, z through it. */
  frame: THREE.Matrix4;
  /** +1 when the room is on the wall's own +z side. */
  inner: 1 | -1;
  /** Points out of the room, on the plan. */
  outward: [number, number];
  /** Number in the mesh; 0 for walls that never move. Those are low. */
  id: number;
  tall: boolean;
  /** Stretches of wall that nothing hangs on yet, from and to along the wall. */
  free: [number, number][];
}

/** Walls through the middle of a room stay low for good: they would always hide something. */
export const HALF_WALL = 0.95;

/** Lines at `marks` and in between, never further apart than `cell`. */
function lines(from: number, to: number, marks: number[], cell: number): number[] {
  const fixed = [...new Set([from, to, ...marks.filter((m) => m > from && m < to)].map((n) => Math.round(n * 1e4) / 1e4))].sort((a, b) => a - b);
  return fixed.flatMap((a, i) => {
    if (i === fixed.length - 1) return [a];
    const n = Math.max(1, Math.ceil((fixed[i + 1] - a) / cell));
    return Array.from({ length: n }, (_, k) => a + ((fixed[i + 1] - a) * k) / n);
  });
}

export interface WallPaints {
  inside: Paint;
  outside: Paint;
  pane?: Paint;
}

/** `fixed`: stands at its full height for good. */
export function raiseWall(b: MeshBuilder, w: WallShape, id: number, size: { width: number; depth: number }, paints: (back: boolean, outward: [number, number]) => WallPaints, fixed = false): RaisedWall {
  const frame = new THREE.Matrix4().makeRotationY(-w.angle).setPosition(w.cx, 0, w.cy);
  const dx = w.cx - size.width / 2;
  const dz = w.cy - size.depth / 2;
  const normal: [number, number] = [-Math.sin(w.angle), Math.cos(w.angle)];
  const side = dx * normal[0] + dz * normal[1];
  const outward: [number, number] = side > 0 ? normal : [-normal[0], -normal[1]];
  const inner = side > 0 ? -1 : 1;
  const between = Math.abs(side) < Math.min(size.width, size.depth) * 0.2;
  const tall = w.height > 1.3 && (fixed || (id > 0 && !between));
  const height = tall ? w.height : Math.min(w.height, HALF_WALL);
  const { inside, outside, pane } = paints(outward[1] < -0.8, outward);

  const boxes = w.solids.map((s) => ({ ...s, z1: s.z1 >= w.height - 1e-6 ? height : Math.min(s.z1, height) }));
  const xs = lines(-w.length / 2, w.length / 2, boxes.flatMap((s) => [s.center - s.length / 2, s.center + s.length / 2]), 0.32);
  const solid = (x: number, y: number) => boxes.some((s) => Math.abs(x - s.center) < s.length / 2 && y > s.z0 && y < s.z1);
  b.frame = frame;
  const half = w.thickness / 2;
  const cut = tall ? CUT : height;
  const levels = boxes.flatMap((s) => [s.z0, s.z1]);
  for (const [wall, ys] of tall
    ? [[0, lines(0, CUT, levels, 0.2)], [id, lines(CUT, height, levels, 0.32)]] as const
    : [[0, lines(0, cut, levels, 0.32)]] as const) {
    b.wall = wall;
    const at = (i: number, j: number) => i >= 0 && j >= 0 && i < xs.length - 1 && j < ys.length - 1 && solid((xs[i] + xs[i + 1]) / 2, (ys[j] + ys[j + 1]) / 2);
    b.paint(inside).screen(xs, ys, half * inner, inner < 0, at);
    b.paint(outside).screen(xs, ys, -half * inner, inner > 0, at);
    b.paint(WHITE);
    for (let j = 0; j < ys.length - 1; j++) {
      for (let i = 0; i < xs.length - 1; i++) {
        if (!at(i, j)) continue;
        const [x0, x1, y0, y1] = [xs[i], xs[i + 1], ys[j], ys[j + 1]];
        // The rim of the cut shows when a wall is down, the coping when it is up.
        if (!at(i, j + 1)) b.face([[x0, y1, half], [x1, y1, half], [x1, y1, -half], [x0, y1, -half]], [0, 1, 0], [[x0, half], [x1, half], [x1, -half], [x0, -half]]);
        if (!at(i, j - 1) && y0 > CUT + 0.01) b.face([[x0, y0, -half], [x1, y0, -half], [x1, y0, half], [x0, y0, half]], [0, -1, 0], [[x0, -half], [x1, -half], [x1, half], [x0, half]]);
        if (!at(i - 1, j)) b.face([[x0, y0, -half], [x0, y0, half], [x0, y1, half], [x0, y1, -half]], [-1, 0, 0], [[-half, -y0], [half, -y0], [half, -y1], [-half, -y1]]);
        if (!at(i + 1, j)) b.face([[x1, y0, half], [x1, y0, -half], [x1, y1, -half], [x1, y1, half]], [1, 0, 0], [[half, -y0], [-half, -y0], [-half, -y1], [half, -y1]]);
      }
    }
  }
  if (tall) {
    b.wall = id;
    for (const o of w.windows) windowIn(b, o.center, o.length, o.z0, o.z1, w.thickness, inner, pane);
    for (const o of w.doors) doorIn(b, o.center, o.length, o.z1, w.thickness);
    // Skirting board.
    b.wall = 0;
    b.paint(WHITE);
    if ((inside.surface ?? 'plaster') === 'plaster') for (const s of w.solids) if (s.z0 < 0.01) b.box(s.length, 0.09, 0.016, 0.004, { at: [s.center, 0.045, inner * (half + 0.008)] });
  }
  b.wall = 0;
  const free = tall
    ? w.solids.filter((s) => s.z0 < 0.01 && s.z1 > w.height - 0.01 && s.length > 0.5).map((s): [number, number] => [s.center - s.length / 2 + 0.18, s.center + s.length / 2 - 0.18])
    : [];
  return { shape: w, frame, inner, outward, id: tall ? id : 0, tall, free };
}

/** A white sash window; the panes are bright like an overexposed day. */
function windowIn(b: MeshBuilder, x: number, length: number, y0: number, y1: number, thick: number, inner: 1 | -1, pane: Paint = { tint: '#ffffff', glow: 1, behind: 'sky' }) {
  const mid = (y0 + y1) / 2;
  const h = y1 - y0;
  b.paint(pane).box(length, h, 0.012, 0, { at: [x, mid, -inner * thick * 0.12] });
  b.paint({ tint: '#f3f1ed', gloss: 0.3, glow: pane.behind === 'sky' ? 0.4 : 0, behind: 'sky' });
  const n = Math.max(1, Math.round(length / 0.85));
  const t = 0.05;
  for (let i = 0; i <= n; i++) b.box(i % n ? 0.045 : t, h, thick * 0.55, 0.006, { at: [x - length / 2 + t / 2 + ((length - t) * i) / n, mid, 0] });
  for (const y of [y0 + t / 2, y0 + h * 0.52, y1 - t / 2]) b.box(length, y === y0 + h * 0.52 ? 0.045 : t, thick * 0.5, 0.006, { at: [x, y, 0] });
  // Casing on the room's side, and the sill.
  b.paint({ tint: '#fbfaf7', gloss: 0.3 });
  const z = inner * (thick / 2 + 0.012);
  for (const s of [-1, 1]) b.box(0.075, h + 0.15, 0.03, 0.006, { at: [x + s * (length / 2 + 0.03), mid, z] });
  b.box(length + 0.14, 0.08, 0.034, 0.006, { at: [x, y1 + 0.035, z] });
  b.box(length + 0.2, 0.035, 0.15, 0.008, { at: [x, y0 - 0.01, inner * (thick / 2 + 0.06)] });
}

function doorIn(b: MeshBuilder, x: number, length: number, y1: number, thick: number) {
  b.paint({ tint: '#fbfaf7', gloss: 0.3 });
  for (const s of [-1, 1]) b.box(0.07, y1, thick + 0.05, 0.008, { at: [x + s * (length / 2 - 0.015), y1 / 2, 0] });
  b.box(length + 0.04, 0.07, thick + 0.05, 0.008, { at: [x, y1 - 0.02, 0] });
}

const span = (r: [number, number]) => r[1] - r[0];

/** Takes `length` metres out of the longest free stretch; the start of it, or null. */
function claim(w: RaisedWall, length: number, edge: 'start' | 'end' | 'middle'): number | null {
  const r = [...w.free].sort((p, q) => span(q) - span(p))[0];
  if (!r || span(r) < length) return null;
  const from = edge === 'start' ? r[0] : edge === 'end' ? r[1] - length : (r[0] + r[1] - length) / 2;
  w.free = [...w.free.filter((f) => f !== r), [r[0], from - 0.25], [from + length + 0.25, r[1]]].filter((f): f is [number, number] => f[1] - f[0] > 0.5);
  return from;
}

/** Keeps the wall clear between two places along it. */
export function reserve(w: RaisedWall, from: number, to: number) {
  w.free = w.free.flatMap((f): [number, number][] => [[f[0], Math.min(f[1], from)], [Math.max(f[0], to), f[1]]]).filter((f) => f[1] - f[0] > 0.5);
}

/** Upright wooden slats from the floor to the top. */
function slats(b: MeshBuilder, w: RaisedWall, from: number, length: number, f: Finish) {
  const z = w.inner * (w.shape.thickness / 2);
  const h = w.shape.height - CUT;
  const n = Math.round(length / 0.085);
  b.paint({ tint: '#6e5a47' }).box(length, h, 0.012, 0, { at: [from + length / 2, CUT + h / 2, z + w.inner * 0.006] });
  b.paint(f.wood);
  for (let i = 0; i < n; i++) b.box(0.05, h - 0.02, 0.036, 0.006, { at: [from + (length * (i + 0.5)) / n, CUT + h / 2, z + w.inner * 0.03] }, 0.6);
}

/** Two boards on the wall with books, a pot and something that trails. */
function shelves(b: MeshBuilder, w: RaisedWall, from: number, length: number, f: Finish, random: () => number) {
  const z = w.inner * (w.shape.thickness / 2 + 0.115);
  const long = length * 0.72;
  const boards: [x: number, y: number][] = [[from + long / 2, 1.42], [from + length - long / 2, 1.86]];
  boards.forEach(([x, y], i) => {
    b.paint(f.wood).box(long, 0.045, 0.23, 0.008, { at: [x, y, z] }, 0.3);
    const top = y + 0.0225;
    if (i === 0) books(b, x - long / 2 + 0.05, x + long * 0.22, top, z, random);
    else books(b, x - long / 2 + 0.05, x - long * 0.05, top, z, random);
    const px = x + long / 2 - 0.16;
    const h = pot(b, random() < 0.5 ? 'clay' : 'white', 0.075, 0.12, { at: [px, top, z] });
    if (i === 1) b.put(vine(), { at: [px, top + h, z], turn: [0, w.inner > 0 ? 0 : Math.PI, 0] });
    else b.put(vine(), { at: [px, top + h - 0.02, z], turn: [0, w.inner > 0 ? 0.5 : Math.PI + 0.5, 0], scale: 0.55 });
  });
}

/** Decorates what is left of the walls: every room a little differently. */
export function dress(b: MeshBuilder, walls: RaisedWall[], brick: (w: RaisedWall) => boolean, f: Finish, random: () => number) {
  for (const w of walls) {
    if (!w.tall || w.shape.height < 2.3) continue;
    b.frame = w.frame;
    const onFace = w.frame.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0, (w.inner * w.shape.thickness) / 2));
    b.wall = w.id;
    const plain = !brick(w);
    const total = w.free.reduce((n, r) => n + span(r), 0);
    if (plain && total > 2.2) {
      const long = Math.min(2.6, total * 0.34);
      const from = claim(w, long, random() < 0.5 ? 'start' : 'end');
      if (from !== null) slats(b, w, from, long, f);
    }
    if (plain || random() < 0.4) {
      const from = claim(w, 1.5, 'middle');
      if (from !== null) shelves(b, w, from, 1.5, f, random);
    }
    for (const r of w.free) {
      const n = Math.min(4, Math.floor(span(r) / 1.05));
      for (let i = 0; i < n; i++) {
        if (random() < 0.12) continue;
        const x = r[0] + (span(r) * (i + 0.5)) / n;
        const big = 0.48 + random() * 0.2;
        b.frame = onFace;
        picture(b, x, 1.66 + random() * 0.08, big, big * 1.32, w.inner, random() < 0.5 ? METAL : f.wood, random);
      }
    }
  }
  b.wall = 0;
}
