/**
 * The real neighbourhood of a venue as the server hands it out: facts only,
 * from open map data. What it looks like is decided here, in the browser.
 *
 * Lengths are tenths of a metre, x to the east and z to the south of the
 * place, heights above it. Outlines start at a corner; every further number
 * is a step from the one before.
 */
export interface TownFile {
  v: 1;
  /** Metres from the place to the rim. */
  radius: number;
  /** Height of the water; null where there is none. */
  sea: number | null;
  /** Heights on a square grid, row by row from the north; `from` and `step` in metres. */
  ground: { from: number; step: number; size: number; up: number[] };
  land: number[][][];
  water: number[][][];
  decks: number[][][];
  bridges: number[][][];
  /** Kind, then outline and holes. */
  covers: (number | number[])[][];
  /** Kind, width, flags (1: on a bridge, 2: one way, as the line runs), line. */
  roads: [kind: number, width: number, flags: number, at: number[]][];
  /** Where ferries go. */
  routes: number[][];
  /** Place, direction of the road in degrees, its width. */
  crossings: [number, number, number, number][];
  lights: [number, number][];
  trees: [number, number][];
  minarets: [number, number][];
  /** The house the venue is in; -1 where none stands. */
  own: number;
  /** Kind, height, whether anybody measured it, then outline and holes. The nearest come first. */
  houses: (number | number[])[][];
}

export type Point = [x: number, z: number];
export type Ring = Point[];

export const HOUSE = { house: 0, mosque: 1, church: 2, large: 3, hall: 4, tower: 5, shed: 6 } as const;
export const COVER = { grass: 0, park: 1, wood: 2, sport: 3, plaza: 4, parking: 5, platform: 6, bare: 7, water: 8 } as const;
export const ROAD = { main: 0, street: 1, lane: 2, foot: 3, steps: 4, tram: 5, rail: 6 } as const;

export interface House {
  kind: number;
  height: number;
  known: boolean;
  /** Outline first, then the courtyards. Outlines run so that the outside is on the left of every wall. */
  at: Ring[];
  middle: Point;
  area: number;
}

export interface Road {
  kind: number;
  width: number;
  bridge: boolean;
  oneWay: boolean;
  at: Ring;
}

export interface TownMap {
  radius: number;
  sea: number | null;
  ground: TownFile['ground'];
  land: Ring[][];
  water: Ring[][];
  decks: Ring[][];
  bridges: Ring[][];
  covers: { kind: number; at: Ring[] }[];
  roads: Road[];
  routes: Ring[];
  crossings: { at: Point; angle: number; width: number }[];
  lights: Point[];
  trees: Point[];
  minarets: Point[];
  own: number;
  houses: House[];
}

function line(packed: number[]): Ring {
  const out: Ring = [];
  let [x, z] = [0, 0];
  for (let i = 0; i < packed.length; i += 2) {
    x += packed[i];
    z += packed[i + 1];
    out.push([x / 10, z / 10]);
  }
  return out;
}
const spot = ([x, z]: number[]): Point => [x / 10, z / 10];

/** Twice the area; above 0 where the outside is on the left. */
export const turning = (r: Ring) => r.reduce((n, [x, z], i) => {
  const [u, v] = r[(i + 1) % r.length];
  return n + x * v - u * z;
}, 0);

function middleOf(r: Ring): Point {
  const [ox, oz] = r[0];
  let [a, x, z] = [0, 0, 0];
  r.forEach(([p, q], i) => {
    const [u, v] = r[(i + 1) % r.length];
    const k = (p - ox) * (v - oz) - (u - ox) * (q - oz);
    a += k;
    x += k * (p + u - 2 * ox);
    z += k * (q + v - 2 * oz);
  });
  return Math.abs(a) < 1e-6 ? r[0] : [ox + x / (3 * a), oz + z / (3 * a)];
}

export function unfold(f: TownFile): TownMap {
  const shapes = (list: number[][][]) => list.map((s) => s.map(line));
  return {
    radius: f.radius,
    sea: f.sea === null ? null : f.sea / 10,
    ground: { ...f.ground, up: f.ground.up.map((v) => v / 10) },
    land: shapes(f.land), water: shapes(f.water), decks: shapes(f.decks), bridges: shapes(f.bridges),
    covers: f.covers.map(([kind, ...at]) => ({ kind: kind as number, at: (at as number[][]).map(line) })),
    roads: f.roads.map(([kind, width, flags, at]) => ({ kind, width: width / 10, bridge: !!(flags & 1), oneWay: !!(flags & 2), at: line(at) })),
    routes: f.routes.map(line),
    crossings: f.crossings.map(([x, z, angle, width]) => ({ at: spot([x, z]), angle: (angle * Math.PI) / 180, width: width / 10 })),
    lights: f.lights.map(spot), trees: f.trees.map(spot), minarets: f.minarets.map(spot),
    own: f.own,
    houses: f.houses.map(([kind, height, known, ...at]) => {
      const rings = (at as number[][]).map(line);
      return { kind: kind as number, height: (height as number) / 10, known: !!known, at: rings, middle: middleOf(rings[0]), area: rings.reduce((n, r, i) => n + (i ? -1 : 1) * Math.abs(turning(r)) / 2, 0) };
    }),
  };
}

/** The same number for the same thing every time, 0..1. */
export function chance(...of: number[]): number {
  let h = 2166136261;
  for (const v of of) {
    h = Math.imul(h ^ Math.round(v * 10), 16777619);
    h ^= h >>> 13;
  }
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}

export function inside([x, z]: Point, r: Ring): boolean {
  let is = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [a, b] = r[i];
    const [c, d] = r[j];
    if (b > z !== d > z && x < ((c - a) * (z - b)) / (d - b) + a) is = !is;
  }
  return is;
}
export const within = (p: Point, shape: Ring[]) => inside(p, shape[0]) && !shape.slice(1).some((r) => inside(p, r));
