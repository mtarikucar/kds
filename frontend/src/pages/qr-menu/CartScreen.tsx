import { useState, useEffect, useRef } from "react";
import QRMenuLayout, { MenuData } from "./QRMenuLayout";
import CartContent from "../../components/qr-menu/CartContent";
import TableSelectionModal from "../../components/qr-menu/TableSelectionModal";
import { useCartStore } from "../../store/cartStore";
import { withCustomerSession } from "../../features/qr-menu/customerSession";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import axios from "axios";
import { toast } from "sonner";
import { MapPinOff } from "lucide-react";
import { useGeolocation } from "../../hooks";
import { getApiErrorMessage } from "../../lib/api-error";
import { buildQRMenuUrl } from "../../utils/subdomain";
import { cartSuggestions } from "../../features/qr-menu/dishInfo";
import { onWhiteCard } from "../../features/qr-menu/theme";
import DeliveryCheckout from "../../components/qr-menu/DeliveryCheckout";
import {
  emptyDeliveryInfo,
  isDeliveryInfoComplete,
  isPickupInfoComplete,
  distanceKm,
  deliveryFeeFor,
  type DeliveryInfo,
  type FulfillmentMode,
} from "../../components/qr-menu/deliveryCheckoutUtils";

/**
 * Cart and checkout, shared by /qr-menu/:tenantId/cart and the restaurant's
 * own address (/cart on a subdomain or custom domain).
 */
