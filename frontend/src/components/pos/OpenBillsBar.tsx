import { useTranslation } from 'react-i18next';
import { Plus, Receipt } from 'lucide-react';
import type { Order } from '../../types';
import { useFormatCurrency } from '../../hooks/useFormatCurrency';
import { orderRemainingDue } from '../../pages/pos/posCart';

interface OpenBillsBarProps {
  orders: Order[];
  currentOrderId: string | null;
  onSelect: (orderId: string) => void;
  onNew: () => void;
}

/** The table's open bills: which one is on screen, and a way to the others. */
const OpenBillsBar = ({ orders, currentOrderId, onSelect, onNew }: OpenBillsBarProps) => {
  const { t } = useTranslation('pos');
  const formatPrice = useFormatCurrency();

  return (
    <div className="flex shrink-0 items-center gap-2 overflow-x-auto border-b border-slate-200 bg-white px-3 py-1.5" aria-label={t('bills.onTable')}>
      {orders.map((order) => {
        const active = order.id === currentOrderId;
        return (
          <button
            key={order.id}
            type="button"
            onClick={() => onSelect(order.id)}
            aria-pressed={active}
            title={order.orderNumber}
            data-testid="open-bill"
            className={`inline-flex h-10 shrink-0 items-center gap-2 rounded-lg border px-3 text-sm font-medium transition-colors ${
              active
                ? 'border-primary-300 bg-primary-50 text-primary-700'
                : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
            }`}
          >
            <Receipt className="h-4 w-4" />
            <span>#{order.orderNumber.replace(/^ORD-\d+-/, '')}</span>
            <span className="tabular-nums">{formatPrice(orderRemainingDue(order))}</span>
          </button>
        );
      })}
      <button
        type="button"
        onClick={onNew}
        aria-pressed={!currentOrderId}
        data-testid="new-bill"
        className={`inline-flex h-10 shrink-0 items-center gap-1.5 rounded-lg border border-dashed px-3 text-sm font-medium ${
          currentOrderId
            ? 'border-slate-300 bg-white text-slate-600 hover:border-primary-300 hover:text-primary-700'
            : 'border-primary-300 bg-primary-50 text-primary-700'
        }`}
      >
        <Plus className="h-4 w-4" />
        {t('bills.new')}
      </button>
    </div>
  );
};

export default OpenBillsBar;
