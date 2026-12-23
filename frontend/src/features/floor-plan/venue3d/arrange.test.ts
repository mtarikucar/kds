import { describe, expect, it } from 'vitest';
import { FloorZoneKind, type FloorZone } from '../../../types';
import { arrangeStudio, arrangeVenue } from './arrange';
import { placeZones } from './building';

const zone = (id: string, level: number, kind = FloorZoneKind.INDOOR): FloorZone => ({
  id, name: id, sortOrder: 0, kind, canvasWidth: 1200, canvasHeight: 800, gridSize: 20, backgroundOpacity: 1,
  unitsPerMeter: 100, level, wallHeight: 3, elements: [], tables: [],
});
const placed = placeZones([
  zone('salon', 0), zone('bahce', 0, FloorZoneKind.OUTDOOR), zone('ust', 1), zone('teras', 2, FloorZoneKind.OUTDOOR), zone('bodrum', -1),
]);
const modes = (a: { shown: { placed: { zone: FloorZone }; mode: string }[] }) =>
  Object.fromEntries(a.shown.map((s) => [s.placed.zone.id, s.mode]));
const framed = (a: { framed: { placed: { zone: FloorZone } }[] }) => a.framed.map((s) => s.placed.zone.id);

describe('arrangeVenue', () => {
  it('shows a storey with its neighbours and frames all of it', () => {
    const a = arrangeVenue(placed, { zoneId: null, level: 0 });
    expect(modes(a)).toEqual({ salon: 'open', bahce: 'open' });
    expect(framed(a)).toEqual(['salon', 'bahce']);
    expect(a.street).toBe(true);
  });

  it('frames one area but leaves its neighbour in sight', () => {
    const a = arrangeVenue(placed, { zoneId: 'bahce' });
    expect(modes(a)).toEqual({ salon: 'open', bahce: 'open' });
    expect(framed(a)).toEqual(['bahce']);
  });

  it('puts an upper storey on top of the closed ones, at its real height', () => {
    const a = arrangeVenue(placed, { zoneId: null, level: 1 });
    expect(modes(a)).toEqual({ salon: 'closed', bahce: 'closed', ust: 'open' });
    expect(a.shown.find((s) => s.placed.zone.id === 'ust')!.y).toBeCloseTo(3.3);
    expect(framed(a)).toEqual(['ust']);
    expect(a.street).toBe(true);
  });

  it('looks into a cellar without the storeys over it, nor a street', () => {
    const a = arrangeVenue(placed, { zoneId: null, level: -1 });
    expect(modes(a)).toEqual({ bodrum: 'open' });
    expect(a.shown[0].y).toBe(0);
    expect(a.street).toBe(false);
  });

  it('pulls the storeys of the whole building apart, in order', () => {
    const a = arrangeVenue(placed, { zoneId: null, level: null });
    expect(new Set(Object.values(modes(a)))).toEqual(new Set(['stacked']));
    const y = Object.fromEntries(a.shown.map((s) => [s.placed.zone.id, s.y]));
    expect(y.salon).toBe(y.bahce);
    // Room to look into each storey: more than its own height.
    expect(y.ust - y.salon).toBeGreaterThan(5);
    expect(y.teras - y.ust).toBeGreaterThan(5);
    expect(y.salon).toBeGreaterThan(y.bodrum);
    expect(a.framed).toHaveLength(5);
  });

  it('lets a street run past the whole building unless something is under it, or there is no ground storey', () => {
    const street = (...zones: FloorZone[]) => arrangeVenue(placeZones(zones), { zoneId: null, level: null }).street;
    expect(street(zone('salon', 0), zone('ust', 1))).toBe(true);
    expect(street(zone('salon', 0), zone('bodrum', -1))).toBe(false);
    expect(street(zone('ust', 1), zone('teras', 2))).toBe(false);
  });

  it('opens the only storey there is, and falls back when an area is gone', () => {
    const single = placeZones([zone('salon', 0)]);
    expect(modes(arrangeVenue(single, { zoneId: null, level: null }))).toEqual({ salon: 'open' });
    expect(modes(arrangeVenue(placed, { zoneId: 'silinmis', level: 7 }))).toMatchObject({ salon: 'stacked', ust: 'stacked' });
  });
});

describe('arrangeStudio', () => {
  it('shows one area by itself, or the whole building', () => {
    const one = arrangeStudio(placed, 'ust');
    expect(one.shown).toHaveLength(1);
    expect(one.shown[0]).toMatchObject({ y: 0, mode: 'open', placed: { x: 0, y: 0 } });
    const all = arrangeStudio(placed, null);
    expect(all.shown).toHaveLength(5);
    expect([one.street, all.street]).toEqual([false, false]);
  });

  it('leaves the back walls standing while all areas are on one floor', () => {
    const flat = arrangeStudio(placeZones([zone('salon', 0), zone('bahce', 0, FloorZoneKind.OUTDOOR)]), null);
    expect(modes(flat)).toEqual({ salon: 'open', bahce: 'open' });
    expect(flat.shown.map((s) => s.y)).toEqual([0, 0]);
    expect(new Set(Object.values(modes(arrangeStudio(placed, null))))).toEqual(new Set(['stacked']));
  });
});
