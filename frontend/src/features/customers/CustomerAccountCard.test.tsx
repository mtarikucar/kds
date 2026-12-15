import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (k: string, opts?: any) => (typeof opts === 'string' ? opts : k),
  }),
}));
vi.mock('../../hooks/useCurrency', () => ({ useCurrency: () => 'TRY' }));

let accountResult: any;
const collect = vi.fn();
const setLimit = vi.fn();
vi.mock('./customersApi', () => ({
  useCustomerAccount: () => accountResult,
  useCollectAccountPayment: () => ({ mutate: collect, isPending: false }),
  useSetCreditLimit: () => ({ mutate: setLimit, isPending: false }),
}));

import CustomerAccountCard from './CustomerAccountCard';

const account = (balance: string, limit: string | null = null, entries: any[] = []) => ({
  isLoading: false,
  data: {
    customer: { id: 'c1', name: 'Ahmet', accountBalance: balance, creditLimit: limit },
    entries,
  },
});

describe('CustomerAccountCard', () => {
  beforeEach(() => {
    collect.mockReset();
    setLimit.mockReset();
  });

  it('shows the statement and records a cash collection', () => {
    accountResult = account('250', '1000', [
      { id: 'e1', type: 'CHARGE', amount: '250', balanceAfter: '250', createdAt: '2026-12-15T10:00:00Z' },
    ]);
    render(<CustomerAccountCard customerId="c1" />);

    expect(screen.getByText('customers.account.types.CHARGE')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('customers.account.amount'), {
      target: { value: '100,50' },
    });
    fireEvent.click(screen.getByText('customers.account.collect'));
    expect(collect).toHaveBeenCalledWith(
      { customerId: 'c1', amount: 100.5, method: 'CASH', note: undefined },
      expect.anything(),
    );
  });

  it('blocks collecting more than the balance', () => {
    accountResult = account('50');
    render(<CustomerAccountCard customerId="c1" />);
    fireEvent.change(screen.getByLabelText('customers.account.amount'), {
      target: { value: '80' },
    });
    expect(screen.getByText('customers.account.overBalance')).toBeInTheDocument();
    expect(screen.getByText('customers.account.collect').closest('button')).toBeDisabled();
  });

  it('hides the collection form when nothing is owed, and clears the limit with an empty field', () => {
    accountResult = account('0', '500');
    render(<CustomerAccountCard customerId="c1" />);
    expect(screen.queryByText('customers.account.collectTitle')).toBeNull();

    fireEvent.change(screen.getByLabelText('customers.account.creditLimit'), {
      target: { value: '' },
    });
    fireEvent.click(screen.getByText('customers.account.saveLimit'));
    expect(setLimit).toHaveBeenCalledWith(
      { customerId: 'c1', creditLimit: null },
      expect.anything(),
    );
  });
});
