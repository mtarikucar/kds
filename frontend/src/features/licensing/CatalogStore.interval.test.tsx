import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import CatalogStore from './CatalogStore';

/**
 * Yearly / monthly toggle. A first purchase picks the interval; a licensed
 * tenant is locked to its current one (the server refuses a mismatch). The
 * chosen interval prices the bill and travels with the payment.
 */
const purchaseAsync = vi.fn();
const post = vi.fn();

const product = (over: Partial<any> = {}) => ({
  code: 'module_personnel',
  name: 'Personel Yönetimi',
  description: null,
  kind: 'module',
  billing: 'annual',
  priceCents: 490_000,
  currency: 'TRY',
  creditKind: null,
  creditUnits: null,
  requiresLicense: false,
  sortOrder: 0,
  deps: [],
  ...over,
});

let entitlements: any;

vi.mock('./licensingApi', async () => {
  const actual = await vi.importActual<typeof import('./licensingApi')>('./licensingApi');
  return {
    ...actual,
    useCatalogPricing: () => ({ data: [product()], isLoading: false }),
    useFounderOffer: () => ({ data: null }),
  };
});
vi.mock('../../lib/api', () => ({ default: { post: (...a: any[]) => post(...a) } }));
vi.mock('../../contexts/SubscriptionContext', () => ({
  useEntitlements: () => entitlements,
}));
vi.mock('../marketplace/marketplaceApi', () => ({
  usePurchaseAddOnViaCheckout: () => ({ mutateAsync: purchaseAsync }),
}));
vi.mock('../legal/CheckoutConsent', () => ({
  default: () => null,
  useConsentComplete: () => true,
}));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, arg?: any) =>
      arg && typeof arg === 'object' && Object.keys(arg).length
        ? `${key}::${Object.values(arg).join(',')}`
        : key,
  }),
}));

const bill = () => document.getElementById('catalog-bill') as HTMLElement;

beforeEach(() => {
  purchaseAsync.mockReset().mockResolvedValue({});
  post.mockReset();
  window.history.replaceState(null, '', '/admin/store');
  entitlements = {
    owned: [],
    license: { status: 'none' },
    snapshot: { offers: {}, purchasability: {}, owned: [] },
  };
});

describe('CatalogStore — billing interval', () => {
  it('a first purchase defaults to yearly and shows the yearly saving', () => {
    render(<CatalogStore />);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Personel Yönetimi' }));
    expect(screen.getByTestId('interval-annual')).toHaveAttribute('aria-checked', 'true');
    // 12 × 490 − 4.900 = 980 TL saved by paying yearly.
    expect(screen.getByTestId('interval-annual')).toHaveTextContent(
      'licensing:store.interval.saving::₺980,00',
    );
    expect(within(bill()).getAllByText('₺4.900,00').length).toBeGreaterThan(0);
  });

  it('switching to monthly prices the bill monthly and pays with billingInterval', async () => {
    render(<CatalogStore />);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Personel Yönetimi' }));
    fireEvent.click(screen.getByTestId('interval-monthly'));

    expect(screen.getByTestId('interval-monthly')).toHaveAttribute('aria-checked', 'true');
    expect(within(bill()).getAllByText('₺490,00').length).toBeGreaterThan(0);
    expect(screen.getByTestId('monthly-note')).toHaveTextContent(
      'licensing:store.interval.monthlyNote',
    );
    expect(
      within(bill()).getByText('licensing:store.renewalNoteMonthly::₺490,00'),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /store\.payTotal::₺490,00/ }));
    await vi.waitFor(() => expect(purchaseAsync).toHaveBeenCalled());
    expect(purchaseAsync.mock.calls[0][0].billingInterval).toBe('monthly');
  });

  it('a licensed tenant is locked to its current interval', async () => {
    entitlements = {
      owned: [],
      license: { status: 'active' },
      snapshot: {
        offers: {},
        purchasability: {},
        owned: [],
        billing: { interval: 'monthly', pendingInterval: null, nextInterval: 'monthly' },
      },
    };
    render(<CatalogStore />);
    expect(screen.getByTestId('interval-monthly')).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByTestId('interval-annual')).toBeDisabled();
    expect(screen.getByText('licensing:store.interval.locked')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('checkbox', { name: 'Personel Yönetimi' }));
    fireEvent.click(screen.getByRole('button', { name: /store\.payTotal::₺490,00/ }));
    await vi.waitFor(() => expect(purchaseAsync).toHaveBeenCalled());
    expect(purchaseAsync.mock.calls[0][0].billingInterval).toBe('monthly');
  });

  it('quotes coupons in the chosen interval and explains a yearly-only coupon', async () => {
    post.mockResolvedValue({
      data: { totalCents: 49_000, warnings: [{ code: 'coupon_yearly_only', ref: 'KURUCU' }] },
    });
    render(<CatalogStore />);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Personel Yönetimi' }));
    fireEvent.click(screen.getByTestId('interval-monthly'));
    const openCoupon = screen.queryByRole('button', { name: 'licensing:store.coupon.have' });
  if (openCoupon) fireEvent.click(openCoupon);
  fireEvent.change(screen.getByLabelText('licensing:store.coupon.label'), {
      target: { value: 'KURUCU' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'licensing:store.coupon.apply' }));

    await vi.waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent(
        'licensing:store.coupon.coupon_yearly_only',
      ),
    );
    expect(post).toHaveBeenCalledWith('/v1/checkout/quote', {
      items: [{ type: 'addon', code: 'module_personnel', qty: 1 }],
      couponCode: 'KURUCU',
      billingInterval: 'monthly',
    });
  });
});
