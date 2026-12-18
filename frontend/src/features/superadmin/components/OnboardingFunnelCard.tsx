import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useOnboardingFunnel } from '../api/superAdminApi';

/**
 * Where new restaurants get stuck: sign-up → first item → menu ready (3+) →
 * tables → first order → first paid order → active in the last 7 days.
 * Plus the list of recent sign-ups with contact details, so someone can
 * call the ones who stopped halfway.
 */
export default function OnboardingFunnelCard() {
  const { t } = useTranslation('superadmin');
  const [days, setDays] = useState(60);
  const { data, isLoading } = useOnboardingFunnel(days);

  const label: Record<string, string> = {
    registered: t('funnel.registered', 'Signed up'),
    firstProduct: t('funnel.firstProduct', 'Added an item'),
    menuReady: t('funnel.menuReady', 'Menu ready (3+ items)'),
    tables: t('funnel.tables', 'Added tables'),
    firstOrder: t('funnel.firstOrder', 'First order'),
    firstPaid: t('funnel.firstPaid', 'First paid order'),
    activeLast7d: t('funnel.activeLast7d', 'Ordered in last 7 days'),
  };
  const top = data?.stages[0]?.count ?? 0;

  return (
    <div className="bg-white rounded-xl border border-zinc-200 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-medium text-zinc-900">{t('funnel.title', 'New restaurant activation')}</h3>
        <select
          value={days}
          onChange={(e) => setDays(Number(e.target.value))}
          className="rounded-md border border-zinc-200 px-2 py-1 text-xs text-zinc-700"
          aria-label={t('funnel.period', 'Period')}
        >
          {[7, 30, 60, 180, 365].map((d) => (
            <option key={d} value={d}>
              {t('funnel.lastDays', { count: d, defaultValue: 'Last {{count}} days' })}
            </option>
          ))}
        </select>
      </div>

      {isLoading || !data ? (
        <p className="mt-4 text-sm text-zinc-400">…</p>
      ) : top === 0 ? (
        <p className="mt-4 text-sm text-zinc-400">{t('funnel.empty', 'No sign-ups in this period.')}</p>
      ) : (
        <>
          <div className="mt-4 space-y-2">
            {data.stages.map((s) => {
              const pct = top ? Math.round((s.count / top) * 100) : 0;
              return (
                <div key={s.key} className="flex items-center gap-3 text-sm">
                  <span className="w-48 shrink-0 text-zinc-600">{label[s.key] ?? s.key}</span>
                  <div className="h-5 flex-1 overflow-hidden rounded bg-zinc-100">
                    <div className="h-full rounded bg-emerald-500" style={{ width: `${pct}%` }} />
                  </div>
                  <span className="w-20 shrink-0 text-right font-medium text-zinc-900">
                    {s.count} <span className="text-xs text-zinc-400">({pct}%)</span>
                  </span>
                </div>
              );
            })}
          </div>
          <p className="mt-3 text-xs text-zinc-500">
            {t('funnel.median', 'Median time from sign-up to first order')}:{' '}
            {data.medianMinutesToFirstOrder === null
              ? '—'
              : t('funnel.minutes', { count: data.medianMinutesToFirstOrder, defaultValue: '{{count}} min' })}
          </p>

          <div className="mt-5 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="text-zinc-500">
                <tr>
                  <th className="py-1 pr-3 font-medium">{t('funnel.colRestaurant', 'Restaurant')}</th>
                  <th className="py-1 pr-3 font-medium">{t('funnel.colContact', 'Contact')}</th>
                  <th className="py-1 pr-3 font-medium">{t('funnel.colItems', 'Items')}</th>
                  <th className="py-1 pr-3 font-medium">{t('funnel.colTables', 'Tables')}</th>
                  <th className="py-1 pr-3 font-medium">{t('funnel.colOrders', 'Orders')}</th>
                  <th className="py-1 font-medium">{t('funnel.colSignedUp', 'Signed up')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {data.rows.slice(0, 50).map((r) => (
                  <tr key={r.tenantId} className={r.orders === 0 ? 'bg-amber-50/50' : ''}>
                    <td className="py-1.5 pr-3">
                      <Link to={`/superadmin/tenants/${r.tenantId}`} className="text-zinc-900 hover:underline">
                        {r.name}
                      </Link>
                    </td>
                    <td className="py-1.5 pr-3 text-zinc-600">
                      {r.contact ? (
                        <>
                          {r.contact.name}
                          {r.contact.phone && (
                            <a href={`tel:${r.contact.phone}`} className="ml-1 text-emerald-700 hover:underline">
                              {r.contact.phone}
                            </a>
                          )}
                        </>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="py-1.5 pr-3">{r.products}</td>
                    <td className="py-1.5 pr-3">{r.tables}</td>
                    <td className="py-1.5 pr-3">{r.orders}</td>
                    <td className="py-1.5 text-zinc-500">{new Date(r.createdAt).toLocaleDateString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
