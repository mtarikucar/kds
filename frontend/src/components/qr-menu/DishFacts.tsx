import { useTranslation } from 'react-i18next';
import { AlertCircle, Info } from 'lucide-react';
import type { Product } from '../../types';
import { DIETARY_TAGS } from '../../features/qr-menu/dishInfo';
import { cn } from '../../lib/utils';

/** Small facts under a dish on the list: vegan, spicy, alcohol, pork, kcal. */
export function DishTags({ product, className }: { product: Product; className?: string }) {
  const { t } = useTranslation('common');
  const tags = DIETARY_TAGS.filter((tag) => product.dietaryTags?.includes(tag)).map((tag) =>
    t(`dish.tag.${tag}`),
  );
  // Vegan already says vegetarian.
  if (product.dietaryTags?.includes('VEGAN') && product.dietaryTags.includes('VEGETARIAN')) {
    tags.shift();
  }
  const parts = [
    ...tags,
    ...(product.containsAlcohol ? [t('dish.containsAlcohol')] : []),
    ...(product.containsPork ? [t('dish.containsPork')] : []),
    ...(product.calories ? [t('dish.kcal', { count: product.calories })] : []),
  ];
  if (!parts.length) return null;
  return (
    <p className={cn('text-[13px] leading-5 text-qr-muted', className)}>{parts.join(' · ')}</p>
  );
}

const Chip = ({ children, strong }: { children: React.ReactNode; strong?: boolean }) => (
  <li
    className={cn(
      'rounded-full px-3 py-1 text-sm',
      strong ? 'bg-qr-ink font-semibold text-qr-surface' : 'border border-qr-line text-qr-ink',
    )}
  >
    {children}
  </li>
);

/**
 * What the guest has a legal right to know about a dish: ingredients,
 * allergens, alcohol, pork and energy. What the restaurant has not entered is
 * said out loud, because a silent screen reads as "contains none".
 */
export default function DishFacts({ product }: { product: Product }) {
  const { t } = useTranslation('common');
  const allergens = product.allergens ?? [];
  const facts = DIETARY_TAGS.filter((tag) => product.dietaryTags?.includes(tag));
  const heading = 'text-sm font-semibold text-qr-ink';

  return (
    <section className="space-y-4" aria-label={t('dish.info')}>
      {product.ingredients && (
        <div>
          <h3 className={heading}>{t('qrMenu.ingredients')}</h3>
          <p className="mt-1 whitespace-pre-line text-[15px] leading-6 text-qr-muted">
            <bdi>{product.ingredients}</bdi>
          </p>
        </div>
      )}
      <div>
        <h3 className={heading}>{t('dish.allergens')}</h3>
        {allergens.length > 0 && (
          <ul className="mt-2 flex flex-wrap gap-1.5">
            {allergens.map((code) => (
              <Chip key={code} strong>
                {t(`dish.allergen.${code}`)}
              </Chip>
            ))}
          </ul>
        )}
        {allergens.length === 0 && product.allergensReviewed && (
          <p className="mt-1 text-[15px] leading-6 text-qr-muted">{t('dish.noAllergens')}</p>
        )}
        {!product.allergensReviewed && (
          <p className="mt-1 flex gap-2 text-[15px] leading-6 text-qr-muted">
            <Info className="mt-1 h-4 w-4 shrink-0" aria-hidden="true" />
            {t('dish.allergensUnknown')}
          </p>
        )}
      </div>
      {(product.containsAlcohol || product.containsPork) && (
        <p className="flex items-center gap-2 text-[15px] font-semibold text-qr-ink">
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          {[
            product.containsAlcohol && t('dish.containsAlcohol'),
            product.containsPork && t('dish.containsPork'),
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
      )}
      {(facts.length > 0 || !!product.calories) && (
        <ul className="flex flex-wrap gap-1.5">
          {facts.map((tag) => (
            <Chip key={tag}>{t(`dish.tag.${tag}`)}</Chip>
          ))}
          {!!product.calories && <Chip>{t('dish.kcal', { count: product.calories })}</Chip>}
        </ul>
      )}
    </section>
  );
}
