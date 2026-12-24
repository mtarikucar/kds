import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Check, ChevronRight, Lock } from 'lucide-react';
import Button from '../../components/ui/Button';
import { useEntitlements } from '../../contexts/SubscriptionContext';
import { useFormatCurrency } from '../../hooks/useFormatCurrency';
import GrowthMove, { ICONS, useGrowthNote } from './GrowthMove';
import { GOALS, type GrowthItem } from './growthItems';
import type { GrowthSignals } from './growthApi';
import { useGrowth } from './useGrowth';
import { PageTitle } from '../../components/layout/PageTitle';

/**
 * "Grow your business": what would bring this restaurant more sales, picked
 * from its own numbers, each opening the screen where it is done.
 */
export default function GrowPage() {
  const { t } = useTranslation(['grow', 'common']);
  const { signals, items, next, isError, refetch } = useGrowth();

  return (
    <div className="max-w-5xl space-y-7">
      <header>
        <PageTitle>{t('grow:title')}</PageTitle>
        <p className="mt-1 max-w-2xl text-sm text-slate-600">{t('grow:intro')}</p>
      </header>

      {isError && (
        <div className="flex flex-col items-center gap-3 rounded-2xl bg-white shadow-card p-8 text-center">
          <p className="text-sm text-slate-600">{t('grow:failed')}</p>
          <Button variant="secondary" onClick={() => refetch()}>
            {t('grow:retry')}
          </Button>
        </div>
      )}
      {!signals && !isError && (
        <div className="grid gap-3 md:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-48 animate-pulse rounded-2xl bg-slate-100" />
          ))}
        </div>
      )}

      {signals && (
        <>
          {signals.sales.orders > 0 && <Numbers signals={signals} />}

          {next.length > 0 && (
            <section>
              <h2 className="mb-3 text-lg font-semibold text-slate-900">{t('grow:next')}</h2>
              <div className="grid gap-3 md:grid-cols-3">
                {next.map((item) => (
                  <GrowthMove key={item.id} item={item} />
                ))}
              </div>
            </section>
          )}

          {GOALS.map((goal) => (
            <section key={goal}>
              <h2 className="text-lg font-semibold text-slate-900">{t(`grow:goals.${goal}.title`)}</h2>
              <p className="mt-0.5 text-sm text-slate-600">{t(`grow:goals.${goal}.text`)}</p>
              <ul className="mt-3 divide-y divide-slate-100 overflow-hidden rounded-2xl bg-white shadow-card">
                {items
                  .filter((i) => i.goal === goal)
                  .map((item) => (
                    <Row key={item.id} item={item} />
                  ))}
              </ul>
            </section>
          ))}
        </>
      )}
    </div>
  );
}

function Numbers({ signals: s }: { signals: GrowthSignals }) {
  const { t } = useTranslation('grow');
  const money = useFormatCurrency();
  const facts = [
    { key: 'sales', value: money(s.sales.total) },
    { key: 'orders', value: s.sales.orders },
    { key: 'average', value: money(s.sales.averageOrder) },
    { key: 'returning', value: s.customers.returning },
  ];
  return (
    <section>
      <h2 className="text-sm font-medium text-slate-600">{t('numbers.title', { days: s.days })}</h2>
      <dl className="mt-2 grid grid-cols-2 gap-x-6 gap-y-4 rounded-2xl bg-white shadow-card p-4 sm:p-5 lg:grid-cols-4">
        {facts.map((f) => (
          <div key={f.key} className="flex min-w-0 flex-col-reverse">
            <dt className="text-xs text-slate-500">{t(`numbers.${f.key}`)}</dt>
            <dd className="truncate font-heading text-2xl font-extrabold sm:text-3xl leading-tight tabular-nums text-slate-900">{f.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function Row({ item }: { item: GrowthItem }) {
  const { t } = useTranslation('grow');
  const { offerFor } = useEntitlements();
  const note = useGrowthNote()(item);
  const Icon = ICONS[item.id];
  const offer = item.needs ? offerFor(item.needs) : null;
  const to = item.needs ? `/admin/store?tab=catalog${offer ? `&focus=${offer.code}` : ''}` : item.to;
  return (
    <li>
      <Link to={to} className="group flex items-start gap-3 px-4 py-3.5 transition-colors hover:bg-slate-50 sm:items-center">
        <Icon className="mt-0.5 h-5 w-5 shrink-0 text-slate-400 sm:mt-0" aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-medium text-slate-900">
            {t(`items.${item.id}.title`)}
            {item.on && (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700">
                <Check className="h-3 w-3" aria-hidden />
                {t('on')}
              </span>
            )}
            {item.needs && (
              <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
                <Lock className="h-3 w-3" aria-hidden />
                {offer ? t('needs', { name: offer.name }) : t('needsPackage')}
              </span>
            )}
          </span>
          <span className="mt-0.5 block text-sm text-slate-600">{note ?? t(`items.${item.id}.why`)}</span>
          <span className="mt-1.5 block text-sm font-medium text-primary-700 sm:hidden">
            {item.needs ? t('seePackage') : item.on ? t('open') : t(`items.${item.id}.act`)}
          </span>
        </span>
        <span className="hidden shrink-0 items-center gap-1 text-sm font-medium text-primary-700 group-hover:underline sm:inline-flex">
          {item.needs ? t('seePackage') : item.on ? t('open') : t(`items.${item.id}.act`)}
          <ChevronRight className="h-4 w-4 rtl:rotate-180" aria-hidden />
        </span>
      </Link>
    </li>
  );
}
