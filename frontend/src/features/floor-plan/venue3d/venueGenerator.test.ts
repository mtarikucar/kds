import { describe, expect, it } from 'vitest';
import { FloorElementType, FloorZoneKind, TableShape, type FloorZone } from '../../../types';
import {
  CHAIR,
  TEMPLATES,
  UNITS_PER_METER,
  generateVenue,
  type FloorSpec,
  type VenueTemplate,
} from './venueGenerator';

const floor = (p: Partial<FloorSpec> = {}): FloorSpec => ({
  name: 'Zemin',
  kind: FloorZoneKind.INDOOR,
  level: 0,
  width: 12,
  depth: 9,
  tableCount: 12,
  ...p,
});
const gen = (template: VenueTemplate, floors: FloorSpec[], unplaced: any[] = [], takenNumbers: string[] = []) =>
  generateVenue({ template, floors, unplaced, takenNumbers });

type R = { x: number; y: number; w: number; h: number };
const overlap = (a: R, b: R, slack = 0.02) =>
  a.x < b.x + b.w - slack && b.x < a.x + a.w - slack && a.y < b.y + b.h - slack && b.y < a.y + a.h - slack;
const seated = (t: any): R => ({
  x: t.posX / UNITS_PER_METER - CHAIR,
  y: t.posY / UNITS_PER_METER - CHAIR,
  w: t.width / UNITS_PER_METER + 2 * CHAIR,
  h: t.height / UNITS_PER_METER + 2 * CHAIR,
});
const rect = (e: any): R => ({
  x: e.x / UNITS_PER_METER, y: e.y / UNITS_PER_METER, w: e.width / UNITS_PER_METER, h: e.height / UNITS_PER_METER,
});

describe('generateVenue', () => {
  it('never overlaps chairs, walls, counter, kitchen, stairs or plants, at any size', () => {
    for (const template of Object.keys(TEMPLATES) as VenueTemplate[]) {
      for (const [width, depth] of [[3, 3], [4, 9], [6, 5], [9, 4], [12, 9], [20, 14], [60, 60]]) {
        for (const tableCount of [0, 1, 5, 14, 40]) {
          for (const storeys of [1, 2]) {
            const { floors, dropped } = gen(
              template,
              Array.from({ length: storeys }, (_, level) => floor({ name: `K${level}`, level, width, depth, tableCount })),
            );
            floors.forEach((f, i) => {
              const where = `${template} ${width}x${depth} n${tableCount} kat${i}`;
              expect(f.tables.length + dropped[i], where).toBe(tableCount);
              const chairs = f.tables.map(seated);
              const solids = f.elements
                .filter((e) => e.type !== FloorElementType.WINDOW && e.type !== FloorElementType.DOOR)
                .map(rect);
              chairs.forEach((c, k) => {
                for (const s of solids) expect(overlap(c, s), `${where} table ${k}`).toBe(false);
                for (const o of chairs.slice(k + 1)) expect(overlap(c, o), `${where} tables`).toBe(false);
              });
            });
          }
        }
      }
    }
  });

  it('fits every table of an ordinary restaurant', () => {
    expect(gen('RESTAURANT', [floor({ width: 14, depth: 10, tableCount: 14 })]).dropped).toEqual([0]);
    expect(gen('CAFE', [floor({ width: 10, depth: 7, tableCount: 8 })]).dropped).toEqual([0]);
  });

  it('spreads a few tables over the room instead of crowding one row', () => {
    const { floors } = gen('RESTAURANT', [floor({ tableCount: 6 })]);
    expect(new Set(floors[0].tables.map((t) => t.posY)).size).toBeGreaterThan(1);
  });

  it('lines the stairs up on every storey and gives only the ground floor a street door', () => {
    const { floors } = gen('CAFE', [
      floor({ level: -1, name: 'Bodrum', depth: 7 }),
      floor(),
      floor({ level: 1, name: '1', width: 8 }),
      floor({ level: 1, name: 'Teras', kind: FloorZoneKind.OUTDOOR }),
    ]);
    const stairs = floors.map((f) => f.elements.find((e) => e.type === FloorElementType.STAIRS));
    expect(stairs[1]).toEqual(stairs[0]);
    expect(stairs[2]).toEqual(stairs[0]);
    expect(stairs[3]).toBeUndefined(); // second zone of the same storey
    expect(floors.map((f) => f.elements.some((e) => e.type === FloorElementType.DOOR))).toEqual([false, true, false, false]);
    expect(floors.map((f) => f.elements.some((e) => e.type === FloorElementType.KITCHEN))).toEqual([false, true, false, false]);
  });

  it('uses existing unplaced tables first and skips taken numbers for new ones', () => {
    const { floors, adopted } = gen(
      'RESTAURANT',
      [floor({ tableCount: 3 }), floor({ level: 1, name: '1', tableCount: 2 })],
      [{ id: 'a', number: '1', capacity: 8 }, { id: 'b', number: 'VIP', capacity: 2 }],
      ['1', '2', 'VIP'],
    );
    expect(Object.keys(adopted).sort()).toEqual(['a', 'b']);
    const all = floors.flatMap((f) => f.tables) as any[];
    expect(all.filter((t) => t.id).map((t) => t.id).sort()).toEqual(['a', 'b']);
    expect(all.filter((t) => !t.id).map((t) => t.number)).toEqual(['3', '4', '5']);
    expect(all.find((t) => t.id === 'a').shape).toBe(TableShape.RECT);
  });

  it('keeps every value inside the API limits', () => {
    const { floors } = gen('BAR', [floor({ width: 60, depth: 60, tableCount: 120 })]);
    for (const f of floors) {
      expect(f.canvasWidth).toBeLessThanOrEqual(10000);
      expect(f.elements.length).toBeLessThanOrEqual(300);
      expect(f.tables.length).toBeLessThanOrEqual(200);
    }
  });
});

describe('adding a storey to a building that is already on the plan', () => {
  const floor = (name: string, level: number, tableCount = 6) => ({
    name, kind: FloorZoneKind.INDOOR, level, width: 10, depth: 8, tableCount,
  });
  const base = { template: 'CAFE' as const, unplaced: [], takenNumbers: [] };
  const asZone = (f: ReturnType<typeof generateVenue>['floors'][number]) =>
    ({ ...f, id: f.name, tables: [], elements: f.elements }) as unknown as FloorZone;

  it('lines its stairs up with the ones standing and adds no second kitchen', () => {
    const first = generateVenue({ ...base, floors: [floor('Zemin', 0), floor('1. kat', 1)] });
    const added = generateVenue({ ...base, floors: [floor('2. kat', 2)], existing: first.floors.map(asZone) });
    const stairs = (els: { type: FloorElementType }[]) => els.find((e) => e.type === FloorElementType.STAIRS);
    expect(stairs(added.floors[0].elements)).toMatchObject({
      x: first.floors[0].elements.find((e) => e.type === FloorElementType.STAIRS)!.x,
      y: first.floors[0].elements.find((e) => e.type === FloorElementType.STAIRS)!.y,
    });
    expect(added.floors[0].elements.some((e) => e.type === FloorElementType.KITCHEN)).toBe(false);
  });

  it('gives a garden next to an existing hall no stairs of its own', () => {
    const first = generateVenue({ ...base, floors: [floor('Zemin', 0), floor('1. kat', 1)] });
    const garden = { ...floor('Bahçe', 0), kind: FloorZoneKind.OUTDOOR };
    const added = generateVenue({ ...base, floors: [garden], existing: first.floors.map(asZone) });
    expect(added.floors[0].elements.some((e) => e.type === FloorElementType.STAIRS)).toBe(false);
  });
});
