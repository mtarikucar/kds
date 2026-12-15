import { useTranslation } from 'react-i18next';
import { CalendarCheck } from 'lucide-react';
import Button from '../ui/Button';
import { useFormatCurrency } from '../../hooks/useFormatCurrency';
import {
  useApplyReservationDeposit,
  useDepositCandidates,
  type ApplyDepositResult,
} from '../../features/reservations/reservationsApi';
import { toast } from 'sonner';

interface Props {
  orderId: string;
  onApplied: (result: ApplyDepositResult) => void;
}

/**
 * "Use the reservation deposit" strip in the payment modal. Lists the held
 * deposits for this branch around today (this table's first); one tap counts
 * a deposit against the bill. Renders nothing when there is none.
 */
const DepositSection = ({ orderId, onApplied }: Props) => {
  const { t } = useTranslation('pos');
  const formatPrice = useFormatCurrency();
  const { data: candidates } = useDepositCandidates(orderId);
  const apply = useApplyReservationDeposit();

  if (!candidates || candidates.length === 0) return null;

  const use = (reservationId: string) =>
    apply.mutate(
      { orderId, reservationId },
      {
        onSuccess: (res) => {
          const leftover = Number(res.leftoverToRefund);
          toast.success(t('payment.deposit.applied', { amount: formatPrice(Number(res.appliedAmount)) }));
          if (leftover > 0) {
            toast.info(t('payment.deposit.leftover', { amount: formatPrice(leftover) }), {
              duration: 10_000,
            });
          }
          onApplied(res);
        },
      },
    );

  return (
    <div data-testid="deposit-section" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3">
      <p className="flex items-center gap-1.5 text-sm font-semibold text-emerald-900 mb-2">
        <CalendarCheck className="h-4 w-4" />
        {t('payment.deposit.title')}
      </p>
      <ul className="space-y-2">
        {candidates.slice(0, 4).map((c) => (
          <li key={c.id} className="flex items-center justify-between gap-2 text-sm">
            <span className="min-w-0 truncate text-emerald-900">
              <span className="font-medium">{c.customerName}</span>{' '}
              <span className="text-emerald-700">
                · {c.startTime} · {formatPrice(Number(c.depositAmount))}
                {c.sameTable ? ` · ${t('payment.deposit.thisTable')}` : ''}
              </span>
            </span>
            <Button
              size="sm"
              variant="success"
              onClick={() => use(c.id)}
              disabled={apply.isPending}
              data-testid={`use-deposit-${c.id}`}
            >
              {t('payment.deposit.use')}
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
};

export default DepositSection;
