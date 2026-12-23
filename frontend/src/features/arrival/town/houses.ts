import { Cells, toLine } from './cells';
import { HOUSE, chance, inside, turning, within, type House, type Point, type Ring } from './map';
import { FRONT, TownPen, type Spot } from './pen';
import { fill, type Relief } from './relief';
import { moved, pieces, slopes } from './roof';

/** Height of a floor, and of what stands above the last one. */
const FLOOR = 3.1;
const WALLS = ['#e9dfd3', '#e3d5c3', '#e8d6bf', '#dcc3a6', '#d9b598', '#ddd5cd', '#cfcac2', '#e6e0d8', '#c9bba8', '#d2a288', '#c6cbc8', '#ece6de', '#dfcbb0', '#c59077', '#d8cfc0'];
/** Tiles of many summers: hardly two roofs have the same red. */
const TILES = ['#b06c52', '#a5624a', '#b87a5e', '#985a47', '#ab7460', '#b58268', '#9f6a55', '#8f5a4a'];
const FLATS = ['#cfc7bf', '#c4bbb2', '#d8d0c8', '#b9b1a9', '#cbbfb2'];
const METAL = ['#b9bcbc', '#a9aeb0', '#c8c6c2'];
const LEAD = '#8f999e';
const STONE = '#ddd2c2';
const pick = (list: string[], k: number) => list[Math.min(list.length - 1, Math.floor(k * list.length))];

/** Which house stands at a place, quickly. */
export class Neighbours {
  private cells = new Cells<House>(24);
  constructor(houses: House[]) {
    for (const h of houses) this.cells.put(h, h.at[0], AROUND);
  }
  at(p: Point, but: House | null): House | null {
    return this.cells.at(p).find((h) => h !== but && within(p, h.at)) ?? null;
  }
  /** Is there one within `reach` metres, 4 at most? */
  near(p: Point, reach: number): boolean {
    return this.cells.at(p).some(({ at }) => within(p, at) || at[0].some((a, i) => toLine(p, a, at[0][(i + 1) % at[0].length]) < reach));
  }
}
const AROUND = 4;

/** All walls of one ring from its feet on the ground up to `top`. */
function walls(pen: TownPen, ring: Ring, relief: Relief, floor: number, top: number, floors: number, front: (a: Point, b: Point, long: number) => number, bay = 2.7) {
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length];
    const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (long < 0.05) return;
    const n: Spot = [(b[1] - a[1]) / long, 0, -(b[0] - a[0]) / long];
    pen.front = front(a, b, long);
    // As many windows as fit; a wall too narrow for one has none.
    const bays = Math.max(0, Math.round((long - 0.6) / (pen.front === FRONT.wide ? bay * 1.2 : pen.front === FRONT.glass ? 1.6 : bay)));
    if (!bays) pen.front = FRONT.none;
    const v = (y: number) => ((y - floor) / (top - floor)) * floors;
    const foot = (p: Point): Spot => [p[0], relief(p[0], p[1]) - 0.5, p[1]];
    const [fa, fb] = [foot(a), foot(b)];
    const [first] = [
      pen.corner(fb, n, 0, v(fb[1]), 1.1), pen.corner(fa, n, bays, v(fa[1]), 1.1),
      pen.corner([a[0], top, a[1]], n, bays, floors), pen.corner([b[0], top, b[1]], n, 0, floors),
    ];
    pen.triangle(first, first + 1, first + 2);
    pen.triangle(first, first + 2, first + 3);
  });
  pen.front = FRONT.none;
}

/** A level face over a shape, looking up. */
function lid(pen: TownPen, shape: Ring[], y: number) {
  const { at, faces } = fill(shape);
  const first = pen.corners;
  for (const [x, z] of at) pen.corner([x, y, z], [0, 1, 0]);
  for (let i = 0; i < faces.length; i += 3) pen.triangle(first + faces[i], first + faces[i + 1], first + faces[i + 2]);
}

/** A low wall around a flat roof. */
function parapet(pen: TownPen, ring: Ring, y: number, high: number, thick: number) {
  const inner = moved(ring, -thick);
  ring.forEach((a, i) => {
    const j = (i + 1) % ring.length;
    const [b, c, d] = [ring[j], inner[j], inner[i]];
    pen.face([[b[0], y + high, b[1]], [a[0], y + high, a[1]], [d[0], y + high, d[1]], [c[0], y + high, c[1]]]);
    pen.face([[c[0], y + high, c[1]], [d[0], y + high, d[1]], [d[0], y, d[1]], [c[0], y, c[1]]]);
  });
  return inner;
}

