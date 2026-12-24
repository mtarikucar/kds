import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LifeBuoy } from 'lucide-react';
import SupportPanel from './SupportPanel';

/** Always-visible "Destek" button in the app header. */
export default function HeaderSupportButton() {
  const { t } = useTranslation('common');
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="dialog"
        className="flex h-10 min-w-10 items-center justify-center gap-1.5 rounded-full px-2 text-sm font-medium text-slate-700 hover:bg-slate-100"
      >
        <LifeBuoy className="h-5 w-5" aria-hidden />
        <span className="hidden sm:inline md:hidden lg:inline">{t('support.button', 'Support')}</span>
      </button>
      {open && (
        <div
          role="dialog"
          aria-label={t('support.button', 'Support')}
          className="absolute right-0 z-50 mt-2 w-72 rounded-2xl bg-white p-2 shadow-xl"
        >
          <p className="px-3 pt-1 pb-2 text-xs text-slate-500">
            {t('support.subtitle', 'A real person helps you on the phone, free of charge.')}
          </p>
          <SupportPanel context="üst menü destek butonu" compact />
        </div>
      )}
    </div>
  );
}
