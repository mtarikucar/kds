import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Building2, Layers, Maximize2, Minimize2, Moon, Sun, Trees } from 'lucide-react';
import { FloorZoneKind, type FloorPlanTable, type FloorZone } from '../../../types';
import { LANDING_ATTRIBUTE } from '../../arrival/ArrivalHost';
import { freeCorners, useColumnReach, useElementSize } from '../useElementSize';
import { useIsPhone } from '../useIsPhone';
import { useLiveView } from '../useLiveView';
import type { AlertKind } from '../venueAlerts';
import Venue3D from '../venue3d/Venue3D';
import type { DayTime } from '../venue3d/Venue3DCanvas';
import { eveningAt } from '../venue3d/daylight';
import LivePlan2D from './LivePlan2D';
import { No3DNote } from './LiveFloorMap';

/** Panels over the picture. Solid on purpose: blurring a moving scene is dear. */
export const GLASS = 'bg-white/[.94] shadow-[0_6px_24px_-6px_rgba(44,18,38,.35)] ring-1 ring-[#2c1226]/[.06]';

/** What the camera looks at: one area, one storey, or the whole building. */
interface Focus {
  zoneId: string | null;
  level: number | null;
}

interface Props {
  zones: FloorZone[];
  /** For the board on the back wall. */
  name?: string;
  selectedId: string | null;
  alerts?: ReadonlyMap<string, AlertKind>;
  onTableClick: (table: FloorPlanTable) => void;
  /** The picture itself has to wait: an arrival is still in the air. */
  waiting?: boolean;
  /** Top left: name, numbers, calls. */
  hud: ReactNode;
  /** Along the bottom. */
  dock: ReactNode;
  /** Small buttons next to the view switch. */
  tools?: ReactNode;
  /** The card of the selected table. */
  children?: ReactNode;
}

/** Below this width the panels go over each other instead of side by side. */
const NARROW = 640;
/** Below this one they still do, but in few words. */
const TIGHT = 900;
/** The columns of panels stand this far off the corners (`left-3`, `right-3`, `top-3`). */
const EDGE = 12;

const button = 'h-11 min-w-11 px-3 flex items-center justify-center gap-2 text-sm font-semibold transition-colors';
const quiet = 'text-[#2c1226]/75 hover:text-[#2c1226] hover:bg-[#2c1226]/[.06]';
const chosen = 'bg-[#2c1226] text-white';

/**
 * The venue across the whole dashboard: the live scene fills the page and
 * everything else floats on top of it, the way a game shows its world.
 */
