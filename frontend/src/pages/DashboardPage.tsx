import { Suspense } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { format, addDays } from 'date-fns';
import { useAuthStore } from '../store/authStore';
import {
  ShoppingCart,
  Table as TableIcon,
  UtensilsCrossed,
  LucideIcon,
  ChefHat,
  Users,
  UserCircle,
  QrCode,
  BarChart3,
  Settings,
  ArrowRight,
  Banknote,
  Receipt,
} from 'lucide-react';
import { UserRole } from '../types';
import SetupChecklist from '../features/onboarding/SetupChecklist';
import FirstStepsChecklist from '../features/onboarding/FirstStepsChecklist';
import StepsChip from '../features/onboarding/StepsChip';
import { useSetupProgress } from '../features/onboarding/setupApi';
import {
  useSalesReport,
  useSalesComparison,
  metricTrend,
} from '../features/reports/reportsApi';
import { useListBranches } from '../features/branches/branchesApi';
import { useBranchScopeStore } from '../store/branchScopeStore';
import { useSubscription } from '../contexts/SubscriptionContext';
import { useFormatCurrency } from '../hooks/useFormatCurrency';
import { useFormatNumber } from '../hooks/useFormatNumber';
import StageLoading from '../features/floor-plan/components/StageLoading';
import { lazyWithReload } from '../utils/lazyWithReload';

// Brings the drawing libraries along; this page is in the first bundle.
const VenuePanel = lazyWithReload(() => import('../features/floor-plan/components/VenuePanel'));

const GLASS = 'bg-white/[.94] shadow-[0_6px_24px_-6px_rgba(44,18,38,.35)] ring-1 ring-[#2c1226]/[.06]';

interface QuickAction {
  to: string;
  icon: LucideIcon;
  label: string;
  description: string;
  roles: UserRole[];
  isPrimary?: boolean;
}

