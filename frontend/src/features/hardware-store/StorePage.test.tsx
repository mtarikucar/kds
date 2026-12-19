import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import i18next from 'i18next';
import enHardware from '../../i18n/locales/en/hardware.json';
import type { HardwareProduct } from './storeApi';
import { useCartStore } from './cartStore';

// StorePage wires the catalogue grid to the in-memory Zustand cart and the
// quote/intent mutations. We mock the storeApi *hooks* but keep the pure
// helpers (formatMoney / SALE_MODE_DISCLAIMER_TR) real, mock auth + branches,
// stub ShippingAddressForm, and drive the real cart store. Assertions cover
// the saleMode CTA branches, add/remove, the getQuote totals, and that
// opening checkout mounts the address form.

const products: { data: HardwareProduct[]; isLoading: boolean } = { data: [], isLoading: false };
const quote = { mutateAsync: vi.fn(), reset: vi.fn(), isPending: false, data: undefined as any };
const intent = { mutateAsync: vi.fn(), isPending: false };
const hardwareOrders: { data: any[]; refetch: ReturnType<typeof vi.fn> } = {
  data: [],
  refetch: vi.fn(),
};

vi.mock('./storeApi', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./storeApi')>();
  return {
    ...actual,
    useListProducts: () => products,
    useCategories: () => ({ data: [{ value: 'kds', labelTr: 'KDS' }] }),
    useQuoteCart: () => quote,
    useCreateCheckoutIntent: () => intent,
    useListHardwareOrders: () => hardwareOrders,
  };
});

// v3.7.0 — Print3dStoreCard renders unconditionally (category 'all'/'service')
// once the offer is available, so every test in this file that hits the
// products-loaded branch also mounts it. Mock its data hook + the
// country-profile currency hook it now depends on (StorePage itself never
// touches useFormatCurrency — this mock only exists to satisfy the card).
const print3dOffer = {
  data: {
    available: true,
    basePriceCents: 150000,
    perItemCents: 5000,
    currency: 'TRY',
    minItems: 1,
    maxItems: 50,
    partnerName: 'Figurunica',
    partnerUrl: 'https://figurunica.com',
  },
};
vi.mock('../print3d/print3dApi', () => ({
  useGetPrint3dOffer: () => print3dOffer,
  print3dKeys: { offer: () => ['print3d', 'offer'] },
}));
vi.mock('../../hooks/useFormatCurrency', () => ({
  useFormatCurrencyExtended: () => ({
    formatCurrency: (a: number) => String(a),
    formatWithCurrency: (a: number, c: string) => `${a} ${c}`,
    currency: 'TRY',
  }),
  useFormatCurrency: () => (a: number) => String(a),
}));

vi.mock('../branches/branchesApi', () => ({
  useListBranches: () => ({ data: [] }),
}));

vi.mock('../../store/authStore', () => ({
  useAuthStore: (sel: any) =>
    sel({ user: { email: 'op@x.com', firstName: 'Op', lastName: 'Erator' } }),
}));

// Onamın kendi spec'i var; burada üç yasal-belge sorgusunu her senaryoya
// sürüklerdi. CatalogStore.test.tsx'teki yerleşik desen: `useConsentComplete`
// bir bayrakla değiştirilir. Fark: buradaki stub GERÇEKTEN onChange çağırır,
// çünkü testin iddiası "hangi id'ler gönderildi" — `default: () => null`
// olsaydı acceptedDocs sonsuza dek [] kalır ve iddia hiç yeşile dönmezdi.
let consentComplete = true;
vi.mock('../legal/CheckoutConsent', () => ({
  default: ({ onChange }: { onChange: (ids: string[]) => void }) => (
    <button
      data-testid="tick-consents"
      onClick={() => onChange(['doc-kvkk', 'doc-sales', 'doc-refund'])}
    >
      consents
    </button>
  ),
  useConsentComplete: () => consentComplete,
}));

// ShippingAddressForm has its own spec; stub it to a button that calls
// onSubmit so we can assert the checkout intent wiring without re-testing the
// form internals.
vi.mock('./ShippingAddressForm', () => ({
  default: ({ onSubmit }: { onSubmit: (r: any) => void }) => (
    <button
      data-testid="ship-submit"
      onClick={() =>
        onSubmit({
          address: {
            recipientName: 'Op Erator',
            phone: '+90',
            line1: 'L1',
            city: 'İstanbul',
            country: 'Türkiye',
          },
        })
      }
    >
      ship
    </button>
  ),
}));

