import { describe, expect, it } from 'vitest';
import { FloorElementType, FloorZoneKind, type FloorElement, type FloorZone } from '../../../types';
import { buildWalls, checkDiagonals, elementCenter, placeZones, sliceBoxes } from './building';

let seq = 0;
const el = (type: FloorElementType, x: number, y: number, width: number, height: number, rotation = 0, style?: any): FloorElement => ({
  id: String(++seq), zoneId: 'z', type, x, y, width, height, rotation, zIndex: 0, style,
});
const zone = (p: Partial<FloorZone> = {}): FloorZone => ({
  id: String(++seq), name: 'Z', sortOrder: 0, kind: FloorZoneKind.INDOOR, canvasWidth: 1200, canvasHeight: 800,
  gridSize: 20, backgroundOpacity: 1, unitsPerMeter: 100, level: 0, wallHeight: 3, elements: [], tables: [], ...p,
});
const volume = (boxes: { length: number; z0: number; z1: number }[]) =>
  boxes.reduce((s, b) => s + b.length * (b.z1 - b.z0), 0);

describe('placeZones', () => {
  it('stacks storeys by the tallest hall and lines zones up on a storey', () => {
    const p = placeZones([
      zone(), zone({ wallHeight: 4 }), zone({ level: 1 }), zone({ level: 2 }), zone({ level: -1, wallHeight: 2.5 }),
    ]);
    expect(p.map((z) => z.x)).toEqual([0, 12, 0, 0, 0]);
    [0, 0, 4.3, 7.6, -2.8].forEach((e, i) => expect(p[i].elevation).toBeCloseTo(e));
  });

  it('reads the size through the scale and respects an explicit origin', () => {
    const [a, b] = placeZones([zone({ unitsPerMeter: 80, originX: 2, originY: -3 }), zone()]);
    expect(a).toMatchObject({ width: 15, depth: 10, x: 2, y: -3 });
    expect(b.x).toBe(17);
  });
});

describe('buildWalls', () => {
  it('cuts a door and a window out of the wall they lie on', () => {
    const [w] = buildWalls(zone({
      elements: [
        el(FloorElementType.WALL, 0, 0, 1000, 15),
        el(FloorElementType.DOOR, 100, 0, 100, 15),
        el(FloorElementType.WINDOW, 500, 2, 200, 12),
      ],
    }));
    expect(w.doors).toHaveLength(1);
    expect(w.windows).toHaveLength(1);
    const holes = volume(w.doors) + volume(w.windows);
    expect(volume(w.solids)).toBeCloseTo(10 * 3 - holes);
    expect(w.doors[0]).toMatchObject({ length: 1, z0: 0 });
    expect(w.doors[0].center).toBeCloseTo(-3.5);
  });

  it('leaves a wall alone when the opening is elsewhere or at right angles', () => {
    const [w] = buildWalls(zone({
      elements: [
        el(FloorElementType.WALL, 0, 0, 1000, 15),
        el(FloorElementType.DOOR, 100, 300, 100, 15),
        el(FloorElementType.WINDOW, 0, 0, 15, 140),
      ],
    }));
    expect(w.solids).toHaveLength(1);
  });

  it('follows rotated and vertical walls', () => {
    const walls = buildWalls(zone({
      elements: [
        el(FloorElementType.WALL, 0, 0, 15, 800),
        el(FloorElementType.WINDOW, 0, 300, 15, 140),
        el(FloorElementType.WALL, 600, 100, 400, 10, 45),
        el(FloorElementType.DOOR, 670.7, 170.7, 100, 10, 45),
      ],
    }));
    expect(walls.map((w) => w.windows.length)).toEqual([1, 0]);
    expect(walls.map((w) => w.doors.length)).toEqual([0, 1]);
  });

  it('merges overlapping openings and keeps a parapet at its own height', () => {
    const [w] = buildWalls(zone({
      elements: [
        el(FloorElementType.WALL, 0, 0, 1000, 15, 0, { height: 0.9 }),
        el(FloorElementType.DOOR, 100, 0, 200, 15),
        el(FloorElementType.DOOR, 200, 0, 200, 15),
      ],
    }));
    expect(w.height).toBe(0.9);
    expect(volume(w.doors)).toBeCloseTo(3 * 0.9);
    expect(volume(w.solids)).toBeCloseTo(7 * 0.9);
  });

  it('slices without losing volume', () => {
    const boxes = [{ center: 0, length: 2, z0: 0, z1: 3 }, { center: 2, length: 1, z0: 2, z1: 3 }];
    const { low, high } = sliceBoxes(boxes, 1);
    expect(volume(low) + volume(high)).toBeCloseTo(volume(boxes));
    expect(low).toHaveLength(1);
  });
});

it('rotates about the top-left corner like the 2D canvas', () => {
  const c = elementCenter({ x: 100, y: 100, width: 200, height: 40, rotation: 90 });
  expect(c.x).toBeCloseTo(80);
  expect(c.y).toBeCloseTo(200);
});

it('accepts diagonals within 5 cm and rejects a skewed room', () => {
  expect(checkDiagonals(4, 3, [5.04, 4.96]).ok).toBe(true);
  const skewed = checkDiagonals(4, 3, [5.02, 4.9]);
  expect(skewed.ok).toBe(false);
  expect(skewed.errors[1]).toBeCloseTo(-0.1);
});
