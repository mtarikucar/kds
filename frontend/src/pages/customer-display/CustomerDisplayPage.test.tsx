import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, act, cleanup } from '@testing-library/react';
import { CUSTOMER_DISPLAY_CHANNEL } from '../../features/customerDisplay/customerDisplayChannel';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string) => k }),
}));

import CustomerDisplayPage from './CustomerDisplayPage';

/** Deliver a message the way the POS would, and let the listener run. */
async function send(msg: unknown) {
  const ch = new BroadcastChannel(CUSTOMER_DISPLAY_CHANNEL);
  await act(async () => {
    ch.postMessage(msg);
    await new Promise((r) => setTimeout(r, 20));
  });
  ch.close();
}

describe('CustomerDisplayPage', () => {
  afterEach(() => cleanup());

  it('asks the POS for its state, then shows the cart, the amount due and a thank-you', async () => {
    const pos = new BroadcastChannel(CUSTOMER_DISPLAY_CHANNEL);
    const heard: any[] = [];
    pos.onmessage = (e) => heard.push(e.data);
    render(<CustomerDisplayPage />);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(heard).toContainEqual({ type: 'hello' });
    pos.close();

    expect(screen.getByText('customerDisplay.welcome')).toBeTruthy();

    await send({
      type: 'cart',
      lines: [{ key: 'a', name: 'Lahmacun', quantity: 2, lineTotal: '₺200,00' }],
      subtotal: '₺200,00',
      total: '₺200,00',
    });
    expect(screen.getByText('Lahmacun')).toBeTruthy();
    expect(screen.getByTestId('customer-display-total').textContent).toBe('₺200,00');

    await send({ type: 'due', total: '₺180,00' });
    expect(screen.getByText('customerDisplay.amountDue')).toBeTruthy();

    await send({ type: 'paid', total: '₺180,00' });
    expect(screen.getByText('customerDisplay.thanks')).toBeTruthy();
  });

  it('shows kuver and service charge so the lines add up to the total', async () => {
    render(<CustomerDisplayPage />);
    await send({
      type: 'cart',
      lines: [{ key: 'a', name: 'Humus', quantity: 1, lineTotal: '₺85,00' }],
      subtotal: '₺85,00',
      cover: '₺40,00',
      service: '₺8,50',
      total: '₺133,50',
    });
    expect(screen.getByText('customerDisplay.subtotal')).toBeTruthy();
    expect(screen.getByText('customerDisplay.cover')).toBeTruthy();
    expect(screen.getByText('₺40,00')).toBeTruthy();
    expect(screen.getByText('customerDisplay.service')).toBeTruthy();
    expect(screen.getByText('₺8,50')).toBeTruthy();
  });
});
