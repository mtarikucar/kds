import {
  FloorElementType, FloorZoneKind, TableShape, TableStatus,
  type FloorElement, type FloorPlanTable, type FloorTheme, type FloorZone,
} from '../../types';
import type { SceneTable } from './model';

/**
 * The restaurant of the public pages as the product itself stores one: a plan
 * of a hall and a terrace. What a visitor plays with here is the same 3D venue
 * that an owner draws, with rules of its own (`model.ts`).
 *
 * Metres. Tables are placed around the middle of the hall, the plan begins at
 * its back left corner.
 */
const HALL = { width: 14, depth: 10 };
const TERRACE = { width: 14, depth: 4 };
/** From the middle of the hall to the corner where the plan begins. */
export const ORIGIN = { x: HALL.width / 2, z: HALL.depth / 2 };

const { WALL, DOOR, WINDOW, BAR, KITCHEN, PLANT, RECT, DECOR } = FloorElementType;
const THICK = 0.18;
type Piece = [type: FloorElementType, x: number, y: number, width: number, depth: number, height?: number];

const hall: Piece[] = [
  [WALL, 0, 0, HALL.width, THICK],
  [WALL, 0, 0, THICK, HALL.depth],
  [WALL, HALL.width - THICK, 0, THICK, HALL.depth],
  [WALL, 0, HALL.depth - THICK, HALL.width, THICK],
  [WINDOW, 0, 1.5, THICK, 1.9],
  [WINDOW, 0, 5.9, THICK, 2.4],
  [WINDOW, HALL.width - THICK, 3.4, THICK, 2.2],
  [WINDOW, HALL.width - THICK, 6.8, THICK, 2.2],
  [WINDOW, 1.2, HALL.depth - THICK, 3.6, THICK],
  [WINDOW, 9.2, HALL.depth - THICK, 3.6, THICK],
  [DOOR, 6, HALL.depth - THICK, 2, THICK],
  [BAR, 0.9, 1.5, 4.6, 0.65],
  [RECT, 6.3, 0.2, 1.5, 0.42],
  [KITCHEN, 8.4, 0.2, 5.4, 2.5],
  [PLANT, 0.35, 3.55, 0.75, 0.75],
  [PLANT, 13.05, 3.6, 0.7, 0.7],
  [PLANT, 0.35, 9.0, 0.7, 0.7],
  [PLANT, 13.0, 9.0, 0.7, 0.7],
  [DECOR, 6.15, 4.1, 1.7, 3.6],
];
const HEDGE = 0.9;
const terrace: Piece[] = [
  [WALL, 0, TERRACE.depth - 0.25, TERRACE.width, 0.25, HEDGE],
  [WALL, 0, 0, 0.25, TERRACE.depth, HEDGE],
  [WALL, TERRACE.width - 0.25, 0, 0.25, TERRACE.depth, HEDGE],
  [DOOR, 5.9, TERRACE.depth - 0.25, 2.2, 0.25],
  [PLANT, 5.0, 0.3, 0.75, 0.75],
  [PLANT, 8.25, 0.3, 0.75, 0.75],
];

const units = (n: number) => Math.round(n * 100);
const SIZE: Record<SceneTable['shape'], [width: number, depth: number, shape: TableShape]> = {
  rect: [1.35, 0.85, TableShape.RECT],
  round: [0.98, 0.98, TableShape.ROUND],
  duo: [0.7, 0.7, TableShape.ROUND],
};

export const tableId = (no: number) => `masa-${no}`;

/** Hall and terrace with every table free. */
export function planOf(tables: SceneTable[]): FloorZone[] {
  const zone = (id: string, name: string, kind: FloorZoneKind, y: number, size: typeof HALL, pieces: Piece[], theme: FloorTheme, own: SceneTable[]): FloorZone => ({
    id, name, kind, theme, sortOrder: y ? 1 : 0, level: 0, wallHeight: 3, unitsPerMeter: 100, gridSize: 20, backgroundOpacity: 1,
    canvasWidth: units(size.width), canvasHeight: units(size.depth), originX: 0, originY: y,
    elements: pieces.map(([type, x, z, w, d, height], i): FloorElement => ({
      id: `${id}-${i}`, zoneId: id, type, x: units(x), y: units(z), width: units(w), height: units(d), rotation: 0, zIndex: 0,
      style: height ? { height } : undefined,
    })),
    tables: own.map((t): FloorPlanTable => {
      const [w, d, tableShape] = SIZE[t.shape];
      return {
        id: tableId(t.no), number: String(t.no), capacity: t.seats, zoneId: id, tableShape, rotation: 0,
        posX: units(t.x + ORIGIN.x - w / 2), posY: units(t.z + ORIGIN.z - y - d / 2), width: units(w), height: units(d),
        status: TableStatus.AVAILABLE, activeOrderCount: 0,
      };
    }),
  });
  const inside = (t: SceneTable) => t.z < HALL.depth / 2;
  return [
    zone('salon', 'Salon', FloorZoneKind.INDOOR, 0, HALL, hall, { floor: 'WOOD', furniture: 'WARM' }, tables.filter(inside)),
    zone('teras', 'Teras', FloorZoneKind.OUTDOOR, HALL.depth, TERRACE, terrace, { floor: 'STONE', furniture: 'WARM' }, tables.filter((t) => !inside(t))),
  ];
}
