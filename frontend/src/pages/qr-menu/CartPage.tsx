import { useParams } from "react-router-dom";
import CartScreen from "./CartScreen";

const CartPage = () => {
  const { tenantId } = useParams<{ tenantId: string }>();
  return <CartScreen tenantId={tenantId} />;
};

export default CartPage;
