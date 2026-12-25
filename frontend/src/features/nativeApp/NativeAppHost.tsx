import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, type NavigateFunction } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { BellRing, Smartphone } from 'lucide-react';
import api from '../../lib/api';
import { forgetBars, matchBars } from '../../lib/native/bars';
import { installLinks } from '../../lib/native/links';
import { forgetRefreshToken } from '../../lib/native/session';
import { isSessionOver, refreshSession } from '../../lib/refreshSession';
import { reviveSockets } from '../../lib/socket';
import { useAuthStore } from '../../store/authStore';
import { allowPush, notNow, startPush, stopPush, usePush } from './push';
import { isOlder } from './version';

/** Away for longer than this, and what is on the screen counts as old. */
const STALE_AFTER_MS = 15_000;
/** Screens someone looks at without touching them. */
const STAYS_ON = /^\/(kitchen|kiosk|customer-display|menu-board|card-shift)(\/|$)/;
/** Pages the back button leaves the app from, as from any other app's first page. */
const FIRST_PAGES = ['/dashboard', '/login', '/', '/welcome', '/branch-select'];

/**
 * Everything the phone app does around the panel: colours of the bars, the
 * back button, waking up, notifications, links. Rendered only inside the app.
 */
export default function NativeAppHost() {
  // In a ref: the function is a new one on every page, the listeners below are not.
  const navigate = useRef<NavigateFunction>(null!);
  navigate.current = useNavigate();
  const queryClient = useQueryClient();
  const { pathname } = useLocation();
  const path = useRef(pathname);
  path.current = pathname;
  const [tooOld, setTooOld] = useState(false);

  useEffect(() => installLinks(), []);

  // The first page is on the screen: take the start picture away.
  useEffect(() => {
    void import('../../lib/native/plugins').then(({ SplashScreen }) => SplashScreen.hide());
  }, []);

  useEffect(() => {
    // A page paints in steps (code, data, then an opened menu); look again.
    const timers: ReturnType<typeof setTimeout>[] = [];
    const look = () => timers.push(...[60, 400, 1500].map((ms) => setTimeout(() => void matchBars(), ms)));
    look();
    const turned = () => {
      forgetBars();
      look();
    };
    document.addEventListener('click', look, true);
    window.addEventListener('resize', turned);
    return () => {
      timers.forEach(clearTimeout);
      window.removeEventListener('resize', turned);
      document.removeEventListener('click', look, true);
    };
  }, [pathname]);

  const awake = STAYS_ON.test(pathname);
  useEffect(() => {
    void import('../../lib/native/plugins').then(({ Hummy }) => Hummy.keepAwake({ on: awake }).catch(() => undefined));
  }, [awake]);

  // Android's back button.
  useEffect(() => {
    let remove: (() => void) | undefined;
    let gone = false;
    void import('../../lib/native/plugins').then(async ({ App }) => {
      const handle = await App.addListener('backButton', ({ canGoBack }) => {
        if (closeTopDialog() || pageStepBack()) return;
        if (FIRST_PAGES.includes(path.current)) void App.minimizeApp();
        else if (canGoBack) navigate.current(-1);
        else navigate.current('/dashboard', { replace: true });
      });
      remove = () => void handle.remove();
      if (gone) remove();
    });
    return () => {
      gone = true;
      remove?.();
    };
  }, []);

  // Coming back: the phone stopped our timers and connections meanwhile.
  useEffect(() => {
    let remove: (() => void) | undefined;
    let gone = false;
    let leftAt = 0;
    void import('../../lib/native/plugins').then(async ({ App }) => {
      const handle = await App.addListener('appStateChange', ({ isActive }) => {
        if (!isActive) {
          leftAt = Date.now();
          return;
        }
        if (leftAt && Date.now() - leftAt > STALE_AFTER_MS) void wakeUp(queryClient);
      });
      remove = () => void handle.remove();
      if (gone) remove();
    });
    return () => {
      gone = true;
      remove?.();
    };
  }, [queryClient]);

  // Whatever ended the session, the phone must not keep the key to it.
  useEffect(
    () =>
      useAuthStore.subscribe((state, prev) => {
        if (prev.isAuthenticated && !state.isAuthenticated) {
          void forgetRefreshToken();
          void stopPush();
        }
      }),
    [],
  );

  // The demo restaurant is shared: its notifications belong to nobody.
  const signedIn = useAuthStore((s) => !!s.accessToken && !s.demoMode);
  const userId = useAuthStore((s) => s.user?.id);
  const [config, setConfig] = useState<{ ios: boolean; android: boolean } | null>(null);
  useEffect(() => {
    void Promise.all([
      api.get<{ minVersion: string; push: { ios: boolean; android: boolean } }>('/mobile/config'),
      import('../../lib/native/plugins').then(({ App }) => App.getInfo()),
    ])
      .then(([{ data }, { version }]) => {
        setTooOld(isOlder(version, data.minVersion));
        setConfig(data.push);
      })
      .catch(() => undefined);
  }, [signedIn]);
  useEffect(() => {
    if (signedIn && userId && config) void startPush(config, (to) => navigate.current(to));
  }, [signedIn, userId, config]);

  if (tooOld) return <UpdateNeeded />;
  return signedIn && pathname === '/dashboard' ? <PushAsk /> : null;
}

