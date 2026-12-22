import { FloorZoneKind, type FloorZone, type FurnitureStyle } from '../../types';

/** Colours of a venue, the same in 2D and in 3D. */
export interface FurniturePalette {
  top: string;
  leg: string;
  chair: string;
  bar: string;
  barTop: string;
  /** The wall behind the counter, and small touches. */
  accent: string;
  /** Slab under the floor. */
  base: string;
}

const FURNITURE: Record<FurnitureStyle, FurniturePalette> = {
  WARM: { top: '#8a4a2c', leg: '#3a1a2c', chair: '#d9512c', bar: '#0f6f72', barTop: '#f6e7d5', accent: '#c9553a', base: '#8e3b2f' },
  DARK: { top: '#6d4029', leg: '#231a1c', chair: '#8f3a34', bar: '#27424a', barTop: '#d9b88a', accent: '#35525a', base: '#5b3430' },
  LIGHT: { top: '#e2c79c', leg: '#b9bec4', chair: '#7fae9c', bar: '#f1ede4', barTop: '#b98d5e', accent: '#8fb0a2', base: '#a97c5c' },
  COLORFUL: { top: '#fbfbf7', leg: '#30343b', chair: '#f2a51a', bar: '#d9342b', barTop: '#fff4dc', accent: '#0f8b8d', base: '#9c3a30' },
};
/** The same style out of doors: lighter tables, other chairs. */
const GARDEN: Record<FurnitureStyle, Partial<FurniturePalette>> = {
  WARM: { top: '#fff1e0', chair: '#0f8b8d' },
  DARK: { top: '#ecdcc6', chair: '#3d6f6b' },
  LIGHT: { top: '#fffaf4', chair: '#e5a04a' },
  COLORFUL: { chair: '#0f8b8d' },
};
export const DEFAULT_WALL = '#efe0cf';

export function paletteOf(zone: FloorZone): FurniturePalette {
  const style = zone.theme?.furniture && FURNITURE[zone.theme.furniture] ? zone.theme.furniture : 'WARM';
  return zone.kind === FloorZoneKind.OUTDOOR ? { ...FURNITURE[style], ...GARDEN[style] } : FURNITURE[style];
}

export const GREENS = ['#4d8a4a', '#6aa454', '#3f7a48', '#7fb35c'];
