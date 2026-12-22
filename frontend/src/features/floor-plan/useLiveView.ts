import { useState } from 'react';
import type { No3DReason } from './venue3d/Venue3D';

export type LiveView = '2d' | '3d';

const read = (key: string, preferred: LiveView): LiveView => {
  try {
    const v = localStorage.getItem(key);
    return v === '2d' || v === '3d' ? v : preferred;
  } catch {
    return preferred;
  }
};
const write = (key: string, view: LiveView) => {
  try {
    localStorage.setItem(key, view);
  } catch {
    /* private mode: the choice just lasts for this visit */
  }
};

/**
 * 2D or 3D, remembered per device and per screen (`key`). When 3D is
 * impossible or crawls, it goes to 2D by itself and keeps the reason.
 */
export function useLiveView(key: string, preferred: LiveView) {
  const [view, setView] = useState<LiveView>(() => read(key, preferred));
  const [no3d, setNo3d] = useState<No3DReason | null>(null);
  const [insist, setInsist] = useState(false);

  const change = (next: LiveView) => {
    // Picking 3D right after it proved slow means "I know, show it anyway".
    if (next === '3d') setInsist(no3d === 'slow');
    setNo3d(null);
    setView(next);
    write(key, next);
  };

  const leave3d = (reason: No3DReason) => {
    setNo3d(reason);
    setView('2d');
    // A one-off failure may try 3D again next time; a weak device should not.
    if (reason !== 'failed') write(key, '2d');
  };

  return { view, change, no3d, dismiss: () => setNo3d(null), insist, leave3d };
}
