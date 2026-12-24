import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { CheckCircle2, Globe, Loader2, Search, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import { SettingsSection } from './SettingsSection';
import Button from '../ui/Button';
import { getApiErrorMessage } from '../../lib/api-error';
import { formatCents } from '../../features/licensing/licensingApi';
import {
  useRegisteredDomain,
  useReleaseDomain,
  useReserveDomain,
  useSearchDomains,
  type DomainSearchResult,
} from '../../features/customDomain/customDomainApi';

const STORE_HREF = '/admin/store?tab=catalog&focus=domain_registration';

/**
 * Settings > Marka: buy a domain through HummyTummy. Search and picking are
 * free; the yearly `domain_registration` add-on is paid in the store, and the
 * server registers + connects the picked domain once the money is in.
 */
export default function DomainPurchaseSettings() {
  const { t, i18n } = useTranslation('settings');
  const navigate = useNavigate();
  const { data, isLoading } = useRegisteredDomain();
  const search = useSearchDomains();
  const reserve = useReserveDomain();
  const release = useReleaseDomain();
  const [q, setQ] = useState('');
  const [results, setResults] = useState<DomainSearchResult[] | null>(null);

  const date = (iso: string | null) =>
    iso ? new Date(iso).toLocaleDateString(i18n.language) : '—';

  const runSearch = async () => {
    if (q.trim().length < 2) return;
    try {
      setResults(await search.mutateAsync(q.trim()));
    } catch (e) {
      setResults(null);
      toast.error(getApiErrorMessage(e, t('domainPurchase.failed')));
    }
  };

  const pick = async (domain: string) => {
    try {
      const v = await reserve.mutateAsync(domain);
      setResults(null);
      setQ('');
      // Not paid yet: straight to the store with the add-on ticked.
      if (!v.paid) navigate(STORE_HREF);
    } catch (e) {
      toast.error(getApiErrorMessage(e, t('domainPurchase.failed')));
    }
  };

  const price = data?.priceCents != null ? formatCents(data.priceCents) : null;
  const status = data?.status ?? 'NONE';
  const showSearch = status === 'NONE' || status === 'FAILED';

  return (
    <SettingsSection
      title={t('domainPurchase.title')}
      description={t('domainPurchase.description')}
      icon={<Globe className="w-4 h-4" />}
    >
      {isLoading || !data ? (
        <p className="py-4 text-center text-slate-500">{t('common:app.loading')}</p>
      ) : (
        <div className="space-y-4">
          {status === 'RESERVED' && (
            <div className="rounded-lg border border-blue-200 bg-blue-50 p-4 space-y-2">
              <p className="font-medium text-slate-900">
                {t('domainPurchase.reservedTitle', { domain: data.domain })}
              </p>
              <p className="text-sm text-slate-700">{t('domainPurchase.reservedBody')}</p>
              <div className="flex flex-wrap gap-2">
                {data.paid ? (
                  <Button onClick={() => void pick(data.domain!)} disabled={reserve.isPending}>
                    {t('domainPurchase.retry')}
                  </Button>
                ) : (
                  <Button onClick={() => navigate(STORE_HREF)}>
                    {t('domainPurchase.goPay')}
                    {price ? ` · ${t('domainPurchase.perYear', { price })}` : ''}
                  </Button>
                )}
                <Button
                  variant="outline"
                  onClick={() => release.mutate()}
                  disabled={release.isPending}
                >
                  {t('domainPurchase.change')}
                </Button>
              </div>
            </div>
          )}

          {status === 'REGISTERING' && (
            <div className="flex items-start gap-3 rounded-lg border border-amber-200 bg-amber-50 p-4">
              <Loader2 className="mt-0.5 h-5 w-5 animate-spin text-amber-700" />
              <div>
                <p className="font-medium text-slate-900">
                  {t('domainPurchase.registeringTitle', { domain: data.domain })}
                </p>
                <p className="text-sm text-slate-700">{t('domainPurchase.registeringBody')}</p>
              </div>
            </div>
          )}

          {status === 'REGISTERED' && (
            <div className="flex items-start gap-3 rounded-lg border border-emerald-200 bg-emerald-50 p-4">
              <CheckCircle2 className="mt-0.5 h-5 w-5 text-emerald-600" />
              <div className="space-y-1">
                <p className="font-medium text-slate-900">
                  {t('domainPurchase.registeredTitle', { domain: data.domain })}
                </p>
                <p className="text-sm text-slate-700">
                  {data.autoRenew
                    ? t('domainPurchase.registeredBody', { date: date(data.expiresAt) })
                    : t('domainPurchase.renewOff', { date: date(data.expiresAt) })}
                </p>
                {data.error && <p className="text-xs text-red-600">{data.error}</p>}
              </div>
            </div>
          )}

          {status === 'FAILED' && (
            <div className="rounded-lg border border-red-200 bg-red-50 p-4 space-y-2">
              <p className="font-medium text-slate-900">
                {t('domainPurchase.failedTitle', { domain: data.domain })}
              </p>
              {data.error && <p className="text-sm text-red-700">{data.error}</p>}
              <div className="flex flex-wrap gap-2">
                <Button onClick={() => void pick(data.domain!)} disabled={reserve.isPending}>
                  {t('domainPurchase.retry')}
                </Button>
                <Button variant="outline" onClick={() => release.mutate()} disabled={release.isPending}>
                  {t('domainPurchase.change')}
                </Button>
              </div>
            </div>
          )}

          {showSearch && !data.providerReady && (
            <p className="text-sm text-slate-600">{t('domainPurchase.notReady')}</p>
          )}

          {showSearch && data.providerReady && (
            <div className="space-y-3">
              {data.paid && status === 'NONE' && (
                <p className="rounded-md bg-emerald-50 p-3 text-sm text-emerald-800">
                  {t('domainPurchase.paidPick')}
                </p>
              )}
              <label className="block text-sm font-medium text-slate-700" htmlFor="domain-search-input">
                {t('domainPurchase.searchLabel')}
              </label>
              <div className="flex gap-2">
                <input
                  id="domain-search-input"
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && void runSearch()}
                  placeholder={t('domainPurchase.searchPlaceholder')}
                  autoCapitalize="none"
                  spellCheck={false}
                  className="flex-1 rounded-md border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500"
                />
                <Button onClick={() => void runSearch()} disabled={q.trim().length < 2 || search.isPending}>
                  <Search className="mr-1.5 h-4 w-4" />
                  {search.isPending ? t('domainPurchase.searching') : t('domainPurchase.search')}
                </Button>
              </div>

              {results && (
                <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                  {results.map((r) => (
                    <li key={r.domain} className="flex items-center justify-between gap-3 px-3 py-2">
                      <span className="flex items-center gap-2 font-mono text-sm">
                        {r.available ? (
                          <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                        ) : (
                          <XCircle className="h-4 w-4 text-slate-400" />
                        )}
                        <span className={r.available ? 'text-slate-900' : 'text-slate-400 line-through'}>
                          {r.domain}
                        </span>
                      </span>
                      {r.available ? (
                        <span className="flex items-center gap-3">
                          {price && (
                            <span className="text-sm text-slate-600">
                              {t('domainPurchase.perYear', { price })}
                            </span>
                          )}
                          <Button size="sm" onClick={() => void pick(r.domain)} disabled={reserve.isPending}>
                            {reserve.isPending ? t('domainPurchase.choosing') : t('domainPurchase.buy')}
                          </Button>
                        </span>
                      ) : (
                        <span className="text-xs text-slate-500">
                          {t(`domainPurchase.reason.${r.reason ?? 'unsupported'}`)}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              )}

              <p className="text-xs text-slate-500">
                {t('domainPurchase.tldNote', { tlds: data.tlds.map((x) => `.${x}`).join(', ') })}
              </p>
              <p className="text-xs text-slate-500">{t('domainPurchase.ownership')}</p>
            </div>
          )}
        </div>
      )}
    </SettingsSection>
  );
}
