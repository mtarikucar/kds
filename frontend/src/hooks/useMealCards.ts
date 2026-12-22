import { useMemo } from 'react';
import { useGetPosSettings } from '../features/pos/posApi';
import { isMealCard, type MealCard } from '../lib/mealCards';
import { useCountryProfile } from './useCountryProfile';

/** The meal cards this business takes. They are Turkish cards: none elsewhere. */
export const useMealCards = (): MealCard[] => {
  const { data } = useGetPosSettings();
  const { countryCode } = useCountryProfile();
  const saved = data?.mealCards;
  return useMemo(
    () => (countryCode === 'TR' ? (saved ?? []).filter(isMealCard) : []),
    [saved, countryCode],
  );
};
