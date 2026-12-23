import { describe, expect, it } from 'vitest';
import { FloorElementType, FloorZoneKind, TableShape, TableStatus, type FloorElement, type FloorPlanTable, type FloorZone } from '../../../types';
import type { AlertKind } from '../venueAlerts';
import { PAVEMENT, StoreyLife, counterFrame, takenSeats, type Figure, type LifeRoom, type LifeTable, type Seat } from './life';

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
const seated = (z: FloorZone, dx: number): LifeTable[] =>
  z.tables.map((t) => {
    const x = dx + (t.posX + t.width / 2) / 100;
    const y = (t.posY + t.height / 2) / 100;
    return { id: t.id, x, z: y, seats: chairs(x, y) };
  });
/** Rooms side by side, from the left. */
const row = (...zones: FloorZone[]): LifeRoom[] => zones.map((z, i) => ({ zone: z, x: i * 10, z: 0, tables: seated(z, i * 10) }));
const start = (z: FloorZone | FloorZone[], still = false) => {
  const zones = [z].flat();
  const life = new StoreyLife(row(...zones), still);
  life.sync(zones.flatMap((o) => o.tables));
  return life;
};
const run = (life: StoreyLife, seconds: number, each?: () => void) => {
  for (let i = 0; i < seconds * 30; i++) {
    life.update(1 / 30);
    each?.();
  }
};
const guests = (life: StoreyLife) => life.figures.filter((f) => !f.look.apron);
const staff = (life: StoreyLife) => life.figures.filter((f) => f.look.apron);
const sits = (f: Figure) => f.hipL > 1.1 && f.hipR > 1.1;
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

