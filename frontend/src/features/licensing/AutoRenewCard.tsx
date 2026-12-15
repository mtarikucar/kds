import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { CreditCard, RefreshCw } from 'lucide-react';
import Button from '../../components/ui/Button';
import Switch from '../../components/ui/switch';
import { getApiErrorMessage } from '../../lib/api-error';
import {
  BillingInterval,
  formatCents,
  useAutoRenew,
  useRemoveStoredCard,
  useSetAutoRenew,
  useSetBillingInterval,
} from './licensingApi';

const fmtDate = (iso: string) => new Date(iso).toLocaleDateString('tr-TR');

/**
 * "Abonelik ve ödeme / Otomatik yenileme" — the stored PayTR card and the
 * auto-renew switch. The card itself lives at PayTR; we only hold its token
 * and the display details PayTR returns (last four digits, bank, expiry).
 */
const AutoRenewCard = () => {
  const { t } = useTranslation('licensing');
  const navigate = useNavigate();
  const { data, isLoading, isError } = useAutoRenew();
  const setAutoRenew = useSetAutoRenew();
  const removeCard = useRemoveStoredCard();
  const changeInterval = useSetBillingInterval();
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [changeHint, setChangeHint] = useState(false);

  const busy = setAutoRenew.isPending || removeCard.isPending || changeInterval.isPending;
  const mutationError = setAutoRenew.error ?? removeCard.error ?? changeInterval.error;

  // Yearly ↔ monthly. The running period is never touched: the choice applies
  // at the next renewal (`nextRenewal.at`).
  const current: BillingInterval = data?.billingInterval ?? 'annual';
  const next: BillingInterval = data?.pendingBillingInterval ?? current;
  const effectiveAt = data?.nextRenewal?.at ?? null;
  const monthlyAhead = current === 'monthly' || next === 'monthly';

  const onChangeCard = () => {
    if (data?.nextCharge) {
      navigate(`/admin/license/renewal/${data.nextCharge.renewalCycleId}`);
    } else {
      setChangeHint(true);
    }
  };

  return (
    <section
      id="auto-renew"
      className="rounded-xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-gray-900"
    >
      <div className="mb-3 flex items-center gap-2">
        <RefreshCw size={18} className="text-gray-500" />
        <div>
          <p className="text-xs uppercase tracking-wide text-gray-500">
            {t('autoRenew.eyebrow')}
          </p>
          <h2 className="font-semibold text-gray-900 dark:text-gray-100">
            {t('autoRenew.title')}
          </h2>
        </div>
      </div>

      {isLoading && <p className="text-sm text-gray-500">{t('autoRenew.loading')}</p>}
      {isError && <p className="text-sm text-red-600">{t('autoRenew.loadError')}</p>}

      {data && (
        <div className="space-y-4">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-sm font-medium text-gray-900 dark:text-gray-100">
                {data.autoRenew ? t('autoRenew.on') : t('autoRenew.off')}
              </p>
              <p className="mt-0.5 text-sm text-gray-600 dark:text-gray-400">
                {data.autoRenew && data.nextCharge
                  ? t('autoRenew.nextCharge', {
                      date: new Date(data.nextCharge.chargeAt).toLocaleDateString('tr-TR'),
                      amount: formatCents(data.nextCharge.amountCents, data.nextCharge.currency),
                    })
                  : data.card
                    ? t('autoRenew.offHint')
                    : t('autoRenew.noCardHint')}
              </p>
            </div>
            <Switch
              aria-label={t('autoRenew.toggleLabel')}
              checked={data.autoRenew}
              disabled={busy || !data.card}
              onCheckedChange={(on) => setAutoRenew.mutate(on)}
            />
          </div>

          {effectiveAt && (
            <div className="space-y-2 rounded-lg border border-gray-200 p-3 dark:border-gray-800">
              <p className="text-sm font-medium text-gray-900 dark:text-gray-100">
                {t('autoRenew.interval.title')}
              </p>
              <div
                role="radiogroup"
                aria-label={t('autoRenew.interval.title')}
                className="inline-flex rounded-lg border border-gray-200 bg-gray-50 p-0.5 dark:border-gray-700 dark:bg-gray-800"
              >
                {(['annual', 'monthly'] as const).map((value) => {
                  const active = next === value;
                  // Monthly is charged from the stored card every month.
                  const needsCard = value === 'monthly' && !data.card;
                  return (
                    <button
                      key={value}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      data-testid={`auto-renew-interval-${value}`}
                      disabled={busy || active || needsCard}
                      onClick={() => changeInterval.mutate(value)}
                      className={`rounded-md px-3 py-1 text-sm font-medium disabled:cursor-not-allowed ${
                        active
                          ? 'bg-white text-gray-900 shadow-sm dark:bg-gray-900 dark:text-gray-100'
                          : 'text-gray-600 hover:text-gray-900 disabled:opacity-50 dark:text-gray-400'
                      }`}
                    >
                      {t(`autoRenew.interval.${value}`)}
                    </button>
                  );
                })}
              </div>
              <p className="text-sm text-gray-600 dark:text-gray-400">
                {next !== current
                  ? t(`autoRenew.interval.pending_${next}`, { date: fmtDate(effectiveAt) })
                  : t(`autoRenew.interval.current_${current}`, { date: fmtDate(effectiveAt) })}
              </p>
              {!data.card && (
                <p className="text-xs text-gray-500">{t('autoRenew.interval.needsCard')}</p>
              )}
              {monthlyAhead && !data.autoRenew && (
                <p
                  data-testid="monthly-lapse-warning"
                  className="text-sm text-amber-700 dark:text-amber-400"
                >
                  {t('autoRenew.interval.monthlyOffWarning', { date: fmtDate(effectiveAt) })}
                </p>
              )}
            </div>
          )}

          {data.card ? (
            <div className="flex flex-col gap-3 rounded-lg bg-gray-50 p-3 dark:bg-gray-800/60 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-3">
                <CreditCard size={20} className="text-gray-500" />
                <div className="text-sm">
                  <p className="font-medium text-gray-900 dark:text-gray-100">
                    {[data.card.brand, data.card.bank].filter(Boolean).join(' · ') ||
                      t('autoRenew.card')}{' '}
                    •••• {data.card.last4 ?? '????'}
                  </p>
                  {data.card.expMonth && data.card.expYear && (
                    <p className="text-gray-500">
                      {t('autoRenew.expires', {
                        date: `${data.card.expMonth}/${data.card.expYear.slice(-2)}`,
                      })}
                    </p>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" onClick={onChangeCard} disabled={busy}>
                  {t('autoRenew.change')}
                </Button>
                {confirmRemove ? (
                  <>
                    <Button
                      size="sm"
                      variant="danger"
                      isLoading={removeCard.isPending}
                      onClick={() =>
                        removeCard.mutate(undefined, { onSettled: () => setConfirmRemove(false) })
                      }
                    >
                      {t('autoRenew.removeConfirm')}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setConfirmRemove(false)}>
                      {t('autoRenew.cancel')}
                    </Button>
                  </>
                ) : (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setConfirmRemove(true)}
                    disabled={busy}
                  >
                    {t('autoRenew.remove')}
                  </Button>
                )}
              </div>
            </div>
          ) : (
            <p className="rounded-lg bg-gray-50 p-3 text-sm text-gray-600 dark:bg-gray-800/60 dark:text-gray-400">
              {t('autoRenew.noCard')}
            </p>
          )}

          {confirmRemove && (
            <p className="text-sm text-amber-700 dark:text-amber-400">
              {t('autoRenew.removeWarning')}
            </p>
          )}
          {changeHint && (
            <p className="text-sm text-gray-600 dark:text-gray-400">{t('autoRenew.changeHint')}</p>
          )}
          {mutationError && (
            <p role="alert" className="text-sm text-red-600">
              {getApiErrorMessage(mutationError, t('autoRenew.saveError'))}
            </p>
          )}
        </div>
      )}
    </section>
  );
};

export default AutoRenewCard;
