import { useTranslation } from 'react-i18next';
import { Check } from 'lucide-react';
import type { Product } from '../../types';
import { ALLERGEN_CODES, type AvoidCode } from '../../features/qr-menu/dishInfo';
import { cn } from '../../lib/utils';
import BottomSheet from './BottomSheet';

/** "What do you avoid?": hides the dishes that contain what is ticked. */
export default function AvoidSheet({
  isOpen,
  onClose,
  products,
  avoid,
  onChange,
}: {
  isOpen: boolean;
  onClose: () => void;
  products: Product[];
  avoid: AvoidCode[];
  onChange: (avoid: AvoidCode[]) => void;
}) {
  const { t } = useTranslation('common');
  const options: AvoidCode[] = [
    ...ALLERGEN_CODES,
    ...(products.some((p) => p.containsAlcohol) ? (['ALCOHOL'] as const) : []),
    ...(products.some((p) => p.containsPork) ? (['PORK'] as const) : []),
  ];

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={onClose}
      title={t('avoid.title')}
      footer={
        <div className="flex gap-3">
          {avoid.length > 0 && (
            <button
              type="button"
              onClick={() => onChange([])}
              className="h-12 rounded-full px-4 font-semibold text-qr-accent"
            >
              {t('avoid.clear')}
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="h-12 flex-1 rounded-full bg-qr-primary font-semibold text-qr-on-primary"
          >
            {t('avoid.show')}
          </button>
        </div>
      }
    >
      <div className="px-5 pb-5">
        <p className="mb-4 text-[15px] leading-6 text-qr-muted">{t('avoid.description')}</p>
        <div className="flex flex-wrap gap-2">
          {options.map((code) => {
            const on = avoid.includes(code);
            return (
              <button
                key={code}
                type="button"
                role="checkbox"
                aria-checked={on}
                onClick={() => onChange(on ? avoid.filter((c) => c !== code) : [...avoid, code])}
                className={cn(
                  'flex h-11 items-center gap-1.5 rounded-full border px-4 text-[15px]',
                  on
                    ? 'border-qr-primary bg-qr-primary font-semibold text-qr-on-primary'
                    : 'border-qr-line text-qr-ink',
                )}
              >
                {on && <Check className="h-4 w-4" aria-hidden="true" />}
                {code === 'ALCOHOL'
                  ? t('avoid.alcohol')
                  : code === 'PORK'
                    ? t('avoid.pork')
                    : t(`dish.allergen.${code}`)}
              </button>
            );
          })}
        </div>
      </div>
    </BottomSheet>
  );
}
