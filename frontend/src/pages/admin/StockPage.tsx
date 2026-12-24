import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Package, ClipboardList, Truck, ChefHat, Wrench, LucideIcon } from 'lucide-react';
import { cn } from '../../lib/utils';
import { STOCK_TABS, parseStockTab, type StockTab } from './stockTabs';
import ItemsTab from './stock/ItemsTab';
import OrdersTab from './stock/OrdersTab';
import SuppliersHub from './stock/SuppliersHub';
import CostingTab from './stock/CostingTab';
import OperationsTab from './stock/OperationsTab';
import { PageTitle } from '../../components/layout/PageTitle';

const ICONS: Record<StockTab, LucideIcon> = {
  items: Package,
  orders: ClipboardList,
  suppliers: Truck,
  costing: ChefHat,
  operations: Wrench,
};

// Tab lives in the URL (?tab=…) so refresh/deep-link/back all work — same
// convention as Tables (?view). Unknown tab → items; the retired 'guide' tab
// redirects to suppliers, where its content moved.
const StockPage = () => {
  const { t } = useTranslation('stock');
  const [searchParams, setSearchParams] = useSearchParams();
  const active = parseStockTab(searchParams.get('tab'));

  const setTab = (tab: StockTab) =>
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (tab === 'items') next.delete('tab');
        else next.set('tab', tab);
        return next;
      },
      { replace: false },
    );

  return (
    <div className="space-y-6">
      <PageTitle>{t('title')}</PageTitle>

      <div>
        <nav className="tab-strip" role="tablist" aria-label={t('title')}>
          {STOCK_TABS.map((tab) => {
            const Icon = ICONS[tab];
            const selected = active === tab;
            return (
              <button
                key={tab}
                role="tab"
                aria-selected={selected}
                onClick={() => setTab(tab)}
                className={cn(
                  'tab',
                  selected
                    ? 'tab-on'
                    : '',
                )}
              >
                <Icon className="h-4 w-4" />
                {t(`nav.${tab}`)}
              </button>
            );
          })}
        </nav>
      </div>

      {active === 'items' && <ItemsTab />}
      {active === 'orders' && <OrdersTab />}
      {active === 'suppliers' && <SuppliersHub />}
      {active === 'costing' && <CostingTab />}
      {active === 'operations' && <OperationsTab />}
    </div>
  );
};

export default StockPage;
