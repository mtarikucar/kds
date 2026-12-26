import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, Eye, Loader2, X } from 'lucide-react';
import { registerSheet } from '../../../components/qr-menu/sheetHistory';
import { cn } from '../../../lib/utils';
import { TableStatus, type AvailableTable, type FloorPlanTable, type FloorZone } from '../../../types';
import LivePlan2D from '../../floor-plan/components/LivePlan2D';
import { BACKDROP } from '../../floor-plan/palette';
import { withShell } from '../../floor-plan/shell';
import Venue3D from '../../floor-plan/venue3d/Venue3D';
import ViewPhoto from '../../venue-view/ViewPhoto';
import type { ScanHandle } from '../../venue-view/ScanView';
import type { GuestVenue } from '../../venue-view/types';
import { mainButton, quietButton } from './GuestShell';

const ScanView = lazy(() => import('../../venue-view/ScanView'));

/** The plan as it is at that time: a table one cannot have carries the sign the staff puts on it. */
export function planFor(zones: FloorZone[], free: ReadonlySet<string>): FloorZone[] {
  return zones.map((z) =>
    withShell({
      ...z,
      tables: z.tables.map((t) => ({
        ...t,
        status: free.has(t.id) ? TableStatus.AVAILABLE : TableStatus.RESERVED,
        activeOrderCount: 0,
      })),
    }),
  );
}

interface Props {
  venue: GuestVenue;
  freeTables: AvailableTable[];
  guests: number;
  /** Party, day and time in words. */
  when: string;
  value: string;
  onPick: (tableId: string) => void;
  onClose: () => void;
}

/**
 * The restaurant across the whole screen, to pick a table in: as a 3D model of
 * its floor plan, and as a scan of the real place when it has one. From a table
 * one can look at what one will see there.
 */
