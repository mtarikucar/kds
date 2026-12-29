import { useEffect, useImperativeHandle, useRef, useState, forwardRef } from 'react';
import { graphics } from '../../features/floor-plan/venue3d/graphics';
import type { Engine } from './engine';
import { waiting, type Restaurant, type SceneTable } from './model';
import type { Shot } from './shots';
import openStill from './stills/open.webp';
import openStillTall from './stills/open-tall.webp';
import signInStill from './stills/sign-in.webp';
import signInDayStill from './stills/sign-in-day.webp';

const LABEL: Record<SceneTable['state'], string> = {
  empty: 'boş',
  coming: 'geliyor',
  order: 'Sipariş verecek',
  kitchen: 'mutfakta',
  eating: 'yemekte',
  bill: 'Hesap istedi',
};

/** Pictures of the live room on a clear ground, by the shot they were taken with. */
const STILLS = {
  open: { wide: openStill, tall: openStillTall },
  signIn: { wide: signInStill, tall: signInStill },
  signInDay: { wide: signInDayStill, tall: signInDayStill },
};

/** Phones and tills with very little memory, and people who save data, keep the still picture. */
const roomy = () => {
  const n = navigator as { deviceMemory?: number; connection?: { saveData?: boolean } };
  return (n.deviceMemory ?? 8) > 2 && !n.connection?.saveData;
};

export type LiveRestaurantHandle = Pick<Engine, 'act' | 'orderFrom'>;

interface Props {
  shot: Shot;
  /** Name on the sign over the back wall. */
  sign?: string;
  /** Metres it may be tall; fixed for as long as the scene stands. */
  signHeight?: number;
  /** Furnish the room step by step (0..1) instead of running a service. */
  build?: number;
  /** `false`: the guests have gone home. */
  service?: boolean;
  selected?: number | null;
  /** Table buttons on top of the picture. Without it the scene is scenery. */
  onPick?: (no: number) => void;
  showLabels?: boolean;
  onChange?: (r: Restaurant) => void;
  /** Still picture shown until (or instead of) the live one. */
  poster: keyof typeof STILLS;
  className?: string;
}

/**
 * The living restaurant. The page is readable and complete without it: a
 * still picture is there at once, three.js loads after the page has settled,
 * and a device without WebGL simply keeps the picture.
 */
const LiveRestaurant = forwardRef<LiveRestaurantHandle, Props>(function LiveRestaurant(
  { shot, sign = 'HummyTummy', signHeight, build, service = true, selected = null, onPick, showLabels = !!onPick, onChange, poster, className = '' },
  ref,
) {
  const root = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const labels = useRef<(HTMLButtonElement | null)[]>([]);
  const engine = useRef<Engine | null>(null);
  const [live, setLive] = useState(false);
  const [failed, setFailed] = useState(false);
  const [tables, setTables] = useState<SceneTable[]>([]);

  // The engine outlives renders; it always talks to the latest props.
  const latest = useRef({ shot, sign, build, service, selected, onPick, onChange });
  latest.current = { shot, sign, build, service, selected, onPick, onChange };

  useImperativeHandle(ref, () => ({
    act: (no) => engine.current?.act(no),
    orderFrom: (no, lines) => engine.current?.orderFrom(no, lines),
  }));

  useEffect(() => {
    if (!canvas.current || !roomy() || graphics() === 'none') return;
    let gone = false;
    const load = () =>
      import('./engine')
        .then(({ createEngine }) => {
          if (gone || !canvas.current) return;
          const now = latest.current;
          engine.current = createEngine({
            canvas: canvas.current,
            shot: now.shot,
            sign: now.sign,
            signHeight,
            build: now.build,
            labels: labels.current,
            calm: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches,
            onPick: now.onPick && ((no) => latest.current.onPick?.(no)),
            onChange: (r) => {
              setTables(r.tables);
              latest.current.onChange?.(r);
            },
            onReady: () => setLive(true),
            onFail: () => setFailed(true),
          });
          engine.current.setService(now.service);
        })
        .catch(() => !gone && setFailed(true));
    const idle = window.requestIdleCallback
      ? window.requestIdleCallback(load, { timeout: 1200 })
      : window.setTimeout(load, 200);
    return () => {
      gone = true;
      if (window.cancelIdleCallback) window.cancelIdleCallback(idle);
      else window.clearTimeout(idle);
      engine.current?.dispose();
      engine.current = null;
    };
  }, []);

  useEffect(() => engine.current?.setShot(shot), [shot]);
  useEffect(() => engine.current?.setSign(sign), [sign]);
  useEffect(() => engine.current?.setService(service), [service]);
  useEffect(() => engine.current?.select(selected), [selected]);
  useEffect(() => {
    if (build !== undefined) engine.current?.setBuild(build);
  }, [build]);

  // Nothing is drawn while the picture is off screen or the tab is hidden.
  useEffect(() => {
    if (!live || !root.current) return;
    let seen = true;
    const apply = () => engine.current?.pause(!seen || document.hidden);
    const watcher = new IntersectionObserver(([e]) => {
      seen = e.isIntersecting;
      apply();
    });
    watcher.observe(root.current);
    document.addEventListener('visibilitychange', apply);
    return () => {
      watcher.disconnect();
      document.removeEventListener('visibilitychange', apply);
    };
  }, [live]);

  const running = live && !failed;
  return (
    <div ref={root} className={`absolute inset-0 isolate overflow-hidden ${className}`}>
      <picture>
        <source media="(max-aspect-ratio: 9/10)" srcSet={STILLS[poster].tall} />
        <img
          src={STILLS[poster].wide}
          alt=""
          className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-500 ${running ? 'opacity-0' : ''}`}
        />
      </picture>
      <canvas
        ref={canvas}
        aria-hidden="true"
        className={`absolute inset-0 h-full w-full transition-opacity duration-500 ${running ? '' : 'pointer-events-none opacity-0'}`}
        style={{ touchAction: 'pan-y' }}
      />
      <div className={`pointer-events-none absolute inset-0 transition-opacity duration-300 ${running && showLabels ? '' : 'invisible opacity-0'}`}>
        {Array.from({ length: onPick ? 12 : 0 }, (_, i) => {
          const t = tables[i];
          const asks = !!t && waiting(t);
          const on = selected === i + 1;
          // The first word says enough where twelve tables share a phone's width.
          const [word, ...rest] = asks ? LABEL[t.state].split(' ') : [String(i + 1)];
          return (
            <button
              key={i}
              ref={(el) => (labels.current[i] = el)}
              type="button"
              onClick={() => onPick?.(i + 1)}
              aria-label={t ? `Masa ${t.no}: ${LABEL[t.state]}` : `Masa ${i + 1}`}
              // Not `left-0`: right-to-left pages turn that into the other corner.
              style={{ left: 0, top: 0 }}
              className={`pointer-events-auto absolute whitespace-nowrap rounded-full font-semibold shadow-md shadow-[#2c1226]/20 before:absolute before:-inset-2 before:content-[''] focus-visible:outline focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-white ${
                asks
                  ? `z-10 px-2.5 py-1 text-xs sm:px-3 sm:py-1.5 sm:text-[13px] ${t.state === 'bill' ? 'bg-[#c2185b] text-white' : 'bg-[#ffd23f] text-[#2c1226]'}`
                  : 'grid h-6 min-w-6 place-items-center bg-[#fffaf4] px-1.5 text-xs text-[#2c1226]'
              } ${on ? 'ring-4 ring-[#2c1226]' : ''}`}
            >
              {word}
              {rest.length > 0 && <span className="hidden sm:inline"> {rest.join(' ')}</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
});

export default LiveRestaurant;
