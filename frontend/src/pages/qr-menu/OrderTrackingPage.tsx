import { useParams } from 'react-router-dom';
import OrdersScreen from './OrdersScreen';

const OrderTrackingPage = () => {
  const { tenantId } = useParams<{ tenantId: string }>();
  return <OrdersScreen tenantId={tenantId} />;
};

export default OrderTrackingPage;
