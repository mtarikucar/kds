import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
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
vi.mock('../../../hooks/useCountryProfile', () => ({ useCountryProfile: () => ({ currency: 'TRY' }) }));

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
    observe(el: HTMLElement) {
      // The line over the dock is gone as long as nothing is in it.
      const line = el.classList.contains('empty:hidden');
      this.tell([{ contentRect: { width, height: line ? (el.hasChildNodes() ? 56 : 0) : 800 } }]);
    }
    disconnect() {}
  });
});

interface Shown {
  focusZoneId: string | null;
  focusLevel: number | null;
  inset: { top: number; bottom: number };
  money: (amount: number) => string;
  callText: Record<AlertKind, string>;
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

  it('gives the labels words and money that stay the same from one render to the next', () => {
    const { rerender } = render(stage());
    const { money, callText } = last3d();
    expect(money(1179.6)).toMatch(/1[.,]180/);
    expect(money(1179.6)).toContain('₺');
    expect(Object.keys(callText).sort()).toEqual(['bill', 'order', 'waiter']);
    rerender(stage({ selectedId: '2' }));
    expect(last3d().money).toBe(money);
    expect(last3d().callText).toBe(callText);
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

  it('brings the chosen storey into sight where they lie in one row', () => {
    width = 390;
    // Every button is a hundred wide: whole building, Üst kat, Salon, Bahçe.
    const boxes = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const row = this.parentElement?.closest('nav');
      return new DOMRect(12 + (row ? [...row.children].indexOf(this) * 100 - row.scrollLeft : 0), 0, 100, 44);
    });
    onTestFinished(() => boxes.mockRestore());
    render(stage());
    const row = screen.getByRole('navigation');
    expect(row.scrollLeft).toBe(200 - 36);
    fireEvent.click(button('Bahçe'));
    expect(row.scrollLeft).toBe(300 - 36);
    fireEvent.click(button('Üst kat'));
    expect(row.scrollLeft).toBe(100 - 36);
  });

  it('follows a table that was picked elsewhere on the page', () => {
    const { rerender } = render(stage());
    rerender(stage({ selectedId: '21' }));
    expect(last3d()).toMatchObject({ focusZoneId: null, focusLevel: 1 });
    fireEvent.click(button('2D'));
    expect(last2d().zone.name).toBe('Üst kat');
  });

  it('puts the card of the table away on the way to another storey', () => {
    const onLeaveTable = vi.fn();
    const { rerender } = render(stage({ onLeaveTable }));
    fireEvent.click(button('Üst kat'));
    expect(onLeaveTable).not.toHaveBeenCalled();
    rerender(stage({ onLeaveTable, selectedId: '1' }));
    fireEvent.click(button(/wholeBuilding|whole building|bütün bina/i));
    expect(onLeaveTable).toHaveBeenCalledTimes(1);
    expect(last3d()).toMatchObject({ focusZoneId: null, focusLevel: null });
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

  it('makes way for a chosen table on a phone, which stands between the top and its card', () => {
    width = 390;
    const { rerender } = render(stage());
    const before = last3d().inset;
    const panels = screen.getByText('hud').parentElement!;
    expect(panels).not.toHaveClass('invisible');
    rerender(stage({ selectedId: '2' }));
    expect(panels).toHaveClass('invisible');
    expect(last3d().inset.top).toBeLessThan(before.top / 4);
    expect(last3d().inset.bottom).toBeGreaterThan(300);
    fireEvent.click(button('2D'));
    // Clear of the buttons on the right as well: beside them or below them.
    const { insets } = last2d();
    expect(insets.every((i) => i.top === last3d().inset.top && i.bottom === last3d().inset.bottom && i.left === 0)).toBe(true);
    expect([insets[0].right > 0, insets[insets.length - 1].right]).toEqual([true, 0]);
    rerender(stage());
    expect(panels).not.toHaveClass('invisible');
  });

  it('makes room for a line over the dock, which goes away with the panels', () => {
    const bare = render(stage());
    const { bottom } = last3d().inset;
    bare.unmount();
    render(stage({ note: <p>note</p> })).unmount();
    expect(last3d().inset.bottom).toBe(bottom + 56 + 8);
    width = 390;
    const { rerender } = render(stage({ note: <p>note</p> }));
    expect(screen.getByText('note')).toBeInTheDocument();
    rerender(stage({ note: <p>note</p>, selectedId: '2' }));
    expect(screen.queryByText('note')).toBeNull();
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
