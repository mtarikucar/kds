import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import i18next from 'i18next';
import en from '../../../i18n/locales/en/reservations.json';

const h = vi.hoisted(() => ({
  settings: {} as any,
  slots: [] as any[],
  create: vi.fn(),
  lookup: vi.fn(),
  cancel: vi.fn(),
  createError: null as unknown,
  venue: undefined as any,
}));

vi.mock('../publicReservationsApi', async (original) => ({
  ...(await original<object>()),
  usePublicReservationSettings: () => ({ data: h.settings, isLoading: false, error: null }),
  usePublicBranches: () => ({ data: [{ id: 'b1', name: 'Karaköy', largestTable: 6 }] }),
  useAvailableSlots: () => ({ data: h.slots, isLoading: false, isFetching: false, refetch: vi.fn() }),
  useAvailableTables: () => ({ data: [{ id: 'a', number: '7', capacity: 2 }, { id: 'b', number: '8', capacity: 4 }] }),
  usePublicVenue: () => ({ data: h.venue }),
  useCreatePublicReservation: () => ({
    mutateAsync: h.create,
    isError: !!h.createError,
    error: h.createError,
    isPending: false,
    reset: vi.fn(),
  }),
  useLookupReservation: () => ({ mutateAsync: h.lookup, isPending: false, isError: false, reset: vi.fn() }),
  useCancelPublicReservation: () => ({ mutateAsync: h.cancel, isPending: false, isError: false, reset: vi.fn() }),
}));

vi.mock('../../../hooks/useCountryProfile', () => ({
  useCountryProfile: () => ({ countryCode: 'TR' }),
}));

vi.mock('./TablePicker3D', () => ({
  default: ({ onPick }: { onPick: (id: string) => void }) => <button onClick={() => onPick('a')}>pick seven</button>,
}));

import PublicReservationContainer from './PublicReservationContainer';
import ReservationLookupPage from '../../../pages/reservations/ReservationLookupPage';
import { readBooking, saveBooking } from './savedBooking';

const booking = {
  id: 'r1',
  reservationNumber: 'R-1',
  status: 'PENDING',
  date: '2026-12-25T00:00:00.000Z',
  startTime: '19:00',
  endTime: '20:30',
  guestCount: 2,
  customerName: 'Ayşe',
  branchId: 'b1',
  cancellable: true,
};

const show = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/reserve/:tenantId" element={<PublicReservationContainer />} />
        <Route path="/reserve/:tenantId/lookup" element={<ReservationLookupPage />} />
      </Routes>
    </MemoryRouter>,
  );

beforeEach(() => {
  i18next.addResourceBundle('en', 'reservations', en, true, true);
  localStorage.clear();
  h.settings = {
    isEnabled: true,
    needsApproval: true,
    allowCancellation: true,
    today: '2026-12-25',
    maxAdvanceDays: 30,
    defaultDuration: 90,
    maxGuestsPerReservation: 20,
    restaurant: { name: 'Lokanta' },
  };
  h.slots = [
    { time: '19:00', available: true },
    { time: '19:30', available: false },
  ];
  h.createError = null;
  h.create.mockReset().mockResolvedValue(booking);
  h.lookup.mockReset().mockResolvedValue(booking);
  h.cancel.mockReset().mockResolvedValue({ status: 'CANCELLED' });
});

describe('booking a table', () => {
  it('goes from a time to a name to a request, and remembers it on this phone', async () => {
    show('/reserve/t1');
    expect(screen.getByRole('button', { name: en.public.pickTimeFirst })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: /19:00/ }));
    fireEvent.click(screen.getByRole('button', { name: en.public.continue }));
    fireEvent.click(screen.getByRole('button', { name: en.public.sendRequest }));
    expect(h.create).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText(en.public.name), { target: { value: ' Ayşe ' } });
    fireEvent.change(screen.getByLabelText(en.public.email), { target: { value: 'a@b.co' } });
    fireEvent.click(screen.getByRole('button', { name: en.public.sendRequest }));

    expect(await screen.findByText(en.public.doneRequested)).toBeInTheDocument();
    expect(h.create).toHaveBeenCalledWith({
      tenantId: 't1',
      data: {
        date: '2026-12-25',
        startTime: '19:00',
        endTime: '20:30',
        guestCount: 2,
        customerName: 'Ayşe',
        customerEmail: 'a@b.co',
        branchId: 'b1',
      },
    });
    expect(readBooking('t1')).toEqual({ reservationNumber: 'R-1', contact: 'a@b.co' });
  });

  it('offers the table choice in 3D only where there is something to see', async () => {
    h.venue = { zones: [], scan: null, photos: {} };
    const { unmount } = show('/reserve/t1');
    const go = () => {
      fireEvent.click(screen.getByRole('button', { name: /19:00/ }));
      fireEvent.click(screen.getByRole('button', { name: en.public.continue }));
    };
    go();
    expect(screen.queryByRole('button', { name: en.picker.open })).toBeNull();
    unmount();

    h.venue = { zones: [{ id: 'z' }], scan: null, photos: {} };
    show('/reserve/t1');
    go();
    fireEvent.click(screen.getByRole('button', { name: en.picker.open }));
    fireEvent.click(await screen.findByText('pick seven'));
    expect(screen.getByLabelText(en.public.selectTable)).toHaveValue('a');
    expect(screen.queryByText('pick seven')).toBeNull();
  });

  it('says so when the restaurant takes no bookings', () => {
    h.settings = { ...h.settings, isEnabled: false };
    show('/reserve/t1');
    expect(screen.getByText(en.public.unavailable.title)).toBeInTheDocument();
  });
});

describe('my reservation', () => {
  it('opens the one booked on this phone and cancels it', async () => {
    saveBooking('t1', { reservationNumber: 'R-1', contact: 'a@b.co' });
    show('/reserve/t1/lookup');
    fireEvent.click(await screen.findByRole('button', { name: en.lookup.cancel }));
    fireEvent.click(await screen.findByRole('button', { name: en.lookup.confirmCancel }));
    await waitFor(() =>
      expect(h.cancel).toHaveBeenCalledWith({ tenantId: 't1', id: 'r1', contact: 'a@b.co', reservationNumber: 'R-1' }),
    );
    await waitFor(() => expect(screen.queryByRole('button', { name: en.lookup.cancel })).toBeNull());
    expect(readBooking('t1')).toBeNull();
  });

  it('finds one by number and phone or email', async () => {
    show('/reserve/t1/lookup');
    expect(h.lookup).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(en.lookup.reservationNumber), { target: { value: 'r-1' } });
    fireEvent.change(screen.getByLabelText(en.lookup.contact), { target: { value: '5321112233' } });
    fireEvent.click(screen.getByRole('button', { name: en.lookup.search }));
    await waitFor(() =>
      expect(h.lookup).toHaveBeenCalledWith({ tenantId: 't1', contact: '5321112233', reservationNumber: 'R-1' }),
    );
  });
});
