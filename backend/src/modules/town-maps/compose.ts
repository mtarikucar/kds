import type { Feature, Heights, Layers } from "./open-map";
import {
  areaOf,
  circle,
  combine,
  far,
  inRing,
  inShape,
  middleOf,
  tidy,
  toLine,
  toRing,
  turning,
  widen,
  type Point,
  type Ring,
  type Shape,
} from "./shapes";

/**
 * The neighbourhood of a venue: facts only, as small as they can be told. The
 * web app decides what it looks like (`arrival/town/map.ts` reads this file,
 * so both have to change together).
 *
 * Lengths are tenths of a metre, x to the east and y to the south of the
 * place, heights above it. Lines and outlines start at a corner; every further
 * pair of numbers is a step from the corner before.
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
  roads: [number, number, number, number[]][];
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

const HOUSE = {
  house: 0,
  mosque: 1,
  church: 2,
  large: 3,
  hall: 4,
  tower: 5,
  shed: 6,
};
const COVER = {
  grass: 0,
  park: 1,
  wood: 2,
  sport: 3,
  plaza: 4,
  parking: 5,
  platform: 6,
  bare: 7,
  water: 8,
};
const ROAD = {
  main: 0,
  street: 1,
  lane: 2,
  foot: 3,
  steps: 4,
  tram: 5,
  rail: 6,
};

/** Metres from side to side where nobody has written it down, and the kind. */
const ROADS: Record<string, [width: number, kind: number]> = {
  motorway: [13, ROAD.main],
  trunk: [12, ROAD.main],
  primary: [10.5, ROAD.main],
  secondary: [9, ROAD.main],
  tertiary: [8, ROAD.street],
  residential: [6, ROAD.street],
  unclassified: [6, ROAD.street],
  living_street: [5, ROAD.lane],
  service: [4, ROAD.lane],
  unknown: [4, ROAD.lane],
  pedestrian: [5.5, ROAD.foot],
  footway: [2.2, ROAD.foot],
  path: [1.6, ROAD.foot],
  cycleway: [2.2, ROAD.foot],
  track: [3, ROAD.foot],
  steps: [3, ROAD.steps],
};

const COVERS: Record<string, number> = {
  grass: COVER.grass,
  meadow: COVER.grass,
  grassland: COVER.grass,
  village_green: COVER.grass,
  recreation_ground: COVER.grass,
  golf_course: COVER.grass,
  farmland: COVER.grass,
  vineyard: COVER.grass,
  park: COVER.park,
  garden: COVER.park,
  flowerbed: COVER.park,
  scrub: COVER.park,
  shrub: COVER.park,
  cemetery: COVER.wood,
  orchard: COVER.wood,
  forest: COVER.wood,
  wood: COVER.wood,
  playground: COVER.sport,
  pitch: COVER.sport,
  track: COVER.sport,
  stadium: COVER.sport,
  plaza: COVER.plaza,
  pedestrian: COVER.plaza,
  parking: COVER.parking,
  platform: COVER.platform,
  pier: COVER.platform,
  quay: COVER.platform,
  construction: COVER.bare,
  brownfield: COVER.bare,
  sand: COVER.bare,
  beach: COVER.bare,
};

/** Water somebody has built. */
const BASINS = ["swimming_pool", "fountain", "wastewater", "reflecting_pool"];
const DECKS = ["pier", "platform", "ferry_terminal", "quay", "breakwater"];

const CHURCHES = ["church", "cathedral", "chapel", "monastery"];
const SHEDS = [
  "garage",
  "garages",
  "shed",
  "kiosk",
  "roof",
  "toilets",
  "hut",
  "carport",
  "greenhouse",
  "service",
];
const HALLS = [
  "industrial",
  "warehouse",
  "hangar",
  "factory",
  "supermarket",
  "sports_hall",
  "stadium",
  "train_station",
  "transportation",
];
const PUBLIC = [
  "office",
  "hotel",
  "hospital",
  "university",
  "school",
  "retail",
  "commercial",
  "public",
  "government",
];

/** Metres from one floor to the next, and the wall above the last one. */
const FLOOR = 3.1;
const PARAPET = 0.9;
/** Land lies at least a quay above open water. */
const QUAY = 1.6;

