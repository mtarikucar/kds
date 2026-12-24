import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { format, subDays } from 'date-fns';
import SalesOverview from './reports/SalesOverview';
import FinanceTab from './reports/FinanceTab';
import {
  BudgetTab,
  ConsolidatedTab,
  ForecastTab,
} from './reports/AccountingReportsTabs';
import { useListBranches } from '../../features/branches/branchesApi';
import { useSubscription } from '../../contexts/SubscriptionContext';
import { cn } from '../../lib/utils';
import HourlyOrdersChart from '../../components/reports/HourlyOrdersChart';
import CustomerAnalyticsSection from '../../components/reports/CustomerAnalyticsSection';
import InventorySection from '../../components/reports/InventorySection';
import StaffPerformanceSection from '../../components/reports/StaffPerformanceSection';
import {
  TrendingUp,
  BarChart3,
  Wallet,
  Clock,
  Users,
  Package,
  UserCog,
  PiggyBank,
  Building2,
  LayoutGrid,
  CalendarDays,
} from 'lucide-react';
import { PageTitle } from '../../components/layout/PageTitle';

interface DateRangeForm {
  startDate: string;
  endDate: string;
}

type TabType = 'sales' | 'finance' | 'budget' | 'consolidated' | 'forecast' | 'hourly' | 'customers' | 'inventory' | 'staff';

// Faz 5a: 9 sekme üç temaya gruplanır (Satış / Finans & Bütçe / Operasyon) —
// tema pill'leri sekme şeridinin üstünde, StockPage/FinancePage'deki grup
// anahtarıyla aynı desen. Tema DEĞİŞTİRME state'i (activeTab'tan ayrı) o
// temanın ilk görünür sekmesine geçer.
type Theme = 'sales' | 'financeBudget' | 'operation';
const THEME_TABS: Record<Theme, TabType[]> = {
  sales: ['sales', 'forecast', 'hourly'],
  financeBudget: ['finance', 'budget', 'consolidated'],
  operation: ['customers', 'inventory', 'staff'],
};

/** The reports that follow the chosen days. */
const DATED: TabType[] = ['sales', 'finance', 'hourly', 'customers', 'staff'];
const PRESETS = [1, 7, 30];
const daysBack = (n: number) => format(subDays(new Date(), n), 'yyyy-MM-dd');

