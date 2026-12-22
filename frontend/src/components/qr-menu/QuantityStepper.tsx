import { Minus, Plus, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '../../lib/utils';
import { MAX_LINE_QUANTITY } from '../../store/cartLimits';

/** −  2  + with 44px targets. `removable` lets the minus at 1 take it out. */
export default function QuantityStepper({
  quantity,
  onChange,
  name,
  removable = false,
  className,
}: {
  quantity: number;
  onChange: (quantity: number) => void;
  /** What is being counted, for screen readers. */
  name: string;
  removable?: boolean;
  className?: string;
}) {
  const { t } = useTranslation('common');
  const removes = removable && quantity <= 1;
  const btn =
    'flex h-11 w-11 shrink-0 items-center justify-center rounded-full disabled:opacity-35 active:bg-qr-soft';
  return (
    <div
      role="group"
      aria-label={name}
      className={cn(
        'flex items-center justify-between rounded-full border border-qr-line bg-qr-surface text-qr-accent',
        className,
      )}
    >
      <button
        type="button"
        className={btn}
        disabled={!removable && quantity <= 1}
        onClick={() => onChange(quantity - 1)}
        aria-label={removes ? t('cart.remove', { name }) : t('cart.decrease', { name })}
      >
        {removes ? <Trash2 className="h-4 w-4" /> : <Minus className="h-4 w-4" />}
      </button>
      <span aria-live="polite" className="min-w-6 text-center text-base font-semibold tabular-nums text-qr-ink">
        {quantity}
      </span>
      <button
        type="button"
        className={btn}
        disabled={quantity >= MAX_LINE_QUANTITY}
        onClick={() => onChange(quantity + 1)}
        aria-label={t('cart.increase', { name })}
      >
        <Plus className="h-4 w-4" />
      </button>
    </div>
  );
}
