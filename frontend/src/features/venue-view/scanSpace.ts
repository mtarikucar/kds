import type { Point, ScanView } from './types';

/** Between the file's space and the one it is shown in: an upside-down scan is turned over sideways. The way back is the same. */
export const turn = ([x, y, z]: Point, flipped: boolean): Point => (flipped ? [x, -y, -z] : [x, y, z]);

export interface Extent {
  middle: Point;
  /** Width, height and depth of what matters. */
  size: Point;
}

/** Where the scan really is: stray splats far outside do not count. */
export function extentOf(points: Point[]): Extent {
  const middle: Point = [0, 0, 0];
  const size: Point = [1, 1, 1];
  if (!points.length) return { middle, size };
  for (const axis of [0, 1, 2]) {
    const along = points.map((p) => p[axis]).sort((a, b) => a - b);
    const low = along[Math.floor((along.length - 1) * 0.04)];
    const high = along[Math.ceil((along.length - 1) * 0.96)];
    middle[axis] = (low + high) / 2;
    size[axis] = Math.max(high - low, 0.01);
  }
  return { middle, size };
}

/** A first look when nobody has chosen one: over a corner, all of it in sight, from further off on an upright phone. */
export function firstView({ middle: [x, y, z], size }: Extent, upright = false): ScanView {
  const away = Math.hypot(size[0], size[2]) * (upright ? 0.8 : 0.62);
  return { eye: [x + away * 0.7, y + away * 0.75, z + away * 0.7], aim: [x, y, z] };
}

/** Close enough to see a table and what is around it. From inside the room: a wall must not come between. */
export function besideTable(at: Point, { middle }: Extent, camera: Point, span: number): ScanView {
  const central = Math.hypot(middle[0] - at[0], middle[2] - at[2]) < span * 0.02;
  const from = central ? camera : middle;
  const [dx, dz] = [from[0] - at[0], from[2] - at[2]];
  const far = Math.hypot(dx, dz) || 1;
  const reach = span * 0.2;
  return { eye: [at[0] + (dx / far) * reach, at[1] + reach * 0.6, at[2] + (dz / far) * reach], aim: at };
}

/** On a chair at a table, looking across the room: what one sees there until the restaurant has chosen a better look. */
export function seatAt(at: Point, { middle }: Extent, span: number): ScanView {
  const eye: Point = [at[0], at[1] + span * 0.03, at[2]];
  const [dx, dz] = [middle[0] - at[0], middle[2] - at[2]];
  return { eye, aim: Math.hypot(dx, dz) > span * 0.02 ? [middle[0], eye[1], middle[2]] : [at[0] + span, eye[1], at[2]] };
}
