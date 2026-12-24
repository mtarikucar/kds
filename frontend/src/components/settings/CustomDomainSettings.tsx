import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Copy, ExternalLink, Link2, RefreshCw, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { SettingsSection } from './SettingsSection';
import Button from '../ui/Button';
import { getApiErrorMessage } from '../../lib/api-error';
import {
  useCheckCustomDomain,
  useCustomDomain,
  useRemoveCustomDomain,
  useSetCustomDomain,
} from '../../features/customDomain/customDomainApi';

const STATUS_STYLE: Record<string, string> = {
  ACTIVE: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  PENDING: 'bg-amber-50 text-amber-800 border-amber-200',
  FAILED: 'bg-red-50 text-red-700 border-red-200',
};

/** Settings > Marka: connect the restaurant's own domain (menu.restoran.com). */
export default function CustomDomainSettings() {
  const { t } = useTranslation('settings');
  const { data, isLoading } = useCustomDomain();
  const setDomain = useSetCustomDomain();
  const check = useCheckCustomDomain();
  const remove = useRemoveCustomDomain();
  const [input, setInput] = useState('');

  const copy = (v: string) => {
    void navigator.clipboard?.writeText(v);
    toast.success(t('customDomain.copied'));
  };

  const save = async () => {
    if (!input.trim()) return;
    try {
      await setDomain.mutateAsync(input.trim());
      setInput('');
      toast.success(t('customDomain.saved'));
    } catch (e) {
      toast.error(getApiErrorMessage(e, t('customDomain.saveFailed')));
    }
  };

  const disconnect = async () => {
    if (!window.confirm(t('customDomain.removeConfirm', { domain: data?.domain }))) return;
    try {
      await remove.mutateAsync();
      toast.success(t('customDomain.removed'));
    } catch (e) {
      toast.error(getApiErrorMessage(e, t('customDomain.saveFailed')));
    }
  };

  return (
    <SettingsSection
      title={t('customDomain.title')}
      description={t('customDomain.description')}
      icon={<Link2 className="w-4 h-4" />}
    >
      {isLoading || !data ? (
        <p className="py-4 text-center text-slate-500">{t('common:app.loading')}</p>
      ) : !data.domain ? (
        <div className="space-y-2">
          <label className="block text-sm font-medium text-slate-700" htmlFor="custom-domain-input">
            {t('customDomain.inputLabel')}
          </label>
          <div className="flex gap-2">
            <input
              id="custom-domain-input"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && void save()}
              placeholder="menu.restoraniniz.com"
              autoCapitalize="none"
              spellCheck={false}
              className="flex-1 rounded-md border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500"
            />
            <Button onClick={() => void save()} disabled={!input.trim() || setDomain.isPending}>
              {t('customDomain.connect')}
            </Button>
          </div>
          <p className="text-xs text-slate-500">{t('customDomain.inputHint')}</p>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-sm font-semibold text-slate-900">{data.domain}</span>
            <span
              className={`rounded-full border px-2 py-0.5 text-xs font-medium ${STATUS_STYLE[data.status] ?? ''}`}
            >
              {t(`customDomain.status.${data.status}`)}
            </span>
            {data.status === 'ACTIVE' && (
              <a
                href={`https://${data.domain}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-sm text-blue-600 hover:underline"
              >
                {t('customDomain.open')} <ExternalLink className="h-3.5 w-3.5" />
              </a>
            )}
          </div>

          {data.status !== 'ACTIVE' && (
            <div className="space-y-2">
              <p className="text-sm text-slate-700">{t('customDomain.dnsIntro')}</p>
              <div className="overflow-x-auto rounded-lg border border-slate-200">
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-50 text-xs text-slate-500">
                    <tr>
                      <th className="px-3 py-2">{t('customDomain.colType')}</th>
                      <th className="px-3 py-2">{t('customDomain.colName')}</th>
                      <th className="px-3 py-2">{t('customDomain.colValue')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.records.map((r) => (
                      <tr key={`${r.type}-${r.name}`} className="border-t border-slate-100 align-top">
                        <td className="px-3 py-2 font-medium">{r.type}</td>
                        <td className="px-3 py-2">
                          <button
                            type="button"
                            onClick={() => copy(r.name)}
                            className="inline-flex items-center gap-1 break-all font-mono text-xs"
                          >
                            {r.name} <Copy className="h-3 w-3 shrink-0 text-slate-400" />
                          </button>
                        </td>
                        <td className="px-3 py-2">
                          <button
                            type="button"
                            onClick={() => copy(r.value)}
                            className="inline-flex items-center gap-1 break-all font-mono text-xs"
                          >
                            {r.value} <Copy className="h-3 w-3 shrink-0 text-slate-400" />
                          </button>
                          {r.purpose === 'verify' && (
                            <p className="mt-0.5 text-xs text-slate-500">{t('customDomain.verifyHint')}</p>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {data.apexLike && (
                <p className="text-xs text-amber-700">{t('customDomain.apexHint')}</p>
              )}
              <p className="text-xs text-slate-500">
                {data.providerReady ? t('customDomain.waitHint') : t('customDomain.notReadyHint')}
              </p>
              {data.error && <p className="text-xs text-red-600">{data.error}</p>}
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            {data.status !== 'ACTIVE' && (
              <Button
                variant="outline"
                onClick={() => check.mutate()}
                disabled={check.isPending}
              >
                <RefreshCw className={`mr-1.5 h-4 w-4 ${check.isPending ? 'animate-spin' : ''}`} />
                {t('customDomain.checkNow')}
              </Button>
            )}
            <Button variant="outline" onClick={() => void disconnect()} disabled={remove.isPending}>
              <Trash2 className="mr-1.5 h-4 w-4" />
              {t('customDomain.remove')}
            </Button>
          </div>
        </div>
      )}
    </SettingsSection>
  );
}
