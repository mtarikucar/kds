import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BellRing, ClipboardList, CreditCard, Loader2, ScrollText, RotateCcw, WifiOff } from 'lucide-react';
import type { Order } from '../../types';
import { cn, formatCurrency } from '../../lib/utils';
import {
  isActiveOrder,
  orderLines,
  orderStatusKey,
  orderStep,
  orderTotal,
  ORDER_STEP_COUNT,
} from '../../features/qr-menu/orders';
import type { BillPaymentMethod } from '../../features/qr-menu/useTableService';
import BillMethodPicker from './BillMethodPicker';

export type { BillPaymentMethod };

interface OrdersContentProps {
  orders: Order[];
  /** First answer has not arrived yet / could not be fetched. */
  state?: 'loading' | 'failed' | 'ready';
  onRetry?: () => void;
  tableId: string | null;
  onCallWaiter: () => void;
  onRequestBill: (paymentMethod?: BillPaymentMethod) => void;
  /** Pressed moments ago: the button says so instead of taking another tap. */
  waiterCalled?: boolean;
  billRequested?: boolean;
  onPayNow?: () => void;
  onBrowseMenu: () => void;
  /** Absent when this restaurant does not take orders from the menu. */
  onReorder?: (order: Order) => void;
  /**
   * The tenant's own currency. REQUIRED, with no default: this used to be
   * optional and defaulted to 'TRY', which meant both pages that render this
   * component silently showed a UZS restaurant's totals in Turkish lira.
   */
  currency: string;
}

