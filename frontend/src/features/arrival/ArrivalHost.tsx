import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { SkipForward } from 'lucide-react';
import { toast } from 'sonner';
import { captureMessage } from '../../sentry.config';
import { BACKDROP, EVENING_BACKDROP } from '../floor-plan/palette';
import { eveningAt } from '../floor-plan/venue3d/daylight';
import { restFromFlying, useArrivalStore, type Flight, type Place } from './arrivalStore';
import { MAP_CREDITS } from './mapCredits';
import type { Pin, Signs, Voyage } from './town/voyage';
import { townOf } from './towns';

/** The page goes away behind the flight in this time, and comes back in that one when somebody skips it. */
const [IN_MS, OUT_MS] = [300, 380];
/** Whatever happens up there, the app comes back. */
const LONGEST_MS = 45_000;
/** From then on it says what it is waiting for. */
const LATE_MS = 1600;

const KM = 111.32;
/** Kilometres from one place to another, to the east and to the south. */
const wayTo = (from: Place, to: Place): [number, number] => [
  (to.lng - from.lng) * Math.cos((from.lat * Math.PI) / 180) * KM,
  (from.lat - to.lat) * KM,
];

/** Which devices cannot do it is only to be learned from them. */
const giveUp = (ms: number) => {
  restFromFlying();
  captureMessage(`Landing given up: ${Math.round(ms)} ms a frame`);
};

/** A pin drops in and bounces. */
const DROP: Keyframe[] = [
  { transform: 'translateY(-76px)', opacity: 0, easing: 'cubic-bezier(.5,0,.9,.5)' },
  { transform: 'none', opacity: 1, offset: 0.4, easing: 'cubic-bezier(.1,.5,.5,1)' },
  { transform: 'translateY(-17px)', offset: 0.6, easing: 'cubic-bezier(.5,0,.9,.5)' },
  { transform: 'none', offset: 0.78, easing: 'cubic-bezier(.1,.5,.5,1)' },
  { transform: 'translateY(-4px)', offset: 0.89, easing: 'cubic-bezier(.5,0,.9,.5)' },
  { transform: 'none' },
];
function put(el: HTMLElement, { x, y, k }: Pin) {
  el.style.opacity = String(k);
  el.style.transform = `translate(${x}px, ${y}px)`;
  if (k && !el.dataset.on) {
    el.dataset.on = 'yes';
    el.firstElementChild?.animate?.(DROP, { duration: 950 });
  }
}

/** Plays the flight in `arrivalStore` over the whole app, then gets out of the way. */
export default function ArrivalHost() {
  const flight = useArrivalStore((s) => s.flight);
  return flight && <Air key={[flight.from, flight.to].map((p) => p && `${p.lat},${p.lng}`).join()} flight={flight} />;
}

