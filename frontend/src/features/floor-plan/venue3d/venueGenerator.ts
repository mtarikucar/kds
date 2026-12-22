import {
  FloorElementType,
  FloorZoneKind,
  TableShape,
  type FloorTheme,
  type FloorZone,
  type VenueFloorDto,
  type VenueTableDto,
} from '../../../types';

/**
 * Quick venue setup: turns "a café, 10 × 7 m, 14 tables, two storeys" into a
 * complete measured plan (walls, doors, windows, counter, kitchen, stairs and
 * tables). Pure and deterministic, so the wizard can redraw the 3D preview on
 * every keystroke and submit exactly what was previewed.
 *
 * Works in metres; the result is in design units at UNITS_PER_METER.
 */
export const UNITS_PER_METER = 100;
export const SIDE_MIN = 3;
export const SIDE_MAX = 60;
export const TABLES_MAX = 120;

export type VenueTemplate = 'CAFE' | 'RESTAURANT' | 'FASTFOOD' | 'BAR' | 'EMPTY';

interface TemplateSpec {
  /** Capacities handed out in turn to newly created tables. */
  capacities: number[];
  /** Shape of tables for up to four guests. */
  small: TableShape;
  /** Share of the back wall taken by the counter and by the kitchen. */
  bar: number;
  kitchen: number;
  theme: Required<FloorTheme>;
}

export const TEMPLATES: Record<VenueTemplate, TemplateSpec> = {
  CAFE: {
    capacities: [2, 4, 2, 4],
    small: TableShape.ROUND,
    bar: 0.4,
    kitchen: 0.25,
    theme: { floor: 'WOOD', wall: '#f3d3b8', furniture: 'WARM' },
  },
  RESTAURANT: {
    capacities: [4, 4, 2, 4, 6],
    small: TableShape.SQUARE,
    bar: 0.25,
    kitchen: 0.42,
    theme: { floor: 'WOOD', wall: '#e9e2d6', furniture: 'DARK' },
  },
  FASTFOOD: {
    capacities: [4, 4, 4, 2],
    small: TableShape.SQUARE,
    bar: 0.45,
    kitchen: 0.4,
    theme: { floor: 'TILE', wall: '#fde68a', furniture: 'COLORFUL' },
  },
  BAR: {
    capacities: [2, 2, 4],
    small: TableShape.ROUND,
    bar: 0.6,
    kitchen: 0.2,
    theme: { floor: 'CONCRETE', wall: '#8a5a5a', furniture: 'DARK' },
  },
  EMPTY: {
    capacities: [4],
    small: TableShape.SQUARE,
    bar: 0,
    kitchen: 0,
    theme: { floor: 'CONCRETE', wall: '#e2e8f0', furniture: 'LIGHT' },
  },
};

export interface FloorSpec {
  name: string;
  kind: FloorZoneKind;
  level: number;
  /** Metres. */
  width: number;
  depth: number;
  tableCount: number;
}

export interface ExistingTable {
  id: string;
  number: string;
  capacity: number;
}

export interface VenueSpec {
  template: VenueTemplate;
  theme?: FloorTheme;
  floors: FloorSpec[];
  /** Tables that exist but are on no zone yet; placed before new ones. */
  unplaced: ExistingTable[];
  /** Every table number in use in this branch. */
  takenNumbers: string[];
  /** Areas already on the plan: new storeys join that building. */
  existing?: FloorZone[];
}

