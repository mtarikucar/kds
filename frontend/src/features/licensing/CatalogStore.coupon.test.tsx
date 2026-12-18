import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import CatalogStore from './CatalogStore';

/**
 * Launch coupon in the store. The server prices it (/v1/checkout/quote, the
 * pricer checkout charges from); the store must show that figure, send the
 * code with the payment, and say why when the server refuses it.
 */
const purchaseAsync = vi.fn();
const post = vi.fn();

const product = (over: Partial<any> = {}) => ({
  code: 'module_personnel',
  name: 'Personel Yönetimi',
  description: null,
  kind: 'module',
  billing: 'annual',
  priceCents: 99_000,
  currency: 'TRY',
  creditKind: null,
  creditUnits: null,
  requiresLicense: false,
  sortOrder: 0,
  deps: [],
  ...over,
});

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
  useEntitlements: () => ({
    owned: [],
    license: { status: 'active' },
    snapshot: { offers: {}, purchasability: {}, owned: [] },
    offerFor: () => null,
  }),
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
const applyCoupon = (code: string) => {
  const openCoupon = screen.queryByRole('button', { name: 'licensing:store.coupon.have' });
  if (openCoupon) fireEvent.click(openCoupon);
  fireEvent.change(screen.getByLabelText('licensing:store.coupon.label'), {
    target: { value: code },
  });
  fireEvent.click(screen.getByRole('button', { name: 'licensing:store.coupon.apply' }));
};

beforeEach(() => {
  purchaseAsync.mockReset().mockResolvedValue({});
  post.mockReset();
  window.history.replaceState(null, '', '/admin/license');
});

describe('CatalogStore — coupon', () => {
  it('shows the server-priced total and pays with the code', async () => {
    post.mockResolvedValue({
      data: { totalCents: 50_000, couponCode: 'KURUCU', warnings: [] },
    });
    render(<CatalogStore />);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Personel Yönetimi' }));
    applyCoupon('kurucu');

    await vi.waitFor(() =>
      expect(within(bill()).getByText(/store\.coupon\.applied::KURUCU/)).toBeInTheDocument(),
    );
    expect(post).toHaveBeenCalledWith('/v1/checkout/quote', {
      items: [{ type: 'addon', code: 'module_personnel', qty: 1 }],
      couponCode: 'KURUCU',
      billingInterval: 'annual',
    });
    expect(within(bill()).getByText('−₺490,00')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /store\.payTotal::₺500,00/ }));
    await vi.waitFor(() => expect(purchaseAsync).toHaveBeenCalled());
    expect(purchaseAsync.mock.calls[0][0].couponCode).toBe('KURUCU');
  });

  it('shows the founder renewal price the server quoted, not the list price', async () => {
    post.mockResolvedValue({
      data: { totalCents: 50_000, renewalCents: 60_000, couponCode: 'KURUCU', warnings: [] },
    });
    render(<CatalogStore />);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Personel Yönetimi' }));
    expect(
      within(bill()).getByText('licensing:store.renewalNote::₺990,00'),
    ).toBeInTheDocument();
    applyCoupon('KURUCU');

    await vi.waitFor(() =>
      expect(
        within(bill()).getByText('licensing:store.renewalNoteCoupon::₺600,00'),
      ).toBeInTheDocument(),
    );
  });

  it('explains a refused coupon and pays list price without it', async () => {
    post.mockResolvedValue({
      data: {
        totalCents: 99_000,
        warnings: [{ code: 'coupon_not_applicable', ref: 'KURUCU' }],
      },
    });
    render(<CatalogStore />);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Personel Yönetimi' }));
    applyCoupon('KURUCU');

    await vi.waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent(
        'licensing:store.coupon.coupon_not_applicable',
      ),
    );
    fireEvent.click(screen.getByRole('button', { name: /store\.payTotal::₺990,00/ }));
    await vi.waitFor(() => expect(purchaseAsync).toHaveBeenCalled());
    expect(purchaseAsync.mock.calls[0][0]).not.toHaveProperty('couponCode');
  });

  it('takes the code from a ?kupon= link', async () => {
    window.history.replaceState(null, '', '/admin/license?kupon=kurucu');
    post.mockResolvedValue({
      data: { totalCents: 50_000, couponCode: 'KURUCU', warnings: [] },
    });
    render(<CatalogStore />);
    expect(screen.getByLabelText('licensing:store.coupon.label')).toHaveValue('KURUCU');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Personel Yönetimi' }));
    await vi.waitFor(() => expect(post).toHaveBeenCalled());
  });
});
