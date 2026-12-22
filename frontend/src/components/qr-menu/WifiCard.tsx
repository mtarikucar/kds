import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, Copy, Wifi } from 'lucide-react';
import { toast } from 'sonner';
import type { WifiInfo } from '../../pages/qr-menu/QRMenuLayout';

/** Guest Wi-Fi: network name, and the password one tap from the clipboard. */
export default function WifiCard({ wifi }: { wifi: WifiInfo }) {
  const { t } = useTranslation('common');
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(wifi.password!);
      setCopied(true);
      toast.success(t('qrMenu.passwordCopied', 'Password copied!'));
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error(t('common.copyFailed', 'Failed to copy'));
    }
  };

  return (
    <div className="rounded-xl border border-qr-line p-4">
      <div className="flex items-start gap-3">
        <Wifi className="mt-0.5 h-5 w-5 shrink-0 text-qr-accent" aria-hidden="true" />
        <dl className="min-w-0 flex-1 space-y-1 text-[15px]">
          <div className="flex flex-wrap gap-x-2">
            <dt className="text-qr-muted">{t('qrMenu.wifiNetwork', 'WiFi Network')}</dt>
            <dd className="break-all font-semibold">{wifi.ssid}</dd>
          </div>
          {wifi.password && (
            <div className="flex flex-wrap gap-x-2">
              <dt className="text-qr-muted">{t('qrMenu.wifiPassword', 'Password')}</dt>
              <dd className="break-all font-semibold" dir="ltr">
                {wifi.password}
              </dd>
            </div>
          )}
        </dl>
      </div>
      {wifi.password && (
        <button
          type="button"
          onClick={copy}
          className="mt-3 flex h-11 w-full items-center justify-center gap-2 rounded-full border border-qr-line font-semibold text-qr-accent"
        >
          {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
          {t('qrMenu.copyPassword')}
        </button>
      )}
    </div>
  );
}
