import { FloorElementType, FloorZoneKind, type FloorElement, type FloorZone } from '../../types';
import { perimeter } from './venue3d/venueGenerator';

/**
 * A hall nobody has drawn a wall in yet still has walls: the edges of its
 * plan. Live views show it with those, a door and windows, so that a handful
 * of tables reads as a room. The editor shows only what is really drawn, and
 * the first wall drawn there takes over.
 */
export function withShell(zone: FloorZone): FloorZone {
  if (zone.kind === FloorZoneKind.OUTDOOR || zone.elements.some((e) => e.type === FloorElementType.WALL)) return zone;
  const s = zone.unitsPerMeter > 0 ? zone.unitsPerMeter : 100;
  const shell = perimeter({ kind: zone.kind, level: zone.level, width: zone.canvasWidth / s, depth: zone.canvasHeight / s });
  // The generator draws in centimetres.
  const k = s / 100;
  const walls = shell.map((e, i): FloorElement => ({
    ...e,
    id: `${zone.id}-shell-${i}`,
    zoneId: zone.id,
    x: e.x! * k,
    y: e.y! * k,
    width: e.width! * k,
    height: e.height! * k,
    rotation: 0,
    zIndex: e.zIndex ?? 0,
  }));
  return { ...zone, elements: [...walls, ...zone.elements] };
}
