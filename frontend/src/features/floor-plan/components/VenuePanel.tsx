import { useMemo, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Box, ChevronDown, ChevronUp, MapPin, Pencil } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { FloorZoneKind, TableStatus, type FloorPlan } from '../../../types';
import { LocationInvite, useBranchPlace } from '../../arrival/VenueLocation';
import { useLandOnEntry } from '../../arrival/useVenuePlace';
import { useAuthStore } from '../../../store/authStore';
import { useGetTenantSettings } from '../../../hooks/useCurrency';
import { getTableStatusLabel } from '../../../lib/tableStatus';
import { PageTitle } from '../../../components/layout/PageTitle';
import Button from '../../../components/ui/Button';
import OnTop from '../../../components/ui/OnTop';
import { useGetPosSettings } from '../../pos/posApi';
import { useFloorPlan } from '../floorPlanApi';
import { useFloorPlanSocket } from '../useFloorPlanSocket';
import { useIsPhone } from '../useIsPhone';
import { useVenueAlerts } from '../useVenueAlerts';
import { firstAlertByTable, minutesSince, type AlertKind, type TableAlert } from '../venueAlerts';
import { withShell } from '../shell';
import Venue3D from '../venue3d/Venue3D';
import { generateVenue } from '../venue3d/venueGenerator';
import { toZones } from '../venue3d/previewZones';
import QuickSetup from './QuickSetup';
import StageLoading from './StageLoading';
import VenueStage from './VenueStage';
import VenueTableCard, { useNow } from './VenueTableCard';

const LATER_KEY = 'floorPlan.sampleHidden';

interface Props {
  /** May design the venue (owner, manager). */
  canEdit: boolean;
  /** The whole page shown instead when there is no venue to show. */
  fallback: ReactNode;
  /** Today's money. */
  numbers?: ReactNode;
  /** The one main button. */
  takeOrder?: ReactNode;
  /** What a new restaurant still has to do. */
  steps?: ReactNode;
}

/**
 * The venue is the dashboard: it fills the page, alive, with what each table
 * is waiting for and a card to act on a table without leaving.
 */
