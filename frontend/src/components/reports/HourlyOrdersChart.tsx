import { useTranslation } from 'react-i18next';
import { Card, CardHeader, CardTitle, CardContent } from '../ui/Card';
import Spinner from '../ui/Spinner';
import { ErrorState } from '../ui/ErrorState';
import { useOrdersByHour, HourlyData } from '../../api/enhancedReportsApi';
import HourBars from './HourBars';
import { useFormatCurrency } from '../../hooks/useFormatCurrency';
import { useDateTimeFormat } from '../../hooks/useLocale';

interface HourlyOrdersChartProps {
  date?: string;
}

const HourlyOrdersChart = ({ date }: HourlyOrdersChartProps) => {
  const { t } = useTranslation('reports');
  const formatCurrency = useFormatCurrency();
  // Locale-aware hour labels ("9 AM" in en, "09" in tr) instead of
  // hardcoded English AM/PM strings.
  const hourFormatter = useDateTimeFormat({ hour: 'numeric' });
  const { data, isLoading, error, refetch } = useOrdersByHour(date);

  if (isLoading) {
    return (
      <Card>
        <CardContent className="pt-6 flex justify-center">
          <Spinner />
        </CardContent>
      </Card>
    );
  }

  // A failed request gets an honest error + retry; only a clean-but-empty
  // response falls through to the "no data" card.
  if (error) {
    return (
      <Card>
        <ErrorState error={error} onRetry={() => refetch()} />
      </Card>
    );
  }

  if (!data) {
    return (
      <Card>
        <CardContent className="pt-6">
          <p className="text-center text-slate-500">{t('reports.noData')}</p>
        </CardContent>
      </Card>
    );
  }

  const formatHour = (hour: number): string =>
    hourFormatter.format(new Date(2000, 0, 1, hour));

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('reports.hourlyBreakdown')}</CardTitle>
      </CardHeader>
      <CardContent>
        <HourBars hours={data.hourlyData} amounts className="mb-8 h-56" />
        <div className="space-y-1">
          {data.hourlyData.filter((h: HourlyData) => h.orderCount > 0).map((hourData: HourlyData) => (
            <div
              key={hourData.hour}
              className="flex items-center gap-3 p-2 rounded hover:bg-slate-50"
            >
              <div className="w-16 text-sm text-slate-600 font-medium">
                {formatHour(hourData.hour)}
              </div>
              <div className="flex-1 text-sm text-slate-700">{t('reports.ordersCount', { count: hourData.orderCount })}</div>
              <div className="w-24 text-right text-sm font-semibold text-slate-900">
                {formatCurrency(hourData.totalSales)}
              </div>
            </div>
          ))}
        </div>

        {/* Summary */}
        <div className="mt-4 pt-4 border-t flex justify-between text-sm">
          <div>
            <span className="text-slate-600">{t('reports.totalOrders')}: </span>
            <span className="font-bold">
              {data.hourlyData.reduce((sum: number, h: HourlyData) => sum + h.orderCount, 0)}
            </span>
          </div>
          <div>
            <span className="text-slate-600">{t('reports.totalSales')}: </span>
            <span className="font-bold text-slate-900">
              {formatCurrency(
                data.hourlyData.reduce((sum: number, h: HourlyData) => sum + h.totalSales, 0)
              )}
            </span>
          </div>
        </div>
      </CardContent>
    </Card>
  );
};

export default HourlyOrdersChart;