export default function VenueStage({ zones, name, selectedId, alerts, onTableClick, waiting, hud, dock, tools, children }: Props) {
  const { t } = useTranslation(['floorPlan', 'common']);
  const phone = useIsPhone();
  const { ref, size } = useElementSize();
  const { ref: hudRef, panels: left } = useColumnReach('left', EDGE);
  const { ref: railRef, panels: right } = useColumnReach('right', EDGE);
  // Next to an open side menu a tablet leaves no more room than a phone has.
  const narrow = size.width > 0 ? size.width < NARROW : phone;
  const levels = useMemo(() => [...new Set(zones.map((z) => z.level))].sort((a, b) => b - a), [zones]);
  const ground = levels.includes(0) ? 0 : levels[levels.length - 1] ?? 0;
  const [focus, setFocus] = useState<Focus>({ zoneId: null, level: ground });
  const [dayTime, setDayTime] = useState<DayTime>('auto');
  const [full, setFull] = useState(false);
  const { view, change, no3d, dismiss, insist, leave3d } = useLiveView('dashboard.venueView', '3d');

  // Picking a table elsewhere on the page has to show it here.
  const selectedZone = zones.find((z) => z.tables.some((tb) => tb.id === selectedId));
  useEffect(() => {
    if (!selectedZone) return;
    setFocus((f) => {
      const inView = f.zoneId ? f.zoneId === selectedZone.id : f.level === selectedZone.level;
      return inView ? f : { zoneId: null, level: selectedZone.level };
    });
    // Only a new pick moves the view, not every fresh copy of the plan.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, selectedZone?.id]);

  useEffect(() => {
    if (!full) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setFull(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [full]);

  // The chosen area may have been deleted in the editor meanwhile.
  const zoneId = zones.some((z) => z.id === focus.zoneId) ? focus.zoneId : null;
  const is3d = view === '3d';
  const flat = selectedZone ?? zones.find((z) => z.id === zoneId) ?? zones.find((z) => z.level === focus.level) ?? zones[0];
  const evening = dayTime === 'auto' ? eveningAt(new Date()) > 0.5 : dayTime === 'evening';
  const selectedIds = useMemo(() => new Set(selectedId ? [selectedId] : []), [selectedId]);
  const callText = { order: t('floorPlan:panel.calls.order'), bill: t('floorPlan:panel.calls.bill'), waiter: t('floorPlan:panel.calls.waiter') };
  // Nothing may lie over the venue: it goes beside the panels or below them.
  const underPanels = Math.min(200, size.height * 0.32);
  const overBar = narrow && zones.length > 1 ? 136 : 84;
  const inset = narrow ? { top: underPanels, bottom: selectedId ? 330 : overBar } : { top: 44, bottom: overBar };
  const panels = useMemo(() => (narrow ? undefined : { left, right }), [narrow, left, right]);
  const corners = freeCorners(left, 0);
  const flatInsets = narrow
    ? [{ top: Math.min(corners[corners.length - 1].top, size.height * 0.4), right: 0, bottom: overBar, left: 0 }]
    : corners.map((c) => ({ top: Math.max(8, c.top), right: 124, bottom: overBar, left: c.left }));

  const isShown = (z: FloorZone) => (is3d ? (zoneId ? z.id === zoneId : focus.level === null || z.level === focus.level) : z.id === flat?.id);
  const pick = (z: FloorZone) => {
    const alone = zones.filter((o) => o.level === z.level).length === 1;
    // A second tap steps back to everything on that storey.
    setFocus(alone || (is3d && zoneId === z.id) ? { zoneId: null, level: z.level } : { zoneId: z.id, level: z.level });
  };
  const whole = zoneId === null && focus.level === null;

  const row = `${button} ${narrow ? 'shrink-0' : '!justify-start max-w-44'}`;
  const floors = zones.length > 1 && (
    <nav
      className={`flex rounded-2xl ${narrow ? 'max-w-full overflow-x-auto [scrollbar-width:none]' : 'flex-col overflow-hidden'} ${GLASS}`}
      aria-label={t('floorPlan:venue.floors')}
    >
      {is3d && levels.length > 1 && (
        <button type="button" aria-pressed={whole} onClick={() => setFocus({ zoneId: null, level: null })} className={`${row} ${whole ? chosen : quiet}`}>
          <Layers className="w-4 h-4 shrink-0" /> {t('floorPlan:venue.wholeBuilding')}
        </button>
      )}
      {/* Like the panel of a lift: the top storey first. */}
      {levels.flatMap((l) => zones.filter((z) => z.level === l)).map((z) => {
        const on = isShown(z) && !whole;
        const Icon = z.kind === FloorZoneKind.OUTDOOR ? Trees : Building2;
        const calling = z.tables.some((tb) => alerts?.has(tb.id));
        return (
          <button key={z.id} type="button" aria-pressed={on} onClick={() => pick(z)} className={`${row} ${on ? chosen : quiet}`}>
            <Icon className="w-4 h-4 shrink-0" />
            <span className="truncate">{z.name}</span>
            {calling && <span className="ml-auto h-2.5 w-2.5 shrink-0 rounded-full bg-[#c2185b]" aria-hidden />}
          </button>
        );
      })}
    </nav>
  );

  const plan2d = flat && <LivePlan2D zone={flat} selectedId={selectedId} alerts={alerts} insets={flatInsets} onTableClick={onTableClick} />;

  return (
    <section
      aria-label={t('floorPlan:panel.title')}
      data-tour="dashboard-container"
      {...{ [LANDING_ATTRIBUTE]: '' }}
      data-tight={!narrow && size.width > 0 && size.width < TIGHT ? '' : undefined}
      className={`group/stage ${full ? 'fixed inset-0 z-[60]' : 'absolute inset-0'} overflow-hidden bg-[#f6dcc4] text-[#2c1226]`}
      // The card of a table stands on top of the bar.
      style={{ '--stage-bar': `${overBar + 20}px` } as CSSProperties}
    >
      <div ref={ref} className="absolute inset-0">
        {waiting || !size.width ? null : is3d ? (
          <Venue3D
            alive
            zones={zones}
            focusZoneId={zoneId}
            focusLevel={focus.level}
            name={name}
            dayTime={dayTime}
            inset={inset}
            panels={panels}
            onTableClick={onTableClick}
            fallback={plan2d}
            selectedIds={selectedIds}
            alerts={alerts}
            callText={callText}
            insist={insist}
            onUnavailable={leave3d}
          />
        ) : (
          plan2d
        )}
        {/* A little darker at the rim, so that the panels and the middle stand out. */}
        {is3d && <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(120%_90%_at_50%_48%,transparent_62%,rgba(44,18,38,.26))]" aria-hidden />}
      </div>

      <div ref={hudRef} className={`absolute z-10 left-3 top-3 ${narrow ? 'right-[7.5rem]' : 'max-w-[min(30rem,calc(100%-20rem))]'} pointer-events-none [&>*]:pointer-events-auto`}>{hud}</div>

      <div ref={railRef} className="absolute z-10 right-3 top-3">
        <div className="flex flex-col items-end gap-2">
          <div className={`flex items-center gap-2 ${narrow ? 'flex-col items-end' : 'flex-row-reverse'}`}>
            <div className={`flex overflow-hidden rounded-2xl ${GLASS}`} role="group" aria-label={t('floorPlan:venue.view')}>
              {(['2d', '3d'] as const).map((v) => (
                <button key={v} type="button" onClick={() => change(v)} aria-pressed={view === v} className={`${button} ${view === v ? chosen : quiet}`}>
                  {v.toUpperCase()}
                </button>
              ))}
            </div>
            <div className={`flex overflow-hidden rounded-2xl ${GLASS}`}>
              {is3d && (
                <Tool
                  label={t(evening ? 'floorPlan:panel.toDay' : 'floorPlan:panel.toEvening')}
                  onClick={() => setDayTime(evening ? 'day' : 'evening')}
                >
                  {evening ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
                </Tool>
              )}
              <Tool label={t(full ? 'floorPlan:live.exitFullscreen' : 'floorPlan:live.fullscreen')} onClick={() => setFull((f) => !f)}>
                {full ? <Minimize2 className="w-5 h-5" /> : <Maximize2 className="w-5 h-5" />}
              </Tool>
            </div>
            {tools}
          </div>

          {!narrow && floors}
        </div>
      </div>

      {no3d && <No3DNote reason={no3d} onClose={dismiss} className={narrow ? 'bottom-36' : 'bottom-28'} />}
      {/* The version badge of the shell sits in the corner on wide screens. */}
      <div className="absolute z-10 inset-x-0 bottom-0 flex flex-col items-center gap-2 px-3 pb-3 md:pr-32 pointer-events-none [&>*]:pointer-events-auto">
        {narrow && floors}
        {dock}
      </div>
      {children}
    </section>
  );
}

/** Icon button in the corner of the stage. */
export function Tool({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" title={label} aria-label={label} onClick={onClick} className={`${button} ${quiet}`}>
      {children}
    </button>
  );
}
