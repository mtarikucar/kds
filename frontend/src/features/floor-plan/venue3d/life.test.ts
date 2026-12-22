import { describe, expect, it } from 'vitest';
import { FloorElementType, FloorZoneKind, TableShape, TableStatus, type FloorElement, type FloorPlanTable, type FloorZone } from '../../../types';
import type { AlertKind } from '../venueAlerts';
import { doorwayInto, placeZones } from './building';
import { ZoneLife, counterFrame, takenSeats, type Figure, type LifeTable, type Seat } from './life';

let seq = 0;
const el = (type: FloorElementType, x: number, y: number, width: number, height: number, rotation = 0): FloorElement => ({
  id: String(++seq), zoneId: 'z', type, x, y, width, height, rotation, zIndex: 0,
});
const { WALL, DOOR, BAR, KITCHEN, STAIRS } = FloorElementType;
/** 10 by 8 metres, one door in the middle of the front. */
const room = [el(WALL, 0, 0, 1000, 15), el(WALL, 0, 785, 1000, 15), el(WALL, 0, 0, 15, 800), el(WALL, 985, 0, 15, 800), el(DOOR, 430, 785, 140, 15)];

const table = (id: string, x: number, y: number, p: Partial<FloorPlanTable> = {}): FloorPlanTable => ({
  id, number: id, capacity: 4, status: TableStatus.AVAILABLE, shape: TableShape.SQUARE, posX: x * 100 - 45, posY: y * 100 - 45,
  width: 90, height: 90, rotation: 0, activeOrderCount: 0, ...p,
} as FloorPlanTable);
const zone = (tables: FloorPlanTable[], p: Partial<FloorZone> = {}): FloorZone => ({
  id: 'z', name: 'Salon', sortOrder: 0, kind: FloorZoneKind.INDOOR, canvasWidth: 1000, canvasHeight: 800, gridSize: 20,
  backgroundOpacity: 1, unitsPerMeter: 100, level: 0, wallHeight: 3, elements: room, tables, ...p,
});
/** Four chairs round a table, looking at it. */
const chairs = (x: number, z: number): Seat[] =>
  [0, 1, 2, 3].map((k) => {
    const a = (k * Math.PI) / 2;
    return { x: x + Math.sin(a) * 0.7, z: z + Math.cos(a) * 0.7, heading: a + Math.PI };
  });
const seated = (z: FloorZone): LifeTable[] =>
  z.tables.map((t) => {
    const x = (t.posX + t.width / 2) / 100;
    const y = (t.posY + t.height / 2) / 100;
    return { id: t.id, x, z: y, seats: chairs(x, y) };
  });
const start = (z: FloorZone, still = false, doorway: [number, number] | null = null) => {
  const life = new ZoneLife(z, seated(z), still, doorway);
  life.sync(z.tables);
  return life;
};
const run = (life: ZoneLife, seconds: number, each?: () => void) => {
  for (let i = 0; i < seconds * 30; i++) {
    life.update(1 / 30);
    each?.();
  }
};
const guests = (life: ZoneLife) => life.figures.filter((f) => !f.look.apron);
const staff = (life: ZoneLife) => life.figures.filter((f) => f.look.apron);
const sits = (f: Figure) => f.y < -0.3 && f.hipL > 1.3 && f.hipR > 1.3;
const taken = (t: FloorPlanTable, orders = 0) => ({ ...t, status: TableStatus.OCCUPIED, activeOrderCount: orders });

describe('takenSeats', () => {
  it('fills at least half of the chairs, each once, and the same ones every time', () => {
    for (const id of ['a', 'b', 'c', 'd', 'e', 'f']) {
      for (const n of [1, 2, 4, 10]) {
        const seats = Array.from({ length: n }, (_, i) => ({ x: i, z: 0, heading: 0 }));
        const party = takenSeats({ id, seats }, n);
        expect(party.length).toBeGreaterThanOrEqual(Math.ceil(n / 2));
        expect(new Set(party).size).toBe(party.length);
        expect(takenSeats({ id, seats }, n)).toEqual(party);
      }
    }
  });

  it('copes with a table without chairs, or with more places than chairs', () => {
    expect(takenSeats({ id: 'a', seats: [] }, 4)).toEqual([]);
    expect(takenSeats({ id: 'a', seats: [{ x: 0, z: 0, heading: 0 }] }, 12)).toHaveLength(1);
  });
});

