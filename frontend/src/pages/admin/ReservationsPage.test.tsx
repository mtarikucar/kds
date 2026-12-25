import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import i18next from 'i18next';
import enReservations from '../../i18n/locales/en/reservations.json';

// The day is pinned to 2026-07-22; only `Date` is faked so library timers stay real.
const h = vi.hoisted(() => ({
  dayData: undefined as any,
  pendingData: undefined as any,
  settings: { defaultDuration: 90, isEnabled: true },
  pendingCount: 0,
  tables: [] as any[],
  slots: [] as any[],
  availTables: [] as any[],
  confirm: vi.fn(),
  reject: vi.fn(),
  seat: vi.fn(),
  complete: vi.fn(),
  noShow: vi.fn(),
  cancel: vi.fn(),
  update: vi.fn(),
  create: vi.fn(),
  queries: [] as any[],
  role: 'ADMIN',
  settingsEnabled: true as boolean | undefined,
}));

vi.mock('../../features/reservations/reservationsApi', () => ({
  useReservations: (params: any, options?: any) => {
    if (options?.enabled === false) return { data: undefined, isLoading: false };
    h.queries.push(params);
    return { data: params.status ? h.pendingData : h.dayData, isLoading: false };
  },
  useReservationSettings: (options?: any) => {
    h.settingsEnabled = options?.enabled;
    return { data: h.settings };
  },
  useStaffSlots: () => ({ data: h.slots, isLoading: false }),
  staffErrorMessage: () => '',
  usePendingReservationCount: () => ({ data: { count: h.pendingCount } }),
  useConfirmReservation: () => ({ mutate: h.confirm, isPending: false }),
  useRejectReservation: () => ({ mutate: h.reject, isPending: false }),
  useSeatReservation: () => ({ mutate: h.seat, isPending: false }),
  useCompleteReservation: () => ({ mutate: h.complete, isPending: false }),
  useNoShowReservation: () => ({ mutate: h.noShow, isPending: false }),
  useCancelReservation: () => ({ mutate: h.cancel, isPending: false }),
  useUpdateReservation: () => ({ mutate: h.update, isPending: false }),
  useCreateReservation: () => ({ mutate: h.create, isPending: false }),
}));

vi.mock('../../features/reservations/useReservationsSocket', () => ({
  useReservationsSocket: () => {},
}));

vi.mock('../../features/reservations/publicReservationsApi', () => ({
  useAvailableTables: () => ({ data: h.availTables }),
}));

vi.mock('../../features/tables/tablesApi', () => ({
  useTables: () => ({ data: h.tables }),
}));

vi.mock('../../store/authStore', () => ({
  useAuthStore: (selector: (s: any) => unknown) => selector({ user: { tenantId: 't-1', role: h.role } }),
}));

vi.mock('../../store/branchScopeStore', () => ({
  useBranchScopeStore: (selector: (s: any) => unknown) => selector({ branchId: 'b-1' }),
}));

