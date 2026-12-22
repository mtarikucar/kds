import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Layers, Loader2, Map as MapIcon } from 'lucide-react';
import { useFloorPlan } from '../floorPlanApi';
import { useFloorPlanSocket } from '../useFloorPlanSocket';
import { useElementSize } from '../useElementSize';
import Venue3D from '../venue3d/Venue3D';
import { FloorPlanTable, TableStatus } from '../../../types';
import { getTableStatusLabel } from '../../../lib/tableStatus';
import FloorCanvas from './FloorCanvas';
import ZoneTabs from './ZoneTabs';
import type { EditorElement, EditorTable } from '../floorEditorStore';

type LiveView = '2d' | '3d';
const VIEW_KEY = 'floorPlan.liveView';
const savedView = (): LiveView => {
  try {
    return localStorage.getItem(VIEW_KEY) === '3d' ? '3d' : '2d';
  } catch {
    return '2d';
  }
};

const STATUS_DOT: Record<TableStatus, string> = {
  [TableStatus.AVAILABLE]: 'bg-emerald-500',
  [TableStatus.OCCUPIED]: 'bg-red-500',
  [TableStatus.RESERVED]: 'bg-amber-500',
};

interface Props {
  /** Fired when a table on the live map is tapped (open order, change status…). */
  onTableClick?: (table: FloorPlanTable) => void;
  /** Optional empty-state CTA (e.g. link to the editor) when no zones exist. */
  emptyAction?: React.ReactNode;
}

/**
 * Read-only, real-time floor map, in 2D or 3D (remembered per device). Renders the designed plan (zones + elements
 * + tables) with live status colors + active-order badges, kept fresh over
 * sockets. Tapping a table calls onTableClick. Used by the Tables page and the
 * POS floor.
 */
export default function LiveFloorMap({ onTableClick, emptyAction }: Props) {
  const { t } = useTranslation(['floorPlan', 'common']);
  const { data: plan, isLoading } = useFloorPlan();
  useFloorPlanSocket();

  const [activeZoneId, setActiveZoneId] = useState<string | null>(null);
  const [view, setView] = useState<LiveView>(savedView);
  const [whole, setWhole] = useState(false);
  const { ref: wrapRef, size } = useElementSize();

  const changeView = (next: LiveView) => {
    setView(next);
    try {
      localStorage.setItem(VIEW_KEY, next);
    } catch {
      /* private mode: the choice just lasts for this visit */
    }
  };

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
  const showWhole = is3d && whole && zones.length > 1;

  const plan2d = size.width > 0 && (
    <FloorCanvas
      zone={activeZone}
      tables={activeZone.tables as EditorTable[]}
      elements={activeZone.elements as EditorElement[]}
      selection={[]}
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
    <div className="flex flex-col h-full">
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
      <div ref={wrapRef} className="flex-1 min-h-0 relative">
        {is3d ? (
          <Venue3D
            zones={zones}
            focusZoneId={showWhole ? null : activeZone.id}
            onTableClick={onTableClick}
            fallback={plan2d}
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
        {/* status legend */}
        <div className="absolute top-3 left-3 max-w-[calc(100%-10rem)] flex flex-wrap gap-x-3 gap-y-1 pointer-events-none bg-white/85 backdrop-blur rounded-lg px-3 py-1.5 shadow-sm text-xs">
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
