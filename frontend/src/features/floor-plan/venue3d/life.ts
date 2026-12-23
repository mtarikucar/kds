import { FloorElementType, TableStatus, type FloorElement, type FloorPlanTable, type FloorZone } from '../../../types';
import { hashOf, randomFrom } from '../surfacePaint';
import type { AlertKind } from '../venueAlerts';
import { buildWalls, elementCenter, upm } from './building';
import { NavGrid, type Spot } from './nav';

/**
 * The people of one storey. Guests follow the real tables: they walk in when a
 * table is opened, sit while it is occupied, eat once their food has come,
 * raise a hand while they are calling and leave when it is freed. Staff are
 * company for the picture: nothing in the system knows where a waiter stands.
 *
 * Pure logic, no three.js; positions are metres in the storey.
 */

export type Hair = 'crop' | 'quiff' | 'curls' | 'long' | 'bob' | 'bun';

export interface Look {
  top: string;
  bottom: string;
  skin: string;
  hair: string;
  hairStyle: Hair;
  eyes: string;
  wear: 'hoodie' | 'shirt' | 'tee';
  glasses: boolean;
  beard: boolean;
  hat: 'toque' | 'helmet' | null;
  /** Only staff wear one. */
  apron: boolean;
  apronTint: string;
  size: number;
}

export interface Figure {
  look: Look;
  x: number;
  y: number;
  z: number;
  /** Height of what is under the feet. */
  floor: number;
  /** On something that has a shade of its own. */
  rides: boolean;
  /** Turn about the vertical; 0 looks towards +z (the front of the plan). */
  heading: number;
  hidden: boolean;
  /** 0..1: people grow out of a doorway instead of popping up in it. */
  grown: number;
  tray: boolean;
  // Joints in radians, forward is positive.
  hipL: number;
  hipR: number;
  kneeL: number;
  kneeR: number;
  armL: number;
  armR: number;
  elbowL: number;
  elbowR: number;
  /** Arms away from the body. */
  spreadL: number;
  spreadR: number;
  lean: number;
  /** Shoulders against the hips. */
  twist: number;
  turn: number;
  nod: number;
  tilt: number;
  /** 0 eyes open … 1 closed. */
  blink: number;
}

/** A chair: where it stands and which way its guest looks. */
export interface Seat {
  x: number;
  z: number;
  heading: number;
}

export interface LifeTable {
  id: string;
  x: number;
  z: number;
  seats: Seat[];
}

const TOPS = ['#3d3938', '#b9694a', '#66734f', '#d6c4aa', '#46566f', '#b98a4e', '#8a5450', '#7d8c83', '#e6dccf', '#54707a', '#a9705f', '#6b5763'];
const BOTTOMS = ['#3f4a5e', '#6a5a4e', '#3a3a42', '#59697f', '#6e6257', '#4a4443'];
const SKINS = ['#e0a285', '#e8b297', '#d6936f', '#c58a69', '#a86f4f', '#e3a98c'];
const HAIRS = ['#5f3f31', '#a06a3a', '#2f2320', '#6b2f22', '#9a928b', '#4a2c22', '#3a2620', '#7a4a2e'];
const IRISES = ['#6b3a20', '#5a4326', '#3f2718', '#3f5a4c', '#3f4a5e', '#5a3a22'];
const SHORT: Hair[] = ['quiff', 'crop', 'quiff', 'curls'];
const LONG: Hair[] = ['bun', 'bob', 'long', 'curls'];

export function guestLook(random: () => number): Look {
  const pick = <T,>(list: T[]) => list[Math.floor(random() * list.length)];
  const long = random() < 0.5;
  const wear = random();
  return {
    top: pick(TOPS),
    bottom: pick(BOTTOMS),
    skin: pick(SKINS),
    hair: pick(HAIRS),
    hairStyle: pick(long ? LONG : SHORT),
    eyes: pick(IRISES),
    wear: wear < 0.5 ? 'hoodie' : wear < 0.74 ? 'shirt' : 'tee',
    glasses: random() < 0.35,
    beard: !long && random() < 0.22,
    hat: null,
    apron: false,
    apronTint: '#a8553a',
    size: 0.97 + random() * 0.06,
  };
}

/** A top nobody at the table wears yet: two alike side by side look like a copy. */
function unlike(top: string, worn: Set<string>): string {
  let i = TOPS.indexOf(top);
  while (worn.has(TOPS[i]) && worn.size < TOPS.length) i = (i + 1) % TOPS.length;
  worn.add(TOPS[i]);
  return TOPS[i];
}

const STAFF = {
  waiter: { top: '#ece4da', apronTint: '#a8553a', wear: 'shirt', hat: null },
  cook: { top: '#efe8de', apronTint: '#ddd2c4', wear: 'shirt', hat: 'toque' },
  barman: { top: '#ece4da', apronTint: '#a8553a', wear: 'shirt', hat: null },
} as const;
function staffLook(random: () => number, role: keyof typeof STAFF): Look {
  const look = guestLook(random);
  // Nobody carries plates with open hair.
  const hairStyle: Hair = look.hairStyle === 'bob' || look.hairStyle === 'long' ? 'bun' : look.hairStyle;
  return { ...look, hairStyle, bottom: '#4a4443', ...STAFF[role], apron: true };
}

