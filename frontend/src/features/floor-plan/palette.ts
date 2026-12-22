import { FloorZoneKind, type FloorMaterial, type FloorZone, type FurnitureStyle } from '../../types';

/** Colours of a venue, the same in 2D and in 3D: white walls, natural wood, quiet cloth. */
export interface FurniturePalette {
  /** Table tops. */
  top: string;
  /** Shelves, frames, doors and everything else made of wood. */
  wood: string;
  leg: string;
  chair: string;
  bar: string;
  barTop: string;
  /** The wall at the back, the one made to be looked at. */
  accent: string;
  /** Lamp shades. */
  shade: string;
  rug: string;
}

const FURNITURE: Record<FurnitureStyle, FurniturePalette> = {
  WARM: { top: '#cda679', wood: '#cda679', leg: '#2f2d2c', chair: '#b7705a', bar: '#cda679', barTop: '#f1ece3', accent: '#b8846f', shade: '#fffaf0', rug: '#b5654a' },
  DARK: { top: '#7d5439', wood: '#7d5439', leg: '#2f2d2c', chair: '#55685d', bar: '#7d5439', barTop: '#3a3837', accent: '#56665e', shade: '#c79a52', rug: '#55685d' },
  LIGHT: { top: '#e2c9a2', wood: '#e2c9a2', leg: '#e9e6df', chair: '#a9b8a4', bar: '#e2c9a2', barTop: '#f6f3ec', accent: '#f1ece4', shade: '#f4f0e8', rug: '#c9b79c' },
  COLORFUL: { top: '#f4efe6', wood: '#cda679', leg: '#2f2d2c', chair: '#dba03c', bar: '#3f8a8c', barTop: '#f1ece3', accent: '#5aa3a0', shade: '#dba03c', rug: '#3f8a8c' },
};

/** The style somebody chose, or the one a venue starts with. */
export function furnitureOf(zone: Pick<FloorZone, 'theme'>): FurnitureStyle {
  const style = zone.theme?.furniture;
  return style && FURNITURE[style] ? style : 'WARM';
}
export const paletteOf = (zone: Pick<FloorZone, 'theme'>): FurniturePalette => FURNITURE[furnitureOf(zone)];

export const FLOOR_TINT: Record<FloorMaterial, string> = { WOOD: '#d5c4ad', TILE: '#ded8cd', CONCRETE: '#c4beb4', STONE: '#d3c9ba', GRASS: '#8eb062' };
export function floorOf(zone: Pick<FloorZone, 'theme' | 'kind'>): FloorMaterial {
  const floor = zone.theme?.floor;
  return floor && FLOOR_TINT[floor] ? floor : zone.kind === FloorZoneKind.OUTDOOR ? 'STONE' : 'WOOD';
}

export const DEFAULT_WALL = '#f4f0ea';
/** Offered to choose from: chalk, sand, honey, sage, mist, clay, brick, slate. */
export const WALL_COLORS = [DEFAULT_WALL, '#e6d8c3', '#e3c587', '#b9c4ac', '#aebfcb', '#d9a68b', '#b56a50', '#8f9296'];

export const GREENS = ['#3f7d3c', '#4f9148', '#5da352', '#357036'];

/** What a venue stands in front of: a photographer's plain backdrop, by day and in the evening. */
export const BACKDROP = 'radial-gradient(ellipse 85% 80% at 50% 42%, #e3ddd5, #d3cbc1 62%, #c5bcb1)';
export const EVENING_BACKDROP = 'radial-gradient(ellipse 85% 80% at 50% 42%, #575061, #3d3746 62%, #2b2733)';