describe('counterFrame', () => {
  it('turns the working side of a counter to the wall, whichever wall it stands at', () => {
    const z = zone([]);
    const side = (e: FloorElement) => {
      const f = counterFrame(e, z);
      return [Math.round(f.nx * f.guest), Math.round(f.nz * f.guest)].map((n) => n + 0);
    };
    expect(side(el(BAR, 300, 60, 400, 70))).toEqual([0, 1]);
    expect(side(el(BAR, 300, 670, 400, 70))).toEqual([0, -1]);
    expect(side(el(BAR, 60, 200, 70, 400))).toEqual([1, 0]);
    expect(side(el(BAR, 870, 200, 70, 400))).toEqual([-1, 0]);
  });
});

describe('ZoneLife', () => {
  it('shows the guests of occupied tables on their chairs from the first moment', () => {
    const life = start(zone([taken(table('1', 3, 3)), table('2', 7, 3)]));
    const there = guests(life);
    expect(there.length).toBeGreaterThanOrEqual(2);
    for (const f of there) {
      expect(sits(f)).toBe(true);
      expect(chairs(3, 3).some((c) => Math.hypot(c.x - f.x, c.z - f.z) < 0.01)).toBe(true);
    }
  });

  it('lets new guests in through the door, round a wall and the furniture to their chairs', () => {
    // A partition of six metres stands between the door and the table.
    const z = zone([table('1', 3, 1.6), table('2', 5.7, 5)], { elements: [...room, el(WALL, 15, 300, 600, 15)] });
    const life = start(z);
    expect(guests(life)).toHaveLength(0);
    life.sync([taken(z.tables[0]), z.tables[1]]);
    const party = guests(life);
    expect(party.length).toBeGreaterThanOrEqual(2);
    // Outside, on the pavement in front of the door.
    for (const f of party) expect([f.hidden, f.z > 8]).toEqual([true, true]);

    let crossed = 0;
    run(life, 18, () => {
      for (const f of party) {
        if (f.hidden) continue;
        if (Math.abs(f.z - 7.92) < 0.1 && Math.abs(f.x - 5) > 0.7) crossed++;
        if (Math.abs(f.z - 3.07) < 0.1 && f.x < 6.15) crossed++;
        if (Math.abs(f.x - 5.7) < 0.45 && Math.abs(f.z - 5) < 0.45) crossed++;
      }
    });
    expect(crossed).toBe(0);
    for (const f of party) {
      expect(sits(f)).toBe(true);
      expect(f.grown).toBe(1);
      expect(chairs(3, 1.6).some((c) => Math.hypot(c.x - f.x, c.z - f.z) < 0.02)).toBe(true);
    }
  });

  it('sees them out when the table is freed, and forgets them', () => {
    const z = zone([taken(table('1', 3, 3))]);
    const life = start(z);
    const n = guests(life).length;
    life.sync([table('1', 3, 3)]);
    run(life, 1.5);
    expect(guests(life)).toHaveLength(n);
    expect(guests(life).some((f) => !sits(f))).toBe(true);
    run(life, 14);
    expect(guests(life)).toHaveLength(0);
  });

  it('sends away the guests of a table that was taken off the plan', () => {
    const life = start(zone([taken(table('1', 3, 3))]));
    life.sync([]);
    run(life, 15);
    expect(guests(life)).toHaveLength(0);
  });

  it('has one guest raise a hand while the table is calling', () => {
    const z = zone([taken(table('1', 3, 3))]);
    const life = start(z);
    const up = () => guests(life).filter((f) => f.armR > 2).length;
    life.sync(z.tables, new Map<string, AlertKind>([['1', 'waiter']]));
    run(life, 2);
    expect(up()).toBe(1);
    life.sync(z.tables, new Map());
    run(life, 2);
    expect(up()).toBe(0);
  });

  it('puts cooks behind the pass and a barman behind the bar, and keeps them there', () => {
    const z = zone([table('1', 3, 5)], { elements: [...room, el(BAR, 60, 175, 400, 70), el(KITCHEN, 560, 15, 420, 235)] });
    const life = start(z);
    const cooks = staff(life).filter((f) => f.look.hat);
    const barman = staff(life).filter((f) => !f.look.hat && f.z < 1.75);
    expect([cooks.length, barman.length]).toEqual([2, 1]);
    run(life, 40, () => {
      for (const f of cooks) expect(f.x > 5.6 && f.x < 9.8 && f.z > 0.15 && f.z < 2.5).toBe(true);
      for (const f of barman) expect(f.x > 0.6 && f.x < 4.6 && f.z > 0.15 && f.z < 1.75).toBe(true);
    });
  });

  it('carries a tray to the table that has just ordered, and stands between its chairs', () => {
    const elements = [...room, el(KITCHEN, 560, 15, 420, 235)];
    const z = zone([taken(table('1', 2.5, 5)), table('2', 7, 5)], { elements });
    const life = start(z);
    life.sync([taken(table('1', 2.5, 5), 1), z.tables[1]]);
    let closest = Infinity;
    let onChair = Infinity;
    run(life, 14, () => {
      for (const f of staff(life)) {
        if (!f.tray) continue;
        const d = Math.hypot(f.x - 2.5, f.z - 5);
        if (d >= closest) continue;
        closest = d;
        onChair = Math.min(...chairs(2.5, 5).map((c) => Math.hypot(c.x - f.x, c.z - f.z)));
      }
    });
    expect(closest).toBeLessThan(1.3);
    expect(onChair).toBeGreaterThan(0.4);
  });

  it('only seats guests in a still picture: no staff, nobody on the way', () => {
    const z = zone([taken(table('1', 3, 3)), table('2', 7, 3)]);
    const life = start(z, true);
    expect(staff(life)).toHaveLength(0);
    life.sync([table('1', 3, 3), taken(z.tables[1])]);
    expect(guests(life).every((f) => sits(f) && !f.hidden && f.x > 5)).toBe(true);
  });

  it('comes up the stairs on an upper floor', () => {
    const z = zone([table('1', 7, 5)], { level: 1, elements: [...room, el(STAIRS, 15, 300, 110, 320)] });
    const life = start(z);
    life.sync([taken(z.tables[0])]);
    for (const f of guests(life)) expect(f.x < 1.6 && f.z > 2.5 && f.z < 6.7).toBe(true);
  });

  it('steps out onto a terrace through the door of the hall beside it, never out of the air', () => {
    const hall = zone([], { id: 'hall', level: 1, elements: [...room.slice(0, 4), el(DOOR, 985, 330, 15, 140)] });
    const terrace = zone([table('1', 3, 6)], { id: 'terrace', level: 1, kind: FloorZoneKind.OUTDOOR, elements: [] });
    const placed = placeZones([hall, terrace]);
    const doorway = doorwayInto(placed[1], placed);
    expect(doorway?.map((n) => Math.round(n * 10) / 10)).toEqual([-0.1, 4]);
    expect(doorwayInto(placed[0], placed)).toBeNull();

    const life = start(terrace, false, doorway);
    life.sync([taken(terrace.tables[0])]);
    run(life, 12, () => {
      for (const f of guests(life)) if (!f.hidden) expect(f.x > -1 && f.x < 10 && f.z > 0 && f.z < 8).toBe(true);
    });
    expect(guests(life).every(sits)).toBe(true);

    // Nobody knows how one gets there: the guests are simply seated.
    const lonely = start(terrace);
    lonely.sync([taken(terrace.tables[0])]);
    expect(guests(lonely).length).toBeGreaterThan(0);
    expect(guests(lonely).every((f) => !f.hidden && sits(f))).toBe(true);
    lonely.sync([terrace.tables[0]]);
    run(lonely, 3);
    expect(guests(lonely)).toHaveLength(0);
  });

  it('never needs more figures than it asked for, however quickly tables turn', () => {
    const z = zone([table('1', 3, 3), table('2', 7, 3), table('3', 5, 5.5)]);
    const life = start(z);
    for (let i = 0; i < 12; i++) {
      life.sync(z.tables.map((t) => (i % 2 ? t : taken(t))));
      run(life, 6);
      expect(life.figures.length).toBeLessThanOrEqual(life.capacity);
    }
  });
});
