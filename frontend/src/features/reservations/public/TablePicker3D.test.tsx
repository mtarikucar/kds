import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import i18next from 'i18next';
import en from '../../../i18n/locales/en/reservations.json';
import type { GuestVenue } from '../../venue-view/types';

const sit = vi.hoisted(() => vi.fn());

vi.mock('../../floor-plan/venue3d/Venue3D', () => ({
  default: ({ zones, focusZoneId, onTableClick }: any) =>
    zones
      .find((z: any) => z.id === focusZoneId)
      .tables.map((x: any) => (
        <button key={x.id} onClick={() => onTableClick(x)}>
          {`plan ${x.number} ${x.status}`}
        </button>
      )),
}));
vi.mock('../../venue-view/ScanView', async () => {
  const { forwardRef, useImperativeHandle } = await import('react');
  return {
    default: forwardRef(({ pins, onPick, onFail }: any, ref) => {
      useImperativeHandle(ref, () => ({ sit, go: vi.fn(), view: vi.fn() }));
      return (
        <>
          {pins.map((p: any) => (
            <button key={p.tableId} onClick={() => onPick(p.tableId)}>
              {p.label}
            </button>
          ))}
          <button onClick={onFail}>break</button>
        </>
      );
    }),
  };
});

import TablePicker3D, { planFor } from './TablePicker3D';

const table = (id: string, number: string, capacity = 2) =>
  ({ id, number, capacity, posX: 100, posY: 100, width: 80, height: 80, rotation: 0, tableShape: 'ROUND' }) as any;
const zone = (id: string, name: string, tables: any[]) =>
  ({ id, name, tables, elements: [], canvasWidth: 800, canvasHeight: 600, unitsPerMeter: 100, kind: 'INDOOR', level: 0 }) as any;
const venue: GuestVenue = {
  zones: [zone('z1', 'Salon', [table('a', '1'), table('b', '2')]), zone('z2', 'Teras', [table('c', '3', 6)])],
  scan: null,
  photos: { c: 'uploads/table-views/c.webp' },
};
const scanned: GuestVenue = {
  ...venue,
  scan: { fileUrl: 'uploads/venue-scans/x.spz', sizeBytes: 1, flipped: false, start: null, spots: [{ tableId: 'a', at: [0, 0, 0] }] },
};
const free = [
  { id: 'a', number: '1', capacity: 2 },
  { id: 'c', number: '3', capacity: 6 },
] as any;

const onPick = vi.fn();
const onClose = vi.fn();
const show = (v = venue) =>
  render(<TablePicker3D venue={v} freeTables={free} guests={4} when="4 guests" value="" onPick={onPick} onClose={onClose} />);
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));

beforeEach(() => {
  i18next.addResourceBundle('en', 'reservations', en, true, true);
  vi.clearAllMocks();
});

describe('picking a table in 3D', () => {
  it('marks what cannot be had at that time', () => {
    const [salon] = planFor(venue.zones, new Set(['a']));
    expect(salon.tables.map((x) => x.status)).toEqual(['AVAILABLE', 'RESERVED']);
  });

  it('hands over a free table and refuses a taken one, saying why', () => {
    show();
    const choose = () => screen.getByRole('button', { name: en.picker.pick });
    expect(choose()).toBeDisabled();
    press(/^plan 2/);
    expect(choose()).toBeDisabled();
    expect(screen.getByText(en.picker.tooSmall)).toBeInTheDocument();
    press(/^plan 1/);
    fireEvent.click(choose());
    expect(onPick).toHaveBeenCalledWith('a');
  });

  it('opens the photo of the view; Escape puts away the photo first', () => {
    show();
    press('Teras');
    press(/^plan 3/);
    press(en.picker.look);
    expect(screen.getByAltText('View from table 3')).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByAltText('View from table 3')).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
  });

  it('starts in the scan, sits down at a table there, and falls back to the plan', async () => {
    show(scanned);
    fireEvent.click(await screen.findByRole('button', { name: 'Table 1' }));
    press(en.picker.look);
    expect(sit).toHaveBeenCalledWith({ tableId: 'a', at: [0, 0, 0] });
    press('break');
    expect(screen.getByRole('button', { name: /^plan 1/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: en.picker.real })).toBeNull();
  });
});
