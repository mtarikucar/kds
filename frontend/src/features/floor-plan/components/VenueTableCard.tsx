import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Bell, Check, ClipboardCheck, Receipt, ShoppingCart, Users, X, type LucideIcon } from 'lucide-react';
import { OrderStatus, TableStatus, type FloorPlanTable } from '../../../types';
import { getTableStatusConfig, getTableStatusLabel } from '../../../lib/tableStatus';
import { useFormatCurrency } from '../../../hooks/useFormatCurrency';
import {
  useApproveOrder,
  useCompleteBillRequest,
  useCompleteWaiterRequest,
  useOrders,
} from '../../orders/ordersApi';
import { useUpdateTableStatus } from '../../tables/tablesApi';
import { orderPaidAmount, orderRemainingDue } from '../../../pages/pos/posCart';
import { minutesSince, type AlertKind, type TableAlert } from '../venueAlerts';

export const ALERT_ICON: Record<AlertKind, LucideIcon> = { order: ClipboardCheck, bill: Receipt, waiter: Bell };

const OPEN = [
  OrderStatus.PENDING_APPROVAL,
  OrderStatus.PENDING,
  OrderStatus.PREPARING,
  OrderStatus.READY,
  OrderStatus.SERVED,
].join(',');
const LINES = 5;

/** The present minute, so waiting times keep counting while a card is open. */
export function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

interface Props {
  table: FloorPlanTable;
  zoneName: string | null;
  alerts: TableAlert[];
  onClose: () => void;
}

/** What a tapped table holds and what can be done about it, on the map itself. */
export default function VenueTableCard({ table, zoneName, alerts, onClose }: Props) {
  const { t } = useTranslation(['floorPlan', 'common']);
  const navigate = useNavigate();
  const money = useFormatCurrency();
  const now = useNow();
  const { data: orders, isLoading } = useOrders({ tableId: table.id, status: OPEN });
  const approve = useApproveOrder();
  const completeBill = useCompleteBillRequest();
  const completeWaiter = useCompleteWaiterRequest();
  const setStatus = useUpdateTableStatus();
  const settle = { order: approve, bill: completeBill, waiter: completeWaiter };

  // A combo is one line to the guest: its parts hang off the parent.
  const lines = (orders ?? []).flatMap((o) => (o.orderItems ?? o.items ?? []).filter((i) => !i.parentOrderItemId));
  // What the till will ask for, not what was ordered.
  const due = (orders ?? []).reduce((s, o) => s + orderRemainingDue(o), 0);
  const partPaid = (orders ?? []).some((o) => orderPaidAmount(o) > 0);
  const opened = (orders ?? []).map((o) => o.createdAt).sort()[0];
  const busy = (orders?.length ?? table.activeOrderCount) > 0;
  const status = getTableStatusConfig(table.status);

  return (
    <section
      aria-label={t('floorPlan:panel.table', { number: table.number })}
      className="absolute z-30 inset-x-2 bottom-2 sm:right-auto sm:left-3 sm:bottom-[var(--stage-bar)] sm:w-80 max-h-[calc(100%-1rem)] sm:max-h-[calc(100%-var(--stage-bar)-7rem)] overflow-y-auto rounded-3xl bg-white shadow-[0_18px_50px_-12px_rgba(44,18,38,.5)] p-4 text-sm"
    >
      <header className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <h3 className="text-lg font-bold text-slate-900 truncate">{t('floorPlan:panel.table', { number: table.number })}</h3>
          <p className="flex items-center gap-1.5 text-slate-500">
            <Users className="w-4 h-4 shrink-0" /> {table.capacity}
            {zoneName && <span className="truncate">· {zoneName}</span>}
          </p>
        </div>
        <span className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${status.chip}`}>{getTableStatusLabel(table.status, t)}</span>
        <button type="button" onClick={onClose} aria-label={t('common:app.close')} className="p-1 -mr-1 rounded-lg text-slate-400 hover:bg-slate-100">
          <X className="w-5 h-5" />
        </button>
      </header>

      {alerts.map((a) => {
        const Icon = ALERT_ICON[a.kind];
        return (
          <div key={a.id} className="mt-3 flex items-center gap-2 rounded-xl bg-amber-50 border border-amber-200 pl-3 pr-1.5 py-1.5">
            <Icon className="w-4 h-4 text-amber-700 shrink-0" />
            <span className="flex-1 min-w-0 text-amber-900 font-medium">
              {t(`floorPlan:panel.calls.${a.kind}`)}{' '}
              <span className="font-normal whitespace-nowrap">{t('floorPlan:panel.minutes', { n: minutesSince(a.since, now) })}</span>
            </span>
            <button
              type="button"
              disabled={settle[a.kind].isPending}
              onClick={() => settle[a.kind].mutate(a.id)}
              className="h-9 px-3 rounded-lg bg-amber-600 text-white font-medium hover:bg-amber-700 disabled:opacity-50"
            >
              {t(a.kind === 'order' ? 'floorPlan:panel.approve' : 'floorPlan:panel.done')}
            </button>
          </div>
        );
      })}

      {lines.length > 0 ? (
        <div className="mt-3">
          <ul className="space-y-1 text-slate-700">
            {lines.slice(0, LINES).map((i) => (
              <li key={i.id} className="flex gap-2">
                <span className="tabular-nums text-slate-400">{i.quantity}×</span>
                <span className="truncate">{i.product?.name ?? '—'}</span>
              </li>
            ))}
            {lines.length > LINES && <li className="text-slate-400">{t('floorPlan:panel.more', { n: lines.length - LINES })}</li>}
          </ul>
          <p className="mt-2 pt-2 border-t border-slate-100 flex items-baseline justify-between">
            <span className="text-slate-500">{opened && t('floorPlan:panel.minutes', { n: minutesSince(opened, now) })}</span>
            <span className="text-slate-500">
              {partPaid && t('floorPlan:panel.left')} <strong className="text-base text-slate-900 tabular-nums">{money(due)}</strong>
            </span>
          </p>
        </div>
      ) : (
        <p className="mt-3 text-slate-500">{t(isLoading ? 'floorPlan:loading' : 'floorPlan:panel.noOrder')}</p>
      )}

      <button
        type="button"
        onClick={() => navigate(`/pos?table=${encodeURIComponent(table.id)}`)}
        className="mt-3 w-full h-11 rounded-xl bg-primary-600 text-white font-semibold flex items-center justify-center gap-2 hover:bg-primary-700"
      >
        <ShoppingCart className="w-4 h-4" /> {t(busy ? 'floorPlan:panel.openOrder' : 'floorPlan:panel.newOrder')}
      </button>

      {/* With an open bill the status follows the bill; by hand it would lie. */}
      {!busy && !isLoading && (
        <div className="mt-2 grid grid-cols-3 gap-1.5" role="group" aria-label={t('floorPlan:panel.setStatus')}>
          {(Object.values(TableStatus) as TableStatus[]).map((s) => {
            const active = table.status === s;
            return (
              <button
                key={s}
                type="button"
                aria-pressed={active}
                disabled={active || setStatus.isPending}
                onClick={() => setStatus.mutate({ id: table.id, status: s })}
                className={`h-9 min-w-0 rounded-lg border px-1 text-xs flex items-center justify-center gap-1 ${
                  active ? `${getTableStatusConfig(s).chip} font-semibold` : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                }`}
              >
                {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                <span className="truncate">{getTableStatusLabel(s, t)}</span>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