const CartScreen = ({
  tenantId: urlTenantId,
  subdomain,
}: {
  tenantId?: string;
  subdomain?: string;
}) => {
  const { t } = useTranslation("common");
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const [menuData, setMenuData] = useState<MenuData | null>(null);
  const tenantId = subdomain ? menuData?.tenant.id : urlTenantId;
  // A QR for a table that no longer exists counts as no table: the guest picks
  // theirs instead of having the order refused.
  const tableId =
    menuData?.table === null ? null : searchParams.get("tableId");
  const [isShowingTableSelection, setIsShowingTableSelection] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [locationRequested, setLocationRequested] = useState(false);
  // A restaurant with its location on file refuses a dine-in order placed
  // without a position. Instead of posting blind we stop, explain it in the
  // guest's own language, and offer the retry that fixes it.
  const [locationBlocked, setLocationBlocked] = useState(false);
  // Read synchronously by the submit handler: "order anyway" submits in the
  // same tick it is set, before a state update could land.
  const skipLocationRef = useRef(false);
  // Review C4: order-level special notes live on the page (not inside
  // CartContent) so the table-selection detour can't lose them and the POST
  // body can actually carry them.
  const [specialNotes, setSpecialNotes] = useState("");
  // Review C6: synchronous double-tap latch. isSubmitting is React state and
  // only flips AFTER the (potentially multi-second) geolocation await — every
  // tap in that window used to POST a duplicate order. The ref latches on the
  // very first statement (mirrors SelfPayModal's inflight pattern);
  // isSubmitting stays for the button spinner.
  const submitLockRef = useRef(false);
  // Own online delivery: guest at home picks "Paket" and gives name, phone
  // and address; no table, no geofence.
  // Gel-al ("pickup") is the same no-table shape minus the address.
  const [mode, setMode] = useState<FulfillmentMode>("dineIn");
  const deliveryMode = mode === "delivery";
  // Delivery position, asked for only when the business limits its
  // delivery area (teslimat alanı) — never the dine-in geofence fix.
  const [deliveryCoords, setDeliveryCoords] = useState<{
    latitude: number;
    longitude: number;
  } | null>(null);
  const [locatingDelivery, setLocatingDelivery] = useState(false);
  const [deliveryInfo, setDeliveryInfo] =
    useState<DeliveryInfo>(emptyDeliveryInfo);

  const { items, tableId: cartTableId, clearCart, setTableId } = useCartStore();
  const {
    latitude,
    longitude,
    loading: locationLoading,
    getCurrentPosition,
  } = useGeolocation();

  // Restaurants without a location on file never check, so their guests are
  // never asked. Undefined = older API that does not say: ask as before.
  const needsLocation = !!menuData && menuData.requiresLocation !== false;
  const canSkipLocation = menuData?.requiresLocation !== true;

  // Ask on arrival, not on the tap that would have dead-ended: the guest sees
  // the problem while they still have their hands on the phone.
  const asksOnArrival = needsLocation && mode === "dineIn" && items.length > 0;
  useEffect(() => {
    if (!asksOnArrival || locationRequested) return;
    setLocationRequested(true);
    void getCurrentPosition().then((position) => {
      if (!position && !skipLocationRef.current) setLocationBlocked(true);
    });
  }, [asksOnArrival, locationRequested, getCurrentPosition]);

  const handleRetryLocation = async () => {
    const position = await getCurrentPosition();
    if (position) setLocationBlocked(false);
  };

  const handleOrderWithoutLocation = () => {
    skipLocationRef.current = true;
    setLocationBlocked(false);
    void handleSubmitOrder();
  };

  const handleSubmitOrder = async (selectedTableId?: string) => {
    // Review C6: latch synchronously before ANY await.
    if (submitLockRef.current) return;
    submitLockRef.current = true;
    try {
      // Honor a table chosen in the modal (dine-in path with no QR table),
      // otherwise the modal would re-open forever and no order could be
      // placed. Type-guard the arg: this handler is also wired directly to
      // the submit button's onClick, which would pass a MouseEvent — ignore
      // anything that isn't an explicit string tableId.
      const tableOverride =
        typeof selectedTableId === "string" ? selectedTableId : undefined;
      const effectiveTableId = tableOverride || tableId || undefined;

      const isDelivery =
        deliveryMode && !!menuData?.enableOnlineDelivery && !effectiveTableId;
      const isPickup =
        mode === "pickup" &&
        !!menuData?.enableOnlinePickup &&
        !effectiveTableId;
      if (isPickup && !isPickupInfoComplete(deliveryInfo)) {
        toast.error(t("delivery.pickupIncomplete"));
        return;
      }
      const radiusKm = menuData?.onlineDeliveryRadiusKm ?? 0;
      const origin = menuData?.deliveryOrigin ?? null;
      if (isDelivery && radiusKm > 0 && origin) {
        if (!deliveryCoords) {
          toast.error(t("delivery.locationNeeded"));
          return;
        }
        if (distanceKm(origin, deliveryCoords) > radiusKm) {
          toast.error(t("errors:apiCodes.DELIVERY_OUT_OF_ZONE"));
          return;
        }
      }
      if (isDelivery) {
        if (!isDeliveryInfoComplete(deliveryInfo)) {
          toast.error(t("delivery.incomplete"));
          return;
        }
        const min = menuData?.onlineDeliveryMinOrder ?? 0;
        const subtotal = items.reduce((sum, i) => sum + i.itemTotal, 0);
        if (min > 0 && subtotal < min) {
          toast.error(t("delivery.belowMin"));
          return;
        }
      }

      if (
        !isDelivery &&
        !isPickup &&
        !effectiveTableId &&
        !menuData?.enableTablelessMode
      ) {
        setIsShowingTableSelection(true);
        return;
      }

      // Try to get location if not already available. Null checks, not
      // falsiness: 0 is a real coordinate (equator / prime meridian) and the
      // old `!orderLat` threw such a fix away.
      let orderLat = latitude;
      let orderLng = longitude;

      if (isDelivery) {
        // The server measures the delivery area from this point.
        orderLat = deliveryCoords?.latitude ?? null;
        orderLng = deliveryCoords?.longitude ?? null;
      } else if (isPickup) {
        orderLat = null;
        orderLng = null;
      } else if (needsLocation && (orderLat === null || orderLng === null)) {
        const position = await getCurrentPosition();
        if (position) {
          orderLat = position.latitude;
          orderLng = position.longitude;
          setLocationBlocked(false);
        } else if (!skipLocationRef.current) {
          // Stop here: the server would refuse this order. The banner offers
          // the retry.
          setLocationBlocked(true);
          return;
        }
      }

      setIsSubmitting(true);
      const API_URL =
        import.meta.env.VITE_API_URL || "http://localhost:3000/api";
      const orderUrl = API_URL + "/customer-orders";

      // Review C1: the sessionId is ALWAYS a server-minted 64-hex token —
      // ensured (minted on demand if the bootstrap mint hasn't landed) and
      // transparently re-minted + retried once on 401. The locally invented
      // UUID the store used to fabricate is gone and is never sent.
      await withCustomerSession((sessionId) =>
        axios.post(orderUrl, {
          tenantId,
          tableId: effectiveTableId,
          ...(isDelivery
            ? {
                type: "DELIVERY",
                customerName: deliveryInfo.name.trim(),
                customerPhone: deliveryInfo.phone.trim(),
                deliveryAddress: deliveryInfo.address.trim(),
              }
            : isPickup
              ? {
                  fulfillment: "PICKUP",
                  customerName: deliveryInfo.name.trim(),
                  customerPhone: deliveryInfo.phone.trim(),
                }
              : {}),
          sessionId,
          // Review C4: order-level notes were captured but silently dropped.
          notes: specialNotes.trim() || undefined,
          latitude: orderLat ?? undefined,
          longitude: orderLng ?? undefined,
          items: items.map((item) => ({
            productId: item.product.id,
            quantity: item.quantity,
            // Remap the cart's CartModifier (keyed `id`) to the server contract
            // (`modifierId`). Posting raw left modifierId undefined → the
            // whitelist ValidationPipe stripped the rest → 400, so ANY
            // customized item failed to order. Mirrors the staff POS path.
            modifiers: (item.modifiers ?? []).map((m) => ({
              modifierId: m.id,
              quantity: m.quantity,
            })),
            // Combo slot picks — the backend explodes the combo into its
            // component order lines with per-line KDV. Review C2: send the
            // field whenever the cart line carries one (even empty) so a
            // deselected optional default is an EXPLICIT "none" and the
            // server never re-adds and charges it.
            ...(item.comboSelections
              ? { comboSelections: item.comboSelections }
              : {}),
            notes: item.notes,
          })),
        }),
      );

      // Keep the store's table in sync with the modal pick so the orders page
      // re-init doesn't rotate the session away from the just-placed order.
      if (effectiveTableId && cartTableId !== effectiveTableId) {
        setTableId(effectiveTableId);
      }

      toast.success(t("cart.orderSubmitted"));
      clearCart();

      navigate(
        buildQRMenuUrl("orders", {
          subdomain,
          tenantId,
          tableId: effectiveTableId,
        }),
      );
    } catch (error) {
      // getApiErrorMessage localizes known
      // error codes and never forwards 429/5xx server internals to a diner.
      toast.error(getApiErrorMessage(error, t("messages.operationFailed")));
    } finally {
      submitLockRef.current = false;
      setIsSubmitting(false);
    }
  };

  const products = menuData?.categories.flatMap((c) => c.products) ?? [];
  const subtotal = items.reduce((sum, i) => sum + i.itemTotal, 0);

  return (
    <QRMenuLayout
      currentPage="cart"
      onMenuDataLoaded={setMenuData}
      subdomain={subdomain}
    >
      {menuData && (
        <>
          <CartContent
            enableCustomerOrdering={menuData.enableCustomerOrdering}
            currency={menuData.tenant.currency || "TRY"}
            onSubmitOrder={() => void handleSubmitOrder()}
            onBrowseMenu={() =>
              navigate(
                buildQRMenuUrl("menu", { subdomain, tenantId, tableId }),
              )
            }
            isSubmitting={isSubmitting}
            specialNotes={specialNotes}
            onSpecialNotesChange={setSpecialNotes}
            suggestions={cartSuggestions(products, menuData.collections, items)}
            extraFee={
              mode === "delivery" && menuData.enableOnlineDelivery
                ? {
                    label: t("delivery.fee"),
                    amount: deliveryFeeFor(
                      subtotal,
                      menuData.onlineDeliveryFee,
                      menuData.onlineDeliveryFreeOver,
                    ),
                  }
                : null
            }
            notice={
              locationBlocked &&
              mode === "dineIn" && (
                <div role="alert" className="rounded-xl bg-qr-soft p-4 text-[15px] leading-6">
                  <p className="flex items-start gap-2.5">
                    <MapPinOff
                      className="mt-0.5 h-5 w-5 shrink-0"
                      aria-hidden="true"
                    />
                    {t(
                      canSkipLocation
                        ? "cart.location.unavailable"
                        : "cart.location.needed",
                    )}
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={handleRetryLocation}
                      disabled={locationLoading}
                      className="h-11 rounded-full bg-qr-primary px-5 font-semibold text-qr-on-primary disabled:opacity-60"
                    >
                      {locationLoading
                        ? t("cart.location.checking")
                        : t("cart.location.retry")}
                    </button>
                    {canSkipLocation && (
                      <button
                        type="button"
                        onClick={handleOrderWithoutLocation}
                        className="h-11 rounded-full border border-qr-line px-5 font-semibold"
                      >
                        {t("cart.location.orderAnyway")}
                      </button>
                    )}
                  </div>
                </div>
              )
            }
          >
            {!tableId &&
              (menuData.enableOnlineDelivery ||
                menuData.enableOnlinePickup ||
                menuData.whatsappOrderNumber) && (
                <DeliveryCheckout
                  mode={mode}
                  onModeChange={setMode}
                  info={deliveryInfo}
                  onInfoChange={setDeliveryInfo}
                  minOrder={menuData.onlineDeliveryMinOrder ?? 0}
                  note={menuData.onlineDeliveryNote}
                  whatsappNumber={menuData.whatsappOrderNumber}
                  items={items}
                  currency={menuData.tenant.currency || "TRY"}
                  specialNotes={specialNotes}
                  onlineEnabled={!!menuData.enableOnlineDelivery}
                  pickupEnabled={!!menuData.enableOnlinePickup}
                  deliveryFee={menuData.onlineDeliveryFee ?? 0}
                  freeOver={menuData.onlineDeliveryFreeOver ?? 0}
                  radiusKm={menuData.onlineDeliveryRadiusKm ?? 0}
                  origin={menuData.deliveryOrigin ?? null}
                  location={deliveryCoords}
                  locating={locatingDelivery}
                  onLocate={async () => {
                    setLocatingDelivery(true);
                    try {
                      const pos = await getCurrentPosition();
                      if (pos) {
                        setDeliveryCoords({
                          latitude: pos.latitude,
                          longitude: pos.longitude,
                        });
                      } else {
                        toast.error(t("cart.location.unavailable"));
                      }
                    } finally {
                      setLocatingDelivery(false);
                    }
                  }}
                  primaryColor={onWhiteCard(menuData.settings.primaryColor)}
                />
              )}
          </CartContent>
          {isShowingTableSelection && (
            <TableSelectionModal
              isOpen={isShowingTableSelection}
              onClose={() => setIsShowingTableSelection(false)}
              onSelectTable={(id) => {
                setIsShowingTableSelection(false);
                void handleSubmitOrder(id);
              }}
              // Review C5: without the tenant the modal fetched
              // /tables/public/undefined and dead-ended the dine-in flow.
              tenantId={tenantId!}
            />
          )}
        </>
      )}
    </QRMenuLayout>
  );
};

export default CartScreen;
