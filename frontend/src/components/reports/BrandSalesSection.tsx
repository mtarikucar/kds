import { useTranslation } from 'react-i18next';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/Card';
import Spinner from '../ui/Spinner';
import { useFormatCurrency } from '../../hooks/useFormatCurrency';
import { useBrandSales, useVirtualBrands } from '../../features/virtualBrands/virtualBrandsApi';

interface Props {
  dateRange: { startDate: string; endDate: string; branchId?: string };
}

/** Paid sales per virtual brand. Hidden for businesses with no brands. */
export default function BrandSalesSection({ dateRange }: Props) {
  const { t } = useTranslation('reports');
  const formatCurrency = useFormatCurrency();
  const { data: brands = [] } = useVirtualBrands();
  const { data: rows, isLoading } = useBrandSales(dateRange, brands.length > 0);
  if (brands.length === 0) return null;

  return (
    <Card className="mt-4 md:mt-6">
      <CardHeader>
        <CardTitle>{t('reports.brandSales.title')}</CardTitle>
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <Spinner />
        ) : !rows?.length ? (
          <p className="py-4 text-sm text-slate-500">{t('reports.brandSales.empty')}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b">
                  <th className="text-left py-3 px-4">{t('reports.brandSales.brand')}</th>
                  <th className="text-right py-3 px-4">{t('reports.brandSales.orders')}</th>
                  <th className="text-right py-3 px-4">{t('reports.quantitySold')}</th>
                  <th className="text-right py-3 px-4">{t('reports.revenue')}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.brandId ?? 'main'} className="border-b">
                    <td className="py-3 px-4 font-medium">
                      <span className="inline-flex items-center gap-2">
                        <span
                          className="h-2.5 w-2.5 rounded-full"
                          style={{ backgroundColor: r.color ?? '#94a3b8' }}
                        />
                        {r.name ?? t('reports.brandSales.mainBrand')}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right">{r.orderCount}</td>
                    <td className="py-3 px-4 text-right">{r.quantity}</td>
                    <td className="py-3 px-4 text-right font-semibold text-green-600">
                      {formatCurrency(r.revenue)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="mt-2 text-xs text-slate-500">{t('reports.brandSales.note')}</p>
      </CardContent>
    </Card>
  );
}