export default function TablePicker3D({ venue, freeTables, guests, when, value, onPick, onClose }: Props) {
  const { t } = useTranslation('reservations');
  const free = useMemo(() => new Set(freeTables.map((x) => x.id)), [freeTables]);
  const zones = useMemo(() => planFor(venue.zones, free), [venue.zones, free]);
  const [broken, setBroken] = useState(false);
  const scan = !broken && venue.scan?.spots.length ? venue.scan : null;
  const [wanted, setWanted] = useState<'scan' | 'plan'>('scan');
  const mode = scan && (wanted === 'scan' || !zones.length) ? 'scan' : 'plan';

  const [picked, setPicked] = useState(value);
  const zoneOf = (id: string) => zones.find((z) => z.tables.some((x) => x.id === id));
  const [zoneId, setZoneId] = useState(
    () => (zoneOf(value) ?? zones.find((z) => z.tables.some((x) => free.has(x.id))) ?? zones[0])?.id,
  );
  const zone = zones.find((z) => z.id === zoneId) ?? zones[0];
  const [flat, setFlat] = useState(false);
  const [photo, setPhoto] = useState(false);
  const [seated, setSeated] = useState(false);
  const walk = useRef<ScanHandle>(null);
  const panel = useRef<HTMLDivElement>(null);

  // Everything one can tap, with what the plan or the booking knows of it.
  const known = useMemo(() => {
    const all = new Map<string, { number: string; capacity: number; place?: string | null }>();
    for (const x of freeTables) all.set(x.id, { number: x.number, capacity: x.capacity, place: x.section });
    for (const z of zones) for (const x of z.tables) all.set(x.id, { number: x.number, capacity: x.capacity, place: z.name });
    return all;
  }, [freeTables, zones]);
  const table = known.get(picked);
  const isFree = free.has(picked);
  const spot = scan?.spots.find((s) => s.tableId === picked);
  const photoUrl = venue.photos[picked];
  const canLook = !!photoUrl || (mode === 'scan' && !!spot);

  const pins = useMemo(
    () =>
      (scan?.spots ?? []).map(({ tableId }) => {
        const x = known.get(tableId);
        const name = `${t('public.table')} ${x?.number ?? ''}`.trim();
        return {
          tableId,
          number: x?.number ?? '·',
          taken: !free.has(tableId),
          label: free.has(tableId) ? name : `${name}, ${t('picker.notFree')}`,
        };
      }),
    [scan, known, free, t],
  );

  // Back on the phone, Escape and the corner all put away the topmost thing.
  const back = () => {
    if (photo) setPhoto(false);
    else onClose();
  };
  const backRef = useRef(back);
  backRef.current = back;
  useEffect(() => registerSheet(onClose), []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const overflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    panel.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') backRef.current();
      if (e.key !== 'Tab' || !panel.current) return;
      const stops = [...panel.current.querySelectorAll<HTMLElement>('button:not([disabled]),[tabindex="0"]')].filter(
        (el) => el.offsetParent !== null && getComputedStyle(el).visibility !== 'hidden',
      );
      if (!stops.length) return;
      const [first, last] = [stops[0], stops[stops.length - 1]];
      const at = document.activeElement;
      if (e.shiftKey ? at === first || at === panel.current : at === last) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.documentElement.style.overflow = overflow;
      before?.focus?.({ preventScroll: true });
    };
  }, []);

  const pick = (id: string) => {
    setPicked(id);
    setSeated(false);
  };
  const pickOnPlan = (x: FloorPlanTable) => pick(x.id);
  const look = () => {
    // A look the restaurant chose, then its photo, then any chair at that table.
    if (mode === 'scan' && spot && (spot.view || !photoUrl)) {
      walk.current?.sit(spot);
      setSeated(true);
    } else setPhoto(true);
  };
  const selectedIds = useMemo(() => new Set(picked ? [picked] : []), [picked]);
  const plan2d = zone && <LivePlan2D zone={zone} selectedId={picked} onTableClick={pickOnPlan} />;
  const waiting = (
    <div className="flex h-full items-center justify-center bg-[#191715] text-white" role="status" aria-label={t('settings.loading')}>
      <Loader2 className="h-7 w-7 animate-spin" aria-hidden="true" />
    </div>
  );
  const tab = (on: boolean) =>
    cn('h-11 shrink-0 rounded-xl px-4 text-[15px]', on ? 'bg-qr-primary font-semibold text-qr-on-primary' : 'bg-qr-surface text-qr-ink');

  return (
    <div
      ref={panel}
      role="dialog"
      aria-modal="true"
      aria-label={t('picker.title')}
      tabIndex={-1}
      className="fixed inset-0 z-50 flex flex-col bg-qr-bg text-qr-ink outline-none"
      style={{ paddingTop: 'env(safe-area-inset-top, 0px)' }}
    >
      <header className="flex shrink-0 items-start gap-3 px-5 pb-3 pt-4">
        <div className="min-w-0 flex-1">
          <h2 className="text-xl font-semibold leading-7">{t('picker.title')}</h2>
          <p className="text-[15px] text-qr-muted">{when}</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={t('picker.close')}
          className="-me-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-qr-muted"
        >
          <X className="h-6 w-6" aria-hidden="true" />
        </button>
      </header>

      <div className="relative min-h-0 flex-1" style={{ background: BACKDROP }}>
        {mode === 'scan' && scan ? (
          <Suspense fallback={waiting}>
            <ScanView
              ref={walk}
              url={scan.fileUrl}
              sizeBytes={scan.sizeBytes}
              flipped={scan.flipped}
              start={scan.start}
              spots={scan.spots}
              pins={pins}
              selectedId={picked}
              follow
              onPick={pick}
              onFail={() => setBroken(true)}
            />
          </Suspense>
        ) : flat ? (
          plan2d
        ) : (
          zone && (
            <Venue3D
              zones={zones}
              focusZoneId={zone.id}
              selectedIds={selectedIds}
              onTableClick={pickOnPlan}
              inset={{ top: zones.length > 1 || scan ? 64 : 0, bottom: 44 }}
              fallback={plan2d}
              onUnavailable={() => setFlat(true)}
            />
          )
        )}

        {!seated && ((scan && zones.length > 0) || (mode === 'plan' && zones.length > 1)) ? (
          <div className="absolute inset-x-0 top-3 flex gap-2 overflow-x-auto px-5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {scan && zones.length > 0 && (
              <button
                type="button"
                className={cn(tab(mode === 'scan'), 'shadow-sm')}
                aria-pressed={mode === 'scan'}
                onClick={() => {
                  setWanted('scan');
                  setSeated(false);
                }}
              >
                {t('picker.real')}
              </button>
            )}
            {(zones.length > 1 ? zones : []).map((z) => {
              const on = mode === 'plan' && z.id === zone?.id;
              return (
                <button
                  key={z.id}
                  type="button"
                  className={cn(tab(on), 'shadow-sm')}
                  aria-pressed={on}
                  onClick={() => {
                    setWanted('plan');
                    setZoneId(z.id);
                    if (picked && zoneOf(picked)?.id !== z.id) setPicked('');
                  }}
                >
                  {z.name}
                </button>
              );
            })}
            {scan && zones.length === 1 && (
              <button type="button" className={cn(tab(mode === 'plan'), 'shadow-sm')} aria-pressed={mode === 'plan'} onClick={() => setWanted('plan')}>
                {t('picker.plan')}
              </button>
            )}
          </div>
        ) : null}

        <p className="pointer-events-none absolute bottom-3 left-5 flex gap-4 rounded-lg bg-white/90 px-3 py-1.5 text-sm text-[#3b302b]">
          <span className="flex items-center gap-1.5">
            <span className={cn('h-3 w-3 rounded-full', mode === 'scan' ? 'bg-[#2f6b3c]' : 'bg-[#7fa069]')} /> {t('picker.canPick')}
          </span>
          <span className="flex items-center gap-1.5">
            <span className={cn('h-3 w-3 rounded-full', mode === 'scan' ? 'bg-[#8a8079]' : 'bg-[#b98a2f]')} /> {t('picker.notFree')}
          </span>
        </p>

        {photo && photoUrl && (
          <div className="absolute inset-0 z-20">
            <ViewPhoto url={photoUrl} alt={t('picker.viewFrom', { number: table?.number })} />
          </div>
        )}
        {(photo || seated) && (
          <button
            type="button"
            onClick={() => {
              if (photo) return setPhoto(false);
              setSeated(false);
              walk.current?.go(scan?.start ?? null);
            }}
            className="absolute left-5 top-3 z-30 flex h-11 items-center gap-2 rounded-xl bg-white px-4 text-[15px] font-medium text-[#3b302b] shadow-sm"
          >
            <ArrowLeft className="rtl-flip h-5 w-5" aria-hidden="true" />
            {t('picker.backToRoom')}
          </button>
        )}
      </div>

      <footer
        className="shrink-0 border-t border-qr-line bg-qr-surface px-5 pt-3"
        style={{ paddingBottom: 'calc(0.75rem + env(safe-area-inset-bottom, 0px))' }}
      >
        <div className="mx-auto max-w-2xl sm:flex sm:items-center sm:gap-5">
          <p aria-live="polite" className="mb-3 min-w-0 flex-1 text-[17px] sm:mb-0">
            {table ? (
              <>
                <strong className="font-semibold">
                  {t('public.table')} {table.number}
                </strong>
                <span className="text-qr-muted">
                  {[table.place, t('public.guestsCount', { count: table.capacity })].map((x) => x && `, ${x}`)}
                </span>
                {!isFree && (
                  <span className="block text-[15px]">{t(table.capacity < guests ? 'picker.tooSmall' : 'picker.takenThen')}</span>
                )}
              </>
            ) : (
              <span className="text-qr-muted">{t('picker.hint')}</span>
            )}
          </p>
          <div className="flex gap-2">
            {table && canLook && !photo && !seated && (
              <button type="button" onClick={look} className={cn(quietButton, 'h-14 flex-1 whitespace-nowrap px-4 sm:flex-none')}>
                <Eye className="h-5 w-5 text-qr-accent" aria-hidden="true" />
                {t('picker.look')}
              </button>
            )}
            <button type="button" disabled={!isFree} onClick={() => onPick(picked)} className={cn(mainButton, 'flex-1 whitespace-nowrap px-4 sm:w-auto sm:flex-none sm:px-8')}>
              {t('picker.pick')}
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
