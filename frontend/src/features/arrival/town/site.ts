import { ROAD, within, type Point, type Road, type TownMap } from './map';
import { boxOf, type Neighbours } from './houses';

/** Where a venue stands in its town, and which way it looks. */
export interface Site {
  /** Its middle. */
  venue: Point;
  /** Angle about the vertical by which the town has to turn until the street in front of the venue lies towards +z, where every venue has its door. */
  turn: number;
}

/** A house bigger than this is a market hall or a mall: the venue is only a small part of it. */
const LARGE = 900;
/** Streets further away than this are not in front of the house. */
const FAR = 45;
/** How much one likes to have the door at each kind of road, as metres of distance it makes up for. */
const LIKED: Partial<Record<number, number>> = { [ROAD.main]: 5, [ROAD.street]: 7, [ROAD.lane]: 2, [ROAD.foot]: 0 };

/** The nearest road straight ahead, in metres; `liked` ones count as nearer. */
function ahead([x, z]: Point, [u, v]: Point, roads: Road[]): number {
  let least = Infinity;
  for (const { at, kind, width } of roads) {
    const liked = LIKED[kind];
    if (liked === undefined) continue;
    for (let i = 0; i + 1 < at.length; i++) {
      const [a, b] = [at[i], at[i + 1]];
      const [c, d] = [b[0] - a[0], b[1] - a[1]];
      const k = u * d - v * c;
      if (Math.abs(k) < 1e-9) continue;
      const far = ((a[0] - x) * d - (a[1] - z) * c) / k;
      const on = ((a[0] - x) * v - (a[1] - z) * u) / k;
      if (far > 0 && far < FAR && on >= 0 && on <= 1) least = Math.min(least, far - width / 2 - liked);
    }
  }
  return least;
}

/** The way from a place to the nearest road. */
function towards([x, z]: Point, roads: Road[]): Point | null {
  let best: { far: number; way: Point } | null = null;
  for (const { at, kind } of roads) {
    if (LIKED[kind] === undefined) continue;
    for (let i = 0; i + 1 < at.length; i++) {
      const [a, b] = [at[i], at[i + 1]];
      const [c, d] = [b[0] - a[0], b[1] - a[1]];
      const k = Math.max(0, Math.min(1, ((x - a[0]) * c + (z - a[1]) * d) / (c * c + d * d || 1)));
      const way: Point = [a[0] + c * k - x, a[1] + d * k - z];
      const far = Math.hypot(...way);
      if (far > 0.5 && (!best || far < best.far)) best = { far, way: [way[0] / far, way[1] / far] };
    }
  }
  return best?.way ?? null;
}

export function siteOf(map: TownMap, near: Neighbours): Site {
  const own = map.houses[map.own];
  const turn = ([u, v]: Point) => Math.atan2(-u, v);
  if (!own) return { venue: [0, 0], turn: turn(towards([0, 0], map.roads) ?? [0, 1]) };
  const { mid, turn: long, w, d } = boxOf(own.at[0]);
  const venue: Point = own.area < LARGE ? mid : [0, 0];
  // Of the four sides the one with the best street in front of it.
  let best: { score: number; way: Point } | null = null;
  for (let side = 0; side < 4; side++) {
    const a = long + (side * Math.PI) / 2;
    const way: Point = [Math.cos(a), Math.sin(a)];
    const reach = (side % 2 ? d : w) / 2;
    const door: Point = [mid[0] + way[0] * reach, mid[1] + way[1] * reach];
    const road = ahead(door, way, map.roads);
    // Another house right in front of it: no door on that side.
    const shut = [2, 4].some((k) => near.at([door[0] + way[0] * k, door[1] + way[1] * k], own));
    const score = (Number.isFinite(road) ? road : FAR) + (shut ? FAR : 0);
    if (!best || score < best.score - 1e-6) best = { score, way };
  }
  return { venue: within(venue, own.at) || own.area < LARGE ? venue : mid, turn: turn(best!.way) };
}
