import { randomFrom } from '../surfacePaint';
import type { Spot } from './nav';

/**
 * The neighbourhood around the venue: a made-up block of town, laid out round
 * the real footprint. The venue stands on a street corner, with neighbours at
 * its back and on its left, streets in front and on the right, and a park
 * across the road where the camera looks from. Pure maths, metres.
 */
export interface Rect {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

export interface Building extends Rect {
  h: number;
  tone: string;
  roof: 'flat' | 'hip';
  seed: number;
}

export type VehicleKind = 'car' | 'taxi' | 'van' | 'scooter';

export interface Lane {
  /** Start of the lane and its direction (unit vector along x or z). */
  from: Spot;
  dir: Spot;
  length: number;
  /** Distance from the start at which cars wait for the light. */
  stop: number;
  /** Which of the two crossing streets it belongs to. */
  street: 0 | 1;
}

export interface CityPlan {
  /** Pavement the venue stands on. */
  block: Rect;
  pavements: Rect[];
  parks: Rect[];
  buildings: Building[];
  trees: { x: number; z: number; size: number }[];
  lamps: { x: number; z: number }[];
  parked: { x: number; z: number; heading: number; kind: VehicleKind; tone: string }[];
  lanes: Lane[];
  /** Middle lines of the streets, for the markings. */
  streets: { x: number; z: number; length: number; alongX: boolean }[];
  zebras: { x: number; z: number; alongX: boolean }[];
  strolls: Stroll[];
}

/** A closed walk round a block. Everybody on it goes the same way. */
export interface Stroll {
  way: Spot[];
  /** Round the block the venue stands on. */
  own: boolean;
}

export const STREET = 9;
const KERB = 3;
const REACH = 115;

export const CAR_TONES = ['#f4efe8', '#c8502e', '#2f4858', '#8a8f98', '#e7c27d', '#5f8f8b', '#3a2a35', '#d8d2ca', '#7b2d3b'];
const WALLS = ['#f1cba6', '#e9b792', '#f4dcb8', '#dfa27c', '#eac6a5', '#f2d1b0', '#cc8670', '#f2dec3', '#db946f', '#bd705b', '#e8c98f', '#a9c2b6'];

const grow = (r: Rect, m: number): Rect => ({ x0: r.x0 - m, z0: r.z0 - m, x1: r.x1 + m, z1: r.z1 + m });
/** Round a block, `cut` metres short of each corner. */
const round = (r: Rect, cut: number): Spot[] => [
  [r.x0 + cut, r.z1], [r.x1 - cut, r.z1], [r.x1, r.z1 - cut], [r.x1, r.z0 + cut],
  [r.x1 - cut, r.z0], [r.x0 + cut, r.z0], [r.x0, r.z0 + cut], [r.x0, r.z1 - cut], [r.x0 + cut, r.z1],
];
export const overlaps = (a: Rect, b: Rect) => a.x0 < b.x1 && b.x0 < a.x1 && a.z0 < b.z1 && b.z0 < a.z1;

/** Cuts [from, to] into pieces of roughly `size`. */
function pieces(from: number, to: number, size: number, random: () => number): [number, number][] {
  const n = Math.max(1, Math.round((to - from) / size));
  const marks = [from];
  for (let i = 1; i < n; i++) marks.push(from + ((to - from) * (i + (random() - 0.5) * 0.35)) / n);
  marks.push(to);
  return marks.slice(1).map((m, i) => [marks[i], m]);
}

export function planCity(foot: Rect, seed = 5): CityPlan {
  const random = randomFrom(seed);
  const pick = <T,>(list: T[]) => list[Math.floor(random() * list.length)];
  const plan: CityPlan = {
    block: { x0: foot.x0 - 17, z0: foot.z0 - 16.5, x1: foot.x1 + 5, z1: foot.z1 + 5.5 },
    pavements: [], parks: [], buildings: [], trees: [], lamps: [], parked: [], lanes: [], streets: [], zebras: [], strolls: [],
  };
  const { block } = plan;
  const middle: Spot = [(foot.x0 + foot.x1) / 2, (foot.z0 + foot.z1) / 2];
  const build = (r: Rect, h: number) =>
    plan.buildings.push({ ...r, h, tone: pick(WALLS), roof: random() < 0.45 ? 'hip' : 'flat', seed: Math.floor(random() * 997) });

  // The neighbours: one row at the back, one on the left.
  const back = { from: block.z0 + KERB, to: foot.z0 - 1.1 };
  for (const [a, b] of pieces(block.x0 + KERB, foot.x1, 11, random)) build({ x0: a, x1: b - 0.12, z0: back.from, z1: back.to }, 9.6 + Math.floor(random() * 3) * 3);
  for (const [a, b] of pieces(back.to + 0.12, foot.z1 - 0.4, 12, random)) build({ x0: block.x0 + KERB, x1: foot.x0 - 1.3, z0: a, z1: b - 0.12 }, 6.6 + Math.floor(random() * 2) * 3);

  // Streets every block, until the haze swallows them.
  const columns: [number, number][] = [[block.x0, block.x1]];
  const rows: [number, number][] = [[block.z0, block.z1]];
  const spread = (list: [number, number][], centre: number) => {
    for (;;) {
      const [first] = list;
      const last = list[list.length - 1];
      const more = centre - first[0] < REACH;
      const after = last[1] - centre < REACH;
      if (more) list.unshift([first[0] - STREET - 26 - Math.round(random() * 9), first[0] - STREET]);
      if (after) list.push([last[1] + STREET, last[1] + STREET + 26 + Math.round(random() * 9)]);
      if (!more && !after) return;
    }
  };
  spread(columns, middle[0]);
  spread(rows, middle[1]);
  const col = columns.findIndex((c) => c[0] === block.x0);
  const row = rows.findIndex((r) => r[0] === block.z0);
  const whole: Rect = { x0: columns[0][0], x1: columns[columns.length - 1][1], z0: rows[0][0], z1: rows[rows.length - 1][1] };

  columns.forEach(([x0, x1], c) => {
    rows.forEach(([z0, z1], r) => {
      const own = c === col && r === row;
      const area: Rect = { x0, x1, z0, z1 };
      const far = Math.hypot((x0 + x1) / 2 - middle[0], (z0 + z1) / 2 - middle[1]);
      if (!own) {
        plan.pavements.push(area);
        if (c === col && r === row + 1) plan.parks.push(grow(area, -KERB));
        else {
          // Low houses towards the viewer, higher ones behind the venue.
          const storeys = r > row ? 1 : r === row ? 2 : 2 + Math.min(4, row - r);
          const inner = grow(area, -KERB);
          const half = (inner.z0 + inner.z1) / 2;
          for (const [a, b] of [[inner.z0, half - 0.6], [half + 0.6, inner.z1]]) {
            for (const [p, q] of pieces(inner.x0, inner.x1, 12, random)) {
              if (random() < 0.07) {
                plan.trees.push({ x: (p + q) / 2, z: (a + b) / 2, size: 1.3 });
                continue;
              }
              build({ x0: p, x1: q - 0.12, z0: a, z1: b }, 3.6 + 3 * (storeys - 1 + Math.floor(random() * 3)));
            }
          }
        }
      }
      if (far > 75) return;
      // Street trees along the kerb.
      const edge = grow(area, -0.95);
      const along = (from: number, to: number, put: (at: number) => void) => {
        const n = Math.floor((to - from - 6) / 7.5);
        for (let i = 0; i <= n; i++) if (random() < 0.86) put(from + 3.5 + ((to - from - 7) * i) / Math.max(1, n));
      };
      const door = foot.x0 + (foot.x1 - foot.x0) / 2;
      along(edge.x0, edge.x1, (x) => {
        if (!(own && Math.abs(x - door) < 3)) plan.trees.push({ x, z: edge.z1, size: own ? 0.72 : 0.95 });
        plan.trees.push({ x: x + 1.5, z: edge.z0, size: 1 });
      });
      along(edge.z0, edge.z1, (z) => {
        plan.trees.push({ x: edge.x0, z, size: 1 }, { x: edge.x1, z: z + 1, size: own ? 0.78 : 1 });
      });
      if (far < 60) {
        for (const x of [edge.x0 + 0.6, edge.x1 - 0.6]) for (const z of [edge.z0 + 0.6, edge.z1 - 0.6]) plan.lamps.push({ x, z });
        if (edge.x1 - edge.x0 > 30) plan.lamps.push({ x: (edge.x0 + edge.x1) / 2 + 3.4, z: edge.z1 });
        // One way along the street trees, the other way along the houses.
        plan.strolls.push({ way: round(grow(area, -1.6), 0.9), own }, { way: round(grow(area, -2.45), 0.5).reverse(), own });
      }
    });
  });

  for (let c = 1; c < columns.length; c++) plan.streets.push({ x: (columns[c - 1][1] + columns[c][0]) / 2, z: (whole.z0 + whole.z1) / 2, length: whole.z1 - whole.z0, alongX: false });
  for (let r = 1; r < rows.length; r++) plan.streets.push({ x: (whole.x0 + whole.x1) / 2, z: (rows[r - 1][1] + rows[r][0]) / 2, length: whole.x1 - whole.x0, alongX: true });

  // Traffic runs on the two streets the venue looks at; they cross at its corner.
  const front = block.z1 + STREET / 2;
  const side = block.x1 + STREET / 2;
  const L = 170;
  const lane = (from: Spot, dir: Spot, stop: number, street: 0 | 1): Lane => ({ from, dir, length: L, stop, street });
  const hold = STREET / 2 + 2.6;
  plan.lanes.push(
    lane([side - L / 2, front + 1.7], [1, 0], L / 2 - hold, 0),
    lane([side + L / 2, front - 1.7], [-1, 0], L / 2 - hold, 0),
    lane([side + 1.7, front + L / 2], [0, -1], L / 2 - hold, 1),
    lane([side - 1.7, front - L / 2], [0, 1], L / 2 - hold, 1),
  );
  for (const k of [-1, 1]) {
    plan.zebras.push({ x: side + k * (STREET / 2 + 1.1), z: front, alongX: true }, { x: side, z: front + k * (STREET / 2 + 1.1), alongX: false });
  }

  // Cars left at the kerb: on the side street, and across the road.
  const park = (x: number, z: number, heading: number) => {
    if (random() < 0.3) return;
    const kind: VehicleKind = random() < 0.16 ? 'van' : 'car';
    plan.parked.push({ x, z, heading, kind, tone: pick(CAR_TONES) });
  };
  for (let z = block.z0 + 9; z < block.z1 - 9; z += 5.9) {
    park(block.x1 + 1.05, z, 0);
    park(block.x1 + STREET - 1.05, z + 2, Math.PI);
  }
  for (let x = block.x0 + 9; x < block.x1 - 9; x += 5.9) park(x, block.z1 + STREET - 1.05, Math.PI / 2);
  return plan;
}

/** Cars that keep their distance and stop at the light. */
export class Traffic {
  readonly cars: { lane: Lane; at: number; speed: number; kind: VehicleKind; tone: string; length: number }[] = [];
  private clock = 0;

