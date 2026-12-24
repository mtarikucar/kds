import { cn } from '../../lib/utils';

export interface Bar {
  key: string;
  value: number;
  /** Under the bar. */
  label: string;
  /** What the bar says in full. */
  title: string;
  /** Written over the bar where there is room. */
  amount?: string;
}

interface Props {
  bars: Bar[];
  /** Sets the height. */
  className?: string;
  picked?: string;
  onPick?: (key: string) => void;
}

/** With more bars than this the amounts and most of the labels are left out. */
const ROOMY = 12;

/** Quiet bars with the best one in orange. */
export default function Bars({ bars, className, picked, onPick }: Props) {
  const best = Math.max(...bars.map((b) => b.value), 1);
  const step = Math.ceil(bars.length / ROOMY);
  const Tag = onPick ? 'button' : 'div';

  return (
    <ol className={cn('flex items-stretch', bars.length > 31 ? 'gap-px' : 'gap-1 sm:gap-1.5', className)}>
      {bars.map((bar, i) => {
        const top = bar.value === best;
        return (
          <li key={bar.key} className="min-w-0 flex-1">
            <Tag
              {...(onPick && { type: 'button' as const, 'aria-pressed': picked === bar.key, onClick: () => onPick(bar.key) })}
              title={bar.title}
              aria-label={bar.title}
              className="flex h-full w-full flex-col items-center gap-1 text-xs tabular-nums text-slate-600"
            >
              <span className="flex min-h-0 w-full flex-1 flex-col items-center justify-end">
                {bar.amount && step === 1 && bar.value > 0 && (
                  <span className={cn('hidden whitespace-nowrap pb-1 lg:block', top && 'font-heading text-base font-extrabold leading-none text-slate-900')}>
                    {bar.amount}
                  </span>
                )}
                <span
                  className={cn(
                    'w-full max-w-24 rounded-md',
                    top ? 'bg-primary-600' : 'bg-slate-200',
                    picked === bar.key && 'outline outline-2 outline-offset-2 outline-slate-900',
                  )}
                  style={{ height: `${Math.max(3, (bar.value / best) * (bar.amount ? 84 : 98))}%` }}
                />
              </span>
              <span className={cn('h-4 whitespace-nowrap', picked === bar.key && 'font-bold text-slate-900')}>
                {i % step === 0 ? bar.label : ''}
              </span>
            </Tag>
          </li>
        );
      })}
    </ol>
  );
}