/** The same number for the same thing every time, 0..1. */
function chance(...of: number[]): number {
  let h = 2166136261;
  for (const v of of) {
    h = Math.imul(h ^ Math.round(v * 10), 16777619);
    h ^= h >>> 13;
  }
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  return ((h >>> 0) % 100003) / 100003;
}

/** Some facts are lists, written as text. */
function says(v: unknown): any[] {
  if (typeof v !== "string") return [];
  try {
    const list = JSON.parse(v);
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

/** The value below which so much of a list lies. */
const quantile = (list: number[], share: number): number =>
  [...list].sort((a, b) => a - b)[Math.floor(list.length * share)];

/**
 * Open water lies flat, and hardly anything around it lies deeper: the sea, a
 * lake, a slow river. It gets a surface of its own, `level` metres high. What
 * runs down a slope or lies above a valley only belongs to the ground.
 */
function watersOf(all: Shape[], heights: Heights, radius: number) {
  const { from, step, n, up } = heights;
  const spots: { p: Point; high: number }[] = [];
  for (let j = 0; j < n; j += 2)
    for (let i = 0; i < n; i += 2) {
      const p: Point = [from + i * step, from + j * step];
      if (far(p) < radius) spots.push({ p, high: up[j][i] });
    }
  const bodies = all.map((shape) => {
    const under = spots.filter(({ p }) => inShape(p, shape));
    const highs = under.map(({ high }) => high);
    const [low, level, middle] = [0.1, 0.35, 0.5].map((k) =>
      quantile(highs, k),
    );
    // Its banks count a little too high; so only its lower half has to be flat.
    return { shape, area: areaOf(shape), low, level, flat: middle - low < 4 };
  });
  const main = bodies
    .filter((b) => b.flat && b.area > 3000)
    .sort((a, b) => b.area - a.area)
    .find(({ level }) => {
      const deeper = spots.filter(({ high }) => high < level - 2.5);
      return deeper.length < spots.length * 0.1;
    });
  // A basin of the harbour is too small to be measured by itself.
  const joins = (b: (typeof bodies)[number]) =>
    main &&
    (b === main ||
      (b.low === undefined
        ? b.shape[0].some((p) => toRing(p, main.shape[0]) < 40)
        : Math.abs(b.low - main.level) < 2.5));
  return {
    level: main ? main.level : null,
    open: bodies.filter(joins).map((b) => b.shape),
    inland: bodies.filter((b) => !joins(b)).map((b) => b.shape),
  };
}

interface Ground {
  from: number;
  step: number;
  size: number;
  up: number[][];
  at: (p: Point) => number;
}

/**
 * The ground without the houses that stood on it when its height was measured:
 * the low values around a spot, smoothed. `level`: of the open water, if any.
 */
function* groundOf(
  heights: Heights,
  radius: number,
  level: number | null,
  wet: (p: Point) => boolean,
): Generator<void, Ground> {
  const step = 15;
  const reach = 32;
  const size = 2 * Math.ceil((radius + step) / step) + 1;
  const from = (-(size - 1) / 2) * step;
  const spot = (row: number, column: number): Point => [
    from + column * step,
    from + row * step,
  ];
  const low = ([x, y]: Point) => {
    const near: number[] = [];
    const first = (v: number) =>
      Math.max(0, Math.ceil((v - reach - heights.from) / heights.step));
    const at = (i: number) => heights.from + i * heights.step;
    for (let j = first(y); j < heights.n && at(j) <= y + reach; j++)
      for (let i = first(x); i < heights.n && at(i) <= x + reach; i++)
        if (far([at(i), at(j)], [x, y]) <= reach) near.push(heights.up[j][i]);
    return quantile(near, 0.35);
  };

  let up: number[][] = [];
  const sea: boolean[][] = [];
  for (let row = 0; row < size; row++) {
    const spots = Array.from({ length: size }, (_, c) => spot(row, c));
    up.push(spots.map(low));
    sea.push(spots.map(wet));
    if (row % 8 === 7) yield;
  }
  for (let round = 0; round < 3; round++)
    up = up.map((line, row) =>
      line.map((v, column) => {
        let [sum, all] = [0, 0];
        for (let j = -1; j <= 1; j++)
          for (let i = -1; i <= 1; i++) {
            const w = up[row + j]?.[column + i];
            // Water says nothing about the height of the land.
            const water = sea[row + j]?.[column + i] && !sea[row][column];
            if (w === undefined || water) continue;
            const weight = (i ? 1 : 2) * (j ? 1 : 2);
            sum += w * weight;
            all += weight;
          }
        return all ? sum / all : v;
      }),
    );
  yield;

  // Under the water the land goes on as at its shore, so that nothing slopes down into it.
  const quay = level === null ? -Infinity : level + QUAY;
  up = up.map((line, row) =>
    line.map((v, column) => (sea[row][column] ? NaN : Math.max(v, quay))),
  );
  if (up.every((line) => line.every(Number.isNaN)))
    up = up.map((line) => line.map(() => quay));
  while (up.some((line) => line.some(Number.isNaN)))
    up = up.map((line, row) =>
      line.map((v, column) => {
        if (!Number.isNaN(v)) return v;
        const near = [-1, 0, 1]
          .flatMap((j) => [-1, 0, 1].map((i) => up[row + j]?.[column + i]))
          .filter((w) => w !== undefined && !Number.isNaN(w));
        return near.length ? near.reduce((a, b) => a + b, 0) / near.length : v;
      }),
    );

  const at = ([x, y]: Point) => {
    const cell = (v: number) =>
      Math.min(size - 1.001, Math.max(0, (v - from) / step));
    const [u, v] = [cell(x), cell(y)];
    const [i, j] = [Math.floor(u), Math.floor(v)];
    const [a, b] = [u - i, v - j];
    return (
      (up[j][i] * (1 - a) + up[j][i + 1] * a) * (1 - b) +
      (up[j + 1][i] * (1 - a) + up[j + 1][i + 1] * a) * b
    );
  };
  return { from, step, size, up, at };
}

interface House {
  at: Shape;
  middle: Point;
  area: number;
  is: Feature["is"];
  kind: number;
  height: number;
  /** Somebody has measured it or counted its floors. */
  known: boolean;
}

function kindOf(is: Feature["is"], area: number, outline: Ring): number {
  const use = is.class;
  if (use === "mosque") return HOUSE.mosque;
  if (CHURCHES.includes(use)) return HOUSE.church;
  const around = outline.reduce(
    (n, p, i) => n + far(p, outline[(i + 1) % outline.length]),
    0,
  );
  const round = outline.length > 9 && (4 * Math.PI * area) / around ** 2 > 0.93;
  // Old stone towers are slim; what is round, high and wide is somebody's office.
  if (round && area < 400 && (use === "tower" || is.height > 35))
    return HOUSE.tower;
  if (SHEDS.includes(use) || area < 26) return HOUSE.shed;
  if (
    HALLS.includes(use) ||
    is.subtype === "industrial" ||
    is.subtype === "transportation"
  )
    return area > 300 ? HOUSE.hall : HOUSE.house;
  if (area > 900 || (PUBLIC.includes(use) && area > 350)) return HOUSE.large;
  return HOUSE.house;
}

/**
 * Nobody has measured most houses. Their size, their use and how closely they
 * stand say how high they probably are. `built`: how much of the land around
 * is covered with houses, 0..1.
 */
function guess({ kind, area, middle }: House, built: number): number {
  const luck = chance(...middle, area);
  switch (kind) {
    case HOUSE.mosque:
      return Math.min(16, 4.5 + Math.sqrt(area) * 0.32);
    case HOUSE.church:
      return Math.min(18, 7 + Math.sqrt(area) * 0.3);
    case HOUSE.shed:
      return 2.7 + luck * 0.9;
    case HOUSE.hall:
      return 6.5 + luck * 4;
    case HOUSE.tower:
      return 25;
  }
  // In the open one or two floors, in a dense quarter four to six.
  const dense = Math.min(1, Math.max(0, (built - 0.08) / 0.42));
  let floors = 1.6 + dense * 3.4 + (luck - 0.5) * 2.4;
  if (area < 60) floors -= 1.2;
  else if (area > 220 && area < 1500) floors += 0.6;
  if (kind === HOUSE.large && area > 2500) floors = Math.min(floors, 4 + luck);
  return Math.max(1, Math.round(floors)) * FLOOR + PARAPET;
}

/** The houses on the disc, the nearest first. */
function* housesOf(
  buildings: Feature[],
  radius: number,
  cut: (shapes: Shape[]) => Shape[],
): Generator<void, House[]> {
  // What stands on the edge of a map tile comes in several pieces.
  const pieces = new Map<string, Feature[]>();
  for (const f of buildings) {
    if (f.is.is_underground || f.is.level < 0) continue;
    const others = pieces.get(f.is.id);
    if (others) others.push(f);
    else pieces.set(f.is.id, [f]);
  }
  const all: House[] = [];
  let n = 0;
  for (const parts of pieces.values()) {
    if (++n % 400 === 0) yield;
    const drawn = parts.flatMap((f) => f.shapes);
    for (const shape of parts.length > 1 ? combine("union", drawn) : drawn) {
      if (far(middleOf(shape[0])) > radius + 40) continue;
      const over = shape[0].some((p) => far(p) > radius - 0.5);
      for (const whole of over ? cut([shape]) : [shape]) {
        const at = whole
          .map((r) => tidy(r))
          .filter((r, i) => r.length > 2 && (!i || Math.abs(turning(r)) > 16));
        if (!at.length || areaOf(at) < 9) continue;
        // The outside is on the left of every wall.
        at.forEach((r, i) => {
          if (turning(r) < 0 !== i > 0) r.reverse();
        });
        const { is } = parts[0];
        const area = areaOf(at);
        const kind = kindOf(is, area, at[0]);
        const middle = middleOf(at[0]);
        all.push({ at, middle, area, is, kind, height: 0, known: false });
      }
    }
  }
  yield;

  const cell = 40;
  const cells = new Map<string, House[]>();
  const keyOf = ([x, y]: Point) =>
    `${Math.floor(x / cell)},${Math.floor(y / cell)}`;
  const near = ([x, y]: Point, reach: number) => {
    const out: House[] = [];
    for (let i = x - reach; i < x + reach + cell; i += cell)
      for (let j = y - reach; j < y + reach + cell; j += cell)
        out.push(...(cells.get(keyOf([i, j])) ?? []));
    return out;
  };
  // Two sources may have drawn the same house: only one of them is kept.
  all.sort((a, b) => b.area - a.area);
  const houses = all.filter((h) => {
    const twin = near(h.middle, 60).some(
      (o) => inShape(h.middle, o.at) && !(h.is.height > (o.is.height ?? 0)),
    );
    if (twin) return false;
    const key = keyOf(h.middle);
    cells.set(key, [...(cells.get(key) ?? []), h]);
    return true;
  });
  yield;

  const quarter = 70;
  for (const [i, h] of houses.entries()) {
    if (i % 400 === 399) yield;
    const floors = Number(h.is.num_floors);
    const measured = Number(h.is.height);
    h.known = measured > 0 || floors > 0;
    if (measured > 0) h.height = measured;
    else if (floors > 0) h.height = floors * FLOOR + PARAPET;
    else {
      const built = near(h.middle, quarter)
        .filter((o) => far(o.middle, h.middle) < quarter)
        .reduce((sum, o) => sum + o.area, 0);
      h.height = guess(h, built / (Math.PI * quarter * quarter));
    }
  }
  return houses.sort((a, b) => far(a.middle) - far(b.middle));
}

/** The house the place is in, or the one next to it; -1 in the open. */
function ownOf(houses: House[]): number {
  const own = houses.findIndex((h) => inRing([0, 0], h.at[0]));
  if (own >= 0) return own;
  const [next] = houses
    .map((h, i) => ({ i, off: toRing([0, 0], h.at[0]) }))
    .filter(({ off }) => off < 25)
    .sort((a, b) => a.off - b.off);
  return next?.i ?? -1;
}

interface Road {
  kind: number;
  width: number;
  bridge: boolean;
  oneWay: boolean;
  at: Ring;
}

/** Streets, rails and the ways of the ferries, a little further than the rim. */
function roadsOf(segments: Feature[], radius: number) {
  const roads: Road[] = [];
  const routes: Ring[] = [];
  const near = (line: Ring) => {
    const out: Ring[] = [[]];
    line.forEach((p, i) => {
      const beside = [line[i - 1], line[i + 1]].filter(Boolean);
      const last = out[out.length - 1];
      if (
        far(p) < radius + 30 ||
        beside.some((q) => toLine([0, 0], p, q) < radius)
      )
        last.push(p);
      else if (last.length) out.push([]);
    });
    return out.filter((l) => l.length > 1);
  };
  /** How much of a road something is true for, 0..1. Tiles cut roads, so nobody knows where that part begins. */
  const share = (rules: { between?: [number, number] }[]) =>
    rules.reduce((n, { between: b }) => n + (b ? b[1] - b[0] : 1), 0);

  for (const { is, lines } of segments) {
    if (is.subtype === "water") {
      routes.push(...lines.flatMap(near));
      continue;
    }
    const flags = [...says(is.road_flags), ...says(is.rail_flags)];
    const flagged = (flag: string) =>
      share(flags.filter((r) => r.values?.includes(flag))) > 0.4;
    const below = says(is.level_rules).filter((r) => r.value < 0);
    if (flagged("is_tunnel") || share(below) > 0.4) continue;
    const bridge = flagged("is_bridge");

    let [width, kind] = ROADS[is.class] ?? [];
    if (is.subtype === "rail") {
      if (is.class === "subway" && !bridge) continue;
      kind = is.class === "tram" ? ROAD.tram : ROAD.rail;
      width = kind === ROAD.tram ? 2.6 : 3;
    } else {
      if (is.subclass === "sidewalk" || is.subclass === "crosswalk") continue;
      if (kind === undefined) continue;
      if (is.subclass === "link") width *= 0.7;
      const told = says(is.width_rules)[0]?.value;
      if (told > 1.5 && told < 40) width = told;
    }
    // Where nobody may drive back, traffic runs as the line was drawn; a few lines run the other way.
    const denied = says(is.access_restrictions)
      .filter(
        ({ access_type, when }) =>
          access_type === "denied" && !when?.mode && !when?.during,
      )
      .map(({ when }) => when?.heading)
      .filter(Boolean);
    for (const at of lines.flatMap(near)) {
      if (denied.includes("forward")) at.reverse();
      roads.push({ kind, width, bridge, oneWay: denied.length > 0, at });
    }
  }
  return { roads, routes };
}

/** What lies on the ground, the largest first. */
function coversOf(
  layers: Layers,
  inland: Shape[],
  cut: (shapes: Shape[]) => Shape[],
) {
  const covers: { kind: number; at: Shape; area: number }[] = [];
  const put = (kind: number, shapes: Shape[]) => {
    for (const s of cut(shapes)) {
      const at = s.map((r) => tidy(r, 0.4)).filter((r) => r.length > 2);
      if (at.length) covers.push({ kind, at, area: areaOf(at) });
    }
  };
  for (const name of ["land", "land_use", "infrastructure"])
    for (const { is, shapes } of layers[name] ?? []) {
      const kind =
        COVERS[is.class] ?? (name === "land" ? COVERS[is.subtype] : undefined);
      if (kind !== undefined && shapes.length) put(kind, shapes);
    }
  if (inland.length) put(COVER.water, inland);
  return covers.sort((a, b) => b.area - a.area);
}

/** Zebra crossings lie across the nearest street. */
function crossingsOf(spots: Point[], roads: Road[]) {
  const streets = roads.filter((r) => r.kind <= ROAD.street);
  return spots.flatMap((p): [Point, angle: number, width: number][] => {
    let best = { off: 4, angle: NaN, width: 0 };
    for (const { at, width } of streets)
      for (let i = 1; i < at.length; i++) {
        const [a, b] = [at[i - 1], at[i]];
        const off = toLine(p, a, b);
        const angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
        if (off < best.off) best = { off, angle, width };
      }
    return Number.isNaN(best.angle) ? [] : [[p, best.angle, best.width]];
  });
}

/**
 * Turns what the open map says into the neighbourhood of a venue.
 *
 * Comes in steps, so that whoever runs it can let others have a turn between
 * them: a big city is a third of a second of work.
 */
export function* compose(
  layers: Layers,
  heights: Heights,
  radius: number,
): Generator<void, TownFile> {
  const disc: Shape[] = [[circle(radius)]];
  const cut = (shapes: Shape[]) =>
    combine("intersection", shapes, disc).filter((s) => areaOf(s) > 4);
  const get = (name: string) => layers[name] ?? [];

  const basins: Shape[] = [];
  const natural: Shape[] = [];
  for (const { is, shapes } of get("water"))
    (BASINS.includes(is.class) ? basins : natural).push(...shapes);
  const {
    level,
    open: water,
    inland,
  } = watersOf(
    cut(combine("union", natural)).filter((s) => areaOf(s) > 60),
    heights,
    radius,
  );
  const land = combine("difference", disc, water).filter((s) => areaOf(s) > 25);
  const decks = cut(
    get("infrastructure")
      .filter((f) => DECKS.includes(f.is.class))
      .flatMap((f) => f.shapes),
  );
  yield;
  const ground = yield* groundOf(
    heights,
    radius,
    level,
    (p) => far(p) <= radius + 1 && water.some((s) => inShape(p, s)),
  );
  yield;
  const houses = yield* housesOf(get("building"), radius, cut);
  yield;
  const { roads, routes } = roadsOf(get("segment"), radius);
  yield;
  const covers = coversOf(layers, [...inland, ...basins], cut);
  yield;
  const bridges = combine(
    "difference",
    cut(
      widen(
        roads
          .filter((r) => r.bridge && r.kind !== ROAD.foot)
          .map(({ at, width }) => ({ at, width: width + 4 })),
      ),
    ),
    land,
  ).filter((s) => areaOf(s) > 80);
  /** Tiles overlap a little, so a point may come twice. */
  const spots = (layer: string, kind: string) =>
    get(layer)
      .filter((f) => f.is.class === kind)
      .flatMap((f) => f.points)
      .filter((p) => far(p) < radius - 2)
      .filter((p, i, all) => all.findIndex((q) => far(p, q) < 1) === i);
  const crossings = crossingsOf(spots("infrastructure", "crossing"), roads);
  yield;

  const zero = ground.at([0, 0]);
  const dm = (v: number) => Math.round(v * 10);
  const spot = ([x, y]: Point): [number, number] => [dm(x), dm(y)];
  const packed = (r: Ring) => {
    let [x, y] = [0, 0];
    return r.flatMap((p) => {
      const [a, b] = spot(p);
      const step = [a - x, b - y];
      [x, y] = [a, b];
      return step;
    });
  };
  const outlined = (shapes: Shape[]) =>
    shapes.map((s) => s.map((r) => packed(tidy(r, 0.2))));
  return {
    v: 1,
    radius,
    sea: level === null ? null : dm(level - zero),
    ground: {
      from: ground.from,
      step: ground.step,
      size: ground.size,
      up: ground.up.flat().map((v) => dm(v - zero)),
    },
    land: outlined(land),
    water: outlined(water),
    decks: outlined(decks),
    bridges: outlined(bridges),
    covers: covers.map(({ kind, at }) => [kind, ...at.map(packed)]),
    roads: roads.map(({ kind, width, bridge, oneWay, at }) => [
      kind,
      dm(width),
      (bridge ? 1 : 0) + (oneWay ? 2 : 0),
      packed(at),
    ]),
    routes: routes.map(packed),
    crossings: crossings.map(([p, angle, width]) => [
      ...spot(p),
      Math.round((angle * 180) / Math.PI),
      dm(width),
    ]),
    lights: spots("infrastructure", "traffic_signals").map(spot),
    trees: spots("land", "tree").map(spot),
    minarets: spots("infrastructure", "minaret").map(spot),
    own: ownOf(houses),
    houses: houses.map((h) => [
      h.kind,
      dm(h.height),
      h.known ? 1 : 0,
      ...h.at.map(packed),
    ]),
  };
}
