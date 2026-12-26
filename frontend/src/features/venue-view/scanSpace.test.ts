import { describe, expect, it } from 'vitest';
import { besideTable, extentOf, firstView, seatAt, turn, type Extent } from './scanSpace';
import { photoKind } from './ViewPhoto';
import type { Point } from './types';

const room: Extent = { middle: [0, 1, 0], size: [10, 3, 8] };
const span = Math.hypot(...room.size);

describe('a scan', () => {
  it('turns over and back to the same point', () => {
    const p: Point = [1, -2, 3];
    expect(turn(p, true)).toEqual([1, 2, -3]);
    expect(turn(turn(p, true), true)).toEqual(p);
    expect(turn(p, false)).toEqual(p);
  });

  it('is as big as the place, whatever strays outside', () => {
    const points: Point[] = Array.from({ length: 100 }, (_, i) => [i / 10, 0, 0]);
    points.push([9000, 0, 0]);
    const { size, middle } = extentOf(points);
    expect(size[0]).toBeLessThan(10);
    expect(middle[0]).toBeCloseTo(5, 0);
    expect(extentOf([]).size).toEqual([1, 1, 1]);
  });

  it('is first seen from above, from further off on an upright phone', () => {
    const wide = firstView(room);
    expect(wide.eye[1]).toBeGreaterThan(room.middle[1]);
    expect(firstView(room, true).eye[0]).toBeGreaterThan(wide.eye[0]);
  });

  it('shows a table from inside the room, also when one is outside', () => {
    const { eye, aim } = besideTable([5, 1, 0], room, [40, 9, 0], span);
    expect(aim).toEqual([5, 1, 0]);
    expect(eye[0]).toBeLessThan(5);
  });

  it('looks across the room from a chair, level', () => {
    const { eye, aim } = seatAt([4, 1, 0], room, span);
    expect(eye[0]).toBe(4);
    expect(eye[1]).toBeGreaterThan(1);
    expect(aim).toEqual([0, eye[1], 0]);
    expect(seatAt([0, 1, 0], room, span).aim[0]).toBeGreaterThan(1);
  });
});

describe('a photo of the view', () => {
  it('is told by its shape', () => {
    expect(photoKind(4096, 2048)).toBe('sphere');
    expect(photoKind(9000, 2000)).toBe('panorama');
    expect(photoKind(4000, 3000)).toBe('photo');
    expect(photoKind(3000, 4000)).toBe('photo');
  });
});
