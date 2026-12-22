import { useTranslation } from 'react-i18next';
import { mealCardLabel, type MealCard } from '../../lib/mealCards';

interface MealCardPickerProps {
  cards: MealCard[];
  /** The picked card; anything else means none is picked yet. */
  value?: string | null;
  onChange: (card: MealCard) => void;
  disabled?: boolean;
}

/** Which meal card is it? One big button per card the business takes. */
const MealCardPicker = ({ cards, value, onChange, disabled = false }: MealCardPickerProps) => {
  const { t } = useTranslation('pos');
  return (
    <div role="group" aria-label={t('payment.mealCard.pick')} className="flex flex-wrap gap-2">
      {cards.map((card) => (
        <button
          key={card}
          type="button"
          aria-pressed={value === card}
          disabled={disabled}
          onClick={() => onChange(card)}
          className={`min-h-[44px] rounded-xl border-2 px-4 py-2 text-sm font-semibold transition-colors disabled:opacity-50 ${
            value === card
              ? 'border-primary-500 bg-primary-50 text-primary-700'
              : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
          }`}
        >
          {mealCardLabel(card, t)}
        </button>
      ))}
    </div>
  );
};

export default MealCardPicker;
