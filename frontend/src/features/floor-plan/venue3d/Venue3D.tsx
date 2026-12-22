import { Component, Suspense, lazy, useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Loader2 } from 'lucide-react';
import type { Venue3DProps } from './Venue3DCanvas';

const Venue3DCanvas = lazy(() => import('./Venue3DCanvas'));

let supported: boolean | null = null;
/** Can this device draw WebGL 2 at all? Asked once; the probe is released. */
export function webglAvailable(): boolean {
  if (supported === null) {
    try {
      const gl = document.createElement('canvas').getContext('webgl2');
      supported = !!gl;
      gl?.getExtension('WEBGL_lose_context')?.loseContext();
    } catch {
      supported = false;
    }
  }
  return supported;
}

class Boundary extends Component<{ fallback: ReactNode; onError: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    this.props.onError();
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

/** `unsupported`: no WebGL here. `slow`: it crawls. `failed`: it broke this once. */
export type No3DReason = 'unsupported' | 'slow' | 'failed';

interface Props extends Omit<Venue3DProps, 'onFail' | 'onSlow'> {
  fallback: ReactNode;
  /** Told once when 3D cannot be shown or is no use on this device. */
  onUnavailable?: (reason: No3DReason) => void;
  /** The person asked for 3D knowing it is slow here: do not give up on it. */
  insist?: boolean;
}

/**
 * The 3D view of a venue, or `fallback` (the 2D plan) when the device cannot
 * draw it. A till must keep working whatever its graphics chip does.
 */
export default function Venue3D({ fallback, onUnavailable, insist, ...props }: Props) {
  const { t } = useTranslation(['floorPlan']);
  const [failed, setFailed] = useState(false);
  const supported = webglAvailable();
  useEffect(() => {
    if (!supported) onUnavailable?.('unsupported');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supported]);
  if (failed || !supported) return <>{fallback}</>;
  const fail = () => {
    setFailed(true);
    onUnavailable?.('failed');
  };
  return (
    <Boundary fallback={fallback} onError={fail}>
      <Suspense
        fallback={
          <div className="flex h-full items-center justify-center text-slate-400">
            <Loader2 className="w-5 h-5 animate-spin mr-2" /> {t('floorPlan:loading')}
          </div>
        }
      >
        <Venue3DCanvas {...props} onFail={fail} onSlow={insist ? undefined : () => onUnavailable?.('slow')} />
      </Suspense>
    </Boundary>
  );
}
