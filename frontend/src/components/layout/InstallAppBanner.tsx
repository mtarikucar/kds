import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Smartphone, X } from 'lucide-react';
import { isNativeApp } from '../../lib/native/platform';

const DISMISS_KEY = 'installAppBannerDismissed';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

function isStandalone(): boolean {
  return (
    window.matchMedia?.('(display-mode: standalone)').matches ||
    (navigator as unknown as { standalone?: boolean }).standalone === true
  );
}

function isPhone(): boolean {
  return window.matchMedia?.('(max-width: 767px)').matches ?? false;
}

function isIos(): boolean {
  return /iphone|ipad|ipod/i.test(navigator.userAgent);
}

/**
 * Garson telefonu: on a phone browser, offer to put HummyTummy on the home
 * screen so it opens full-screen straight into the POS / tables. Android
 * gets the native install prompt; iOS gets the two-tap instruction (Safari
 * has no prompt API). Dismissed once = gone on this device.
 */
const InstallAppBanner = () => {
  const { t } = useTranslation('common');
  const [promptEvent, setPromptEvent] = useState<BeforeInstallPromptEvent | null>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    let dismissed = false;
    try {
      dismissed = localStorage.getItem(DISMISS_KEY) === '1';
    } catch {
      /* private mode: show it, it can be closed */
    }
    if (dismissed || isNativeApp() || isStandalone() || !isPhone()) return;
    if (isIos()) setVisible(true);
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setPromptEvent(e as BeforeInstallPromptEvent);
      setVisible(true);
    };
    window.addEventListener('beforeinstallprompt', onPrompt);
    return () => window.removeEventListener('beforeinstallprompt', onPrompt);
  }, []);

  if (!visible) return null;

  const dismiss = () => {
    setVisible(false);
    try {
      localStorage.setItem(DISMISS_KEY, '1');
    } catch {
      /* ignore */
    }
  };

  const install = async () => {
    if (!promptEvent) return;
    await promptEvent.prompt();
    const { outcome } = await promptEvent.userChoice;
    if (outcome === 'accepted') dismiss();
  };

  return (
    <div
      role="region"
      aria-label={t('installApp.title')}
      className="flex items-center gap-3 border-b border-slate-200 bg-white px-4 py-2 text-sm text-slate-800"
    >
      <Smartphone className="h-5 w-5 shrink-0" />
      <p className="flex-1">
        {promptEvent ? t('installApp.android') : t('installApp.ios')}
      </p>
      {promptEvent && (
        <button
          type="button"
          onClick={install}
          className="rounded-btn bg-primary-600 px-3 py-1 font-semibold text-white"
        >
          {t('installApp.install')}
        </button>
      )}
      <button type="button" onClick={dismiss} aria-label={t('installApp.close')} className="p-1">
        <X className="h-4 w-4" />
      </button>
    </div>
  );
};

export default InstallAppBanner;
