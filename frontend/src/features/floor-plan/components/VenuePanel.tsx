import { Suspense, useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Box, MapPin, Pencil } from 'lucide-react';
import { toast } from 'sonner';
import { useQueryClient } from '@tanstack/react-query';
import { FloorZoneKind, TableStatus, type FloorPlan } from '../../../types';
import { lazyWithReload } from '../../../utils/lazyWithReload';
import { canFly, useArrivalStore } from '../../arrival/arrivalStore';
import { useLandOnEntry, useVenuePlaces } from '../../arrival/useVenuePlace';
import { useAuthStore } from '../../../store/authStore';
import { useBranchScopeStore } from '../../../store/branchScopeStore';
import { useGetTenantSettings } from '../../../hooks/useCurrency';
import { getTableStatusLabel } from '../../../lib/tableStatus';
import Button from '../../../components/ui/Button';
import OnTop from '../../../components/ui/OnTop';
import { useGetPosSettings } from '../../pos/posApi';
import { useFloorPlan } from '../floorPlanApi';
import { useFloorPlanSocket } from '../useFloorPlanSocket';
import { BACKDROP } from '../palette';
import { useIsPhone } from '../useIsPhone';
import { useVenueAlerts } from '../useVenueAlerts';
import { firstAlertByTable, minutesSince, type AlertKind } from '../venueAlerts';
import { withShell } from '../shell';
import Venue3D from '../venue3d/Venue3D';
import { generateVenue } from '../venue3d/venueGenerator';
import { toZones } from '../venue3d/previewZones';
import QuickSetup from './QuickSetup';
import StageLoading from './StageLoading';
import VenueStage, { GLASS } from './VenueStage';
import VenueTableCard, { ALERT_ICON, useNow } from './VenueTableCard';

const VenueLocationModal = lazyWithReload(() => import('../../arrival/VenueLocationModal'));

const LATER_KEY = 'floorPlan.sampleHidden';

interface Props {
  /** May design the venue (owner, manager). */
  canEdit: boolean;
  /** The whole page shown instead when there is no venue to show. */
  fallback: ReactNode;
  /** Floats along the bottom of the venue: the ways to the other pages. */
  dock: ReactNode;
  /** Today's money, under the name of the venue. */
  numbers?: ReactNode;
  /** What a new restaurant still has to do. */
  steps?: ReactNode;
}

/**
 * The venue is the dashboard: it fills the page, alive, with what each table
 * is waiting for and a card to act on a table without leaving.
 */
export default function VenuePanel({ canEdit, fallback, dock, numbers, steps }: Props) {
  const { data: plan, isError } = useFloorPlan();
  const { data: pos } = useGetPosSettings();
  useFloorPlanSocket();
  useLandOnEntry();
  const [later, setLater] = useState(() => {
    try {
      return localStorage.getItem(LATER_KEY) === '1';
    } catch {
      return false;
    }
  });
  if (isError) return <>{fallback}</>;
  if (!plan) return <StageLoading />;
  if (plan.zones.length > 0) return <LiveVenue plan={plan} canEdit={canEdit} dock={dock} numbers={numbers} steps={steps} />;
  if (!canEdit || later || pos?.enableTablelessMode) return <>{fallback}</>;
  return (
    <SampleVenue
      plan={plan}
      dock={dock}
      steps={steps}
      onLater={() => {
        setLater(true);
        try {
          localStorage.setItem(LATER_KEY, '1');
        } catch {
          /* private mode: it comes back next time */
        }
      }}
    />
  );
}

/** The restaurant's name; the branch goes with it once there are several. */
function useVenueName() {
  const { data: settings } = useGetTenantSettings();
  const tenantName = useAuthStore((s) => s.user?.tenantName);
  const branchId = useBranchScopeStore((s) => s.branchId);
  const { branches } = useVenuePlaces();
  const branch = branches && branches.length > 1 ? branches.find((b) => b.id === branchId)?.name : undefined;
  return { name: settings?.name || tenantName || '', branch };
}

const ALERT_TONE: Record<AlertKind, string> = {
  order: 'bg-[#ffc91f] text-[#2c1226]',
  bill: 'bg-[#c2185b] text-white',
  waiter: 'bg-[#0f8b8d] text-white',
};
const ALERTS_SHOWN = 4;

