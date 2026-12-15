import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Banknote, CreditCard, Undo2, Lock } from 'lucide-react';
import Button from '../ui/Button';
import { useFormatCurrency } from '../../hooks/useFormatCurrency';
import { useAuthStore } from '../../store/authStore';
import {
  useForfeitReservationDeposit,
  useRefundReservationDeposit,
  useTakeReservationDeposit,
} from '../../features/reservations/reservationsApi';
import type { Reservation } from '../../types';

interface Props {
  reservation: Reservation;
  /** The server's fresh copy after a deposit action, to refresh the modal. */
  onUpdated: (next: Reservation) => void;
}

const TAKEABLE = ['PENDING', 'CONFIRMED', 'SEATED'];

/**
 * Deposit (kapora) block inside the reservation detail modal: take a deposit
 * by cash or card, give it back, or keep it. Managers act; waiters only see.
 */
const ReservationDepositPanel = ({ reservation, onUpdated }: Props) => {
  const { t } = useTranslation('reservations');
  const formatPrice = useFormatCurrency();
  const role = useAuthStore((s) => s.user?.role);
  const canManage = role === 'ADMIN' || role === 'MANAGER';

  const [amountRaw, setAmountRaw] = useState('');
  const [method, setMethod] = useState<'CASH' | 'CARD'>('CASH');
  const take = useTakeReservationDeposit();
  const refund = useRefundReservationDeposit();
  const forfeit = useForfeitReservationDeposit();
  const busy = take.isPending || refund.isPending || forfeit.isPending;

  const status = reservation.depositStatus ?? null;
  const total = Number(reservation.depositAmount ?? 0);
  const applied = Number(reservation.depositAppliedAmount ?? 0);
  const refunded = Number(reservation.depositRefundedAmount ?? 0);
  const leftover = status === 'APPLIED' ? Math.max(0, total - applied - refunded) : 0;
  const amount = parseFloat(amountRaw.replace(',', '.'));
  const amountValid = Number.isFinite(amount) && amount > 0;

  const canTake =
    canManage &&
    TAKEABLE.includes(reservation.status) &&
    (status === null || status === 'REFUNDED' || status === 'FORFEITED');

  const submitTake = () => {
    if (!amountValid) return;
    take.mutate(
      { id: reservation.id, amount: Math.round(amount * 100) / 100, method },
      {
        onSuccess: (next) => {
          setAmountRaw('');
          onUpdated(next);
        },
      },
    );
  };

  const doRefund = () => {
    if (!window.confirm(t('deposit.refundConfirm'))) return;
    refund.mutate(
      { id: reservation.id },
      { onSuccess: (res) => onUpdated(res.reservation) },
    );
  };

  const doForfeit = () => {
    if (!window.confirm(t('deposit.forfeitConfirm'))) return;
    forfeit.mutate(reservation.id, { onSuccess: (next) => onUpdated(next) });
  };

  if (!status && !canTake) return null;

  return (
    <div data-testid="reservation-deposit" className="border-t border-slate-100 pt-4">
      <p className="text-xs text-slate-500 uppercase tracking-wider font-semibold mb-2">
        {t('deposit.title')}
      </p>

      {status && (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 mb-3 text-sm">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-slate-900">
              {formatPrice(total)}{' '}
              <span className="font-normal text-slate-500">
                · {t(`deposit.method.${reservation.depositMethod ?? 'CASH'}`)}
              </span>
            </span>
            <span
              className={
                status === 'HELD'
                  ? 'text-amber-700 font-medium'
                  : status === 'APPLIED'
                    ? 'text-emerald-700 font-medium'
                    : 'text-slate-600 font-medium'
              }
            >
              {t(`deposit.status.${status}`)}
            </span>
          </div>
          {status === 'APPLIED' && (
            <p className="text-slate-600 mt-1">
              {t('deposit.appliedLine', { amount: formatPrice(applied) })}
              {leftover > 0 && ` · ${t('deposit.leftoverLine', { amount: formatPrice(leftover) })}`}
            </p>
          )}
          {status === 'HELD' && (
            <p className="text-slate-600 mt-1">{t('deposit.heldHint')}</p>
          )}

          {canManage && (
            <div className="flex flex-wrap gap-2 mt-3">
              {(status === 'HELD' || status === 'FORFEITED' || leftover > 0) && (
                <Button size="sm" variant="outline" onClick={doRefund} disabled={busy}>
                  <Undo2 className="h-4 w-4 me-1.5" />
                  {leftover > 0
                    ? t('deposit.refundLeftover', { amount: formatPrice(leftover) })
                    : t('deposit.refund')}
                </Button>
              )}
              {status === 'HELD' && (
                <Button size="sm" variant="outline" onClick={doForfeit} disabled={busy}>
                  <Lock className="h-4 w-4 me-1.5" />
                  {t('deposit.forfeit')}
                </Button>
              )}
            </div>
          )}
        </div>
      )}

      {canTake && (
        <div className="flex flex-wrap items-end gap-2">
          <div className="flex-1 min-w-[8rem]">
            <label className="block text-sm font-medium text-slate-700 mb-1.5" htmlFor="deposit-amount">
              {t('deposit.amount')}
            </label>
            <input
              id="deposit-amount"
              inputMode="decimal"
              value={amountRaw}
              onChange={(e) => setAmountRaw(e.target.value)}
              placeholder="0,00"
              className="w-full px-3.5 py-2 border border-slate-200 rounded-lg bg-white text-slate-900 text-sm shadow-sm focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500"
            />
          </div>
          <div className="flex gap-1" role="radiogroup" aria-label={t('deposit.methodLabel')}>
            {(['CASH', 'CARD'] as const).map((m) => (
              <button
                key={m}
                type="button"
                role="radio"
                aria-checked={method === m}
                onClick={() => setMethod(m)}
                className={`flex items-center gap-1.5 px-3 py-2 rounded-lg border text-sm ${
                  method === m
                    ? 'border-primary-500 bg-primary-50 text-primary-700'
                    : 'border-slate-200 bg-white text-slate-700'
                }`}
              >
                {m === 'CASH' ? <Banknote className="h-4 w-4" /> : <CreditCard className="h-4 w-4" />}
                {t(`deposit.method.${m}`)}
              </button>
            ))}
          </div>
          <Button size="sm" onClick={submitTake} disabled={!amountValid || busy} data-testid="take-deposit">
            {t('deposit.take')}
          </Button>
        </div>
      )}
    </div>
  );
};

export default ReservationDepositPanel;
