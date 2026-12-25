import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import i18next from 'i18next';
import enStock from '../../../i18n/locales/en/stock.json';
import { useBranchScopeStore } from '../../../store/branchScopeStore';
import type { StockTransfer } from '../purchasingApi';

const send = { mutate: vi.fn(), isPending: false };
vi.mock('../purchasingApi', () => ({ useSendDespatchNote: () => send }));
vi.mock('../../../contexts/SubscriptionContext', () => ({
  useSubscription: () => ({ hasIntegration: () => true }),
}));

import DespatchNoteCell from './DespatchNoteCell';

const transfer = (over: Partial<StockTransfer> = {}): StockTransfer => ({
  id: 't1',
  transferNumber: 'TR-1',
  fromBranchId: 'here',
  toBranchId: 'there',
  status: 'PENDING',
  items: [],
  createdAt: '2026-12-25T00:00:00.000Z',
  ...over,
});
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe('DespatchNoteCell', () => {
  beforeAll(() => {
    i18next.addResourceBundle('en', 'stock', enStock, true, true);
  });
  beforeEach(() => {
    send.mutate.mockReset();
    useBranchScopeStore.setState({ branchId: 'here' });
  });

  it('lets only the sending branch send it', () => {
    render(<DespatchNoteCell transfer={transfer({ fromBranchId: 'other' })} />);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('shows the number once sent', () => {
    render(
      <DespatchNoteCell
        transfer={transfer({
          despatchNote: {
            documentNumber: 'IRS2026000000001',
            externalStatus: 'SYNCED',
            syncError: null,
          },
        })}
      />
    );
    expect(screen.getByText('IRS2026000000001')).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('sends the plate with either the driver or the transport company', () => {
    render(<DespatchNoteCell transfer={transfer()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Send e-İrsaliye' }));
    const submit = screen.getByRole('button', { name: 'Send' });
    type('Vehicle plate', '42 abc 123');
    expect(submit).toBeDisabled();
    type('Driver’s first name', 'Ali');
    type('Driver’s last name', 'Yılmaz');
    type('Driver’s Turkish ID number', '12345678901');
    fireEvent.click(submit);
    expect(send.mutate.mock.calls[0][0]).toEqual({
      id: 't1',
      plate: '42ABC123',
      driverFirstName: 'Ali',
      driverLastName: 'Yılmaz',
      driverNationalId: '12345678901',
    });

    fireEvent.click(screen.getByLabelText('Transport company'));
    type('Company name', 'Hızlı Nakliyat');
    type('Tax number', '1234567890');
    fireEvent.click(submit);
    expect(send.mutate.mock.calls[1][0]).toEqual({
      id: 't1',
      plate: '42ABC123',
      carrierName: 'Hızlı Nakliyat',
      carrierTaxId: '1234567890',
    });
  });
});
