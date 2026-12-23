import { describe, expect, it } from 'vitest';
import { FloorZoneKind, type FloorZone } from '../../../../types';
import type { PlacedZone } from '../building';
import { toZones } from '../previewZones';
import { TEMPLATES, generateVenue, type VenueTemplate } from '../venueGenerator';
import { buildRoom } from './room';
import { joinsOf } from './storey';

const zone = { id: 'z', canvasWidth: 600, canvasHeight: 400, unitsPerMeter: 100, wallHeight: 2.8, kind: 'INDOOR', elements: [], tables: [] } as unknown as FloorZone;
const placed = (x: number, y: number, width: number, depth: number) => ({ x, y, width, depth, elevation: 0, zone }) as PlacedZone;

describe('the floor of a room', () => {
  it('goes on where another one begins right behind it, and has a rim everywhere else', () => {
    const room = placed(0, 0, 6, 4);
    expect(joinsOf(room, [room, placed(6, 1, 3, 2)])).toEqual([false, true, false, false]);
    expect(joinsOf(room, [room, placed(-3, 0, 3, 4), placed(2, 4, 2, 5)])).toEqual([true, false, false, true]);
    // Next to it, but not touching it; touching it at a corner only.
    expect(joinsOf(room, [room, placed(6.4, 0, 3, 4), placed(6, 4, 3, 4)])).toEqual([false, false, false, false]);

    const [alone, joined] = [undefined, [false, true, false, false]].map((joins) => buildRoom(zone, { hasAbove: false, joins }).flats[0]);
    expect(alone.at[0] + alone.width).toBeLessThan(6);
    expect(joined.at[0]).toBe(alone.at[0]);
    expect(joined.at[0] + joined.width).toBe(6);
  });

  it('is the only thing that lies there: nothing flickers through it', () => {
    const { body } = buildRoom(zone, { hasAbove: false });
    let under = 0;
    for (let i = 0; i < body.index.length; i += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => [0, 1, 2].map((n) => body.position[body.index[i + k] * 3 + n]));
      if (Math.max(a[1], b[1], c[1]) < 0.001 && Math.min(a[1], b[1], c[1]) > -0.01) under += Math.abs((b[0] - a[0]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[0] - a[0])) / 2;
    }
    // Only the lip along the rim, of twenty-four square metres.
    expect(under).toBeLessThan(0.6);
  });
});

describe('a venue from the quick setup', () => {
  const size = { width: 13, depth: 10, tableCount: 14 };
  const floors = [
    { ...size, name: 'Ground', kind: FloorZoneKind.INDOOR, level: 0 },
    { ...size, name: 'Garden', kind: FloorZoneKind.OUTDOOR, level: 0 },
    { ...size, name: 'Upstairs', kind: FloorZoneKind.INDOOR, level: 1 },
  ];
  for (const template of Object.keys(TEMPLATES) as VenueTemplate[]) {
    // A corner that faces nowhere has no light: not a number, and that is what the picture shows.
    it(`knows for every corner which way it faces: ${template}`, () => {
      const made = generateVenue({ template, floors, unplaced: [], takenNumbers: [] });
      for (const z of toZones(made.floors, made.adopted)) {
        const { normal } = buildRoom(z, { hasAbove: z.level === 0 }).body;
        let lost = 0;
        for (let i = 0; i < normal.length; i += 4) if (Math.hypot(normal[i], normal[i + 1], normal[i + 2]) < 120) lost++;
        expect(normal.length).toBeGreaterThan(0);
        expect(lost).toBe(0);
      }
    });
  }
});