const JOINTS = ['hipL', 'hipR', 'kneeL', 'kneeR', 'armL', 'armR', 'elbowL', 'elbowR', 'spreadL', 'spreadR', 'lean', 'twist', 'turn', 'nod', 'tilt', 'y'] as const;
type Pose = Partial<Record<(typeof JOINTS)[number], number>>;
const REST: Required<Pose> = {
  hipL: 0, hipR: 0, kneeL: 0, kneeR: 0, armL: 0.05, armR: 0.05, elbowL: 0.15, elbowR: 0.15, spreadL: 0, spreadR: 0, lean: 0, twist: 0, turn: 0, nod: 0, tilt: 0, y: 0,
};
/** On a chair, hands on the table; the shapes of those who sit were sculpted like this (`people.py`). */
export const SITTING = {
  hipL: 1.3, hipR: 1.3, kneeL: 1.3, kneeR: 1.3, armL: 0.67, armR: 0.67, spreadL: 0.1, spreadR: 0.1, elbowL: 1.29, elbowR: 1.29, lean: 0.04, y: 0.06,
} satisfies Pose;
/** A hand at the mouth, both on a phone, together in front of an apron, under a tray, busy on a counter. */
const EATING = { armR: 1.42, spreadR: -0.28, elbowR: 0.86 };
const PHONE = { armL: 0.92, armR: 0.92, spreadL: -0.1, spreadR: -0.1, elbowL: 1.31, elbowR: 1.31, nod: 0.3, turn: 0, lean: 0.08 };
const WAITING = { armL: 0.35, armR: 0.35, spreadL: -0.39, spreadR: -0.39, elbowL: 0.86, elbowR: 0.86 };
const CARRYING = { armR: 0.86, spreadR: 0.47, elbowR: 1.06 };
const BUSY = { arm: 0.6, spread: 0.1, elbow: 1.15 };

export const figure = (look: Look): Figure => ({ look, x: 0, z: 0, floor: 0, rides: false, heading: 0, hidden: false, grown: 1, tray: false, blink: 0, ...REST });

/** Eases every joint towards a pose. */
export function settle(f: Figure, pose: Pose, k: number) {
  for (const j of JOINTS) f[j] += ((pose[j] ?? REST[j]) - f[j]) * k;
}

/** Turns of a full step per metre: short legs take many. */
const PACE = 6.2;

/** Legs and arms of someone walking; `phase` grows with the distance covered. */
export function stride(f: Figure, phase: number, k: number) {
  const s = Math.sin(phase);
  const c = Math.cos(phase);
  settle(f, {
    hipL: s * 0.55,
    hipR: -s * 0.55,
    kneeL: 0.1 + Math.max(0, c) * 0.85,
    kneeR: 0.1 + Math.max(0, -c) * 0.85,
    armL: -s * 0.5,
    armR: s * 0.5,
    elbowL: 0.4,
    elbowR: 0.4,
    lean: 0.05,
    twist: f.tray ? 0 : s * 0.14,
    tilt: c * 0.03,
    y: Math.abs(c) * 0.025 - 0.015,
    ...(f.tray && CARRYING),
  }, k);
}

