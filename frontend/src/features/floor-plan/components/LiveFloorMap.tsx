import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Layers, Loader2, Map as MapIcon, X } from 'lucide-react';
import { useFloorPlan } from '../floorPlanApi';
import { useElementSize } from '../useElementSize';
import { useFloorPlanSocket } from '../useFloorPlanSocket';
import { useLabelWords } from '../useLabelWords';
import { useLiveView } from '../useLiveView';
import { useVenueAlerts } from '../useVenueAlerts';
import { firstAlertByTable } from '../venueAlerts';
import { withShell } from '../shell';
import Venue3D from '../venue3d/Venue3D';
import { FloorPlanTable, TableStatus } from '../../../types';
import { getTableStatusLabel } from '../../../lib/tableStatus';
import LivePlan2D from './LivePlan2D';
import ZoneTabs from './ZoneTabs';

const STATUS_DOT: Record<TableStatus, string> = {
  [TableStatus.AVAILABLE]: 'bg-emerald-500',
  [TableStatus.OCCUPIED]: 'bg-red-500',
  [TableStatus.RESERVED]: 'bg-amber-500',
};

/** The legend and the buttons lie over the top corners: a plan goes below them or between them. */
const FREE = [{ top: 56, right: 8, bottom: 8, left: 8 }, { top: 8, right: 116, bottom: 8, left: 232 }];
/** Narrower than this, the venue in 3D goes below them too. */
const NARROW = 640;

interface Props {
  /** Fired when a table on the live map is tapped (open order, change status…). */
  onTableClick?: (table: FloorPlanTable) => void;
  /** Optional empty-state CTA (e.g. link to the editor) when no zones exist. */
  emptyAction?: React.ReactNode;
}

/**
 * Read-only, real-time floor map, in 2D or 3D. Renders the designed plan (zones
 * + elements + tables) with live status colors, active-order badges and what
 * the tables are calling for, kept fresh over sockets. Tapping a table calls onTableClick. Used by the Tables
 * page and the POS floor; the dashboard has its own, bigger `VenueStage`.
 */
export default function LiveFloorMap({ onTableClick, emptyAction }: Props) {
  const { t } = useTranslation(['floorPlan', 'common']);
  const { data: plan, isLoading } = useFloorPlan();
  useFloorPlanSocket();

  const [activeZoneId, setActiveZoneId] = useState<string | null>(null);
  const [whole, setWhole] = useState(false);
  const { ref, size } = useElementSize();
  const words = useLabelWords();
  const calls = useVenueAlerts();
  const alerts = useMemo(() => firstAlertByTable(calls), [calls]);
  const { view, change, no3d, dismiss, insist, leave3d } = useLiveView('floorPlan.liveView', '2d');
  const zones = useMemo(() => (plan?.zones ?? []).map(withShell), [plan?.zones]);

  // `!plan` covers the branch-unresolved case: useFloorPlan is enabled:!!branchId,
  // so while branchId is null the query is idle (isLoading false) with no data —
  // show the loader, not the misleading "no zones designed yet" empty state.
  if (isLoading || !plan) {
    return (
      <div className="flex items-center justify-center h-full text-slate-400">
        <Loader2 className="w-5 h-5 animate-spin mr-2" /> {t('floorPlan:loading')}
      </div>
    );
  }

  if (zones.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center h-full text-center text-slate-400 gap-3 px-6">
        <MapIcon className="w-10 h-10 text-slate-300" />
        <p>{t('floorPlan:noZonesLive')}</p>
        {emptyAction}
      </div>
    );
  }

  const activeZone = zones.find((z) => z.id === activeZoneId) ?? zones[0];
  const is3d = view === '3d';
  const showWhole = is3d && whole && zones.length > 1;
  const plan2d = <LivePlan2D zone={activeZone} alerts={alerts} insets={FREE} onTableClick={onTableClick} />;

  return (
    <div className="flex flex-col h-full">
      <ZoneTabs
        zones={zones}
        activeZoneId={showWhole ? null : activeZone.id}
        alerts={alerts}
        editable={false}
        onSelect={(id) => {
          setActiveZoneId(id);
          setWhole(false);
        }}
        onAddZone={() => {}}
        onOpenSettings={() => {}}
      />
      <div ref={ref} className="flex-1 min-h-0 relative">
        {is3d ? (
          <Venue3D
            alive
            zones={zones}
            focusZoneId={showWhole ? null : activeZone.id}
            alerts={alerts}
            inset={{ top: size.width < NARROW ? 88 : 0 }}
            onTableClick={onTableClick}
            {...words}
            fallback={plan2d}
            insist={insist}
            onUnavailable={leave3d}
          />
        ) : (
          plan2d
        )}
        <div className="absolute top-3 right-3 flex flex-col items-end gap-2">
          <div className="flex rounded-lg border border-slate-200 bg-white shadow-sm overflow-hidden" role="group" aria-label={t('floorPlan:venue.view')}>
            {(['2d', '3d'] as const).map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => change(v)}
                aria-pressed={view === v}
                className={[
                  'h-9 px-3.5 text-sm font-medium',
                  view === v ? 'bg-primary-600 text-white' : 'text-slate-600 hover:bg-slate-50',
                ].join(' ')}
              >
                {v.toUpperCase()}
              </button>
            ))}
          </div>
          {is3d && zones.length > 1 && (
            <button
              type="button"
              onClick={() => setWhole((w) => !w)}
              aria-pressed={showWhole}
              className={[
                'h-9 px-3 rounded-lg border shadow-sm text-sm flex items-center gap-1.5',
                showWhole ? 'bg-slate-900 border-slate-900 text-white' : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50',
              ].join(' ')}
            >
              <Layers className="w-4 h-4" /> {t('floorPlan:venue.wholeBuilding')}
            </button>
          )}
        </div>
        {no3d && <No3DNote reason={no3d} onClose={dismiss} className="bottom-3" />}
        {/* status legend */}
        <div className="absolute top-3 left-3 max-w-[calc(100%-10rem)] flex flex-wrap gap-x-3 gap-y-1 pointer-events-none bg-white/85 rounded-lg px-3 py-1.5 shadow-sm text-xs">
          {(Object.keys(STATUS_DOT) as TableStatus[]).map((s) => (
            <span key={s} className="flex items-center gap-1.5 text-slate-600">
              <span className={`w-2.5 h-2.5 rounded-full ${STATUS_DOT[s]}`} />
              {getTableStatusLabel(s, t)}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

/** Why the picture went to 2D by itself. */
export function No3DNote({ reason, onClose, className }: { reason: NonNullable<ReturnType<typeof useLiveView>['no3d']>; onClose: () => void; className: string }) {
  const { t } = useTranslation(['floorPlan', 'common']);
  return (
    <div role="status" className={`absolute z-20 inset-x-3 mx-auto w-fit max-w-[calc(100%-7rem)] flex items-start gap-2 rounded-lg bg-slate-900/90 text-white text-sm px-3 py-2 shadow ${className}`}>
      <span>{t(reason === 'unsupported' ? 'floorPlan:venue.no3d' : `floorPlan:live.${reason}`)}</span>
      <button type="button" onClick={onClose} aria-label={t('common:app.close')} className="p-0.5 opacity-70 hover:opacity-100">
        <X className="w-4 h-4" />
      </button>
    </div>
  );
}
