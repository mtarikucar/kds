import { useTranslation } from "react-i18next";
import {
  Bike,
  LocateFixed,
  MessageCircle,
  ShoppingBag,
  UtensilsCrossed,
} from "lucide-react";
import type { CartItem } from "../../types";
import { formatCurrency } from "../../lib/utils";
import {
  buildWhatsAppOrderUrl,
  deliveryFeeFor,
  distanceKm,
  type DeliveryInfo,
  type FulfillmentMode,
} from "./deliveryCheckoutUtils";

export interface DeliveryLocation {
  latitude: number;
  longitude: number;
}

interface Props {
  /** How the guest gets the order: at the table, gel-al, or eve teslim. */
  mode: FulfillmentMode;
  onModeChange: (m: FulfillmentMode) => void;
  info: DeliveryInfo;
  onInfoChange: (info: DeliveryInfo) => void;
  minOrder: number;
  note?: string | null;
  whatsappNumber?: string | null;
  items: CartItem[];
  currency: string;
  specialNotes?: string;
  /** Online delivery accepted through the site (vs WhatsApp only). */
  onlineEnabled: boolean;
  /** Online gel-al accepted through the site. */
  pickupEnabled?: boolean;
  /** Teslimat ücreti and the basket total it is waived from. */
  deliveryFee?: number;
  freeOver?: number;
  /** Teslimat alanı (km) and the restaurant point it is measured from. */
  radiusKm?: number;
  origin?: DeliveryLocation | null;
  /** Shared delivery position (needed when a radius is set). */
  location?: DeliveryLocation | null;
  onLocate?: () => void;
  locating?: boolean;
  primaryColor?: string;
}