export function block(pen: TownPen, [x, z]: Point, turn: number, w: number, d: number, y: number, h: number, lean = 0) {
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  const at = (u: number, v: number, up: number): Spot => [x + u * c - v * s, up, z + u * s + v * c];
  const [p, q] = [w / 2, d / 2];
  const base = [[-p, -q], [p, -q], [p, q], [-p, q]];
  const top = (k: number) => at(base[k][0], base[k][1], y + h + (k > 1 ? lean : 0));
  const foot = (k: number) => at(base[k][0], base[k][1], y);
  pen.face([top(3), top(2), top(1), top(0)]);
  for (let k = 0; k < 4; k++) {
    const m = (k + 1) % 4;
    pen.face([foot(m), foot(k), top(k), top(m)]);
  }
}

/** Something round: rings of radius and height, from the bottom to the top. */
function lathe(pen: TownPen, [x, z]: Point, rings: [r: number, y: number][], sides: number) {
  const start = pen.corners;
  rings.forEach(([r, y], k) => {
    const [r0, y0] = rings[Math.max(0, k - 1)];
    const [r1, y1] = rings[Math.min(rings.length - 1, k + 1)];
    for (let i = 0; i <= sides; i++) {
      const a = (i / sides) * 2 * Math.PI;
      pen.corner([x + Math.cos(a) * r, y, z + Math.sin(a) * r], [Math.cos(a) * (y1 - y0), r0 - r1, Math.sin(a) * (y1 - y0)]);
    }
  });
  for (let k = 0; k + 1 < rings.length; k++) for (let i = 0; i < sides; i++) {
    const a = start + k * (sides + 1) + i;
    const b = a + sides + 1;
    pen.triangle(a, b, a + 1);
    pen.triangle(a + 1, b, b + 1);
  }
}
/** The same with sharp edges between its rings. */
function stack(pen: TownPen, at: Point, rings: [r: number, y: number][], sides: number) {
  for (let k = 0; k + 1 < rings.length; k++) lathe(pen, at, [rings[k], rings[k + 1]], sides);
}
const dome = (r: number, y: number, h: number, steps = 6): [number, number][] =>
  Array.from({ length: steps + 1 }, (_, i) => { const a = (i / steps) * (Math.PI / 2); return [Math.max(0.02, Math.cos(a) * r), y + Math.sin(a) * h]; });

/** How wide and long an outline is, and which way its long side runs. */
export function boxOf(ring: Ring): { turn: number; w: number; d: number; mid: Point } {
  let best = { turn: 0, w: 0, d: 0, mid: [0, 0] as Point };
  let least = Infinity;
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length];
    const turn = Math.atan2(b[1] - a[1], b[0] - a[0]);
    const [c, s] = [Math.cos(turn), Math.sin(turn)];
    const us = ring.map(([x, z]) => x * c + z * s);
    const vs = ring.map(([x, z]) => -x * s + z * c);
    const [u0, u1, v0, v1] = [Math.min(...us), Math.max(...us), Math.min(...vs), Math.max(...vs)];
    const size = (u1 - u0) * (v1 - v0);
    if (size >= least - 1e-6) return;
    least = size;
    const [u, v] = [(u0 + u1) / 2, (v0 + v1) / 2];
    best = { turn, w: u1 - u0, d: v1 - v0, mid: [u * c - v * s, u * s + v * c] };
  });
  return best.w >= best.d ? best : { turn: best.turn + Math.PI / 2, w: best.d, d: best.w, mid: best.mid };
}

/** Tiles, sloping up from every wall. */
function tiled(pen: TownPen, ring: Ring, y: number, steep: number, tint: string, eaves: number) {
  pen.paint(tint, 0.14);
  for (const piece of pieces(ring)) {
    const wide = eaves ? moved(piece, eaves) : piece;
    for (const { at } of slopes(wide)) pen.face(at.map(([x, z, k]): Spot => [x, y + (k - eaves) * steep, z]));
    if (!eaves) continue;
    // The underside of the eaves: just their edge.
    wide.forEach((a, i) => {
      const b = wide[(i + 1) % wide.length];
      const low = y - eaves * steep;
      pen.face([[b[0], low - 0.22, b[1]], [a[0], low - 0.22, a[1]], [a[0], low, a[1]], [b[0], low, b[1]]]);
    });
  }
}

