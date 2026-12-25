import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '../../../lib/utils';
import { addDays, formatDay } from '../public/days';

export const STRIP_DAYS = 14;

/** Two weeks at a glance with the number of bookings on each day. */
export function DayStrip({
  start,
  today,
  value,
  counts,
  onChange,
  onMove,
}: {
  start: string;
  today: string;
  value: string;
  counts: Map<string, number>;
  onChange: (day: string) => void;
  onMove: (days: number) => void;
}) {
  const { t, i18n } = useTranslation('reservations');
  const scroller = useRef<HTMLDivElement>(null);
  // On a phone the strip is wider than the screen: keep the chosen day in view.
  useEffect(() => {
    const box = scroller.current;
    const chosen = box?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!box || !chosen) return;
    const by = chosen.getBoundingClientRect().left - box.getBoundingClientRect().left;
    box.scrollLeft += by - (box.clientWidth - chosen.offsetWidth) / 2;
  }, [value, start]);
  const arrow = 'flex w-11 shrink-0 items-center justify-center rounded-btn bg-white text-slate-600 hover:text-slate-900';
  return (
    <div className="flex gap-1.5">
      <button type="button" className={arrow} onClick={() => onMove(-7)} aria-label={t('day.previousWeek')}>
        <ChevronLeft className="rtl-flip h-5 w-5" aria-hidden="true" />
      </button>
      <div ref={scroller} className="flex min-w-0 flex-1 gap-1.5 overflow-x-auto [scrollbar-width:none]">
        {Array.from({ length: STRIP_DAYS }, (_, i) => addDays(start, i)).map((day) => {
          const active = day === value;
          const count = counts.get(day) ?? 0;
          return (
            <button
              key={day}
              type="button"
              data-testid={`day-${day}`}
              aria-pressed={active}
              onClick={() => onChange(day)}
              className={cn(
                'flex min-w-[4.25rem] flex-1 flex-col items-center rounded-btn px-1.5 py-2 text-slate-900',
                active ? 'bg-primary-600 text-white' : 'bg-white hover:bg-slate-50',
                !active && day < today && 'text-slate-400',
              )}
            >
              <span className="max-w-full truncate text-xs">
                {day === today ? t('day.today') : formatDay(day, i18n.language, { weekday: 'short' })}
              </span>
              <span className="text-lg font-semibold leading-6 tabular-nums">{Number(day.slice(8))}</span>
              <span className={cn('text-xs tabular-nums', !active && 'text-slate-500')}>
                {count > 0 ? t('day.count', { count }) : '\u00a0'}
              </span>
            </button>
          );
        })}
      </div>
      <button type="button" className={arrow} onClick={() => onMove(7)} aria-label={t('day.nextWeek')}>
        <ChevronRight className="rtl-flip h-5 w-5" aria-hidden="true" />
      </button>
    </div>
  );
}
