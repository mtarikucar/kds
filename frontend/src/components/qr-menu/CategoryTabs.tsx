import React, { useEffect, useRef } from 'react';
import { cn } from '../../lib/utils';

/** Section tabs. They only move the page: nothing is ever filtered away. */
const CategoryTabs: React.FC<{
  sections: { id: string; name: string }[];
  activeId: string;
  onSelect: (id: string) => void;
  label: string;
}> = ({ sections, activeId, onSelect, label }) => {
  const strip = useRef<HTMLDivElement>(null);

  // Keep the current tab in sight without touching the page's own scroll.
  useEffect(() => {
    const box = strip.current;
    const tab = box?.querySelector<HTMLElement>('[aria-current="true"]');
    if (!box || !tab) return;
    const b = box.getBoundingClientRect();
    const r = tab.getBoundingClientRect();
    box.scrollBy?.({ left: r.left - b.left - (b.width - r.width) / 2, behavior: 'smooth' });
  }, [activeId]);

  return (
    <nav aria-label={label} className="min-w-0 flex-1">
      <div ref={strip} className="flex overflow-x-auto scrollbar-hide">
        {sections.map((s) => {
          const active = s.id === activeId;
          return (
            <button
              key={s.id}
              type="button"
              aria-current={active}
              onClick={() => onSelect(s.id)}
              className={cn(
                'relative h-12 shrink-0 whitespace-nowrap px-3 text-base',
                active
                  ? 'font-semibold text-qr-accent after:absolute after:inset-x-3 after:bottom-0 after:h-[3px] after:rounded-t-full after:bg-qr-accent'
                  : 'text-qr-muted',
              )}
            >
              {s.name}
            </button>
          );
        })}
      </div>
    </nav>
  );
};

export default CategoryTabs;
