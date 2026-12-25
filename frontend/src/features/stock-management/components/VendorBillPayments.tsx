import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import Modal from '../../../components/ui/Modal';
import { useFormatCurrency } from '../../../hooks/useFormatCurrency';
import {
  SUPPLIER_PAYMENT_METHODS,
  billRemaining,
  usePayVendorBill,
  useVendorBillPayments,
  useVoidVendorBillPayment,
  type VendorBill,
} from '../purchasingApi';

const round2 = (n: number) => Math.round(n * 100) / 100;

const serverMessage = (e: unknown) =>
  (e as { response?: { data?: { message?: string } } })?.response?.data?.message;

/**
 * What has been paid on a vendor bill and, while something is still owed, the
 * form that pays all or part of it. Cash is taken out of the till by the server.
 */
export default function VendorBillPayments({
  bill,
  supplierName,
  onClose,
}: {
  bill: VendorBill;
  supplierName: string;
  onClose: () => void;
}) {
  const { t } = useTranslation('stock');
  const fmt = useFormatCurrency();
  const { data: payments, isError } = useVendorBillPayments(bill.id);
  const pay = usePayVendorBill();
  const undo = useVoidVendorBillPayment();

  const remaining = billRemaining(bill);
  const [amount, setAmount] = useState(String(remaining));
  const [method, setMethod] = useState('');
  const [note, setNote] = useState('');
  // Kept for a retry, so a payment whose answer got lost isn't made twice.
  const [key, setKey] = useState(() => crypto.randomUUID());

  const value = round2(Number(amount));
  const valid = value > 0 && value <= remaining && method !== '';

  const submit = (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!valid || pay.isPending) return;
    pay.mutate(
      {
        id: bill.id,
        amount: value,
        method,
        note: note.trim() || undefined,
        idempotencyKey: key,
      },
      {
        onSuccess: (updated) => {
          setKey(crypto.randomUUID());
          toast.success(t('vendorBills.payment.saved'));
          const left = billRemaining(updated);
          if (left <= 0) onClose();
          else setAmount(String(left));
        },
        onError: (e) =>
          toast.error(serverMessage(e) ?? t('vendorBills.actionError')),
      }
    );
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={`${supplierName} / ${bill.invoiceNumber}`}
    >
      <div className="space-y-5">
        <dl className="grid grid-cols-3 gap-3 text-sm">
          <Figure label={t('vendorBills.total')} value={fmt(Number(bill.total))} />
          <Figure
            label={t('vendorBills.payment.paid')}
            value={fmt(round2(Number(bill.total) - remaining))}
          />
          <Figure
            label={t('vendorBills.payment.remaining')}
            value={fmt(remaining)}
          />
        </dl>

        {isError && (
          <p className="text-sm text-rose-600">{t('vendorBills.payment.loadError')}</p>
        )}
        {!!payments?.length && (
          <ul className="divide-y divide-slate-100 text-sm">
            {payments.map((p) => (
              <li key={p.id} className="flex items-center gap-3 py-2">
                <div
                  className={`min-w-0 flex-1 ${p.voidedAt ? 'text-slate-400 line-through' : ''}`}
                >
                  <span className="tabular-nums">{fmt(Number(p.amount))}</span>{' '}
                  <span className="text-slate-500">
                    {t(`vendorBills.payment.methods.${p.method}`)},{' '}
                    {new Date(p.paidAt).toLocaleDateString()}
                    {p.note ? `, ${p.note}` : ''}
                  </span>
                </div>
                {!p.voidedAt && (
                  <button
                    type="button"
                    disabled={undo.isPending}
                    onClick={() =>
                      undo.mutate(
                        { id: bill.id, paymentId: p.id },
                        {
                          onSuccess: (updated) => {
                            setAmount(String(billRemaining(updated)));
                            toast.success(t('vendorBills.payment.undone'));
                          },
                          onError: (e) =>
                            toast.error(
                              serverMessage(e) ?? t('vendorBills.actionError')
                            ),
                        }
                      )
                    }
                    className="min-h-11 text-rose-600 hover:underline disabled:opacity-50"
                  >
                    {t('vendorBills.payment.undo')}
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}

        {remaining > 0 && (
          <form onSubmit={submit} noValidate className="space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block text-sm">
                <span className="mb-1 block text-slate-600">
                  {t('vendorBills.payment.amount')}
                </span>
                <input
                  type="number"
                  min="0.01"
                  step="0.01"
                  inputMode="decimal"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                />
              </label>
              <label className="block text-sm">
                <span className="mb-1 block text-slate-600">
                  {t('vendorBills.payment.method')}
                </span>
                <select
                  value={method}
                  onChange={(e) => setMethod(e.target.value)}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="">{t('vendorBills.payment.selectMethod')}</option>
                  {SUPPLIER_PAYMENT_METHODS.map((m) => (
                    <option key={m} value={m}>
                      {t(`vendorBills.payment.methods.${m}`)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {value > remaining && (
              <p className="text-xs text-rose-600">
                {t('vendorBills.payment.tooMuch', { amount: fmt(remaining) })}
              </p>
            )}
            {method === 'CASH' && (
              <p className="text-xs text-slate-500">
                {t('vendorBills.payment.cashHint')}
              </p>
            )}
            <label className="block text-sm">
              <span className="mb-1 block text-slate-600">
                {t('vendorBills.form.notes')}
              </span>
              <input
                value={note}
                onChange={(e) => setNote(e.target.value)}
                maxLength={300}
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={!valid || pay.isPending}
                className="btn-main min-h-11 px-5 text-sm disabled:opacity-50"
              >
                {t('vendorBills.payment.submit')}
              </button>
            </div>
          </form>
        )}
      </div>
    </Modal>
  );
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-slate-500">{label}</dt>
      <dd className="font-semibold tabular-nums text-slate-900">{value}</dd>
    </div>
  );
}