const DeliveryCheckout: React.FC<Props> = ({
  mode,
  onModeChange,
  info,
  onInfoChange,
  minOrder,
  note,
  whatsappNumber,
  items,
  currency,
  specialNotes,
  onlineEnabled,
  pickupEnabled = false,
  deliveryFee = 0,
  freeOver = 0,
  radiusKm = 0,
  origin = null,
  location = null,
  onLocate,
  locating = false,
  primaryColor = "#f97316",
}) => {
  const { t } = useTranslation("common");
  const subtotal = items.reduce((s, i) => s + i.itemTotal, 0);
  const isDelivery = mode === "delivery";
  const isPickup = mode === "pickup";
  const belowMin = isDelivery && minOrder > 0 && subtotal < minOrder;
  const fee = isDelivery ? deliveryFeeFor(subtotal, deliveryFee, freeOver) : 0;
  const zoned = isDelivery && radiusKm > 0 && !!origin;
  const km = zoned && location ? distanceKm(origin!, location) : null;
  const outside = km !== null && km > radiusKm;

  const set = (k: keyof DeliveryInfo) => (
    e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
  ) => onInfoChange({ ...info, [k]: e.target.value });

  const tab = (active: boolean) =>
    `flex flex-1 items-center justify-center gap-2 rounded-lg px-2 py-2 text-sm font-semibold transition ${
      active ? "text-white shadow" : "bg-white text-gray-700"
    }`;

  const tabs: Array<{
    key: FulfillmentMode;
    label: string;
    icon: React.ReactNode;
  }> = [
    {
      key: "dineIn",
      // Without online gel-al, "eat here" also covers ordering at the counter.
      label: pickupEnabled ? t("delivery.atTable") : t("delivery.dineIn"),
      icon: <UtensilsCrossed className="h-4 w-4" />,
    },
    ...(pickupEnabled
      ? [
          {
            key: "pickup" as const,
            label: t("delivery.pickup"),
            icon: <ShoppingBag className="h-4 w-4" />,
          },
        ]
      : []),
    ...(onlineEnabled
      ? [
          {
            key: "delivery" as const,
            label: t("delivery.homeDelivery"),
            icon: <Bike className="h-4 w-4" />,
          },
        ]
      : []),
  ];

  // WhatsApp-only businesses (no online ordering) keep the old form.
  const showForm = isDelivery || isPickup || (!onlineEnabled && !pickupEnabled);

  return (
    <section
      className="mx-4 mt-4 rounded-xl border border-gray-200 bg-gray-50 p-3"
      aria-label={t("delivery.title")}
    >
      {tabs.length > 1 && (
        <div className="flex gap-2" role="tablist">
          {tabs.map((tb) => (
            <button
              key={tb.key}
              type="button"
              role="tab"
              aria-selected={mode === tb.key}
              className={tab(mode === tb.key)}
              style={
                mode === tb.key ? { backgroundColor: primaryColor } : undefined
              }
              onClick={() => onModeChange(tb.key)}
            >
              {tb.icon}
              {tb.label}
            </button>
          ))}
        </div>
      )}

      {showForm && (
        <div className="mt-3 space-y-2">
          {isPickup && (
            <p className="text-xs text-gray-600">{t("delivery.pickupHint")}</p>
          )}
          {!isPickup && note && <p className="text-xs text-gray-600">{note}</p>}
          <input
            className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
            placeholder={t("delivery.name")}
            aria-label={t("delivery.name")}
            value={info.name}
            onChange={set("name")}
            maxLength={80}
            autoComplete="name"
          />
          <input
            className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
            placeholder={t("delivery.phone")}
            aria-label={t("delivery.phone")}
            value={info.phone}
            onChange={set("phone")}
            inputMode="tel"
            maxLength={20}
            autoComplete="tel"
          />
          {!isPickup && (
            <textarea
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
              placeholder={t("delivery.address")}
              aria-label={t("delivery.address")}
              value={info.address}
              onChange={set("address")}
              rows={3}
              maxLength={500}
              autoComplete="street-address"
            />
          )}
          {zoned && (
            <div
              className={`rounded-lg border p-2 text-xs ${
                outside
                  ? "border-red-200 bg-red-50 text-red-700"
                  : km !== null
                    ? "border-green-200 bg-green-50 text-green-800"
                    : "border-gray-200 bg-white text-gray-700"
              }`}
            >
              <p>
                {km === null
                  ? t("delivery.zoneShare", { radius: radiusKm })
                  : outside
                    ? t("delivery.zoneOutside", {
                        distance: km.toFixed(1),
                        radius: radiusKm,
                      })
                    : t("delivery.zoneInside", { distance: km.toFixed(1) })}
              </p>
              <button
                type="button"
                onClick={onLocate}
                disabled={locating}
                className="mt-2 inline-flex items-center gap-1 rounded-md border border-current px-2 py-1 font-semibold disabled:opacity-60"
              >
                <LocateFixed className="h-3.5 w-3.5" />
                {locating
                  ? t("cart.location.checking")
                  : km === null
                    ? t("delivery.shareLocation")
                    : t("delivery.updateLocation")}
              </button>
            </div>
          )}
          {isDelivery && minOrder > 0 && (
            <p
              className={`text-xs ${belowMin ? "font-semibold text-red-600" : "text-gray-600"}`}
            >
              {t("delivery.minOrder", {
                amount: formatCurrency(minOrder, currency),
              })}
            </p>
          )}
          {isDelivery && (deliveryFee > 0 || freeOver > 0) && (
            <div className="rounded-lg bg-white p-2 text-xs text-gray-700">
              <div className="flex justify-between">
                <span>{t("delivery.fee")}</span>
                <span className="font-semibold">
                  {fee > 0
                    ? formatCurrency(fee, currency)
                    : t("delivery.feeFree")}
                </span>
              </div>
              {deliveryFee > 0 && freeOver > 0 && fee > 0 && (
                <p className="mt-1 text-gray-500">
                  {t("delivery.freeOver", {
                    amount: formatCurrency(freeOver, currency),
                  })}
                </p>
              )}
              {fee > 0 && (
                <div className="mt-1 flex justify-between border-t border-gray-100 pt-1 font-semibold text-gray-900">
                  <span>{t("delivery.grandTotal")}</span>
                  <span>{formatCurrency(subtotal + fee, currency)}</span>
                </div>
              )}
            </div>
          )}
          {!isPickup && whatsappNumber && items.length > 0 && (
            <a
              href={buildWhatsAppOrderUrl(
                whatsappNumber,
                items,
                info,
                currency,
                specialNotes,
              )}
              target="_blank"
              rel="noopener noreferrer"
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#25D366] px-3 py-2 text-sm font-semibold text-white"
            >
              <MessageCircle className="h-4 w-4" />
              {t("delivery.whatsapp")}
            </a>
          )}
        </div>
      )}
    </section>
  );
};

export default DeliveryCheckout;
