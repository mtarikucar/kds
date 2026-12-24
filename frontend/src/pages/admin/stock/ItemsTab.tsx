import { useTranslation } from 'react-i18next';
import { Tally } from '../../../components/ui/Tally';
import StockItemsTab from '../../../features/stock-management/components/StockItemsTab';
import { useStockDashboard, useStockValuation } from '../../../features/stock-management/stockManagementApi';
import { useFormatCurrency } from '../../../hooks/useFormatCurrency';

// Malzemeler = the item catalog plus a slim stat header lifted from the old
// dashboard tab (so the standalone dashboard tab can go away).
export default function ItemsTab() {
  const { t } = useTranslation('stock');
  const formatCurrency = useFormatCurrency();
  const { data: dash } = useStockDashboard();
  const { data: valuation } = useStockValuation();

  const stats = [
    { label: t('dashboard.totalItems', 'Toplam Malzeme'), value: dash?.totalItems ?? '—' },
    { label: t('dashboard.activeItems', 'Aktif'), value: dash?.activeItems ?? '—' },
    { label: t('dashboard.lowStock', 'Düşük Stok'), value: dash?.lowStockCount ?? '—', alert: (dash?.lowStockCount ?? 0) > 0 },
    { label: t('dashboard.expiringSoon', 'Yaklaşan SKT'), value: dash?.expiringBatchCount ?? '—' },
    { label: t('sections.valuation'), value: valuation ? formatCurrency(Number(valuation.totalValue ?? 0)) : '—' },
  ];

  return (
    <div className="space-y-6">
      <Tally items={stats} />
      <StockItemsTab />
    </div>
  );
}
