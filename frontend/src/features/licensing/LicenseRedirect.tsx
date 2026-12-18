import { Navigate, useLocation } from "react-router-dom";

/** /admin/license → the store hub's "Paketim" tab (or packages, for a coupon link). */
export default function LicenseRedirect() {
  const { search } = useLocation();
  const params = new URLSearchParams(search);
  params.set("tab", params.get("kupon") ? "catalog" : "plan");
  return <Navigate to={`/admin/store?${params.toString()}`} replace />;
}
