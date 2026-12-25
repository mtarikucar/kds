/**
 * What a phone notification says. Kept short on purpose: it shows on a lock
 * screen, so there is no price, no guest name and no phone number in it.
 */
export type PushLocale = "tr" | "en" | "ru" | "uz" | "ar";

export type PushEvent =
  | "orderToApprove"
  | "platformOrder"
  | "kitchenOrder"
  | "waiterCall"
  | "billRequest"
  | "deliveryAssigned";

export interface PushTextValues {
  /** Table number as the restaurant wrote it. */
  table?: string | null;
  /** Number of items in the order. */
  items?: number;
  /** Delivery platform's own name. */
  platform?: string;
  orderNumber?: string | null;
}

const TITLES: Record<PushLocale, Record<PushEvent, string>> = {
  tr: {
    orderToApprove: "Yeni sipariş onay bekliyor",
    platformOrder: "Yeni {platform} siparişi",
    kitchenOrder: "Mutfağa yeni sipariş",
    waiterCall: "Garson çağrılıyor",
    billRequest: "Hesap isteniyor",
    deliveryAssigned: "Size bir teslimat atandı",
  },
  en: {
    orderToApprove: "New order waiting for approval",
    platformOrder: "New {platform} order",
    kitchenOrder: "New order for the kitchen",
    waiterCall: "A guest is calling the waiter",
    billRequest: "A guest wants the bill",
    deliveryAssigned: "A delivery is yours",
  },
  ru: {
    orderToApprove: "Новый заказ ждёт подтверждения",
    platformOrder: "Новый заказ {platform}",
    kitchenOrder: "Новый заказ на кухню",
    waiterCall: "Гость зовёт официанта",
    billRequest: "Гость просит счёт",
    deliveryAssigned: "Вам назначена доставка",
  },
  uz: {
    orderToApprove: "Yangi buyurtma tasdiqlashni kutmoqda",
    platformOrder: "Yangi {platform} buyurtmasi",
    kitchenOrder: "Oshxonaga yangi buyurtma",
    waiterCall: "Mehmon ofitsiantni chaqirmoqda",
    billRequest: "Mehmon hisobni soʻramoqda",
    deliveryAssigned: "Sizga yetkazish biriktirildi",
  },
  ar: {
    orderToApprove: "طلب جديد بانتظار الموافقة",
    platformOrder: "طلب {platform} جديد",
    kitchenOrder: "طلب جديد للمطبخ",
    waiterCall: "ضيف يطلب النادل",
    billRequest: "ضيف يطلب الحساب",
    deliveryAssigned: "تم تكليفك بتوصيل",
  },
};

const PARTS: Record<
  PushLocale,
  { table: string; items: string; order: string; open: string }
> = {
  tr: {
    table: "Masa {n}",
    items: "{n} ürün",
    order: "Sipariş {n}",
    open: "Görmek için dokunun",
  },
  en: {
    table: "Table {n}",
    items: "Items: {n}",
    order: "Order {n}",
    open: "Tap to see it",
  },
  ru: {
    table: "Стол {n}",
    items: "Позиций: {n}",
    order: "Заказ {n}",
    open: "Нажмите, чтобы открыть",
  },
  uz: {
    table: "{n}-stol",
    items: "{n} ta mahsulot",
    order: "Buyurtma {n}",
    open: "Koʻrish uchun bosing",
  },
  ar: {
    table: "طاولة {n}",
    items: "العناصر: {n}",
    order: "الطلب {n}",
    open: "اضغط للعرض",
  },
};

export function pushLocale(value: string | null | undefined): PushLocale {
  const base = (value ?? "").toLowerCase().split(/[-_]/)[0];
  return base in TITLES ? (base as PushLocale) : "tr";
}

export function pushText(
  event: PushEvent,
  locale: PushLocale,
  values: PushTextValues,
): { title: string; body: string } {
  const parts = PARTS[locale];
  const body = [
    values.table ? parts.table.replace("{n}", values.table) : null,
    values.items ? parts.items.replace("{n}", String(values.items)) : null,
    !values.table && values.orderNumber
      ? parts.order.replace("{n}", values.orderNumber)
      : null,
  ].filter(Boolean);
  return {
    title: TITLES[locale][event].replace("{platform}", values.platform ?? ""),
    body: body.length ? body.join(" · ") : parts.open,
  };
}