describe('StoreyLife', () => {
  it('shows the guests of occupied tables on their chairs from the first moment', () => {
    const life = start(zone([taken(table('1', 3, 3)), table('2', 7, 3)]));
    const there = guests(life);
    expect(there.length).toBeGreaterThanOrEqual(2);
    for (const f of there) {
      expect(sits(f)).toBe(true);
      expect(chairs(3, 3).some((c) => Math.hypot(c.x - f.x, c.z - f.z) < 0.01)).toBe(true);
    }
  });

  it('dresses nobody like somebody else at the same table', () => {
    for (let id = 1; id <= 40; id++) {
      const tops = guests(start(zone([taken(table(`${id}`, 3, 3))]))).map((f) => f.look.top);
      expect(new Set(tops).size).toBe(tops.length);
    }
  });

  it('lets new guests in through the door, round a wall and the furniture to their chairs', () => {
    // A partition of six metres stands between the door and the table.
    const z = zone([table('1', 3, 1.6), table('2', 5.7, 5)], { elements: [...room, el(WALL, 15, 300, 600, 15)] });
    const life = start(z);
    life.pavement = true;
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
        if (f.z < 8 || f.z > 8.3) expect(f.floor).toBeCloseTo(f.z < 8 ? 0 : PAVEMENT);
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

  it('lets nobody step off a model that stands without a street, not even when it goes while somebody is on it', () => {
    const z = zone([table('1', 3, 5)]);
    const life = start(z);
    const watch = () => {
      for (const f of guests(life)) if (!f.hidden) expect(f.z).toBeLessThan(8.26);
    };
    /** Until somebody is on the pavement, which is then taken away. */
    const surprise = () => {
      let outside = 0;
      for (let i = 0; i < 12 * 30 && !outside; i++) {
        life.update(1 / 30);
        outside = guests(life).filter((f) => !f.hidden && f.z > 8.4).length;
      }
      expect(outside).toBeGreaterThan(0);
      life.pavement = false;
    };
    life.sync([taken(z.tables[0])]);
    run(life, 12, watch);
    expect(guests(life).length).toBeGreaterThanOrEqual(2);
    for (const f of guests(life)) expect(sits(f)).toBe(true);
    life.sync(z.tables);
    run(life, 12, watch);
    expect(guests(life)).toHaveLength(0);

    life.pavement = true;
    life.sync([taken(z.tables[0])]);
    surprise();
    run(life, 12, watch);
    expect(guests(life).length).toBeGreaterThanOrEqual(2);
    for (const f of guests(life)) expect(sits(f)).toBe(true);
    life.pavement = true;
    life.sync(z.tables);
    surprise();
    run(life, 0.5);
    expect(guests(life).filter((f) => f.z > 8.26)).toHaveLength(0);
    run(life, 12, watch);
    expect(guests(life)).toHaveLength(0);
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

  describe('with a terrace beside the hall', () => {
    const hall = (p: Partial<FloorZone> = {}, extra: FloorElement[] = []) =>
      zone([table('1', 3, 3)], { id: 'hall', elements: [...room.slice(0, 4), el(DOOR, 985, 330, 15, 140), ...extra], ...p });
    const terrace = (p: Partial<FloorZone> = {}) => zone([table('2', 5, 6)], { id: 'terrace', kind: FloorZoneKind.OUTDOOR, elements: [], ...p });
    /** Counts everybody who is in the wall between the two, away from its door. */
    const throughWall = (life: StoreyLife) => life.figures.filter((f) => !f.hidden && Math.abs(f.x - 9.92) < 0.1 && Math.abs(f.z - 4) > 0.7).length;

    it('leads its guests up the stairs, across the hall and out through the door', () => {
      const rooms = [hall({ level: 1 }, [el(STAIRS, 15, 300, 110, 320)]), terrace({ level: 1 })];
      const life = start(rooms);
      life.sync([rooms[0].tables[0], taken(rooms[1].tables[0])]);
      let crossed = 0;
      for (const f of guests(life)) expect(f.x < 1.6 && f.z > 2.5 && f.z < 6.7).toBe(true);
      run(life, 24, () => (crossed += throughWall(life)));
      expect(crossed).toBe(0);
      expect(guests(life).every((f) => sits(f) && f.x > 13)).toBe(true);
    });

    it('brings its food from the kitchen in the hall', () => {
      const rooms = [hall({}, [el(DOOR, 430, 785, 140, 15), el(KITCHEN, 300, 15, 420, 235)]), terrace()];
      const life = start(rooms);
      const news: string[] = [];
      life.tell = (what, id) => news.push(`${what} ${id}`);
      life.sync([rooms[0].tables[0], taken(rooms[1].tables[0])]);
      run(life, 24);
      expect(news).toEqual(['seated 2']);
      life.sync([rooms[0].tables[0], taken(rooms[1].tables[0], 1)]);
      expect(life.awaits('2')).toBe(true);
      let crossed = 0;
      run(life, 24, () => (crossed += throughWall(life)));
      expect(crossed).toBe(0);
      expect(news).toEqual(['seated 2', 'served 2']);
      expect(life.awaits('2')).toBe(false);
    });

    it('seats them at once when nobody knows how one gets there', () => {
      const rooms = [hall({ level: 1 }), terrace({ level: 1 })];
      const life = start(rooms);
      life.sync([rooms[0].tables[0], taken(rooms[1].tables[0])]);
      expect(guests(life).length).toBeGreaterThan(0);
      expect(guests(life).every((f) => !f.hidden && sits(f))).toBe(true);
      life.sync(rooms.flatMap((r) => r.tables));
      run(life, 3);
      expect(guests(life)).toHaveLength(0);
    });
  });

  it('forgets an order when the guests leave before it comes', () => {
    const z = zone([taken(table('1', 3, 3))], { elements: [...room, el(KITCHEN, 560, 15, 420, 235)] });
    const life = start(z);
    const news: string[] = [];
    life.tell = (what) => news.push(what);
    life.sync([taken(z.tables[0], 1)]);
    life.sync([table('1', 3, 3)]);
    expect(life.awaits('1')).toBe(false);
    run(life, 14);
    expect(news).toEqual([]);
  });

  it('has the staff come once the place is staffed', () => {
    const life = start(zone([table('1', 3, 5)], { elements: [...room, el(BAR, 60, 175, 400, 70)] }));
    life.staffed = false;
    run(life, 1);
    expect(staff(life).length).toBeGreaterThan(1);
    expect(staff(life).every((f) => f.hidden)).toBe(true);
    life.staffed = true;
    run(life, 1);
    expect(staff(life).every((f) => !f.hidden && f.grown === 1)).toBe(true);
  });

  it('does not pile up people, however quickly tables turn', () => {
    const z = zone([table('1', 3, 3), table('2', 7, 3), table('3', 5, 5.5)]);
    const life = start(z);
    const most = 2 * 12 + staff(life).length;
    for (let i = 0; i < 12; i++) {
      life.sync(z.tables.map((t) => (i % 2 ? t : taken(t))));
      run(life, 6);
      expect(life.figures.length).toBeLessThanOrEqual(most);
    }
  });
});
