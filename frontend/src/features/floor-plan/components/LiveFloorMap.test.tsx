import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FloorZoneKind, TableStatus, type FloorPlanTable, type FloorZone } from '../../../types';
import type { TableAlert } from '../venueAlerts';

/** What the two pictures were last asked to show. */
const seen3d = vi.fn();
const seen2d = vi.fn();
let calls: TableAlert[] = [];
vi.mock('../venue3d/Venue3D', () => ({
  default: (p: unknown) => {
    seen3d(p);
    return <div data-testid="3d" />;
  },
}));
vi.mock('./LivePlan2D', () => ({
  default: (p: unknown) => {
    seen2d(p);
    return <div data-testid="2d" />;
  },
}));
vi.mock('../../../hooks/useCountryProfile', () => ({ useCountryProfile: () => ({ currency: 'TRY' }) }));
vi.mock('../useFloorPlanSocket', () => ({ useFloorPlanSocket: () => undefined }));
vi.mock('../useVenueAlerts', () => ({ useVenueAlerts: () => calls }));

const table = (id: string): FloorPlanTable => ({
  id, number: id, capacity: 2, status: TableStatus.OCCUPIED, posX: 100, posY: 100, width: 70, height: 70, rotation: 0, activeOrderCount: 1,
} as FloorPlanTable);
const zone = (id: string, tables: string[]): FloorZone => ({
  id, name: id, sortOrder: 0, kind: FloorZoneKind.INDOOR, canvasWidth: 1000, canvasHeight: 800, gridSize: 20, backgroundOpacity: 1,
  unitsPerMeter: 100, level: 0, wallHeight: 3, elements: [], tables: tables.map(table),
});
const plan = { zones: [zone('Salon', ['1', '2']), zone('Bahçe', ['11'])], unplacedTables: [] };
vi.mock('../floorPlanApi', () => ({ useFloorPlan: () => ({ data: plan, isLoading: false }) }));

import LiveFloorMap from './LiveFloorMap';

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  calls = [];
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    disconnect() {}
  });
});

describe('LiveFloorMap', () => {
  it('shows in both views which table is calling, and in which area', () => {
    calls = [{ id: 'b', kind: 'bill', tableId: '11', tableNumber: '11', since: '2026-12-22T19:00:00Z' }];
    render(<LiveFloorMap />);
    const told = (seen: typeof seen2d) => [...(seen.mock.lastCall![0] as { alerts: Map<string, string> }).alerts];
    expect(told(seen2d)).toEqual([['11', 'bill']]);
    fireEvent.click(screen.getByRole('button', { name: '3D' }));
    expect(told(seen3d)).toEqual([['11', 'bill']]);
    const dot = (name: RegExp) => screen.getByRole('button', { name }).querySelector('.rounded-full');
    expect(dot(/Bahçe/)).not.toBeNull();
    expect(dot(/Salon/)).toBeNull();
  });
});
