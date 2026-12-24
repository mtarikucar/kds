import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ChefHat, PartyPopper, X } from 'lucide-react';
import { useAuthStore } from '../../store/authStore';
import { useSetupProgress } from './setupApi';

const FLAG = 'ht.firstOrderCoach';

function read(): string | null {
  try {
    return sessionStorage.getItem(FLAG);
  } catch {
    return null;
  }
}
function write(v: string | null) {
  try {
    if (v === null) sessionStorage.removeItem(FLAG);
    else sessionStorage.setItem(FLAG, v);
  } catch {
    /* ignore */
  }
}

/**
 * A small guide card that walks a new owner through their very first order:
 * POS → send → watch it arrive on the kitchen screen. Switched on by
 * `?coach=1` (quick setup and the first-steps list link there) and kept for
 * the browser session, so it follows the owner from /pos to /kitchen.
 * It watches GET /onboarding/progress and celebrates when the first order
 * lands. Shown to owners only, never in the demo.
 */
export default function FirstOrderCoach() {
  const { t } = useTranslation('common');
  const location = useLocation();
  const user = useAuthStore((s) => s.user);
  const demoMode = useAuthStore((s) => s.demoMode);
  const isOwner = (user?.role === 'ADMIN' || user?.role === 'MANAGER') && !user?.isDemo && !demoMode;
  const [active, setActive] = useState(() => read() !== null);
  const startOrders = useRef<number | null>(null);

  useEffect(() => {
    if (new URLSearchParams(location.search).get('coach') === '1' && read() === null) {
      write('on');
      setActive(true);
    }
  }, [location.search]);

  const { data: p } = useSetupProgress({ enabled: active && isOwner, poll: active });
  if (p && startOrders.current === null) startOrders.current = p.orders;

  if (!active || !isOwner || !p) return null;

  const close = () => {
    write(null);
    setActive(false);
  };
  const ordered = p.orders > (startOrders.current ?? 0) || (startOrders.current === 0 && p.orders > 0);
  const onPos = location.pathname.startsWith('/pos');
  const onKitchen = location.pathname.startsWith('/kitchen');

  return (
    <div
      role="status"
      // On the till the right side is the bill with its main button.
      className={`fixed z-40 w-[min(22rem,calc(100vw-2rem))] rounded-2xl border border-primary-200 bg-white p-4 shadow-xl ${
        onPos ? 'bottom-20 left-4 md:bottom-4' : 'bottom-4 right-4'
      }`}
    >
      <button
        type="button"
        onClick={close}
        className="absolute right-2 top-2 rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
        aria-label={t('firstOrderCoach.close', 'Close')}
      >
        <X className="h-4 w-4" aria-hidden />
      </button>
      {!ordered ? (
        <>
          <p className="pr-6 font-semibold text-slate-900">{t('firstOrderCoach.title', 'Your first test order')}</p>
          <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm text-slate-700">
            <li>{t('firstOrderCoach.step1', 'Pick a table, or choose takeaway.')}</li>
            <li>{t('firstOrderCoach.step2', 'Tap a few items to add them.')}</li>
            <li>{t('firstOrderCoach.step3', 'Press the button that sends the order to the kitchen.')}</li>
          </ol>
          {!onPos && (
            <Link to="/pos" className="mt-3 inline-block rounded-lg bg-primary-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-primary-700">
              {t('firstOrderCoach.openPos', 'Open POS')}
            </Link>
          )}
        </>
      ) : onKitchen ? (
        <>
          <p className="flex items-center gap-2 pr-6 font-semibold text-slate-900">
            <ChefHat className="h-5 w-5 text-primary-600" aria-hidden />
            {t('firstOrderCoach.kitchenTitle', 'Here it is on the kitchen screen')}
          </p>
          <p className="mt-1 text-sm text-slate-700">
            {t('firstOrderCoach.kitchenBody', 'The kitchen marks it ready here; the waiter sees it instantly. Put this screen on a tablet in your kitchen.')}
          </p>
          <button type="button" onClick={close} className="mt-3 rounded-lg bg-primary-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-primary-700">
            {t('firstOrderCoach.finish', 'Got it')}
          </button>
        </>
      ) : (
        <>
          <p className="flex items-center gap-2 pr-6 font-semibold text-slate-900">
            <PartyPopper className="h-5 w-5 text-primary-600" aria-hidden />
            {t('firstOrderCoach.doneTitle', 'Your first order is in!')}
          </p>
          <p className="mt-1 text-sm text-slate-700">
            {t('firstOrderCoach.doneBody', 'It has already reached the kitchen screen. Take a look.')}
          </p>
          <div className="mt-3 flex gap-2">
            <Link to="/kitchen" className="rounded-lg bg-primary-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-primary-700">
              {t('firstOrderCoach.openKitchen', 'Open kitchen screen')}
            </Link>
            <button type="button" onClick={close} className="rounded-lg px-3 py-1.5 text-sm text-slate-600 hover:bg-slate-100">
              {t('firstOrderCoach.later', 'Later')}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
