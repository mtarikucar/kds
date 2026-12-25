import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Plus, X } from 'lucide-react';
import { toast } from 'sonner';
import Modal from '../../../components/ui/Modal';
import { useSubscription } from '../../../contexts/SubscriptionContext';
import { useFormatCurrency } from '../../../hooks/useFormatCurrency';
import { getApiErrorMessage } from '../../../lib/api-error';
import { useStockItems } from '../stockManagementApi';
import {
  useReturnVendorBillGoods,
  useSendVendorBillReturn,
  useVendorBillReturns,
  useVoidVendorBillReturn,
  type VendorBill,
  type VendorBillReturn,
} from '../purchasingApi';

const TAX_RATES = [0, 1, 10, 20];
const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

interface Line {
  key: number;
  stockItemId: string;
  quantity: string;
  unitPrice: string;
  taxRate: string;
}
const emptyLine = (key: number): Line => ({
  key,
  stockItemId: '',
  quantity: '',
  unitPrice: '',
  taxRate: '',
});
const complete = (l: Line) =>
  l.stockItemId !== '' &&
  Number(l.quantity) > 0 &&
  l.unitPrice !== '' &&
  Number(l.unitPrice) >= 0 &&
  l.taxRate !== '';
/** Rounded line by line, as the server does. */
const lineTotal = (l: Line) => {
  const net = round2(Number(l.quantity) * Number(l.unitPrice));
  return net + round2((net * Number(l.taxRate)) / 100);
};

