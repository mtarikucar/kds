import { useTranslation } from 'react-i18next';
import { Banknote, CreditCard, Gift } from 'lucide-react';
import type { BillPaymentMethod } from '../../features/qr-menu/useTableService';
import { rewardsHere } from '../../features/nativeApp/appPages';

/** "How will you pay?": decides what the waiter brings to the table. */
export default function BillMethodPicker({
  onChoose,
  disabled = false,
}: {
  onChoose: (method: BillPaymentMethod) => void;
  disabled?: boolean;
}) {
  const { t } = useTranslation('common');
  const options = [
    {
      method: 'CARD' as const,
      Icon: CreditCard,
      label: t('bill.payByCard', 'Card'),
      hint: t('bill.payByCardHint', 'The waiter brings the card machine'),
    },
    {
      method: 'CASH' as const,
      Icon: Banknote,
      label: t('bill.payByCash', 'Cash'),
      hint: t('bill.payByCashHint', 'The waiter brings the bill'),
    },
    {
      method: 'POINTS' as const,
      Icon: Gift,
      label: t('bill.payByPoints', 'With my points'),
      hint: t('bill.payByPointsHint', 'Your points come off the bill, pay the rest'),
    },
  ];
  return (
    <div role="group" aria-label={t('bill.howToPay', 'How will you pay?')}>
      <p className="mb-1 font-semibold">{t('bill.howToPay', 'How will you pay?')}</p>
      <div className="divide-y divide-qr-line">
        {options.filter((o) => o.method !== 'POINTS' || rewardsHere()).map(({ method, Icon, label, hint }) => (
          <button
            key={method}
            type="button"
            disabled={disabled}
            onClick={() => onChoose(method)}
            className="flex min-h-14 w-full items-center gap-3 py-2.5 text-start disabled:opacity-50"
          >
            <Icon className="h-5 w-5 shrink-0 text-qr-accent" aria-hidden="true" />
            <span className="min-w-0">
              <span className="block font-semibold">{label}</span>
              <span className="block text-sm text-qr-muted">{hint}</span>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
