import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Download, TrendingDown, TrendingUp } from 'lucide-react';
import { toast } from 'sonner';
import room from '../../../assets/room.webp';
import Bars from '../../../components/reports/Bars';
import BrandSalesSection from '../../../components/reports/BrandSalesSection';
import Button from '../../../components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '../../../components/ui/Card';
import ProductPicture from '../../../components/ui/ProductPicture';
import Spinner from '../../../components/ui/Spinner';
import {
  downloadSalesCsv,
  metricTrend,
  useSalesComparison,
  useSalesReport,
  useTopProducts,
} from '../../../features/reports/reportsApi';
import { useFormatCurrency } from '../../../hooks/useFormatCurrency';
import { useFormatDate } from '../../../hooks/useFormatDate';
import { useFormatNumber } from '../../../hooks/useFormatNumber';
import { paymentMethodLabel } from '../../../lib/mealCards';

interface Props {
  dateRange: { startDate: string; endDate: string; branchId?: string };
}

/** Told apart without orange, which marks the best day and the next step. */
const SHARES = ['bg-blue-600', 'bg-amber-300', 'bg-pink-600', 'bg-emerald-500', 'bg-slate-400'];

type Trend = ReturnType<typeof metricTrend>;

/** What came in: the sum, day by day, how it was paid and what sold. */
export default function SalesOverview({ dateRange }: Props) {
  const { t } = useTranslation(['reports', 'pos']);
  const formatCurrency = useFormatCurrency();
  const { formatDate } = useFormatDate();
  const { formatPercent } = useFormatNumber();
  const { data: report, isLoading } = useSalesReport(dateRange);
  const { data: products, isLoading: productsLoading } = useTopProducts(dateRange);
  // While loading (or on failure) the numbers stand without a trend: they must
  // never wait for the comparison.
  const { data: comparison } = useSalesComparison(dateRange);
  const [picked, setPicked] = useState<string>();
  const [downloading, setDownloading] = useState(false);

  if (isLoading) return <Spinner />;

  const total = report?.totalSales ?? 0;
  const days = [...(report?.dailySales ?? [])].sort((a, b) => a.date.localeCompare(b.date));
  const day = days.find((d) => d.date === picked);
  const payments = [...(report?.paymentMethodBreakdown ?? [])].sort((a, b) => b.total - a.total);
  const share = (amount: number) => (total ? (amount / total) * 100 : 0);

  const downloadCsv = async () => {
    setDownloading(true);
    try {
      await downloadSalesCsv(dateRange);
    } catch {
      toast.error(t('reports.csvDownloadError'));
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="grid grid-cols-1 items-stretch gap-4 lg:grid-cols-3">
      <section className="relative isolate flex min-h-56 flex-col overflow-hidden rounded-3xl bg-gradient-to-br from-[#4a2340] to-slate-900 p-6 text-white shadow-card">
        <img src={room} alt="" className="absolute -bottom-6 -end-20 -z-10 w-96 max-w-none opacity-30" />
        <h2 className="font-sans text-base font-semibold text-white">{t('reports.totalSales')}</h2>
        <p className="mt-1 whitespace-nowrap font-heading text-5xl font-extrabold leading-none tracking-tight tabular-nums lg:text-[2.75rem] xl:text-5xl">
          {formatCurrency(total)}
        </p>
        <TrendLine trend={metricTrend(comparison, 'totalSales')} className="mt-3 text-base text-white" label={t('reports.vsPreviousPeriod')} />
        <dl className="mt-auto flex flex-wrap gap-x-8 gap-y-3 pt-8">
          <Fact name={t('reports.totalOrders')} value={report?.totalOrders ?? 0} trend={metricTrend(comparison, 'totalOrders')} />
          <Fact name={t('reports.averageOrderValue')} value={formatCurrency(report?.averageOrderValue ?? 0)} trend={metricTrend(comparison, 'averageOrderValue')} />
          <Fact name={t('reports.totalDiscounts')} value={formatCurrency(report?.totalDiscount ?? 0)} />
        </dl>
      </section>

      <Card className="flex flex-col lg:col-span-2">
        <CardHeader className="flex flex-row items-center justify-between gap-3">
          <div>
            <CardTitle>{t('reports.dailyBreakdown')}</CardTitle>
            {day && (
              <p className="mt-0.5 text-sm text-slate-700" aria-live="polite">
                {formatDate(day.date, 'PP')}: <strong>{formatCurrency(day.sales)}</strong>, {day.orders} {t('reports.orders')}
              </p>
            )}
          </div>
          {/* Exactly these days, for the accountant (GET /reports/sales.csv). */}
          <Button type="button" variant="secondary" size="sm" onClick={downloadCsv} disabled={downloading} className="shrink-0 gap-1.5">
            <Download className="h-4 w-4" />
            {downloading ? t('reports.downloading') : t('reports.downloadCsv')}
          </Button>
        </CardHeader>
        <CardContent className="flex flex-1 flex-col">
          {days.length > 0 ? (
            <Bars
              className="min-h-44 flex-1"
              picked={picked}
              onPick={(key) => setPicked((cur) => (cur === key ? undefined : key))}
              bars={days.map((d) => ({
                key: d.date,
                value: d.sales,
                label: formatDate(d.date, 'd MMM'),
                title: `${formatDate(d.date, 'PP')}: ${formatCurrency(d.sales)}`,
                amount: formatCurrency(d.sales),
              }))}
            />
          ) : (
            <p className="py-8 text-center text-slate-600">{t('reports.noData')}</p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t('reports.salesByPaymentMethod')}</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="mb-4 flex h-5 gap-1 overflow-hidden rounded-full" aria-hidden>
            {payments.map((m, i) => (
              <span key={m.method} className={SHARES[Math.min(i, SHARES.length - 1)]} style={{ width: `${share(m.total)}%` }} />
            ))}
          </div>
          <ul className="space-y-3">
            {payments.map((m, i) => (
              <li key={m.method} className="flex items-center gap-3">
                <span className={`h-3 w-3 shrink-0 rounded-full ${SHARES[Math.min(i, SHARES.length - 1)]}`} aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold text-slate-900">{paymentMethodLabel(m.method, t)}</span>
                  <span className="text-sm text-slate-600">
                    {m.count} {t('reports.transactions')}
                  </span>
                </span>
                <span className="text-end tabular-nums">
                  <span className="block font-semibold text-slate-900">{formatCurrency(m.total)}</span>
                  <span className="text-sm text-slate-600">{formatPercent(m.total / (total || 1))}</span>
                </span>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>

      <Card className="lg:col-span-2">
        <CardHeader>
          <CardTitle>{t('reports.topSellingProducts')}</CardTitle>
        </CardHeader>
        <CardContent>
          {productsLoading ? (
            <Spinner />
          ) : (
            <table className="table-plain -mx-3 w-[calc(100%+1.5rem)] max-sm:[&_td]:px-2 max-sm:[&_th]:px-2">
              <thead>
                <tr>
                  <th>{t('reports.product')}</th>
                  <th className="!text-end">{t('reports.quantitySold')}</th>
                  <th className="!text-end">{t('reports.revenue')}</th>
                </tr>
              </thead>
              <tbody>
                {products?.map((product) => (
                  <tr key={product.productId}>
                    <td className="!py-1.5">
                      <span className="flex items-center gap-3">
                        <ProductPicture name={product.productName} className="h-11 w-14 bg-transparent" />
                        <span className="min-w-0">
                          <span className="block font-semibold text-slate-900">{product.productName}</span>
                          <span className="block text-sm text-slate-600">{product.categoryName}</span>
                        </span>
                      </span>
                    </td>
                    <td className="text-end tabular-nums text-slate-800">{product.quantitySold}</td>
                    <td className="whitespace-nowrap text-end font-semibold tabular-nums text-slate-900">{formatCurrency(product.revenue)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>

      <div className="empty:hidden lg:col-span-3">
        <BrandSalesSection dateRange={dateRange} />
      </div>
    </div>
  );
}

function TrendLine({ trend, label, className = '' }: { trend: Trend; label?: string; className?: string }) {
  const { formatPercent } = useFormatNumber();
  if (!trend) return null;
  const Arrow = trend.isPositive ? TrendingUp : TrendingDown;
  return (
    <p className={`flex items-center gap-1.5 font-medium ${className}`}>
      <Arrow className="h-4 w-4 shrink-0" aria-hidden />
      {formatPercent(trend.value / 100)} {label}
    </p>
  );
}

function Fact({ name, value, trend }: { name: string; value: string | number; trend?: Trend }) {
  return (
    <div>
      <dt className="text-sm text-white/80">{name}</dt>
      <dd className="font-heading text-2xl font-extrabold leading-tight tabular-nums">{value}</dd>
      {trend && <TrendLine trend={trend} className="text-sm text-white/80" />}
    </div>
  );
}
