import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Search, Check } from 'lucide-react';
import { useCustomerSearch } from '../../features/customers/customersApi';
import { useFormatCurrency } from '../../hooks/useFormatCurrency';
import { Customer } from '../../types';

interface Props {
  value?: string;
  onChange: (customer: Customer | null) => void;
  /** Bill amount, used to warn when the credit limit would be exceeded. */
  amount: number;
}

/** Finds the customer whose cari hesap a veresiye payment goes on. */
const AccountCustomerPicker = ({ value, onChange, amount }: Props) => {
  const { t } = useTranslation('pos');
  const formatPrice = useFormatCurrency();
  const [search, setSearch] = useState('');
  const { data, isLoading } = useCustomerSearch(search);
  const customers = data?.data ?? [];

  return (
    <div className="space-y-2">
      <label className="block text-sm font-medium text-slate-700">
        {t('payment.account.customer')}
      </label>
      <div className="relative">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={t('payment.account.searchPlaceholder')}
          aria-label={t('payment.account.searchPlaceholder')}
          className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm focus:border-primary-500 focus:outline-none focus:ring-2 focus:ring-primary-500/20"
        />
      </div>
      <ul className="max-h-48 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200" role="listbox">
        {isLoading && (
          <li className="px-3 py-2 text-sm text-slate-500">{t('payment.account.searching')}</li>
        )}
        {!isLoading && customers.length === 0 && (
          <li className="px-3 py-2 text-sm text-slate-500">{t('payment.account.noCustomers')}</li>
        )}
        {customers.map((c) => {
          const balance = Number(c.accountBalance ?? 0);
          const limit = c.creditLimit === null || c.creditLimit === undefined ? null : Number(c.creditLimit);
          const overLimit = limit !== null && balance + amount > limit + 0.001;
          const selected = c.id === value;
          return (
            <li key={c.id} role="option" aria-selected={selected}>
              <button
                type="button"
                disabled={overLimit}
                onClick={() => onChange(selected ? null : c)}
                className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm transition-colors ${
                  selected ? 'bg-primary-50' : 'hover:bg-slate-50'
                } disabled:cursor-not-allowed disabled:opacity-60`}
              >
                <span className="min-w-0">
                  <span className="block truncate font-medium text-slate-800">{c.name}</span>
                  <span className="block text-xs text-slate-500">
                    {c.phone ? `${c.phone} · ` : ''}
                    {t('payment.account.balance', { amount: formatPrice(balance) })}
                    {limit !== null && ` · ${t('payment.account.limit', { amount: formatPrice(limit) })}`}
                  </span>
                  {overLimit && (
                    <span className="block text-xs text-red-600">{t('payment.account.overLimit')}</span>
                  )}
                </span>
                {selected && <Check className="h-4 w-4 shrink-0 text-primary-600" />}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
};

export default AccountCustomerPicker;
