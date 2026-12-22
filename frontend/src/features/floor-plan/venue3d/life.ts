import { FloorElementType, TableStatus, type FloorElement, type FloorPlanTable, type FloorZone } from '../../../types';
import { hashOf, randomFrom } from '../surfacePaint';
import type { AlertKind } from '../venueAlerts';
import { buildWalls, elementCenter, upm } from './building';
import { NavGrid, type Spot } from './nav';

/**
 * The people of one zone. Guests follow the real tables: they walk in when a
 * table is opened, sit while it is occupied, eat once it has an open order,
 * raise a hand while they are calling and leave when it is freed. Staff are
 * company for the picture: nothing in the system knows where a waiter stands.
 *
 * Pure logic, no three.js; positions are metres in the zone.
 */

export interface Look {
  top: string;
  bottom: string;
  skin: string;
  hair: string;
  /** 0 short, 1 long, 2 bun. */
  hairStyle: 0 | 1 | 2;
  shortSleeves: boolean;
  hat: boolean;
  apron: boolean;
  size: number;
}

export interface Figure {
  look: Look;
  x: number;
  y: number;
  z: number;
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
  lean: number;
  turn: number;
  nod: number;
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

const TOPS = ['#0f8b8d', '#f0a43a', '#c2185b', '#fbf4ea', '#5b7fb0', '#e5542a', '#6c9a58', '#7b2d5b', '#e9c46a', '#3c4a78', '#d98f8f', '#2f6f62'];
const BOTTOMS = ['#2b3350', '#3a2a35', '#5a4a3c', '#27313a', '#7a6a58', '#41506b'];
const SKINS = ['#f0c4a0', '#d9a078', '#b87a52', '#f3cfb0', '#e6b48e'];
const HAIRS = ['#2c1a18', '#5b3320', '#8a5a33', '#1d1418', '#c9b8ae', '#3a2418'];

export function guestLook(random: () => number): Look {
  const pick = <T,>(list: T[]) => list[Math.floor(random() * list.length)];
  const style = random();
  return {
    top: pick(TOPS),
    bottom: pick(BOTTOMS),
    skin: pick(SKINS),
    hair: pick(HAIRS),
    hairStyle: style < 0.5 ? 0 : style < 0.82 ? 1 : 2,
    shortSleeves: random() < 0.4,
    hat: false,
    apron: false,
    size: 0.94 + random() * 0.1,
  };
}

const staffLook = (random: () => number, role: 'waiter' | 'cook' | 'barman'): Look => ({
  ...guestLook(random),
  top: role === 'barman' ? '#7b2d5b' : '#fbf4ea',
  bottom: '#2b2230',
  hat: role === 'cook',
  apron: true,
  shortSleeves: role === 'cook',
});

export const figure = (look: Look): Figure => ({
  look, x: 0, y: 0, z: 0, heading: 0, hidden: false, grown: 1, tray: false,
  hipL: 0, hipR: 0, kneeL: 0, kneeR: 0, armL: 0.05, armR: 0.05, elbowL: 0.15, elbowR: 0.15, lean: 0, turn: 0, nod: 0,
});

const JOINTS = ['hipL', 'hipR', 'kneeL', 'kneeR', 'armL', 'armR', 'elbowL', 'elbowR', 'lean', 'turn', 'nod', 'y'] as const;
type Pose = Partial<Record<(typeof JOINTS)[number], number>>;
const REST: Required<Pose> = {
  hipL: 0, hipR: 0, kneeL: 0, kneeR: 0, armL: 0.05, armR: 0.05, elbowL: 0.15, elbowR: 0.15, lean: 0, turn: 0, nod: 0, y: 0,
};
/** Drop of the body that puts it on a chair 48 cm high. */
const SITTING: Pose = { hipL: 1.5, hipR: 1.5, kneeL: 1.5, kneeR: 1.5, armL: 0.55, armR: 0.55, elbowL: 1.05, elbowR: 1.05, lean: 0.04, y: -0.37 };

/** Eases every joint towards a pose. */
export function settle(f: Figure, pose: Pose, k: number) {
  for (const j of JOINTS) f[j] += ((pose[j] ?? REST[j]) - f[j]) * k;
}

/** Legs and arms of someone walking; `phase` grows with the distance covered. */
export function stride(f: Figure, phase: number, k: number) {
  const s = Math.sin(phase);
  const c = Math.cos(phase);
  settle(f, {
    hipL: s * 0.52,
    hipR: -s * 0.52,
    kneeL: 0.12 + Math.max(0, c) * 0.75,
    kneeR: 0.12 + Math.max(0, -c) * 0.75,
    armL: -s * 0.4,
    armR: f.tray ? 0.55 : s * 0.4,
    elbowL: 0.35,
    elbowR: f.tray ? 1.35 : 0.35,
    lean: 0.05,
    y: Math.abs(c) * 0.025 - 0.02,
  }, k);
}

const turnTo = (f: Figure, heading: number, k: number) => {
  const d = ((((heading - f.heading + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI;
  f.heading += d * k;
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
    this.phase += left * 4.4;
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

/** Cook or barman: moves along a line behind the counter and works there. */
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

/** The way into a zone. Without one, guests are simply there. */
interface Entrance {
  outside: Spot;
  /** One step past the door. */
  inside: Spot;
}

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

export class ZoneLife {
  readonly figures: Figure[] = [];
  private grid: NavGrid;
  private parties = new Map<string, Party>();
  private waiters: Waiter[] = [];
  private workers: Worker[] = [];
  private entrance: Entrance | null;
  /** Where food and drinks are picked up. */
  private pickups: Spot[] = [];
  private deliveries: string[] = [];
  private seen = new Map<string, { status: TableStatus; orders: number }>();
  private random: () => number;
  private clock = 0;

  /**
   * `doorway`: where the room next door opens onto this zone. A `still` zone
   * only shows seated guests: no staff, nobody walking.
   */
  constructor(private zone: FloorZone, private tables: LifeTable[], private still = false, doorway: Spot | null = null) {
    this.random = randomFrom(hashOf(zone.id));
    const s = upm(zone);
    const width = zone.canvasWidth / s;
    const depth = zone.canvasHeight / s;
    const grid = (this.grid = new NavGrid(width, depth));

    for (const w of buildWalls(zone)) {
      for (const b of w.solids) {
        if (b.z0 > 1.9) continue; // above a doorway
        grid.block(w.cx + Math.cos(w.angle) * b.center, w.cy + Math.sin(w.angle) * b.center, b.length, w.thickness, w.angle, 0.16);
      }
    }
    for (const e of zone.elements) {
      if (![FloorElementType.BAR, FloorElementType.KITCHEN, FloorElementType.PLANT, FloorElementType.COLUMN,
        FloorElementType.ELEVATOR, FloorElementType.STAIRS, FloorElementType.RECT].includes(e.type)) continue;
      const c = elementCenter(e);
      // Bar stools stand in front of the counter.
      const margin = e.type === FloorElementType.BAR ? 0.45 : 0.2;
      grid.block(c.x / s, c.y / s, e.width / s, e.height / s, (e.rotation * Math.PI) / 180, margin);
    }
    for (const t of zone.tables) {
      const c = elementCenter({ x: t.posX, y: t.posY, width: t.width, height: t.height, rotation: t.rotation });
      grid.block(c.x / s, c.y / s, t.width / s, t.height / s, (t.rotation * Math.PI) / 180, 0.4);
    }

    this.entrance = this.findEntrance(width, depth, s, doorway);
    if (!still) this.hireStaff(width, depth);
  }

  private findEntrance(width: number, depth: number, s: number, doorway: Spot | null): Entrance | null {
    const at = (x: number, z: number, nx: number, nz: number, out: number) => {
      this.grid.clear(x + nx * 0.35, z + nz * 0.35, 0.45);
      return { inside: [x + nx * 0.7, z + nz * 0.7] as Spot, outside: [x - nx * out, z - nz * out] as Spot };
    };
    const { zone } = this;
    const stairs = zone.elements.find((e) => e.type === FloorElementType.STAIRS);
    if (stairs && zone.level !== 0) {
      const f = counterFrame(stairs, zone);
      // Along the flight: the free end is the one further from the wall.
      const ax = Math.cos(f.angle);
      const az = Math.sin(f.angle);
      const ends = [1, -1].map((k): Spot => [f.x + ax * k * (f.length / 2 + 0.3), f.z + az * k * (f.length / 2 + 0.3)]);
      const room = (p: Spot) => Math.min(p[0], width - p[0], p[1], depth - p[1]);
      const [end] = ends.sort((a, b) => room(b) - room(a));
      return { inside: end, outside: [f.x, f.z] };
    }
    const doors = zone.elements
      .filter((e) => e.type === FloorElementType.DOOR)
      .map((e) => {
        const f = counterFrame(e, zone);
        const edge = Math.min(f.x, width - f.x, f.z, depth - f.z);
        // The front of the plan is the street side.
        return { ...f, rank: edge - f.z / Math.max(1, depth) - e.width / s / 10 };
      })
      .sort((a, b) => a.rank - b.rank);
    if (doors.length) {
      const d = doors[0];
      return at(d.x, d.z, d.nx * d.guest, d.nz * d.guest, 2.4);
    }
    if (doorway) {
      const x = Math.min(width, Math.max(0, doorway[0]));
      const z = Math.min(depth, Math.max(0, doorway[1]));
      const [[, nx, nz]] = [[x, 1, 0], [width - x, -1, 0], [z, 0, 1], [depth - z, 0, -1]].sort((a, b) => a[0] - b[0]);
      return at(x, z, nx, nz, 0.6);
    }
    // From the street; upstairs there is only air out there.
    return zone.level === 0 ? at(width / 2, depth, 0, -1, 2.4) : null;
  }

  private hireStaff(width: number, depth: number) {
    const { zone, random } = this;
    const homes: { at: Spot; heading: number }[] = [];
    for (const e of zone.elements) {
      if (e.type !== FloorElementType.BAR && e.type !== FloorElementType.KITCHEN) continue;
      const f = counterFrame(e, zone);
      const along = (k: number, out: number): Spot => [
        f.x + Math.cos(f.angle) * k + f.nx * out,
        f.z + Math.sin(f.angle) * k + f.nz * out,
      ];
      const toRoom = Math.atan2(f.nx * f.guest, f.nz * f.guest);
      if (e.type === FloorElementType.BAR) {
        const out = -f.guest * (f.depth / 2 + 0.32);
        const [bx, bz] = along(0, out);
        const reach = Math.max(0, f.length / 2 - 0.5);
        if (bx > 0.25 && bz > 0.25 && bx < width - 0.25 && bz < depth - 0.25) {
          this.workers.push(this.worker('barman', along(-reach, out), along(reach, out), toRoom));
        }
      } else {
        const w = e.width / upm(zone);
        const d = e.height / upm(zone);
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
    if (!homes.length) {
      const near = this.grid.nearest(...(this.entrance?.inside ?? [width / 2, depth / 2]));
      if (near) homes.push({ at: near, heading: Math.atan2(width / 2 - near[0], depth / 2 - near[1]) });
    }
    if (!this.tables.length || !homes.length) return;
    const count = Math.min(3, Math.ceil(this.tables.length / 8), homes.length + 1);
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
      if (before && t.activeOrderCount > before.orders && !this.deliveries.includes(t.id)) this.deliveries.push(t.id);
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
      this.dismiss(id);
    }
  }

  private seat(t: LifeTable, capacity: number, already: boolean) {
    const random = randomFrom(hashOf(`${t.id}:${Math.floor(this.clock)}`));
    const { entrance } = this;
    const way = already || !entrance ? null : this.grid.path(entrance.inside, [t.x, t.z]);
    const guests = takenSeats(t, capacity).map((seat, k): Guest => {
      const f = figure(guestLook(random));
      const g: Guest = { f, seat, table: t.id, state: 'sitting', walk: null, delay: k * 0.7, mood: random() * 20 };
      if (entrance && way) {
        [f.x, f.z] = entrance.outside;
        f.x += (random() - 0.5) * 0.5;
        f.hidden = true;
        f.grown = 0;
        g.state = 'coming';
        g.walk = new Walk([entrance.outside, ...way, ...this.lastSteps(way, seat)], 1.35);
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
    const { entrance } = this;
    const out = entrance && this.grid.path([party.guests[0]?.f.x ?? 0, party.guests[0]?.f.z ?? 0], entrance.inside);
    party.guests.forEach((g, i) => {
      if (g.state === 'coming' && g.f.hidden) g.state = 'gone';
      else {
        g.state = 'leaving';
        g.delay = i * 0.5;
        g.walk = entrance && out ? new Walk([[g.f.x, g.f.z], ...out, entrance.outside], 1.35) : null;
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
      if (g.walk && !g.walk.step(f, dt)) return;
      g.walk = null;
      if (g.state === 'coming') g.state = 'sitting';
      else if ((f.grown -= dt * 3) <= 0) {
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
    this.sit(g, !!party?.eating, party?.guests[0] === g ? party.call : null, dt);
  }

  private sit(g: Guest, eating: boolean, call: AlertKind | null, dt: number) {
    const t = this.clock + g.mood;
    const pose: Pose = { ...SITTING };
    pose.turn = Math.sin(t * 0.45) * 0.45 + Math.sin(t * 1.3) * 0.08;
    pose.nod = Math.sin(t * 0.9) * 0.06;
    pose.lean = 0.05 + Math.sin(t * 0.6) * 0.025;
    if (call) {
      pose.armR = 2.85;
      pose.elbowR = 0.25 + Math.sin(this.clock * 7) * 0.35;
      pose.lean = -0.02;
    } else if (eating) {
      // A bite every few seconds.
      const bite = Math.max(0, Math.sin(t * 1.25 + g.mood)) ** 3;
      pose.armR = 0.6 + bite * 0.25;
      pose.elbowR = 1.05 + bite * 1.15;
      pose.nod += bite * 0.16;
    } else {
      // Talking with the hands.
      const talk = Math.max(0, Math.sin(t * 0.37)) ** 2;
      pose.armL = 0.55 + talk * Math.sin(t * 4) * 0.12;
      pose.elbowL = 1.05 + talk * (0.4 + Math.sin(t * 5) * 0.25);
    }
    settle(g.f, pose, ease(7, dt));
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
      turnTo(f, Math.atan2(dx, dz), ease(8, dt));
      w.mood += step * 5;
      stride(f, w.mood, ease(14, dt));
      return;
    }
    turnTo(f, w.heading, ease(6, dt));
    const t = this.clock * 5 + w.mood;
    settle(f, {
      armL: 0.75 + Math.sin(t) * 0.12, armR: 0.75 - Math.sin(t * 1.1) * 0.16,
      elbowL: 0.85, elbowR: 0.95 + Math.cos(t * 1.1) * 0.18, lean: 0.12, nod: 0.28, turn: Math.sin(t * 0.11) * 0.3,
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
    const looking = Math.sin(this.clock * 0.5 + w.home.at[0]) * 0.5;
    settle(f, f.tray ? { armR: 0.55, elbowR: 1.35, turn: looking } : { armL: 0.25, armR: 0.25, elbowL: 0.9, elbowR: 0.9, turn: looking }, ease(6, dt));
    if (w.then) {
      // Standing at a table.
      if ((w.wait -= dt) > 0) return;
      const then = w.then;
      w.then = null;
      then();
      return;
    }
    turnTo(f, w.home.heading, ease(4, dt));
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
    const go = (to: Spot, then: () => void) => {
      const way = this.grid.path([w.f.x, w.f.z], to);
      if (!way) {
        w.f.tray = false;
        return;
      }
      w.walk = new Walk([[w.f.x, w.f.z], ...way], 1.5);
      w.then = then;
    };
    const goHome = () => {
      w.f.tray = false;
      go(w.home.at, () => undefined);
    };
    const bring = () => {
      w.f.tray = full;
      go(this.beside(t), () => {
        w.wait = 2.2;
        turnTo(w.f, Math.atan2(t.x - w.f.x, t.z - w.f.z), 1);
        w.then = goHome;
      });
    };
    const pickup = this.pickups[Math.floor(this.random() * this.pickups.length)];
    if (full && pickup) go(pickup, bring);
    else bring();
  }

  /** Most figures this zone can ever hold at once. */
  get capacity(): number {
    return 2 * this.tables.reduce((n, t) => n + t.seats.length, 0) + this.waiters.length + this.workers.length;
  }
}
