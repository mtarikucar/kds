import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FloorZoneKind, TableStatus, type FloorPlanTable, type FloorZone } from '../../../types';
import type { AlertKind } from '../venueAlerts';
import type { Inset } from './LivePlan2D';

/** What the two pictures were last asked to show. */
const seen3d = vi.fn();
const seen2d = vi.fn();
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

import VenueStage from './VenueStage';

const table = (id: string): FloorPlanTable => ({
  id, number: id, capacity: 2, status: TableStatus.AVAILABLE, posX: 100, posY: 100, width: 70, height: 70, rotation: 0, activeOrderCount: 0,
} as FloorPlanTable);
const zone = (id: string, level: number, tables: string[], kind = FloorZoneKind.INDOOR): FloorZone => ({
  id, name: id, sortOrder: 0, kind, canvasWidth: 1000, canvasHeight: 800, gridSize: 20, backgroundOpacity: 1,
  unitsPerMeter: 100, level, wallHeight: 3, elements: [], tables: tables.map(table),
});
const zones = [zone('Salon', 0, ['1', '2']), zone('Bahçe', 0, ['11'], FloorZoneKind.OUTDOOR), zone('Üst kat', 1, ['21'])];

let width = 1200;
beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  width = 1200;
  vi.stubGlobal('ResizeObserver', class {
    constructor(private tell: (e: unknown[]) => void) {}
    observe() {
      this.tell([{ contentRect: { width, height: 800 } }]);
    }
    disconnect() {}
  });
});

interface Shown {
  focusZoneId: string | null;
  focusLevel: number | null;
  inset: { top: number; bottom: number };
  onUnavailable: (reason: string) => void;
}
const last3d = () => seen3d.mock.lastCall![0] as Shown;
const last2d = () => seen2d.mock.lastCall![0] as { zone: FloorZone; insets: Inset[] };
const stage = (p: Partial<Parameters<typeof VenueStage>[0]> = {}) => (
  <VenueStage zones={zones} selectedId={null} onTableClick={vi.fn()} hud={<p>hud</p>} dock={<p>dock</p>} {...p} />
);
const button = (name: RegExp | string) => screen.getByRole('button', { name });

describe('VenueStage', () => {
  it('opens in 3D on everything of the ground floor', () => {
    render(stage());
    expect(last3d()).toMatchObject({ focusZoneId: null, focusLevel: 0 });
    expect(button('Salon')).toHaveAttribute('aria-pressed', 'true');
    expect(button('Bahçe')).toHaveAttribute('aria-pressed', 'true');
    expect(button('Üst kat')).toHaveAttribute('aria-pressed', 'false');
  });

  it('goes to an area, back to its storey on a second tap, and to the whole building', () => {
    render(stage());
    fireEvent.click(button('Bahçe'));
    expect(last3d()).toMatchObject({ focusZoneId: 'Bahçe' });
    fireEvent.click(button('Bahçe'));
    expect(last3d()).toMatchObject({ focusZoneId: null, focusLevel: 0 });
    fireEvent.click(button(/wholeBuilding|whole building|bütün bina/i));
    expect(last3d()).toMatchObject({ focusZoneId: null, focusLevel: null });
  });

  it('follows a table that was picked elsewhere on the page', () => {
    const { rerender } = render(stage());
    rerender(stage({ selectedId: '21' }));
    expect(last3d()).toMatchObject({ focusZoneId: null, focusLevel: 1 });
    fireEvent.click(button('2D'));
    expect(last2d().zone.name).toBe('Üst kat');
  });

  it('remembers 2D, and falls back to it with a reason when 3D gives up', () => {
    const { unmount } = render(stage());
    act(() => last3d().onUnavailable('failed'));
    expect(screen.getByTestId('2d')).toBeInTheDocument();
    expect(screen.getByRole('status')).toBeInTheDocument();
    unmount();
    render(stage());
    expect(screen.getByTestId('3d')).toBeInTheDocument();
    fireEvent.click(button('2D'));
    expect(localStorage.getItem('dashboard.venueView')).toBe('2d');
  });

  it('keeps the plan beside the panels when there is room, below them when not', () => {
    localStorage.setItem('dashboard.venueView', '2d');
    const hud = <div><p>name</p><p>calls</p></div>;
    const wide = render(stage({ hud }));
    expect(last2d().insets).toHaveLength(3);
    expect(last2d().insets.some((i) => i.left > 0)).toBe(true);
    wide.unmount();

    // A phone, or a tablet next to an open side menu.
    width = 560;
    render(stage({ hud }));
    expect(last2d().insets.every((i) => i.left === 0 && i.right === 0 && i.top > 0)).toBe(true);
    // The floors lie along the bottom there, on top of the ways to other pages.
    const floors = screen.getByRole('navigation');
    expect(floors.compareDocumentPosition(screen.getByText('dock')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(last2d().insets[0].bottom).toBeGreaterThan(120);
  });

  it('marks the areas where somebody is calling', () => {
    render(stage({ alerts: new Map<string, AlertKind>([['11', 'waiter']]) }));
    expect(button('Bahçe').querySelector('.rounded-full')).not.toBeNull();
    expect(button('Salon').querySelector('.rounded-full')).toBeNull();
  });

  it('draws nothing while the camera is still in the air', () => {
    render(stage({ waiting: true }));
    expect(seen3d).not.toHaveBeenCalled();
    expect(screen.getByText('hud')).toBeInTheDocument();
  });

  it('leaves full screen with Escape', () => {
    render(stage());
    const section = screen.getByRole('region');
    fireEvent.click(button(/fullscreen|full screen|tam ekran/i));
    expect(section.className).toContain('fixed');
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(section.className).not.toContain('fixed');
  });
});
