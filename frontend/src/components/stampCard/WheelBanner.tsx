import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Disc3, X } from 'lucide-react';
import { useCartStore } from '../../store/cartStore';
import { fetchWheel } from '../../features/stampCard/guestStampCard';
import SpinWheel from './SpinWheel';

/** Menu-page invite: "Çarkı çevir, hediye kazan" → the wheel in a sheet. */
export default function WheelBanner({ tenantId, color }: { tenantId: string; color: string }) {
  const { t } = useTranslation('common');
  const sessionId = useCartStore((s) => s.sessionId);
  const [enabled, setEnabled] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let alive = true;
    fetchWheel(tenantId)
      .then((w) => alive && setEnabled(!!w.enabled))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [tenantId]);

  if (!enabled) return null;

  return (
    <>
      <div className="px-4 pt-3 sm:px-6">
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="flex w-full items-center gap-3 rounded-2xl px-4 py-3 text-left text-white shadow-sm"
          style={{ backgroundColor: color }}
        >
          <Disc3 className="h-7 w-7 shrink-0" />
          <span className="flex-1">
            <span className="block font-semibold">{t('wheel.bannerTitle')}</span>
            <span className="block text-xs text-white/90">{t('wheel.bannerText')}</span>
          </span>
        </button>
      </div>
      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t('wheel.title')}
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center"
          onClick={() => setOpen(false)}
        >
          <div
            className="max-h-[92vh] w-full max-w-md overflow-y-auto rounded-t-2xl bg-slate-50 p-3 sm:rounded-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label={t('app.close')}
                className="rounded p-1 text-slate-500"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <SpinWheel tenantId={tenantId} sessionId={sessionId} color={color} />
          </div>
        </div>
      )}
    </>
  );
}
