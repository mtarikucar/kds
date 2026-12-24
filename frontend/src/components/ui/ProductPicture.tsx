import { UtensilsCrossed } from 'lucide-react';
import { foodPicture } from '../../lib/foodPicture';
import { cn } from '../../lib/utils';

interface Props {
  name: string;
  /** Full address of the restaurant's own photo. */
  photo?: string | null;
  /** Sets the size. */
  className?: string;
  title?: string;
}

/** A product on the staff's screens: its photo, else a drawing of the dish, else a quiet sign. */
export default function ProductPicture({ name, photo, className, title }: Props) {
  const src = photo || foodPicture(name);
  return (
    <span title={title} className={cn('flex shrink-0 items-center justify-center overflow-hidden rounded-xl bg-slate-100', className)}>
      {src ? (
        <img src={src} alt="" loading="lazy" className={cn('h-full w-full', photo ? 'object-cover' : 'object-contain')} />
      ) : (
        <UtensilsCrossed className="h-1/3 max-h-8 w-1/3 text-slate-300" aria-hidden />
      )}
    </span>
  );
}
