import { describe, expect, it } from 'vitest';
import { Cells, toLine } from './cells';
import { HOUSE, ROAD, chance, inside, turning, unfold, within, type Ring } from './map';
import { fill, reliefOf } from './relief';
import { little } from './little.fixture';

describe('unfold', () => {
  const map = unfold(little);

  it('turns steps of tenths of a metre into places in metres', () => {
    const own = map.houses[map.own];
    expect(own.at[0]).toEqual([[-5, -4], [5, -4], [5, 4], [-5, 4]]);
    expect(own).toMatchObject({ kind: HOUSE.house, height: 12.4, known: true, area: 80, middle: [0, 0] });
    expect(map.roads[0]).toEqual({ kind: ROAD.street, width: 6, bridge: false, oneWay: true, at: [[-60, 12], [60, 12]] });
    expect(map.crossings[0].angle).toBeCloseTo(Math.PI / 2);
    expect(map.sea).toBe(0.5);
  });

  it('does not count a courtyard', () => {
    const [, yard] = map.houses;
    expect(yard.area).toBe(400 - 36);
    expect(within([yard.middle[0], yard.middle[1]], yard.at)).toBe(false);
  });
});

describe('shapes', () => {
  const l: Ring = [[0, 0], [0, 10], [4, 10], [4, 4], [10, 4], [10, 0]];

  it('knows what lies inside', () => {
    expect(inside([2, 8], l)).toBe(true);
    expect(inside([8, 8], l)).toBe(false);
  });

  it('is covered by triangles that all look up, holes left out', () => {
    const hole: Ring = [[1, 1], [2, 1], [2, 2], [1, 2]];
    const { at, faces } = fill([l, hole]);
    let area = 0;
    for (let i = 0; i < faces.length; i += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => at[faces[i + k]]);
      const twice = turning([a, b, c]);
      // Seen from above against the clock, x to the right and z towards you.
      expect(twice).toBeLessThan(0);
      area -= twice / 2;
    }
    expect(area).toBeCloseTo(Math.abs(turning(l)) / 2 - 1, 6);
  });
});

describe('the ground', () => {
  it('is as high as measured at the knots, and in between in between', () => {
    const relief = reliefOf(unfold(little));
    expect(relief(-120, -120)).toBeCloseTo(4);
    expect(relief(0, 0)).toBeCloseTo(3);
    expect(relief(0, 60)).toBeCloseTo(2.5);
    // Past the last knot it goes on as it is there.
    expect(relief(0, 500)).toBeCloseTo(2, 1);
  });
});

describe('Cells', () => {
  it('finds what is near a place, and nothing from far away', () => {
    const cells = new Cells<string>(20);
    cells.put('here', [[-3, -3], [30, 5]]);
    cells.put('there', [[200, 200], [210, 210]], 5);
    expect(cells.at([25, 0])).toEqual(['here']);
    expect(cells.at([-19, -1])).toEqual(['here']);
    expect(cells.at([196, 196])).toEqual(['there']);
    expect(cells.at([100, 100])).toEqual([]);
  });

  it('measures the way to a line, not to its longer self', () => {
    expect(toLine([5, 3], [0, 0], [10, 0])).toBe(3);
    expect(toLine([13, 4], [0, 0], [10, 0])).toBe(5);
    expect(toLine([3, 4], [0, 0], [0, 0])).toBe(5);
  });
});

it('gives the same thing the same looks every time', () => {
  expect(chance(12.3, -45)).toBe(chance(12.3, -45));
  const many = Array.from({ length: 2000 }, (_, i) => chance(i, 7));
  expect(Math.min(...many)).toBeGreaterThanOrEqual(0);
  expect(Math.max(...many)).toBeLessThan(1);
  expect(many.reduce((a, b) => a + b) / many.length).toBeCloseTo(0.5, 1);
});
