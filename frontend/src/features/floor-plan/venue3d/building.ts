import {
  FloorElementType,
  FloorZoneKind,
  type FloorElement,
  type FloorZone,
} from '../../../types';

/**
 * From the 2D plan to the building: where each zone sits (metres), and which
 * solid pieces a wall leaves once doors and windows are cut out of it. Pure
 * maths, no three.js, so it can be tested and later reused to place cameras
 * and robots on the same map.
 */

/** Height at which walls open up when they stand between camera and room. */
export const WALL_CUT = 0.9;
export const SLAB = 0.3;
const DEFAULT_STOREY = 3 + SLAB;

export interface PlacedZone {
  zone: FloorZone;
  /** Metres: left/back corner in the building, and floor height. */
  x: number;
  y: number;
  elevation: number;
  width: number;
  depth: number;
}

export const upm = (zone: Pick<FloorZone, 'unitsPerMeter'>): number =>
  zone.unitsPerMeter > 0 ? zone.unitsPerMeter : 100;

/** Storey heights stacked from the ground floor up (and down for basements). */
export function levelElevations(zones: FloorZone[]): (level: number) => number {
  const height = new Map<number, number>();
  for (const z of zones) {
    if (z.kind === FloorZoneKind.OUTDOOR) continue;
    height.set(z.level, Math.max(height.get(z.level) ?? 0, z.wallHeight + SLAB));
  }
  const h = (l: number) => height.get(l) ?? DEFAULT_STOREY;
  return (level) => {
    let e = 0;
    for (let l = 0; l < level; l++) e += h(l);
    for (let l = -1; l >= level; l--) e -= h(l);
    return e;
  };
}

/**
 * Put every zone in the building. Zones with an explicit origin stay there;
 * the rest line up left to right on their storey, so a garden added next to a
 * hall appears beside it without any setup.
 */
export function placeZones(zones: FloorZone[]): PlacedZone[] {
  const elevation = levelElevations(zones);
  const cursor = new Map<number, number>();
  return zones.map((zone) => {
    const s = upm(zone);
    const width = zone.canvasWidth / s;
    const depth = zone.canvasHeight / s;
    const next = cursor.get(zone.level) ?? 0;
    const x = zone.originX ?? next;
    cursor.set(zone.level, Math.max(next, x + width));
    return { zone, x, y: zone.originY ?? 0, elevation: elevation(zone.level), width, depth };
  });
}

/**
 * Where the rooms next door open onto this one: the terrace has no door of its
 * own, the hall beside it does. Metres in `room`.
 */
export function doorwayInto(room: PlacedZone, all: PlacedZone[]): [x: number, z: number] | null {
  for (const other of all) {
    if (other === room || other.zone.level !== room.zone.level) continue;
    const s = upm(other.zone);
    for (const e of other.zone.elements) {
      if (e.type !== FloorElementType.DOOR) continue;
      const c = elementCenter(e);
      const x = other.x + c.x / s - room.x;
      const z = other.y + c.y / s - room.y;
      if (x > -0.6 && z > -0.6 && x < room.width + 0.6 && z < room.depth + 0.6) return [x, z];
    }
  }
  return null;
}

export interface LocalBox {
  /** Centre and size along the wall, metres; `z0`/`z1` are heights. */
  center: number;
  length: number;
  z0: number;
  z1: number;
}

export interface WallShape {
  /** Centre of the wall in zone metres, angle (radians) of its long axis. */
  cx: number;
  cy: number;
  angle: number;
  length: number;
  thickness: number;
  height: number;
  solids: LocalBox[];
  /** Glazed openings, for the panes. */
  windows: LocalBox[];
  doors: LocalBox[];
}

/** Rect elements rotate about their top-left corner (Konva's convention). */
export function elementCenter(e: Pick<FloorElement, 'x' | 'y' | 'width' | 'height' | 'rotation'>) {
  const a = (e.rotation * Math.PI) / 180;
  const cx = e.width / 2;
  const cy = e.height / 2;
  return {
    x: e.x + cx * Math.cos(a) - cy * Math.sin(a),
    y: e.y + cx * Math.sin(a) + cy * Math.cos(a),
  };
}

