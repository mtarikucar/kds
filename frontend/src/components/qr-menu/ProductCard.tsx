import React from 'react';
import { useTranslation } from 'react-i18next';
import { Plus, Soup } from 'lucide-react';
import type { Product } from '../../types';
import { cn, formatCurrency } from '../../lib/utils';
import { menuImageUrl } from '../../features/qr-menu/imageUrl';
import { productImage } from '../../features/qr-menu/dishInfo';
import QuantityStepper from './QuantityStepper';
import { DishTags } from './DishFacts';

export type CardLayout = 'LIST' | 'GRID' | 'COMPACT';

interface ProductCardProps {
  product: Product;
  layout: CardLayout;
  currency: string;
  showImages: boolean;
  showDescription: boolean;
  showPrices: boolean;
  /** Ordering from the phone is on. */
  orderable: boolean;
  /** How many are in the cart, every variant counted. */
  inCart: number;
  /** Set when the row itself controls the cart line (dish without options). */
  onQuantityChange?: (quantity: number) => void;
  onAdd: () => void;
  onOpen: () => void;
  /** Guest is avoiding something and this dish says nothing about it. */
  allergensUnknown?: boolean;
}

/**
 * One dish. The whole card opens the details; the round button only adds.
 * Price, photo and button each have their own place, so nothing ever sits on
 * top of anything else, whatever the length of the name or the price.
 */
const ProductCard: React.FC<ProductCardProps> = ({
  product,
  layout,
  currency,
  showImages,
  showDescription,
  showPrices,
  orderable,
  inCart,
  onQuantityChange,
  onAdd,
  onOpen,
  allergensUnknown = false,
}) => {
  const { t } = useTranslation('common');
  const image = showImages && layout !== 'COMPACT' ? menuImageUrl(productImage(product)) : null;
  const canAdd = orderable && !product.soldByWeight;

  const openLayer = (
    <button
      type="button"
      onClick={onOpen}
      aria-label={t('dish.open', { name: product.name })}
      className="absolute inset-0 rounded-[inherit] focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-qr-accent"
    />
  );

  const price = showPrices && (
    <p className="flex flex-wrap items-baseline gap-x-1.5 text-base font-semibold tabular-nums text-qr-ink">
      {product.productType === 'COMBO' && (
        <span className="text-[13px] font-normal text-qr-muted">{t('qrMenu.startingFrom')}</span>
      )}
      <span className="whitespace-nowrap">
        {formatCurrency(product.price, currency)}
        {product.soldByWeight && (
          <span className="font-normal text-qr-muted"> / {t('dish.kg')}</span>
        )}
      </span>
      {product.campaignActive && product.listPrice != null && (
        <s className="text-[13px] font-normal text-qr-muted">
          {formatCurrency(product.listPrice, currency)}
        </s>
      )}
    </p>
  );

  const campaign = product.campaignActive && (
    <p className="mb-1 w-fit max-w-full truncate rounded-full bg-qr-primary px-2 py-0.5 text-xs font-semibold text-qr-on-primary">
      {product.campaignLabel || t('qrMenu.campaign')}
    </p>
  );

  const control =
    canAdd &&
    (onQuantityChange && inCart > 0 ? (
      <QuantityStepper
        quantity={inCart}
        onChange={onQuantityChange}
        name={product.name}
        removable
        className={cn('relative z-10', layout === 'GRID' ? 'w-full' : 'w-[7.5rem]')}
      />
    ) : layout === 'GRID' ? (
      // As wide and tall as the counter it turns into, so adding a dish never
      // moves the page under the thumb.
      <button
        type="button"
        onClick={onAdd}
        aria-label={t('dish.add', { name: product.name })}
        className="relative z-10 flex h-[2.875rem] w-full items-center justify-center gap-1.5 rounded-full bg-qr-soft font-semibold text-qr-accent active:scale-[0.98]"
      >
        <Plus className="h-5 w-5" aria-hidden="true" />
        {t('app.add', 'Add')}
        {inCart > 0 && <span className="tabular-nums">({inCart})</span>}
      </button>
    ) : (
      <button
        type="button"
        onClick={onAdd}
        aria-label={t('dish.add', { name: product.name })}
        className="relative z-10 flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-qr-primary text-qr-on-primary active:scale-95"
      >
        <Plus className="h-5 w-5" aria-hidden="true" />
        {inCart > 0 && (
          <span className="absolute -end-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full border border-qr-surface bg-qr-ink px-1 text-xs font-bold text-qr-surface">
            {inCart}
          </span>
        )}
      </button>
    ));

  const unknown = allergensUnknown && (
    <p className="mt-1 text-[13px] font-medium leading-5 text-qr-ink">{t('dish.unknownShort')}</p>
  );

  if (layout === 'GRID') {
    return (
      <article className="relative flex h-full flex-col overflow-hidden rounded-xl bg-qr-surface ring-1 ring-qr-line">
        {showImages && (
          <div className="relative aspect-[4/3] w-full overflow-hidden bg-qr-soft">
            {image ? (
              <img
                src={image}
                alt=""
                loading="lazy"
                decoding="async"
                className="absolute inset-0 h-full w-full object-cover"
              />
            ) : (
              <div className="flex h-full items-center justify-center">
                <Soup className="h-8 w-8 text-qr-accent opacity-40" aria-hidden="true" />
              </div>
            )}
          </div>
        )}
        <div className="flex flex-1 flex-col p-3">
          {campaign}
          <h3 className="line-clamp-3 text-base font-semibold leading-snug text-qr-ink">
            <bdi>{product.name}</bdi>
          </h3>
          {showDescription && product.description && (
            <p className="mt-0.5 line-clamp-2 text-sm leading-5 text-qr-muted">
              <bdi>{product.description}</bdi>
            </p>
          )}
          <DishTags product={product} className="mt-1" />
          {unknown}
          <div className="mt-auto space-y-2.5 pt-2">
            {price}
            {control}
          </div>
        </div>
        {openLayer}
      </article>
    );
  }

  const compact = layout === 'COMPACT';
  // Without a photo the button shares the price's line. In a column of its own
  // it narrowed the text when it grew into a counter, and the page jumped.
  const inline = !compact && !image;
  return (
    <article
      className={cn(
        'relative flex items-center gap-3 bg-qr-surface px-4',
        compact ? 'min-h-[3.75rem] py-2' : 'py-4',
      )}
    >
      <div className="min-w-0 flex-1">
        {campaign}
        <h3 className={cn('font-semibold leading-snug text-qr-ink', compact ? 'text-base' : 'text-[17px]')}>
          <bdi>{product.name}</bdi>
        </h3>
        {!compact && showDescription && product.description && (
          <p className="mt-1 line-clamp-2 text-[15px] leading-[1.4] text-qr-muted">
            <bdi>{product.description}</bdi>
          </p>
        )}
        {!compact && <DishTags product={product} className="mt-1" />}
        {unknown}
        {inline ? (
          <div className="mt-1.5 flex min-h-[2.875rem] items-center justify-between gap-3">
            {price || <span />}
            {control}
          </div>
        ) : (
          <div className={compact ? 'mt-0.5' : 'mt-2'}>{price}</div>
        )}
      </div>
      {!inline && (
        <div className="flex shrink-0 flex-col items-center gap-2">
          {image && (
            <img
              src={image}
              alt=""
              loading="lazy"
              decoding="async"
              className={cn('h-24 rounded-lg bg-qr-soft object-cover', canAdd ? 'w-[7.5rem]' : 'w-24')}
            />
          )}
          {control}
        </div>
      )}
      {openLayer}
    </article>
  );
};

export default ProductCard;
