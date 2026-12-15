import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/Card';
import Button from '../../components/ui/Button';
import { useCurrency } from '../../hooks/useCurrency';
import { formatCurrency } from '../../lib/utils';
import {
  useCollectAccountPayment,
  useCustomerAccount,
  useSetCreditLimit,
} from './customersApi';
import { parseMoneyInput } from './parseMoneyInput';

type CollectMethod = 'CASH' | 'CARD' | 'DIGITAL';

/** Cari hesap (veresiye): balance, credit limit, collections and statement. */
const CustomerAccountCard = ({ customerId }: { customerId: string }) => {
  const { t } = useTranslation('customers');
  const currency = useCurrency();
  const money = (v: number | string | null | undefined) =>
    formatCurrency(Number(v ?? 0), currency);
  const { data, isLoading } = useCustomerAccount(customerId);
  const collect = useCollectAccountPayment();
  const setLimit = useSetCreditLimit();

  const [amountRaw, setAmountRaw] = useState('');
  const [method, setMethod] = useState<CollectMethod>('CASH');
  const [note, setNote] = useState('');
  const [limitRaw, setLimitRaw] = useState<string | null>(null);

  if (isLoading || !data) {
    return (
      <Card className="mt-6">
        <CardContent className="py-4 text-sm text-slate-500">{t('app:app.loading')}</CardContent>
      </Card>
    );
  }

  const balance = Number(data.customer.accountBalance ?? 0);
  const limit = data.customer.creditLimit;
  const amount = parseMoneyInput(amountRaw);
  const amountValid = amount !== null && amount > 0 && amount <= balance + 0.001;
  const limitInput = limitRaw ?? (limit === null || limit === undefined ? '' : String(Number(limit)));

  const submitCollect = () => {
    if (!amountValid || amount === null) return;
    collect.mutate(
      { customerId, amount, method, note: note.trim() || undefined },
      {
        onSuccess: () => {
          setAmountRaw('');
          setNote('');
        },
      },
    );
  };

  const submitLimit = () => {
    const trimmed = limitInput.trim();
    const parsed = trimmed === '' ? null : parseMoneyInput(trimmed);
    if (trimmed !== '' && parsed === null) return;
    setLimit.mutate(
      { customerId, creditLimit: parsed },
      { onSuccess: () => setLimitRaw(null) },
    );
  };

  const typeLabel = (type: string) => t(`customers.account.types.${type}`);

  return (
    <Card className="mt-6">
      <CardHeader>
        <CardTitle className="text-lg">{t('customers.account.title')}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="rounded-lg bg-slate-50 p-3">
            <p className="text-xs text-slate-600">{t('customers.account.balance')}</p>
            <p className={`text-2xl font-bold ${balance > 0 ? 'text-red-700' : 'text-slate-900'}`}>
              {money(balance)}
            </p>
          </div>
          <div className="rounded-lg bg-slate-50 p-3 sm:col-span-2">
            <label htmlFor="credit-limit" className="text-xs text-slate-600">
              {t('customers.account.creditLimit')}
            </label>
            <div className="mt-1 flex gap-2">
              <input
                id="credit-limit"
                inputMode="decimal"
                value={limitInput}
                onChange={(e) => setLimitRaw(e.target.value)}
                placeholder={t('customers.account.noLimit')}
                className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm"
              />
              <Button size="sm" variant="outline" onClick={submitLimit} isLoading={setLimit.isPending}>
                {t('customers.account.saveLimit')}
              </Button>
            </div>
            <p className="mt-1 text-xs text-slate-500">{t('customers.account.limitHint')}</p>
          </div>
        </div>

        {balance > 0 && (
          <div className="rounded-lg border border-slate-200 p-3">
            <p className="mb-2 text-sm font-medium text-slate-700">{t('customers.account.collectTitle')}</p>
            <div className="grid gap-2 sm:grid-cols-[1fr_auto_1fr_auto]">
              <input
                aria-label={t('customers.account.amount')}
                inputMode="decimal"
                value={amountRaw}
                onChange={(e) => setAmountRaw(e.target.value)}
                placeholder={t('customers.account.amount')}
                className="rounded-md border border-slate-300 px-3 py-1.5 text-sm"
              />
              <select
                aria-label={t('customers.account.method')}
                value={method}
                onChange={(e) => setMethod(e.target.value as CollectMethod)}
                className="rounded-md border border-slate-300 px-2 py-1.5 text-sm"
              >
                <option value="CASH">{t('customers.account.methods.CASH')}</option>
                <option value="CARD">{t('customers.account.methods.CARD')}</option>
                <option value="DIGITAL">{t('customers.account.methods.DIGITAL')}</option>
              </select>
              <input
                aria-label={t('customers.account.note')}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder={t('customers.account.note')}
                maxLength={300}
                className="rounded-md border border-slate-300 px-3 py-1.5 text-sm"
              />
              <Button size="sm" onClick={submitCollect} disabled={!amountValid} isLoading={collect.isPending}>
                {t('customers.account.collect')}
              </Button>
            </div>
            <div className="mt-2 flex items-center gap-2 text-xs text-slate-500">
              <button type="button" className="underline" onClick={() => setAmountRaw(balance.toFixed(2))}>
                {t('customers.account.collectAll')}
              </button>
              {amount !== null && amount > balance + 0.001 && (
                <span className="text-red-600">{t('customers.account.overBalance')}</span>
              )}
            </div>
          </div>
        )}

        <div>
          <p className="mb-2 text-sm font-medium text-slate-700">{t('customers.account.statement')}</p>
          {data.entries.length === 0 ? (
            <p className="py-2 text-sm text-slate-500">{t('customers.account.noEntries')}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left">
                    <th className="px-3 py-2 font-medium">{t('customers.date', 'Date')}</th>
                    <th className="px-3 py-2 font-medium">{t('customers.account.type')}</th>
                    <th className="px-3 py-2 text-right font-medium">{t('customers.amount', 'Amount')}</th>
                    <th className="px-3 py-2 text-right font-medium">{t('customers.account.balanceAfter')}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.entries.map((e) => {
                    const sign = e.type === 'CHARGE' ? '+' : '−';
                    return (
                      <tr key={e.id} className="border-b">
                        <td className="px-3 py-2">{new Date(e.createdAt).toLocaleString()}</td>
                        <td className="px-3 py-2">
                          {typeLabel(e.type)}
                          {e.method ? ` · ${t(`customers.account.methods.${e.method}`, e.method)}` : ''}
                          {e.note ? <span className="block text-xs text-slate-500">{e.note}</span> : null}
                        </td>
                        <td className={`px-3 py-2 text-right ${e.type === 'CHARGE' ? 'text-red-700' : 'text-green-700'}`}>
                          {sign}
                          {money(e.amount)}
                        </td>
                        <td className="px-3 py-2 text-right">{money(e.balanceAfter)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
};

export default CustomerAccountCard;
