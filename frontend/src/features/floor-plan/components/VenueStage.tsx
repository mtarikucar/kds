import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Box, Map as MapIcon, Maximize2, Minimize2, Moon, MoreHorizontal, Sun, type LucideIcon } from 'lucide-react';
import type { FloorPlanTable, FloorZone } from '../../../types';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../../../components/ui/dropdown-menu';
import { useElementSize } from '../useElementSize';
import { useIsPhone } from '../useIsPhone';
import { useLabelWords } from '../useLabelWords';
import { useLiveView } from '../useLiveView';
import type { AlertKind } from '../venueAlerts';
import Venue3D from '../venue3d/Venue3D';
import type { DayTime } from '../venue3d/Venue3DCanvas';
import { eveningAt } from '../venue3d/daylight';
import LivePlan2D from './LivePlan2D';
import { No3DNote } from './LiveFloorMap';

/** What the camera looks at: one area, one storey, or the whole building. */
interface Focus {
  zoneId: string | null;
  level: number | null;
}

export interface StageAction {
  icon: LucideIcon;
  label: string;
  onSelect: () => void;
}

interface Props {
  zones: FloorZone[];
  /** For the board on the back wall. */
  name?: string;
  selectedId: string | null;
  alerts?: ReadonlyMap<string, AlertKind>;
  onTableClick: (table: FloorPlanTable) => void;
  /** Somebody goes to another storey or area: time to put the card of the table away. */
  onLeaveTable?: () => void;
  /** The picture itself has to wait: it may come from the sky. */
  waiting?: boolean;
  /** Straight on the picture, top left: whose place this is. */
  hud?: (narrow: boolean) => ReactNode;
  /** What the day asks for: a bar under the picture, on a phone a card on top of it. */
  dock: (narrow: boolean) => ReactNode;
  /** A line along the bottom; it may be empty. */
  note?: ReactNode;
  /** What else can be done here, for the menu in the corner. */
  menu?: StageAction[];
  /** The card of the selected table. */
  children?: ReactNode;
}

/** Below this width the card of a table lies over the picture instead of beside what is looked at. */
const NARROW = 640;
/** Room the card of a table takes: at the side, or at the bottom of a phone. */
const CARD = { right: 366, bottom: 330 };
/** Where the storeys lie in one row, this much of the one before the chosen one shows: there is more that way. */
const PEEK = 36;

/**
 * The venue across the whole dashboard: the live scene fills the page, the
 * words that belong to it are written straight on it, and the day's figures and
 * calls keep to one bar at its foot.
 */