import StorePage from './StorePage';

beforeAll(() => {
  i18next.addResourceBundle('en', 'hardware', enHardware, true, true);
});

function makeProduct(over: Partial<HardwareProduct> = {}): HardwareProduct {
  return {
    id: 'p-1',
    sku: 'KDS-15',
    category: 'kds',
    name: 'KDS Screen 15"',
    brand: 'Hummy',
    model: null,
    description: 'A screen',
    priceCents: 50000,
    rentalMonthlyCents: null,
    currency: 'TRY',
    warrantyMonths: 24,
    images: [],
    stockStatus: 'in_stock',
    saleMode: 'DIRECT_SALE',
    ...over,
  };
}

function renderStore() {
  return render(
    <MemoryRouter>
      <StorePage />
    </MemoryRouter>,
  );
}

describe('StorePage', () => {
  beforeEach(() => {
    products.data = [];
    products.isLoading = false;
    quote.mutateAsync.mockReset();
    quote.isPending = false;
    quote.data = undefined;
    intent.mutateAsync.mockReset();
    intent.isPending = false;
    hardwareOrders.data = [];
    hardwareOrders.refetch.mockReset();
    consentComplete = true;
    // Reset the shared in-memory cart between tests.
    useCartStore.getState().clear();
    window.sessionStorage.clear();
  });

  it('shows the empty-category copy when no products are returned', () => {
    products.data = [];
    renderStore();
    expect(screen.getByText('No products in this category.')).toBeInTheDocument();
  });

  it('adds a DIRECT_SALE product to the cart and shows it in the cart panel', () => {
    products.data = [makeProduct({ name: 'KDS Screen 15"' })];
    renderStore();

    expect(screen.getByText('Your cart is empty.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Add to cart' }));

    // Cart store now holds the line; the panel lists it with a qty stepper.
    expect(useCartStore.getState().lines).toHaveLength(1);
    const cart = screen.getByText('Cart').closest('aside')!;
    expect(within(cart).getByText('KDS Screen 15"')).toBeInTheDocument();
    expect(within(cart).getByText('1')).toBeInTheDocument();
    expect(within(cart).getByRole('button', { name: 'Increase quantity' })).toBeInTheDocument();
  });

  it('disables the add button for an out-of-stock product', () => {
    products.data = [makeProduct({ stockStatus: 'out_of_stock' })];
    renderStore();
    const btn = screen.getByRole('button', { name: 'Out of stock' });
    expect(btn).toBeDisabled();
  });

  it('renders a "By quote" CTA (link, not add) for a QUOTE_ONLY product + its disclaimer', () => {
    products.data = [makeProduct({ saleMode: 'QUOTE_ONLY', sku: 'YAZAR-1' })];
    renderStore();

    // No add-to-cart button for quote-only; a "Get Quote" link instead
    // (card CTA copy "Get Quote" is distinct from the cart's "Get quote").
    expect(screen.queryByRole('button', { name: 'Add to cart' })).not.toBeInTheDocument();
    const link = screen.getByRole('link', { name: 'Get Quote' });
    expect(link).toHaveAttribute('href', '/admin/store/YAZAR-1');
    // The shared regulatory disclaimer copy is shown verbatim.
    expect(screen.getByText(/doğrudan satışa kapalıdır/)).toBeInTheDocument();
  });

  it('renders an outbound provider link for a PARTNER_REDIRECT product with a valid https url', () => {
    products.data = [
      makeProduct({
        saleMode: 'PARTNER_REDIRECT',
        partnerRedirect: { partnerName: 'BankX', partnerUrl: 'https://bankx.example/pos' },
      }),
    ];
    renderStore();
    const link = screen.getByRole('link', { name: 'Go to provider' });
    expect(link).toHaveAttribute('href', 'https://bankx.example/pos');
    expect(link).toHaveAttribute('target', '_blank');
  });

  it('removes a line from the cart when Remove is clicked', () => {
    products.data = [makeProduct()];
    renderStore();
    fireEvent.click(screen.getByRole('button', { name: 'Add to cart' }));
    expect(useCartStore.getState().lines).toHaveLength(1);

    const cart = screen.getByText('Cart').closest('aside')!;
    fireEvent.click(within(cart).getByRole('button', { name: 'Remove' }));
    expect(useCartStore.getState().lines).toHaveLength(0);
    expect(screen.getByText('Your cart is empty.')).toBeInTheDocument();
  });

  it('requests a quote from the live endpoint and renders the returned totals', async () => {
    products.data = [makeProduct()];
    quote.mutateAsync.mockResolvedValue({});
    quote.data = {
      lines: [],
      currency: 'TRY',
      subtotalCents: 50000,
      taxCents: 9000,
      shippingCents: 2500,
      totalCents: 61500,
      warnings: [],
      isPureRecurring: false,
    };
    renderStore();
    fireEvent.click(screen.getByRole('button', { name: 'Add to cart' }));

    fireEvent.click(screen.getByRole('button', { name: 'Get quote' }));
    await waitFor(() =>
      expect(quote.mutateAsync).toHaveBeenCalledWith({
        items: [{ type: 'hardware', sku: 'KDS-15', qty: 1, acquisition: 'sell' }],
      }),
    );

    // The totals block reflects the quote (tr-TR formatting).
    const cart = screen.getByText('Cart').closest('aside')!;
    expect(within(cart).getByText('VAT')).toBeInTheDocument();
    expect(within(cart).getByText('Total')).toBeInTheDocument();
    expect(within(cart).getByText(/615,00/)).toBeInTheDocument(); // 61500 cents
  });

  it('opens the checkout modal and fires the checkout intent on address submit', async () => {
    products.data = [makeProduct()];
    intent.mutateAsync.mockResolvedValue({ paymentLink: '' });
    const { rerender } = renderStore();
    fireEvent.click(screen.getByRole('button', { name: 'Add to cart' }));

    // No modal yet, and Checkout stays locked until a quote is fetched.
    expect(screen.queryByTestId('ship-submit')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Checkout' })).toBeDisabled();

    // Simulate a fetched quote (as the real mutation's onSuccess would).
    quote.data = {
      lines: [],
      currency: 'TRY',
      subtotalCents: 50000,
      taxCents: 9000,
      shippingCents: 2500,
      totalCents: 61500,
      warnings: [],
      isPureRecurring: false,
    };
    rerender(
      <MemoryRouter>
        <StorePage />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Checkout' }));
    expect(screen.getByText('Delivery details')).toBeInTheDocument();

    // Submitting the (stubbed) address form drives the checkout intent.
    fireEvent.click(screen.getByTestId('ship-submit'));
    await waitFor(() => expect(intent.mutateAsync).toHaveBeenCalledTimes(1));
    const arg = intent.mutateAsync.mock.calls[0][0];
    expect(arg.cart.items).toEqual([
      { type: 'hardware', sku: 'KDS-15', qty: 1, acquisition: 'sell' },
    ]);
    expect(arg.buyer.email).toBe('op@x.com');
  });

  it('shows the bring-your-own-device list and dismisses it', () => {
    products.data = [makeProduct()];
    window.localStorage.removeItem('hardware-store-byo-dismiss-v1');
    renderStore();
    expect(screen.getByText('Use the devices you already have.')).toBeInTheDocument();
    // The compatibility list is collapsed until asked for.
    expect(screen.queryByText('Receipt and kitchen printer')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Show compatible devices' }));
    expect(screen.getByText('Receipt and kitchen printer')).toBeInTheDocument();
    expect(screen.getByText('Fiscal cash register (ÖKC)')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Got it, close' }));
    expect(screen.queryByText('Use the devices you already have.')).not.toBeInTheDocument();
    expect(window.localStorage.getItem('hardware-store-byo-dismiss-v1')).toBe('1');
  });

  it('hides the stale list price on a quote-only device and shows "Price on quote"', () => {
    products.data = [makeProduct({ saleMode: 'QUOTE_ONLY', category: 'printer', sku: 'PR-1' })];
    renderStore();
    expect(screen.getByText('Price on quote')).toBeInTheDocument();
    expect(screen.queryByText(/List:/)).not.toBeInTheDocument();
    // Generic (non-fiscal) quote copy: reply within a business day.
    expect(screen.getByText(/1 iş günü/)).toBeInTheDocument();
  });

  it('routes an on-site quote-only service to its quote form, without a fixed price', () => {
    products.data = [
      makeProduct({
        id: 's-1',
        sku: 'install-full-pos',
        category: 'service',
        name: 'Tam POS kurulumu',
        saleMode: 'QUOTE_ONLY',
        serviceMeta: { serviceType: 'onsite' },
      } as any),
    ];
    renderStore();
    const link = screen.getByRole('link', { name: 'Get Quote' });
    expect(link).toHaveAttribute('href', '/admin/store/install-full-pos');
    expect(screen.getByText('Price on quote')).toBeInTheDocument();
  });

  describe('quote-before-pay lock', () => {
    it('keeps Checkout disabled with an empty cart, and with a non-empty cart before a quote exists', () => {
      products.data = [makeProduct()];
      renderStore();
      // Empty cart — no Checkout button rendered at all (cart panel shows
      // the empty-cart copy instead).
      expect(screen.queryByRole('button', { name: 'Checkout' })).not.toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: 'Add to cart' }));
      // Cart has a line now, but no quote has been fetched yet — Checkout
      // must stay locked (pre-fix this only checked lines.length).
      expect(screen.getByRole('button', { name: 'Checkout' })).toBeDisabled();
    });

    it('enables Checkout once a quote is fetched, and re-locks it after any cart mutation', () => {
      products.data = [makeProduct()];
      const { rerender } = renderStore();
      fireEvent.click(screen.getByRole('button', { name: 'Add to cart' }));
      expect(screen.getByRole('button', { name: 'Checkout' })).toBeDisabled();

      quote.data = {
        lines: [],
        currency: 'TRY',
        subtotalCents: 50000,
        taxCents: 9000,
        shippingCents: 2500,
        totalCents: 61500,
        warnings: [],
        isPureRecurring: false,
      };
      rerender(
        <MemoryRouter>
          <StorePage />
        </MemoryRouter>,
      );
      expect(screen.getByRole('button', { name: 'Checkout' })).toBeEnabled();

      // Any cart mutation invalidates the quote (the existing effect calls
      // quote.reset()); assert the button re-locks once that invalidation
      // is reflected, instead of staying clickable against a stale quote.
      fireEvent.click(screen.getByRole('button', { name: 'Add to cart' }));
      expect(quote.reset).toHaveBeenCalled();
      quote.data = undefined; // mirrors what the real hook's reset() clears
      rerender(
        <MemoryRouter>
          <StorePage />
        </MemoryRouter>,
      );
      expect(screen.getByRole('button', { name: 'Checkout' })).toBeDisabled();
    });
  });

  describe('cart line quantity stepper', () => {
    it('increases a hardware line quantity via +, calling cartStore.setQty and re-invalidating the quote', () => {
      products.data = [makeProduct()];
      renderStore();
      fireEvent.click(screen.getByRole('button', { name: 'Add to cart' }));
      expect(useCartStore.getState().lines[0].qty).toBe(1);

      const cart = screen.getByText('Cart').closest('aside')!;
      quote.reset.mockClear();
      fireEvent.click(within(cart).getByRole('button', { name: 'Increase quantity' }));

      expect(useCartStore.getState().lines[0].qty).toBe(2);
      expect(within(cart).getByText('2')).toBeInTheDocument();
      // cartItems changed → the cart-change effect re-fires, invalidating
      // any previously-fetched quote.
      expect(quote.reset).toHaveBeenCalled();
    });

    it('decreases a hardware line quantity via −, floored at 1', () => {
      products.data = [makeProduct()];
      renderStore();
      fireEvent.click(screen.getByRole('button', { name: 'Add to cart' }));

      const cart = screen.getByText('Cart').closest('aside')!;
      fireEvent.click(within(cart).getByRole('button', { name: 'Decrease quantity' }));
      expect(useCartStore.getState().lines[0].qty).toBe(1);
    });
  });

  describe('payment return result panel', () => {
    it('shows the checkout-result panel instead of the store grid when returning with ?intent=', () => {
      hardwareOrders.data = [{ id: 'ord-9', paymentRef: 'pending', status: 'paid' }];
      render(
        <MemoryRouter initialEntries={['/admin/store?tab=hardware&intent=pending']}>
          <StorePage />
        </MemoryRouter>,
      );
      expect(screen.getByText('Payment received')).toBeInTheDocument();
      expect(screen.queryByText('Cart')).not.toBeInTheDocument();
    });

    it('shows the pending/confirming state when no matching order exists yet', () => {
      hardwareOrders.data = [];
      render(
        <MemoryRouter initialEntries={['/admin/store?tab=hardware&intent=pending']}>
          <StorePage />
        </MemoryRouter>,
      );
      expect(screen.getByText('Confirming your payment')).toBeInTheDocument();
    });
  });

  it('sends acceptedDocumentIds with the checkout intent', async () => {
    products.data = [makeProduct()];
    intent.mutateAsync.mockResolvedValue({ paymentRef: 'CK-1', paymentLink: '' });
    const { rerender } = renderStore();
    fireEvent.click(screen.getAllByText(enHardware.store.card.addToCart)[0]);
    // Checkout stays locked until a quote exists (quote-before-pay lock) —
    // mirror the existing "opens the checkout modal…" test's pattern.
    quote.data = {
      lines: [],
      currency: 'TRY',
      subtotalCents: 50000,
      taxCents: 9000,
      shippingCents: 2500,
      totalCents: 61500,
      warnings: [],
      isPureRecurring: false,
    };
    rerender(
      <MemoryRouter>
        <StorePage />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByText(enHardware.store.checkout));
    fireEvent.click(await screen.findByTestId('tick-consents'));
    fireEvent.click(screen.getByTestId('ship-submit'));
    await waitFor(() => expect(intent.mutateAsync).toHaveBeenCalled());
    expect(intent.mutateAsync.mock.calls[0][0].acceptedDocumentIds).toEqual([
      'doc-kvkk',
      'doc-sales',
      'doc-refund',
    ]);
  });

  it('does not start a checkout while the three consents are unticked', async () => {
    consentComplete = false;
    products.data = [makeProduct()];
    const { rerender } = renderStore();
    fireEvent.click(screen.getAllByText(enHardware.store.card.addToCart)[0]);
    quote.data = {
      lines: [],
      currency: 'TRY',
      subtotalCents: 50000,
      taxCents: 9000,
      shippingCents: 2500,
      totalCents: 61500,
      warnings: [],
      isPureRecurring: false,
    };
    rerender(
      <MemoryRouter>
        <StorePage />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByText(enHardware.store.checkout));
    fireEvent.click(await screen.findByTestId('ship-submit'));
    expect(intent.mutateAsync).not.toHaveBeenCalled();
  });

  describe('print3d single-card surface (Görev 15)', () => {
    it('does not render the raw print3d SKUs as separate service cards', () => {
      products.data = [
        makeProduct({ id: 'p-b', sku: 'print3d_base', category: 'service', name: '3D baskı figür — hizmet bedeli' }),
        makeProduct({ id: 'p-i', sku: 'print3d_item', category: 'service', name: '3D baskı figür — ürün başına' }),
        makeProduct({ id: 'p-s', sku: 'install-yazarkasa-gib', category: 'service', name: 'Yazarkasa kurulum' }),
      ];
      renderStore();
      expect(screen.queryByText('3D baskı figür — hizmet bedeli')).toBeNull();
      expect(screen.queryByText('3D baskı figür — ürün başına')).toBeNull();
      expect(screen.getByText('Yazarkasa kurulum')).toBeTruthy();
    });

    it('renders a single 3D print card that links to the wizard', () => {
      products.data = [
        makeProduct({ id: 'p-b', sku: 'print3d_base', category: 'service' }),
        makeProduct({ id: 'p-i', sku: 'print3d_item', category: 'service' }),
      ];
      renderStore();
      const cards = screen.getAllByTestId('print3d-store-card');
      expect(cards).toHaveLength(1);
      expect(within(cards[0]).getByRole('link', { name: enHardware.print3d.card.cta })).toHaveAttribute(
        'href',
        '/admin/store/print3d',
      );
    });

    it('hides the Hizmetler section heading when the only service rows are the print3d SKUs', () => {
      // Filtreyi düzeltip kapıyı düzeltmemek, boş bir ızgaranın üstünde
      // "Hizmetler" başlığı bırakırdı.
      products.data = [
        makeProduct({ id: 'p-b', sku: 'print3d_base', category: 'service' }),
        makeProduct({ id: 'p-i', sku: 'print3d_item', category: 'service' }),
      ];
      renderStore();
      expect(screen.queryByText(enHardware.store.servicesTitle)).toBeNull();
    });

    it('does not sell either raw print3d SKU as its own purchasable card even when it is the ONLY product', () => {
      // A narrower single-row catalogue than the pairing tests above — this
      // is the shape that would slip through if the filter only fired for
      // "both rows present" instead of testing each row independently.
      products.data = [makeProduct({ id: 'p-b', sku: 'print3d_base', category: 'service' })];
      renderStore();
      expect(screen.queryByRole('button', { name: /sepete ekle|add to cart/i })).toBeNull();
      // The only purchasable-looking card on the page is the single print3d
      // wizard card — never a card keyed to the raw SKU itself.
      expect(screen.getAllByTestId('print3d-store-card')).toHaveLength(1);
    });
  });
});
