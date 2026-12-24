import { lazy, Suspense, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  Activity,
  ArrowLeft,
  ArrowUpRight,
  Building2,
  CreditCard,
  FileText,
  LayoutDashboard,
  MapPin,
  MonitorSmartphone,
  Plus,
  Printer,
  Receipt,
  Router,
  type LucideIcon,
} from 'lucide-react';
import { useGetBranch } from './branchesApi';
import { addressLine, addressOf, branchTitle } from './branchInfo';
import BranchEditModal from './BranchEditModal';
import BranchNetworkSection from './BranchNetworkSection';
import BranchOverview from './BranchOverview';
import ScreensSection from '../screens/ScreensSection';
import DeviceManagerSection from '../devices/DeviceManagerSection';
import HardwareDevicesSection from '../devices/HardwareDevicesSection';
import BrowserPrintSettings from '../devices/BrowserPrintSettings';
import { FiscalDevicesPanel } from '../fiscal/FiscalDevicesPanel';
import { useVenuePlaces } from '../arrival/useVenuePlace';
import { useGetHealthOverview } from '../health/healthApi';
import { PaymentTerminalsPanel } from '../../pages/settings/PaymentTerminalsSettingsPage';
import { useSubscription } from '../../contexts/SubscriptionContext';
import { useGetTenantSettings } from '../../hooks/useCurrency';
import { useBranchScopeStore } from '../../store/branchScopeStore';
import { isTauri } from '@/lib/tauri';
import { Button } from '../../components/ui/Button';
import Badge from '../../components/ui/Badge';
import Spinner from '../../components/ui/Spinner';

// Brings the map library along.
const VenueLocationModal = lazy(() => import('../arrival/VenueLocationModal'));

const STATUS_VARIANT: Record<string, 'success' | 'warning' | 'default'> = {
  active: 'success',
  suspended: 'warning',
  archived: 'default',
};

const HEALTH_PILL: Record<string, string> = {
  green: 'bg-emerald-50 text-emerald-700 ring-emerald-200/60',
  yellow: 'bg-amber-50 text-amber-700 ring-amber-200/60',
  red: 'bg-red-50 text-red-700 ring-red-200/60',
};

const TABS = [
  { id: 'overview', icon: LayoutDashboard },
  { id: 'screens', icon: MonitorSmartphone },
  { id: 'printers', icon: Printer },
  { id: 'terminals', icon: CreditCard },
  { id: 'fiscal', icon: Receipt },
  { id: 'network', icon: Router },
] as const;
type Tab = (typeof TABS)[number]['id'];

/**
 * These panels write to the branch the whole panel is working in (the
 * X-Branch-Id header), not to the one on this page. Until the two are the
 * same they stay shut, or a terminal would land in the wrong branch.
 */
const WORKS_IN_ACTIVE_BRANCH: readonly Tab[] = ['printers', 'terminals', 'fiscal'];