/** Closes the open dialog, sheet or menu the way the Escape key does. */
function closeTopDialog(): boolean {
  const open = document.querySelectorAll('[role="dialog"], [role="alertdialog"], [role="menu"], [data-stage].fixed');
  if (!open.length) {
    // Drawers and side panels close by a tap on the shade behind them.
    const shades = [...document.querySelectorAll<HTMLElement>('.fixed.inset-0:empty')].filter(
      (shade) => getComputedStyle(shade).display !== 'none' && getComputedStyle(shade).pointerEvents !== 'none',
    );
    const any = shades.length > 0;
    shades.pop()?.click();
    return any;
  }
  const target = open[open.length - 1].contains(document.activeElement)
    ? document.activeElement!
    : open[open.length - 1];
  target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
  return true;
}

/** A page with steps of its own (a table's order in the POS) marks its way back. */
function pageStepBack(): boolean {
  const steps = [...document.querySelectorAll<HTMLElement>('[data-back]')].filter((b) => b.getClientRects().length);
  steps[steps.length - 1]?.click();
  return steps.length > 0;
}

async function wakeUp(queryClient: ReturnType<typeof useQueryClient>) {
  const { accessToken, demoMode, setAccessToken, logout } = useAuthStore.getState();
  if (!accessToken) return;
  if (!demoMode && expiresSoon(accessToken)) {
    try {
      setAccessToken(await refreshSession());
    } catch (error) {
      if (isSessionOver(error)) return logout();
      // No connection yet. The next request that gets through renews it.
    }
  }
  reviveSockets();
  void queryClient.invalidateQueries({ refetchType: 'active' });
}

function expiresSoon(token: string): boolean {
  try {
    const { exp } = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    return exp * 1000 < Date.now() + 60_000;
  } catch {
    return true;
  }
}

function PushAsk() {
  const { t } = useTranslation('mobile');
  const { status, askedLater } = usePush();
  if (status !== 'ask' || askedLater) return null;
  return (
    <div className="fixed inset-x-3 bottom-20 z-40 mx-auto max-w-md rounded-2xl bg-white p-4 shadow-xl ring-1 ring-slate-200" role="region" aria-label={t('push.askTitle')}>
      <p className="flex items-center gap-2 font-semibold text-slate-900">
        <BellRing className="h-5 w-5" aria-hidden />
        {t('push.askTitle')}
      </p>
      <p className="mt-1 text-sm text-slate-600">{t('push.askBody')}</p>
      <div className="mt-3 flex gap-2">
        <button type="button" onClick={() => void allowPush()} className="btn-main min-h-11 flex-1 px-4">
          {t('push.allow')}
        </button>
        <button type="button" onClick={notNow} className="min-h-11 rounded-btn px-4 text-slate-700 hover:bg-slate-100">
          {t('push.later')}
        </button>
      </div>
    </div>
  );
}

function UpdateNeeded() {
  const { t } = useTranslation('mobile');
  return (
    <div className="fixed inset-0 z-[100] flex flex-col items-center justify-center gap-3 bg-white p-6 text-center">
      <Smartphone className="h-8 w-8 text-slate-500" aria-hidden />
      <h1 className="text-xl font-semibold text-slate-900">{t('update.title')}</h1>
      <p className="max-w-sm text-slate-600">{t('update.body')}</p>
    </div>
  );
}
