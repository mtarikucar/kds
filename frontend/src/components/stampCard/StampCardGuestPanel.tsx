import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import QRCode from 'react-qr-code';
import { QrCode, Stamp, X } from 'lucide-react';
import { toast } from 'sonner';
import { getApiErrorMessage } from '../../lib/api-error';
import {
  fetchMyStampCard,
  fetchStampCardInfo,
  forgetToken,
  getStoredToken,
  joinStampCard,
  type GuestCard,
  type GuestStampCardView,
} from '../../features/stampCard/guestStampCard';
import StampDots from './StampDots';

/**
 * Guest's digital stamp card in the QR menu / installed app: join with one
 * tap (name optional), see the stamps, "Kodu göster" for the till.
 */
export default function StampCardGuestPanel({
  tenantId,
  sessionId,
  color,
}: {
  tenantId: string;
  sessionId: string | null;
  color: string;
}) {
  const { t } = useTranslation('common');
  const [info, setInfo] = useState<GuestStampCardView | null>(null);
  const [mine, setMine] = useState<GuestCard | null>(null);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [showCode, setShowCode] = useState(false);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const i = await fetchStampCardInfo(tenantId);
        if (!alive || !i.enabled) return;
        setInfo(i as GuestStampCardView);
        const token = getStoredToken(tenantId);
        if (token) {
          try {
            const m = await fetchMyStampCard(tenantId, token);
            if (alive) setMine(m);
          } catch (e: any) {
            if (e?.response?.status === 401) forgetToken(tenantId);
          }
        }
      } catch {
        /* no card program: render nothing */
      }
    })();
    return () => {
      alive = false;
    };
  }, [tenantId]);

  if (!info) return null;

  const join = async () => {
    setBusy(true);
    try {
      const res = await joinStampCard(tenantId, name, sessionId);
      setMine({ code: res.code, name: res.name, card: res.card });
      toast.success(t('stampCard.joined'));
    } catch (e) {
      toast.error(getApiErrorMessage(e, t('stampCard.joinFailed')));
    } finally {
      setBusy(false);
    }
  };

  const card = mine?.card ?? info;

  return (
    <section className="mb-4 rounded-2xl bg-white p-5 shadow-md" aria-labelledby="stamp-card-title">
      <div className="mb-3 flex items-center gap-2">
        <Stamp className="h-5 w-5" style={{ color }} />
        <h2 id="stamp-card-title" className="text-lg font-bold text-slate-900">
          {t('stampCard.title')}
        </h2>
      </div>
      <p className="mb-3 text-sm text-slate-600">
        {t('stampCard.rule', { count: card.stampsRequired, reward: card.rewardLabel })}
      </p>

      {card.bonusMultiplier > 1 && (
        <p className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-sm font-medium text-amber-800">
          {t('stampCard.bonusNow', { count: card.bonusMultiplier })}
        </p>
      )}

      {mine ? (
        <>
          <StampDots required={card.stampsRequired} filled={card.progress} color={color} />
          <p className="mt-3 text-sm text-slate-700">
            {card.rewardsAvailable > 0
              ? t('stampCard.rewardReady', { reward: card.rewardLabel, count: card.rewardsAvailable })
              : t('stampCard.toGo', { count: card.stampsRequired - card.progress })}
          </p>
          <button
            type="button"
            onClick={() => setShowCode(true)}
            className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl py-3 font-semibold text-white"
            style={{ backgroundColor: color }}
          >
            <QrCode className="h-5 w-5" />
            {t('stampCard.showCode')}
          </button>
        </>
      ) : (
        <div className="space-y-2">
          <input
            type="text"
            maxLength={60}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t('stampCard.namePlaceholder')}
            aria-label={t('stampCard.namePlaceholder')}
            className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
          />
          <button
            type="button"
            disabled={busy}
            onClick={join}
            className="w-full rounded-xl py-3 font-semibold text-white disabled:opacity-60"
            style={{ backgroundColor: color }}
          >
            {t('stampCard.join')}
          </button>
          <p className="text-xs text-slate-500">{t('stampCard.joinHint')}</p>
        </div>
      )}

      {showCode && mine && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t('stampCard.showCode')}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-6"
          onClick={() => setShowCode(false)}
        >
          <div
            className="w-full max-w-xs rounded-2xl bg-white p-6 text-center"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-2 flex justify-end">
              <button
                type="button"
                onClick={() => setShowCode(false)}
                aria-label={t('app.close')}
                className="rounded p-1 text-slate-500"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="mx-auto w-48 bg-white p-2">
              <QRCode value={mine.code} size={176} />
            </div>
            <p className="mt-4 font-mono text-4xl font-bold tracking-[0.25em] text-slate-900">
              {mine.code}
            </p>
            <p className="mt-2 text-sm text-slate-600">{t('stampCard.codeHint')}</p>
          </div>
        </div>
      )}
    </section>
  );
}
