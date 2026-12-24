import { useTranslation } from 'react-i18next';
import QueryStateGate from '../../components/ui/QueryStateGate';
import { useGetHealthOverview } from './healthApi';
import { pillClass, formatAge } from './healthFormat';
import { PageTitle } from '../../components/layout/PageTitle';

/**
 * Tenant-wide health dashboard. One card per branch with the composite
 * score colour pill. The breakdown row exposes the three sub-signals so
 * ops can drill down: device-online%, last-fiscal-age, last-order-age.
 */
export default function HealthPage() {
  const { t } = useTranslation('common');
  const overviewQuery = useGetHealthOverview();
  const { data: branches = [] } = overviewQuery;

  return (
    <div className="space-y-4">
      <header>
        <PageTitle>{t('hummytummy.health.title')}</PageTitle>
        <p className="text-sm text-gray-600">{t('hummytummy.health.subtitle')}</p>
      </header>

      <QueryStateGate
        query={overviewQuery}
        loading={<div className="text-sm text-gray-500">{t('hummytummy.common.loading')}</div>}
        isEmpty={branches.length === 0}
        empty={
          <div className="rounded border border-dashed p-8 text-center text-sm text-gray-500">
            {t('hummytummy.health.empty')}
          </div>
        }
      >
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {branches.map((b) => (
            <article key={b.id} className="rounded-2xl bg-white shadow-card p-4">
              <div className="flex items-center justify-between">
                <h3 className="font-semibold">{b.name}</h3>
                <span className={pillClass(b.health.pill)}>
                  {t(`hummytummy.health.pill.${b.health.pill}`, { defaultValue: b.health.pill })}
                </span>
              </div>
              <div className="my-3 font-heading text-5xl font-extrabold leading-none tabular-nums">
                {b.health.score}
                <span className="text-base text-gray-500"> / 100</span>
              </div>
              <dl className="grid grid-cols-3 gap-2 text-xs text-gray-600">
                <div>
                  <dt>{t('hummytummy.health.devicesOnline')}</dt>
                  <dd className="font-medium text-gray-900">{b.health.breakdown.devicesOnlinePct}%</dd>
                </div>
                <div>
                  <dt>{t('hummytummy.health.fiscalAge')}</dt>
                  <dd className="font-medium text-gray-900">{formatAge(b.health.breakdown.fiscalAgeMinutes)}</dd>
                </div>
                <div>
                  <dt>{t('hummytummy.health.orderAge')}</dt>
                  <dd className="font-medium text-gray-900">{formatAge(b.health.breakdown.orderAgeMinutes)}</dd>
                </div>
              </dl>
            </article>
          ))}
        </div>
      </QueryStateGate>
    </div>
  );
}
