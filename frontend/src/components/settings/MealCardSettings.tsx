import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { UtensilsCrossed } from 'lucide-react';
import { useGetPosSettings, useUpdatePosSettings } from '../../features/pos/posApi';
import { useCountryProfile } from '../../hooks/useCountryProfile';
import { MEAL_CARDS, isMealCard, mealCardLabel, type MealCard } from '../../lib/mealCards';
import { SettingsSection, SettingsGroup } from './SettingsSection';

/** Yemek kartları: which ones the till offers as a payment method. */
const MealCardSettings = () => {
  const { t } = useTranslation(['settings', 'pos']);
  const { countryCode } = useCountryProfile();
  const { data } = useGetPosSettings();
  const { mutateAsync, isPending } = useUpdatePosSettings();
  const [cards, setCards] = useState<MealCard[]>([]);

  useEffect(() => {
    if (data) setCards((data.mealCards ?? []).filter(isMealCard));
  }, [data]);

  if (countryCode !== 'TR') return null;

  // Always in the same order, so the buttons on the till never move about.
  const toggle = (card: MealCard) =>
    setCards((prev) => MEAL_CARDS.filter((c) => (c === card) !== prev.includes(c)));

  const save = async () => {
    try {
      await mutateAsync({ mealCards: cards });
      toast.success(t('autoSave.savedSuccess'));
    } catch {
      toast.error(t('settingsFailed'));
    }
  };

  return (
    <SettingsSection
      title={t('mealCards.title')}
      description={t('mealCards.description')}
      icon={<UtensilsCrossed className="w-4 h-4" />}
    >
      <SettingsGroup>
        <div className="grid gap-2 py-3 sm:grid-cols-3">
          {MEAL_CARDS.map((card) => (
            <label
              key={card}
              className="flex min-h-[44px] cursor-pointer items-center gap-2 rounded-lg border border-slate-200 px-3 text-sm text-slate-700"
            >
              <input
                type="checkbox"
                checked={cards.includes(card)}
                disabled={!data}
                onChange={() => toggle(card)}
              />
              {mealCardLabel(card, t)}
            </label>
          ))}
        </div>
        <p className="text-xs text-slate-500">{t('mealCards.taxNote')}</p>
        <div className="flex justify-end pb-1 pt-3">
          <button
            type="button"
            onClick={save}
            disabled={isPending || !data}
            className="rounded-lg bg-primary-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
          >
            {t('onlineOrder.save')}
          </button>
        </div>
      </SettingsGroup>
    </SettingsSection>
  );
};

export default MealCardSettings;