const DashboardPage = () => {
  const { t } = useTranslation('common');
  const user = useAuthStore((state) => state.user);
  const { data: setupProgress } = useSetupProgress();
  const userRole = user?.role as UserRole;

  // Define quick actions with role-based access
  const quickActions: QuickAction[] = [
    {
      to: '/pos',
      icon: ShoppingCart,
      label: 'navigation.pos',
      description: 'dashboard.posDescription',
      roles: [UserRole.ADMIN, UserRole.MANAGER, UserRole.WAITER],
      isPrimary: true,
    },
    {
      to: '/kitchen',
      icon: ChefHat,
      label: 'navigation.kitchen',
      description: 'dashboard.kitchenDescription',
      roles: [UserRole.ADMIN, UserRole.MANAGER, UserRole.KITCHEN],
    },
    {
      to: '/admin/menu',
      icon: UtensilsCrossed,
      label: 'navigation.menu',
      description: 'dashboard.menuDescription',
      roles: [UserRole.ADMIN, UserRole.MANAGER],
    },
    {
      to: '/admin/tables',
      icon: TableIcon,
      label: 'navigation.tables',
      description: 'dashboard.tablesDescription',
      roles: [UserRole.ADMIN, UserRole.MANAGER],
    },
    {
      to: '/admin/users',
      icon: Users,
      label: 'navigation.users',
      description: 'dashboard.usersDescription',
      roles: [UserRole.ADMIN, UserRole.MANAGER],
    },
    {
      to: '/customers',
      icon: UserCircle,
      label: 'navigation.customers',
      description: 'dashboard.customersDescription',
      roles: [UserRole.ADMIN, UserRole.MANAGER, UserRole.WAITER],
    },
    {
      to: '/admin/qr-codes',
      icon: QrCode,
      label: 'navigation.qrCodes',
      description: 'dashboard.qrCodesDescription',
      roles: [UserRole.ADMIN, UserRole.MANAGER],
    },
    {
      to: '/admin/reports',
      icon: BarChart3,
      label: 'navigation.reports',
      description: 'dashboard.reportsDescription',
      roles: [UserRole.ADMIN, UserRole.MANAGER],
    },
    {
      to: '/admin/settings/subscription',
      icon: Settings,
      label: 'navigation.settings',
      description: 'dashboard.settingsDescription',
      roles: [UserRole.ADMIN, UserRole.MANAGER],
    },
  ];

  // Filter quick actions based on user role
  const filteredQuickActions = quickActions.filter(
    (action) => userRole && action.roles.includes(userRole)
  );

  const primaryAction = filteredQuickActions.find((a) => a.isPrimary);
  const secondaryActions = filteredQuickActions.filter((a) => !a.isPrimary);

  const canManage = [UserRole.ADMIN, UserRole.MANAGER].includes(userRole);
  // First steps to a working restaurant (menu, tables, test order, QR, team).
  // Renders nothing once every item is checked, so mature tenants never see it.
  const firstSteps = canManage && (
    <div className="mb-4 flex-shrink-0 empty:hidden">
      <FirstStepsChecklist />
    </div>
  );

  const posHero = primaryAction && (
    <Link
      to={primaryAction.to}
      className="group relative overflow-hidden rounded-2xl bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900 p-6 mb-4 shadow-lg hover:shadow-xl transition-all duration-300 block flex-shrink-0"
      aria-label={t(primaryAction.label)}
    >
      <div className="absolute inset-0 bg-gradient-to-r from-blue-600/10 to-purple-600/10 opacity-0 group-hover:opacity-100 transition-opacity duration-300" />
      <div className="relative flex items-center gap-4">
        <div className="p-3 bg-white/10 rounded-xl group-hover:bg-white/15 transition-colors">
          <primaryAction.icon className="h-8 w-8 text-white" />
        </div>
        <div className="flex-1 min-w-0">
          <h2 className="text-xl font-bold text-white">
            {t(primaryAction.label)}
          </h2>
          <p className="text-slate-400 text-sm">
            {t(primaryAction.description)}
          </p>
        </div>
        <ArrowRight className="h-5 w-5 text-slate-400 group-hover:text-white group-hover:translate-x-1 transition-all flex-shrink-0" />
      </div>
    </Link>
  );

  // Whoever cannot use the venue (or has none yet) gets the plain page.
  const plain = (
    // min-h-full, not a calc(100vh - guess): the shell's content area is
    // 100dvh minus the header minus whichever banners are up, and only
    // <main> knows that number (see Layout.tsx). "min-" rather than plain
    // "h-" because the checklist + KPI strip + hero can legitimately need
    // more room than one screen — then the page grows and <main> scrolls,
    // instead of squeezing the quick-action tiles until their labels clip.
    <div className="min-h-full flex flex-col" data-tour="dashboard-container">
      {canManage && <TodayKpiStrip />}
      {firstSteps}
      {posHero}

      {/* Secondary Actions Grid */}
      {/* Fills the leftover height, but never below one readable tile row:
          flex-1 WITHOUT min-h-0, so the grid's automatic minimum size (its
          own min-content height, floored by auto-rows) protects it. With
          min-h-0 the checklist and KPI strip could squeeze these tiles until
          their labels clipped — measured at 768px, where four columns across
          a 464px content area left ~107px per tile. Four columns is a
          desktop count; the tablet band gets three. */}
      <div
        className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3 flex-1 auto-rows-[minmax(6.5rem,1fr)]"
        data-tour="quick-actions"
      >
        {secondaryActions.map((action) => {
          const Icon = action.icon;
          return (
            <Link
              key={action.to}
              to={action.to}
              className="group flex flex-col justify-center p-4 bg-white rounded-xl border border-slate-200 hover:border-slate-300 hover:shadow-md transition-all duration-200"
            >
              <div className="flex items-center gap-3 mb-1.5">
                <div className="p-2 bg-slate-100 rounded-lg group-hover:bg-slate-200 transition-colors">
                  <Icon className="h-5 w-5 text-slate-600" />
                </div>
              </div>
              <h3 className="font-medium text-slate-900 text-sm">
                {t(action.label)}
              </h3>
              <p className="text-slate-500 text-xs line-clamp-1">
                {t(action.description)}
              </p>
            </Link>
          );
        })}
      </div>

      {/* The hardware/add-on list only appears after the restaurant has taken
          its first order, and never above the work of the day. */}
      {canManage && setupProgress?.ready && (
        <div className="mt-4 flex-shrink-0 empty:hidden">
          <SetupChecklist />
        </div>
      )}
    </div>
  );
  if (!primaryAction) return plain;

  // The venue itself, live, is the dashboard: it takes the whole content area
  // and the ways to the other pages lie along its bottom edge.
  const dock = (
    <nav
      data-tour="quick-actions"
      aria-label={t('dashboard.quickActions')}
      className={`flex max-w-full gap-1 overflow-x-auto rounded-3xl p-1.5 [scrollbar-width:none] ${GLASS}`}
    >
      {[primaryAction, ...secondaryActions].map((action) => (
        <Link
          key={action.to}
          to={action.to}
          title={t(action.description)}
          className={`flex h-[3.75rem] min-w-[4.75rem] shrink-0 flex-col items-center justify-center gap-1 rounded-[1.15rem] px-2 text-xs font-semibold transition-colors ${
            action.isPrimary ? 'bg-[#f2600c] px-6 text-white hover:bg-[#d9520a]' : 'text-[#2c1226]/80 hover:bg-[#2c1226]/[.07] hover:text-[#2c1226]'
          }`}
        >
          <action.icon className="h-[1.4rem] w-[1.4rem]" />
          <span className="max-w-24 truncate">{t(action.label)}</span>
        </Link>
      ))}
    </nav>
  );

  return (
    <Suspense fallback={<StageLoading />}>
      <VenuePanel
        canEdit={canManage}
        fallback={plain}
        dock={dock}
        numbers={canManage && <TodayKpiStrip compact />}
        steps={canManage && <StepsChip className={`rounded-2xl ${GLASS}`} />}
      />
    </Suspense>
  );
};

