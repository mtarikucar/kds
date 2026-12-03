import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { AvailableSlot, AvailableTable, Reservation } from '../../../types';

/**
 * Integration specs for the public reservation wizard container. We mock
 * every api-hook so we can pin the container's own logic:
 *   - settings loading / disabled / error gates,
 *   - branch picker visibility + default selection,
 *   - step gating via the real zodResolver (can't advance past step1 with
 *     an empty date; can with a valid one),
 *   - the submit payload's conditional spreads (phone/email/notes/table/
 *     branch only included when truthy),
 *   - the success card after a resolved create mutation, including the
 *     email-only hint branch when no phone was supplied and the
 *     confirmed-vs-pending copy split,
 *   - submit-failure surfacing: the mapped inline alert on the review
 *     step and the conflict-recovery "refresh times" jump back to step 2.
 *
 * react-i18next is mocked to echo keys (with {count}) so we can target
 * buttons/labels by stable key rather than localized prose.
 */

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) =>
      opts && typeof opts.count !== 'undefined' ? `${key}:${opts.count}` : key,
    // The container reads i18n.language for locale-aware date formatting.
    i18n: { language: 'en' },
  }),
}));

// ---- api-hook mocks -------------------------------------------------------
const settingsState = { data: undefined as unknown, isLoading: false, error: null as unknown };
const branchesState = { data: undefined as unknown };
const slotsState = { data: undefined as unknown, isLoading: false };
const tablesState = { data: undefined as unknown, isLoading: false };
const mutateAsyncMock = vi.fn();
const createState = { mutateAsync: mutateAsyncMock, isPending: false };

vi.mock('../publicReservationsApi', () => ({
  usePublicReservationSettings: () => settingsState,
  usePublicBranches: () => branchesState,
  useAvailableSlots: () => slotsState,
  useAvailableTables: () => tablesState,
  useCreatePublicReservation: () => createState,
}));

import PublicReservationContainer from './PublicReservationContainer';

