import { useTranslation } from 'react-i18next';
import { Phone, PhoneMissed, Bike, X } from 'lucide-react';
import Button from '../ui/Button';
import { useFormatCurrency } from '../../hooks/useFormatCurrency';
import type { IncomingCall } from '../../features/caller/callerApi';

interface Props {
  calls: IncomingCall[];
  onTakeDelivery: (call: IncomingCall) => void;
  onDismiss: (callId: string) => void;
}

/**
 * Caller-ID cards in the POS corner: who is calling, their saved address and
 * order history, and one tap to start a paket servis order for them.
 */
const IncomingCallPopup = ({ calls, onTakeDelivery, onDismiss }: Props) => {
  const { t, i18n } = useTranslation('pos');
  const formatPrice = useFormatCurrency();
  if (calls.length === 0) return null;

  return (
    <div className="fixed top-4 end-4 z-50 flex w-80 max-w-[calc(100vw-2rem)] flex-col gap-3">
      {calls.map((call) => {
        const missed = call.kind === 'missed';
        const ended = call.kind === 'ended';
        const last = call.recentOrders[0];
        return (
          <div
            key={call.callId}
            role="alertdialog"
            aria-label={t('caller.incoming')}
            data-testid={`call-${call.callId}`}
            className={`rounded-xl border bg-white p-4 shadow-lg ${
              missed ? 'border-red-300' : 'border-emerald-300'
            } ${ended ? 'opacity-60' : ''}`}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2">
                <span
                  className={`flex h-9 w-9 items-center justify-center rounded-full ${
                    missed ? 'bg-red-100 text-red-600' : 'bg-emerald-100 text-emerald-700'
                  } ${call.kind === 'incoming' ? 'animate-pulse' : ''}`}
                >
                  {missed ? <PhoneMissed className="h-4 w-4" /> : <Phone className="h-4 w-4" />}
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                    {t(`caller.kind.${call.kind}`)}
                  </p>
                  <p className="truncate text-base font-semibold text-slate-900">
                    {call.customer?.name ?? t('caller.newCaller')}
                  </p>
                  <p className="font-mono text-sm text-slate-600">{call.phone}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onDismiss(call.callId)}
                aria-label={t('caller.dismiss')}
                className="rounded p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {call.customer?.address && (
              <p className="mt-2 line-clamp-2 text-sm text-slate-700">{call.customer.address}</p>
            )}
            {call.customer?.notes && (
              <p className="mt-1 line-clamp-2 text-xs text-amber-700">{call.customer.notes}</p>
            )}
            <p className="mt-2 text-xs text-slate-500">
              {call.orderCount > 0
                ? t('caller.history', {
                    count: call.orderCount,
                    date: last ? new Date(last.createdAt).toLocaleDateString(i18n.language) : '',
                    amount: last ? formatPrice(Number(last.finalAmount)) : '',
                  })
                : t('caller.noHistory')}
            </p>

            <Button
              size="sm"
              className="mt-3 w-full"
              onClick={() => onTakeDelivery(call)}
              data-testid={`take-delivery-${call.callId}`}
            >
              <Bike className="h-4 w-4 me-1.5" />
              {t('caller.takeDelivery')}
            </Button>
          </div>
        );
      })}
    </div>
  );
};

export default IncomingCallPopup;
