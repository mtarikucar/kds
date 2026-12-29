import { z } from "zod";
import {
  getTenantDateKey,
  getTenantDayBounds,
} from "../../common/helpers/timezone.helper";
import {
  EXPENSE_CATEGORIES,
  EXPENSE_PAYMENT_METHODS,
} from "../expenses/dto/create-expense.dto";
import { OrderStatus } from "../../common/constants/order-status.enum";
import { ReservationStatus } from "../reservations/constants/reservation-status.enum";
import { ApiRefusal, OwnApi } from "./own-api.service";
import * as shape from "./shape";

/**
 * What a connected assistant can do. Left out on purpose: taking or refunding
 * payments, cancelling orders, deleting anything, and staff accounts. Those
 * stay in the panel, in a person's hands.
 */
export interface Tool {
  name: string;
  title: string;
  description: string;
  /** Needs "görüntülesin ve değişiklik yapsın". */
  write?: boolean;
  /** Replaces something that was there, rather than adding to it. */
  overwrites?: boolean;
  input: z.ZodObject;
  run: (api: OwnApi, args: any) => Promise<unknown>;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const day = (what: string) =>
  z.string().regex(DAY, "YYYY-MM-DD").describe(`${what} (YYYY-MM-DD)`);
const id = (what: string) => z.string().min(1).max(64).describe(what);
const money = z.number().min(0).max(10_000_000);
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "HH:mm");

const branch = {
  branch_id: z
    .uuid()
    .optional()
    .describe(
      "Branch to work in, from get_restaurant. Default: the user's main branch.",
    ),
};
const period = {
  start_date: day("First day, in the restaurant's local time")
    .optional()
    .describe(
      "First day (YYYY-MM-DD, restaurant's local time). Default: today",
    ),
  end_date: day("Last day")
    .optional()
    .describe("Last day, included (YYYY-MM-DD). Default: start_date or today"),
};
const report = {
  ...period,
  ...branch,
  all_branches: z
    .boolean()
    .optional()
    .describe("Add up every branch instead of one (owners only)"),
};
const paging = {
  page: z.number().int().min(1).optional().describe("Page, from 1"),
  limit: z.number().int().min(1).max(100).optional().describe("Default 25"),
};

function days(api: OwnApi, a: { start_date?: string; end_date?: string }) {
  const today = getTenantDateKey(new Date(), api.timezone);
  const startDate = a.start_date ?? a.end_date ?? today;
  const endDate =
    a.end_date ?? (a.start_date ? laterOf(startDate, today) : today);
  if (endDate < startDate) {
    throw new ApiRefusal("end_date, start_date'ten önce olamaz.");
  }
  return { startDate, endDate };
}
const laterOf = (a: string, b: string) => (a > b ? a : b);

/** A report over whole local days, for one branch or all of them. */
const reportTool = (
  t: Pick<Tool, "name" | "title" | "description"> & {
    path: string;
    more?: z.ZodRawShape;
  },
): Tool => ({
  name: t.name,
  title: t.title,
  description: t.description,
  input: z.object({ ...report, ...t.more }),
  run: async (api, { limit, all_branches, ...a }) => {
    if (all_branches && !api.seesAllBranches) {
      throw new ApiRefusal("Bu hesap bütün şubeleri birlikte göremez.");
    }
    const range = days(api, a);
    const data = await api.get(t.path, {
      ...range,
      branchId: all_branches ? undefined : api.branch.id,
      limit,
    });
    return {
      period: range,
      branch: all_branches ? "all" : api.branch.name,
      report: shape.tidy(data),
    };
  },
});

const productFields = {
  description: z.string().max(5000).optional(),
  cost_price: money.optional().describe("What it costs to make or buy"),
  tax_rate: z
    .number()
    .int()
    .optional()
    .describe("VAT percent valid in the restaurant's country, e.g. 10"),
  is_available: z
    .boolean()
    .optional()
    .describe("false hides it from sale (sold out)"),
};
const productBody = (a: any) => ({
  name: a.name,
  description: a.description,
  price: a.price,
  costPrice: a.cost_price,
  taxRate: a.tax_rate,
  isAvailable: a.is_available,
  categoryId: a.category_id,
  campaignPrice: a.campaign_price,
});

