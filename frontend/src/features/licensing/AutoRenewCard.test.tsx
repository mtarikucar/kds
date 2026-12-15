import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';

const get = vi.fn();
const patch = vi.fn();
const del = vi.fn();
vi.mock('../../lib/api', () => ({
  default: {
    get: (...a: unknown[]) => get(...a),
    patch: (...a: unknown[]) => patch(...a),
    delete: (...a: unknown[]) => del(...a),
  },
}));

const navigate = vi.fn();
vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom');
  return { ...actual, useNavigate: () => navigate };
});

vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({
    t: (key: string, arg?: Record<string, unknown>) =>
      arg && Object.keys(arg).length ? `${key}::${Object.values(arg).join(',')}` : key,
    i18n: { language: 'tr' },
  }),
}));

import AutoRenewCard from './AutoRenewCard';

const withCard = {
  autoRenew: true,
  billingInterval: 'annual',
  card: {
    last4: '4358',
    brand: 'troy',
    bank: 'Yapı Kredi',
    expMonth: '12',
    expYear: '2030',
    savedAt: '2026-12-15T09:00:00.000Z',
    requireCvv: false,
  },
  nextCharge: {
    renewalCycleId: 'cycle-1',
    chargeAt: '2027-03-01T21:00:00.000Z',
    anniversaryAt: '2027-03-02T21:00:00.000Z',
    amountCents: 499_000,
    currency: 'TRY',
  },
};

function renderCard() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <AutoRenewCard />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  get.mockReset();
  patch.mockReset();
  del.mockReset();
  navigate.mockReset();
});

describe('AutoRenewCard', () => {
  it('shows the stored card and toggles auto-renew off', async () => {
    get.mockResolvedValue({ data: withCard });
    patch.mockResolvedValue({ data: { ...withCard, autoRenew: false } });
    renderCard();
    expect(await screen.findByText(/•••• 4358/)).toBeTruthy();
    const toggle = screen.getByRole('switch');
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(toggle);
    await waitFor(() =>
      expect(patch).toHaveBeenCalledWith('/v1/billing/auto-renew', { autoRenew: false }),
    );
    await waitFor(() => expect(screen.getByRole('switch').getAttribute('aria-checked')).toBe('false'));
  });

  it('removes the card only after confirmation', async () => {
    get.mockResolvedValue({ data: withCard });
    del.mockResolvedValue({ data: { ...withCard, autoRenew: false, card: null } });
    renderCard();
    fireEvent.click(await screen.findByText('autoRenew.remove'));
    expect(del).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('autoRenew.removeConfirm'));
    await waitFor(() => expect(del).toHaveBeenCalledWith('/v1/billing/card'));
    expect(await screen.findByText('autoRenew.noCard')).toBeTruthy();
  });

  it('sends "change card" to the open renewal', async () => {
    get.mockResolvedValue({ data: withCard });
    renderCard();
    fireEvent.click(await screen.findByText('autoRenew.change'));
    expect(navigate).toHaveBeenCalledWith('/admin/license/renewal/cycle-1');
  });

  it('disables the switch without a stored card', async () => {
    get.mockResolvedValue({ data: { ...withCard, autoRenew: false, card: null, nextCharge: null } });
    renderCard();
    expect(await screen.findByText('autoRenew.noCard')).toBeTruthy();
    expect((screen.getByRole('switch') as HTMLButtonElement).disabled).toBe(true);
  });

  describe('billing interval', () => {
    const yearly = {
      ...withCard,
      pendingBillingInterval: null,
      nextRenewal: { at: '2027-03-02T21:00:00.000Z', interval: 'annual' },
    };

    it('switches to monthly at the next renewal and says when', async () => {
      get.mockResolvedValue({ data: yearly });
      patch.mockResolvedValue({
        data: {
          ...yearly,
          pendingBillingInterval: 'monthly',
          nextRenewal: { ...yearly.nextRenewal, interval: 'monthly' },
        },
      });
      renderCard();
      expect(await screen.findByText(/autoRenew\.interval\.current_annual::/)).toBeTruthy();
      fireEvent.click(screen.getByTestId('auto-renew-interval-monthly'));
      await waitFor(() =>
        expect(patch).toHaveBeenCalledWith('/v1/billing/interval', { billingInterval: 'monthly' }),
      );
      expect(await screen.findByText(/autoRenew\.interval\.pending_monthly::/)).toBeTruthy();
      expect(
        screen.getByTestId('auto-renew-interval-monthly').getAttribute('aria-checked'),
      ).toBe('true');
    });

    it('needs a stored card for monthly', async () => {
      get.mockResolvedValue({ data: { ...yearly, autoRenew: false, card: null } });
      renderCard();
      expect(await screen.findByText('autoRenew.interval.needsCard')).toBeTruthy();
      expect(
        (screen.getByTestId('auto-renew-interval-monthly') as HTMLButtonElement).disabled,
      ).toBe(true);
    });

    it('warns that monthly lapses at the end of the paid month when auto-renew is off', async () => {
      get.mockResolvedValue({
        data: {
          ...yearly,
          autoRenew: false,
          billingInterval: 'monthly',
          nextRenewal: { ...yearly.nextRenewal, interval: 'monthly' },
        },
      });
      renderCard();
      expect(await screen.findByTestId('monthly-lapse-warning')).toHaveTextContent(
        /autoRenew\.interval\.monthlyOffWarning::/,
      );
    });
  });
});
