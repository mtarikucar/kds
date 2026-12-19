import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CheckCircle2, ChevronDown, ChevronUp } from 'lucide-react';

/**
 * "Kendi cihazını getir" — devices HummyTummy already works with, so a
 * restaurant can keep what it has instead of buying new. Hardware in the
 * store is sold on quote (no stock is held), which makes this list the
 * zero-cost path for most buyers. Keep it honest: only list what the apps
 * really support (see apps/android-pos, frontend/src-tauri, browser print).
 */
const ITEMS = [
  'printer',
  'drawer',
  'tablet',
  'android',
  'scanner',
  'rfid',
  'callerId',
  'tv',
  'cardPos',
  'fiscal',
] as const;

export default function BringYourOwnDevice({ onDismiss }: { onDismiss: () => void }) {
  const { t } = useTranslation('hardware');
  const [open, setOpen] = useState(false);
  return (
    <section className="rounded-lg border border-blue-200 bg-blue-50 p-4 text-sm text-blue-900">
      <div className="flex items-start justify-between gap-3">
        <div>
          <strong className="font-semibold">{t('store.byoTitle')}</strong>{' '}
          {t('store.byoBody')}
        </div>
        <button
          type="button"
          onClick={onDismiss}
          className="whitespace-nowrap text-xs text-blue-700 underline hover:text-blue-900"
        >
          {t('store.byoDismiss')}
        </button>
      </div>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:text-blue-900"
      >
        {open ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
        {open ? t('store.byoHideList') : t('store.byoShowList')}
      </button>
      {open && (
        <>
          <ul className="mt-3 grid grid-cols-1 gap-2 md:grid-cols-2">
            {ITEMS.map((k) => (
              <li key={k} className="flex items-start gap-2 rounded-md bg-white/70 p-2.5">
                <CheckCircle2 className="mt-0.5 h-4 w-4 flex-shrink-0 text-blue-600" aria-hidden="true" />
                <div>
                  <div className="font-medium text-gray-900">{t(`store.byoList.${k}.title`)}</div>
                  <div className="text-xs text-gray-600">{t(`store.byoList.${k}.body`)}</div>
                </div>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-blue-800">{t('store.byoUnsure')}</p>
        </>
      )}
    </section>
  );
}
