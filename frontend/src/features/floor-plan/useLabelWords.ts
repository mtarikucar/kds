import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useCountryProfile } from '../../hooks/useCountryProfile';
import { useLocale } from '../../hooks/useLocale';
import { formatCurrencyForLocale } from '../../lib/utils';

/**
 * What the 3D labels say next to a table's number. The same object until the
 * language or the currency changes: new words mean that all labels are drawn anew.
 */
export function useLabelWords() {
  const { t } = useTranslation('floorPlan');
  const { intlLocale } = useLocale();
  const { currency } = useCountryProfile();
  return useMemo(
    () => ({
      callText: { order: t('venue.calls.order'), bill: t('venue.calls.bill'), waiter: t('venue.calls.waiter') },
      // Whole amounts are read at a glance; the table's card has the rest.
      money: (amount: number) => formatCurrencyForLocale(intlLocale, amount, currency, 0),
    }),
    [t, intlLocale, currency],
  );
}