function Air({ flight }: { flight: Flight }) {
  const { from, to, fresh } = flight;
  const { t, i18n } = useTranslation(['floorPlan']);
  const box = useRef<HTMLDivElement>(null);
  const skip = useRef<() => void>(() => undefined);
  const [late, setLate] = useState(false);

  useEffect(() => {
    const { land, end } = useArrivalStore.getState();
    // On a phone the welcome message would lie over the name of the place.
    toast.dismiss();
    const root = box.current!;
    const part = (name: string) => root.querySelector<HTMLElement>(`[data-part=${name}]`)!;
    const [screen, veil, dusk, title, foot, pin] = ['screen', 'veil', 'dusk', 'title', 'foot', 'pin'].map(part);
    const left = from && part('left');
    let voyage: Voyage | null = null;
    let hidden = 1;
    let gone = false;

    const tell = (s: Signs) => {
      hidden = s.veil;
      root.toggleAttribute('data-evening', s.evening > 0.5);
      dusk.style.opacity = String(s.evening);
      veil.style.opacity = foot.style.opacity = String(s.veil);
      title.style.opacity = String(s.title);
      title.style.transform = `translateX(${(s.title - 1) * 40}px)`;
      put(pin, s.pin);
      if (left) put(left, s.left);
    };
    /** What was to be seen last fades away with the rest. */
    const last = (picture: HTMLCanvasElement) => {
      const { clientWidth: width, clientHeight: height } = screen;
      const still = Object.assign(document.createElement('canvas'), { width, height, className: 'absolute inset-0' });
      still.getContext('2d')?.drawImage(picture, 0, 0, width, height);
      screen.append(still);
    };
    const finish = () => useArrivalStore.getState().flight === flight && end();
    /** The venue is on its own again, whether anybody has flown there or not. */
    const landed = () => {
      if (gone) return;
      gone = true;
      land();
      voyage?.dispose();
      if (hidden < 0.05 || !root.animate) return finish();
      root.style.pointerEvents = 'none';
      root.animate({ opacity: [1, 0] }, { duration: OUT_MS, easing: 'ease-out', fill: 'forwards' });
      setTimeout(finish, OUT_MS);
    };
    skip.current = () => (voyage ? voyage.skip() : landed());

    const files = [townOf(to), from && townOf(from)] as const;
    const waiting = setTimeout(() => setLate(true), LATE_MS);
    void files[0].then(() => {
      clearTimeout(waiting);
      setLate(false);
    });
    void Promise.all([
      import('./town/voyage'), import('../floor-plan/venue3d/world/stage'),
      new Promise((there) => setTimeout(there, IN_MS)),
    ]).then(([{ Voyage: Way }, { flyStage }]) => {
      if (gone) return;
      const small = window.matchMedia?.('(max-width: 900px)').matches;
      voyage = new Way(screen, {
        file: files[0],
        from: from && files[1] ? { file: files[1], way: wayTo(from, to) } : undefined,
        fine: !small, patient: fresh, tell, last, tired: giveUp,
      });
      flyStage(voyage, !!from, landed);
    }).catch(landed);

    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && skip.current();
    document.addEventListener('keydown', onKey);
    const guard = setTimeout(() => skip.current(), LONGEST_MS);
    return () => {
      if (!gone) voyage?.dispose();
      gone = true;
      document.removeEventListener('keydown', onKey);
      clearTimeout(guard);
      clearTimeout(waiting);
    };
    // One flight from its beginning to its end.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const km = from && Math.hypot(...wayTo(from, to));
  const about = late
    ? t('floorPlan:arrival.preparing')
    : km
      ? t('floorPlan:arrival.apart', { from: from.name, km: km.toLocaleString(i18n.language, { maximumFractionDigits: km < 10 ? 1 : 0 }) })
      : to.of && to.name;

  return (
    <div
      ref={box}
      role="dialog"
      aria-modal="true"
      aria-label={t('floorPlan:arrival.title', { name: to.name })}
      className="group/air fixed inset-0 z-[9999] overflow-hidden text-[#2c1226] animate-fade-in"
      data-evening={eveningAt(new Date()) > 0.5 ? '' : undefined}
    >
      <div data-part="veil" className="absolute inset-0" style={{ background: BACKDROP }}>
        <div data-part="dusk" className="absolute inset-0" style={{ background: EVENING_BACKDROP, opacity: eveningAt(new Date()) }} />
      </div>
      <div data-part="screen" className="pointer-events-none absolute inset-0" />
      {from && <Marker part="left" className="scale-75 opacity-80" />}
      <Marker part="pin" />
      <div
        data-part="title"
        className="pointer-events-none absolute start-5 top-6 max-w-[min(82vw,34rem)] sm:start-[4.2vw] sm:top-[7vh] group-data-[evening]/air:text-[#fff3e8]"
        style={{ opacity: from ? 0 : 1 }}
      >
        {/* The colour of the backdrop: nobody sees it before a dark mountain stands behind the words. */}
        <span className="absolute -inset-x-[14vw] -inset-y-[18vh] -z-10 bg-[radial-gradient(closest-side,#c3b8b2_35%,#c3b8b200)] opacity-80 group-data-[evening]/air:bg-[radial-gradient(closest-side,#443a42_35%,#443a4200)]" />
        <p className="line-clamp-3 font-[Gabarito,system-ui] text-[clamp(2.1rem,4.6vw,5.2rem)] font-extrabold leading-none tracking-tight [text-wrap:balance] motion-safe:animate-slide-right">
          {(!from && to.of) || to.name}
        </p>
        <span className="mt-4 block h-1.5 w-[clamp(4rem,7.4vw,8rem)] rounded-full bg-[#f2600c] sm:mt-[1.5vw] sm:h-2" />
        <p className="mt-3 min-h-7 font-[Gabarito,system-ui] text-[clamp(1.05rem,1.6vw,1.75rem)] font-semibold leading-tight opacity-80">{about}</p>
      </div>
      <div data-part="foot" className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-3 p-4 sm:p-6">
        <p className="flex flex-wrap gap-x-2.5 rounded-2xl bg-white/60 px-3 py-1 text-[11px] text-[#2c1226]/80">
          {MAP_CREDITS.map((c) => (
            <a key={c.href} href={c.href} dir="ltr" target="_blank" rel="noreferrer" className="hover:underline">{c.label}</a>
          ))}
        </p>
        <button
          type="button"
          autoFocus
          onClick={() => skip.current()}
          className="flex h-11 shrink-0 items-center gap-2 rounded-full bg-white/90 px-5 text-sm font-semibold text-[#2c1226] shadow-lg hover:bg-white"
        >
          {t('floorPlan:arrival.skip')} <SkipForward className="h-4 w-4 rtl:rotate-180" />
        </button>
      </div>
    </div>
  );
}

/** A pin whose tip stands in the corner of the screen, until the flight puts it somewhere. */
function Marker({ part, className = '' }: { part: string; className?: string }) {
  return (
    // Not `left-0`: right-to-left pages turn that into the other corner.
    <div data-part={part} className="pointer-events-none absolute h-0 w-0" style={{ left: 0, top: 0, opacity: 0 }}>
      <svg viewBox="0 0 44 58" className={`absolute -left-[22px] -top-[56px] h-[58px] w-11 origin-bottom drop-shadow-[0_5px_7px_rgba(44,18,38,.33)] ${className}`} aria-hidden>
        <path d="M22 57C20 50 2 38 2 21.5A20 20 0 0 1 42 21.5C42 38 24 50 22 57Z" fill="#e8622a" stroke="#fff" strokeWidth="2.5" />
        <path
          d="M15.5 12v6.5a3 3 0 0 0 6 0V12M18.5 12v19M28.5 31V12c-3 1.5-4 5-4 8.5 0 1.6.8 2.6 2 2.6h2"
          fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round"
        />
      </svg>
    </div>
  );
}
