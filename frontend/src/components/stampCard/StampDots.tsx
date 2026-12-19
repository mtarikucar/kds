import { Check, Gift } from 'lucide-react';

/** The card's circles: filled ones are stamps, the last circle is the gift. */
export default function StampDots({
  required,
  filled,
  color = '#f97316',
  size = 'md',
}: {
  required: number;
  filled: number;
  color?: string;
  size?: 'sm' | 'md';
}) {
  const dim = size === 'sm' ? 'h-7 w-7' : 'h-10 w-10';
  return (
    <div className="flex flex-wrap gap-2" role="img" aria-label={`${filled}/${required}`}>
      {Array.from({ length: required }, (_, i) => {
        const on = i < filled;
        const last = i === required - 1;
        return (
          <span
            key={i}
            className={`${dim} flex items-center justify-center rounded-full border-2`}
            style={{
              borderColor: color,
              backgroundColor: on ? color : 'transparent',
              color: on ? '#fff' : color,
            }}
          >
            {on ? <Check className="h-4 w-4" /> : last ? <Gift className="h-4 w-4" /> : null}
          </span>
        );
      })}
    </div>
  );
}