export default function VenuePanel({ canEdit, fallback, numbers, steps, takeOrder }: Props) {
  const { data: plan, isError } = useFloorPlan();
  const { data: pos } = useGetPosSettings();
  useFloorPlanSocket();
  const deciding = useLandOnEntry(canEdit);
  const [later, setLater] = useState(() => {
    try {
      return localStorage.getItem(LATER_KEY) === '1';
    } catch {
      return false;
    }
  });
  const plain = (
    <>
      {canEdit && <LocationInvite className="mb-4 border border-slate-200 bg-white" />}
      {fallback}
    </>
  );
  if (isError) return plain;
  if (!plan) return <StageLoading />;
  if (plan.zones.length > 0) return <LiveVenue plan={plan} waiting={deciding} canEdit={canEdit} numbers={numbers} steps={steps} takeOrder={takeOrder} />;
  if (!canEdit || later || pos?.enableTablelessMode) return plain;
  return (
    <SampleVenue
      plan={plan}
      waiting={deciding}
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

function useVenueName() {
  const { data: settings } = useGetTenantSettings();
  const tenantName = useAuthStore((s) => s.user?.tenantName);
  return settings?.name || tenantName || '';
}

const CALL_DOT: Record<AlertKind, string> = {
  order: 'bg-amber-500',
  bill: 'bg-pink-600',
  waiter: 'bg-blue-600',
};
/** How many calls the bar has room for; a phone starts with one. */
const CALLS_SHOWN = 3;

function LiveVenue({ plan, waiting, canEdit, numbers, steps, takeOrder }: { plan: FloorPlan; waiting: boolean } & Omit<Props, 'fallback'>) {
  const { t } = useTranslation(['floorPlan', 'common']);
  const navigate = useNavigate();
  const alerts = useVenueAlerts();
  const byTable = useMemo(() => firstAlertByTable(alerts), [alerts]);
  const now = useNow();
  const name = useVenueName();
  const place = useBranchPlace();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [allCalls, setAllCalls] = useState(false);
  const zones = useMemo(() => plan.zones.map(withShell), [plan.zones]);

  const tables = [...plan.zones.flatMap((z) => z.tables), ...plan.unplacedTables];
  const selected = tables.find((tb) => tb.id === selectedId) ?? null;
  const count = (s: TableStatus) => tables.filter((tb) => tb.status === s).length;

  const counts = (className: string) => (
    <dl className={`text-sm text-slate-600 ${className}`}>
      {[TableStatus.OCCUPIED, TableStatus.AVAILABLE, TableStatus.RESERVED].map((s) => (
        <div key={s} className="flex flex-row-reverse justify-end gap-1 whitespace-nowrap">
          <dt>{getTableStatusLabel(s, t)}</dt>
          <dd className="font-semibold tabular-nums text-slate-900">{count(s)}</dd>
        </div>
      ))}
    </dl>
  );
  const call = (a: TableAlert, className: string) => (
    <li key={a.id} className="min-w-0">
      <button
        type="button"
        onClick={() => setSelectedId(a.tableId)}
        className={`flex w-full items-center gap-2 whitespace-nowrap text-start ${className}`}
      >
        <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${CALL_DOT[a.kind]}`} aria-hidden />
        <strong className="font-semibold">{t('floorPlan:panel.table', { number: a.tableNumber })}</strong>
        <span className="truncate text-slate-600">{t(`floorPlan:panel.calls.${a.kind}`)}</span>
        <span className="ms-auto ps-1 text-sm tabular-nums text-slate-500">{t('floorPlan:panel.minutes', { n: minutesSince(a.since, now) })}</span>
      </button>
    </li>
  );
  const calm = <p className="py-2.5 text-slate-600">{t('floorPlan:panel.calm')}</p>;

  /** On a phone: the call that waits longest, and the rest a tap away. */
  const card = (
    <div className="px-4 py-1">
      {alerts.length === 0 ? calm : (
        <ul aria-label={t('floorPlan:panel.waiting')} className="max-h-[40vh] divide-y divide-slate-200 overflow-y-auto">
          {(allCalls ? alerts : alerts.slice(0, 1)).map((a) => call(a, 'min-h-12'))}
        </ul>
      )}
      <div className="flex min-h-11 items-center justify-between gap-2 border-t border-slate-200">
        {counts('flex min-w-0 gap-x-3 overflow-hidden')}
        {alerts.length > 1 && (
          <button
            type="button"
            aria-expanded={allCalls}
            onClick={() => setAllCalls((v) => !v)}
            className="flex min-h-11 shrink-0 items-center gap-1 whitespace-nowrap text-sm font-semibold text-primary-600"
          >
            {allCalls ? t('floorPlan:panel.fewer') : t('floorPlan:panel.moreCalls', { n: alerts.length - 1 })}
            {allCalls ? <ChevronDown className="h-4 w-4" aria-hidden /> : <ChevronUp className="h-4 w-4" aria-hidden />}
          </button>
        )}
      </div>
    </div>
  );
  const bar = (
    <div className="flex items-center gap-5 px-4 py-3 md:px-6 lg:gap-9">
      {numbers}
      {counts('grid shrink-0 leading-snug max-lg:hidden')}
      {alerts.length === 0 ? (
        <div className="flex-1">{calm}</div>
      ) : (
        <ul aria-label={t('floorPlan:panel.waiting')} className="grid min-w-0 flex-1 auto-cols-fr grid-flow-col gap-2.5">
          {alerts.slice(0, CALLS_SHOWN).map((a) => call(a, 'min-h-14 rounded-lg bg-slate-50 px-3.5 hover:bg-slate-100 max-xl:flex-wrap max-xl:gap-y-0 max-xl:py-1.5'))}
        </ul>
      )}
      {alerts.length > CALLS_SHOWN && (
        <span className="shrink-0 text-sm text-slate-600">+{alerts.length - CALLS_SHOWN}</span>
      )}
      {takeOrder}
    </div>
  );

  return (
    <VenueStage
      zones={zones}
      name={name}
      selectedId={selectedId}
      alerts={byTable}
      waiting={waiting}
      onTableClick={(tb) => setSelectedId((cur) => (cur === tb.id ? null : tb.id))}
      onLeaveTable={() => setSelectedId(null)}
      note={canEdit && <LocationInvite className="bg-white text-slate-900 shadow-lg" />}
      menu={canEdit ? [
        { icon: Pencil, label: t('floorPlan:panel.edit'), onSelect: () => navigate('/admin/tables?view=edit') },
        ...(place ? [{
          icon: MapPin,
          label: t(place.place ? 'floorPlan:arrival.editLocation' : 'floorPlan:arrival.addLocation'),
          onSelect: place.edit,
        }] : []),
      ] : []}
      hud={(narrow) => (
        <div className="flex flex-col items-start gap-1">
          {narrow
            ? <>{name && <PageTitle>{name}</PageTitle>}{numbers}</>
            : name && !selected && <h1 className="font-heading text-[1.4rem] font-semibold leading-tight">{name}</h1>}
          {steps}
          {canEdit && plan.unplacedTables.length > 0 && (
            <Link to="/admin/tables?view=edit" className="py-1.5 text-sm font-medium underline underline-offset-4">
              {t('floorPlan:unplaced', { count: plan.unplacedTables.length })}
            </Link>
          )}
          {place?.editor}
        </div>
      )}
      dock={(narrow) => (narrow ? card : bar)}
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

/** No venue yet: a living example, and the setup one tap away. */
function SampleVenue({ plan, waiting, steps, onLater }: { plan: FloorPlan; waiting: boolean; onLater: () => void } & Pick<Props, 'steps'>) {
  const { t } = useTranslation(['floorPlan', 'common']);
  const queryClient = useQueryClient();
  const name = useVenueName();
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
    <section className="absolute inset-0 overflow-hidden bg-gradient-to-b from-slate-200 to-background text-slate-900" aria-label={t('floorPlan:panel.sampleTitle')} data-tour="dashboard-container" data-stage="">
      {!noPicture && !setup && !waiting && (
        <div className="absolute inset-0" aria-hidden>
          <Venue3D alive inPlace dayTime="day" zones={zones} focusZoneId={null} focusLevel={0} name={name} inset={inset} fallback={null} onUnavailable={() => setNoPicture(true)} />
        </div>
      )}
      {!noPicture && <span className="absolute top-3 right-3 rounded-chip bg-white px-2.5 py-1 text-xs font-medium">{t('floorPlan:panel.sample')}</span>}
      <div className="absolute z-10 inset-x-3 bottom-3 sm:inset-x-auto sm:left-6 sm:bottom-auto sm:top-1/2 sm:-translate-y-1/2 sm:w-96 flex flex-col items-start gap-2">
        <div className="rounded-3xl bg-white p-5 shadow-lg sm:p-7">
          <h1 className="font-heading text-2xl font-semibold leading-tight sm:text-3xl">{t('floorPlan:panel.sampleTitle')}</h1>
          <p className="mt-2 sm:mt-3 text-sm sm:text-base text-slate-600">{t('floorPlan:panel.sampleBody')}</p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button variant="primary" onClick={() => setSetup(true)}>
              <Box className="w-4 h-4 mr-2" /> {t('floorPlan:venue.create')}
            </Button>
            <Button variant="outline" onClick={onLater}>{t('floorPlan:panel.later')}</Button>
          </div>
        </div>
        {steps}
      </div>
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
