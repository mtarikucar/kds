import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { Check } from 'lucide-react';
import type { Product } from '../../types';
import { ALLERGEN_CODES, DIETARY_TAGS } from '../../features/qr-menu/dishInfo';
import { cn } from '../../lib/utils';

export interface GuestInfo {
  allergens: string[];
  /** The restaurant has answered the allergen question, "none" included. */
  allergensReviewed: boolean;
  containsAlcohol: boolean;
  containsPork: boolean;
  calories: number | null;
  dietaryTags: string[];
}

export const EMPTY_GUEST_INFO: GuestInfo = {
  allergens: [],
  allergensReviewed: false,
  containsAlcohol: false,
  containsPork: false,
  calories: null,
  dietaryTags: [],
};

export const guestInfoOf = (p: Product): GuestInfo => ({
  allergens: p.allergens ?? [],
  allergensReviewed: p.allergensReviewed ?? false,
  containsAlcohol: p.containsAlcohol ?? false,
  containsPork: p.containsPork ?? false,
  calories: p.calories ?? null,
  dietaryTags: p.dietaryTags ?? [],
});

const MAX_KCAL = 9999;

function Chip({
  on,
  onClick,
  children,
}: {
  on: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={on}
      onClick={onClick}
      className={cn(
        'inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-sm transition-colors',
        on
          ? 'border-primary-600 bg-primary-600 font-medium text-white'
          : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50',
      )}
    >
      {on && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
      {children}
    </button>
  );
}

/** Allergens, alcohol, pork, energy and diet: what the QR menu tells guests. */
export default function GuestInfoFields({
  value,
  onChange,
}: {
  value: GuestInfo;
  onChange: (value: GuestInfo) => void;
}) {
  const { t } = useTranslation(['menu', 'common']);
  const kcalId = useId();
  const set = (patch: Partial<GuestInfo>) => onChange({ ...value, ...patch });
  const toggle = (list: string[], code: string) =>
    list.includes(code) ? list.filter((c) => c !== code) : [...list, code];
  const none = value.allergensReviewed && value.allergens.length === 0;

  return (
    <div className="space-y-5">
      <div role="group" aria-label={t('common:dish.allergens')}>
        <p className="text-sm font-medium text-slate-700">{t('common:dish.allergens')}</p>
        <p className="mb-2 mt-0.5 text-sm text-slate-500">
          {value.allergensReviewed ? t('guestInfo.allergensHint') : t('guestInfo.allergensMissing')}
        </p>
        <div className="flex flex-wrap gap-2">
          <Chip on={none} onClick={() => set({ allergens: [], allergensReviewed: !none })}>
            {t('guestInfo.noAllergens')}
          </Chip>
          {ALLERGEN_CODES.map((code) => (
            <Chip
              key={code}
              on={value.allergens.includes(code)}
              onClick={() => {
                const allergens = toggle(value.allergens, code);
                // Unticking the last one is "not answered", never "contains none".
                set({ allergens, allergensReviewed: allergens.length > 0 });
              }}
            >
              {t(`common:dish.allergen.${code}`)}
            </Chip>
          ))}
        </div>
      </div>

      <div role="group" aria-label={t('guestInfo.mustDeclare')}>
        <p className="mb-2 text-sm font-medium text-slate-700">{t('guestInfo.mustDeclare')}</p>
        <div className="flex flex-wrap gap-2">
          <Chip
            on={value.containsAlcohol}
            onClick={() => set({ containsAlcohol: !value.containsAlcohol })}
          >
            {t('common:dish.containsAlcohol')}
          </Chip>
          <Chip on={value.containsPork} onClick={() => set({ containsPork: !value.containsPork })}>
            {t('common:dish.containsPork')}
          </Chip>
        </div>
      </div>

      <div role="group" aria-label={t('guestInfo.diet')}>
        <p className="mb-2 text-sm font-medium text-slate-700">{t('guestInfo.diet')}</p>
        <div className="flex flex-wrap gap-2">
          {DIETARY_TAGS.map((tag) => (
            <Chip
              key={tag}
              on={value.dietaryTags.includes(tag)}
              onClick={() => set({ dietaryTags: toggle(value.dietaryTags, tag) })}
            >
              {t(`common:dish.tag.${tag}`)}
            </Chip>
          ))}
        </div>
      </div>

      <div>
        <label htmlFor={kcalId} className="mb-1 block text-sm font-medium text-slate-700">
          {t('guestInfo.calories')}
        </label>
        <input
          id={kcalId}
          type="text"
          inputMode="numeric"
          value={value.calories ?? ''}
          onChange={(e) => {
            const digits = e.target.value.replace(/\D/g, '');
            set({ calories: digits ? Math.min(MAX_KCAL, Number(digits)) || null : null });
          }}
          className="w-32 rounded-md border border-slate-300 px-3 py-2 focus:outline-none focus:ring-2 focus:ring-primary-500"
        />
      </div>
    </div>
  );
}
