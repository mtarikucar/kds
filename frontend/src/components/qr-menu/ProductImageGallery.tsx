import React, { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '../../lib/utils';
import { menuImageUrl } from '../../features/qr-menu/imageUrl';

/** Photos of one dish. The browser's own swipe does the paging. */
const ProductImageGallery: React.FC<{
  images: { url: string; alt?: string }[];
  className?: string;
}> = ({ images, className }) => {
  const { t } = useTranslation('common');
  const strip = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);

  const go = (step: number) => {
    const next = strip.current?.children[index + step] as HTMLElement | undefined;
    next?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'start' });
  };
  const arrow =
    'absolute top-1/2 hidden h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-qr-surface text-qr-ink disabled:opacity-0 sm:flex';

  return (
    <div className={cn('relative', className)}>
      <div
        ref={strip}
        onScroll={(e) => {
          const el = e.currentTarget;
          // Math.abs: scrollLeft counts down from zero in right-to-left.
          setIndex(Math.round(Math.abs(el.scrollLeft) / (el.clientWidth || 1)));
        }}
        className="flex h-full snap-x snap-mandatory overflow-x-auto scrollbar-hide"
      >
        {images.map((image, i) => (
          <img
            key={image.url}
            src={menuImageUrl(image.url) ?? undefined}
            alt={image.alt || t('qrMenu.productImage', 'Product image')}
            loading={i === 0 ? 'eager' : 'lazy'}
            decoding="async"
            className="h-full w-full shrink-0 snap-start object-cover"
          />
        ))}
      </div>
      {images.length > 1 && (
        <>
          <button
            type="button"
            aria-label={t('qrMenu.previousPhoto')}
            disabled={index === 0}
            onClick={() => go(-1)}
            className={cn(arrow, 'start-3')}
          >
            <ChevronLeft className="rtl-flip h-5 w-5" aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label={t('qrMenu.nextPhoto')}
            disabled={index === images.length - 1}
            onClick={() => go(1)}
            className={cn(arrow, 'end-3')}
          >
            <ChevronRight className="rtl-flip h-5 w-5" aria-hidden="true" />
          </button>
          <p className="absolute bottom-3 end-3 rounded-full bg-black/65 px-2.5 py-1 text-[13px] font-semibold tabular-nums text-white">
            {index + 1}/{images.length}
          </p>
        </>
      )}
    </div>
  );
};

export default ProductImageGallery;
