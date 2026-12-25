import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api } from '../../lib/api';
import { useAuthStore } from '../../store/authStore';
import { getApiErrorMessage } from '../../lib/api-error';
import {
  callerSettingsKey,
  rotateCallerToken,
  sendTestCall,
  useCallerSettings,
} from './callerApi';
import { publicOrigin } from '../../lib/env';

/** Absolute API base, whether axios was configured with a full or relative URL. */
function apiBase(): string {
  const base = String(api.defaults.baseURL ?? '');
  if (/^https?:\/\//.test(base)) return base.replace(/\/$/, '');
  return `${publicOrigin()}${base.startsWith('/') ? '' : '/'}${base}`.replace(/\/$/, '');
}

/**
 * Caller-ID setup for the restaurant itself: create the address the phone
 * system (bulut santral) calls when the phone rings, and send a test call.
 */
export default function CallerSetupCard() {
  const { t } = useTranslation('common');
  const qc = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const isAdmin = user?.role === 'ADMIN';
  const { data: status } = useCallerSettings(isAdmin);
  const [hookUrl, setHookUrl] = useState<string | null>(null);
  const [testPhone, setTestPhone] = useState('');
  const [busy, setBusy] = useState(false);

  const rotate = async () => {
    if (status?.configured && !window.confirm(t('hummytummy.callerSetup.rotateConfirm'))) return;
    setBusy(true);
    try {
      const { token } = await rotateCallerToken();
      setHookUrl(`${apiBase()}/v1/caller/hook/${user?.tenantId}/${token}`);
      qc.invalidateQueries({ queryKey: callerSettingsKey });
    } catch (e) {
      toast.error(getApiErrorMessage(e, t('notifications.operationFailed')));
    } finally {
      setBusy(false);
    }
  };

  const test = async () => {
    setBusy(true);
    try {
      await sendTestCall(testPhone);
      toast.success(t('hummytummy.callerSetup.testSent'));
    } catch (e) {
      toast.error(getApiErrorMessage(e, t('notifications.operationFailed')));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section data-testid="caller-setup" className="rounded-2xl bg-white shadow-card p-4 space-y-4">
      <div>
        <h2 className="text-base font-semibold">{t('hummytummy.callerSetup.title')}</h2>
        <p className="text-sm text-gray-600">{t('hummytummy.callerSetup.body')}</p>
      </div>

      {isAdmin && (
        <div className="space-y-2">
          <p className="text-sm">
            {status?.configured
              ? t('hummytummy.callerSetup.configured')
              : t('hummytummy.callerSetup.notConfigured')}
          </p>
          <button
            type="button"
            onClick={rotate}
            disabled={busy}
            className="btn-main min-h-11 px-5 text-sm disabled:opacity-50"
          >
            {status?.configured
              ? t('hummytummy.callerSetup.rotate')
              : t('hummytummy.callerSetup.create')}
          </button>
          {hookUrl && (
            <div className="space-y-1">
              <p className="text-xs text-amber-700">{t('hummytummy.callerSetup.copyOnce')}</p>
              <div className="flex gap-2">
                <input
                  readOnly
                  value={hookUrl}
                  data-testid="caller-hook-url"
                  className="flex-1 rounded border px-2 py-1 font-mono text-xs"
                  onFocus={(e) => e.currentTarget.select()}
                />
                <button
                  type="button"
                  className="rounded border px-2 py-1 text-xs"
                  onClick={() => {
                    void navigator.clipboard?.writeText(hookUrl);
                    toast.success(t('hummytummy.callerSetup.copied'));
                  }}
                >
                  {t('hummytummy.callerSetup.copy')}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-end gap-2 border-t pt-3">
        <label className="text-sm">
          <span className="block text-gray-600 mb-1">{t('hummytummy.callerSetup.testLabel')}</span>
          <input
            value={testPhone}
            onChange={(e) => setTestPhone(e.target.value)}
            placeholder="0532 000 00 00"
            className="rounded border px-2 py-1 text-sm"
          />
        </label>
        <button
          type="button"
          onClick={test}
          disabled={busy || testPhone.replace(/\D/g, '').length < 10}
          className="rounded border px-3 py-1.5 text-sm disabled:opacity-50"
        >
          {t('hummytummy.callerSetup.test')}
        </button>
      </div>
    </section>
  );
}
