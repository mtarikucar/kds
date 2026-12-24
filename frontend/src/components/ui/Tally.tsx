import type { ReactNode } from 'react';
import { cn } from '../../lib/utils';

export interface TallyItem {
  label: string;
  value: ReactNode;
  /** Something here needs looking at: the figure turns the colour of a call. */
  alert?: boolean;
  /** Colour dot in front of the label, when the figure stands for a state. */
  dot?: string;
  /** Makes the figure a filter. */
  onClick?: () => void;
  active?: boolean;
}

/** The page's figures side by side on one card, big enough to read from a step away. */
export function Tally({ items, className }: { items: TallyItem[]; className?: string }) {
  return (
    <div className={cn('card-3d grid grid-cols-2 gap-1 p-2 sm:flex sm:flex-wrap', className)}>
      {items.map((item) => {
        const body = (
          <>
            <p className="flex items-center gap-2 text-sm text-slate-600">
              {item.dot && <span className={cn('h-2.5 w-2.5 shrink-0 rounded-full', item.dot)} aria-hidden="true" />}
              {item.label}
            </p>
            <p
              className={cn(
                'mt-1 font-heading text-2xl font-extrabold leading-none tabular-nums tracking-tight sm:text-3xl',
                item.alert ? 'text-red-600' : 'text-slate-900',
              )}
            >
              {item.value}
            </p>
          </>
        );
        const box = 'min-w-0 flex-1 rounded-xl px-4 py-3 text-start';
        if (!item.onClick) {
          return (
            <div key={item.label} className={box}>
              {body}
            </div>
          );
        }
        return (
          <button
            key={item.label}
            type="button"
            aria-pressed={item.active}
            onClick={item.onClick}
            className={cn(box, 'transition-colors', item.active ? 'bg-slate-100' : 'hover:bg-slate-50')}
          >
            {body}
          </button>
        );
      })}
    </div>
  );
}

export default Tally;