/** Goods of one vendor bill that went back, and the form to send more back. */
export default function VendorBillReturns({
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
  const { data: returns, isError } = useVendorBillReturns(bill.id);
  const { data: stockItems } = useStockItems();
  const save = useReturnVendorBillGoods();

  const [lines, setLines] = useState<Line[]>([emptyLine(0)]);
  const [nextKey, setNextKey] = useState(1);
  const [reason, setReason] = useState('');
  // Kept for a retry, so a return whose answer got lost isn't made twice.
  const [requestKey, setRequestKey] = useState(() => crypto.randomUUID());

  const left = round2(Number(bill.total) - Number(bill.returnedAmount ?? 0));
  const ready = lines.every(complete);
  const total = ready ? round2(lines.reduce((s, l) => s + lineTotal(l), 0)) : 0;
  const valid = ready && total > 0 && total <= left;

  const change = (key: number, patch: Partial<Line>) =>
    setLines((all) => all.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  const submit = (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!valid || save.isPending) return;
    save.mutate(
      {
        id: bill.id,
        items: lines.map((l) => ({
          stockItemId: l.stockItemId,
          quantity: Number(l.quantity),
          unitPrice: Number(l.unitPrice),
          taxRate: Number(l.taxRate),
        })),
        reason: reason.trim() || undefined,
        idempotencyKey: requestKey,
      },
      {
        onSuccess: () => {
          toast.success(t('vendorBills.returns.saved'));
          setRequestKey(crypto.randomUUID());
          setLines([emptyLine(nextKey)]);
          setNextKey((k) => k + 1);
          setReason('');
        },
        onError: (e) =>
          toast.error(getApiErrorMessage(e, t('vendorBills.actionError'))),
      }
    );
  };

  const input = 'w-full rounded-md border border-slate-300 px-3 py-2 text-sm';
  return (
    <Modal
      isOpen
      onClose={onClose}
      size="lg"
      title={`${supplierName} / ${bill.invoiceNumber}`}
    >
      <div className="space-y-5">
        <p className="text-sm text-slate-500">{t('vendorBills.returns.about')}</p>
        {isError && (
          <p className="text-sm text-rose-600">{t('vendorBills.returns.loadError')}</p>
        )}
        {!!returns?.length && (
          <ul className="divide-y divide-slate-100 text-sm">
            {returns.map((r) => (
              <ReturnRow key={r.id} billId={bill.id} ret={r} />
            ))}
          </ul>
        )}

        {left > 0 && (
          <form onSubmit={submit} noValidate className="space-y-4">
            {lines.map((l) => (
              <div key={l.key} className="flex items-end gap-2">
                <div className="grid flex-1 grid-cols-2 gap-2 sm:grid-cols-6">
                  <label className="col-span-2 block text-sm">
                    <span className="mb-1 block text-slate-600">
                      {t('vendorBills.returns.item')}
                    </span>
                    <select
                      value={l.stockItemId}
                      onChange={(e) => {
                        const item = stockItems?.find((s) => s.id === e.target.value);
                        change(l.key, {
                          stockItemId: e.target.value,
                          unitPrice:
                            l.unitPrice || !Number(item?.costPerUnit)
                              ? l.unitPrice
                              : String(Number(item?.costPerUnit)),
                        });
                      }}
                      className={input}
                    >
                      <option value="">{t('vendorBills.returns.selectItem')}</option>
                      {(stockItems ?? []).map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block text-sm">
                    <span className="mb-1 block text-slate-600">
                      {t('vendorBills.returns.quantity')}
                    </span>
                    <input
                      type="number"
                      min="0"
                      step="0.001"
                      inputMode="decimal"
                      value={l.quantity}
                      onChange={(e) => change(l.key, { quantity: e.target.value })}
                      className={input}
                    />
                  </label>
                  <label className="block text-sm sm:col-span-2">
                    <span className="mb-1 block text-slate-600">
                      {t('vendorBills.returns.unitPrice')}
                    </span>
                    <input
                      type="number"
                      min="0"
                      step="0.0001"
                      inputMode="decimal"
                      value={l.unitPrice}
                      onChange={(e) => change(l.key, { unitPrice: e.target.value })}
                      className={input}
                    />
                  </label>
                  <label className="block text-sm">
                    <span className="mb-1 block text-slate-600">
                      {t('vendorBills.returns.taxRate')}
                    </span>
                    <select
                      value={l.taxRate}
                      onChange={(e) => change(l.key, { taxRate: e.target.value })}
                      className={input}
                    >
                      <option value="">%</option>
                      {TAX_RATES.map((r) => (
                        <option key={r} value={r}>
                          %{r}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                {lines.length > 1 && (
                  <button
                    type="button"
                    aria-label={t('vendorBills.returns.removeLine')}
                    onClick={() => setLines((all) => all.filter((x) => x.key !== l.key))}
                    className="flex h-11 w-9 items-center justify-center text-slate-400 hover:text-rose-600"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>
            ))}
            <button
              type="button"
              onClick={() => {
                setLines((all) => [...all, emptyLine(nextKey)]);
                setNextKey((k) => k + 1);
              }}
              className="inline-flex min-h-11 items-center gap-1 text-sm text-indigo-600 hover:underline"
            >
              <Plus className="h-4 w-4" /> {t('vendorBills.returns.addLine')}
            </button>
            <label className="block text-sm">
              <span className="mb-1 block text-slate-600">
                {t('vendorBills.returns.reason')}
              </span>
              <input
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                maxLength={300}
                className={input}
              />
            </label>
            {total > left && (
              <p className="text-xs text-rose-600">
                {t('vendorBills.returns.tooMuch', { amount: fmt(left) })}
              </p>
            )}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-slate-600">
                {t('vendorBills.returns.total')}{' '}
                <span className="font-semibold tabular-nums text-slate-900">
                  {fmt(total)}
                </span>
              </p>
              <button
                type="submit"
                disabled={!valid || save.isPending}
                className="btn-main min-h-11 px-5 text-sm disabled:opacity-50"
              >
                {t('vendorBills.returns.submit')}
              </button>
            </div>
          </form>
        )}
      </div>
    </Modal>
  );
}

function ReturnRow({ billId, ret }: { billId: string; ret: VendorBillReturn }) {
  const { t } = useTranslation('stock');
  const fmt = useFormatCurrency();
  const { hasIntegration } = useSubscription();
  const send = useSendVendorBillReturn();
  const undo = useVoidVendorBillReturn();
  const busy = send.isPending || undo.isPending;
  const onError = (e: unknown) =>
    toast.error(getApiErrorMessage(e, t('vendorBills.actionError')));
  // Nothing has reached the tax office yet.
  const open = !ret.voidedAt && (!ret.externalStatus || ret.externalStatus === 'FAILED');

  return (
    <li className="py-2">
      <div className="flex flex-wrap items-center gap-x-4">
        <p
          className={`min-w-0 flex-1 ${ret.voidedAt ? 'text-slate-400 line-through' : ''}`}
        >
          <span className="tabular-nums">{fmt(Number(ret.total))}</span>{' '}
          <span className="text-slate-500">
            {ret.items.map((i) => `${i.description} ${Number(i.quantity)}`).join(', ')},{' '}
            {new Date(ret.createdAt).toLocaleDateString()}
          </span>
        </p>
        {open && hasIntegration('fiscal') && (
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              send.mutate(
                { id: billId, returnId: ret.id },
                {
                  onSuccess: (r) =>
                    r.externalStatus === 'FAILED'
                      ? toast.error(
                          t('vendorBills.returns.failed', { reason: r.syncError })
                        )
                      : toast.success(
                          t('vendorBills.returns.sent', { number: r.documentNumber })
                        ),
                  onError,
                }
              )
            }
            className="min-h-11 text-emerald-600 hover:underline disabled:opacity-50"
          >
            {t('vendorBills.returns.send')}
          </button>
        )}
        {open && (
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              undo.mutate(
                { id: billId, returnId: ret.id },
                {
                  onSuccess: () => toast.success(t('vendorBills.returns.undone')),
                  onError,
                }
              )
            }
            className="min-h-11 text-rose-600 hover:underline disabled:opacity-50"
          >
            {t('vendorBills.returns.undo')}
          </button>
        )}
      </div>
      {ret.externalStatus === 'SYNCED' && (
        <p className="text-xs text-emerald-700">
          {t('vendorBills.returns.sent', { number: ret.documentNumber })}
        </p>
      )}
      {!ret.voidedAt && ret.externalStatus === 'FAILED' && (
        <p className="break-words text-xs text-rose-600">
          {t('vendorBills.returns.failed', { reason: ret.syncError })}
        </p>
      )}
    </li>
  );
}
