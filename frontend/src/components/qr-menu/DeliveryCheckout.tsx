import { useTranslation } from "react-i18next";
import { Bike, MessageCircle, UtensilsCrossed } from "lucide-react";
import type { CartItem } from "../../types";
import { formatCurrency } from "../../lib/utils";
import {
  buildWhatsAppOrderUrl,
  type DeliveryInfo,
} from "./deliveryCheckoutUtils";

interface Props {
  /** true = guest picked home delivery, false = eating in. */
  deliveryMode: boolean;
  onDeliveryModeChange: (v: boolean) => void;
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
  primaryColor?: string;
}

const DeliveryCheckout: React.FC<Props> = ({
  deliveryMode,
  onDeliveryModeChange,
  info,
  onInfoChange,
  minOrder,
  note,
  whatsappNumber,
  items,
  currency,
  specialNotes,
  onlineEnabled,
  primaryColor = "#f97316",
}) => {
  const { t } = useTranslation("common");
  const subtotal = items.reduce((s, i) => s + i.itemTotal, 0);
  const belowMin = deliveryMode && minOrder > 0 && subtotal < minOrder;

  const set = (k: keyof DeliveryInfo) => (
    e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
  ) => onInfoChange({ ...info, [k]: e.target.value });

  const tab = (active: boolean) =>
    `flex flex-1 items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold transition ${
      active ? "text-white shadow" : "bg-white text-gray-700"
    }`;

  return (
    <section
      className="mx-4 mt-4 rounded-xl border border-gray-200 bg-gray-50 p-3"
      aria-label={t("delivery.title")}
    >
      {onlineEnabled && (
        <div className="flex gap-2" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={!deliveryMode}
            className={tab(!deliveryMode)}
            style={!deliveryMode ? { backgroundColor: primaryColor } : undefined}
            onClick={() => onDeliveryModeChange(false)}
          >
            <UtensilsCrossed className="h-4 w-4" />
            {t("delivery.dineIn")}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={deliveryMode}
            className={tab(deliveryMode)}
            style={deliveryMode ? { backgroundColor: primaryColor } : undefined}
            onClick={() => onDeliveryModeChange(true)}
          >
            <Bike className="h-4 w-4" />
            {t("delivery.homeDelivery")}
          </button>
        </div>
      )}

      {(deliveryMode || !onlineEnabled) && (
        <div className="mt-3 space-y-2">
          {note && <p className="text-xs text-gray-600">{note}</p>}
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
          {minOrder > 0 && (
            <p
              className={`text-xs ${belowMin ? "font-semibold text-red-600" : "text-gray-600"}`}
            >
              {t("delivery.minOrder", {
                amount: formatCurrency(minOrder, currency),
              })}
            </p>
          )}
          {whatsappNumber && items.length > 0 && (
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
