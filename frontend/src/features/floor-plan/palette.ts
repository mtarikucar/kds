import { FloorZoneKind, type FloorMaterial, type FloorZone, type FurnitureStyle } from '../../types';

/** Colours of a venue, the same in 2D and in 3D: white walls, natural wood, leather. */
export interface FurniturePalette {
  /** Table tops, shelves, the top of the bar. */
  wood: string;
  /** Chair backs, benches, planters. */
  dark: string;
  leg: string;
  /** Seats of chairs and stools. */
  chair: string;
  /** The long seat along a wall. */
  bench: string;
  /** Fronts of the bar and of cupboards. */
  front: string;
  /** The wall at the back, the one made to be looked at. */
  accent: string;
  rug: string;
}

const FURNITURE: Record<FurnitureStyle, FurniturePalette> = {
  WARM: { wood: '#cfa97f', dark: '#a97b51', leg: '#2f2b2a', chair: '#8a5a42', bench: '#a4573c', front: '#e6dacb', accent: '#996d5b', rug: '#a4573c' },
  DARK: { wood: '#a27753', dark: '#6b4a34', leg: '#262322', chair: '#4d6055', bench: '#465a4e', front: '#4a5a52', accent: '#66756c', rug: '#4d6055' },
  LIGHT: { wood: '#e0c8a4', dark: '#cdb088', leg: '#3a3634', chair: '#aab49c', bench: '#b3bca6', front: '#eee7dc', accent: '#e4ddd2', rug: '#b9a98f' },
  COLORFUL: { wood: '#d2ac81', dark: '#a97b51', leg: '#2f2b2a', chair: '#cf9a3f', bench: '#2f7a7a', front: '#3d8685', accent: '#6fa39d', rug: '#2f7a7a' },
};

/** The style somebody chose, or the one a venue starts with. */
export function furnitureOf(zone: Pick<FloorZone, 'theme'>): FurnitureStyle {
  const style = zone.theme?.furniture;
  return style && FURNITURE[style] ? style : 'WARM';
}
export const paletteOf = (zone: Pick<FloorZone, 'theme'>): FurniturePalette => FURNITURE[furnitureOf(zone)];

export const FLOOR_TINT: Record<FloorMaterial, string> = { WOOD: '#c9b6a6', TILE: '#d3c5b4', CONCRETE: '#c4bcb4', STONE: '#c8bdaf', GRASS: '#849e5a' };
export function floorOf(zone: Pick<FloorZone, 'theme' | 'kind'>): FloorMaterial {
  const floor = zone.theme?.floor;
  return floor && FLOOR_TINT[floor] ? floor : zone.kind === FloorZoneKind.OUTDOOR ? 'STONE' : 'WOOD';
}

export const DEFAULT_WALL = '#e9e4e0';
/** Offered to choose from: chalk, sand, honey, sage, mist, clay, brick, slate. */
export const WALL_COLORS = [DEFAULT_WALL, '#e0d0ba', '#d9ba7e', '#b3bda6', '#a9b8c2', '#cf9d84', '#a8644c', '#8b8d8e'];

export const GREENS = ['#4b7d38', '#5f8f3c', '#6a9a45', '#3c6a30'];

/** What a venue stands in front of: a photographer's plain backdrop, by day and in the evening. */
export const BACKDROP = 'linear-gradient(180deg, #d5dad3, #e1e5df 52%, #eceee9)';
export const EVENING_BACKDROP = 'linear-gradient(180deg, #2b3631, #36433d 52%, #47554e)';
