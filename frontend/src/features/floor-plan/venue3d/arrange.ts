import type { PlacedZone } from './building';

/**
 * Which zones a view shows, and how: `open` can be looked into, `closed` is a
 * storey underneath with its roof on, `stacked` storeys hang apart so that
 * all of them can be looked into at once.
 */
export type ZoneMode = 'open' | 'closed' | 'stacked';

export interface ShownZone {
  placed: PlacedZone;
  /** Height of the floor in this view. */
  y: number;
  mode: ZoneMode;
}

export interface Focus {
  zoneId: string | null;
  /** Everything on this storey. */
  level?: number | null;
}

export interface Arrangement {
  shown: ShownZone[];
  /** The zones the camera frames. */
  framed: ShownZone[];
  /** The lowest storey on show is the one on the ground: a street may run past it. */
  street: boolean;
}

/** One zone by itself, or the whole building: editor, previews, till. */
export function arrangeStudio(placed: PlacedZone[], zoneId: string | null): Arrangement {
  const one = placed.filter((p) => p.zone.id === zoneId);
  if (one.length) return only(one.map((p) => ({ placed: { ...p, x: 0, y: 0 }, y: 0, mode: 'open' })));
  if (placed.length < 2) return only(placed.map((p) => ({ placed: { ...p, x: 0, y: 0 }, y: 0, mode: 'open' })));
  // Rooms side by side need no pulling apart: their back walls may stand.
  if (levelsOf(placed).length === 1) return only(placed.map((p) => ({ placed: p, y: 0, mode: 'open' })));
  return only(apart(placed));
}

/** The venue where it stands: neighbours of the chosen storey stay in sight. */
export function arrangeVenue(placed: PlacedZone[], focus: Focus): Arrangement {
  const levels = levelsOf(placed);
  const one = placed.find((p) => p.zone.id === focus.zoneId);
  const level = one?.zone.level ?? focus.level ?? (levels.length === 1 ? levels[0] : null);
  if (level === null || !levels.includes(level)) {
    const shown = apart(placed);
    return { shown, framed: shown, street: levels[0] === 0 };
  }
  const shown = placed
    // From a cellar one sees the cellar; the ground is in the way of the rest.
    .filter((p) => p.zone.level === level || (level > 0 && p.zone.level >= 0 && p.zone.level < level))
    .map((p): ShownZone => ({ placed: p, y: level < 0 ? 0 : p.elevation, mode: p.zone.level === level ? 'open' : 'closed' }));
  const open = shown.filter((s) => s.mode === 'open');
  return { shown, framed: one ? open.filter((s) => s.placed === one) : open, street: levelsOf(shown.map((s) => s.placed))[0] === 0 };
}

const only = (shown: ShownZone[]): Arrangement => ({ shown, framed: shown, street: false });
const levelsOf = (placed: PlacedZone[]) => [...new Set(placed.map((p) => p.zone.level))].sort((a, b) => a - b);

/** Storeys pulled far enough apart to look into each one from the camera. */
function apart(placed: PlacedZone[]): ShownZone[] {
  const levels = levelsOf(placed);
  const gap = Math.max(2.4, 0.5 * Math.max(0, ...placed.map((p) => p.depth)));
  return placed.map((p) => ({ placed: p, y: p.elevation + levels.indexOf(p.zone.level) * gap, mode: 'stacked' }));
}
