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
