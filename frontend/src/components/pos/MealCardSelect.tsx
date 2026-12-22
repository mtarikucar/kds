import { useTranslation } from 'react-i18next';
import { isMealCard, mealCardLabel, type MealCard } from '../../lib/mealCards';

interface MealCardSelectProps {
  cards: MealCard[];
  value: string;
  onChange: (card: MealCard) => void;
}

/** The meal cards as one narrow list, next to the cash/card buttons of a row. */
const MealCardSelect = ({ cards, value, onChange }: MealCardSelectProps) => {
  const { t } = useTranslation('pos');
  if (cards.length === 0) return null;
  const picked = isMealCard(value);
  return (
    <select
      aria-label={t('payment.mealCard.title')}
      value={picked ? value : ''}
      onChange={(e) => onChange(e.target.value as MealCard)}
      className={`max-w-[8.5rem] rounded-lg border-0 py-1 pl-2 pr-7 text-xs ${
        picked ? 'bg-indigo-100 font-semibold text-indigo-700' : 'bg-white text-slate-500'
      }`}
    >
      <option value="" disabled>
        {t('payment.mealCard.title')}
      </option>
      {cards.map((card) => (
        <option key={card} value={card}>
          {mealCardLabel(card, t)}
        </option>
      ))}
    </select>
  );
};

export default MealCardSelect;