export default function VenueStage({ zones, name, selectedId, alerts, onTableClick, onLeaveTable, waiting, hud, dock, note, menu = [], children }: Props) {
  const { t } = useTranslation(['floorPlan', 'common']);
  const phone = useIsPhone();
  const { ref, size } = useElementSize();
  const { ref: hudRef, size: hudSize } = useElementSize();
  const { ref: footRef, size: footSize } = useElementSize();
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

  // In one row not all of them fit: the chosen ones have to be in sight.
  const strip = useRef<HTMLElement>(null);
  useEffect(() => {
    const row = narrow ? strip.current : null;
    const first = row?.querySelector('[aria-pressed="true"]');
    if (row && first) row.scrollLeft += first.getBoundingClientRect().left - row.getBoundingClientRect().left - PEEK;
  }, [narrow, focus, view, zones.length]);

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
  const words = useLabelWords();
  // On a phone there is no room for the words, a table and its card: the words are away as long as the card is there.
  const away = narrow && !!selectedId;
  const inset = away
    ? { top: 12, right: 0, bottom: CARD.bottom, left: 0 }
    : {
        top: narrow ? Math.min(hudSize.height + 16, size.height * 0.37) : 56,
        right: selectedId ? CARD.right : 0,
        bottom: footSize.height + 12,
        left: 0,
      };

  const isShown = (z: FloorZone) => (is3d ? (zoneId ? z.id === zoneId : focus.level === null || z.level === focus.level) : z.id === flat?.id);
  const go = (to: Focus) => {
    setFocus(to);
    if (selectedId) onLeaveTable?.();
  };
  const pick = (z: FloorZone) => {
    const alone = zones.filter((o) => o.level === z.level).length === 1;
    // A second tap steps back to everything on that storey.
    go(alone || (is3d && zoneId === z.id) ? { zoneId: null, level: z.level } : { zoneId: z.id, level: z.level });
  };
  const whole = zoneId === null && focus.level === null;

  // Words on the picture follow its light.
  const dark = is3d && evening;
  const tab = `tab ${dark ? '!text-[#dccfc6] hover:!text-white' : ''}`;
  const tabOn = `tab-on ${dark ? '!text-white !shadow-[inset_0_-2px_#fff]' : ''}`;
  const tool = `grid h-11 w-11 place-items-center rounded-lg ${dark ? 'hover:bg-white/10' : 'text-slate-600 hover:bg-slate-900/5 hover:text-slate-900'}`;
  const hidden = `transition-[opacity,visibility] duration-200 ${away ? 'invisible opacity-0' : ''}`;
  const lightLabel = t(evening ? 'floorPlan:panel.toDay' : 'floorPlan:panel.toEvening');

  const floors = zones.length > 1 && (
    <nav ref={strip} className="tab-strip min-w-0 motion-safe:scroll-smooth" aria-label={t('floorPlan:venue.floors')}>
      {/* Like the panel of a lift: the top storey first. */}
      {levels.flatMap((l) => zones.filter((z) => z.level === l)).map((z) => {
        const on = isShown(z) && !whole;
        return (
          <button key={z.id} type="button" aria-pressed={on} onClick={() => pick(z)} className={`${tab} ${on ? tabOn : ''}`}>
            <span className="max-w-40 truncate">{z.name}</span>
            {z.tables.some((tb) => alerts?.has(tb.id)) && <span className="h-2 w-2 shrink-0 rounded-full bg-pink-600" aria-hidden />}
          </button>
        );
      })}
      {is3d && levels.length > 1 && (
        <button type="button" aria-pressed={whole} onClick={() => go({ zoneId: null, level: null })} className={`${tab} ${whole ? tabOn : ''}`}>
          {t('floorPlan:venue.wholeBuilding')}
        </button>
      )}
    </nav>
  );
  const tools = (
    <div className="flex shrink-0">
      {is3d && (
        <button
          type="button"
          title={lightLabel}
          aria-label={lightLabel}
          onClick={() => setDayTime(evening ? 'day' : 'evening')}
          className={tool}
        >
          {evening ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
        </button>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger aria-label={t('floorPlan:panel.moreTools')} title={t('floorPlan:panel.moreTools')} className={tool}>
          <MoreHorizontal className="h-5 w-5" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56 text-slate-900">
          {[
            { icon: is3d ? MapIcon : Box, label: t(is3d ? 'floorPlan:panel.show2d' : 'floorPlan:panel.show3d'), onSelect: () => change(is3d ? '2d' : '3d') },
            {
              icon: full ? Minimize2 : Maximize2,
              label: t(full ? 'floorPlan:live.exitFullscreen' : 'floorPlan:live.fullscreen'),
              onSelect: () => setFull((f) => !f),
            },
            ...menu,
          ].map(({ icon: Icon, label, onSelect }) => (
            <DropdownMenuItem key={label} onClick={onSelect}>
              <Icon className="me-2.5 h-5 w-5" aria-hidden />
              {label}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );

  const plan2d = flat && <LivePlan2D zone={flat} selectedId={selectedId} alerts={alerts} insets={[inset]} onTableClick={onTableClick} />;

  return (
    <section
      aria-label={t('floorPlan:panel.title')}
      data-tour="dashboard-container"
      data-stage=""
      className={`${full ? 'ground fixed inset-0 z-[60]' : 'absolute inset-0'} flex flex-col overflow-hidden text-slate-900`}
    >
      <div className={`relative min-h-0 flex-1 overflow-hidden ${dark ? 'bg-[#2b3631] text-[#f4f6f2]' : 'bg-gradient-to-b from-slate-200 to-background'}`}>
        <div ref={ref} className="absolute inset-0">
          {waiting || !size.width ? null : is3d ? (
            <Venue3D
              alive
              inPlace
              zones={zones}
              focusZoneId={zoneId}
              focusLevel={focus.level}
              name={name}
              dayTime={dayTime}
              inset={inset}
              onTableClick={onTableClick}
              fallback={plan2d}
              selectedIds={selectedIds}
              alerts={alerts}
              {...words}
              insist={insist}
              onUnavailable={leave3d}
            />
          ) : (
            plan2d
          )}
        </div>

        <div ref={hudRef} className={`pointer-events-none absolute start-4 top-3 z-10 max-w-[60%] md:start-6 md:top-4 [&_a]:pointer-events-auto [&_button]:pointer-events-auto ${hidden}`}>
          {hud?.(narrow)}
        </div>
        <div className={`absolute end-1 top-1 z-20 flex max-w-[60%] items-center gap-2 md:end-4 md:top-3 ${hidden}`}>
          {!narrow && floors}
          {tools}
        </div>

        {no3d && <No3DNote reason={no3d} onClose={dismiss} className={narrow ? 'bottom-44' : 'bottom-6'} />}
        <div ref={footRef} className={`pointer-events-none absolute inset-x-0 bottom-0 z-10 flex flex-col items-center [&>*]:pointer-events-auto ${hidden}`}>
          <div className="max-w-full px-3 pb-3 empty:hidden">{!away && !no3d && note}</div>
          {narrow && (
            <>
              <div className="flex w-full px-1">{floors}</div>
              <div className="w-full p-2.5 pt-0">
                <div className="rounded-3xl bg-white text-slate-900 shadow-lg">{dock(true)}</div>
              </div>
            </>
          )}
        </div>
        {children && <div className="text-slate-900">{children}</div>}
      </div>
      {!narrow && <div className="shrink-0 border-t border-slate-200 bg-white">{dock(false)}</div>}
    </section>
  );
}
