import { describe, expect, it } from 'vitest';
import { venueBuilding } from './venueBuilding';

const M = 1 / 111_320;
/** A square building near the equator, in metres from the pin at 0,0. */
const house = (x: number, y: number, size: number, properties: Record<string, unknown> = {}) => ({
  geometry: {
    type: 'Polygon' as const,
    coordinates: [[[x, y], [x + size, y], [x + size, y + size], [x, y + size], [x, y]].map(([a, b]) => [a * M, b * M])],
  },
  properties,
});

describe('venueBuilding', () => {
  it('takes the building the pin stands in over a closer edge', () => {
    const found = venueBuilding([house(1, 1, 5, { render_height: 40 }), house(-20, -20, 30, { render_height: 12 })], [0, 0]);
    expect(found?.properties.height).toBeCloseTo(12.4);
  });

  it('takes the closest one when the pin is on the pavement', () => {
    const found = venueBuilding([house(15, 0, 10, { render_height: 20 }), house(4, 0, 8, { render_height: 9 })], [0, 0]);
    expect(found?.properties.height).toBeCloseTo(9.4);
  });

  it('leaves far buildings alone', () => {
    expect(venueBuilding([house(40, 0, 10)], [0, 0])).toBeNull();
  });

  it('gives a building without a height a modest one', () => {
    expect(venueBuilding([house(-5, -5, 10)], [0, 0])?.properties).toEqual({ height: 6.4, base: 0 });
  });
});
