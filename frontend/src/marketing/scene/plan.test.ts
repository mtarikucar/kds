import { describe, expect, it } from 'vitest';
import { FloorElementType, FloorZoneKind } from '../../types';
import { placeZones } from '../../features/floor-plan/venue3d/building';
import { createRandom, openRestaurant } from './model';
import { ORIGIN, planOf, tableId } from './plan';

const { tables } = openRestaurant(createRandom());
const zones = planOf(tables);

describe('planOf', () => {
  it('draws a hall with a terrace in front of it', () => {
    expect(zones.map((z) => z.kind)).toEqual([FloorZoneKind.INDOOR, FloorZoneKind.OUTDOOR]);
    const [hall, terrace] = placeZones(zones);
    expect([hall.x, hall.y]).toEqual([0, 0]);
    expect(terrace.y).toBeCloseTo(hall.zone.canvasHeight / 100);
  });

  it('sets every table once, where the rules of the game have it', () => {
    const set = zones.flatMap((z) => z.tables.map((t) => ({ ...t, y: (z.originY ?? 0) + (t.posY + t.height / 2) / 100 })));
    expect(set.map((t) => t.id).sort()).toEqual(tables.map((t) => tableId(t.no)).sort());
    for (const t of tables) {
      const own = set.find((o) => o.id === tableId(t.no))!;
      expect((own.posX + own.width / 2) / 100).toBeCloseTo(t.x + ORIGIN.x, 1);
      expect(own.y).toBeCloseTo(t.z + ORIGIN.z, 1);
      expect(own.capacity).toBe(t.seats);
    }
  });

  it('leaves room to sit: no table touches another one or a piece of furniture', () => {
    for (const z of zones) {
      const solid = z.elements.filter((e) => e.type !== FloorElementType.DECOR);
      z.tables.forEach((t, i) => {
        const near = (o: { x: number; y: number; width: number; height: number }, gap: number) =>
          t.posX < o.x + o.width + gap && o.x < t.posX + t.width + gap && t.posY < o.y + o.height + gap && o.y < t.posY + t.height + gap;
        for (const o of z.tables.slice(i + 1)) expect(near({ ...o, x: o.posX, y: o.posY }, 60), `${t.id} ${o.id}`).toBe(false);
        for (const e of solid) expect(near(e, 10), `${t.id} ${e.type}`).toBe(false);
      });
    }
  });
});
