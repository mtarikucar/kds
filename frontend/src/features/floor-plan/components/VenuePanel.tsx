import { Suspense, useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Box, MapPin, Pencil, ShoppingCart } from 'lucide-react';
import { toast } from 'sonner';
import { useQueryClient } from '@tanstack/react-query';
import { FloorZoneKind, TableStatus, type FloorPlan } from '../../../types';
import { lazyWithReload } from '../../../utils/lazyWithReload';
import { LANDING_ATTRIBUTE } from '../../arrival/ArrivalHost';
import { canFly, useArrivalStore } from '../../arrival/arrivalStore';
import { useLandOnEntry, useVenuePlaces } from '../../arrival/useVenuePlace';
import { useBranchScopeStore } from '../../../store/branchScopeStore';
import Button from '../../../components/ui/Button';
import { useGetPosSettings } from '../../pos/posApi';
import { useFloorPlan } from '../floorPlanApi';
import { useVenueAlerts } from '../useVenueAlerts';
import { firstAlertByTable, minutesSince } from '../venueAlerts';
import Venue3D from '../venue3d/Venue3D';
import { generateVenue } from '../venue3d/venueGenerator';
import { toZones } from '../venue3d/previewZones';
import LiveFloorMap from './LiveFloorMap';
import QuickSetup from './QuickSetup';
import VenueTableCard, { ALERT_ICON, useNow } from './VenueTableCard';

const VenueLocationModal = lazyWithReload(() => import('../../arrival/VenueLocationModal'));

const MAP_HEIGHT = 'h-[clamp(22rem,64dvh,52rem)]';
const LATER_KEY = 'floorPlan.sampleHidden';

interface Props {
  /** May design the venue (owner, manager). */
  canEdit: boolean;
  /** Shown instead when there is no venue to show. */
  fallback: ReactNode;
  /** Goes under the live venue. */
  children?: ReactNode;
}

/**
 * The venue as the heart of the dashboard: the live map in 3D (or 2D), what
 * each table is waiting for, and a card to act on a table without leaving.
 */
export default function VenuePanel({ canEdit, fallback, children }: Props) {
  const { data: plan, isError } = useFloorPlan();
  const { data: pos } = useGetPosSettings();
  useLandOnEntry();
  if (isError) return <>{fallback}</>;
  if (!plan) return <div className={`${MAP_HEIGHT} mb-4 shrink-0 rounded-2xl bg-slate-100 animate-pulse`} />;
  if (plan.zones.length > 0) {
    return (
      <>
        <LiveVenue plan={plan} canEdit={canEdit} />
        {children}
      </>
    );
  }
  return (
    <>
      {canEdit && !pos?.enableTablelessMode && <SampleVenue plan={plan} />}
      {fallback}
    </>
  );
}

