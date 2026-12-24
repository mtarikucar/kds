import React from 'react';
import type { LucideIcon } from 'lucide-react';
import room from '../../assets/room.webp';
import { cn } from '../../lib/utils';
import { Button } from './Button';

interface EmptyStateProps extends React.HTMLAttributes<HTMLDivElement> {
  /** Instead of the picture of the room: for a small list inside a card. */
  icon?: LucideIcon;
  title: string;
  description?: string;
  /** Optional call-to-action ("Add your first product"). */
  actionLabel?: string;
  onAction?: () => void;
}

/**
 * Shared empty-state for lists/tables whose query returned zero rows.
 * Callers pass already-translated strings (the component stays
 * i18n-agnostic, same convention as Card/Input).
 *
 *   {products.length === 0 && (
 *     <EmptyState
 *       icon={Package}
 *       title={t('menu:noProducts')}
 *       description={t('menu:noProductsHint')}
 *       actionLabel={t('menu:addProduct')}
 *       onAction={() => setShowCreate(true)}
 *     />
 *   )}
 */
const EmptyState = React.forwardRef<HTMLDivElement, EmptyStateProps>(
  (
    { className, icon: Icon, title, description, actionLabel, onAction, ...props },
    ref,
  ) => {
    return (
      <div
        ref={ref}
        className={cn(
          'flex flex-col items-center justify-center px-6 py-12 text-center',
          className,
        )}
        {...props}
      >
        {Icon ? (
          <Icon className="h-8 w-8 text-slate-400" aria-hidden="true" />
        ) : (
          <img src={room} alt="" className="w-60 max-w-full" />
        )}
        <h3 className={cn('font-heading font-semibold text-slate-900', Icon ? 'mt-3 text-base' : 'mt-4 text-xl')}>
          {title}
        </h3>
        {description && (
          <p className="mt-1.5 max-w-md text-base text-slate-600">{description}</p>
        )}
        {actionLabel && onAction && (
          <Button variant="primary" className="mt-5" onClick={onAction}>
            {actionLabel}
          </Button>
        )}
      </div>
    );
  },
);

EmptyState.displayName = 'EmptyState';

export { EmptyState };
export default EmptyState;
