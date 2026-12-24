import { useEffect, useRef, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';

/**
 * A part of a page that a link can open at: /page#id. The router doesn't
 * scroll to a hash, and the cards above may still be loading and growing,
 * so it lands a few times in the first second.
 */
export default function Anchor({ id, className = '', children }: { id: string; className?: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const { hash, key } = useLocation();
  const wanted = hash === `#${id}`;
  useEffect(() => {
    if (!wanted) return;
    const land = () => ref.current?.scrollIntoView?.({ block: 'start' });
    const timers = [0, 300, 900].map((ms) => setTimeout(land, ms));
    return () => timers.forEach(clearTimeout);
  }, [wanted, key]);
  return (
    <div id={id} ref={ref} className={`scroll-mt-20 ${className}`}>
      {children}
    </div>
  );
}