// UX-8 — today's headline numbers, gated on the advancedReports feature so
// tenants whose plan lacks /reports/* never fire (and 403) the queries. The
// feature check lives in this wrapper so the inner component can call its
// query hooks unconditionally (rules of hooks).
function TodayKpiStrip({ compact = false }: { compact?: boolean }) {
  const { hasFeature } = useSubscription();
  const { data: branches, isLoading } = useListBranches();
  const branchId = useBranchScopeStore((s) => s.branchId);
  if (!hasFeature('advancedReports') || (compact && isLoading)) return null;
  // Under the name of one of several branches stands that branch's own money.
  const own = compact && branches && branches.length > 1 ? branchId ?? undefined : undefined;
  return <TodayKpiStripInner compact={compact} branchId={own} />;
}

function TodayKpiStripInner({ compact, branchId }: { compact: boolean; branchId?: string }) {
  const { t } = useTranslation('common');
  const formatCurrency = useFormatCurrency();
  const { formatPercent } = useFormatNumber();
  // Window = [today 00:00, tomorrow 00:00]; the comparison endpoint mirrors
  // the same span backwards, so "previous" is exactly yesterday.
  const now = new Date();
  const range = {
    startDate: format(now, 'yyyy-MM-dd'),
    endDate: format(addDays(now, 1), 'yyyy-MM-dd'),
    branchId,
  };
  const { data: sales, isLoading, isError } = useSalesReport(range);
  const { data: comparison } = useSalesComparison(range);

  if (compact) {
    if (isError || isLoading) return null;
    const trend = metricTrend(comparison, 'totalSales');
    return (
      <p className="mt-1.5 flex flex-wrap items-baseline gap-x-2 border-t border-[#2c1226]/10 pt-1.5 text-sm">
        <span className="text-[#2c1226]/65">{t('dashboard.todaysSales')}</span>
        <strong className="tabular-nums">{formatCurrency(sales?.totalSales ?? 0)}</strong>
        {trend && (
          <span className={`text-xs font-semibold tabular-nums ${trend.isPositive ? 'text-emerald-700' : 'text-red-700'}`} title={t('dashboard.vsYesterday')}>
            {trend.isPositive ? '↑' : '↓'} {formatPercent(trend.value / 100)}
          </span>
        )}
      </p>
    );
  }
  if (isError) {
    return (
      <p className="mb-4 flex-shrink-0 text-xs text-slate-400">
        {t('dashboard.kpiError')}
      </p>
    );
  }
  return (
    <div className="mb-4 grid grid-cols-2 gap-2 flex-shrink-0">
      <KpiPill
        icon={Banknote}
        label={t('dashboard.todaysSales')}
        value={isLoading ? '…' : formatCurrency(sales?.totalSales ?? 0)}
        trend={metricTrend(comparison, 'totalSales')}
        vsLabel={t('dashboard.vsYesterday')}
      />
      <KpiPill
        icon={Receipt}
        label={t('dashboard.todaysOrders')}
        value={isLoading ? '…' : String(sales?.totalOrders ?? 0)}
        trend={metricTrend(comparison, 'totalOrders')}
        vsLabel={t('dashboard.vsYesterday')}
      />
    </div>
  );
}

function KpiPill({
  icon: Icon,
  label,
  value,
  trend,
  vsLabel,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  trend?: { value: number; isPositive: boolean };
  vsLabel: string;
}) {
  const { formatPercent } = useFormatNumber();
  return (
    <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2">
      <Icon className="h-4 w-4 text-slate-700" />
      <div className="min-w-0">
        <div className="text-[10px] uppercase tracking-wide text-slate-500 truncate">{label}</div>
        <div className="flex items-baseline gap-2">
          <span className="text-xs font-semibold text-slate-700 tabular-nums">{value}</span>
          {trend && (
            <span
              className={`text-[10px] tabular-nums ${
                trend.isPositive ? 'text-green-600' : 'text-red-600'
              }`}
            >
              {trend.isPositive ? '↑' : '↓'} {formatPercent(trend.value / 100)} {vsLabel}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

// v3.3.0 — the dashboard quota strip is gone.
//
// It showed users / branches / products / monthly-orders against plan caps.
// Four of those five limits no longer exist (they are unlimited and free), and
// the one that survived — branch capacity — is a purchase decision that
// belongs next to the products that change it, on the licence page. A strip
// permanently reading "unlimited" four times over is noise on the screen an
// operator looks at most.

export default DashboardPage;
