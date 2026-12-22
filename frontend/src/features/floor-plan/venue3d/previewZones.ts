import { FloorZoneKind, TableStatus, type FloorZone, type VenueFloorDto } from '../../../types';
import type { ExistingTable } from './venueGenerator';

/** The generated plan as zones, so the live preview is the real renderer. */
export function toZones(floors: VenueFloorDto[], adopted: Record<string, ExistingTable>): FloorZone[] {
  return floors.map((f, i) => {
    const id = `preview-${i}`;
    return {
      id,
      name: f.name,
      sortOrder: i,
      kind: f.kind ?? FloorZoneKind.INDOOR,
      canvasWidth: f.canvasWidth!,
      canvasHeight: f.canvasHeight!,
      gridSize: 20,
      backgroundOpacity: 1,
      unitsPerMeter: f.unitsPerMeter!,
      level: f.level ?? 0,
      wallHeight: f.wallHeight ?? 3,
      theme: f.theme,
      elements: f.elements.map((e, k) => ({
        id: `${id}-e${k}`, zoneId: id, type: e.type, x: e.x!, y: e.y!, width: e.width!, height: e.height!,
        rotation: e.rotation ?? 0, style: e.style, zIndex: e.zIndex ?? 0,
      })),
      tables: f.tables.map((tb, k) => {
        const known = 'id' in tb ? adopted[tb.id] : tb;
        return {
          id: `${id}-t${k}`, number: known.number, capacity: known.capacity, status: TableStatus.AVAILABLE, zoneId: id,
          posX: tb.posX, posY: tb.posY, width: tb.width, height: tb.height, rotation: tb.rotation,
          tableShape: tb.shape, activeOrderCount: 0,
        };
      }),
    };
  });
}
