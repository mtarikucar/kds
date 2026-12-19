import type { CartItem } from "../../types";
import { formatCurrency } from "../../lib/utils";

export interface DeliveryInfo {
  name: string;
  phone: string;
  address: string;
}

export const emptyDeliveryInfo: DeliveryInfo = {
  name: "",
  phone: "",
  address: "",
};

/** Same thresholds the server enforces (customer-orders.service). */
export function isDeliveryInfoComplete(info: DeliveryInfo): boolean {
  return (
    info.name.trim().length >= 2 &&
    info.phone.replace(/\D/g, "").length >= 10 &&
    info.address.trim().length >= 10
  );
}

/**
 * wa.me link that opens a chat with the business, pre-filled with the cart.
 * The number is stored E.164 ("+90555..."); wa.me wants digits only.
 */
export function buildWhatsAppOrderUrl(
  number: string,
  items: CartItem[],
  info: DeliveryInfo,
  currency: string,
  notes?: string,
): string {
  const lines = items.map((i) => {
    const mods = (i.modifiers ?? []).map((m) => m.displayName || m.name).filter(Boolean);
    const extra = mods.length ? ` (${mods.join(", ")})` : "";
    return `${i.quantity} x ${i.product.name}${extra} = ${formatCurrency(
      i.itemTotal,
      currency,
    )}`;
  });
  const total = items.reduce((s, i) => s + i.itemTotal, 0);
  const contact = [
    info.name.trim() && `Ad: ${info.name.trim()}`,
    info.phone.trim() && `Telefon: ${info.phone.trim()}`,
    info.address.trim() && `Adres: ${info.address.trim()}`,
    notes?.trim() && `Not: ${notes.trim()}`,
  ].filter(Boolean) as string[];
  let text = [...lines, `Toplam: ${formatCurrency(total, currency)}`].join(
    "\n",
  );
  if (contact.length) text += "\n\n" + contact.join("\n");
  return `https://wa.me/${number.replace(/\D/g, "")}?text=${encodeURIComponent(text)}`;
}

/** How the guest gets the order: at the table, collected, or delivered. */
export type FulfillmentMode = "dineIn" | "pickup" | "delivery";

/** Same thresholds the server enforces for an online gel-al order. */
export function isPickupInfoComplete(info: DeliveryInfo): boolean {
  return (
    info.name.trim().length >= 2 && info.phone.replace(/\D/g, "").length >= 10
  );
}

/** Mirrors computeOnlineDeliveryFee on the server (online-delivery.util). */
export function deliveryFeeFor(
  subtotal: number,
  fee?: number | null,
  freeOver?: number | null,
): number {
  const f = Number(fee ?? 0);
  if (!Number.isFinite(f) || f <= 0) return 0;
  const t = Number(freeOver ?? 0);
  if (t > 0 && subtotal >= t) return 0;
  return Math.round(f * 100) / 100;
}

/** Great-circle distance in km (same haversine the server uses). */
export function distanceKm(
  a: { latitude: number; longitude: number },
  b: { latitude: number; longitude: number },
): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.latitude - a.latitude);
  const dLon = rad(b.longitude - a.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}