const ReportsPage = ({ embedded = false }: { embedded?: boolean }) => {
  const { t } = useTranslation(['reports', 'pos']);
  const today = format(new Date(), 'yyyy-MM-dd');
  const lastWeek = daysBack(6);

  const [activeTab, setActiveTab] = useState<TabType>('sales');
  const [ownDates, setOwnDates] = useState(false);
  const [theme, setTheme] = useState<Theme>('sales');
  // dateRange carries branchId too — undefined means "all branches" which
  // matches the backend's tenant-wide default.
  const [dateRange, setDateRange] = useState<{ startDate: string; endDate: string; branchId?: string }>({
    startDate: lastWeek,
    endDate: today,
  });

  const { register, handleSubmit, reset } = useForm<DateRangeForm>({
    defaultValues: {
      startDate: lastWeek,
      endDate: today,
    },
  });

  const onSubmit = (data: DateRangeForm) => {
    setDateRange((prev) => ({ ...prev, ...data }));
  };

  // v2.8.91: inventory + staff tabs are feature-gated server-side (the
  // /reports/* endpoints carry @RequiresFeature(INVENTORY_TRACKING) or
  // PERSONNEL_MANAGEMENT). Pre-v2.8.91 the tabs rendered for every
  // tenant and clicking returned 403 with no warning. Now we hide the
  // tab when the matching feature isn't granted. Sales/Hourly/Customers
  // remain because they use advancedReports which gates the whole page.
  const { hasFeature } = useSubscription();
  const allTabs = [
    { id: 'sales' as TabType, label: t('reports.sales'), icon: BarChart3, gate: undefined as keyof import('../../types').PlanFeatures | undefined },
    { id: 'finance' as TabType, label: t('reports.finance', 'Finans (Kâr-Zarar)'), icon: Wallet, gate: undefined },
    { id: 'budget' as TabType, label: t('reports.budget', 'Bütçe Karşılaştırması'), icon: PiggyBank, gate: undefined },
    { id: 'consolidated' as TabType, label: t('reports.consolidated', 'Tüm Şubeler Kâr-Zarar'), icon: Building2, gate: undefined },
    { id: 'forecast' as TabType, label: t('reports.forecast', 'Satış Tahmini'), icon: TrendingUp, gate: undefined },
    { id: 'hourly' as TabType, label: t('reports.hourlyBreakdown'), icon: Clock, gate: undefined },
    { id: 'customers' as TabType, label: t('customerAnalytics.title'), icon: Users, gate: undefined },
    { id: 'inventory' as TabType, label: t('inventoryReport.title'), icon: Package, gate: 'inventoryTracking' as const },
    { id: 'staff' as TabType, label: t('staffPerformance.title'), icon: UserCog, gate: 'personnelManagement' as const },
  ];
  const tabs = allTabs.filter((t) => !t.gate || hasFeature(t.gate));

  // Tema filtresi: mevcut feature-filtreli `tabs`ın üstüne uygulanır. Boş
  // temaların pill'i gizlenir (`themes`); tema değişince o temanın `tabs`
  // sırasındaki ilk görünür sekmesine geçilir.
  const themeTabs = tabs.filter((tb) => THEME_TABS[theme].includes(tb.id));
  const switchTheme = (th: Theme) => {
    setTheme(th);
    const first = tabs.find((tb) => THEME_TABS[th].includes(tb.id));
    if (first) setActiveTab(first.id);
  };
  const themes = (['sales', 'financeBudget', 'operation'] as Theme[]).filter((th) =>
    tabs.some((tb) => THEME_TABS[th].includes(tb.id)),
  );
  const themeMeta: Record<Theme, { label: string; icon: typeof BarChart3 }> = {
    sales: { label: t('reports.themes.sales', 'Satış'), icon: BarChart3 },
    financeBudget: { label: t('reports.themes.financeBudget', 'Finans & Bütçe'), icon: Wallet },
    operation: { label: t('reports.themes.operation', 'Operasyon'), icon: LayoutGrid },
  };

  return (
    <div>
      {!embedded && <PageTitle>{t('reports.title')}</PageTitle>}

      <div className="mb-5 flex flex-wrap items-center gap-x-6 gap-y-3">
        <div className="tab-strip">
          {themes.map((th) => {
            const { label, icon: Icon } = themeMeta[th];
            return (
              <button key={th} type="button" onClick={() => switchTheme(th)} className={cn('tab', theme === th && 'tab-on')}>
                <Icon className="h-4 w-4" />
                {label}
              </button>
            );
          })}
        </div>

        {themeTabs.length > 1 && (
          <nav className="scrollbar-hide flex max-w-full gap-1 overflow-x-auto" aria-label="Report tabs">
            {themeTabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                aria-current={activeTab === tab.id ? 'page' : undefined}
                className={cn(
                  'min-h-10 shrink-0 whitespace-nowrap rounded-full px-3 text-sm',
                  activeTab === tab.id ? 'font-bold text-slate-900 underline decoration-primary-600 decoration-[3px] underline-offset-8' : 'font-medium text-slate-700 hover:text-slate-900',
                )}
              >
                {tab.label}
              </button>
            ))}
          </nav>
        )}

        {DATED.includes(activeTab) && (
          <form onSubmit={handleSubmit(onSubmit)} className="ms-auto flex flex-wrap items-center gap-2 max-sm:w-full">
            {PRESETS.map((days) => {
              const start = daysBack(days - 1);
              const on = dateRange.endDate === today && dateRange.startDate === start;
              return (
                <button
                  key={days}
                  type="button"
                  aria-pressed={on}
                  onClick={() => {
                    reset({ startDate: start, endDate: today });
                    onSubmit({ startDate: start, endDate: today });
                  }}
                  className={cn('min-h-11 whitespace-nowrap rounded-full px-3 text-sm font-semibold max-sm:flex-auto', on ? 'bg-slate-900 text-white' : 'bg-white/60 text-slate-800 hover:bg-white')}
                >
                  {days === 1 ? t('reports.today') : t('reports.lastDays', { count: days })}
                </button>
              );
            })}
            <button
              type="button"
              aria-expanded={ownDates}
              aria-label={t('reports.dateRange')}
              onClick={() => setOwnDates((o) => !o)}
              className="grid h-11 w-11 place-items-center rounded-full bg-white/60 text-slate-800 sm:hidden"
            >
              <CalendarDays className="h-5 w-5" aria-hidden />
            </button>
            <span className={cn('flex min-h-11 items-center gap-1 rounded-full bg-white px-3 shadow-card max-sm:w-full', !ownDates && 'max-sm:hidden')}>
              <input type="date" aria-label={t('reports.from')} className="min-w-0 flex-1 border-0 bg-transparent p-1 text-sm" {...register('startDate')} />
              <span aria-hidden>–</span>
              <input type="date" aria-label={t('reports.to')} className="min-w-0 flex-1 border-0 bg-transparent p-1 text-sm" {...register('endDate')} />
              <button type="submit" className="ms-1 min-h-9 shrink-0 rounded-full bg-slate-100 px-3 text-sm font-semibold text-slate-900 hover:bg-slate-200">
                {t('common:buttons.apply')}
              </button>
            </span>
            <BranchFilter value={dateRange.branchId} onChange={(branchId) => setDateRange((d) => ({ ...d, branchId }))} />
          </form>
        )}
      </div>

      {/* Tab Content */}
      {activeTab === 'sales' && <SalesOverview dateRange={dateRange} />}
      {activeTab === 'finance' && <FinanceTab dateRange={dateRange} />}
      {activeTab === 'budget' && <BudgetTab />}
      {activeTab === 'consolidated' && <ConsolidatedTab />}
      {activeTab === 'forecast' && <ForecastTab />}

      {activeTab === 'hourly' && (
        <HourlyOrdersChart date={dateRange.endDate} />
      )}

      {activeTab === 'customers' && (
        <CustomerAnalyticsSection
          startDate={dateRange.startDate}
          endDate={dateRange.endDate}
        />
      )}

      {activeTab === 'inventory' && (
        <InventorySection />
      )}

      {activeTab === 'staff' && (
        <StaffPerformanceSection
          startDate={dateRange.startDate}
          endDate={dateRange.endDate}
        />
      )}
    </div>
  );
};

/**
 * Branch filter dropdown used inline by the date-range form. Inline so it
 * lives next to the date pickers — operators expect to refine "this date
 * range" and "this branch" in the same gesture. Renders only when the
 * tenant has more than one branch; single-branch tenants see nothing and
 * the request stays tenant-wide.
 */
function BranchFilter({ value, onChange }: { value?: string; onChange: (v?: string) => void }) {
  const { t } = useTranslation('common');
  const { data: branches = [] } = useListBranches();
  if (branches.length <= 1) return null;
  return (
      <select
        aria-label={t('hummytummy.reportsBranchFilter.label')}
        className="min-h-11 rounded-full border-0 bg-white py-0 pe-9 ps-4 text-sm font-semibold shadow-card max-sm:w-full"
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value || undefined)}
      >
        <option value="">{t('hummytummy.reportsBranchFilter.all')}</option>
        {branches.map((b) => (
          <option key={b.id} value={b.id}>{b.name}</option>
        ))}
      </select>
  );
}

export default ReportsPage;
