import type { ReactNode } from 'react';
import { useMediaQuery } from '../../../hooks/useMediaQuery';
import type { Edges } from '../venue3d/framing';
import { eveningAt } from '../venue3d/daylight';
import { graphics } from '../venue3d/graphics';
import Venue3D, { type No3DReason } from '../venue3d/Venue3D';
import { useLabelWords } from '../useLabelWords';
import { useFloorPlanSocket } from '../useFloorPlanSocket';
import { useLiveSpot, type Spot } from '../useLiveSpot';
import { useLiveView } from '../useLiveView';
import type { AlertKind } from '../venueAlerts';

/** The camera sees this much whatever the height of the strip, which shows the middle of it. */
const PICTURE = 480;

interface Props {
  at: Spot;
  /** Metres a pixel shows. */
  scale: number;
  /** What lies over the picture. */
  inset?: Partial<Edges>;
  alerts?: ReadonlyMap<string, AlertKind>;
  /** Height and place of the strip. */
  className?: string;
  /** Told when this device turns out not to manage the picture. */
  onGone?: (reason: No3DReason) => void;
  /** Words on the picture, from its start on. */
  children?: ReactNode;
}

/**
 * Whether this device shows corners of the venue at all. It follows the view
 * chosen on the dashboard: where 3D crawls, or somebody prefers the 2D plan,
 * the other pages have none either.
 */
export function useCorners() {
  const { view, leave3d } = useLiveView('dashboard.venueView', '3d');
  const roomy = useMediaQuery('(min-height: 560px)');
  // Without a graphics chip every strip costs the time that taps need.
  return { on: view === '3d' && roomy && graphics() === 'chip', leave3d };
}

/** One corner of the living venue in a strip of a page, to look at and not to touch. */
export default function LiveCorner(props: Props) {
  const { on, leave3d } = useCorners();
  const gone = (reason: No3DReason) => {
    leave3d(reason);
    props.onGone?.(reason);
  };
  return on ? <Corner {...props} onUnavailable={gone} /> : null;
}

function Corner({ onUnavailable, at, scale, inset, alerts, className = '', children }: Props & { onUnavailable: (reason: No3DReason) => void }) {
  const spot = useLiveSpot(at);
  const words = useLabelWords();
  useFloorPlanSocket();
  const evening = eveningAt(new Date()) > 0.5;
  if (spot === null) return null;
  return (
    <div className={`relative shrink-0 overflow-hidden ${evening ? 'bg-[#2b3631] text-[#f4f6f2]' : 'bg-gradient-to-b from-slate-200 to-background text-slate-900'} ${className}`}>
      {spot && (
        <div className="pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2" style={{ height: PICTURE }} aria-hidden>
          <Venue3D
            alive
            inPlace
            zones={spot.zones}
            focusZoneId={null}
            focusLevel={spot.level}
            near={{ id: spot.id, scale }}
            alerts={alerts}
            {...words}
            inset={inset}
            fallback={null}
            onUnavailable={onUnavailable}
          />
        </div>
      )}
      {children && (
        <>
          {/* So that they stay readable whatever stands behind them. */}
          <div className={`absolute inset-y-0 start-0 w-3/5 bg-gradient-to-r from-15% to-transparent rtl:bg-gradient-to-l ${evening ? 'from-[#2b3631]' : 'from-background'}`} aria-hidden />
          <div className="relative h-full">{children}</div>
        </>
      )}
    </div>
  );
}