/** Some houses of a town. `near`: all of them; `venue`: they are the finer the closer they stand to it. */
export function* raise(pen: TownPen, houses: House[], near: Neighbours, relief: Relief, venue: Point): Generator<undefined, void> {
  let n = 0;
  for (const h of houses) {
    if (++n % 60 === 0) yield;
    const [ring, ...yards] = h.at;
    const luck = (k: number) => chance(h.middle[0], h.middle[1], k);
    const ground = h.at[0].reduce((s, [x, z]) => s + relief(x, z), 0) / ring.length;
    const highest = ring.reduce((s, [x, z]) => Math.max(s, relief(x, z)), -Infinity);
    // On a slope the ground floor begins where the street in front of it does.
    const floor = (ground + highest) / 2;
    const far = Math.hypot(h.middle[0] - venue[0], h.middle[1] - venue[1]);
    const close = far < 260;
    // A tall house is in the way of the camera from further off: it sinks together with nearer ones.
    pen.far = Math.max(0, far - Math.max(0, h.height - 22) * 1.3);
    pen.floor = Math.min(...ring.map(([x, z]) => relief(x, z))) - 0.5;
    pen.seed = Math.floor(luck(1) * 255);
    const top = floor + h.height;
    const paint = pick(WALLS, luck(2));
    const box = boxOf(ring);

    if (h.kind === HOUSE.tower) {
      const r = Math.sqrt(h.area / Math.PI);
      const [x, z] = h.middle;
      pen.paint(STONE, 0.1);
      const neck = floor + h.height * 0.62;
      stack(pen, [x, z], [[r, pen.floor], [r * 0.97, neck]], 28);
      stack(pen, [x, z], [[r * 0.97, neck], [r * 1.12, neck + 1], [r * 1.12, neck + 2.2], [r * 0.9, neck + 2.2], [r * 0.9, neck + h.height * 0.12], [r * 1.0, neck + h.height * 0.125]], 28);
      pen.paint(LEAD, 0.35);
      lathe(pen, [x, z], [[r * 1.02, neck + h.height * 0.125], [r * 0.5, neck + h.height * 0.27], [0.05, top]], 28);
      continue;
    }
    if (h.kind === HOUSE.mosque) {
      const body = h.height;
      const y = floor + body;
      pen.paint('#e4dacb', 0.12);
      walls(pen, ring, relief, floor, y, Math.max(1, Math.round(body / 5)), () => FRONT.tall, 3.4);
      for (const yard of yards) walls(pen, yard, relief, floor, y, 1, () => FRONT.none);
      lid(pen, h.at, y);
      if (h.area > 90) {
        const r = Math.min(box.d * 0.36, 14);
        pen.paint('#e4dacb', 0.12);
        stack(pen, box.mid, [[r * 1.04, y - 0.1], [r * 1.04, y + r * 0.28]], 24);
        pen.paint(LEAD, 0.4);
        lathe(pen, box.mid, [[r * 1.1, y + r * 0.28], ...dome(r, y + r * 0.3, r * 0.82)], 24);
        lathe(pen, box.mid, [[0.16, y + r * 1.1], [0.12, y + r * 1.1 + 1.6], [0.02, y + r * 1.1 + 2.2]], 6);
        // Its minaret stands at a corner.
        const corner = moved(ring, 0.4)[Math.floor(luck(5) * ring.length)];
        const m = Math.min(2, 1 + r * 0.06);
        const high = y + r * 1.1 + 9 + luck(6) * 5;
        pen.paint('#ebe3d7', 0.12);
        const base = relief(...corner) - 0.5;
        stack(pen, corner, [[m * 1.25, base], [m * 1.25, y - 1], [m * 0.92, y + 1.5], [m * 0.86, high - 8], [m * 1.5, high - 7], [m * 1.5, high - 6], [m * 0.72, high - 6], [m * 0.7, high - 2.4]], 12);
        pen.paint(LEAD, 0.4);
        lathe(pen, corner, [[m * 0.82, high - 2.4], [m * 0.4, high + 1.6], [0.04, high + 5]], 12);
      }
      continue;
    }
    if (h.kind === HOUSE.church) {
      pen.paint('#dfd3c1', 0.12);
      walls(pen, ring, relief, floor, top, Math.max(1, Math.round(h.height / 5)), () => FRONT.tall, 3.6);
      for (const yard of yards) walls(pen, yard, relief, floor, top, 1, () => FRONT.none);
      if (yards.length) lid(pen, h.at, top);
      else tiled(pen, ring, top, 0.55, pick(TILES, luck(3)), 0.3);
      const at: Point = [box.mid[0] + Math.cos(box.turn) * (box.w / 2 - 2.6), box.mid[1] + Math.sin(box.turn) * (box.w / 2 - 2.6)];
      if (h.area > 120) {
        pen.paint('#e4d9c8', 0.12);
        block(pen, at, box.turn, 4.2, 4.2, floor, h.height + 8);
        pen.paint(pick(TILES, luck(3)), 0.14);
        const [c, s] = [Math.cos(box.turn), Math.sin(box.turn)];
        const roof = [[-2.5, -2.5], [2.5, -2.5], [2.5, 2.5], [-2.5, 2.5]].map(([u, v]): Spot => [at[0] + u * c - v * s, top + 8, at[1] + u * s + v * c]);
        roof.forEach((p, k) => pen.face([roof[(k + 1) % 4], p, [at[0], top + 13, at[1]]]));
      }
      continue;
    }

    const floors = Math.max(1, Math.round((h.height - 0.9) / FLOOR));
    const large = h.kind === HOUSE.large || h.kind === HOUSE.hall;
    const style = h.kind === HOUSE.shed || h.kind === HOUSE.hall ? FRONT.none : large && luck(7) > 0.6 ? FRONT.glass : luck(7) > 0.62 ? FRONT.wide : FRONT.tall;
    pen.paint(paint, 0.1);
    walls(pen, ring, relief, floor, top, floors, (a, b, long) => {
      if (style === FRONT.none) return style;
      const n: Point = [(b[1] - a[1]) / long, -(b[0] - a[0]) / long];
      const next = near.at([(a[0] + b[0]) / 2 + n[0] * 1.4, (a[1] + b[1]) / 2 + n[1] * 1.4], h);
      // Where the neighbour touches it, a wall has no windows, not even above the neighbour's roof.
      return next ? FRONT.none : style;
    });
    for (const yard of yards) walls(pen, yard, relief, floor, top, floors, () => style);

    const box0 = box.w * box.d;
    const slopesUp = !yards.length && ring.length <= 12 && h.area / box0 > 0.5 && (large ? luck(8) < 0.25 : h.kind === HOUSE.shed ? luck(8) < 0.4 : h.area < 420 ? luck(8) < 0.74 : luck(8) < 0.35);
    if (slopesUp && box.d < 26) {
      const metal = large || luck(9) > 0.93;
      const steep = metal ? 0.16 : 0.34 + luck(4) * 0.12;
      const tint = metal ? pick(METAL, luck(3)) : pick(TILES, luck(3));
      tiled(pen, ring, top, steep, tint, close ? 0.35 : 0);
      if (close && !metal && h.area > 50) {
        const chimneys = 1 + Math.floor(luck(11) * 2.6);
        for (let k = 0; k < chimneys; k++) {
          const u = (chance(h.middle[0], k, 21) - 0.5) * box.w * 0.6;
          const v = (chance(h.middle[1], k, 22) - 0.5) * box.d * 0.6;
          const p: Point = [box.mid[0] + u * Math.cos(box.turn) - v * Math.sin(box.turn), box.mid[1] + u * Math.sin(box.turn) + v * Math.cos(box.turn)];
          if (!inside(p, ring)) continue;
          pen.paint('#d9c7b6', 0.08);
          block(pen, p, box.turn, 0.7, 0.55, top, box.d * 0.5 * steep + 0.7);
        }
      }
      continue;
    }
    const roof = pick(large && luck(9) > 0.5 ? METAL : FLATS, luck(3));
    if (far < 420 && h.area > 40 && h.kind !== HOUSE.shed) {
      pen.paint(paint, 0.1);
      const low = top - 0.9;
      const inner = parapet(pen, ring, low, 0.9, 0.3);
      pen.paint(roof, 0.12);
      lid(pen, [turning(inner) > 0 ? inner : ring, ...yards], low);
      for (const yard of yards) {
        pen.paint(paint, 0.1);
        parapet(pen, yard, low, 0.9, 0.3);
      }
      // What stands on roofs: the head of the stairs, water tanks with their collectors, boxes that hum.
      const place = (k: number, reach: number): Point | null => {
        const u = (chance(h.middle[0], k, 31) - 0.5) * box.w * reach;
        const v = (chance(h.middle[1], k, 32) - 0.5) * box.d * reach;
        const p: Point = [box.mid[0] + u * Math.cos(box.turn) - v * Math.sin(box.turn), box.mid[1] + u * Math.sin(box.turn) + v * Math.cos(box.turn)];
        return inside(p, ring) && !yards.some((r) => inside(p, r)) ? p : null;
      };
      const stairs = h.area > 70 ? place(1, 0.4) : null;
      if (stairs) {
        pen.paint(paint, 0.1);
        block(pen, stairs, box.turn, 3.2, 2.6, low, 2.5);
      }
      const things = Math.min(large ? 9 : 4, Math.floor(h.area / 70) + (close ? 1 : 0));
      for (let k = 0; k < things; k++) {
        const p = place(k + 5, 0.72);
        if (!p || (stairs && Math.hypot(p[0] - stairs[0], p[1] - stairs[1]) < 3)) continue;
        const what = chance(h.middle[0], h.middle[1], k + 40);
        if (what < 0.4) {
          pen.paint('#dcd8d3', 0.2);
          block(pen, p, box.turn, 1.5, 0.9, low, 1.1);
        } else if (what < 0.72) {
          pen.paint('#33475a', 0.6);
          block(pen, p, box.turn + (luck(12) > 0.5 ? Math.PI : 0), 2.1, 1.2, low + 0.3, 0.12, 0.7);
        } else if (large) {
          pen.paint('#c3c5c4', 0.3);
          block(pen, p, box.turn, 3.6, 2.2, low, 1.9);
        }
      }
    } else {
      pen.paint(roof, 0.12);
      lid(pen, h.at, top);
    }
  }
}