const OrdersContent: React.FC<OrdersContentProps> = ({
  orders,
  state = 'ready',
  onRetry,
  tableId,
  onCallWaiter,
  onRequestBill,
  waiterCalled = false,
  billRequested = false,
  onPayNow,
  onBrowseMenu,
  onReorder,
  currency,
}) => {
  const { t, i18n } = useTranslation('common');
  // Both /waiter-requests and /bill-requests refuse a request that carries no
  // tableId ("ambiguous across branches"), so without a table these buttons
  // were a one-way trip to an error toast.
  const tableRequired = !tableId;
  const [billChooserOpen, setBillChooserOpen] = useState(false);

  const active = orders.filter(isActiveOrder);
  const past = orders.filter((o) => !isActiveOrder(o));
  const open = orders.filter((o) => o.status !== 'PAID' && o.status !== 'CANCELLED');

  const when = (iso: string) => {
    const date = new Date(iso);
    const today = date.toDateString() === new Date().toDateString();
    return new Intl.DateTimeFormat(i18n?.language || 'tr', {
      hour: '2-digit',
      minute: '2-digit',
      ...(today ? {} : { day: 'numeric', month: 'long' }),
    }).format(date);
  };

  const card = (order: Order) => {
    const step = orderStep(order.status);
    const statusKey = orderStatusKey(order);
    const cancelled = order.status === 'CANCELLED';
    const discount = Number(order.discount) || 0;
    const extras = (Number(order.coverCharge) || 0) + (Number(order.serviceCharge) || 0);
    return (
      <li key={order.id} className="border-y border-qr-line bg-qr-surface px-4 py-4">
        <div className="flex items-baseline justify-between gap-3">
          <h3
            role="status"
            className={cn('text-lg font-bold leading-6', step !== null && 'text-qr-accent')}
          >
            {t(`orderStatus.${statusKey}`)}
          </h3>
          <span className="shrink-0 text-sm tabular-nums text-qr-muted">{when(order.createdAt)}</span>
        </div>
        {(step !== null || cancelled) && (
          <p className="mt-0.5 text-[15px] leading-6 text-qr-muted">
            {t(`orderStatus.hint.${statusKey}`)}
          </p>
        )}
        {step !== null && (
          <div className="mt-3 flex gap-1.5" aria-hidden="true">
            {Array.from({ length: ORDER_STEP_COUNT }, (_, i) => (
              <span
                key={i}
                className={cn(
                  'h-1.5 flex-1 rounded-full',
                  i < step ? 'bg-qr-primary' : 'bg-qr-line',
                  i === step - 1 && step < ORDER_STEP_COUNT && 'animate-pulse motion-reduce:animate-none',
                )}
              />
            ))}
          </div>
        )}

        <ul className={cn('mt-3 space-y-2', cancelled && 'text-qr-muted line-through')}>
          {orderLines(order).map((line) => (
            <li key={line.id} className="flex items-start justify-between gap-4 text-base leading-6">
              <div className="min-w-0">
                <p>
                  <span className="font-semibold tabular-nums">
                    {line.weightGrams ? `${line.weightGrams} g` : `${line.quantity}×`}
                  </span>{' '}
                  <bdi>{line.name}</bdi>
                </p>
                {line.details.length > 0 && (
                  <p className="text-[15px] text-qr-muted">
                    <bdi>{line.details.join(', ')}</bdi>
                  </p>
                )}
                {line.notes && (
                  <p className="break-words text-[15px] text-qr-muted">“<bdi>{line.notes}</bdi>”</p>
                )}
              </div>
              <span className="shrink-0 tabular-nums">{formatCurrency(line.total, currency)}</span>
            </li>
          ))}
        </ul>

        {!cancelled && (
          <dl className="mt-3 space-y-1 border-t border-qr-line pt-3 text-[15px]">
            {extras > 0 && (
              <div className="flex justify-between gap-4 text-qr-muted">
                <dt>{t('orders.extras')}</dt>
                <dd className="tabular-nums">{formatCurrency(extras, currency)}</dd>
              </div>
            )}
            {discount > 0 && (
              <div className="flex justify-between gap-4 text-qr-muted">
                <dt>{t('orders.discount')}</dt>
                <dd className="tabular-nums">−{formatCurrency(discount, currency)}</dd>
              </div>
            )}
            <div className="flex justify-between gap-4 text-base font-bold">
              <dt>{t('orders.total', 'Total')}</dt>
              <dd className="tabular-nums">{formatCurrency(orderTotal(order), currency)}</dd>
            </div>
          </dl>
        )}

        <div className="mt-2 flex items-center justify-between gap-3">
          <span className="min-w-0 break-all text-sm text-qr-muted">
            {t('orders.number', { number: order.orderNumber })}
          </span>
          {step === null && onReorder && (
            <button
              type="button"
              onClick={() => onReorder(order)}
              className="-my-1 -me-2 flex h-11 shrink-0 items-center gap-2 px-2 font-semibold text-qr-accent"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              {t('orders.reorder', 'Reorder')}
            </button>
          )}
        </div>
      </li>
    );
  };

  const action =
    'flex min-h-[3.25rem] flex-1 items-center justify-center gap-2 rounded-full border border-qr-line bg-qr-surface px-3 py-2 text-base font-semibold leading-5 disabled:opacity-50';

  return (
    <div className="mx-auto w-full max-w-2xl pb-8">
      <section aria-label={t('qrMenu.navService')} className="space-y-3 px-4 py-4">
        <div className="flex gap-3">
          <button
            type="button"
            onClick={onCallWaiter}
            disabled={tableRequired || waiterCalled}
            aria-describedby={tableRequired ? 'qr-table-required-hint' : undefined}
            className={action}
          >
            <BellRing className="h-5 w-5 shrink-0 text-qr-accent" aria-hidden="true" />
            {waiterCalled ? t('waiter.onTheWay') : t('waiter.call', 'Call Waiter')}
          </button>
          <button
            type="button"
            onClick={() => setBillChooserOpen((v) => !v)}
            disabled={tableRequired || billRequested}
            aria-expanded={billChooserOpen}
            aria-describedby={tableRequired ? 'qr-table-required-hint' : undefined}
            className={action}
          >
            <ScrollText className="h-5 w-5 shrink-0 text-qr-accent" aria-hidden="true" />
            {billRequested ? t('bill.requested') : t('bill.request', 'Request Bill')}
          </button>
        </div>
        {tableRequired && (
          <p id="qr-table-required-hint" className="text-[15px] leading-6 text-qr-muted">
            {t(
              'orders.tableRequiredForActions',
              'Scan the table QR code to call a waiter or request the bill.',
            )}
          </p>
        )}
        {billChooserOpen && !tableRequired && !billRequested && (
          <div className="rounded-xl bg-qr-surface p-4 ring-1 ring-inset ring-qr-line">
            <BillMethodPicker
              onChoose={(method) => {
                setBillChooserOpen(false);
                onRequestBill(method);
              }}
            />
          </div>
        )}
        {onPayNow && (
          <button
            type="button"
            onClick={onPayNow}
            className="flex min-h-[3.25rem] w-full items-center justify-center gap-2 rounded-full bg-qr-primary px-6 text-[17px] font-semibold text-qr-on-primary"
          >
            <CreditCard className="h-5 w-5" aria-hidden="true" />
            {t('payment.payNow', 'Pay Now')}
          </button>
        )}
      </section>

      {orders.length === 0 && state === 'loading' && (
        <div className="flex justify-center py-16" role="status" aria-label={t('app.loading')}>
          <Loader2 className="h-8 w-8 animate-spin text-qr-accent" aria-hidden="true" />
        </div>
      )}

      {orders.length === 0 && state === 'failed' && (
        <div role="alert" className="flex flex-col items-center px-6 py-12 text-center">
          <WifiOff className="h-10 w-10 text-qr-muted" aria-hidden="true" />
          <p className="mt-4 max-w-xs text-base leading-6">{t('orders.loadFailed')}</p>
          <button
            type="button"
            onClick={onRetry}
            className="mt-5 h-12 rounded-full bg-qr-primary px-8 font-semibold text-qr-on-primary"
          >
            {t('qrMenu.retry')}
          </button>
        </div>
      )}

      {orders.length === 0 && state === 'ready' && (
        <div className="flex flex-col items-center px-6 py-12 text-center">
          <ClipboardList className="h-10 w-10 text-qr-muted" aria-hidden="true" />
          <h2 className="mt-4 text-xl font-bold">{t('orders.noOrders', 'No orders yet')}</h2>
          <p className="mt-1 max-w-xs text-base leading-6 text-qr-muted">
            {t('orders.noOrdersDescription', 'Start by browsing our menu')}
          </p>
          <button
            type="button"
            onClick={onBrowseMenu}
            className="mt-6 h-12 rounded-full bg-qr-primary px-8 font-semibold text-qr-on-primary"
          >
            {t('common.browseMenu', 'Browse Menu')}
          </button>
        </div>
      )}

      {active.length > 0 && (
        <section className="mt-1">
          <h2 className="px-4 pb-2 text-lg font-bold">{t('orders.activeOrders', 'Active Orders')}</h2>
          <ul className="space-y-3">{active.map(card)}</ul>
        </section>
      )}

      {past.length > 0 && (
        <section className="mt-6">
          <h2 className="px-4 pb-2 text-lg font-bold">{t('orders.pastOrders', 'Past Orders')}</h2>
          <ul className="space-y-3">{past.map(card)}</ul>
        </section>
      )}

      {open.length > 1 && (
        <div className="mt-6 px-4">
          <p className="flex items-baseline justify-between gap-4 text-lg font-bold">
            <span>{t('orders.openTotal')}</span>
            <span className="tabular-nums">
              {formatCurrency(open.reduce((sum, o) => sum + orderTotal(o), 0), currency)}
            </span>
          </p>
          {/* Others at the table may have ordered from their own phones. */}
          <p className="mt-0.5 text-[15px] leading-6 text-qr-muted">{t('orders.openTotalHint')}</p>
        </div>
      )}
    </div>
  );
};

export default OrdersContent;
