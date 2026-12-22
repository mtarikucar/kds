import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Layers, Loader2, Map as MapIcon, Maximize2, Minimize2, X } from 'lucide-react';
import { useFloorPlan } from '../floorPlanApi';
import { useFloorPlanSocket } from '../useFloorPlanSocket';
import { useElementSize } from '../useElementSize';
import Venue3D, { type No3DReason } from '../venue3d/Venue3D';
import { FloorPlanTable, TableStatus } from '../../../types';
import { getTableStatusLabel } from '../../../lib/tableStatus';
import FloorCanvas from './FloorCanvas';
import ZoneTabs from './ZoneTabs';
import type { AlertKind } from '../venueAlerts';
import type { EditorElement, EditorTable } from '../floorEditorStore';

type LiveView = '2d' | '3d';
const savedView = (key: string, preferred: LiveView): LiveView => {
  try {
    const v = localStorage.getItem(key);
    return v === '2d' || v === '3d' ? v : preferred;
  } catch {
    return preferred;
  }
};
const saveView = (key: string, view: LiveView) => {
  try {
    localStorage.setItem(key, view);
  } catch {
    /* private mode: the choice just lasts for this visit */
  }
};

const STATUS_DOT: Record<TableStatus, string> = {
  [TableStatus.AVAILABLE]: 'bg-emerald-500',
  [TableStatus.OCCUPIED]: 'bg-red-500',
  [TableStatus.RESERVED]: 'bg-amber-500',
};

/** Lets the page scroll under a finger that starts on the 2D plan. */
const stopOneFinger = (e: React.TouchEvent) => {
  if (e.touches.length === 1) e.stopPropagation();
};

interface Props {
  /** Fired when a table on the live map is tapped (open order, change status…). */
  onTableClick?: (table: FloorPlanTable) => void;
  /** Optional empty-state CTA (e.g. link to the editor) when no zones exist. */
  emptyAction?: React.ReactNode;
  /** What a device shows until someone picks 2D or 3D on it. */
  preferredView?: LiveView;
  /** Where that pick is remembered; each screen has its own. */
  viewKey?: string;
  /** Open on the whole building when it has more than one area. */
  startWhole?: boolean;
  /**
   * The map is one part of a scrolling page: the wheel and a vertical swipe
   * keep scrolling the page, and a button gives the map the full window.
   */
  inPage?: boolean;
  /** Table to light up; its area is brought into view. */
  selectedId?: string | null;
  /** Call sign to float above a table (3D). */
  alerts?: ReadonlyMap<string, AlertKind>;
  /** Drawn over the map, full screen included. */
  children?: React.ReactNode;
}

/**
 * Read-only, real-time floor map, in 2D or 3D (remembered per device). When 3D is
 * impossible or crawls, it goes to 2D by itself and says so. Renders the designed plan (zones + elements
 * + tables) with live status colors + active-order badges, kept fresh over
 * sockets. Tapping a table calls onTableClick. Used by the dashboard, the Tables
 * page and the POS floor.
 */
