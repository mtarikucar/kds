import { enUS, ru, tr, uz } from "date-fns/locale";
import type { Locale } from "date-fns";

/**
 * Copy for the Z-report summary email, in the business's language.
 *
 * The email went out in English to every business, Turkish ones included
 * ("Z-Report Summary - Dec 08, 2026"). The language follows the tenant's
 * country profile (`defaultLocale`); an unknown locale falls back to English.
 */
export interface ZReportEmailCopy {
  lang: string;
  dateLocale: Locale;
  subject: (date: string, restaurant: string) => string;
  title: string;
  netSales: string;
  totalOrders: string;
  salesSummary: string;
  grossSales: string;
  discounts: string;
  refunds: string;
  orderTypes: string;
  type: string;
  orders: string;
  sales: string;
  dineIn: string;
  takeaway: string;
  delivery: string;
  paymentMethods: string;
  method: string;
  count: string;
  amount: string;
  cash: string;
  card: string;
  digital: string;
  cashDrawer: string;
  openingBalance: string;
  cashSales: string;
  cashInOut: string;
  expectedCash: string;
  countedCash: string;
  difference: string;
  topProducts: string;
  sold: string;
  cancelledOrders: string;
  cancelledAmount: string;
  closedBy: string;
  closingTime: string;
  system: string;
  automated: string;
}

const COPY: Record<string, ZReportEmailCopy> = {
  tr: {
    lang: "tr",
    dateLocale: tr,
    subject: (date, restaurant) =>
      `Gün sonu Z raporu - ${date} - ${restaurant}`,
    title: "Gün Sonu Z Raporu",
    netSales: "Net Satış",
    totalOrders: "Toplam Sipariş",
    salesSummary: "Satış Özeti",
    grossSales: "Brüt Satış",
    discounts: "İndirimler",
    refunds: "İadeler",
    orderTypes: "Sipariş Türleri",
    type: "Tür",
    orders: "Sipariş",
    sales: "Satış",
    dineIn: "Masada",
    takeaway: "Gel-al",
    delivery: "Paket servis",
    paymentMethods: "Ödeme Yöntemleri",
    method: "Yöntem",
    count: "Adet",
    amount: "Tutar",
    cash: "Nakit",
    card: "Kart",
    digital: "Dijital",
    cashDrawer: "Kasa",
    openingBalance: "Açılış bakiyesi",
    cashSales: "Nakit satış",
    cashInOut: "Kasa giriş/çıkış",
    expectedCash: "Beklenen nakit",
    countedCash: "Sayılan nakit",
    difference: "Fark",
    topProducts: "En Çok Satan Ürünler",
    sold: "adet",
    cancelledOrders: "İptal Edilen Siparişler",
    cancelledAmount: "İptal tutarı",
    closedBy: "Raporu kapatan",
    closingTime: "Kapanış saati",
    system: "Sistem",
    automated: "Bu rapor HummyTummy tarafından otomatik olarak oluşturuldu.",
  },
  en: {
    lang: "en",
    dateLocale: enUS,
    subject: (date, restaurant) => `Z-Report Summary - ${date} - ${restaurant}`,
    title: "Daily Z-Report Summary",
    netSales: "Net Sales",
    totalOrders: "Total Orders",
    salesSummary: "Sales Summary",
    grossSales: "Gross Sales",
    discounts: "Discounts",
    refunds: "Refunds",
    orderTypes: "Order Types",
    type: "Type",
    orders: "Orders",
    sales: "Sales",
    dineIn: "Dine In",
    takeaway: "Takeaway",
    delivery: "Delivery",
    paymentMethods: "Payment Methods",
    method: "Method",
    count: "Count",
    amount: "Amount",
    cash: "Cash",
    card: "Card",
    digital: "Digital",
    cashDrawer: "Cash Drawer",
    openingBalance: "Opening Balance",
    cashSales: "Cash Sales",
    cashInOut: "Cash In/Out",
    expectedCash: "Expected Cash",
    countedCash: "Counted Cash",
    difference: "Difference",
    topProducts: "Top Selling Products",
    sold: "sold",
    cancelledOrders: "Cancelled Orders",
    cancelledAmount: "Cancelled Amount",
    closedBy: "Report closed by",
    closingTime: "Closing time",
    system: "System",
    automated: "This report was generated automatically by HummyTummy.",
  },
  ru: {
    lang: "ru",
    dateLocale: ru,
    subject: (date, restaurant) => `Z-отчёт за день - ${date} - ${restaurant}`,
    title: "Z-отчёт за день",
    netSales: "Чистые продажи",
    totalOrders: "Всего заказов",
    salesSummary: "Продажи",
    grossSales: "Валовые продажи",
    discounts: "Скидки",
    refunds: "Возвраты",
    orderTypes: "Типы заказов",
    type: "Тип",
    orders: "Заказы",
    sales: "Продажи",
    dineIn: "В зале",
    takeaway: "С собой",
    delivery: "Доставка",
    paymentMethods: "Способы оплаты",
    method: "Способ",
    count: "Кол-во",
    amount: "Сумма",
    cash: "Наличные",
    card: "Карта",
    digital: "Электронно",
    cashDrawer: "Касса",
    openingBalance: "Остаток на начало",
    cashSales: "Продажи наличными",
    cashInOut: "Внесение/изъятие",
    expectedCash: "Ожидаемая сумма",
    countedCash: "Фактическая сумма",
    difference: "Разница",
    topProducts: "Лидеры продаж",
    sold: "шт.",
    cancelledOrders: "Отменённые заказы",
    cancelledAmount: "Сумма отмен",
    closedBy: "Отчёт закрыл",
    closingTime: "Время закрытия",
    system: "Система",
    automated: "Этот отчёт автоматически сформирован HummyTummy.",
  },
  uz: {
    lang: "uz",
    dateLocale: uz,
    subject: (date, restaurant) => `Kunlik Z-hisobot - ${date} - ${restaurant}`,
    title: "Kunlik Z-hisobot",
    netSales: "Sof savdo",
    totalOrders: "Jami buyurtmalar",
    salesSummary: "Savdo xulosasi",
    grossSales: "Yalpi savdo",
    discounts: "Chegirmalar",
    refunds: "Qaytarishlar",
    orderTypes: "Buyurtma turlari",
    type: "Tur",
    orders: "Buyurtmalar",
    sales: "Savdo",
    dineIn: "Zalda",
    takeaway: "Olib ketish",
    delivery: "Yetkazib berish",
    paymentMethods: "To‘lov usullari",
    method: "Usul",
    count: "Soni",
    amount: "Summa",
    cash: "Naqd",
    card: "Karta",
    digital: "Raqamli",
    cashDrawer: "Kassa",
    openingBalance: "Boshlang‘ich qoldiq",
    cashSales: "Naqd savdo",
    cashInOut: "Kirim/chiqim",
    expectedCash: "Kutilgan naqd",
    countedCash: "Sanalgan naqd",
    difference: "Farq",
    topProducts: "Eng ko‘p sotilganlar",
    sold: "dona",
    cancelledOrders: "Bekor qilingan buyurtmalar",
    cancelledAmount: "Bekor qilingan summa",
    closedBy: "Hisobotni yopgan",
    closingTime: "Yopilish vaqti",
    system: "Tizim",
    automated: "Ushbu hisobot HummyTummy tomonidan avtomatik yaratildi.",
  },
};

export function zReportEmailCopy(locale: string | null | undefined) {
  const key = (locale ?? "").toLowerCase().split(/[-_]/)[0];
  return COPY[key] ?? COPY.en;
}
