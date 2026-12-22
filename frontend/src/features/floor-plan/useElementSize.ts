import { useLayoutEffect, useState } from 'react';

/**
 * Measure a container for a canvas. The ref is state, not a ref object: these
 * containers mount late (after loading) and come and go with the 2D/3D view,
 * and each new one has to be observed.
 */
export function useElementSize() {
  const [el, ref] = useState<HTMLDivElement | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const r = entries[0]?.contentRect;
      if (r) setSize({ width: Math.floor(r.width), height: Math.floor(r.height) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [el]);
  return { ref, size };
}