export default function BranchDetailPage() {
  const { t } = useTranslation(['branch', 'common']);
  const navigate = useNavigate();
  const { id } = useParams<{ id: string }>();
  const [params, setParams] = useSearchParams();
  const { data: branch, isLoading, isError } = useGetBranch(id);
  const { data: health } = useGetHealthOverview();
  const { data: restaurant } = useGetTenantSettings();
  const { find, branches } = useVenuePlaces();
  const activeBranchId = useBranchScopeStore((s) => s.branchId);
  const setBranchId = useBranchScopeStore((s) => s.setBranchId);
  const { hasIntegration } = useSubscription();
  const [editing, setEditing] = useState(false);
  const [placing, setPlacing] = useState(false);

  const tab: Tab = TABS.find((x) => x.id === params.get('tab'))?.id ?? 'overview';
  const open = (next: Tab) => setParams(next === 'overview' ? {} : { tab: next }, { replace: true });

  if (isLoading) {
    return (
      <div className="mx-auto max-w-5xl p-4 sm:p-6">
        <div className="h-32 animate-pulse rounded-2xl bg-slate-100" />
      </div>
    );
  }

  // A branch that is gone, or one this manager may not see (a 404 as well).
  if (isError || !branch) {
    return (
      <div className="mx-auto max-w-5xl p-4 sm:p-6">
        <Back />
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-slate-200 bg-white p-10 text-center">
          <Building2 className="h-8 w-8 text-slate-400" aria-hidden />
          <p className="text-sm text-slate-600">{t('branch:notFound')}</p>
        </div>
      </div>
    );
  }

  const single = branches?.length === 1;
  const isActive = activeBranchId === branch.id;
  const shut = !isActive && WORKS_IN_ACTIVE_BRANCH.includes(tab);
  const where = addressLine(addressOf(branch));
  const score = health?.find((h) => h.id === id && h.health.countedDevices > 0)?.health;
  const place = find(branch.id);
  const go = (path: string) => {
    if (!isActive) setBranchId(branch.id);
    navigate(path);
  };

  return (
    <div className="mx-auto max-w-5xl space-y-5 p-4 sm:p-6">
      <div>
        {branches && !single && <Back />}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="min-w-0 truncate font-heading text-2xl font-bold text-slate-900">
                {branchTitle(branch, restaurant?.name)}
              </h1>
              {branch.isHeadquarters && !single && (
                <Badge variant="primary" size="sm">
                  {t('branch:hq')}
                </Badge>
              )}
              {branch.status !== 'active' && (
                <Badge variant={STATUS_VARIANT[branch.status] ?? 'default'} size="sm">
                  {t(`branch:status.${branch.status}`)}
                </Badge>
              )}
            </div>
            <p className="mt-1 flex items-center gap-1.5 text-sm text-slate-500">
              <MapPin className="h-4 w-4 shrink-0 text-slate-400" aria-hidden />
              <span className="truncate">{where || t('branch:noAddress')}</span>
            </p>
          </div>
          <div className="flex items-center gap-2">
            {score && (
              <Link
                to="/admin/health"
                title={t('branch:health')}
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium ring-1 ring-inset ${HEALTH_PILL[score.pill]}`}
              >
                <Activity className="h-3.5 w-3.5" aria-hidden />
                {t('branch:healthScore', { score: score.score })}
              </Link>
            )}
            {single && (
              <Button size="sm" variant="secondary" onClick={() => navigate('/admin/branches?new=1')}>
                <Plus className="me-1.5 h-4 w-4" aria-hidden />
                {t('branch:openAnother')}
              </Button>
            )}
          </div>
        </div>
      </div>

      <div role="tablist" className="-mx-4 flex gap-1 overflow-x-auto border-b border-slate-200 px-4 [scrollbar-width:none] sm:mx-0 sm:px-0">
        {TABS.map((x) => (
          <TabButton key={x.id} active={tab === x.id} onClick={() => open(x.id)} icon={x.icon}>
            {t(`branch:tabs.${x.id}`)}
          </TabButton>
        ))}
      </div>

      {shut ? (
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-slate-200 bg-white p-8 text-center">
          <p className="max-w-md text-sm text-slate-600">{t('branch:switch.hint', { name: branch.name })}</p>
          <Button onClick={() => setBranchId(branch.id)}>{t('branch:switch.go')}</Button>
        </div>
      ) : (
        <>
          {tab === 'overview' && (
            <BranchOverview
              branch={branch}
              onMap={!!place}
              onEdit={() => setEditing(true)}
              onPlace={() => setPlacing(true)}
              onScreens={() => open('screens')}
              go={go}
            />
          )}
          {tab === 'screens' && <ScreensSection branchId={branch.id} />}
          {tab === 'printers' && (
            <Panel about={t('branch:about.printers')}>
              {isTauri() ? <HardwareDevicesSection /> : <BrowserPrintSettings />}
            </Panel>
          )}
          {tab === 'terminals' && (
            <Panel about={t('branch:about.terminals')}>
              <PaymentTerminalsPanel />
            </Panel>
          )}
          {tab === 'fiscal' && (
            <div className="space-y-4">
              <Panel>
                <div className="flex flex-wrap items-center gap-4">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary-50 text-primary-600">
                    <FileText className="h-6 w-6" aria-hidden />
                  </span>
                  <div className="min-w-[14rem] flex-1">
                    <h2 className="font-semibold text-slate-900">{t('branch:fiscal.invoiceTitle')}</h2>
                    <p className="mt-0.5 text-sm text-slate-600">{t('branch:fiscal.invoiceText')}</p>
                  </div>
                  <Button onClick={() => navigate('/admin/finance?group=documents&tab=settings')}>
                    {t('branch:fiscal.invoiceGo')}
                  </Button>
                </div>
              </Panel>
              <Panel>
                {hasIntegration('fiscal') ? (
                  <FiscalDevicesPanel />
                ) : (
                  <>
                    <h2 className="font-semibold text-slate-900">{t('branch:fiscal.deviceTitle')}</h2>
                    <p className="mt-0.5 text-sm text-slate-600">{t('branch:fiscal.deviceLocked')}</p>
                    <Link
                      to="/admin/store?tab=catalog"
                      className="mt-3 inline-flex items-center gap-1 text-sm font-medium text-primary-700 hover:underline"
                    >
                      {t('branch:fiscal.packages')}
                      <ArrowUpRight className="h-4 w-4" aria-hidden />
                    </Link>
                  </>
                )}
              </Panel>
            </div>
          )}
          {tab === 'network' && (
            <div className="space-y-4">
              <Panel about={t('branch:about.network')}>
                <BranchNetworkSection branchId={branch.id} />
              </Panel>
              <Panel about={t('branch:about.devices')}>
                <DeviceManagerSection branchId={branch.id} />
              </Panel>
            </div>
          )}
        </>
      )}

      {editing && <BranchEditModal branch={branch} onClose={() => setEditing(false)} />}
      {placing && (
        <Suspense fallback={<Spinner />}>
          <VenueLocationModal
            branch={branch}
            current={place}
            onClose={() => setPlacing(false)}
            onSaved={() => setPlacing(false)}
          />
        </Suspense>
      )}
    </div>
  );
}

function Back() {
  const { t } = useTranslation('branch');
  return (
    <Link to="/admin/branches" className="mb-3 inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-700">
      <ArrowLeft className="h-4 w-4 rtl:rotate-180" aria-hidden />
      {t('back')}
    </Link>
  );
}

function Panel({ about, children }: { about?: string; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
      {about && <p className="mb-4 max-w-3xl text-sm text-slate-600">{about}</p>}
      {children}
    </section>
  );
}

function TabButton({
  active,
  onClick,
  icon: Icon,
  children,
}: {
  active: boolean;
  onClick: () => void;
  icon: LucideIcon;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={`inline-flex shrink-0 items-center gap-1.5 border-b-2 px-3.5 py-2.5 text-sm font-medium transition-colors ${
        active ? 'border-primary-500 text-primary-700' : 'border-transparent text-slate-500 hover:text-slate-700'
      }`}
    >
      <Icon className="h-4 w-4" aria-hidden />
      {children}
    </button>
  );
}