// Feature gate is server-enforced; render children directly in tests.
vi.mock('../../components/subscriptions/FeatureGate', () => ({
  default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

vi.mock('../../hooks/useCountryProfile', () => ({
  useCountryProfile: () => ({ countryCode: 'TR' }),
}));

vi.mock('../../components/reservations/ReservationDepositPanel', () => ({ default: () => null }));

import ReservationsPage from './ReservationsPage';

function res(overrides: Record<string, unknown>) {
  return {
    id: 'r',
    reservationNumber: '1000',
    date: '2026-07-22T00:00:00.000Z',
    startTime: '19:00',
    endTime: '20:30',
    guestCount: 2,
    status: 'CONFIRMED',
    customerName: 'Guest',
    customerPhone: '111',
    tenantId: 't-1',
    createdAt: '2026-07-20T00:00:00.000Z',
    updatedAt: '2026-07-20T00:00:00.000Z',
    ...overrides,
  };
}

beforeEach(() => {
  if (!i18next.hasResourceBundle('en', 'reservations')) {
    i18next.addResourceBundle('en', 'reservations', enReservations, true, true);
  }
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-07-22T10:00:00Z'));
  h.dayData = undefined;
  h.pendingData = undefined;
  h.pendingCount = 0;
  h.tables = [];
  h.slots = [];
  h.availTables = [];
  h.confirm.mockReset();
  h.reject.mockReset();
  h.create.mockReset();
  h.seat.mockReset();
  h.cancel.mockReset();
  h.update.mockReset();
  h.role = 'ADMIN';
  h.queries = [];
});

afterEach(() => {
  vi.useRealTimers();
});

const list = (...data: unknown[]) => ({ data, meta: { total: data.length, page: 1, limit: 500, totalPages: 1 } });
const row = (name: string) => screen.getByText(name).closest('li')!;
const table = (over: object) => ({ id: 't1', number: '5', capacity: 4, status: 'AVAILABLE', ...over });

describe('ReservationsPage: a day', () => {
  it('opens on today, with the count of each day on the strip', () => {
    h.dayData = list(
      res({ id: 'd1', customerName: 'Today Guest', guestCount: 4 }),
      res({ id: 'd2', customerName: 'Gone Guest', status: 'CANCELLED' }),
      res({ id: 'd3', customerName: 'Tomorrow Guest', date: '2026-07-23T00:00:00.000Z' }),
    );
    render(<ReservationsPage />);
    expect(h.queries[0]).toMatchObject({ dateFrom: '2026-07-22', dateTo: '2026-08-04' });
    expect(screen.getByText('Today Guest')).toBeInTheDocument();
    expect(screen.queryByText('Tomorrow Guest')).toBeNull();
    expect(screen.getByText('Bookings: 1, guests: 4')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('day-2026-07-23'));
    expect(screen.getByText('Tomorrow Guest')).toBeInTheDocument();
    expect(screen.queryByText('Today Guest')).toBeNull();
  });

  it('seats straight away when the planned table is free', () => {
    h.tables = [table({})];
    h.dayData = list(res({ id: 'd1', tableId: 't1' }));
    render(<ReservationsPage />);
    fireEvent.click(within(row('Guest')).getByRole('button', { name: 'Seat' }));
    expect(h.seat).toHaveBeenCalledWith('d1');
  });

  it('asks for a table when the planned one is still taken', () => {
    h.tables = [table({ status: 'OCCUPIED' }), table({ id: 't2', number: '6' })];
    h.dayData = list(res({ id: 'd1', tableId: 't1' }));
    render(<ReservationsPage />);
    fireEvent.click(within(row('Guest')).getByRole('button', { name: 'Seat' }));
    expect(h.seat).not.toHaveBeenCalled();
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.queryByRole('button', { name: /Table 5/ })).toBeNull();
    fireEvent.click(dialog.getByRole('button', { name: /6/ }));
    fireEvent.click(dialog.getByRole('button', { name: 'Seat' }));
    expect(h.seat).toHaveBeenCalledWith({ id: 'd1', tableId: 't2' }, expect.anything());
  });

  it('cancels only after a second yes', () => {
    h.dayData = list(res({ id: 'd1' }));
    render(<ReservationsPage />);
    fireEvent.click(within(row('Guest')).getByRole('button', { name: /More actions/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: enReservations.actions.cancel }));
    expect(h.cancel).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('confirm-action'));
    expect(h.cancel).toHaveBeenCalledWith('d1', expect.anything());
  });

  it('empties a field on the server too when it is emptied here', () => {
    h.dayData = list(res({ id: 'd1', notes: 'window' }));
    render(<ReservationsPage />);
    fireEvent.click(screen.getByText('Guest'));
    fireEvent.change(screen.getByLabelText(enReservations.detail.guestNotes), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(h.update.mock.calls[0][0].data).toMatchObject({ notes: null });
  });

  it('gives a waiter the door and nothing else', () => {
    h.role = 'WAITER';
    h.dayData = list(res({ id: 'd1' }), res({ id: 'd2', customerName: 'Waiting', status: 'PENDING' }));
    render(<ReservationsPage />);
    expect(h.settingsEnabled).toBe(false);
    expect(screen.queryByTestId('new-reservation-btn')).toBeNull();
    expect(within(row('Guest')).getByRole('button', { name: 'Seat' })).toBeInTheDocument();
    expect(within(row('Waiting')).queryByRole('button', { name: 'Confirm' })).toBeNull();
  });
});

describe('ReservationsPage: waiting for approval', () => {
  beforeEach(() => {
    h.pendingData = list(res({ id: 'p1', customerName: 'Asker', status: 'PENDING' }));
    render(<ReservationsPage />);
    fireEvent.click(screen.getByTestId('viewtab-pending'));
  });

  it('confirms in one tap', () => {
    fireEvent.click(within(row('Asker')).getByRole('button', { name: 'Confirm' }));
    expect(h.confirm).toHaveBeenCalledWith('p1');
  });

  it('sends the reason with a refusal', () => {
    fireEvent.click(within(row('Asker')).getByRole('button', { name: /More actions/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Reject' }));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Full' } });
    fireEvent.click(screen.getByTestId('reject-submit'));
    expect(h.reject).toHaveBeenCalledWith({ id: 'p1', rejectionReason: 'Full' }, expect.anything());
  });
});

describe('ReservationsPage: a new booking', () => {
  beforeEach(() => {
    h.slots = [{ time: '19:00', available: true }];
    h.tables = [table({}), table({ id: 't2', number: '6', status: 'OCCUPIED' })];
    h.availTables = h.tables;
    render(<ReservationsPage />);
    fireEvent.click(screen.getByTestId('new-reservation-btn'));
  });

  it('by phone needs a time, a name and a way to reach them', () => {
    const submit = () => fireEvent.click(screen.getByTestId('create-submit'));
    submit();
    expect(screen.getByTestId('create-error')).toHaveTextContent(enReservations.create.timeRequired);
    fireEvent.click(screen.getByRole('button', { name: '19:00' }));
    fireEvent.change(screen.getByLabelText(enReservations.create.name), { target: { value: 'Ayşe' } });
    submit();
    expect(screen.getByTestId('create-error')).toHaveTextContent(enReservations.create.contactRequired);
    fireEvent.change(screen.getByLabelText(enReservations.create.email), { target: { value: 'a@b.co' } });
    submit();
    expect(h.create.mock.calls[0][0]).toMatchObject({
      date: '2026-07-22',
      startTime: '19:00',
      endTime: '20:30',
      customerName: 'Ayşe',
      customerEmail: 'a@b.co',
      source: 'PHONE',
    });
  });

  it('at the door offers only empty tables and seats without a name', () => {
    fireEvent.click(screen.getByRole('button', { name: enReservations.create.sourceWalkin }));
    const select = screen.getByLabelText(enReservations.create.table);
    expect(within(select).getAllByRole('option')).toHaveLength(2);
    fireEvent.change(select, { target: { value: 't1' } });
    fireEvent.click(screen.getByTestId('create-submit'));
    expect(h.create.mock.calls[0][0]).toMatchObject({ source: 'WALKIN', autoSeat: true, tableId: 't1' });
    expect(h.create.mock.calls[0][0].customerName).toBeUndefined();
  });
});
