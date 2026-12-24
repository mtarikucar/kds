import { TrendingDown, TrendingUp } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useOrdersByHour } from '../../api/enhancedReportsApi';
import HourBars from '../../components/reports/HourBars';
import { useFormatCurrency } from '../../hooks/useFormatCurrency';
import { useFormatNumber } from '../../hooks/useFormatNumber';
import { metricTrend, useSalesComparison, useSalesReport } from '../reports/reportsApi';
import { todayRange } from './lib';

/** The day in one look: how much, against yesterday, and at what hours. */
export default function TodaySalesCard({ branchId }: { branchId?: string }) {
  const { t } = useTranslation('common');
  const formatCurrency = useFormatCurrency();
  const { formatPercent } = useFormatNumber();
  const range = { ...todayRange(), branchId };
  const { data: sales } = useSalesReport(range);
  const { data: comparison } = useSalesComparison(range);
  const { data: hours } = useOrdersByHour(range.endDate);
  if (!sales) return null;

  const trend = metricTrend(comparison, 'totalSales');
  const Arrow = trend?.isPositive ? TrendingUp : TrendingDown;
  return (
    <section className="card-3d px-5 py-4 max-sm:px-4 max-sm:py-3">
      <h2 className="font-sans text-sm font-semibold text-slate-700">{t('dashboard.todaysSales')}</h2>
      <p className="whitespace-nowrap font-heading text-[2.6rem] font-extrabold leading-none tracking-tight tabular-nums text-slate-900 max-sm:text-3xl">
        {formatCurrency(sales.totalSales)}
      </p>
      {trend && (
        <p className={`mt-1.5 flex items-center gap-1.5 text-sm font-semibold ${trend.isPositive ? 'text-emerald-700' : 'text-red-700'}`}>
          <Arrow className="h-4 w-4" aria-hidden />
          {t(trend.isPositive ? 'dashboard.moreThanYesterday' : 'dashboard.lessThanYesterday', {
            value: formatPercent(trend.value / 100),
          })}
        </p>
      )}
      {hours && (
        <HourBars hours={hours.hourlyData} className="mt-4 h-24 max-sm:hidden [@media(max-height:760px)]:hidden" />
      )}
    </section>
  );
}