function LiveVenue({ plan, canEdit, dock, numbers, steps }: { plan: FloorPlan } & Omit<Props, 'fallback'>) {
  const { t } = useTranslation(['floorPlan', 'common']);
  const alerts = useVenueAlerts();
  const byTable = useMemo(() => firstAlertByTable(alerts), [alerts]);
  const now = useNow();
  const { name, branch } = useVenueName();
  // While the camera is in the air the graphics chip belongs to the city.
  const inTheAir = useArrivalStore((s) => !!s.flight && !s.landed);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const zones = useMemo(() => plan.zones.map(withShell), [plan.zones]);

  const tables = [...plan.zones.flatMap((z) => z.tables), ...plan.unplacedTables];
  const selected = tables.find((tb) => tb.id === selectedId) ?? null;
  const count = (s: TableStatus) => tables.filter((tb) => tb.status === s).length;
  // Doubles as the legend of the colours on the floor.
  const stats = [
    { status: TableStatus.OCCUPIED, dot: 'bg-red-500' },
    { status: TableStatus.AVAILABLE, dot: 'bg-emerald-500' },
    { status: TableStatus.RESERVED, dot: 'bg-amber-500' },
  ];

  return (
    <VenueStage
      zones={zones}
      name={name}
      selectedId={selectedId}
      alerts={byTable}
      waiting={inTheAir}
      onTableClick={(tb) => setSelectedId((cur) => (cur === tb.id ? null : tb.id))}
      onLeaveTable={() => setSelectedId(null)}
      dock={dock}
      tools={canEdit && (
        <div className={`flex overflow-hidden rounded-2xl ${GLASS}`}>
          <LocationButton />
          <Link
            to="/admin/tables?view=edit"
            title={t('floorPlan:panel.edit')}
            aria-label={t('floorPlan:panel.edit')}
            className="h-11 min-w-11 px-3 flex items-center justify-center text-[#2c1226]/75 hover:text-[#2c1226] hover:bg-[#2c1226]/[.06]"
          >
            <Pencil className="w-5 h-5" />
          </Link>
        </div>
      )}
      hud={
        <div className="flex flex-col items-start gap-2">
          <div className={`max-w-full rounded-3xl px-4 py-3 ${GLASS}`}>
            <h1 className="truncate font-[Gabarito,system-ui] text-xl sm:text-2xl font-extrabold leading-tight tracking-tight">{name || t('floorPlan:panel.title')}</h1>
            {branch && <p className="truncate text-sm text-[#2c1226]/65">{branch}</p>}
            <dl className="mt-1.5 flex flex-wrap items-center gap-x-3.5 gap-y-1 text-sm">
              {stats.map((s) => (
                <div key={s.status} className="flex items-center gap-1.5">
                  <span className={`h-2.5 w-2.5 rounded-full ${s.dot}`} aria-hidden />
                  <dt className="text-[#2c1226]/65">{getTableStatusLabel(s.status, t)}</dt>
                  <dd className="font-bold tabular-nums">{count(s.status)}</dd>
                </div>
              ))}
            </dl>
            {numbers}
          </div>
          {alerts.length > 0 && (
            <ul
              // On a phone one row from edge to edge of the screen, under the buttons on the right as well; what scrolls cuts off shadows, so it leaves room for them.
              className="flex gap-1.5 max-sm:-ml-3 max-sm:-mb-5 max-sm:w-screen max-sm:overflow-x-auto max-sm:px-3 max-sm:pb-5 [scrollbar-width:none] sm:max-w-full sm:flex-col sm:items-start"
              aria-label={t('floorPlan:panel.waiting')}
            >
              {alerts.slice(0, ALERTS_SHOWN).map((a) => {
                const Icon = ALERT_ICON[a.kind];
                return (
                  <li key={a.id} className="shrink-0">
                    <button
                      type="button"
                      onClick={() => setSelectedId(a.tableId)}
                      className={`h-11 pl-3 pr-4 rounded-2xl shadow-[0_6px_18px_-6px_rgba(44,18,38,.5)] text-sm flex items-center gap-2 transition-transform hover:translate-x-1 ${ALERT_TONE[a.kind]}`}
                    >
                      <Icon className="w-[1.1rem] h-[1.1rem]" />
                      <strong>{t('floorPlan:panel.table', { number: a.tableNumber })}</strong>
                      <span className="group-data-[tight]/stage:sr-only">{t(`floorPlan:panel.calls.${a.kind}`)}</span>
                      <span className="opacity-75 tabular-nums">{t('floorPlan:panel.minutes', { n: minutesSince(a.since, now) })}</span>
                    </button>
                  </li>
                );
              })}
              {alerts.length > ALERTS_SHOWN && (
                <li className={`shrink-0 rounded-2xl px-3 py-2 text-sm font-semibold ${GLASS}`}>+{alerts.length - ALERTS_SHOWN}</li>
              )}
            </ul>
          )}
          {steps}
          {canEdit && plan.unplacedTables.length > 0 && (
            <Link to="/admin/tables?view=edit" className={`rounded-2xl px-3 py-2 text-sm font-medium hover:underline ${GLASS}`}>
              {t('floorPlan:unplaced', { count: plan.unplacedTables.length })}
            </Link>
          )}
        </div>
      }
    >
      {selected && (
        <VenueTableCard
          key={selected.id}
          table={selected}
          zoneName={plan.zones.find((z) => z.id === selected.zoneId)?.name ?? null}
          alerts={alerts.filter((a) => a.tableId === selected.id)}
          onClose={() => setSelectedId(null)}
        />
      )}
    </VenueStage>
  );
}