export const TOOLS: Tool[] = [
  {
    name: "get_restaurant",
    title: "Restoran ve şubeler",
    description:
      "The connected restaurant: name, currency, time zone, today's date there, its branches with their ids, and who is connected with which role. Call this first when a branch, a currency or 'today' matters.",
    input: z.object({}),
    run: async (api) => {
      const [me, branches] = await Promise.all([
        api.get("/auth/profile"),
        api.get("/v1/branches/visible"),
      ]);
      return {
        restaurant: api.restaurant.name,
        currency: api.restaurant.currency,
        timezone: api.timezone,
        today: getTenantDateKey(new Date(), api.timezone),
        defaultBranchId: api.branch.id,
        branches: branches.map((b: any) => ({ id: b.id, name: b.name })),
        connectedAs: {
          name: [me.firstName, me.lastName].filter(Boolean).join(" "),
          role: me.role,
        },
      };
    },
  },

  /* ── Sales and reports ─────────────────────────────────────────────── */
  reportTool({
    name: "sales_summary",
    title: "Satış özeti",
    description:
      "Revenue, number of orders, average order, discounts and daily totals for a period.",
    path: "/reports/sales",
  }),
  reportTool({
    name: "compare_sales",
    title: "Satışları karşılaştır",
    description:
      "Sales of a period next to the equally long period just before it, with the difference.",
    path: "/reports/sales-comparison",
  }),
  reportTool({
    name: "top_products",
    title: "En çok satan ürünler",
    description: "Best-selling products of a period by quantity and revenue.",
    path: "/reports/top-products",
    more: {
      limit: z.number().int().min(1).max(100).optional().describe("Default 10"),
    },
  }),
  reportTool({
    name: "payment_methods",
    title: "Ödeme yöntemleri",
    description:
      "Takings of a period split by cash, card, meal card and so on.",
    path: "/reports/payments",
  }),
  {
    name: "orders_by_hour",
    title: "Saatlere göre siparişler",
    description: "How busy each hour of one day was: orders and revenue.",
    input: z.object({ date: day("Day").optional(), ...branch }),
    run: async (api, { date }) => {
      const on = date ?? getTenantDateKey(new Date(), api.timezone);
      return {
        date: on,
        branch: api.branch.name,
        report: shape.tidy(
          await api.get("/reports/orders-by-hour", {
            date: on,
            branchId: api.branch.id,
          }),
        ),
      };
    },
  },
  reportTool({
    name: "profit_and_loss",
    title: "Kâr ve zarar",
    description:
      "Revenue, cost of goods, expenses and what is left, for a period.",
    path: "/reports/profit-and-loss",
  }),
  reportTool({
    name: "menu_performance",
    title: "Menü performansı",
    description:
      "Each product by popularity and profit margin (menu engineering): which to promote, reprice or drop.",
    path: "/reports/menu-engineering",
  }),
  reportTool({
    name: "staff_performance",
    title: "Personel performansı",
    description: "Orders and sales per staff member for a period.",
    path: "/reports/staff-performance",
  }),
  {
    name: "list_z_reports",
    title: "Gün sonu (Z) raporları",
    description: "End-of-day reports: totals, payment split and cash counted.",
    input: z.object({ ...period, ...paging, ...branch }),
    run: async (api, a) => {
      const range = a.start_date || a.end_date ? days(api, a) : {};
      return shape.page(
        await api.get("/z-reports", {
          ...range,
          page: a.page,
          limit: a.limit ?? 10,
        }),
        shape.tidy,
      );
    },
  },

  /* ── Orders and tables ─────────────────────────────────────────────── */
  {
    name: "list_orders",
    title: "Siparişler",
    description:
      "Orders of a period with their items and payments, newest first. For totals use sales_summary instead.",
    input: z.object({
      ...period,
      status: z
        .array(z.enum(OrderStatus))
        .optional()
        .describe("Only these. Open orders: PENDING, PREPARING, READY, SERVED"),
      ...paging,
      ...branch,
    }),
    run: async (api, a) => {
      const { startDate, endDate } = days(api, a);
      return {
        branch: api.branch.name,
        period: { startDate, endDate },
        ...shape.page(
          await api.get("/orders", {
            startDate: getTenantDayBounds(
              startDate,
              api.timezone,
            ).start.toISOString(),
            endDate: new Date(
              getTenantDayBounds(endDate, api.timezone).end.getTime() - 1,
            ).toISOString(),
            status: a.status?.join(","),
            page: a.page ?? 1,
            limit: a.limit ?? 25,
          }),
          shape.order,
          a.limit ?? 25,
        ),
      };
    },
  },
  {
    name: "get_order",
    title: "Sipariş ayrıntısı",
    description: "One order with its items and payments.",
    input: z.object({ order_id: id("From list_orders"), ...branch }),
    run: async (api, a) =>
      shape.tidy(shape.order(await api.get(`/orders/${enc(a.order_id)}`))),
  },
  {
    name: "list_tables",
    title: "Masalar",
    description: "Tables of a branch: number, section, seats and status now.",
    input: z.object({ ...branch }),
    run: async (api) => shape.page(await api.get("/tables"), shape.table),
  },

  /* ── Menu ──────────────────────────────────────────────────────────── */
  {
    name: "list_categories",
    title: "Menü kategorileri",
    description: "Menu categories with their ids.",
    input: z.object({ ...branch }),
    run: async (api) =>
      shape.page(await api.get("/menu/categories"), shape.category),
  },
  {
    name: "list_products",
    title: "Menü ürünleri",
    description: "Products on the menu with price, cost, tax and availability.",
    input: z.object({
      search: z.string().max(100).optional().describe("Part of the name"),
      category_id: id("From list_categories").optional(),
      is_available: z.boolean().optional(),
      ...branch,
    }),
    run: async (api, a) => {
      const all = await api.get("/menu/products", {
        categoryId: a.category_id,
        isAvailable: a.is_available,
      });
      const fold = (s: string) => s.toLocaleLowerCase("tr");
      const list = Array.isArray(all) ? all : (all?.data ?? []);
      return shape.page(
        a.search
          ? list.filter((p: any) => fold(p.name).includes(fold(a.search)))
          : list,
        shape.product,
      );
    },
  },
  {
    name: "create_product",
    title: "Ürün ekle",
    description:
      "Add a product to the menu. It appears on the POS and the QR menu at once.",
    write: true,
    input: z.object({
      name: z.string().min(1).max(200),
      price: money.describe("Selling price, tax included"),
      category_id: id("From list_categories"),
      ...productFields,
      ...branch,
    }),
    run: async (api, a) =>
      shape.tidy(
        shape.product(await api.post("/menu/products", productBody(a))),
      ),
  },
  {
    name: "update_product",
    title: "Ürünü değiştir",
    description:
      "Change a product's price, name, text, tax, campaign price or availability. Only the fields given change; guests see it at once. Confirm price changes with the user first.",
    write: true,
    overwrites: true,
    input: z.object({
      product_id: id("From list_products"),
      name: z.string().min(1).max(200).optional(),
      price: money.optional().describe("Selling price, tax included"),
      category_id: id("Move to this category").optional(),
      campaign_price: money
        .nullable()
        .optional()
        .describe("Reduced price; null ends the campaign"),
      ...productFields,
      ...branch,
    }),
    run: async (api, a) =>
      shape.tidy(
        shape.product(
          await api.patch(
            `/menu/products/${enc(a.product_id)}`,
            productBody(a),
          ),
        ),
      ),
  },
  {
    name: "create_category",
    title: "Kategori ekle",
    description: "Add a menu category.",
    write: true,
    input: z.object({
      name: z.string().min(1).max(100),
      description: z.string().max(2000).optional(),
      ...branch,
    }),
    run: async (api, a) =>
      shape.tidy(
        shape.category(
          await api.post("/menu/categories", {
            name: a.name,
            description: a.description,
          }),
        ),
      ),
  },

  /* ── Reservations ──────────────────────────────────────────────────── */
  {
    name: "list_reservations",
    title: "Rezervasyonlar",
    description:
      "Reservations of a day or a period with name, guests, time, table and status.",
    input: z.object({
      ...period,
      status: z.enum(ReservationStatus).optional(),
      search: z.string().max(100).optional().describe("Guest's name"),
      ...paging,
      ...branch,
    }),
    run: async (api, a) => {
      const range = days(api, a);
      return {
        branch: api.branch.name,
        period: range,
        ...shape.page(
          await api.get("/reservations", {
            dateFrom: range.startDate,
            dateTo: range.endDate,
            status: a.status,
            search: a.search,
            page: a.page,
            limit: a.limit ?? 50,
          }),
          shape.reservation,
        ),
      };
    },
  },
  {
    name: "find_reservation_times",
    title: "Boş rezervasyon saatleri",
    description: "Free start times on a day for a number of guests.",
    input: z.object({
      date: day("Day"),
      guest_count: z.number().int().min(1).max(100),
      ...branch,
    }),
    run: async (api, a) => {
      const slots = await api.get("/reservations/available-slots", {
        date: a.date,
        guestCount: a.guest_count,
      });
      return {
        branch: api.branch.name,
        date: a.date,
        free: slots.filter((s: any) => s.available).map((s: any) => s.time),
      };
    },
  },
  {
    name: "create_reservation",
    title: "Rezervasyon oluştur",
    description:
      "Book a table for a guest. With a phone number the guest may get a confirmation message.",
    write: true,
    input: z.object({
      date: day("Day"),
      start_time: time.describe("HH:mm, local time"),
      guest_count: z.number().int().min(1).max(100),
      customer_name: z.string().min(1).max(100),
      customer_phone: z.string().max(20).optional(),
      table_id: id("From list_tables").optional(),
      notes: z.string().max(500).optional(),
      ...branch,
    }),
    run: async (api, a) =>
      shape.tidy(
        shape.reservation(
          await api.post("/reservations", {
            date: a.date,
            startTime: a.start_time,
            guestCount: a.guest_count,
            customerName: a.customer_name,
            customerPhone: a.customer_phone,
            tableId: a.table_id,
            notes: a.notes,
            source: "PHONE",
          }),
        ),
      ),
  },
  {
    name: "answer_reservation",
    title: "Rezervasyonu yanıtla",
    description:
      "Confirm or cancel a reservation. The guest may be told by message, so ask the user before cancelling.",
    write: true,
    overwrites: true,
    input: z.object({
      reservation_id: id("From list_reservations"),
      answer: z.enum(["confirm", "cancel"]),
      ...branch,
    }),
    run: async (api, a) =>
      shape.tidy(
        shape.reservation(
          await api.patch(
            `/reservations/${enc(a.reservation_id)}/${a.answer === "confirm" ? "confirm" : "cancel"}`,
          ),
        ),
      ),
  },

  /* ── Customers ─────────────────────────────────────────────────────── */
  {
    name: "list_customers",
    title: "Müşteriler",
    description:
      "Customers with visits, spending and loyalty points. Phone numbers and e-mail addresses are never included.",
    input: z.object({
      search: z.string().max(100).optional().describe("Name"),
      ...paging,
      ...branch,
    }),
    run: async (api, a) =>
      shape.page(
        await api.get("/customers", {
          search: a.search,
          page: a.page ?? 1,
          limit: a.limit ?? 25,
        }),
        shape.customer,
      ),
  },

  /* ── Stock ─────────────────────────────────────────────────────────── */
  {
    name: "stock_overview",
    title: "Stok durumu",
    description:
      "Stock value, items running low, batches about to expire and what to reorder.",
    input: z.object({ ...branch }),
    run: async (api) => {
      const [summary, low, expiring, reorder] = await Promise.all([
        api.get("/stock-management/dashboard"),
        api.get("/stock-management/items/low-stock"),
        api.get("/stock-management/items/expiring-soon", { days: 7 }),
        api.get("/stock-management/dashboard/reorder-suggestions"),
      ]);
      const {
        lowStockItems: _low,
        expiringBatches: _expiring,
        ...totals
      } = summary;
      return {
        branch: api.branch.name,
        ...shape.tidy({
          summary: totals,
          lowStock: low,
          expiringWithin7Days: expiring,
          reorderSuggestions: reorder,
        }),
      };
    },
  },
  {
    name: "list_stock_items",
    title: "Stok kalemleri",
    description: "Ingredients and goods in stock with quantity and unit cost.",
    input: z.object({
      search: z.string().max(100).optional(),
      ...paging,
      ...branch,
    }),
    run: async (api, a) =>
      shape.page(
        await api.get("/stock-management/items", {
          search: a.search,
          page: a.page,
          limit: a.limit ?? 100,
        }),
        (i) => i,
      ),
  },

  /* ── Expenses and staff ────────────────────────────────────────────── */
  {
    name: "list_expenses",
    title: "Giderler",
    description: "Recorded expenses of a period, with totals per category.",
    input: z.object({
      ...period,
      category: z.enum(EXPENSE_CATEGORIES).optional(),
      ...branch,
    }),
    run: async (api, a) => {
      const range = days(api, a);
      const [list, totals] = await Promise.all([
        api.get("/expenses", { ...range, category: a.category }),
        api.get("/expenses/summary", range),
      ]);
      return {
        branch: api.branch.name,
        period: range,
        totals: shape.tidy(totals),
        ...shape.page(list, shape.expense),
      };
    },
  },
  {
    name: "record_expense",
    title: "Gider kaydet",
    description:
      "Record an expense such as rent or supplies. payment_method CASH takes the amount out of the branch's till, so ask how it was paid.",
    write: true,
    input: z.object({
      category: z.enum(EXPENSE_CATEGORIES),
      description: z.string().min(1).max(200),
      amount: z.number().min(0.01).max(1_000_000_000),
      tax_amount: z.number().min(0).optional().describe("VAT inside amount"),
      date: day("Day of the expense. Default: today").optional(),
      payment_method: z.enum(EXPENSE_PAYMENT_METHODS),
      notes: z.string().max(500).optional(),
      ...branch,
    }),
    run: async (api, a) =>
      shape.tidy(
        shape.expense(
          await api.post("/expenses", {
            category: a.category,
            description: a.description,
            amount: a.amount,
            taxAmount: a.tax_amount,
            expenseDate: a.date ?? getTenantDateKey(new Date(), api.timezone),
            paymentMethod: a.payment_method,
            notes: a.notes,
          }),
        ),
      ),
  },
  {
    name: "staff_today",
    title: "Bugün kim çalışıyor",
    description: "Who clocked in today, since when, and who is on a break.",
    input: z.object({ ...branch }),
    run: async (api) =>
      shape.page(
        await api.get("/personnel/attendance/today"),
        shape.attendance,
      ),
  },
];

const enc = encodeURIComponent;
