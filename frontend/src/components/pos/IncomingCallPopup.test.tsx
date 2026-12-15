import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (k: string, o?: any) => (o?.count ? `${k}:${o.count}` : k),
    i18n: { language: 'tr' },
  }),
}));
vi.mock('../../hooks/useFormatCurrency', () => ({
  useFormatCurrency: () => (n: number) => `₺${n}`,
}));

import IncomingCallPopup from './IncomingCallPopup';

const call: any = {
  callerEventId: 'ce1',
  callId: 'c1',
  providerId: 'pbx',
  kind: 'incoming',
  phone: '+905321112233',
  occurredAt: new Date().toISOString(),
  customer: { id: 'cu1', name: 'Ayşe', address: 'Atatürk Cd. 5', notes: null },
  orderCount: 7,
  recentOrders: [{ id: 'o1', orderNumber: 'A-1', finalAmount: '120', createdAt: new Date().toISOString(), type: 'DELIVERY' }],
};

describe('IncomingCallPopup', () => {
  it('shows the caller with address and history, and starts a delivery order', () => {
    const onTake = vi.fn();
    render(<IncomingCallPopup calls={[call]} onTakeDelivery={onTake} onDismiss={vi.fn()} />);
    expect(screen.getByText('Ayşe')).toBeTruthy();
    expect(screen.getByText('Atatürk Cd. 5')).toBeTruthy();
    expect(screen.getByText('caller.history:7')).toBeTruthy();
    fireEvent.click(screen.getByTestId('take-delivery-c1'));
    expect(onTake).toHaveBeenCalledWith(call);
  });

  it('labels an unknown number as a new caller', () => {
    render(
      <IncomingCallPopup
        calls={[{ ...call, customer: null, orderCount: 0, recentOrders: [] }]}
        onTakeDelivery={vi.fn()}
        onDismiss={vi.fn()}
      />,
    );
    expect(screen.getByText('caller.newCaller')).toBeTruthy();
    expect(screen.getByText('caller.noHistory')).toBeTruthy();
  });

  it('renders nothing without calls', () => {
    const { container } = render(
      <IncomingCallPopup calls={[]} onTakeDelivery={vi.fn()} onDismiss={vi.fn()} />,
    );
    expect(container.firstChild).toBeNull();
  });
});
