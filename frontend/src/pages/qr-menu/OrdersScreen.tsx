import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import axios from 'axios';
import { toast } from 'sonner';
import QRMenuLayout, { MenuData } from './QRMenuLayout';
import OrdersContent from '../../components/qr-menu/OrdersContent';
import SelfPayModal from '../../components/qr-menu/SelfPayModal';
import type { Order } from '../../types';
import { remintCustomerSessionOn401 } from '../../features/qr-menu/customerSession';
import { reorderFromMenu } from '../../features/qr-menu/orders';
import { onWhiteCard } from '../../features/qr-menu/theme';
import { useTableService } from '../../features/qr-menu/useTableService';
import { useCartStore } from '../../store/cartStore';
import { buildQRMenuUrl } from '../../utils/subdomain';

const POLL_MS = 5000;

/**
 * Order tracking, shared by /qr-menu/:tenantId/orders and the restaurant's own
 * address (/orders on a subdomain or custom domain).
 */
const OrdersScreen = ({
  tenantId: urlTenantId,
  subdomain,
}: {
  tenantId?: string;
  subdomain?: string;
}) => {
  const { t } = useTranslation('common');
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const [menuData, setMenuData] = useState<MenuData | null>(null);
  const tableId = menuData?.table === null ? null : searchParams.get('tableId');
  const tenantId = subdomain ? menuData?.tenant.id : urlTenantId;
  const [orders, setOrders] = useState<Order[]>([]);
  const [state, setState] = useState<'loading' | 'failed' | 'ready'>('loading');
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [isSelfPayOpen, setIsSelfPayOpen] = useState(false);
  const addItem = useCartStore((s) => s.addItem);
  const service = useTableService({ tenantId, tableId, sessionId });

  // Self-pay availability is resolved server-side
  // (posSettings.enableCustomerSelfPay). Hiding the CTA when disabled saves
  // the customer from hitting an action that would 400.
  const canSelfPay = !!menuData?.enableCustomerSelfPay && !!sessionId;

  const fetchOrders = useCallback(async () => {
    if (!sessionId || !tenantId) return;
    try {
      const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000/api';
      const response = await axios.get(
        `${API_URL}/customer-orders/session/${sessionId}?tenantId=${tenantId}`,
      );
      setOrders(response.data);
      setState('ready');
    } catch (error) {
      // Review C1: a 401 means the server session expired. Re-mint in the
      // background; the layout pushes the fresh id and the poll recovers.
      remintCustomerSessionOn401(error);
      setState((s) => (s === 'ready' ? s : 'failed'));
      console.error('Error fetching orders:', error);
    }
  }, [sessionId, tenantId]);

  useEffect(() => {
    void fetchOrders();
    // A phone in a pocket has no one to update; it catches up when it is back.
    const refresh = () => {
      if (document.visibilityState !== 'hidden') void fetchOrders();
    };
    const interval = setInterval(refresh, POLL_MS);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [fetchOrders]);

  const go = (page: 'menu' | 'cart') =>
    navigate(buildQRMenuUrl(page, { subdomain, tenantId, tableId }));

  const handleReorder = (order: Order) => {
    const products = menuData?.categories.flatMap((c) => c.products) ?? [];
    const { lines, skipped, skippedCombo } = reorderFromMenu(order, products);
    for (const line of lines) addItem(line.product, line.quantity, line.modifiers, line.notes);
    if (skipped.length) toast.info(t('orders.reorderSkipped', { names: skipped.join(', ') }));
    if (skippedCombo) {
      toast.info(
        t(
          'orders.reorderComboSkipped',
          'Combo items were skipped — please add them from the menu again.',
        ),
      );
    }
    go(lines.length ? 'cart' : 'menu');
  };

  return (
    <QRMenuLayout
      currentPage="orders"
      onMenuDataLoaded={setMenuData}
      onSessionIdChange={setSessionId}
      subdomain={subdomain}
    >
      {menuData && (
        <OrdersContent
          orders={orders}
          state={state}
          onRetry={() => {
            setState('loading');
            void fetchOrders();
          }}
          tableId={tableId}
          onCallWaiter={() => void service.callWaiter()}
          onRequestBill={(method) => void service.requestBill(method)}
          waiterCalled={service.waiterCooldown > 0}
          billRequested={service.billCooldown > 0}
          onPayNow={canSelfPay ? () => setIsSelfPayOpen(true) : undefined}
          onBrowseMenu={() => go('menu')}
          onReorder={menuData.enableCustomerOrdering ? handleReorder : undefined}
          currency={menuData.tenant.currency || 'TRY'}
        />
      )}
      {menuData && sessionId && (
        <SelfPayModal
          isOpen={isSelfPayOpen}
          onClose={() => setIsSelfPayOpen(false)}
          sessionId={sessionId}
          currency={menuData.tenant.currency ?? 'TRY'}
          primaryColor={onWhiteCard(menuData.settings.primaryColor)}
        />
      )}
    </QRMenuLayout>
  );
};

export default OrdersScreen;
