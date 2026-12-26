import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Loader2 } from 'lucide-react';
import { cn } from '../../lib/utils';
import { menuImageUrl } from '../qr-menu/imageUrl';
import { ScanStage } from './ScanStage';
import type { Point, ScanSpot, ScanView as View } from './types';

export interface ScanPin {
  tableId: string;
  number: string;
  /** What a screen reader says. */
  label: string;
  /** Cannot be had at this time. */
  taken?: boolean;
}

export interface ScanHandle {
  view: () => View | null;
  /** `seated`: from there one looks around instead of walking about. */
  go: (view: View | null, seated?: boolean) => void;
  /** To a chair at that table: the look saved for it, or one across the room. */
  sit: (spot: ScanSpot) => void;
}

interface Props {
  url: string;
  sizeBytes: number;
  flipped: boolean;
  start: View | null;
  spots: ScanSpot[];
  pins: ScanPin[];
  selectedId?: string | null;
  /** Steps up to the selected table. */
  follow?: boolean;
  onPick: (tableId: string) => void;
  onTap?: (at: Point) => void;
  onFail: () => void;
}

const MB = 1024 * 1024;

/** Reads the file and says how far it is. */
async function download(url: string, signal: AbortSignal, progress: (bytes: number) => void): Promise<Uint8Array> {
  const response = await fetch(url, { signal });
  if (!response.ok || !response.body) throw new Error(`scan: ${response.status}`);
  const parts: Uint8Array[] = [];
  let done = 0;
  const reader = response.body.getReader();
  for (let part = await reader.read(); !part.done; part = await reader.read()) {
    parts.push(part.value);
    progress((done += part.value.length));
  }
  const file = new Uint8Array(done);
  let at = 0;
  for (const p of parts) {
    file.set(p, at);
    at += p.length;
  }
  return file;
}

/** The real place, scanned: look around in it and tap a table. Loaded on demand. */
const ScanView = forwardRef<ScanHandle, Props>(function ScanView(
  { url, sizeBytes, flipped, start, spots, pins, selectedId, follow = false, onPick, onTap, onFail },
  ref,
) {
  const { t } = useTranslation('reservations');
  const host = useRef<HTMLDivElement>(null);
  const stage = useRef<ScanStage | null>(null);
  const marks = useRef(new Map<string, HTMLElement>());
  const [ready, setReady] = useState(false);
  const [loaded, setLoaded] = useState(0);
  const [file, setFile] = useState<Uint8Array | null>(null);
  const now = useRef({ spots, start, onTap, onFail });
  now.current = { spots, start, onTap, onFail };

  useImperativeHandle(ref, () => ({
    view: () => (ready ? stage.current!.view() : null),
    go: (view, seated) => stage.current?.go(view, false, seated),
    sit: ({ at, view }) => (view ? stage.current?.go(view, false, true) : stage.current?.sit(at)),
  }));

  useEffect(() => {
    const stop = new AbortController();
    setFile(null);
    setLoaded(0);
    download(menuImageUrl(url)!, stop.signal, setLoaded).then(setFile, () => {
      if (!stop.signal.aborted) now.current.onFail();
    });
    return () => stop.abort();
  }, [url]);

  useEffect(() => {
    if (!file) return;
    let s: ScanStage;
    let left = false;
    const fail = () => !left && now.current.onFail();
    try {
      s = new ScanStage(host.current!, file.slice(), flipped, {
        moved: (place) => {
          for (const { tableId, at } of now.current.spots) {
            const mark = marks.current.get(tableId);
            const p = mark && place(at);
            if (!mark) continue;
            mark.style.visibility = p ? 'visible' : 'hidden';
            if (p) mark.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px)`;
          }
        },
        tapped: (at) => now.current.onTap?.(at),
        lost: fail,
      });
    } catch {
      fail();
      return;
    }
    stage.current = s;
    s.open(now.current.start).then(() => !left && setReady(true), fail);
    return () => {
      left = true;
      stage.current = null;
      setReady(false);
      s.dispose();
    };
  }, [file, flipped]);

  // A mark that was just put down has to find its place.
  useEffect(() => stage.current?.wake(), [spots, pins, ready]);

  useEffect(() => {
    if (!ready || !follow || !selectedId) return;
    const spot = now.current.spots.find((s) => s.tableId === selectedId);
    if (spot) stage.current?.goTo(spot.at);
  }, [ready, follow, selectedId]);

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#191715]">
      <div ref={host} className="absolute inset-0" />
      {ready &&
        spots.map(({ tableId }) => {
          const pin = pins.find((p) => p.tableId === tableId);
          if (!pin) return null;
          const on = tableId === selectedId;
          return (
            <button
              key={tableId}
              type="button"
              ref={(el) => {
                if (el) marks.current.set(tableId, el);
                else marks.current.delete(tableId);
              }}
              aria-label={pin.label}
              aria-pressed={on}
              onClick={() => onPick(tableId)}
              style={{ visibility: 'hidden' }}
              className={cn('absolute left-0 top-0 -ml-6 -mt-12 flex h-12 w-12 items-end justify-center', on && 'z-10')}
            >
              <span
                className={cn(
                  'relative mb-2 flex h-9 min-w-9 items-center justify-center rounded-full border-2 border-white px-2 text-[15px] font-semibold text-white shadow-lg',
                  on ? 'scale-110 bg-[#1f2923]' : pin.taken ? 'bg-[#8a8079]' : 'bg-[#2f6b3c]',
                )}
              >
                {pin.number}
                <span className="absolute -bottom-2 left-1/2 h-2 w-0.5 -translate-x-1/2 bg-white" aria-hidden="true" />
              </span>
            </button>
          );
        })}
      {!ready && (
        <div role="status" className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-white">
          <Loader2 className="h-7 w-7 animate-spin" aria-hidden="true" />
          <p className="text-[15px] tabular-nums">
            {t('scan.loading')} {(Math.min(loaded, sizeBytes) / MB).toFixed(1)} / {(sizeBytes / MB).toFixed(1)} MB
          </p>
        </div>
      )}
    </div>
  );
});

export default ScanView;
