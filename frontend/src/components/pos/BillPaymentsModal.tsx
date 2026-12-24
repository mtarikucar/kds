import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import Modal from '../ui/Modal';
import Button from '../ui/Button';
import Input from '../ui/Input';
import Spinner from '../ui/Spinner';
import ReprintReceiptButton from './ReprintReceiptButton';
import { useFormatCurrency } from '../../hooks/useFormatCurrency';
import { useOrders, useRefundPayment } from '../../features/orders/ordersApi';
import { isMealCard, paymentMethodLabel } from '../../lib/mealCards';
import { OrderStatus, PaymentStatus, type Order, type Payment, type Table } from '../../types';

interface BillPaymentsModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** Only this table's bills; without it, the branch's last closed bills. */
  table: Table | null;
  openOrders: Order[];
}

/** Payments taken on open and recently closed bills, and taking one back. */
const BillPaymentsModal = ({ isOpen, onClose, table, openOrders }: BillPaymentsModalProps) => {
  const { t } = useTranslation(['pos', 'common']);
  const formatPrice = useFormatCurrency();
  const { data: closed, isLoading } = useOrders(
    { ...(table ? { tableId: table.id } : {}), status: OrderStatus.PAID, limit: 20 },
    { enabled: isOpen, staleTime: 0 },
  );
  const { mutate: refund, isPending } = useRefundPayment();
  const [picked, setPicked] = useState<{ order: Order; payment: Payment } | null>(null);
  const [reason, setReason] = useState('');
  const [reopen, setReopen] = useState(true);

  useEffect(() => {
    setPicked(null);
    setReason('');
    setReopen(true);
  }, [isOpen]);

  const bills = [
    ...openOrders,
    ...(closed ?? []).filter((c) => !openOrders.some((o) => o.id === c.id)),
  ]
    .map((order) => ({
      order,
      payments: (order.payments ?? []).filter((p) => p.status === PaymentStatus.COMPLETED),
    }))
    .filter((b) => b.payments.length > 0);

  const methodLabel = (method: string) => paymentMethodLabel(method, t);
  const isLastOnClosedBill =
    !!picked &&
    picked.order.status === OrderStatus.PAID &&
    bills.find((b) => b.order.id === picked.order.id)?.payments.length === 1;

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={t('refund.title')} size="lg">
      {picked ? (
        <div className="space-y-4">
          <p className="text-slate-700">
            {t('refund.asking', {
              orderNumber: picked.order.orderNumber,
              amount: formatPrice(Number(picked.payment.amount)),
              method: methodLabel(picked.payment.method),
            })}
          </p>
          {['CARD', 'DIGITAL'].includes(picked.payment.method) && (
            <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
              {t('refund.cardNote')}
            </p>
          )}
          {isMealCard(picked.payment.method) && (
            <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
              {t('refund.mealCardNote')}
            </p>
          )}
          <Input
            label={t('refund.reason')}
            value={reason}
            maxLength={300}
            onChange={(e) => setReason(e.target.value)}
          />
          {isLastOnClosedBill && (
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium text-slate-700">{t('refund.after')}</legend>
              {[true, false].map((value) => (
                <label key={String(value)} className="flex items-center gap-2 text-sm text-slate-700">
                  <input
                    type="radio"
                    name="refund-after"
                    checked={reopen === value}
                    onChange={() => setReopen(value)}
                  />
                  {t(value ? 'refund.reopen' : 'refund.cancelBill')}
                </label>
              ))}
            </fieldset>
          )}
          <div className="flex justify-end gap-3 border-t border-slate-100 pt-3">
            <Button variant="outline" onClick={() => setPicked(null)} disabled={isPending}>
              {t('common:app.back')}
            </Button>
            <Button
              variant="danger"
              isLoading={isPending}
              disabled={isPending || !reason.trim()}
              onClick={() =>
                refund(
                  {
                    orderId: picked.order.id,
                    paymentId: picked.payment.id,
                    reason: reason.trim(),
                    reopen: isLastOnClosedBill ? reopen : true,
                  },
                  { onSuccess: onClose },
                )
              }
            >
              {t('refund.confirm')}
            </Button>
          </div>
        </div>
      ) : isLoading ? (
        <div className="flex justify-center py-10">
          <Spinner />
        </div>
      ) : bills.length === 0 ? (
        <p className="py-8 text-center text-sm text-slate-500">{t('refund.none')}</p>
      ) : (
        <ul className="max-h-[60vh] space-y-3 overflow-y-auto">
          {bills.map(({ order, payments }) => (
            <li key={order.id} className="rounded-xl border border-slate-200 p-3">
              <div className="mb-2 flex justify-between text-sm">
                <span className="font-semibold text-slate-900">
                  #{order.orderNumber}
                  {order.table ? ` · ${t('table')} ${order.table.number}` : ''}
                </span>
                <span className="text-slate-500">
                  {order.status === OrderStatus.PAID ? t('refund.closed') : t('refund.stillOpen')}
                </span>
              </div>
              {payments.map((payment) => (
                <div
                  key={payment.id}
                  className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-1 text-sm"
                >
                  <span className="text-slate-600">
                    {new Date(payment.createdAt).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}{' '}
                    · {methodLabel(payment.method)}
                  </span>
                  <span className="ml-auto font-medium tabular-nums">
                    {formatPrice(Number(payment.amount))}
                  </span>
                  {payment.receiptSnapshot && <ReprintReceiptButton payment={payment} />}
                  <Button size="sm" variant="outline" onClick={() => setPicked({ order, payment })}>
                    {t('refund.take')}
                  </Button>
                </div>
              ))}
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
};

export default BillPaymentsModal;
