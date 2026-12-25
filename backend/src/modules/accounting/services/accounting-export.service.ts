import { BadRequestException, Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { MEAL_VOUCHER_LABELS } from "../../../common/constants/order-status.enum";
import {
  calendarDayRange,
  getTenantDateKey,
  rangeEnd,
  rangeStart,
} from "../../../common/helpers/timezone.helper";
import { BranchScope, branchScope } from "../../../common/scoping/branch-scope";
import { PrismaService } from "../../../prisma/prisma.service";
import { PLATFORM_NAMES } from "../../delivery-platforms/constants/platform.enum";
import {
  chargeLines,
  loadChargesTaxRate,
} from "../../orders/services/order-charges.calculator";
import {
  ACCOUNT_CODE,
  ACCOUNT_KEYS,
  AccountKey,
  DEFAULT_ACCOUNT_CODES,
  resolveAccountCodes,
} from "../export/account-codes";
import {
  bankDepositVoucher,
  collectionVoucher,
  expenseVoucher,
  PaidOrder,
  purchaseReturnVoucher,
  purchaseVoucher,
  salesVouchers,
  supplierPaymentVoucher,
  Voucher,
  VoucherKind,
  voucherTotal,
} from "../export/journal";
import {
  InvoiceRow,
  journalWorkbook,
  LUCA_VOUCHERS_PER_FILE,
} from "../export/journal-workbook";
import { AccountingSettingsService } from "./accounting-settings.service";

/** A quarter: what a KDV or geçici vergi period needs, and no more at once. */
const MAX_DAYS = 92;

const KIND_ORDER: VoucherKind[] = [
  "SALES",
  "MEAL_CARD_SALES",
  "PLATFORM_SALES",
  "HOTEL_SALES",
  "COLLECTION",
  "PURCHASE",
  "PURCHASE_RETURN",
  "SUPPLIER_PAYMENT",
  "EXPENSE",
  "BANK_DEPOSIT",
];

/** Things the accountant has to look at by hand. */
export interface ExportWarning {
  code: "UNPAID_SALES" | "OTHER_METHOD" | "PAST_REFUNDS";
  records: number;
  amount: number;
}

const cents = (v: Prisma.Decimal | number | null | undefined) =>
  v == null ? 0 : new Prisma.Decimal(v).mul(100).round().toNumber();

/** Calendar dates (invoice, expense) are stored at 00:00 UTC. */
const utcDay = (d: Date) => d.toISOString().slice(0, 10);

type Range = { startDate: string; endDate: string };

@Injectable()
export class AccountingExportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: AccountingSettingsService,
  ) {}

  async preview(scope: BranchScope, range: Range) {
    const { vouchers, warnings } = await this.collect(scope, range);
    const kinds = KIND_ORDER.map((kind) => {
      const own = vouchers.filter((v) => v.kind === kind);
      return {
        kind,
        records: own.length,
        amount: own.reduce((s, v) => s + voucherTotal(v), 0) / 100,
      };
    }).filter((k) => k.records > 0);
    return {
      vouchers: vouchers.length,
      lucaFiles: Math.ceil(vouchers.length / LUCA_VOUCHERS_PER_FILE),
      kinds,
      warnings,
    };
  }

  async file(
    scope: BranchScope,
    query: Range & { format: "luca" | "general"; part?: number },
  ): Promise<Buffer> {
    const { vouchers, window, currency } = await this.collect(scope, query);
    if (query.format === "general") {
      return journalWorkbook(vouchers, {
        currency,
        invoices: await this.invoices(scope, window),
      });
    }
    const from = ((query.part ?? 1) - 1) * LUCA_VOUCHERS_PER_FILE;
    if (from > 0 && from >= vouchers.length) {
      throw new BadRequestException("There is no such file for these days");
    }
    return journalWorkbook(
      vouchers.slice(from, from + LUCA_VOUCHERS_PER_FILE),
      { currency, firstNumber: from + 1 },
    );
  }

  async accountCodes(tenantId: string) {
    const settings = await this.settings.findByTenant(tenantId);
    return {
      codes: resolveAccountCodes(settings.exportAccountCodes),
      defaults: DEFAULT_ACCOUNT_CODES,
    };
  }

  async updateAccountCodes(tenantId: string, codes: Record<string, string>) {
    const settings = await this.settings.findByTenant(tenantId);
    const own: Partial<Record<AccountKey, string>> = {
      ...resolveAccountCodes(settings.exportAccountCodes),
    };
    for (const [key, value] of Object.entries(codes)) {
      if (!ACCOUNT_KEYS.includes(key as AccountKey)) {
        throw new BadRequestException(`Unknown account: ${key}`);
      }
      const code = typeof value === "string" ? value.trim() : "";
      if (code && !ACCOUNT_CODE.test(code)) {
        throw new BadRequestException({
          code: "ACCOUNT_CODE_INVALID",
          message: `Not a ledger code: ${code}`,
        });
      }
      own[key as AccountKey] = code || DEFAULT_ACCOUNT_CODES[key as AccountKey];
    }
    const changed = Object.fromEntries(
      Object.entries(own).filter(
        ([key, code]) => code !== DEFAULT_ACCOUNT_CODES[key as AccountKey],
      ),
    );
    await this.prisma.accountingSettings.updateMany({
      where: { tenantId, branchId: null },
      data: { exportAccountCodes: changed },
    });
    return this.accountCodes(tenantId);
  }

  /* ---------------------------------------------------------------- rows */

  private async window(scope: BranchScope, range: Range) {
    const [branch, tenant] = await Promise.all([
      this.prisma.branch.findFirst({
        where: { id: scope.branchId, tenantId: scope.tenantId },
        select: { timezone: true },
      }),
      this.prisma.tenant.findUnique({
        where: { id: scope.tenantId },
        select: { timezone: true, currency: true },
      }),
    ]);
    // The same day boundary the branch's Z report uses.
    const tz = branch?.timezone || tenant?.timezone || "UTC";
    const start = rangeStart(range.startDate, tz);
    const end = rangeEnd(range.endDate, tz);
    if (
      Number.isNaN(start.getTime()) ||
      Number.isNaN(end.getTime()) ||
      start > end
    ) {
      throw new BadRequestException("startDate must not be after endDate");
    }
    if (end.getTime() - start.getTime() > MAX_DAYS * 24 * 3600 * 1000) {
      throw new BadRequestException({
        code: "EXPORT_RANGE_TOO_LONG",
        message: `At most ${MAX_DAYS} days at a time`,
      });
    }
    return {
      tz,
      instants: { gte: start, lte: end },
      calendar: calendarDayRange({ start, end }, tz),
      currency:
        !tenant?.currency || tenant.currency === "TRY" ? "TL" : tenant.currency,
    };
  }

  private async collect(scope: BranchScope, range: Range) {
    const window = await this.window(scope, range);
    const { tz, instants, calendar } = window;
    const where = branchScope(scope);
    const settings = await this.settings.findByTenant(scope.tenantId);
    const codes = resolveAccountCodes(settings.exportAccountCodes);

    const [
      orders,
      collections,
      bills,
      returns,
      payments,
      expenses,
      deposits,
      refunds,
    ] = await Promise.all([
      this.paidOrders(scope, window),
      this.prisma.customerAccountEntry.findMany({
        where: { ...where, type: "COLLECTION", createdAt: instants },
        select: {
          amount: true,
          method: true,
          createdAt: true,
          customer: { select: { name: true } },
        },
        orderBy: { createdAt: "asc" },
      }),
      this.prisma.purchaseInvoice.findMany({
        where: { ...where, invoiceDate: calendar },
        orderBy: [{ invoiceDate: "asc" }, { createdAt: "asc" }],
      }),
      this.prisma.supplierReturn.findMany({
        where: { ...where, voidedAt: null, createdAt: instants },
        orderBy: { createdAt: "asc" },
      }),
      this.prisma.supplierPayment.findMany({
        where: {
          ...where,
          voidedAt: null,
          paidAt: instants,
          // Moves a credit between two bills of one supplier: no money, and
          // the return itself is already in the books.
          method: { not: "RETURN_CREDIT" },
        },
        orderBy: { paidAt: "asc" },
      }),
      this.prisma.expense.findMany({
        where: { ...where, expenseDate: calendar },
        orderBy: [{ expenseDate: "asc" }, { createdAt: "asc" }],
      }),
      this.prisma.cashDrawerMovement.findMany({
        where: {
          ...where,
          type: "BANK_DEPOSIT",
          approvalStatus: "APPROVED",
          createdAt: instants,
        },
        select: { amount: true, createdAt: true },
        orderBy: { createdAt: "asc" },
      }),
      this.pastRefunds(scope, window),
    ]);

    const billNumbers = new Map(bills.map((b) => [b.id, b.invoiceNumber]));
    const missing = [...returns, ...payments]
      .map((r) => r.purchaseInvoiceId)
      .filter((id) => !billNumbers.has(id));
    if (missing.length > 0) {
      const older = await this.prisma.purchaseInvoice.findMany({
        where: { ...where, id: { in: missing } },
        select: { id: true, invoiceNumber: true },
      });
      older.forEach((b) => billNumbers.set(b.id, b.invoiceNumber));
    }
    const suppliers = await this.suppliers(scope.tenantId, [
      ...bills,
      ...returns,
      ...payments,
    ]);
    const day = (d: Date) => getTenantDateKey(d, tz);
    const party = (id: string) => ({
      supplier: suppliers.get(id)?.name ?? "Tedarikçi",
      supplierCode: suppliers.get(id)?.accountCode ?? null,
    });
    // Net is what is left of the total: a bill typed in with a rounding
    // difference still has to balance.
    const amounts = (r: {
      total: Prisma.Decimal;
      taxAmount: Prisma.Decimal;
    }) => ({
      totalCents: cents(r.total),
      vatCents: cents(r.taxAmount),
      netCents: cents(r.total) - cents(r.taxAmount),
    });

    const sales = salesVouchers(
      orders,
      codes,
      (method) =>
        PLATFORM_NAMES[method] ?? MEAL_VOUCHER_LABELS[method] ?? method,
    );
    const vouchers: Voucher[] = [
      ...sales.vouchers,
      ...collections.map((c) =>
        collectionVoucher(
          {
            date: day(c.createdAt),
            customer: c.customer.name,
            method: c.method ?? "CASH",
            cents: cents(c.amount),
          },
          codes,
        ),
      ),
      ...bills.map((b) =>
        purchaseVoucher(
          {
            date: utcDay(b.invoiceDate),
            number: b.invoiceNumber,
            ...party(b.supplierId),
            ...amounts(b),
          },
          codes,
        ),
      ),
      ...returns.map((r) =>
        purchaseReturnVoucher(
          {
            date: day(r.createdAt),
            number: billNumbers.get(r.purchaseInvoiceId) ?? "",
            documentNo: r.documentNumber ?? undefined,
            ...party(r.supplierId),
            ...amounts(r),
          },
          codes,
        ),
      ),
      ...payments.map((p) =>
        supplierPaymentVoucher(
          {
            date: day(p.paidAt),
            number: billNumbers.get(p.purchaseInvoiceId) ?? "",
            ...party(p.supplierId),
            method: p.method,
            cents: cents(p.amount),
          },
          codes,
        ),
      ),
      ...expenses.map((e) =>
        expenseVoucher(
          {
            date: utcDay(e.expenseDate),
            category: e.category,
            description: e.description,
            method: e.paymentMethod,
            totalCents: cents(e.amount),
            vatCents: cents(e.taxAmount),
          },
          codes,
        ),
      ),
      ...deposits.map((d) =>
        bankDepositVoucher(
          { date: day(d.createdAt), cents: cents(d.amount) },
          codes,
        ),
      ),
    ].filter((v) => v.lines.length > 0);
    // Stable: rows of one day and kind keep the order they were recorded in.
    vouchers.sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind),
    );

    const unclear = [
      ...payments
        .filter((p) => p.method === "OTHER")
        .map((p) => cents(p.amount)),
      ...expenses
        .filter((e) => !e.paymentMethod || e.paymentMethod === "OTHER")
        .map((e) => cents(e.amount)),
    ];
    const warnings: ExportWarning[] = [
      {
        code: "UNPAID_SALES" as const,
        records: sales.unpaid.count,
        amount: sales.unpaid.cents / 100,
      },
      {
        code: "OTHER_METHOD" as const,
        records: unclear.length,
        amount: unclear.reduce((a, b) => a + b, 0) / 100,
      },
      { code: "PAST_REFUNDS" as const, ...refunds },
    ].filter((w) => w.records > 0);

    return { vouchers, warnings, window, currency: window.currency };
  }

  /** Bills closed in the window, on the day the money was taken. */
  private async paidOrders(
    scope: BranchScope,
    window: Awaited<ReturnType<AccountingExportService["window"]>>,
  ): Promise<PaidOrder[]> {
    const [orders, chargesRate] = await Promise.all([
      this.prisma.order.findMany({
        where: {
          ...branchScope(scope),
          status: "PAID",
          paidAt: window.instants,
        },
        select: {
          paidAt: true,
          source: true,
          finalAmount: true,
          discount: true,
          coverCharge: true,
          serviceCharge: true,
          deliveryFee: true,
          orderItems: { select: { subtotal: true, taxRate: true } },
          payments: {
            where: { status: "COMPLETED" },
            select: { method: true, amount: true },
          },
        },
        orderBy: { paidAt: "asc" },
      }),
      loadChargesTaxRate(this.prisma, scope.tenantId),
    ]);
    return orders.map((o) => {
      const itemsByRate = new Map<number, number>();
      for (const item of o.orderItems) {
        const value = cents(item.subtotal);
        if (value > 0) {
          itemsByRate.set(
            item.taxRate,
            (itemsByRate.get(item.taxRate) ?? 0) + value,
          );
        }
      }
      const charges = chargeLines(o, chargesRate).reduce(
        (s, c) => s + Math.round(c.unitPrice * c.quantity * 100),
        0,
      );
      return {
        day: getTenantDateKey(o.paidAt!, window.tz),
        source: o.source?.trim() || null,
        finalCents: cents(o.finalAmount),
        itemsByRate,
        discountCents: cents(o.discount),
        chargesByRate: new Map(charges > 0 ? [[chargesRate, charges]] : []),
        payments: o.payments.map((p) => ({
          method: p.method,
          cents: cents(p.amount),
        })),
      };
    });
  }

  /**
   * Money given back in the window for bills opened before it. Those bills no
   * longer count as sales, but an earlier export already contains them.
   */
  private async pastRefunds(
    scope: BranchScope,
    window: Awaited<ReturnType<AccountingExportService["window"]>>,
  ): Promise<{ records: number; amount: number }> {
    const events = await this.prisma.orderAuditEvent.findMany({
      where: {
        ...branchScope(scope),
        type: "REFUND",
        createdAt: window.instants,
        orderId: { not: null },
      },
      select: { orderId: true, amount: true },
    });
    if (events.length === 0) return { records: 0, amount: 0 };
    const older = new Set(
      (
        await this.prisma.order.findMany({
          where: {
            ...branchScope(scope),
            id: { in: events.map((e) => e.orderId!) },
            createdAt: { lt: window.instants.gte },
          },
          select: { id: true },
        })
      ).map((o) => o.id),
    );
    const own = events.filter((e) => older.has(e.orderId!));
    return {
      records: own.length,
      amount: own.reduce((s, e) => s + cents(e.amount), 0) / 100,
    };
  }

  private async suppliers(
    tenantId: string,
    rows: Array<{ supplierId: string }>,
  ) {
    const ids = [...new Set(rows.map((r) => r.supplierId))];
    const found = ids.length
      ? await this.prisma.supplier.findMany({
          where: { tenantId, id: { in: ids } },
          select: {
            id: true,
            name: true,
            taxId: true,
            taxOffice: true,
            accountCode: true,
          },
        })
      : [];
    return new Map(found.map((s) => [s.id, s]));
  }

  /** Invoice lists for programs that import invoices rather than vouchers. */
  private async invoices(
    scope: BranchScope,
    window: Awaited<ReturnType<AccountingExportService["window"]>>,
  ): Promise<{ purchases: InvoiceRow[]; sales: InvoiceRow[] }> {
    const [bills, issued] = await Promise.all([
      this.prisma.purchaseInvoice.findMany({
        where: { ...branchScope(scope), invoiceDate: window.calendar },
        orderBy: [{ invoiceDate: "asc" }, { createdAt: "asc" }],
      }),
      this.prisma.salesInvoice.findMany({
        where: {
          tenantId: scope.tenantId,
          status: { notIn: ["DRAFT", "CANCELLED"] },
          issueDate: window.instants,
        },
        select: {
          issueDate: true,
          invoiceNumber: true,
          type: true,
          customerName: true,
          customerTaxId: true,
          customerTaxOffice: true,
          subtotal: true,
          taxAmount: true,
          totalAmount: true,
          originalInvoiceId: true,
          order: { select: { branchId: true } },
        },
        orderBy: { issueDate: "asc" },
      }),
    ]);
    // A credit note made by hand names its invoice, not the order.
    const originals = issued
      .filter((i) => !i.order && i.originalInvoiceId)
      .map((i) => i.originalInvoiceId!);
    const branches = new Map(
      originals.length
        ? (
            await this.prisma.salesInvoice.findMany({
              where: { tenantId: scope.tenantId, id: { in: originals } },
              select: { id: true, order: { select: { branchId: true } } },
            })
          ).map((i) => [i.id, i.order?.branchId])
        : [],
    );
    const suppliers = await this.suppliers(scope.tenantId, bills);
    return {
      purchases: bills.map((b) => {
        const supplier = suppliers.get(b.supplierId);
        return {
          date: utcDay(b.invoiceDate),
          number: b.invoiceNumber,
          kind: "Alış",
          party: supplier?.name ?? "",
          taxId: supplier?.taxId ?? "",
          taxOffice: supplier?.taxOffice ?? "",
          netCents: cents(b.subtotal),
          vatCents: cents(b.taxAmount),
          totalCents: cents(b.total),
        };
      }),
      sales: issued
        .filter((i) => {
          const branch =
            i.order?.branchId ?? branches.get(i.originalInvoiceId ?? "");
          return !branch || branch === scope.branchId;
        })
        .map((i) => {
          // Stored negative or positive depending on how it was made.
          const sign = (v: Prisma.Decimal) =>
            i.type === "REFUND" ? -Math.abs(cents(v)) : cents(v);
          return {
            date: getTenantDateKey(i.issueDate, window.tz),
            number: i.invoiceNumber,
            kind: i.type === "REFUND" ? "Satış iadesi" : "Satış",
            party: i.customerName ?? "",
            taxId: i.customerTaxId ?? "",
            taxOffice: i.customerTaxOffice ?? "",
            netCents: sign(i.subtotal),
            vatCents: sign(i.taxAmount),
            totalCents: sign(i.totalAmount),
          };
        }),
    };
  }
}
