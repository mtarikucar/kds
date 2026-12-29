/**
 * What an assistant gets to see. The answers of our API are made for the
 * panel; these cut them down to what a question needs, and keep people's
 * contact details inside HummyTummy.
 */

const PRIVATE =
  /phone|e-?mail|address|password|token|secret|hash|tckn|identity|national|iban|birth|latitude|longitude|\bip\b|userAgent|salary|wage|hourlyRate/i;
const PLUMBING =
  /^(tenantId|branchId|createdById|updatedById|deletedAt|version|.*Url|images?|translations|metadata|displayOrder|requestId)$/;

/** Drops private and technical fields, and everything empty, at any depth. */
export function tidy(value: any): any {
  if (Array.isArray(value)) return value.map(tidy);
  if (!value || typeof value !== "object") return value;
  const out: Record<string, any> = {};
  for (const [key, v] of Object.entries(value)) {
    if (v === null || v === undefined || v === "") continue;
    if (PRIVATE.test(key) || PLUMBING.test(key)) continue;
    const t = tidy(v);
    if (t && typeof t === "object" && Object.keys(t).length === 0) {
      // An empty list means "none", which is an answer; {} says nothing.
      if (!Array.isArray(t)) continue;
    }
    out[key] = t;
  }
  return out;
}

const rows = (answer: any): any[] =>
  Array.isArray(answer) ? answer : (answer?.data ?? answer?.items ?? []);
const totalOf = (answer: any): number | undefined =>
  answer?.meta?.total ?? answer?.pagination?.total ?? answer?.total;

/** `limit` when the list was cut there, so a full page is not read as all. */
export function page(answer: any, shape: (row: any) => any, limit?: number) {
  const items = rows(answer).map((r) => tidy(shape(r)));
  const total =
    totalOf(answer) ??
    (limit && items.length >= limit ? undefined : items.length);
  return {
    ...(total === undefined ? { moreOnNextPage: true } : { total }),
    shown: items.length,
    items,
  };
}

const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;

/**
 * Times as the restaurant's clock shows them; an assistant that reads UTC
 * tells the owner the wrong hour. A calendar day is stored as 00:00 UTC.
 */
export function inLocalTime(value: any, timezone: string): any {
  if (typeof value === "string" && INSTANT.test(value)) {
    if (/T00:00:00(\.0+)?Z$/.test(value)) return value.slice(0, 10);
    return new Intl.DateTimeFormat("sv-SE", {
      timeZone: timezone,
      dateStyle: "short",
      timeStyle: "short",
    }).format(new Date(value));
  }
  if (Array.isArray(value)) return value.map((v) => inLocalTime(v, timezone));
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value).map(([k, v]) => [k, inLocalTime(v, timezone)]),
  );
}

const fullName = (p: any) =>
  p && ([p.firstName, p.lastName].filter(Boolean).join(" ") || p.name);

export const order = (o: any) => ({
  id: o.id,
  number: o.orderNumber,
  type: o.type,
  status: o.status,
  paymentStatus: o.paymentStatus,
  source: o.source,
  table: o.table?.number,
  waiter: fullName(o.user),
  createdAt: o.createdAt,
  paidAt: o.paidAt,
  subtotal: o.totalAmount,
  discount: o.discount,
  tax: o.taxAmount,
  total: o.finalAmount,
  notes: o.notes,
  items: (o.orderItems ?? o.items)?.map((i: any) => ({
    product: i.product?.name ?? i.productName,
    quantity: i.quantity,
    unitPrice: i.unitPrice,
    total: i.subtotal ?? i.totalPrice,
    status: i.status,
    notes: i.notes,
    options: i.modifiers?.length
      ? i.modifiers.map((m: any) => m.modifier?.name ?? m.name)
      : undefined,
  })),
  payments: o.payments?.map((p: any) => ({
    method: p.method,
    amount: p.amount,
    status: p.status,
    at: p.paidAt ?? p.createdAt,
  })),
});

export const product = (p: any) => ({
  id: p.id,
  name: p.name,
  description: p.description,
  category: p.category?.name,
  categoryId: p.categoryId,
  price: p.price,
  campaignPrice: p.campaignPrice,
  costPrice: p.costPrice,
  taxRate: p.taxRate,
  isAvailable: p.isAvailable,
  stockTracked: p.stockTracked || undefined,
  currentStock: p.stockTracked ? p.currentStock : undefined,
  allergens: p.allergens?.length ? p.allergens : undefined,
});

export const category = (c: any) => ({
  id: c.id,
  name: c.name,
  description: c.description,
  isActive: c.isActive,
  productCount: c._count?.products ?? c.products?.length,
});

export const reservation = (r: any) => ({
  id: r.id,
  number: r.reservationNumber,
  date: typeof r.date === "string" ? r.date.slice(0, 10) : r.date,
  startTime: r.startTime,
  endTime: r.endTime,
  guestCount: r.guestCount,
  name: r.customerName,
  status: r.status,
  table: r.table?.number,
  notes: r.notes,
  staffNotes: r.adminNotes,
  source: r.source,
});

export const customer = (c: any) => ({
  id: c.id,
  name: c.name,
  orderCount: c.totalOrders,
  totalSpent: c.totalSpent,
  averageOrder: c.averageOrder,
  lastVisit: c.lastVisit,
  loyaltyPoints: c.loyaltyPoints,
  loyaltyTier: c.loyaltyTier,
  tags: c.tags?.length ? c.tags : undefined,
});

export const table = (t: any) => ({
  id: t.id,
  number: t.number,
  section: t.section,
  capacity: t.capacity,
  status: t.status,
  openOrders: t._count?.orders,
});

export const expense = (e: any) => ({
  id: e.id,
  date:
    typeof e.expenseDate === "string"
      ? e.expenseDate.slice(0, 10)
      : e.expenseDate,
  category: e.category,
  description: e.description,
  amount: e.amount,
  taxAmount: e.taxAmount,
  paymentMethod: e.paymentMethod,
  supplier: e.supplier?.name,
  notes: e.notes,
});

export const attendance = (a: any) => ({
  person: fullName(a.user),
  role: a.user?.role,
  status: a.status,
  clockIn: a.clockIn,
  clockOut: a.clockOut,
  workedMinutes: a.totalWorkMinutes ?? a.workedMinutes,
  breakMinutes: a.totalBreakMinutes ?? a.breakMinutes,
});

/** An answer far too long to read costs the user money and helps nobody. */
const MAX_CHARS = 60_000;

export function toText(value: unknown): string {
  const text = JSON.stringify(value);
  if (text.length <= MAX_CHARS) return text;
  const longest = longestList(value);
  if (!longest || longest.length < 2) {
    return `${text.slice(0, MAX_CHARS)}… (kesildi, daha dar bir aralık isteyin)`;
  }
  const left = longest.length;
  longest.length = Math.floor(left / 2);
  return toText(
    value && typeof value === "object" && !Array.isArray(value)
      ? { ...value, truncated: "Liste uzun olduğu için kısaltıldı." }
      : value,
  );
}

function longestList(value: any): any[] | null {
  let best: any[] | null = null;
  const visit = (v: any) => {
    if (!v || typeof v !== "object") return;
    if (Array.isArray(v) && (!best || v.length > best.length)) best = v;
    Object.values(v).forEach(visit);
  };
  visit(value);
  return best;
}
