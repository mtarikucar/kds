import { UtensilsCrossed } from 'lucide-react';
import { cn } from '../../lib/utils';

interface Props {
  /** Full address of the restaurant's own photo. */
  photo?: string | null;
  /** Sets the size. */
  className?: string;
  title?: string;
}

/** A product on the staff's screens: its photo, else a quiet sign. */
export default function ProductPicture({ photo, className, title }: Props) {
  return (
    <span title={title} className={cn('flex shrink-0 items-center justify-center overflow-hidden rounded-lg bg-slate-100', className)}>
      {photo ? (
        <img src={photo} alt="" loading="lazy" className="h-full w-full object-cover" />
      ) : (
        <UtensilsCrossed className="h-1/3 max-h-8 w-1/3 text-slate-300" aria-hidden />
      )}
    </span>
  );
}
