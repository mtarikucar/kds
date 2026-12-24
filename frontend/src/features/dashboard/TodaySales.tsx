import { useTranslation } from 'react-i18next';
import { useFormatCurrency } from '../../hooks/useFormatCurrency';
import { useFormatNumber } from '../../hooks/useFormatNumber';
import { metricTrend, useSalesComparison, useSalesReport } from '../reports/reportsApi';
import { todayRange } from './lib';

/** The day in one figure: how much, and against yesterday. It takes the colour of what it stands on. */
export default function TodaySales({ branchId }: { branchId?: string }) {
  const { t } = useTranslation('common');
  const formatCurrency = useFormatCurrency();
  const { formatPercent } = useFormatNumber();
  const range = { ...todayRange(), branchId };
  const { data: sales } = useSalesReport(range);
  const { data: comparison } = useSalesComparison(range);
  if (!sales) return null;

  const trend = metricTrend(comparison, 'totalSales');
  return (
    <section>
      <h2 className="text-sm font-normal opacity-75">{t('dashboard.todaysSales')}</h2>
      <p className="whitespace-nowrap text-[1.7rem] font-semibold leading-tight tabular-nums">{formatCurrency(sales.totalSales)}</p>
      {trend && (
        <p className="text-sm opacity-75">
          {t(trend.isPositive ? 'dashboard.moreThanYesterday' : 'dashboard.lessThanYesterday', {
            value: formatPercent(trend.value / 100),
          })}
        </p>
      )}
    </section>
  );
}
