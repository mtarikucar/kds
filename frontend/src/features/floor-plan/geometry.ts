import { TableShape } from '../../types';

/** Round a value to the nearest grid line. gridSize<=0 disables snapping. */
export const snap = (value: number, gridSize: number): number =>
  gridSize > 0 ? Math.round(value / gridSize) * gridSize : value;

export const snapPoint = (
  p: { x: number; y: number },
  gridSize: number,
): { x: number; y: number } => ({ x: snap(p.x, gridSize), y: snap(p.y, gridSize) });

export const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

// Geometry bounds — MUST mirror the backend bulk-layout DTO
// (save-layout.dto.ts / table-spatial.dto.ts). The editor keeps its working
// copy inside these so a drag/resize/rotate can never push a value the
// fail-closed PATCH /floor-plan/layout would reject 400 (which now rolls back
// the WHOLE save). Math.abs guards a Transformer flip producing a negative size.
export const COORD_MIN = -2000;
export const COORD_MAX = 12000;
export const TABLE_MIN_SIZE = 10;
export const TABLE_MAX_SIZE = 2000;
export const ELEMENT_MIN_SIZE = 1;
export const ELEMENT_MAX_SIZE = 12000;

export const clampCoord = (v: number): number => clamp(v, COORD_MIN, COORD_MAX);
export const clampTableSize = (v: number): number =>
  clamp(Math.abs(v), TABLE_MIN_SIZE, TABLE_MAX_SIZE);
export const clampElementSize = (v: number): number =>
  clamp(Math.abs(v), ELEMENT_MIN_SIZE, ELEMENT_MAX_SIZE);

/** Normalize any (possibly cumulative Konva) rotation into [0,360) ⊂ [-360,360]. */
export const normalizeRotation = (r: number): number =>
  Number.isFinite(r) ? ((r % 360) + 360) % 360 : 0;

/** Keep a placed item's top-left inside the canvas bounds. */
export const clampToCanvas = (
  x: number,
  y: number,
  w: number,
  h: number,
  canvasWidth: number,
  canvasHeight: number,
): { x: number; y: number } => ({
  x: clamp(x, 0, Math.max(0, canvasWidth - w)),
  y: clamp(y, 0, Math.max(0, canvasHeight - h)),
});

/**
 * Seat marker positions (local coords relative to the table's top-left box of
 * size w×h) for a table of the given shape + capacity. Used to draw the little
 * seat dots around a table so the floor plan reads like a real seating chart.
 *
 * ROUND: evenly spaced on a circle just outside the table.
 * SQUARE/RECT: distributed across the four edges proportional to edge length,
 * so a long rectangle gets more seats on its long sides.
 */
export function computeSeatPositions(
  shape: TableShape,
  w: number,
  h: number,
  capacity: number,
): { x: number; y: number }[] {
  const n = Math.max(0, Math.floor(capacity));
  if (n === 0) return [];

  const cx = w / 2;
  const cy = h / 2;
  const gap = 10; // distance of the seat dot beyond the table edge

  if (shape === TableShape.ROUND) {
    const r = Math.max(w, h) / 2 + gap;
    return Array.from({ length: n }, (_, i) => {
      // start at the top (-90°) and go clockwise
      const angle = (-Math.PI / 2) + (i * 2 * Math.PI) / n;
      return { x: cx + r * Math.cos(angle), y: cy + r * Math.sin(angle) };
    });
  }

  // Rectangular: split seats across edges proportional to their length.
  const perimeterTop = w;
  const perimeterBottom = w;
  const perimeterLeft = h;
  const perimeterRight = h;
  const total = perimeterTop + perimeterBottom + perimeterLeft + perimeterRight;
  // Degenerate (w=0 & h=0) table: total=0 would make every share NaN and drop
  // all seats. Bail to no seats rather than render garbage. (Size clamping in
  // the store keeps real tables ≥ min, so this is a pure safety net.)
  if (total <= 0) return [];

  // Largest-remainder apportionment so the counts sum exactly to n.
  const rawShares = [
    (n * perimeterTop) / total,
    (n * perimeterRight) / total,
    (n * perimeterBottom) / total,
    (n * perimeterLeft) / total,
  ];
  const floors = rawShares.map((s) => Math.floor(s));
  let remaining = n - floors.reduce((a, b) => a + b, 0);
  // Ties go to the opposite edge first (top, bottom, right, left) so a square
  // two-seater faces its guests across the table instead of around a corner.
  const TIE_ORDER = [0, 2, 1, 3];
  const order = rawShares
    .map((s, i) => ({ i, frac: s - Math.floor(s) }))
    .sort((a, b) => b.frac - a.frac || TIE_ORDER[a.i] - TIE_ORDER[b.i]);
  const counts = [...floors];
  for (const { i } of order) {
    if (remaining <= 0) break;
    counts[i] += 1;
    remaining -= 1;
  }

  const [top, right, bottom, left] = counts;
  const out: { x: number; y: number }[] = [];
  // top edge (left→right)
  for (let i = 0; i < top; i++) {
    out.push({ x: ((i + 1) * w) / (top + 1), y: -gap });
  }
  // right edge (top→bottom)
  for (let i = 0; i < right; i++) {
    out.push({ x: w + gap, y: ((i + 1) * h) / (right + 1) });
  }
  // bottom edge (right→left)
  for (let i = 0; i < bottom; i++) {
    out.push({ x: w - ((i + 1) * w) / (bottom + 1), y: h + gap });
  }
  // left edge (bottom→top)
  for (let i = 0; i < left; i++) {
    out.push({ x: -gap, y: h - ((i + 1) * h) / (left + 1) });
  }
  return out;
}

/** Direction a seat faces away from the table, in the table's own frame. */
export function seatOutward(shape: TableShape, w: number, h: number, p: { x: number; y: number }): [number, number] {
  if (shape === TableShape.ROUND) {
    const l = Math.hypot(p.x - w / 2, p.y - h / 2) || 1;
    return [(p.x - w / 2) / l, (p.y - h / 2) / l];
  }
  if (p.y < 0) return [0, -1];
  if (p.y > h) return [0, 1];
  return p.x < 0 ? [-1, 0] : [1, 0];
}

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Where a new table of this size can stand without touching anything: the free
 * spot nearest to the middle of the hall, or the middle itself in a full one.
 */
export function freeSpot(
  hall: { canvasWidth: number; canvasHeight: number; gridSize: number },
  size: { width: number; height: number },
  taken: Box[],
): { x: number; y: number } {
  const middle = { x: (hall.canvasWidth - size.width) / 2, y: (hall.canvasHeight - size.height) / 2 };
  // Room for the chairs.
  const gap = size.width / 2;
  const step = size.width / 2;
  let best: { x: number; y: number } | null = null;
  let nearest = Infinity;
  for (let y = gap; y + size.height + gap <= hall.canvasHeight; y += step) {
    for (let x = gap; x + size.width + gap <= hall.canvasWidth; x += step) {
      const p = snapPoint({ x, y }, hall.gridSize);
      const far = Math.hypot(p.x - middle.x, p.y - middle.y);
      if (far >= nearest) continue;
      if (taken.some((b) => p.x < b.x + b.width + gap && b.x < p.x + size.width + gap && p.y < b.y + b.height + gap && b.y < p.y + size.height + gap)) continue;
      best = p;
      nearest = far;
    }
  }
  return best ?? snapPoint(middle, hall.gridSize);
}
