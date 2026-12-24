import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Gift, Search } from 'lucide-react';
import { toast } from 'sonner';
import Button from '../ui/Button';
import { useFormatCurrency } from '../../hooks/useFormatCurrency';
import { useCustomerSearch, useLoyaltySettings } from '../../features/customers/customersApi';
import { useCreatePayment } from '../../features/orders/ordersApi';
import { PaymentMethod, type Customer } from '../../types';

/** Default: 10 points = 1 lira. Each business can change it in Loyalty rules. */
export const LIRA_PER_POINT = 0.1;

/**
 * Lira value of `points`, capped at what is still due and rounded DOWN to a
 * whole number of points so the server never sees a fractional point.
 */
export function loyaltyPayable(
  points: number,
  due: number,
  perPoint: number = LIRA_PER_POINT,
): { points: number; amount: number } {
  const centsPerPoint = Math.max(1, Math.round(perPoint * 100));
  const maxPointsForDue = Math.floor(Math.round(due * 100) / centsPerPoint);
  const use = Math.max(0, Math.min(Math.floor(points), maxPointsForDue));
  return { points: use, amount: (use * centsPerPoint) / 100 };
}

interface Props {
  orderId: string;
  total: number;
  onPaid: (res: { orderFullyPaid: boolean }) => void;
}

/**
 * "Puanla öde" strip in the payment modal: find the customer, show their
 * points and spend them against the bill as a LOYALTY payment. The rest is
 * paid as usual.
 */
const LoyaltySection = ({ orderId, total, onPaid }: Props) => {
  const { t } = useTranslation('pos');
  const formatPrice = useFormatCurrency();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [customer, setCustomer] = useState<Customer | null>(null);
  const { data, isLoading } = useCustomerSearch(open ? search : '');
  const createPayment = useCreatePayment();
  const { data: loyaltyRules } = useLoyaltySettings(open);
  const perPoint = loyaltyRules?.currencyPerPoint ?? LIRA_PER_POINT;
  const customers = (data?.data ?? []).filter((c) => (c.loyaltyPoints ?? 0) > 0);

  if (total <= 0) return null;

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex w-full items-center gap-2 rounded-xl border border-violet-200 bg-violet-50 px-3 py-2 text-sm font-medium text-violet-900 hover:bg-violet-100"
        data-testid="loyalty-open"
      >
        <Gift className="h-4 w-4" />
        {t('payment.loyalty.open')}
      </button>
    );
  }

  const pay = customer ? loyaltyPayable(customer.loyaltyPoints ?? 0, total, perPoint) : null;

  const spend = () => {
    if (!customer || !pay || pay.points <= 0) return;
    createPayment.mutate(
      {
        orderId,
        amount: pay.amount,
        method: PaymentMethod.LOYALTY,
        customerId: customer.id,
        idempotencyKey: crypto.randomUUID(),
      },
      {
        onSuccess: () => {
          toast.success(
            t('payment.loyalty.applied', { points: pay.points, amount: formatPrice(pay.amount) }),
          );
          setCustomer(null);
          setOpen(false);
          onPaid({ orderFullyPaid: pay.amount >= total - 0.009 });
        },
      },
    );
  };

  return (
    <div data-testid="loyalty-section" className="space-y-2 rounded-xl border border-violet-200 bg-violet-50 p-3">
      <p className="flex items-center gap-1.5 text-sm font-semibold text-violet-900">
        <Gift className="h-4 w-4" />
        {t('payment.loyalty.title')}
      </p>
      <div className="relative">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={t('payment.account.searchPlaceholder')}
          aria-label={t('payment.account.searchPlaceholder')}
          className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm"
        />
      </div>
      {search && (
        <ul className="max-h-40 divide-y divide-violet-100 overflow-y-auto rounded-2xl ring-1 ring-violet-200 bg-white shadow-card">
          {isLoading && <li className="px-3 py-2 text-sm text-slate-500">…</li>}
          {!isLoading && customers.length === 0 && (
            <li className="px-3 py-2 text-sm text-slate-500">{t('payment.loyalty.none')}</li>
          )}
          {customers.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                onClick={() => setCustomer(c)}
                className={`flex w-full justify-between px-3 py-2 text-left text-sm ${
                  customer?.id === c.id ? 'bg-violet-100' : 'hover:bg-violet-50'
                }`}
              >
                <span className="truncate font-medium text-slate-800">{c.name}</span>
                <span className="text-xs text-slate-600">
                  {t('payment.loyalty.points', {
                    points: c.loyaltyPoints,
                    amount: formatPrice((c.loyaltyPoints ?? 0) * perPoint),
                  })}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {customer && pay && (
        <Button
          type="button"
          size="sm"
          className="w-full"
          disabled={pay.points <= 0 || createPayment.isPending}
          onClick={spend}
          data-testid="loyalty-spend"
        >
          {t('payment.loyalty.spend', { points: pay.points, amount: formatPrice(pay.amount) })}
        </Button>
      )}
    </div>
  );
};

export default LoyaltySection;