/** Puts the branch on the map; saving it plays the landing right away. */
function LocationButton() {
  const { t } = useTranslation(['floorPlan']);
  const branchId = useBranchScopeStore((s) => s.branchId);
  const { find, branches, ready } = useVenuePlaces();
  const start = useArrivalStore((s) => s.start);
  const [open, setOpen] = useState(false);
  const branch = branches?.find((b) => b.id === branchId);
  if (!ready || !branch) return null;
  const place = find(branch.id);
  return (
    <>
      <button
        type="button"
        title={t(place ? 'floorPlan:arrival.editLocation' : 'floorPlan:arrival.addHint')}
        aria-label={t(place ? 'floorPlan:arrival.editLocation' : 'floorPlan:arrival.addLocation')}
        onClick={() => setOpen(true)}
        className={`h-11 min-w-11 px-3 text-sm font-semibold flex items-center justify-center gap-1.5 ${
          place ? 'text-[#2c1226]/75 hover:text-[#2c1226] hover:bg-[#2c1226]/[.06]' : 'bg-[#f2600c] text-white hover:bg-[#d9520a]'
        }`}
      >
        <MapPin className="w-5 h-5" /> {!place && <span className="hidden sm:inline">{t('floorPlan:arrival.addLocation')}</span>}
      </button>
      {open && (
        <OnTop>
          <Suspense fallback={null}>
            <VenueLocationModal
              branch={branch}
              current={place}
              onClose={() => setOpen(false)}
              onSaved={(spot) => {
                setOpen(false);
                const to = { ...spot, name: place?.name ?? spot.name };
                if (canFly()) start({ from: null, to });
                else toast.success(t('floorPlan:arrival.saved'));
              }}
            />
          </Suspense>
        </OnTop>
      )}
    </>
  );
}

/** No venue yet: a living example, and the setup one tap away. */
function SampleVenue({ plan, dock, steps, onLater }: { plan: FloorPlan; onLater: () => void } & Pick<Props, 'dock' | 'steps'>) {
  const { t } = useTranslation(['floorPlan', 'common']);
  const queryClient = useQueryClient();
  const { name } = useVenueName();
  const phone = useIsPhone();
  const [setup, setSetup] = useState(false);
  const [noPicture, setNoPicture] = useState(false);
  const zones = useMemo(() => {
    const floor = { kind: FloorZoneKind.INDOOR, width: 11, depth: 8, tableCount: 11, level: 0, name: 'sample' };
    const { floors, adopted } = generateVenue({ template: 'CAFE', floors: [floor], unplaced: [], takenNumbers: [] });
    // A few guests, so that it reads as a place at work.
    return toZones(floors, adopted).map((z) => ({
      ...z,
      tables: z.tables.map((tb, i) => {
        const taken = i % 3 !== 0;
        return {
          ...tb,
          status: taken ? TableStatus.OCCUPIED : i === 6 ? TableStatus.RESERVED : TableStatus.AVAILABLE,
          activeOrderCount: taken && i % 2 ? 1 : 0,
        };
      }),
    }));
  }, []);
  const inset = phone ? { bottom: 330 } : { left: 420, bottom: 70 };

  return (
    <section className="absolute inset-0 overflow-hidden text-[#2c1226]" style={{ background: BACKDROP }} aria-label={t('floorPlan:panel.sampleTitle')} data-tour="dashboard-container">
      {!noPicture && !setup && (
        <div className="absolute inset-0" aria-hidden>
          <Venue3D alive inPlace zones={zones} focusZoneId={null} focusLevel={0} name={name} inset={inset} fallback={null} onUnavailable={() => setNoPicture(true)} />
        </div>
      )}
      {!noPicture && <span className="absolute top-3 right-3 rounded-full bg-[#2c1226]/85 text-white text-xs px-3 py-1.5">{t('floorPlan:panel.sample')}</span>}
      <div className="absolute z-10 inset-x-3 bottom-24 sm:inset-x-auto sm:left-6 sm:bottom-auto sm:top-1/2 sm:-translate-y-1/2 sm:w-96 flex flex-col items-start gap-2">
        <div className={`rounded-3xl p-5 sm:p-7 ${GLASS}`}>
          <h1 className="font-[Gabarito,system-ui] text-2xl sm:text-4xl font-extrabold leading-[1.05] tracking-tight">{t('floorPlan:panel.sampleTitle')}</h1>
          <p className="mt-2 sm:mt-3 text-sm sm:text-base text-[#2c1226]/75">{t('floorPlan:panel.sampleBody')}</p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button variant="primary" onClick={() => setSetup(true)}>
              <Box className="w-4 h-4 mr-2" /> {t('floorPlan:venue.create')}
            </Button>
            <Button variant="outline" onClick={onLater}>{t('floorPlan:panel.later')}</Button>
          </div>
        </div>
        {steps}
      </div>
      <div className="absolute z-10 inset-x-0 bottom-0 flex justify-center px-3 pb-3 md:pr-32">{dock}</div>
      <OnTop>
        <QuickSetup
          isOpen={setup}
          onClose={() => setSetup(false)}
          plan={plan}
          onCreated={() => {
            setSetup(false);
            queryClient.invalidateQueries({ queryKey: ['floorPlan'] });
          }}
        />
      </OnTop>
    </section>
  );
}