const longAxis = (e: FloorElement, s: number) => {
  const along = e.width >= e.height;
  const c = elementCenter(e);
  return {
    x: c.x / s,
    y: c.y / s,
    angle: ((e.rotation + (along ? 0 : 90)) * Math.PI) / 180,
    length: Math.max(e.width, e.height) / s,
    thickness: Math.min(e.width, e.height) / s,
  };
};

const DOOR_TOP = 2.15;
const SILL = 0.9;
const WINDOW_TOP = 2.3;

/** Every wall of a zone with its doors and windows cut out. */
export function buildWalls(zone: FloorZone): WallShape[] {
  const s = upm(zone);
  const holes = zone.elements
    .filter((e) => e.type === FloorElementType.DOOR || e.type === FloorElementType.WINDOW)
    .map((e) => ({ door: e.type === FloorElementType.DOOR, ...longAxis(e, s) }));

  return zone.elements
    .filter((e) => e.type === FloorElementType.WALL)
    .map((e) => {
      const w = longAxis(e, s);
      const custom = Number(e.style?.height);
      const height = custom > 0 ? Math.min(custom, 12) : zone.wallHeight;
      const cos = Math.cos(w.angle);
      const sin = Math.sin(w.angle);
      const half = w.length / 2;

      const cuts = holes
        .flatMap((o) => {
          const dx = o.x - w.x;
          const dy = o.y - w.y;
          const along = dx * cos + dy * sin;
          const away = Math.abs(-dx * sin + dy * cos);
          const parallel = Math.abs(Math.sin(o.angle - w.angle)) < 0.35;
          // Belongs to this wall when it lies on it (within a hand's width).
          if (!parallel || away > (w.thickness + o.thickness) / 2 + 0.1) return [];
          const from = Math.max(-half, along - o.length / 2);
          const to = Math.min(half, along + o.length / 2);
          return to - from > 0.05 ? [{ from, to, door: o.door }] : [];
        })
        .sort((a, b) => a.from - b.from);

      const solids: LocalBox[] = [];
      const windows: LocalBox[] = [];
      const doors: LocalBox[] = [];
      const box = (from: number, to: number, z0: number, z1: number): LocalBox => ({
        center: (from + to) / 2,
        length: to - from,
        z0,
        z1,
      });
      const solid = (from: number, to: number, z0: number, z1: number) => {
        if (to - from > 1e-3 && z1 - z0 > 1e-3) solids.push(box(from, to, z0, z1));
      };

      let at = -half;
      for (const c of cuts) {
        const from = Math.max(at, c.from); // overlapping openings merge
        if (c.to <= from) continue;
        solid(at, from, 0, height);
        const top = Math.min(height, c.door ? DOOR_TOP : WINDOW_TOP);
        const bottom = c.door ? 0 : Math.min(SILL, height);
        solid(from, c.to, 0, bottom);
        solid(from, c.to, top, height);
        if (top > bottom) (c.door ? doors : windows).push(box(from, c.to, bottom, top));
        at = c.to;
      }
      solid(at, half, 0, height);

      return {
        cx: w.x,
        cy: w.y,
        angle: w.angle,
        length: w.length,
        thickness: Math.max(0.05, w.thickness),
        height,
        solids,
        windows,
        doors,
      };
    });
}

/** Walls sliced at `cut` metres: what stays when the dollhouse view opens up. */
export function sliceBoxes(boxes: LocalBox[], cut: number): { low: LocalBox[]; high: LocalBox[] } {
  const low: LocalBox[] = [];
  const high: LocalBox[] = [];
  for (const b of boxes) {
    if (b.z0 < cut) low.push({ ...b, z1: Math.min(b.z1, cut) });
    if (b.z1 > cut) high.push({ ...b, z0: Math.max(b.z0, cut) });
  }
  return { low, high };
}

/** Acceptable difference between plan and tape measure, in metres. */
export const DIAGONAL_TOLERANCE = 0.05;

/** Compare the two measured diagonals of a hall with the plan. */
export function checkDiagonals(width: number, depth: number, measured: [number, number]) {
  const expected = Math.hypot(width, depth);
  const errors = measured.map((m) => m - expected) as [number, number];
  return { expected, errors, ok: errors.every((e) => Math.abs(e) <= DIAGONAL_TOLERANCE + 1e-9) };
}
