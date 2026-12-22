import { useEffect, useRef, useState } from 'react';
import type { FloorPlanTable, FloorZone } from '../../../types';
import { useArrivalStore } from '../../arrival/arrivalStore';
import { BACKDROP, EVENING_BACKDROP } from '../palette';
import type { AlertKind } from '../venueAlerts';
import type { Edges, Panels } from './framing';
import { borrowStage, returnStage, type DayTime, type Stage } from './world/stage';

export type { DayTime };

export interface Venue3DProps {
  zones: FloorZone[];
  /** One zone, or null for the whole building. */
  focusZoneId: string | null;
  /** With no zone in focus: every zone of this storey (in the street only). */
  focusLevel?: number | null;
  /** Guests and staff move about; without it the guests sit still. */
  alive?: boolean;
  /** The venue on its piece of street, with traffic and evening lamps; without it a model on a table. */
  street?: boolean;
  /** Name for the back wall. */
  name?: string;
  /** Light in the street; `auto` follows the clock. */
  dayTime?: DayTime;
  /** Pixels at the edges that are covered by something else. */
  inset?: Partial<Edges>;
  /** Panels in the top corners: the venue keeps clear of them. */
  panels?: Panels;
  selectedIds?: ReadonlySet<string>;
  alerts?: ReadonlyMap<string, AlertKind>;
  /** Words for the bubble of a calling table; an icon alone without them. */
  callText?: Partial<Record<AlertKind, string>>;
  onTableClick?: (table: FloorPlanTable) => void;
  /** Called when the graphics context is lost and the view cannot go on. */
  onFail?: () => void;
  /** Called when even the simplest picture crawls on this device. */
  onSlow?: () => void;
}

const NO_EDGES: Edges = { top: 0, right: 0, bottom: 0, left: 0 };
/** A context lost twice within this time does not come back. */
const AGAIN_MS = 60_000;

/** The 3D venue. Loaded on demand (three.js is heavy): use `Venue3D` instead. */
export default function Venue3DCanvas({ alive = false, street = false, focusLevel = null, dayTime = 'auto', inset, onFail, onSlow, ...props }: Venue3DProps) {
  const host = useRef<HTMLDivElement>(null);
  const stage = useRef<Stage | null>(null);
  const covered = useArrivalStore((s) => !!s.flight);
  const [ready, setReady] = useState(false);
  const [evening, setEvening] = useState(0);
  const [turn, setTurn] = useState(0);
  const lost = useRef(0);
  const out = useRef({ onFail, onSlow });
  out.current = { onFail, onSlow };

  useEffect(() => {
    let s: Stage;
    try {
      s = borrowStage();
    } catch {
      out.current.onFail?.();
      return;
    }
    stage.current = s;
    s.attach(host.current!, {
      ready: () => setReady(true),
      evening: setEvening,
      slow: () => out.current.onSlow?.(),
      lost: () => {
        // Phones take the context of a page in the background; the next one usually works.
        const again = performance.now() - lost.current > AGAIN_MS || !lost.current;
        lost.current = performance.now();
        setReady(false);
        if (again) setTurn((n) => n + 1);
        else out.current.onFail?.();
      },
    });
    return () => {
      stage.current = null;
      returnStage(s);
    };
  }, [turn]);

  useEffect(() => {
    stage.current?.show({ ...props, alive, street, focusLevel, dayTime, covered, inset: { ...NO_EDGES, ...inset } });
  });

  return (
    <div className="relative h-full w-full overflow-hidden" style={{ background: BACKDROP }}>
      <div className="absolute inset-0" style={{ background: EVENING_BACKDROP, opacity: evening }} />
      <div ref={host} className="absolute inset-0" style={{ opacity: ready ? 1 : 0, transition: 'opacity .5s ease-out' }} />
    </div>
  );
}
