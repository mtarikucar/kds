import { useState, useEffect } from 'react';
import QRMenuLayout, { MenuData } from './QRMenuLayout';
import OrdersContent, { type BillPaymentMethod } from '../../components/qr-menu/OrdersContent';
import SelfPayModal from '../../components/qr-menu/SelfPayModal';
import { useParams, useSearchParams, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import axios from 'axios';
import { toast } from 'sonner';
import { Order } from '../../types';
import { getApiErrorMessage } from '../../lib/api-error';
import {
  remintCustomerSessionOn401,
  retryWith401Remint,
} from '../../features/qr-menu/customerSession';

const OrderTrackingPage = () => {
  const { t } = useTranslation('common');
  const navigate = useNavigate();
  const { tenantId } = useParams<{ tenantId: string }>();
  const [searchParams] = useSearchParams();
  const tableId = searchParams.get('tableId');

  const [menuData, setMenuData] = useState<MenuData | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [isSelfPayOpen, setIsSelfPayOpen] = useState(false);

  // Self-pay availability is resolved server-side
  // (posSettings.enableCustomerSelfPay) and surfaced on
  // menuData.enableCustomerSelfPay. Hiding the CTA when disabled saves
  // the customer from hitting an action that would 400.
  const canSelfPay = !!menuData?.enableCustomerSelfPay && !!sessionId;

  useEffect(() => {
    const fetchOrders = async () => {
      if (!sessionId || !tenantId) return;

      try {
        const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000/api';
        const response = await axios.get(`${API_URL}/customer-orders/session/${sessionId}?tenantId=${tenantId}`);
        setOrders(response.data);
      } catch (error) {
        // Review C1: a 401 means the server session expired — re-mint in the
        // background; the layout pushes the fresh id and the poll recovers.
        remintCustomerSessionOn401(error);
        console.error('Error fetching orders:', error);
      }
    };

    const interval = setInterval(fetchOrders, 3000);
    fetchOrders();

    return () => clearInterval(interval);
  }, [sessionId, tenantId]);

  const handleCallWaiter = async () => {
    if (!sessionId || !tenantId) {
      toast.error(t('messages.operationFailed'));
      return;
    }
    if (!tableId) {
      toast.error(t('waiter.noTable'));
      return;
    }

    try {
      const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000/api';
      // Review C1: transparently re-mint + retry once on 401 (expired session).
      await retryWith401Remint(
        (sid) =>
          axios.post(`${API_URL}/customer-orders/waiter-requests`, {
            tenantId,
            tableId,
            sessionId: sid,
          }),
        sessionId,
      );
      toast.success(t('waiter.callSuccess'));
    } catch (error) {
      toast.error(getApiErrorMessage(error, t('waiter.callError')));
    }
  };

  const handleRequestBill = async (paymentMethod?: BillPaymentMethod) => {
    // onClick handlers may pass an event: only a real choice goes to the API.
    const method =
      paymentMethod === 'CARD' || paymentMethod === 'CASH' || paymentMethod === 'POINTS'
        ? paymentMethod
        : undefined;
    if (!sessionId || !tenantId) {
      toast.error(t('messages.operationFailed'));
      return;
    }

    if (!tableId) {
      // /bill-requests refuses a tableless request ("tableId is required to
      // request the bill — request is otherwise ambiguous across branches"),
      // and that English sentence went straight to the guest. Mirror the
      // call-waiter guard above and say it in their language instead.
      toast.error(t('bill.noTable'));
      return;
    }

    try {
      const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000/api';
      // Review C1: transparently re-mint + retry once on 401 (expired session).
      await retryWith401Remint(
        (sid) =>
          axios.post(`${API_URL}/customer-orders/bill-requests`, {
            tenantId,
            tableId,
            sessionId: sid,
            ...(method ? { paymentMethod: method } : {}),
          }),
        sessionId,
      );
      toast.success(
        method === 'CARD'
          ? t('bill.requestSuccessCard')
          : method === 'POINTS'
          ? t('bill.requestSuccessPoints')
          : t('bill.requestSuccess'),
      );
    } catch (error) {
      toast.error(getApiErrorMessage(error, t('bill.requestError')));
    }
  };

  const handleBrowseMenu = () => {
    const url = tableId ? `/qr-menu/${tenantId}?tableId=${tableId}` : `/qr-menu/${tenantId}`;
    navigate(url);
  };

  return (
    <QRMenuLayout currentPage="orders" onMenuDataLoaded={setMenuData} onSessionIdChange={setSessionId}>
      {menuData && (
        <OrdersContent
          orders={orders}
          settings={menuData.settings}
          tenantId={tenantId}
          tableId={tableId}
          onCallWaiter={handleCallWaiter}
          onRequestBill={handleRequestBill}
          onPayNow={canSelfPay ? () => setIsSelfPayOpen(true) : undefined}
          onBrowseMenu={handleBrowseMenu}
          currency={menuData.tenant.currency || 'TRY'}
        />
      )}
      {menuData && sessionId && (
        <SelfPayModal
          isOpen={isSelfPayOpen}
          onClose={() => setIsSelfPayOpen(false)}
          sessionId={sessionId}
          currency={(menuData.tenant as any)?.currency ?? 'TRY'}
          primaryColor={menuData.settings.primaryColor}
        />
      )}
    </QRMenuLayout>
  );
};

export default OrderTrackingPage;

