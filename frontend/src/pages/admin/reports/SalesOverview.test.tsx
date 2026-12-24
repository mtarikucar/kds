import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import SalesOverview from './SalesOverview';

const report = vi.hoisted(() => ({ current: { data: undefined as unknown, isLoading: true } }));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'tr' } }),
}));
vi.mock('../../../components/reports/BrandSalesSection', () => ({ default: () => null }));
vi.mock('../../../hooks/useFormatCurrency', () => ({ useFormatCurrency: () => (n: number) => `₺${n}` }));
vi.mock('../../../hooks/useFormatDate', () => ({ useFormatDate: () => ({ formatDate: (d: string) => d }) }));
vi.mock('../../../hooks/useFormatNumber', () => ({ useFormatNumber: () => ({ formatPercent: (n: number) => `%${n}` }) }));
vi.mock('../../../features/reports/reportsApi', () => ({
  downloadSalesCsv: vi.fn(),
  metricTrend: () => undefined,
  useSalesComparison: () => ({ data: undefined }),
  useSalesReport: () => report.current,
  useTopProducts: () => ({ data: [], isLoading: false }),
}));

const dateRange = { startDate: '2026-12-18', endDate: '2026-12-24' };

describe('SalesOverview', () => {
  it('goes from loading to the figures on the same mount', () => {
    const { rerender } = render(<SalesOverview dateRange={dateRange} />);
    report.current = {
      isLoading: false,
      data: { totalSales: 500, totalOrders: 4, averageOrderValue: 125, totalDiscount: 0, dailySales: [], paymentMethodBreakdown: [] },
    };
    rerender(<SalesOverview dateRange={dateRange} />);
    expect(screen.getByText('₺500')).toBeInTheDocument();
  });
});