export default function LiveFloorMap({
  onTableClick,
  emptyAction,
  preferredView = '2d',
  viewKey = 'floorPlan.liveView',
  startWhole = false,
  inPage = false,
  selectedId = null,
  alerts,
  children,
}: Props) {
  const { t } = useTranslation(['floorPlan', 'common']);
  const { data: plan, isLoading } = useFloorPlan();
  useFloorPlanSocket();

  const [activeZoneId, setActiveZoneId] = useState<string | null>(null);
  const [view, setView] = useState<LiveView>(() => savedView(viewKey, preferredView));
  const [whole, setWhole] = useState(startWhole);
  const [no3d, setNo3d] = useState<No3DReason | null>(null);
  const [insist, setInsist] = useState(false);
  const [full, setFull] = useState(false);
  const { ref: wrapRef, size } = useElementSize();

  const changeView = (next: LiveView) => {
    // Picking 3D right after it proved slow means "I know, show it anyway".
    if (next === '3d') setInsist(no3d === 'slow');
    setNo3d(null);
    setView(next);
    saveView(viewKey, next);
  };

  const leave3d = (reason: No3DReason) => {
    setNo3d(reason);
    setView('2d');
    // A one-off failure may try 3D again next time; a weak device should not.
    if (reason !== 'failed') saveView(viewKey, '2d');
  };

  // Picking a table elsewhere on the page has to show it here.
  const selectedZoneId = plan?.zones.find((z) => z.tables.some((tb) => tb.id === selectedId))?.id;
  useEffect(() => {
    if (selectedZoneId) setActiveZoneId(selectedZoneId);
  }, [selectedId, selectedZoneId]);
  const selectedIds = useMemo(() => new Set(selectedId ? [selectedId] : []), [selectedId]);

  useEffect(() => {
    if (!full) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setFull(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [full]);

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

  const zones = plan?.zones ?? [];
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
  const gentle = inPage && !full;
  const showWhole = is3d && whole && zones.length > 1;

  const plan2d = size.width > 0 && (
    <FloorCanvas
      zone={activeZone}
      tables={activeZone.tables as EditorTable[]}
      elements={activeZone.elements as EditorElement[]}
      selection={selectedId ? [{ kind: 'table', id: selectedId }] : []}
      editable={false}
      showGrid={false}
      width={size.width}
      height={size.height}
      onSelect={(sel) => {
        if (sel?.kind === 'table' && onTableClick) {
          const tbl = activeZone.tables.find((x) => x.id === sel.id);
          if (tbl) onTableClick(tbl);
        }
      }}
      onTableDragEnd={() => {}}
      onTableTransformEnd={() => {}}
      onElementDragEnd={() => {}}
      onElementTransformEnd={() => {}}
    />
  );

  return (
    <div className={full ? 'fixed inset-0 z-[60] flex flex-col bg-white' : 'flex flex-col h-full'}>
      <ZoneTabs
        zones={zones}
        activeZoneId={showWhole ? null : activeZone.id}
        editable={false}
        onSelect={(id) => {
          setActiveZoneId(id);
          setWhole(false);
        }}
        onAddZone={() => {}}
        onOpenSettings={() => {}}
      />
      <div
        ref={wrapRef}
        className={`flex-1 min-h-0 relative ${gentle ? '[&_canvas]:!touch-pan-y [&_div]:!touch-pan-y' : ''}`}
        onWheelCapture={gentle ? (e) => !e.ctrlKey && e.stopPropagation() : undefined}
        onTouchStartCapture={gentle && !is3d ? stopOneFinger : undefined}
        onTouchMoveCapture={gentle && !is3d ? stopOneFinger : undefined}
      >
        {is3d ? (
          <Venue3D
            zones={zones}
            focusZoneId={showWhole ? null : activeZone.id}
            onTableClick={onTableClick}
            fallback={plan2d}
            selectedIds={selectedIds}
            alerts={alerts}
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
                onClick={() => changeView(v)}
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
          {inPage && (
            <button
              type="button"
              onClick={() => setFull((f) => !f)}
              aria-label={t(full ? 'floorPlan:live.exitFullscreen' : 'floorPlan:live.fullscreen')}
              title={t(full ? 'floorPlan:live.exitFullscreen' : 'floorPlan:live.fullscreen')}
              className="h-9 w-9 rounded-lg border border-slate-200 bg-white shadow-sm text-slate-600 flex items-center justify-center hover:bg-slate-50"
            >
              {full ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </button>
          )}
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
        {no3d && (
          <div role="status" className="absolute bottom-3 inset-x-3 mx-auto w-fit max-w-[calc(100%-7rem)] flex items-start gap-2 rounded-lg bg-slate-900/90 text-white text-sm px-3 py-2 shadow">
            <span>{t(no3d === 'unsupported' ? 'floorPlan:venue.no3d' : `floorPlan:live.${no3d}`)}</span>
            <button type="button" onClick={() => setNo3d(null)} aria-label={t('common:app.close')} className="p-0.5 opacity-70 hover:opacity-100">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}
        {/* status legend */}
        <div className="absolute top-3 left-3 max-w-[calc(100%-10rem)] flex flex-wrap gap-x-3 gap-y-1 pointer-events-none bg-white/85 backdrop-blur rounded-lg px-3 py-1.5 shadow-sm text-xs">
          {(Object.keys(STATUS_DOT) as TableStatus[]).map((s) => (
            <span key={s} className="flex items-center gap-1.5 text-slate-600">
              <span className={`w-2.5 h-2.5 rounded-full ${STATUS_DOT[s]}`} />
              {getTableStatusLabel(s, t)}
            </span>
          ))}
        </div>
        {children}
      </div>
    </div>
  );
}