export interface GeneratedVenue {
  floors: VenueFloorDto[];
  /** Per floor: tables asked for that did not fit. */
  dropped: number[];
  /** Existing unplaced tables that were placed, by id. */
  adopted: Record<string, ExistingTable>;
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const WALL = 0.15;
/** Room a chair and its guest need beyond the table edge. */
export const CHAIR = 0.42;
/** Minimum walkway between two chairs back to back. */
export const AISLE = 0.38;
const SIDE_MARGIN = 0.3;
const FRONT_AISLE = 0.7;

/** Table footprint (metres) and silhouette for a capacity. */
export function tableFootprint(
  capacity: number,
  small: TableShape,
): { w: number; h: number; shape: TableShape } {
  if (capacity <= 2) return { w: 0.7, h: 0.7, shape: small };
  if (capacity <= 4) {
    const s = small === TableShape.ROUND ? 0.9 : 0.85;
    return { w: s, h: s, shape: small };
  }
  const w = capacity <= 6 ? 1.6 : Math.min(6, 2 + 0.6 * Math.ceil((capacity - 8) / 2));
  return { w, h: 0.85, shape: TableShape.RECT };
}

interface Item {
  w: number;
  h: number;
}
interface Placed {
  index: number;
  x: number;
  y: number;
}

/**
 * Lay items out in rows inside `area`, keeping clear of `block` (the stairs,
 * always against the left wall). Tries every row length and keeps the most
 * evenly spaced layout; when nothing holds all of them, places as many as fit.
 */
function packRows(items: Item[], area: Rect, block: Rect | null): Placed[] {
  const outer = items.map((i) => ({ w: i.w + 2 * CHAIR, h: i.h + 2 * CHAIR }));
  const right = area.x + area.w;
  const startX = (y: number, h: number) =>
    block && y < block.y + block.h + AISLE && y + h > block.y - AISLE
      ? Math.max(area.x, block.x + block.w + AISLE)
      : area.x;

  const attempt = (perRow: number, gapY: number) => {
    const rows: { from: number; to: number; y: number; h: number; x0: number; used: number }[] = [];
    let i = 0;
    let y = area.y;
    while (i < outer.length) {
      // The row's height depends on what is in it, and where it starts depends
      // on its height; the tallest candidate is a safe bound for both.
      let to = i;
      let used = 0;
      let h = 0;
      let x0 = area.x;
      while (to < outer.length && to - i < perRow) {
        const nh = Math.max(h, outer[to].h);
        const nx0 = startX(y, nh);
        const nu = used + outer[to].w + (to > i ? AISLE : 0);
        if (nx0 + nu > right + 1e-9) break;
        h = nh;
        x0 = nx0;
        used = nu;
        to++;
      }
      if (to === i) {
        // Nothing fits beside the stairs: continue below them, or give up.
        const below = block ? block.y + block.h + AISLE : 0;
        if (block && y < below) {
          y = below;
          continue;
        }
        break;
      }
      if (y + h > area.y + area.h + 1e-9) break;
      rows.push({ from: i, to, y, h, x0, used });
      y += h + gapY;
      i = to;
    }
    return { rows, count: i, bottom: rows.length ? y - gapY : area.y };
  };

  let best: { rows: ReturnType<typeof attempt>['rows']; score: number; count: number } | null = null;
  for (let perRow = 1; perRow <= Math.min(outer.length, 40); perRow++) {
    const tight = attempt(perRow, AISLE);
    if (!tight.rows.length) continue;
    const spare = area.y + area.h - tight.bottom;
    const gapY = AISLE + Math.min(2.5, spare / tight.rows.length);
    const loose = attempt(perRow, gapY);
    const use = loose.count >= tight.count ? loose : tight;
    const widest = Math.max(
      ...use.rows.map((r) => (right - r.x0 - r.used) / (r.to - r.from + 1)),
    );
    const slackY = (area.y + area.h - use.bottom) / (use.rows.length + 1);
    const score = Math.abs(widest - slackY) + Math.max(widest, slackY);
    if (!best || use.count > best.count || (use.count === best.count && score < best.score)) {
      best = { rows: use.rows, score, count: use.count };
    }
  }
  if (!best) return [];

  const last = best.rows[best.rows.length - 1];
  // Centre the block of rows vertically, unless the stairs pin row positions.
  const shiftY = block ? 0 : (area.y + area.h - (last.y + last.h)) / 2;
  return best.rows.flatMap((r) => {
    const n = r.to - r.from;
    const slack = (right - r.x0 - r.used) / (n + 1);
    let x = r.x0 + slack;
    return Array.from({ length: n }, (_, k) => {
      const index = r.from + k;
      const o = outer[index];
      const placed = { index, x: x + CHAIR, y: r.y + shiftY + (r.h - o.h) / 2 + CHAIR };
      x += o.w + slack + AISLE;
      return placed;
    });
  });
}

const u = (m: number) => Math.round(m * UNITS_PER_METER * 10) / 10;

type VenueElement = VenueFloorDto['elements'][number];

const element = (
  type: FloorElementType,
  r: Rect,
  extra: Partial<VenueElement> = {},
): VenueElement => ({
  type,
  x: u(r.x),
  y: u(r.y),
  width: u(r.w),
  height: u(r.h),
  rotation: 0,
  zIndex: 0,
  ...extra,
});

/** Evenly spaced openings of `size` along [from, to], at least `gap` apart. */
function openings(from: number, to: number, size: number, gap: number): number[] {
  const n = Math.min(8, Math.floor((to - from + gap) / (size + gap)));
  if (n < 1) return [];
  const space = (to - from - n * size) / (n + 1);
  return Array.from({ length: n }, (_, i) => from + space + i * (size + space));
}

/** The staircase already standing in the building, if a new floor can reuse it. */
function existingStairs(zones: FloorZone[], floors: FloorSpec[]): Rect | null {
  for (const z of zones) {
    const s = z.unitsPerMeter > 0 ? z.unitsPerMeter : UNITS_PER_METER;
    for (const e of z.elements) {
      if (e.type !== FloorElementType.STAIRS || e.rotation !== 0) continue;
      const r = { x: e.x / s, y: e.y / s, w: e.width / s, h: e.height / s };
      // The layout only knows stairs along the left wall, with room to pass.
      const usable =
        r.x < 0.4 &&
        r.w <= 2 &&
        floors.every((f) => r.y >= 0 && r.y + r.h <= f.depth - WALL - FRONT_AISLE && r.x + r.w <= f.width / 2);
      if (usable) return r;
    }
  }
  return null;
}

/** Where the staircase stands; identical on every storey so it lines up. */
export function stairsRect(floors: FloorSpec[], existing: FloorZone[] = []): Rect | null {
  const own = new Set(floors.map((f) => f.level));
  if (new Set([...own, ...existing.map((z) => z.level)]).size < 2) return null;
  const mains = [...own].map((l) => floors.find((f) => f.level === l)!);
  const standing = existingStairs(existing, mains);
  if (standing) return standing;
  const depth = Math.min(...mains.map((f) => f.depth));
  const h = Math.min(3.2, depth * 0.45);
  const top = Math.max(WALL, Math.min(serviceDepth(depth) + 0.9, depth - WALL - FRONT_AISLE - h));
  return { x: WALL, y: top, w: 1.1, h };
}

/** Depth of the counter/kitchen strip along the back wall. */
function serviceDepth(depth: number): number {
  return depth < 5 ? 1.4 : Math.min(3.2, Math.max(1.4, depth * 0.24));
}

/**
 * Outer walls of a zone with its street door and windows. Outdoor areas get a
 * parapet instead of a full wall. No windows beside the `service` strip along
 * the back, nor behind the stairs in `block`.
 */
export function perimeter(
  { kind, level, width: W, depth: D }: Pick<FloorSpec, 'kind' | 'level' | 'width' | 'depth'>,
  service = 0,
  block: Rect | null = null,
): VenueElement[] {
  const outdoor = kind === FloorZoneKind.OUTDOOR;
  const elements: VenueElement[] = [];
  const wall = (r: Rect) =>
    elements.push(
      element(FloorElementType.WALL, r, {
        style: outdoor ? { fill: '#94a3b8', height: 0.9 } : { fill: '#475569' },
      }),
    );
  wall({ x: 0, y: 0, w: W, h: WALL });
  wall({ x: 0, y: D - WALL, w: W, h: WALL });
  wall({ x: 0, y: 0, w: WALL, h: D });
  wall({ x: W - WALL, y: 0, w: WALL, h: D });

  const openingAt = (type: FloorElementType, r: Rect) =>
    elements.push(
      element(type, r, {
        zIndex: 1,
        style: { fill: type === FloorElementType.DOOR ? '#a16207' : '#7dd3fc' },
      }),
    );

  // A street door only makes sense on the ground floor.
  const hasDoor = level === 0;
  const doorW = W < 5 ? 1 : 1.4;
  const doorX = (W - doorW) / 2;
  if (hasDoor) openingAt(FloorElementType.DOOR, { x: doorX, y: D - WALL, w: doorW, h: WALL });

  if (!outdoor && level >= 0) {
    const front: [number, number][] = hasDoor
      ? [[WALL + 0.3, doorX - 0.3], [doorX + doorW + 0.3, W - WALL - 0.3]]
      : [[WALL + 0.3, W - WALL - 0.3]];
    for (const [a, b] of front) {
      for (const x of openings(a, b, 1.6, 0.6)) {
        openingAt(FloorElementType.WINDOW, { x, y: D - WALL, w: 1.6, h: WALL });
      }
    }
    const sideFrom = service ? service + 0.3 : 0.6;
    const leftFrom = block ? Math.max(sideFrom, block.y + block.h + 0.3) : sideFrom;
    for (const y of openings(leftFrom, D - 0.6, 1.4, 1)) {
      openingAt(FloorElementType.WINDOW, { x: 0, y, w: WALL, h: 1.4 });
    }
    for (const y of openings(sideFrom, D - 0.6, 1.4, 1)) {
      openingAt(FloorElementType.WINDOW, { x: W - WALL, y, w: WALL, h: 1.4 });
    }
  }
  return elements;
}

export function generateVenue(spec: VenueSpec): GeneratedVenue {
  const tpl = TEMPLATES[spec.template];
  const theme = { ...tpl.theme, ...spec.theme };
  const existing = spec.existing ?? [];
  const stairs = stairsRect(spec.floors, existing);
  const hasService = existing.some((z) =>
    z.elements.some((e) => e.type === FloorElementType.BAR || e.type === FloorElementType.KITCHEN),
  );
  // One counter and kitchen per building.
  const serviceFloor = hasService
    ? undefined
    : spec.floors.find((f) => f.level === 0 && f.kind === FloorZoneKind.INDOOR) ??
      spec.floors.find((f) => f.kind === FloorZoneKind.INDOOR);

  const taken = new Set(spec.takenNumbers);
  let nextNumber = 1;
  const newNumber = () => {
    while (taken.has(String(nextNumber))) nextNumber++;
    taken.add(String(nextNumber));
    return String(nextNumber);
  };
  const waiting = [...spec.unplaced];
  let turn = 0;

  const dropped: number[] = [];
  const adopted: Record<string, ExistingTable> = {};
  const seenLevels = new Set<number>(existing.map((z) => z.level));

  const floors = spec.floors.map((f): VenueFloorDto => {
    const { width: W, depth: D } = f;
    const outdoor = f.kind === FloorZoneKind.OUTDOOR;
    const isMain = !seenLevels.has(f.level);
    seenLevels.add(f.level);
    const block = isMain ? stairs : null;
    const service = f === serviceFloor && tpl.bar + tpl.kitchen > 0;
    const elements = perimeter(f, service ? serviceDepth(D) : 0, block);

    // Counter and kitchen along the back wall.
    let top = WALL + SIDE_MARGIN;
    if (service) {
      const S = serviceDepth(D);
      const inner = W - 2 * WALL;
      const kitchenW = inner * tpl.kitchen;
      if (kitchenW >= 0.8) {
        elements.push(
          element(
            FloorElementType.KITCHEN,
            { x: W - WALL - kitchenW, y: WALL, w: kitchenW, h: S - WALL },
            { style: { fill: '#334155' } },
          ),
        );
      }
      const barH = 0.7;
      const barW = inner * tpl.bar;
      elements.push(
        element(
          FloorElementType.BAR,
          { x: WALL + 0.3, y: S - barH, w: Math.max(0.8, barW), h: barH },
          { style: { fill: '#1e293b' } },
        ),
      );
      top = S + 0.6;
    }

    if (block) {
      elements.push(
        element(FloorElementType.STAIRS, block, {
          style: { fill: '#e2e8f0', stroke: '#94a3b8', strokeWidth: 2 },
        }),
      );
    }

    // Tables: existing unplaced ones first, then new ones.
    const want = Math.max(0, Math.min(TABLES_MAX, Math.floor(f.tableCount)));
    const own = waiting.slice(0, want);
    const candidates = Array.from({ length: want }, (_, i) => {
      const existing = own[i];
      const capacity =
        existing?.capacity ?? tpl.capacities[turn++ % tpl.capacities.length];
      return { existing, capacity, ...tableFootprint(capacity, tpl.small) };
    });
    const area: Rect = {
      x: WALL + SIDE_MARGIN,
      y: top,
      w: W - 2 * (WALL + SIDE_MARGIN),
      h: D - WALL - FRONT_AISLE - top,
    };
    const placed = area.w > 0 && area.h > 0 ? packRows(candidates, area, block) : [];
    dropped.push(want - placed.length);

    const tables = placed.map(({ index, x, y }): VenueTableDto => {
      const c = candidates[index];
      const geometry = {
        posX: u(x),
        posY: u(y),
        width: u(c.w),
        height: u(c.h),
        rotation: 0,
        shape: c.shape,
      };
      if (c.existing) {
        adopted[c.existing.id] = c.existing;
        return { id: c.existing.id, ...geometry };
      }
      return { number: newNumber(), capacity: c.capacity, ...geometry };
    });
    for (const id of Object.keys(adopted)) {
      const i = waiting.findIndex((t) => t.id === id);
      if (i >= 0) waiting.splice(i, 1);
    }

    // Greenery in the front corners, which the front aisle keeps free.
    if (spec.template !== 'EMPTY') {
      const p = 0.45;
      for (const x of [WALL + 0.1, W - WALL - 0.1 - p]) {
        elements.push(
          element(
            FloorElementType.PLANT,
            { x, y: D - WALL - 0.1 - p, w: p, h: p },
            { style: { fill: '#15803d' } },
          ),
        );
      }
    }

    return {
      name: f.name.trim(),
      kind: f.kind,
      level: f.level,
      canvasWidth: Math.round(W * UNITS_PER_METER),
      canvasHeight: Math.round(D * UNITS_PER_METER),
      gridSize: 20,
      unitsPerMeter: UNITS_PER_METER,
      wallHeight: 3,
      theme: outdoor ? { ...theme, floor: f.level > 0 ? 'WOOD' : 'STONE' } : theme,
      elements,
      tables,
    };
  });

  return { floors, dropped, adopted };
}
