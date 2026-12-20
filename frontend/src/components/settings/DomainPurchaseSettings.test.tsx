import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const h = vi.hoisted(() => ({
  view: null as any,
  navigate: vi.fn(),
  search: vi.fn(),
  reserve: vi.fn(),
  release: vi.fn(),
}));

vi.mock('react-router-dom', () => ({ useNavigate: () => h.navigate }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (k: string, o?: Record<string, unknown>) =>
      o && 'domain' in o ? `${k}:${o.domain}` : o && 'price' in o ? `${k}:${o.price}` : k,
    i18n: { language: 'tr' },
  }),
}));
vi.mock('../../lib/api-error', () => ({
  getApiErrorMessage: (_e: unknown, f: string) => f,
}));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock('./SettingsSection', () => ({
  SettingsSection: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock('../../features/licensing/licensingApi', () => ({
  formatCents: (c: number) => `₺${c / 100}`,
}));
vi.mock('../../features/customDomain/customDomainApi', () => ({
  useRegisteredDomain: () => ({ data: h.view, isLoading: false }),
  useSearchDomains: () => ({ mutateAsync: h.search, isPending: false }),
  useReserveDomain: () => ({ mutateAsync: h.reserve, isPending: false }),
  useReleaseDomain: () => ({ mutate: h.release, isPending: false }),
}));

import DomainPurchaseSettings from './DomainPurchaseSettings';

const base = {
  domain: null,
  status: 'NONE',
  error: null,
  registeredAt: null,
  expiresAt: null,
  autoRenew: false,
  paid: false,
  providerReady: true,
  tlds: ['com', 'net'],
  priceCents: 99000,
};

beforeEach(() => {
  h.view = { ...base };
  h.navigate.mockReset();
  h.search.mockReset();
  h.reserve.mockReset();
});

describe('DomainPurchaseSettings', () => {
  it('searches, shows price and sends an unpaid pick to the store', async () => {
    h.search.mockResolvedValue([
      { domain: 'lezzet.com', available: true },
      { domain: 'lezzet.net', available: false, reason: 'taken' },
    ]);
    h.reserve.mockResolvedValue({ ...base, domain: 'lezzet.com', status: 'RESERVED' });
    render(<DomainPurchaseSettings />);
    fireEvent.change(screen.getByLabelText('domainPurchase.searchLabel'), {
      target: { value: 'lezzet' },
    });
    fireEvent.click(screen.getByText('domainPurchase.search'));
    await screen.findByText('lezzet.com');
    expect(screen.getByText('domainPurchase.perYear:₺990')).toBeTruthy();
    expect(screen.getByText('domainPurchase.reason.taken')).toBeTruthy();
    fireEvent.click(screen.getByText('domainPurchase.buy'));
    await waitFor(() => expect(h.reserve).toHaveBeenCalledWith('lezzet.com'));
    expect(h.navigate).toHaveBeenCalledWith('/admin/store?tab=catalog&focus=domain_registration');
  });

  it('stays on the page when the add-on is already paid', async () => {
    h.view = { ...base, paid: true };
    h.search.mockResolvedValue([{ domain: 'lezzet.com', available: true }]);
    h.reserve.mockResolvedValue({ ...base, paid: true, domain: 'lezzet.com', status: 'REGISTERING' });
    render(<DomainPurchaseSettings />);
    expect(screen.getByText('domainPurchase.paidPick')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('domainPurchase.searchLabel'), {
      target: { value: 'lezzet' },
    });
    fireEvent.click(screen.getByText('domainPurchase.search'));
    fireEvent.click(await screen.findByText('domainPurchase.buy'));
    await waitFor(() => expect(h.reserve).toHaveBeenCalled());
    expect(h.navigate).not.toHaveBeenCalled();
  });

  it('shows the registered domain and its renewal state', () => {
    h.view = {
      ...base,
      paid: true,
      domain: 'lezzet.com',
      status: 'REGISTERED',
      autoRenew: false,
      expiresAt: '2027-12-20T00:00:00Z',
    };
    render(<DomainPurchaseSettings />);
    expect(screen.getByText('domainPurchase.registeredTitle:lezzet.com')).toBeTruthy();
    expect(screen.getByText('domainPurchase.renewOff')).toBeTruthy();
    expect(screen.queryByLabelText('domainPurchase.searchLabel')).toBeNull();
  });

  it('hides search while the platform keys are missing', () => {
    h.view = { ...base, providerReady: false };
    render(<DomainPurchaseSettings />);
    expect(screen.getByText('domainPurchase.notReady')).toBeTruthy();
    expect(screen.queryByLabelText('domainPurchase.searchLabel')).toBeNull();
  });
});
