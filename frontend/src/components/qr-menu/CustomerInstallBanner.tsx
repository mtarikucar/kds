import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Share, X } from 'lucide-react';
import { appIconUrl, type CustomerAppInfo } from '../../features/customerApp/customerAppHead';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const isStandalone = () =>
  window.matchMedia?.('(display-mode: standalone)').matches ||
  (navigator as unknown as { standalone?: boolean }).standalone === true;
const isPhone = () => window.matchMedia?.('(max-width: 767px)').matches ?? false;
const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent);

/**
 * "Add {restaurant} to your phone": the restaurant's own app (name + icon),
 * installed from its QR menu. Android gets the native prompt, iOS the
 * Share → Add to Home Screen hint. Closed once = hidden for this restaurant.
 */
export default function CustomerInstallBanner({
  tenantId,
  app,
}: {
  tenantId: string;
  app: CustomerAppInfo;
}) {
  const { t } = useTranslation('common');
  const key = `customerAppBannerDismissed:${tenantId}`;
  const [promptEvent, setPromptEvent] = useState<BeforeInstallPromptEvent | null>(null);
  const [visible, setVisible] = useState(false);
  const [iosHelp, setIosHelp] = useState(false);

  useEffect(() => {
    let dismissed = false;
    try {
      dismissed = localStorage.getItem(key) === '1';
    } catch {
      /* private mode */
    }
    if (dismissed || isStandalone() || !isPhone()) return;
    if (isIos()) setVisible(true);
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setPromptEvent(e as BeforeInstallPromptEvent);
      setVisible(true);
    };
    window.addEventListener('beforeinstallprompt', onPrompt);
    return () => window.removeEventListener('beforeinstallprompt', onPrompt);
  }, [key]);

  if (!visible) return null;

  const dismiss = () => {
    setVisible(false);
    try {
      localStorage.setItem(key, '1');
    } catch {
      /* ignore */
    }
  };

  const install = async () => {
    if (!promptEvent) {
      setIosHelp(true);
      return;
    }
    await promptEvent.prompt();
    const { outcome } = await promptEvent.userChoice;
    if (outcome === 'accepted') dismiss();
  };

  return (
    <div className="px-4 pt-3 sm:px-6" role="region" aria-label={t('customerApp.bannerTitle', { name: app.name })}>
      <div className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white px-3 py-2.5 shadow-sm">
        <img
          src={appIconUrl(tenantId, 192, app.version)}
          alt=""
          className="h-11 w-11 shrink-0 rounded-xl"
        />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-slate-900">{app.name}</p>
          <p className="text-xs text-slate-500">
            {iosHelp ? (
              <>
                {t('customerApp.iosStep1')} <Share className="inline h-3.5 w-3.5 align-text-bottom" />{' '}
                {t('customerApp.iosStep2')}
              </>
            ) : (
              t('customerApp.bannerText')
            )}
          </p>
        </div>
        {!iosHelp && (
          <button
            type="button"
            onClick={() => void install()}
            className="shrink-0 rounded-lg px-3 py-1.5 text-sm font-semibold text-white"
            style={{ backgroundColor: app.themeColor }}
          >
            {t('customerApp.install')}
          </button>
        )}
        <button type="button" onClick={dismiss} aria-label={t('app.close')} className="shrink-0 p-1 text-slate-400">
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
