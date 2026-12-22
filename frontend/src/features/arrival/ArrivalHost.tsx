import { Component, Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { MapPin, SkipForward } from 'lucide-react';
import { lazyWithReload } from '../../utils/lazyWithReload';
import { useArrivalStore, type Flight } from './arrivalStore';
import { CITY_ATTRIBUTION } from './citySources';

const FlightMap = lazyWithReload(() => import('./FlightMap'));

/** Marks the box on the page the camera lands in. */
export const LANDING_ATTRIBUTE = 'data-venue-landing';

class Quiet extends Component<{ onError: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    this.props.onError();
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/** Plays the flight in `arrivalStore` over the whole app, then gets out of the way. */
export default function ArrivalHost() {
  const flight = useArrivalStore((s) => s.flight);
  if (!flight) return null;
  return <ArrivalFlight key={`${flight.from?.name}:${flight.to.lat},${flight.to.lng}`} flight={flight} />;
}

function ArrivalFlight({ flight }: { flight: Flight }) {
  const { t } = useTranslation(['floorPlan']);
  const land = useArrivalStore((s) => s.land);
  const end = useArrivalStore((s) => s.end);
  const box = useRef<HTMLDivElement>(null);
  const [moving, setMoving] = useState(false);
  const leaving = useRef(false);

  /** Shrink into the venue on the page while fading, then unmount. */
  const leave = useCallback(
    (pause: number) => {
      if (leaving.current) return;
      leaving.current = true;
      land();
      setTimeout(() => {
        const el = box.current;
        const rect = document.querySelector(`[${LANDING_ATTRIBUTE}]`)?.getBoundingClientRect();
        if (!el?.animate) return end();
        const into =
          rect && rect.width > 0
            ? `inset(${Math.max(0, rect.top)}px ${Math.max(0, window.innerWidth - rect.right)}px ${Math.max(0, window.innerHeight - rect.bottom)}px ${Math.max(0, rect.left)}px round 16px)`
            : 'inset(0px 0px 0px 0px round 0px)';
        const out = el.animate(
          [
            { clipPath: 'inset(0px 0px 0px 0px round 0px)', opacity: 1 },
            { clipPath: into, opacity: 1, offset: 0.6 },
            { clipPath: into, opacity: 0 },
          ],
          { duration: 1100, easing: 'cubic-bezier(.6,0,.2,1)', fill: 'forwards' },
        );
        out.onfinish = end;
        // A hidden tab pauses animations; never leave the cover on.
        setTimeout(end, 1600);
      }, pause);
    },
    [end, land],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && leave(0);
    document.addEventListener('keydown', onKey);
    // Whatever happens to the map, the app comes back.
    const guard = setTimeout(() => leave(0), 25_000);
    return () => {
      document.removeEventListener('keydown', onKey);
      clearTimeout(guard);
    };
  }, [leave]);

  return (
    <div
      ref={box}
      role="dialog"
      aria-modal="true"
      aria-label={t('floorPlan:arrival.title', { name: flight.to.name })}
      className="fixed inset-0 z-[9999] overflow-hidden bg-[#cfe0ec] animate-fade-in"
    >
      <Quiet onError={() => leave(0)}>
        <Suspense fallback={null}>
          <FlightMap flight={flight} onStart={() => setMoving(true)} onLand={() => leave(500)} onFail={() => leave(0)} />
        </Suspense>
      </Quiet>
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 transition-all duration-[1400ms] ease-in"
        style={{
          opacity: moving ? 0 : 1,
          transform: moving ? 'scale(2.4)' : 'none',
          background:
            'radial-gradient(60% 45% at 25% 30%, #fff 0 35%, transparent 75%), radial-gradient(55% 50% at 78% 62%, #fff 0 30%, transparent 75%), radial-gradient(70% 40% at 45% 90%, #fff 0 30%, transparent 80%), linear-gradient(#a9cbe4, #eef4f8 70%, #f7ead9)',
        }}
      />
      <div className="absolute inset-x-0 bottom-0 flex flex-wrap items-end justify-between gap-3 bg-gradient-to-t from-black/45 to-transparent p-5 pt-20 sm:p-8 sm:pt-24">
        <div className="min-w-0 text-white drop-shadow">
          <p className="flex items-center gap-1.5 text-sm font-medium text-white/85">
            <MapPin className="h-4 w-4" />
            {t(flight.from ? 'floorPlan:arrival.switching' : 'floorPlan:arrival.landing')}
          </p>
          <p className="truncate text-3xl font-bold sm:text-4xl">{flight.to.name}</p>
          <p className="mt-2 flex flex-wrap gap-x-2 text-[11px] text-white/75">
            {CITY_ATTRIBUTION.map((a) => (
              <a key={a.href} href={a.href} target="_blank" rel="noreferrer" className="hover:underline">{a.label}</a>
            ))}
          </p>
        </div>
        <button
          type="button"
          autoFocus
          onClick={() => leave(0)}
          className="flex h-11 items-center gap-2 rounded-full bg-white/90 px-5 text-sm font-semibold text-slate-900 shadow-lg hover:bg-white"
        >
          {t('floorPlan:arrival.skip')} <SkipForward className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