/** Slabs over the water: bridges on their piers, landing stages. `height`: of their upper side at any place. */
export function slabs(pen: TownPen, shapes: Ring[][], height: Relief, thick: number, tint: string, foot: number) {
  for (const shape of shapes) {
    const fine = shape.map((ring) => ring.flatMap((a, i): Ring => {
      const b = ring[(i + 1) % ring.length];
      const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 12));
      return Array.from({ length: n }, (_, k): Point => [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
    }));
    pen.far = -1;
    pen.floor = foot;
    pen.paint(tint, 0.1);
    const { at, faces } = fill(fine);
    const first = pen.corners;
    for (const [x, z] of at) pen.corner([x, height(x, z), z], [0, 1, 0]);
    for (let i = 0; i < faces.length; i += 3) pen.triangle(first + faces[i], first + faces[i + 1], first + faces[i + 2]);
    for (const ring of fine) ring.forEach((a, i) => {
      const b = ring[(i + 1) % ring.length];
      const [ya, yb] = [height(...a), height(...b)];
      pen.face([[b[0], yb - thick, b[1]], [a[0], ya - thick, a[1]], [a[0], ya, a[1]], [b[0], yb, b[1]]]);
    });
  }
}

/** Legs of the bridges. */
export function legs(pen: TownPen, roads: { at: Ring; width: number }[], height: Relief, foot: number, wet: (p: Point) => boolean) {
  pen.paint('#b7aea5', 0.1);
  for (const { at, width } of roads) {
    let left = 14;
    at.forEach((a, i) => {
      const b = at[i + 1];
      if (!b) return;
      const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
      let s = left;
      for (; s < long; s += 30) {
        const p: Point = [a[0] + ((b[0] - a[0]) * s) / long, a[1] + ((b[1] - a[1]) * s) / long];
        if (wet(p)) block(pen, p, Math.atan2(b[1] - a[1], b[0] - a[0]), 2.4, width * 0.8, foot - 0.5, height(...p) - foot - 0.4);
      }
      left = s - long;
    });
  }
}
