import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Bell, BellOff, BellRing } from 'lucide-react';
import { toast } from 'sonner';
import { disablePush, enablePush, pushState, type PushState } from '../../features/push/guestPush';
import { useCustomerAppInfo } from '../../features/customerApp/customerAppHead';

/**
 * "Kampanyalardan haberdar ol": the guest allows this restaurant's
 * notifications (offers, quiet-hour deals). Offered once the restaurant has
 * published its own app, which is also what iPhones need for web push.
 */
export default function PushOptIn({ tenantId, color }: { tenantId: string; color: string }) {
  const { t } = useTranslation('common');
  const app = useCustomerAppInfo(tenantId);
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!app) return;
    let alive = true;
    void pushState(tenantId).then((s) => alive && setState(s));
    return () => {
      alive = false;
    };
  }, [tenantId, app]);

  if (!app || !state || state === 'unsupported') return null;

  const toggle = async () => {
    setBusy(true);
    try {
      const next = state === 'on' ? await disablePush(tenantId) : await enablePush(tenantId);
      setState(next);
      if (next === 'on') toast.success(t('push.enabled'));
      else if (next === 'denied') toast.error(t('push.denied'));
    } catch {
      toast.error(t('push.failed'));
    } finally {
      setBusy(false);
    }
  };

  const Icon = state === 'on' ? BellRing : state === 'denied' ? BellOff : Bell;
  const text =
    state === 'on'
      ? t('push.onText')
      : state === 'denied'
        ? t('push.deniedText')
        : state === 'needs-install'
          ? t('push.needsInstall', { name: app.name })
          : t('push.offText');

  return (
    <div className="mb-4 flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
      <span
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white"
        style={{ backgroundColor: color }}
      >
        <Icon className="h-5 w-5" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-slate-900">{t('push.title')}</p>
        <p className="text-xs text-slate-500">{text}</p>
      </div>
      {(state === 'on' || state === 'off') && (
        <button
          type="button"
          onClick={() => void toggle()}
          disabled={busy}
          className={
            state === 'on'
              ? 'shrink-0 rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700'
              : 'shrink-0 rounded-lg px-3 py-1.5 text-sm font-semibold text-white'
          }
          style={state === 'on' ? undefined : { backgroundColor: color }}
        >
          {state === 'on' ? t('push.turnOff') : t('push.turnOn')}
        </button>
      )}
    </div>
  );
}
