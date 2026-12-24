import { Suspense } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { todayRange } from '../features/dashboard/lib';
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
  Banknote,
  Receipt,
} from 'lucide-react';
import { UserRole } from '../types';
import GrowthCard from '../features/growth/GrowthCard';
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
import { PageActions } from '../components/layout/PageTitle';
import TodaySalesCard from '../features/dashboard/TodaySalesCard';
import { lazyWithReload } from '../utils/lazyWithReload';

// Brings the drawing libraries along; this page is in the first bundle.
const VenuePanel = lazyWithReload(() => import('../features/floor-plan/components/VenuePanel'));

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

  const takeOrder = primaryAction && (
    <PageActions>
      <Link to={primaryAction.to} className="btn-main min-h-12 gap-2 px-6 text-base max-sm:!hidden" data-tour="take-order">
        <ShoppingCart className="h-5 w-5" aria-hidden />
        {t('dashboard.takeOrder')}
      </Link>
    </PageActions>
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
      {takeOrder}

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
              className="card-3d group flex flex-col justify-center p-4 transition-transform hover:-translate-y-0.5"
            >
              <Icon className="mb-2 h-6 w-6 text-primary-600" aria-hidden />
              <h3 className="font-heading text-lg font-extrabold text-slate-900">
                {t(action.label)}
              </h3>
              <p className="line-clamp-1 text-sm text-slate-600">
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
          <GrowthCard />
        </div>
      )}
    </div>
  );
  if (!primaryAction) return plain;

  // The venue itself, live, is the dashboard: it takes the whole content area.
  return (
    <>
      {takeOrder}
      <Suspense fallback={<StageLoading />}>
        <VenuePanel
          canEdit={canManage}
          fallback={plain}
          numbers={canManage && <TodayKpiStrip compact />}
          steps={canManage && <StepsChip className="rounded-2xl bg-white shadow-card" />}
        />
      </Suspense>
    </>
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
  return compact ? <TodaySalesCard branchId={own} /> : <TodayKpiStripInner />;
}

function TodayKpiStripInner() {
  const { t } = useTranslation('common');
  const formatCurrency = useFormatCurrency();
  const range = todayRange();
  const { data: sales, isLoading, isError } = useSalesReport(range);
  const { data: comparison } = useSalesComparison(range);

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
    <div className="card-3d flex items-center gap-3 px-5 py-4">
      <Icon className="h-6 w-6 text-slate-500" />
      <div className="min-w-0">
        <div className="truncate text-sm font-medium text-slate-600">{label}</div>
        <div className="flex items-baseline gap-2">
          <span className="font-heading text-2xl font-extrabold text-slate-900 tabular-nums">{value}</span>
          {trend && (
            <span
              className={`text-xs tabular-nums ${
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
