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

/** Where a panel of a column ends, seen from the corner the column stands in. */
export interface Reach {
  right: number;
  bottom: number;
}

const same = (a: Reach[], b: Reach[]) => a.length === b.length && a.every((r, i) => r.right === b[i].right && r.bottom === b[i].bottom);

/** Measure the panels in a column that floats over a picture, top to bottom. */
export function useColumnReach() {
  const [el, ref] = useState<HTMLDivElement | null>(null);
  const [panels, setPanels] = useState<Reach[]>([]);
  useLayoutEffect(() => {
    if (!el) return;
    const ro = new ResizeObserver(() => {
      const next = Array.from(el.firstElementChild?.children ?? [], (c) => {
        const p = c as HTMLElement;
        return { right: p.offsetLeft + p.offsetWidth, bottom: p.offsetTop + p.offsetHeight };
      });
      setPanels((now) => (same(now, next) ? now : next));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [el]);
  return { ref, panels };
}

/**
 * The corners from which a picture is free of the panels: beside all of them,
 * under the first and beside the rest, and so on, down to under them all.
 */
export function freeCorners(panels: Reach[], gap: number): { top: number; left: number }[] {
  return [...panels, null].map((p, i) => ({
    top: i ? panels[i - 1].bottom + gap : 0,
    left: p ? Math.max(...panels.slice(i).map((q) => q.right)) + gap : 0,
  }));
}