function renderContainer() {
  // Real QueryClient: the container calls useQueryClient() for the
  // conflict-recovery slot invalidation (the api hooks stay mocked).
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const view = render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/reserve/tenant-1']}>
        <Routes>
          <Route path="/reserve/:tenantId" element={<PublicReservationContainer />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { ...view, queryClient };
}

const enabledSettings = {
  isEnabled: true,
  maxAdvanceDays: 30,
  maxGuestsPerReservation: 10,
  defaultDuration: 60,
  bannerTitle: 'Book with us',
};

function resetState() {
  settingsState.data = undefined;
  settingsState.isLoading = false;
  settingsState.error = null;
  branchesState.data = undefined;
  slotsState.data = undefined;
  slotsState.isLoading = false;
  tablesState.data = undefined;
  tablesState.isLoading = false;
  createState.isPending = false;
  mutateAsyncMock.mockReset();
}

beforeEach(resetState);

describe('PublicReservationContainer — top-level gates', () => {
  it('shows a spinner while settings are loading', () => {
    settingsState.isLoading = true;
    const { container } = renderContainer();
    expect(container.querySelector('.animate-spin')).toBeInTheDocument();
  });

  it('shows the unavailable card when reservations are disabled', () => {
    settingsState.data = { isEnabled: false };
    renderContainer();
    expect(screen.getByText('public.unavailable.title')).toBeInTheDocument();
    expect(screen.queryByText('public.next')).not.toBeInTheDocument();
  });

  it('shows the unavailable card on a settings error', () => {
    settingsState.error = new Error('boom');
    renderContainer();
    expect(screen.getByText('public.unavailable.title')).toBeInTheDocument();
  });

  it('renders the wizard (step 1 with Next) when enabled', () => {
    settingsState.data = enabledSettings;
    renderContainer();
    expect(screen.getByText('public.next')).toBeInTheDocument();
    expect(screen.getByText('Book with us')).toBeInTheDocument();
  });
});

describe('PublicReservationContainer — branch picker', () => {
  it('hides the branch <select> for a single-branch tenant', () => {
    settingsState.data = enabledSettings;
    branchesState.data = [{ id: 'br-1', name: 'Main' }];
    const { container } = renderContainer();
    expect(container.querySelector('#branch-select')).toBeNull();
  });

  it('renders the branch <select> and defaults to the first branch when multiple', () => {
    settingsState.data = enabledSettings;
    branchesState.data = [
      { id: 'br-1', name: 'Main' },
      { id: 'br-2', name: 'Annex' },
    ];
    const { container } = renderContainer();
    const select = container.querySelector('#branch-select') as HTMLSelectElement;
    expect(select).not.toBeNull();
    expect(select.value).toBe('br-1'); // defaults to first (oldest-active)
    expect(within(select).getByRole('option', { name: 'Annex' })).toBeInTheDocument();
  });
});

describe('PublicReservationContainer — step gating', () => {
  it('blocks advancing from step 1 while the date is empty', async () => {
    settingsState.data = enabledSettings;
    renderContainer();
    fireEvent.click(screen.getByText('public.next'));
    // still on step 1: the date label is present, time-step heading is not.
    await waitFor(() => {
      expect(screen.getByText('public.selectDate')).toBeInTheDocument();
    });
    expect(screen.queryByText('public.selectTime')).not.toBeInTheDocument();
  });

  it('advances to the time step once a valid date is entered', async () => {
    settingsState.data = enabledSettings;
    slotsState.data = [{ time: '19:00', available: true }] as AvailableSlot[];
    const { container } = renderContainer();

    const dateInput = container.querySelector('input[type="date"]') as HTMLInputElement;
    fireEvent.change(dateInput, { target: { value: '2999-01-01' } });
    fireEvent.click(screen.getByText('public.next'));

    await waitFor(() => {
      expect(screen.getByText('public.selectTime')).toBeInTheDocument();
    });
  });
});

describe('PublicReservationContainer — submit payload + success', () => {
  async function driveToReview(container: HTMLElement, opts: { withPhone: boolean }) {
    // Step 1: date + (default guestCount 2)
    const dateInput = container.querySelector('input[type="date"]') as HTMLInputElement;
    fireEvent.change(dateInput, { target: { value: '2999-01-01' } });
    fireEvent.click(screen.getByText('public.next'));

    // Step 2: pick the only slot (sets start/end). Labels are 24h HH:mm.
    await screen.findByText('public.selectTime');
    fireEvent.click(screen.getByText('19:00'));
    fireEvent.click(screen.getByText('public.next'));

    // Step 3: table (optional) — pick the offered table.
    await screen.findByText('public.selectTable');
    fireEvent.click(screen.getByText(/public\.table 12/));
    fireEvent.click(screen.getByText('public.next'));

    // Step 4: contact.
    await screen.findByText('public.yourInfo');
    fireEvent.input(container.querySelector('input[autocomplete="name"]')!, {
      target: { value: 'Ada Lovelace' },
    });
    if (opts.withPhone) {
      fireEvent.input(container.querySelector('input[type="tel"]')!, {
        target: { value: '+905551112233' },
      });
    } else {
      fireEvent.input(container.querySelector('input[type="email"]')!, {
        target: { value: 'ada@example.com' },
      });
    }
    fireEvent.input(container.querySelector('textarea')!, {
      target: { value: 'window seat please' },
    });
    fireEvent.click(screen.getByText('public.next'));

    await screen.findByText('public.review.title');
  }

  beforeEach(() => {
    settingsState.data = enabledSettings;
    branchesState.data = [{ id: 'br-1', name: 'Main' }];
    slotsState.data = [{ time: '19:00', available: true }] as AvailableSlot[];
    tablesState.data = [
      { id: 'tbl-12', number: '12', capacity: 4 },
    ] as AvailableTable[];
  });

  it('builds a payload with phone/notes/table/branch and renders the success card', async () => {
    const created: Reservation = {
      reservationNumber: 'RES-99',
    } as Reservation;
    mutateAsyncMock.mockResolvedValue(created);

    const { container } = renderContainer();
    await driveToReview(container, { withPhone: true });

    fireEvent.click(screen.getByText('public.submit'));

    await waitFor(() => expect(mutateAsyncMock).toHaveBeenCalledTimes(1));
    const arg = mutateAsyncMock.mock.calls[0][0];
    expect(arg.tenantId).toBe('tenant-1');
    expect(arg.data).toMatchObject({
      date: '2999-01-01',
      startTime: '19:00',
      endTime: '20:00', // +60 default duration
      guestCount: 2,
      customerName: 'Ada Lovelace',
      customerPhone: '+905551112233',
      notes: 'window seat please',
      tableId: 'tbl-12',
      branchId: 'br-1',
    });
    // No email was typed -> the key must be omitted, not sent empty.
    expect('customerEmail' in arg.data).toBe(false);

    // Success card shows the confirmation number.
    await waitFor(() => expect(screen.getByText('RES-99')).toBeInTheDocument());
  });

  it('omits customerPhone and shows the email-only hint when only email is given', async () => {
    mutateAsyncMock.mockResolvedValue({ reservationNumber: 'RES-100' } as Reservation);

    const { container } = renderContainer();
    await driveToReview(container, { withPhone: false });

    fireEvent.click(screen.getByText('public.submit'));

    await waitFor(() => expect(mutateAsyncMock).toHaveBeenCalledTimes(1));
    const { data } = mutateAsyncMock.mock.calls[0][0];
    expect('customerPhone' in data).toBe(false);
    expect(data.customerEmail).toBe('ada@example.com');

    // Email-only cancel hint surfaces on the success card.
    await waitFor(() =>
      expect(screen.getByText('public.successEmailOnlyCancelHint')).toBeInTheDocument(),
    );
  });

  it('renders the confirmed copy when the created reservation is CONFIRMED (auto-approval)', async () => {
    mutateAsyncMock.mockResolvedValue({
      reservationNumber: 'RES-101',
      status: 'CONFIRMED',
    } as Reservation);

    const { container } = renderContainer();
    await driveToReview(container, { withPhone: true });
    fireEvent.click(screen.getByText('public.submit'));

    await waitFor(() => expect(screen.getByText('RES-101')).toBeInTheDocument());
    expect(screen.getByText('public.successConfirmed')).toBeInTheDocument();
    expect(screen.queryByText('public.successPending')).not.toBeInTheDocument();
  });
});

describe('PublicReservationContainer — submit failures surfaced', () => {
  beforeEach(() => {
    settingsState.data = enabledSettings;
    branchesState.data = [{ id: 'br-1', name: 'Main' }];
    slotsState.data = [{ time: '19:00', available: true }] as AvailableSlot[];
    tablesState.data = [{ id: 'tbl-12', number: '12', capacity: 4 }] as AvailableTable[];
  });

  async function driveToReview(container: HTMLElement) {
    const dateInput = container.querySelector('input[type="date"]') as HTMLInputElement;
    fireEvent.change(dateInput, { target: { value: '2999-01-01' } });
    fireEvent.click(screen.getByText('public.next'));
    await screen.findByText('public.selectTime');
    fireEvent.click(screen.getByText('19:00'));
    fireEvent.click(screen.getByText('public.next'));
    await screen.findByText('public.selectTable');
    fireEvent.click(screen.getByText('public.next'));
    await screen.findByText('public.yourInfo');
    fireEvent.input(container.querySelector('input[autocomplete="name"]')!, {
      target: { value: 'Ada Lovelace' },
    });
    fireEvent.input(container.querySelector('input[type="tel"]')!, {
      target: { value: '+905551112233' },
    });
    fireEvent.click(screen.getByText('public.next'));
    await screen.findByText('public.review.title');
  }

  function rejectionWith(status: number, message: string) {
    return { response: { status, data: { statusCode: status, message } } };
  }

  it('shows the mapped inline alert on the review step when the create rejects (no more silent failure)', async () => {
    mutateAsyncMock.mockRejectedValue(rejectionWith(500, 'Internal server error'));

    const { container } = renderContainer();
    await driveToReview(container);
    fireEvent.click(screen.getByText('public.submit'));

    await waitFor(() => expect(mutateAsyncMock).toHaveBeenCalled());
    // Stays on the review step (no success number rendered)…
    expect(screen.queryByText('RES-99')).not.toBeInTheDocument();
    expect(screen.getByText('public.review.title')).toBeInTheDocument();
    // …and the failure is VISIBLE: generic message, no refresh CTA.
    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText('public.submitError')).toBeInTheDocument();
    expect(screen.queryByText('public.refreshTimes')).not.toBeInTheDocument();
  });

  it('maps a slot-full rejection to its specific message with the refresh CTA', async () => {
    mutateAsyncMock.mockRejectedValue(rejectionWith(400, 'This time slot is fully booked'));

    const { container } = renderContainer();
    await driveToReview(container);
    fireEvent.click(screen.getByText('public.submit'));

    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText('public.errors.slotFull')).toBeInTheDocument();
    expect(within(alert).getByText('public.refreshTimes')).toBeInTheDocument();
  });

  it('maps a 429 throttle rejection to the throttled message without a refresh CTA', async () => {
    mutateAsyncMock.mockRejectedValue(rejectionWith(429, 'ThrottlerException: Too Many Requests'));

    const { container } = renderContainer();
    await driveToReview(container);
    fireEvent.click(screen.getByText('public.submit'));

    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText('public.errors.throttled')).toBeInTheDocument();
    expect(screen.queryByText('public.refreshTimes')).not.toBeInTheDocument();
  });

  it('refresh CTA jumps back to step 2, clears the stale time+table picks, and refetches slots', async () => {
    mutateAsyncMock.mockRejectedValue(
      rejectionWith(400, 'This table is already reserved for the selected time period'),
    );

    const { container, queryClient } = renderContainer();
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');
    await driveToReview(container);
    fireEvent.click(screen.getByText('public.submit'));

    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText('public.errors.tableConflict')).toBeInTheDocument();
    fireEvent.click(within(alert).getByText('public.refreshTimes'));

    // Back on step 2 with the alert gone and slot queries invalidated.
    await screen.findByText('public.selectTime');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['availableSlots'] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['availableTables'] });
    // The conflicted picks were dropped: the slot pill renders unselected
    // and advancing without re-picking a time is blocked by step gating.
    fireEvent.click(screen.getByText('public.next'));
    await waitFor(() => expect(screen.getByText('public.selectTime')).toBeInTheDocument());
    expect(screen.queryByText('public.review.title')).not.toBeInTheDocument();

    // Re-picking a slot returns straight to review (return-to-review flow).
    fireEvent.click(screen.getByText('19:00'));
    fireEvent.click(screen.getByText('public.next'));
    await screen.findByText('public.review.title');
  });
});