function LiveVenue({ plan, canEdit }: { plan: FloorPlan; canEdit: boolean }) {
  const { t } = useTranslation(['floorPlan', 'common']);
  const alerts = useVenueAlerts();
  const byTable = useMemo(() => firstAlertByTable(alerts), [alerts]);
  const now = useNow();
  // While the camera is in the air the graphics chip belongs to the city.
  const inTheAir = useArrivalStore((s) => !!s.flight && !s.landed);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const tables = [...plan.zones.flatMap((z) => z.tables), ...plan.unplacedTables];
  const selected = tables.find((tb) => tb.id === selectedId) ?? null;
  const count = (s: TableStatus) => tables.filter((tb) => tb.status === s).length;
  const stats = [
    { label: t('floorPlan:panel.occupied'), value: `${count(TableStatus.OCCUPIED)}/${tables.length}` },
    { label: t('floorPlan:panel.reserved'), value: count(TableStatus.RESERVED) },
    { label: t('floorPlan:panel.openOrders'), value: tables.reduce((n, tb) => n + tb.activeOrderCount, 0) },
  ];

  return (
    <section className="mb-4 shrink-0" aria-label={t('floorPlan:panel.title')}>
      <div className="mb-2 flex flex-wrap items-center gap-x-5 gap-y-2">
        <h2 className="text-lg font-bold text-slate-900">{t('floorPlan:panel.title')}</h2>
        <dl className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          {stats.map((s) => (
            <div key={s.label} className="flex items-baseline gap-1.5">
              <dt className="text-slate-500">{s.label}</dt>
              <dd className="font-semibold text-slate-900 tabular-nums">{s.value}</dd>
            </div>
          ))}
        </dl>
        <div className="ml-auto flex gap-2">
          {canEdit && <LocationButton />}
          {canEdit && (
            <Link to="/admin/tables?view=edit" className="h-10 px-3 rounded-xl border border-slate-200 bg-white text-sm text-slate-700 flex items-center gap-1.5 hover:bg-slate-50">
              <Pencil className="w-4 h-4" /> {t('floorPlan:panel.edit')}
            </Link>
          )}
          <Link to="/pos" className="h-10 px-4 rounded-xl bg-slate-900 text-white text-sm font-semibold flex items-center gap-2 hover:bg-slate-800">
            <ShoppingCart className="w-4 h-4" /> {t('common:navigation.pos')}
          </Link>
        </div>
      </div>

      {alerts.length > 0 && (
        <ul className="mb-2 flex gap-2 overflow-x-auto pb-1" aria-label={t('floorPlan:panel.waiting')}>
          {alerts.map((a) => {
            const Icon = ALERT_ICON[a.kind];
            return (
              <li key={a.id} className="shrink-0">
                <button
                  type="button"
                  onClick={() => setSelectedId(a.tableId)}
                  className="h-10 px-3 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-sm flex items-center gap-2 hover:bg-amber-100"
                >
                  <Icon className="w-4 h-4" />
                  <strong>{t('floorPlan:panel.table', { number: a.tableNumber })}</strong>
                  {t(`floorPlan:panel.calls.${a.kind}`)}
                  <span className="text-amber-700">{t('floorPlan:panel.minutes', { n: minutesSince(a.since, now) })}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <div className={`${MAP_HEIGHT} rounded-2xl border border-slate-200 bg-white overflow-hidden`} {...{ [LANDING_ATTRIBUTE]: '' }}>
        {!inTheAir && <LiveFloorMap
          preferredView="3d"
          viewKey="dashboard.venueView"
          startWhole
          inPage
          selectedId={selectedId}
          alerts={byTable}
          onTableClick={(tb) => setSelectedId((cur) => (cur === tb.id ? null : tb.id))}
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
        </LiveFloorMap>}
      </div>
      {canEdit && plan.unplacedTables.length > 0 && (
        <Link to="/admin/tables?view=edit" className="mt-1.5 inline-block text-xs text-slate-500 underline hover:text-slate-700">
          {t('floorPlan:unplaced', { count: plan.unplacedTables.length })}
        </Link>
      )}
    </section>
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
        title={place ? undefined : t('floorPlan:arrival.addHint')}
        onClick={() => setOpen(true)}
        className={`h-10 px-3 rounded-xl border text-sm flex items-center gap-1.5 ${
          place ? 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50' : 'border-orange-300 bg-orange-50 text-orange-800 hover:bg-orange-100'
        }`}
      >
        <MapPin className="w-4 h-4" /> {t(place ? 'floorPlan:arrival.editLocation' : 'floorPlan:arrival.addLocation')}
      </button>
      {open && (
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
      )}
    </>
  );
}

/** No venue yet: a living example, and the setup form one tap away. */
function SampleVenue({ plan }: { plan: FloorPlan }) {
  const { t } = useTranslation(['floorPlan', 'common']);
  const queryClient = useQueryClient();
  const [setup, setSetup] = useState(false);
  const [noPicture, setNoPicture] = useState(false);
  const [hidden, setHidden] = useState(() => {
    try {
      return localStorage.getItem(LATER_KEY) === '1';
    } catch {
      return false;
    }
  });
  const zones = useMemo(() => {
    const floor = { kind: FloorZoneKind.INDOOR, width: 11, depth: 8, tableCount: 11, level: 0, name: 'sample' };
    const { floors, adopted } = generateVenue({ template: 'CAFE', floors: [floor], unplaced: [], takenNumbers: [] });
    // A few guests, so that it reads as a place at work.
    return toZones(floors, adopted).map((z) => ({
      ...z,
      tables: z.tables.map((tb, i) => ({
        ...tb,
        status: i % 3 === 1 ? TableStatus.OCCUPIED : i === 5 ? TableStatus.RESERVED : TableStatus.AVAILABLE,
      })),
    }));
  }, []);
  if (hidden) return null;

  const later = () => {
    setHidden(true);
    try {
      localStorage.setItem(LATER_KEY, '1');
    } catch {
      /* private mode: it comes back next time */
    }
  };

  return (
    <section className="mb-4 shrink-0 rounded-2xl border border-slate-200 bg-white overflow-hidden flex flex-col lg:flex-row" aria-label={t('floorPlan:panel.sampleTitle')}>
      <div className="p-5 lg:p-7 lg:w-96 shrink-0 flex flex-col justify-center">
        <h2 className="text-2xl font-bold text-slate-900">{t('floorPlan:panel.sampleTitle')}</h2>
        <p className="mt-2 text-slate-600">{t('floorPlan:panel.sampleBody')}</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Button variant="primary" onClick={() => setSetup(true)}>
            <Box className="w-4 h-4 mr-2" /> {t('floorPlan:venue.create')}
          </Button>
          <Button variant="outline" onClick={later}>{t('floorPlan:panel.later')}</Button>
        </div>
      </div>
      {!noPicture && (
        <div className="relative h-64 lg:h-96 flex-1 min-w-0">
          {/* A picture, not a map: the page scrolls right over it. */}
          <div className="h-full pointer-events-none" aria-hidden>
            <Venue3D zones={zones} focusZoneId={null} fallback={null} onUnavailable={() => setNoPicture(true)} />
          </div>
          <span className="absolute top-3 right-3 rounded-full bg-slate-900/80 text-white text-xs px-3 py-1">{t('floorPlan:panel.sample')}</span>
        </div>
      )}
      <QuickSetup
        isOpen={setup}
        onClose={() => setSetup(false)}
        plan={plan}
        onCreated={() => {
          setSetup(false);
          queryClient.invalidateQueries({ queryKey: ['floorPlan'] });
        }}
      />
    </section>
  );
}
