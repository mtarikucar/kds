import { Component, Suspense, lazy, useState, type ReactNode } from 'react';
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

class Boundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

/**
 * The 3D view of a venue, or `fallback` (the 2D plan) when the device cannot
 * draw it. A till must keep working whatever its graphics chip does.
 */
export default function Venue3D({ fallback, ...props }: Omit<Venue3DProps, 'onFail'> & { fallback: ReactNode }) {
  const { t } = useTranslation(['floorPlan']);
  const [failed, setFailed] = useState(false);
  if (failed || !webglAvailable()) return <>{fallback}</>;
  return (
    <Boundary fallback={fallback}>
      <Suspense
        fallback={
          <div className="flex h-full items-center justify-center text-slate-400">
            <Loader2 className="w-5 h-5 animate-spin mr-2" /> {t('floorPlan:loading')}
          </div>
        }
      >
        <Venue3DCanvas {...props} onFail={() => setFailed(true)} />
      </Suspense>
    </Boundary>
  );
}