/** The shorter way round, between half a turn to one side and to the other. */
const wrapped = (a: number) => ((((a + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI;
const within = (v: number, most: number) => Math.min(most, Math.max(-most, v));
const turnTo = (f: Figure, heading: number, k: number) => {
  f.heading += wrapped(heading - f.heading) * k;
};
const ease = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);

/** Somebody on the way along a polyline. */
class Walk {
  private leg = 1;
  phase = 0;
  constructor(readonly way: Spot[], readonly speed: number) {}

  /** Moves the figure; true once it has arrived. */
  step(f: Figure, dt: number): boolean {
    let left = this.speed * dt;
    this.phase += left * PACE;
    while (this.leg < this.way.length) {
      const [x, z] = this.way[this.leg];
      const dx = x - f.x;
      const dz = z - f.z;
      const d = Math.hypot(dx, dz);
      if (d > 1e-3) turnTo(f, Math.atan2(dx, dz), ease(9, dt));
      if (d > left) {
        f.x += (dx / d) * left;
        f.z += (dz / d) * left;
        stride(f, this.phase, ease(18, dt));
        return false;
      }
      left -= d;
      f.x = x;
      f.z = z;
      this.leg++;
    }
    return true;
  }
}

interface Guest {
  f: Figure;
  seat: Seat;
  table: string;
  state: 'coming' | 'sitting' | 'leaving' | 'gone';
  walk: Walk | null;
  delay: number;
  mood: number;
}

interface Party {
  guests: Guest[];
  eating: boolean;
  call: AlertKind | null;
}

interface Waiter {
  f: Figure;
  home: { at: Spot; heading: number };
  walk: Walk | null;
  /** What to do on arrival. */
  then: (() => void) | null;
  wait: number;
}

/** Cook or barman: moves along a line behind the counter and works there, facing `heading`. */
interface Worker {
  f: Figure;
  from: Spot;
  to: Spot;
  heading: number;
  goal: number;
  wait: number;
  mood: number;
}

/** Which side of a counter faces the room: +1 along its own z axis, or -1. */
export function counterFrame(e: FloorElement, zone: Pick<FloorZone, 'unitsPerMeter' | 'canvasWidth' | 'canvasHeight'>) {
  const s = upm(zone);
  const c = elementCenter(e);
  const w = e.width / s;
  const d = e.height / s;
  const across = w < d;
  const angle = (e.rotation * Math.PI) / 180 + (across ? Math.PI / 2 : 0);
  const x = c.x / s;
  const z = c.y / s;
  // The counter's own z axis on the plan.
  const nx = -Math.sin(angle);
  const nz = Math.cos(angle);
  const guest = nx * (zone.canvasWidth / s / 2 - x) + nz * (zone.canvasHeight / s / 2 - z) >= 0 ? 1 : -1;
  return { x, z, angle, length: Math.max(w, d), depth: Math.min(w, d), nx, nz, guest: guest as 1 | -1 };
}

/** Height of the board the barman stands on. */
export const BAR_BOARD = 0.08;

/** The line behind a bar along which its barman works, on the plan of the room; null when nobody fits in there. */
export function behindCounter(e: FloorElement, zone: Pick<FloorZone, 'unitsPerMeter' | 'canvasWidth' | 'canvasHeight'>): { from: Spot; to: Spot } | null {
  const f = counterFrame(e, zone);
  const { width, depth } = sizeOf(zone);
  const out = -f.guest * (f.depth / 2 + 0.32);
  const at = (k: number): Spot => [f.x + Math.cos(f.angle) * k + f.nx * out, f.z + Math.sin(f.angle) * k + f.nz * out];
  const [x, z] = at(0);
  if (x < 0.25 || z < 0.25 || x > width - 0.25 || z > depth - 0.25) return null;
  const reach = Math.max(0, f.length / 2 - 0.5);
  return { from: at(-reach), to: at(reach) };
}

/** A room: where its back left corner is, and its tables, in metres of the storey. */
export interface LifeRoom {
  zone: FloorZone;
  x: number;
  z: number;
  tables: LifeTable[];
}

/** Height of the pavement around the building; the floors of the ground storey are at 0. */
export const PAVEMENT = -0.06;
/** How far from a door guests of the ground storey come in sight: in front of the building, and on its other sides. */
const [AHEAD, BESIDE] = [2, 1.1];
/** Metres outside the door within which one steps down to it. */
const STEP = 0.25;

/** A way in from outside the storey. */
interface Entrance {
  /** The door itself. */
  sill: Spot;
  /** From there to where guests come from when there is a pavement. */
  out: Spot;
  /** One step past the door. */
  inside: Spot;
  /** From when on somebody else may pass: nobody walks through somebody else. */
  free: number;
}
/** Seconds between two people in a doorway. */
const GAP = 0.7;
const GUEST_SPEED = 1.2;

const sizeOf = (z: Pick<FloorZone, 'unitsPerMeter' | 'canvasWidth' | 'canvasHeight'>) => ({ width: z.canvasWidth / upm(z), depth: z.canvasHeight / upm(z) });

const PASS_DEPTH = 1.5;

/**
 * The chairs a party takes: nobody tells the system how many came, so a table
 * shows at least half of its seats taken, always the same ones.
 */
export function takenSeats(t: Pick<LifeTable, 'id' | 'seats'>, capacity: number): Seat[] {
  const n = t.seats.length;
  const least = Math.ceil(capacity / 2);
  const party = Math.min(n, least + Math.round(randomFrom(hashOf(t.id))() * (capacity - least)));
  // Spread over the chairs instead of filling one side.
  const order = t.seats.map((_, i) => i).sort((a, b) => ((a * 2) % n) - ((b * 2) % n) || a - b);
  return order.slice(0, party).map((i) => t.seats[i]);
}

export class StoreyLife {
  readonly figures: Figure[] = [];
  /** Hears when the last guest of a table has sat down, and when its food is there. */
  tell: ((what: 'seated' | 'served', table: string) => void) | null = null;
  /** `false`: before opening time, when only the furniture is there. */
  staffed = true;
  /** Is there a pavement in front of the doors? Otherwise the model ends there, and so do ways in and out. */
  pavement = false;
  /** Where the viewer stands, as a direction in the plan: people like to look up to them. */
  viewer = Math.PI / 4;
  private tables: LifeTable[];
  private grid: NavGrid;
  private parties = new Map<string, Party>();
  private waiters: Waiter[] = [];
  private workers: Worker[] = [];
  /** Ways in by room, and the one each table's guests take. */
  private ways: Map<LifeRoom, Entrance[]>;
  private entrances = new Map<string, Entrance | null>();
  /** Where food and drinks are picked up. */
  private pickups: Spot[] = [];
  private deliveries: string[] = [];
  /** Tables whose first dishes are still on their way. */
  private owed = new Set<string>();
  private seen = new Map<string, { status: TableStatus; orders: number }>();
  private random: () => number;
  private clock = 0;

  /** A `still` storey only shows seated guests: no staff, nobody walking. */
  constructor(private rooms: LifeRoom[], private still = false) {
    this.random = randomFrom(hashOf(rooms.map((r) => r.zone.id).join()));
    this.tables = rooms.flatMap((r) => r.tables);
    const areas = rooms.map(({ zone, x, z }) => ({ x0: x, z0: z, x1: x + sizeOf(zone).width, z1: z + sizeOf(zone).depth }));
    const grid = (this.grid = new NavGrid(Math.max(0, ...areas.map((a) => a.x1)), Math.max(0, ...areas.map((a) => a.z1))));
    grid.keepTo(areas);

    for (const { zone, x, z } of rooms) {
      const s = upm(zone);
      for (const w of buildWalls(zone)) {
        for (const b of w.solids) {
          if (b.z0 > 1.9) continue; // above a doorway
          grid.block(x + w.cx + Math.cos(w.angle) * b.center, z + w.cy + Math.sin(w.angle) * b.center, b.length, w.thickness, w.angle, 0.16);
        }
      }
      for (const e of zone.elements) {
        if (![FloorElementType.BAR, FloorElementType.KITCHEN, FloorElementType.PLANT, FloorElementType.COLUMN,
          FloorElementType.ELEVATOR, FloorElementType.STAIRS, FloorElementType.RECT].includes(e.type)) continue;
        const c = elementCenter(e);
        // Bar stools stand in front of the counter.
        const margin = e.type === FloorElementType.BAR ? 0.45 : 0.2;
        grid.block(x + c.x / s, z + c.y / s, e.width / s, e.height / s, (e.rotation * Math.PI) / 180, margin);
      }
      for (const t of zone.tables) {
        const c = elementCenter({ x: t.posX, y: t.posY, width: t.width, height: t.height, rotation: t.rotation });
        grid.block(x + c.x / s, z + c.y / s, t.width / s, t.height / s, (t.rotation * Math.PI) / 180, 0.4);
      }
    }

    this.ways = new Map(rooms.map((r) => [r, this.waysInto(r)]));
    if (!still) this.hireStaff();
  }

  private roomAt(x: number, z: number): LifeRoom | undefined {
    return this.rooms.find((r) => {
      const { width, depth } = sizeOf(r.zone);
      return x > r.x && z > r.z && x < r.x + width && z < r.z + depth;
    });
  }
  private frameOf(r: LifeRoom, e: FloorElement) {
    const f = counterFrame(e, r.zone);
    return { ...f, x: r.x + f.x, z: r.z + f.z };
  }

  /** Opens a way through a wall; `nx`, `nz` point into the room. Upstairs there is only air behind such a door. */
  private open(x: number, z: number, nx: number, nz: number, level: number): Entrance {
    this.grid.clear(x + nx * 0.35, z + nz * 0.35, 0.45);
    const far = level ? 0 : nz < -0.5 ? AHEAD : BESIDE;
    return { sill: [x, z], out: [-nx * far, -nz * far], inside: [x + nx * 0.7, z + nz * 0.7], free: 0 };
  }
  private outside({ sill: [x, z], out: [dx, dz] }: Entrance): Spot {
    return this.pavement ? [x + dx, z + dz] : [x, z];
  }
  /** The nearest spot in a room, and how many metres it is to there; 0 inside one. */
  private indoors({ x, z }: Figure): { at: Spot; off: number } {
    return this.rooms.map((r) => {
      const { width, depth } = sizeOf(r.zone);
      const at: Spot = [Math.min(r.x + width, Math.max(r.x, x)), Math.min(r.z + depth, Math.max(r.z, z))];
      return { at, off: Math.hypot(at[0] - x, at[1] - z) };
    }).sort((a, b) => a.off - b.off)[0];
  }

  /** How one gets into a room without crossing another one, the best way first. */
  private waysInto(r: LifeRoom): Entrance[] {
    const { zone } = r;
    const { width, depth } = sizeOf(zone);
    const doors = zone.elements.filter((e) => e.type === FloorElementType.DOOR).flatMap((e) => {
      const f = this.frameOf(r, e);
      const [nx, nz] = [f.nx * f.guest, f.nz * f.guest];
      if (this.roomAt(f.x - nx * 0.6, f.z - nz * 0.6)) {
        // It leads next door, whatever wall may stand on the other side.
        for (const k of [-1, 1]) this.grid.clear(f.x + nx * k * 0.35, f.z + nz * k * 0.35, 0.45);
        return [];
      }
      const edge = Math.min(f.x - r.x, r.x + width - f.x, f.z - r.z, r.z + depth - f.z);
      // The front of the plan is the street side.
      return [{ x: f.x, z: f.z, nx, nz, rank: edge - (f.z - r.z) / Math.max(1, depth) - e.width / upm(zone) / 10 }];
    }).sort((a, b) => a.rank - b.rank);
    const stairs = zone.elements.find((e) => e.type === FloorElementType.STAIRS);
    if (stairs && zone.level !== 0) {
      const f = this.frameOf(r, stairs);
      // Along the flight: the free end is the one further from the wall.
      const ax = Math.cos(f.angle);
      const az = Math.sin(f.angle);
      const ends = [1, -1].map((k): Spot => [f.x + ax * k * (f.length / 2 + 0.3), f.z + az * k * (f.length / 2 + 0.3)]);
      const room = (p: Spot) => Math.min(p[0] - r.x, r.x + width - p[0], p[1] - r.z, r.z + depth - p[1]);
      return [{ sill: [f.x, f.z], out: [0, 0], inside: ends.sort((a, b) => room(b) - room(a))[0], free: 0 }];
    }
    return doors.slice(0, 1).map((d) => this.open(d.x, d.z, d.nx, d.nz, zone.level));
  }

  /** Where the guests of a table come in; null when nobody knows how one gets there. */
  private entranceOf(t: LifeTable): Entrance | null {
    const known = this.entrances.get(t.id);
    if (known !== undefined) return known;
    const own = this.rooms.find((r) => r.tables.includes(t))!;
    const far = (e: Entrance) => Math.hypot(e.inside[0] - t.x, e.inside[1] - t.z);
    const others = [...this.ways].filter(([r]) => r !== own).flatMap(([, w]) => w).sort((a, b) => far(a) - far(b));
    let found = [...(this.ways.get(own) ?? []), ...others].find((e) => this.grid.path(e.inside, [t.x, t.z])) ?? null;
    if (!found && own.zone.level === 0) {
      // Straight from the street.
      const { width, depth } = sizeOf(own.zone);
      const [x, z] = [own.x + width / 2, own.z + depth];
      if (!this.roomAt(x, z + 0.6)) found = this.open(x, z, 0, -1, 0);
    }
    this.entrances.set(t.id, found);
    return found;
  }

  private hireStaff() {
    const { random } = this;
    const homes: { at: Spot; heading: number }[] = [];
    for (const r of this.rooms) {
      for (const e of r.zone.elements) {
        if (e.type !== FloorElementType.BAR && e.type !== FloorElementType.KITCHEN) continue;
        const f = this.frameOf(r, e);
        const along = (k: number, out: number): Spot => [
          f.x + Math.cos(f.angle) * k + f.nx * out,
          f.z + Math.sin(f.angle) * k + f.nz * out,
        ];
        const toRoom = Math.atan2(f.nx * f.guest, f.nz * f.guest);
        if (e.type === FloorElementType.BAR) {
          const line = behindCounter(e, r.zone);
          const here = ([x, z]: Spot): Spot => [r.x + x, r.z + z];
          if (line) this.workers.push(this.worker('barman', here(line.from), here(line.to), toRoom));
        } else {
          const w = e.width / upm(r.zone);
          const d = e.height / upm(r.zone);
          const angle = (e.rotation * Math.PI) / 180;
          // In the kitchen's own frame the stoves are at the back (-z).
          const own = (x: number, z: number): Spot => [
            f.x + Math.cos(angle) * x - Math.sin(angle) * z,
            f.z + Math.sin(angle) * x + Math.cos(angle) * z,
          ];
          const back = Math.min(0.65, d * 0.45);
          const line = d > PASS_DEPTH ? -d / 2 + back + 0.34 : d / 2 + 0.3;
          const cooks = w >= 2.4 ? 2 : 1;
          for (let i = 0; i < cooks; i++) {
            const a = -w / 2 + 0.4 + ((w - 0.8) * i) / cooks;
            const b = -w / 2 + 0.4 + ((w - 0.8) * (i + 1)) / cooks;
            const toStove = Math.atan2(Math.sin(angle), -Math.cos(angle));
            this.workers.push(this.worker('cook', own(a, line), own(b - 0.15, line), toStove));
          }
          const pick = own(-w * 0.2, d / 2 + 0.5);
          const free = this.grid.nearest(...pick);
          if (free) {
            this.pickups.push(free);
            homes.push({ at: free, heading: toRoom });
            const second = this.grid.nearest(...own(w * 0.25, d / 2 + 0.5));
            if (second) homes.push({ at: second, heading: toRoom });
          }
        }
        if (e.type === FloorElementType.BAR) {
          const end = this.grid.nearest(...along(f.length / 2 + 0.5, f.guest * (f.depth / 2 + 0.4)));
          if (end) {
            this.pickups.push(end);
            homes.push({ at: end, heading: toRoom });
          }
        }
      }
    }
    const main = [...this.rooms].sort((a, b) => b.tables.length - a.tables.length)[0];
    if (!homes.length && main) {
      const { width, depth } = sizeOf(main.zone);
      const middle: Spot = [main.x + width / 2, main.z + depth / 2];
      const near = this.grid.nearest(...(this.ways.get(main)?.[0]?.inside ?? middle));
      if (near) homes.push({ at: near, heading: Math.atan2(middle[0] - near[0], middle[1] - near[1]) });
    }
    // One more next to the door, to say hello.
    const [door] = (main && this.ways.get(main)) ?? [];
    if (homes.length && door) {
      const [dx, dz] = [door.inside[0] - door.sill[0], door.inside[1] - door.sill[1]];
      const d = Math.hypot(dx, dz) || 1;
      const beside = this.grid.nearest(door.inside[0] - (dz / d) * 0.9, door.inside[1] + (dx / d) * 0.9);
      if (beside) homes.push({ at: beside, heading: Math.atan2(dx, dz) });
    }
    if (!this.tables.length || !homes.length) return;
    const count = Math.min(4, Math.ceil(this.tables.length / 6), homes.length);
    for (let i = 0; i < count; i++) {
      const home = homes[i % homes.length];
      const f = figure(staffLook(random, 'waiter'));
      [f.x, f.z] = home.at;
      f.heading = home.heading;
      this.figures.push(f);
      this.waiters.push({ f, home, walk: null, then: null, wait: 2 + random() * 6 });
    }
  }

  private worker(role: 'cook' | 'barman', from: Spot, to: Spot, heading: number): Worker {
    const f = figure(staffLook(this.random, role));
    f.x = (from[0] + to[0]) / 2;
    f.z = (from[1] + to[1]) / 2;
    f.heading = heading;
    f.floor = role === 'barman' ? BAR_BOARD : 0;
    this.figures.push(f);
    return { f, from, to, heading, goal: 0.5, wait: this.random() * 4, mood: this.random() * 9 };
  }

  /** Takes over the latest state of the tables. */
  sync(tables: readonly FloorPlanTable[], alerts?: ReadonlyMap<string, AlertKind>) {
    const first = this.seen.size === 0;
    const known = new Set<string>();
    for (const t of tables) {
      const spot = this.tables.find((x) => x.id === t.id);
      if (!spot) continue;
      known.add(t.id);
      const before = this.seen.get(t.id);
      const taken = t.status === TableStatus.OCCUPIED;
      const party = this.parties.get(t.id);
      if (taken && !party) this.seat(spot, t.capacity, this.still || first || !before);
      if (!taken && party) this.dismiss(t.id);
      // An order was sent: somebody carries something there.
      if (taken && before && t.activeOrderCount > before.orders && this.waiters.length) {
        if (!this.deliveries.includes(t.id)) this.deliveries.push(t.id);
        if (!before.orders) this.owed.add(t.id);
      }
      if (!taken || !t.activeOrderCount) this.forget(t.id);
      const now = this.parties.get(t.id);
      if (now) {
        now.eating = t.activeOrderCount > 0;
        now.call = alerts?.get(t.id) ?? null;
      }
      this.seen.set(t.id, { status: t.status, orders: t.activeOrderCount });
    }
    for (const id of [...this.seen.keys()]) {
      if (known.has(id)) continue;
      this.seen.delete(id);
      this.forget(id);
      this.dismiss(id);
    }
  }

  /** Nobody waits for food there any more. */
  private forget(id: string) {
    this.owed.delete(id);
    this.deliveries = this.deliveries.filter((d) => d !== id);
  }

  /** Has this table ordered, but nothing in front of it yet? */
  awaits(id: string): boolean {
    return this.owed.has(id);
  }

  private seat(t: LifeTable, capacity: number, already: boolean) {
    const random = randomFrom(hashOf(`${t.id}:${Math.floor(this.clock)}`));
    const entrance = already ? null : this.entranceOf(t);
    const way = entrance && this.grid.path(entrance.inside, [t.x, t.z]);
    const seats = takenSeats(t, capacity);
    // One party after the other.
    const wait = entrance ? Math.max(0, entrance.free - this.clock) : 0;
    if (entrance) entrance.free = this.clock + wait + (seats.length + 0.5) * GAP;
    const worn = new Set<string>();
    const guests = seats.map((seat, k): Guest => {
      const look = guestLook(random);
      const f = figure({ ...look, top: unlike(look.top, worn) });
      const g: Guest = { f, seat, table: t.id, state: 'sitting', walk: null, delay: wait + k * GAP, mood: random() * 20 };
      if (entrance && way) {
        const outside = this.outside(entrance);
        [f.x, f.z] = outside;
        f.x += (random() - 0.5) * 0.5;
        f.hidden = true;
        f.grown = 0;
        g.state = 'coming';
        g.walk = new Walk([outside, ...this.aside(way, random), ...this.lastSteps(way, seat)], GUEST_SPEED);
      } else {
        f.x = seat.x;
        f.z = seat.z;
        f.heading = seat.heading;
        settle(f, SITTING, 1);
      }
      this.figures.push(f);
      return g;
    });
    this.parties.set(t.id, { guests, eating: false, call: null });
  }

  /** Everybody walks a little beside the shortest way: a group, not a queue. */
  private aside(way: Spot[], random: () => number): Spot[] {
    const [dx, dz] = [(random() - 0.5) * 0.5, (random() - 0.5) * 0.5];
    return way.map(([x, z]): Spot => (this.grid.free(x + dx, z + dz) ? [x + dx, z + dz] : [x, z]));
  }

  /** From the end of a way to the free spot beside a chair. */
  private lastSteps(way: Spot[], seat: Seat): Spot[] {
    const behind = this.grid.nearest(seat.x - Math.sin(seat.heading) * 0.5, seat.z - Math.cos(seat.heading) * 0.5);
    if (!behind) return [];
    return this.grid.path(way[way.length - 1], behind)?.slice(1) ?? [];
  }

  private dismiss(id: string) {
    const party = this.parties.get(id);
    if (!party) return;
    this.parties.delete(id);
    if (this.still) {
      const gone = new Set(party.guests.map((g) => g.f));
      for (let i = this.figures.length - 1; i >= 0; i--) if (gone.has(this.figures[i])) this.figures.splice(i, 1);
      return;
    }
    const from = party.guests[0]?.f;
    const entrance = this.entranceOf(this.tables.find((t) => t.id === id)!);
    const out = entrance && from && this.grid.path([from.x, from.z], entrance.inside);
    let wait = 0;
    if (entrance && out) {
      // They get up in time to reach the door when nobody else is in it.
      const there = this.clock + out.reduce((d, p, i) => d + (i ? Math.hypot(p[0] - out[i - 1][0], p[1] - out[i - 1][1]) : 0), 0) / GUEST_SPEED;
      wait = Math.max(0, entrance.free - there);
      entrance.free = there + wait + (party.guests.length * GAP) / 2;
    }
    party.guests.forEach((g, i) => {
      if (g.state === 'coming' && g.f.hidden) g.state = 'gone';
      else {
        g.state = 'leaving';
        g.delay = wait + i * 0.5;
        g.walk = entrance && out ? new Walk([[g.f.x, g.f.z], ...this.aside(out, this.random), this.outside(entrance)], GUEST_SPEED) : null;
      }
      this.leaving.push(g);
    });
  }
  private leaving: Guest[] = [];

  update(dt: number) {
    this.clock += dt;
    for (const party of this.parties.values()) for (const g of party.guests) this.moveGuest(g, party, dt);
    if (this.leaving.length) {
      for (const g of this.leaving) this.moveGuest(g, null, dt);
      const gone = new Set(this.leaving.filter((g) => g.state === 'gone').map((g) => g.f));
      if (gone.size) {
        this.leaving = this.leaving.filter((g) => g.state !== 'gone');
        for (let i = this.figures.length - 1; i >= 0; i--) if (gone.has(this.figures[i])) this.figures.splice(i, 1);
      }
    }
    for (const w of this.workers) this.work(w, dt);
    for (const w of this.waiters) this.wait(w, dt);
    for (const f of this.figures) {
      // Everybody blinks in a time of their own.
      const t = (this.clock + f.look.size * 997) % (3.4 + (f.look.size * 31) % 1.6);
      f.blink = Math.max(0, 1 - Math.abs(t - 0.09) / 0.09);
    }
    for (const { f } of [...this.workers, ...this.waiters]) {
      if (this.staffed ? f.grown < 1 : f.grown > 0) f.grown = Math.min(1, Math.max(0, f.grown + (this.staffed ? 3 : -3) * dt));
      f.hidden = f.grown <= 0;
    }
  }

  private moveGuest(g: Guest, party: Party | null, dt: number) {
    const { f } = g;
    if (g.state === 'gone') return;
    if (g.state === 'coming' || g.state === 'leaving') {
      if ((g.delay -= dt) > 0) {
        // Waiting for the friend in front.
        if (g.state === 'leaving') this.sit(g, false, null, dt);
        return;
      }
      f.hidden = false;
      if (g.state === 'coming') f.grown = Math.min(1, f.grown + dt * 3);
      const walking = !!g.walk && !g.walk.step(f, dt);
      const { at, off } = this.indoors(f);
      f.floor = this.pavement ? PAVEMENT * Math.min(1, off / STEP) : 0;
      // When the pavement is taken away, who was leaving goes no further than the door, and who was coming appears there.
      const lost = !this.pavement && off > 0;
      if (lost && g.state === 'coming' && off > STEP) {
        [f.x, f.z] = at;
        f.grown = 0;
      }
      if (walking && !(lost && g.state === 'leaving')) return;
      g.walk = null;
      if (g.state === 'coming') {
        g.state = 'sitting';
        if (party?.guests.every((o) => o.state === 'sitting')) this.tell?.('seated', g.table);
      } else if ((f.grown -= dt * 3) <= 0) {
        g.state = 'gone';
        f.hidden = true;
      }
      return;
    }
    const k = ease(5, dt);
    f.grown = 1;
    f.x += (g.seat.x - f.x) * k;
    f.z += (g.seat.z - f.z) * k;
    turnTo(f, g.seat.heading, k);
    // Only the first guest of a table raises a hand.
    this.sit(g, !!party?.eating && !this.owed.has(g.table), party?.guests[0] === g ? party.call : null, dt);
  }

  private sit(g: Guest, eating: boolean, call: AlertKind | null, dt: number) {
    const t = this.clock + g.mood;
    const pose: Pose = { ...SITTING };
    // Every few seconds something else: who and when depends on the guest alone.
    const beat = 4.2 + (g.mood % 1) * 2;
    const turn = Math.floor(t / beat);
    const at = t / beat - turn;
    const pick = Math.abs(Math.sin(turn * 12.9898 + g.mood * 78.233) * 43758.5453) % 1;
    // To the left, to the right, and twice as often up to whoever looks at the model.
    const look = Math.floor(pick * 97) % 4;
    pose.turn = (look < 2 ? look - 0.5 : this.glance(g.f, 0.75)) + Math.sin(t * 1.3) * 0.06;
    pose.nod = Math.sin(t * 0.9) * 0.04;
    pose.lean = 0.05 + Math.sin(t * 0.6) * 0.02;
    const once = Math.sin(Math.PI * Math.min(1, at * 1.6)) ** 2;
    const reach = () => {
      // Up to the mouth and back.
      for (const j of ['armR', 'spreadR', 'elbowR'] as const) pose[j] = SITTING[j] + (EATING[j] - SITTING[j]) * once;
      pose.nod = 0.06 + once * 0.14;
      pose.turn = (pose.turn ?? 0) * (1 - once);
    };
    if (call) {
      pose.armR = 2.75;
      pose.spreadR = 0.42;
      pose.elbowR = 0.3 + Math.sin(this.clock * 7) * 0.35;
      pose.lean = -0.03;
      pose.nod = -0.08;
    } else if (eating && pick < 0.6) reach();
    else if (pick < 0.3) {
      // Talking with the hands.
      pose.armL = 0.84 + Math.sin(t * 4) * 0.14;
      pose.elbowL = 1.3 + Math.sin(t * 5 + 1) * 0.26;
      pose.armR = 0.76 + Math.sin(t * 3.4) * 0.09;
      pose.elbowR = 1.32 + Math.cos(t * 4.4) * 0.16;
      pose.spreadL = 0.2;
      pose.nod = Math.sin(t * 5.2) * 0.07;
    } else if (pick < 0.45) {
      // A laugh.
      const shake = Math.sin(t * 13) * Math.max(0, 1 - at * 1.7);
      pose.lean = -0.07;
      pose.nod = -0.12 + shake * 0.06;
      pose.tilt = 0.1;
      pose.y = SITTING.y + Math.abs(shake) * 0.012;
    } else if (pick < 0.62) {
      pose.lean = 0.12;
      pose.tilt = Math.sin(turn) * 0.16;
      pose.nod = 0.05 + Math.max(0, Math.sin(t * 4)) * 0.07;
    } else if (pick < 0.75) reach();
    else if (pick < 0.86) {
      // Something on the phone.
      Object.assign(pose, PHONE);
    }
    settle(g.f, pose, ease(6, dt));
  }

  /** A way to stand, half turned to the viewer as long as that is not to show them one's back. */
  private facing(heading: number) {
    const d = wrapped(this.viewer - heading);
    return heading + (Math.abs(d) < 2.2 ? within(d, 0.65) : 0);
  }

  /** How far somebody can turn the head towards the viewer. */
  private glance(f: Figure, most: number) {
    const d = wrapped(this.viewer - f.heading);
    // Those who sit with their back to the viewer do not strain their neck.
    return Math.abs(d) < 2.2 ? within(d, most) : within(Math.PI - Math.abs(d), most * 0.6) * Math.sign(d);
  }

  private work(w: Worker, dt: number) {
    const { f } = w;
    const x = w.from[0] + (w.to[0] - w.from[0]) * w.goal;
    const z = w.from[1] + (w.to[1] - w.from[1]) * w.goal;
    const dx = x - f.x;
    const dz = z - f.z;
    const d = Math.hypot(dx, dz);
    if (d > 0.04) {
      const step = Math.min(d, 0.9 * dt);
      f.x += (dx / d) * step;
      f.z += (dz / d) * step;
      // Behind a counter one steps aside instead of turning one's back on the room.
      const side = wrapped(Math.atan2(dx, dz) - w.heading);
      turnTo(f, w.heading + within(side, 0.5), ease(8, dt));
      w.mood += step * PACE;
      stride(f, w.mood, ease(14, dt));
      return;
    }
    turnTo(f, this.facing(w.heading), ease(6, dt));
    const t = this.clock * 5 + w.mood;
    settle(f, {
      armL: BUSY.arm + Math.sin(t) * 0.1, armR: BUSY.arm - Math.sin(t * 1.1) * 0.14, spreadL: BUSY.spread, spreadR: BUSY.spread,
      elbowL: BUSY.elbow, elbowR: BUSY.elbow + Math.cos(t * 1.1) * 0.16, lean: 0.06, nod: 0.08, turn: this.glance(f, 0.5) * 0.6 + Math.sin(t * 0.11) * 0.35, twist: Math.sin(t * 0.55) * 0.06,
    }, ease(8, dt));
    if ((w.wait -= dt) < 0) {
      w.wait = 3 + this.random() * 6;
      w.goal = this.random();
    }
  }

  private wait(w: Waiter, dt: number) {
    const { f } = w;
    if (w.walk) {
      if (!w.walk.step(f, dt)) return;
      w.walk = null;
      const then = w.then;
      w.then = null;
      then?.();
      return;
    }
    const looking = this.glance(f, 0.6) * 0.6 + Math.sin(this.clock * 0.5 + w.home.at[0]) * 0.4;
    settle(f, f.tray ? { ...CARRYING, turn: looking } : { ...WAITING, turn: looking, tilt: looking * 0.12, twist: Math.sin(this.clock * 0.7) * 0.05 }, ease(6, dt));
    if (w.then) {
      // Standing at a table.
      if ((w.wait -= dt) > 0) return;
      const then = w.then;
      w.then = null;
      then();
      return;
    }
    turnTo(f, this.facing(w.home.heading), ease(4, dt));
    w.wait -= dt;
    if (this.deliveries.length) {
      this.carry(w, this.deliveries.shift()!, true);
    } else if (w.wait < 0) {
      w.wait = 7 + this.random() * 12;
      const taken = [...this.parties.keys()];
      if (taken.length) this.carry(w, taken[Math.floor(this.random() * taken.length)], this.random() < 0.5);
    }
  }

  /** Where to stand at a table: between its chairs, not on one of them. */
  private beside(t: LifeTable): Spot {
    let best: Spot = [t.x, t.z];
    let most = -Infinity;
    for (let r = 0.6; r < 2.5; r += 0.15) {
      for (let a = 0; a < 2 * Math.PI; a += Math.PI / 12) {
        const x = t.x + Math.cos(a) * r;
        const z = t.z + Math.sin(a) * r;
        if (!this.grid.free(x, z)) continue;
        const room = Math.min(0.55, ...t.seats.map((s) => Math.hypot(s.x - x, s.z - z)));
        if (room - r * 0.15 <= most) continue;
        most = room - r * 0.15;
        best = [x, z];
      }
    }
    return best;
  }

  /** Picks something up, brings it to a table and comes back. */
  private carry(w: Waiter, tableId: string, full: boolean) {
    const t = this.tables.find((x) => x.id === tableId);
    if (!t) return;
    const served = () => {
      if (full && this.owed.delete(tableId)) this.tell?.('served', tableId);
    };
    const go = (to: Spot, then: () => void) => {
      const way = this.grid.path([w.f.x, w.f.z], to);
      if (!way) {
        w.f.tray = false;
        served();
        return;
      }
      w.walk = new Walk([[w.f.x, w.f.z], ...way], 1.35);
      w.then = then;
    };
    const goHome = () => {
      w.f.tray = false;
      go(w.home.at, () => undefined);
    };
    const bring = () => {
      w.f.tray = full;
      go(this.beside(t), () => {
        served();
        w.wait = 2.2;
        turnTo(w.f, Math.atan2(t.x - w.f.x, t.z - w.f.z), 1);
        w.then = goHome;
      });
    };
    const pickup = this.pickups[Math.floor(this.random() * this.pickups.length)];
    if (full && pickup) go(pickup, bring);
    else bring();
  }
}
