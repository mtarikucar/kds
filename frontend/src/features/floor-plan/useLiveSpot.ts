import { useMemo } from 'react';
import { FloorElementType, type FloorPlan, type FloorZone } from '../../types';
import { useFloorPlan } from './floorPlanApi';
import { withShell } from './shell';

/** A place in the venue worth a look from another page. */
export type Spot = 'kitchen' | 'bar' | { tableId: string };

const TYPES = {
  kitchen: [FloorElementType.KITCHEN, FloorElementType.BAR],
  bar: [FloorElementType.BAR, FloorElementType.KITCHEN],
};

/** Which piece of which area that is: a kitchen stands in for a missing bar, and the other way round. */
export function findSpot(plan: FloorPlan, spot: Spot): { zone: FloorZone; id: string } | null {
  if (typeof spot === 'object') {
    const zone = plan.zones.find((z) => z.tables.some((t) => t.id === spot.tableId));
    return zone ? { zone, id: spot.tableId } : null;
  }
  for (const type of TYPES[spot]) {
    for (const zone of plan.zones) {
      const element = zone.elements.find((e) => e.type === type);
      if (element) return { zone, id: element.id };
    }
  }
  return null;
}

/** `null`: there is no such place in this venue; `undefined`: not known yet. */
export function useLiveSpot(spot: Spot) {
  const { data: plan, isLoading } = useFloorPlan();
  const key = typeof spot === 'object' ? spot.tableId : spot;
  return useMemo(() => {
    if (!plan) return isLoading ? undefined : null;
    const found = findSpot(plan, spot);
    return found && { id: found.id, level: found.zone.level, zones: plan.zones.map(withShell) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan, isLoading, key]);
}