  constructor(lanes: Lane[], perLane = 4, seed = 11) {
    const random = randomFrom(seed);
    for (const lane of lanes) {
      for (let i = 0; i < perLane; i++) {
        const r = random();
        const kind: VehicleKind = r < 0.5 ? 'car' : r < 0.72 ? 'taxi' : r < 0.84 ? 'van' : 'scooter';
        this.cars.push({
          lane,
          kind,
          at: (lane.length * (i + 0.2 + random() * 0.5)) / perLane,
          speed: 6,
          tone: kind === 'taxi' ? '#ffc21a' : kind === 'scooter' ? '#f2600c' : CAR_TONES[Math.floor(random() * CAR_TONES.length)],
          length: { car: 4.2, taxi: 4.2, van: 5.2, scooter: 1.9 }[kind],
        });
      }
    }
  }

  /** Green for the front street, then for the side street, with a pause between. */
  green(street: 0 | 1): boolean {
    const t = this.clock % 22;
    return street === 0 ? t < 10 : t > 12.5 && t < 19.5;
  }

  update(dt: number) {
    this.clock += dt;
    for (const car of this.cars) {
      const { lane } = car;
      // The gap to whatever is ahead: a car, or a red light.
      let gap = Infinity;
      for (const other of this.cars) {
        if (other === car || other.lane !== lane) continue;
        const d = (((other.at - car.at) % lane.length) + lane.length) % lane.length;
        gap = Math.min(gap, d - (other.length + car.length) / 2);
      }
      const toLine = lane.stop - (car.at + car.length / 2);
      if (toLine > -0.5 && !this.green(lane.street)) gap = Math.min(gap, toLine + 1.4);
      const want = Math.min(8.2, Math.max(0, (gap - 1.6) * 0.9));
      const change = want - car.speed;
      car.speed = Math.max(0, car.speed + Math.max(-9 * dt, Math.min(2.6 * dt, change)));
      car.at = (car.at + car.speed * dt) % lane.length;
    }
  }
}

export interface Passer {
  way: Spot[];
  /** Distance from the start of the way to each of its points. */
  marks: number[];
  start: number;
  pace: number;
  mood: number;
}

/**
 * People passing by. All those on one walk keep one pace, give or take a step,
 * so nobody walks through anybody.
 */
export function planPassers(strolls: Stroll[], count: number, random: () => number): Passer[] {
  const own = strolls.filter((s) => s.own);
  const crowd = new Map<Stroll, number>();
  for (let i = 0; i < count; i++) {
    // Every other one on the pavement of the venue.
    const s = i % 2 === 0 ? own[(i / 2) % own.length] : strolls[Math.floor(random() * strolls.length)];
    crowd.set(s, (crowd.get(s) ?? 0) + 1);
  }
  return [...crowd].flatMap(([{ way }, n]) => {
    const marks = [0];
    for (let k = 1; k < way.length; k++) marks.push(marks[k - 1] + Math.hypot(way[k][0] - way[k - 1][0], way[k][1] - way[k - 1][1]));
    const total = marks[marks.length - 1];
    const pace = 1.1 + random() * 0.3;
    const first = random() * total;
    return Array.from({ length: n }, (_, i): Passer => ({
      way, marks, pace, start: first + ((i + random() * 0.5) * total) / n, mood: random() * 6,
    }));
  });
}

/** How far somebody has walked after `time` seconds, where that is, and where they are heading. */
export function passerAt(p: Passer, time: number) {
  const walked = p.start + p.pace * time + Math.sin(time * 0.5 + p.mood) * 0.6;
  const total = p.marks[p.marks.length - 1];
  const at = ((walked % total) + total) % total;
  let k = 1;
  while (k < p.marks.length - 1 && p.marks[k] < at) k++;
  const [a, b] = [p.way[k - 1], p.way[k]];
  const q = (at - p.marks[k - 1]) / (p.marks[k] - p.marks[k - 1]);
  return { walked, x: a[0] + (b[0] - a[0]) * q, z: a[1] + (b[1] - a[1]) * q, heading: Math.atan2(b[0] - a[0], b[1] - a[1]) };
}
