import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, fireEvent, waitFor, act } from '@testing-library/react';
import { renderWithProviders } from '../../test/test-utils';
import KioskPage, { shortOrderNumber, KIOSK_IDLE_MS } from './KioskPage';
import { useCartStore } from '../../store/cartStore';

const get = vi.fn();
const post = vi.fn();
let paired = true;

vi.mock('../../features/kiosk/kioskClient', () => ({
  readKioskTokens: () => (paired ? { id: 's1', screenToken: 'x', refreshToken: 'y' } : null),
  clearKioskTokens: vi.fn(),
  createKioskClient: () => ({ get, post }),
}));
vi.mock('../qr-menu/ProductDetailModalWithCart', () => ({ default: () => null }));

const product = { id: 'p1', name: 'Adana', price: 200, image: null } as any;

describe('KioskPage', () => {
  beforeEach(() => {
    paired = true;
    get.mockResolvedValue({
      data: {
        tenant: { name: 'Lokanta', currency: 'TRY' },
        settings: { primaryColor: '#111', secondaryColor: '#eee', logoUrl: null, showImages: false },
        categories: [{ id: 'c1', name: 'Kebap', products: [product] }],
      },
    });
    post.mockReset();
    useCartStore.getState().clearCart();
  });

  it('shortens the order number to its last 4 characters', () => {
    expect(shortOrderNumber('ORD-1797337707741-CB1ED664')).toBe('D664');
  });

  it('asks an unpaired device to be set up', () => {
    paired = false;
    renderWithProviders(<KioskPage />);
    expect(screen.getByText(/kiosk.notPairedTitle|kiosk olarak ayarlı değil|not set up as a kiosk/)).toBeInTheDocument();
  });

  it('takes an order end to end and shows the short number', async () => {
    post.mockResolvedValue({ data: { orderNumber: 'ORD-1-AB12' } });
    renderWithProviders(<KioskPage />);
    const takeAway = await screen.findByRole('button', { name: /kiosk.takeAway|Paket alacağım|Take away/ });
    await waitFor(() => expect(takeAway).not.toBeDisabled());
    fireEvent.click(takeAway);
    expect(await screen.findByText('Adana')).toBeInTheDocument();

    act(() => useCartStore.getState().addItem(product, 2, []));
    fireEvent.click(screen.getByRole('button', { name: /kiosk.reviewOrder|gözden geçir|Review order/ }));
    fireEvent.click(screen.getByRole('button', { name: /kiosk.placeOrder|Siparişi ver|Place order/ }));

    await waitFor(() => expect(screen.getByTestId('kiosk-number')).toHaveTextContent('AB12'));
    const body = post.mock.calls[0][1];
    expect(post.mock.calls[0][0]).toBe('/v1/display/orders');
    expect(body.type).toBe('TAKEAWAY');
    expect(body.items).toEqual([{ productId: 'p1', quantity: 2 }]);
    expect(useCartStore.getState().items).toHaveLength(0);
  });

  it('goes back to the welcome screen and empties the cart when idle', async () => {
    renderWithProviders(<KioskPage />);
    const eatIn = await screen.findByRole('button', { name: /kiosk.eatIn|Burada yiyeceğim|Eat in/ });
    await waitFor(() => expect(eatIn).not.toBeDisabled());
    vi.useFakeTimers();
    try {
      fireEvent.click(eatIn);
      act(() => useCartStore.getState().addItem(product, 1, []));
      act(() => {
        vi.advanceTimersByTime(KIOSK_IDLE_MS + 10);
      });
      expect(useCartStore.getState().items).toHaveLength(0);
      expect(screen.getByRole('button', { name: /kiosk.eatIn|Burada yiyeceğim|Eat in/ })).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });
});
