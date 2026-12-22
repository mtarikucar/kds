import { Injectable, Logger } from "@nestjs/common";
import { Cron } from "@nestjs/schedule";
import { PrismaService } from "../../prisma/prisma.service";
import { withAdvisoryLock } from "../../common/scheduling/advisory-lock";
import { NesAdapter } from "../accounting/adapters/nes.adapter";
import { AccountingInvoiceData } from "../accounting/adapters/accounting-adapter.interface";
import { istanbulDateTime } from "../accounting/providers/ubl-tr-builder";
import {
  isValidTaxId,
  resolveEDocumentType,
  validateBuyerFor,
} from "../accounting/e-document-routing";

/** Turkish KDV on everything HummyTummy itself sells. */
const KDV_RATE = 20;
const MAX_ATTEMPTS = 5;
const BATCH = 20;
/** A row stuck in SENDING this long had its worker die mid-dispatch. */
const STUCK_SENDING_MS = 30 * 60 * 1000;
/** Old (test-era) invoices are never back-issued. */
const DEFAULT_FROM = "2026-12-20T00:00:00+03:00";

export interface PlatformSeller {
  name: string;
  taxId: string;
  taxOffice: string;
  address: string;
  phone: string;
  email: string;
}

/**
 * Legal e-Arşiv / e-Fatura for HummyTummy's OWN sales (packages, modules,
 * kontör packs, hardware) — the documents `tenant_invoices` only ever rendered
 * as an internal "INV-…" PDF.
 *
 * Issued through HummyTummy's own NES Bilgi account with the same NesAdapter
 * restaurants use. INERT until `NES_PLATFORM_API_KEY` is set: until NES opens
 * the account nothing is sent and rows stay untouched, so the backlog since
 * `PLATFORM_EDOC_FROM` is issued on the first run after the key lands (GİB
 * allows e-Arşiv up to 7 days after the sale; anything older needs the
 * accountant's eye, which the FAILED row + error gives them).
 *
 * Seller identity defaults to the published distance-sales contract (the
 * sole proprietorship trading as HummyTummy); env overrides each field.
 */
@Injectable()
export class PlatformEDocumentService {
  private readonly logger = new Logger(PlatformEDocumentService.name);

  constructor(private readonly prisma: PrismaService) {}

  /** Factory seam for tests. */
  protected createAdapter(): NesAdapter {
    return new NesAdapter();
  }

  seller(): PlatformSeller {
    const e = process.env;
    return {
      name: e.PLATFORM_SELLER_NAME || "Beyza Uçar",
      taxId: e.PLATFORM_SELLER_TAX_ID || "8841014310",
      taxOffice: e.PLATFORM_SELLER_TAX_OFFICE || "Ereğli",
      address:
        e.PLATFORM_SELLER_ADDRESS ||
        "Türbe Mah. 92236 Sk. İnan Apt. No: 14 İç Kapı No: 1 Ereğli / Konya",
      phone: e.PLATFORM_SELLER_PHONE || "+90 850 840 73 03",
      email: e.PLATFORM_SELLER_EMAIL || "admin@hummytummy.com",
    };
  }

  isConfigured(): boolean {
    return !!process.env.NES_PLATFORM_API_KEY;
  }

  @Cron("*/15 * * * *", { name: "platform-edocument" })
  async tick(): Promise<void> {
    if (!this.isConfigured()) return;
    await withAdvisoryLock(
      this.prisma,
      "platform-edocument",
      () => this.runOnce().then(() => undefined),
      this.logger,
    );
  }

  /** One sweep. Returns how many documents were sent. */
  async runOnce(now = new Date()): Promise<number> {
    if (!this.isConfigured()) return 0;
    const from = new Date(process.env.PLATFORM_EDOC_FROM || DEFAULT_FROM);

    // Worker died between claim and outcome: the document may or may not be
    // at NES. Never auto-resend (that could double-invoice); park it for a
    // human to check in the NES portal.
    await this.prisma.tenantInvoice.updateMany({
      where: {
        eDocumentStatus: "SENDING",
        eDocumentClaimedAt: {
          lt: new Date(now.getTime() - STUCK_SENDING_MS),
        },
      },
      data: {
        eDocumentStatus: "UNKNOWN",
        eDocumentError:
          "Gönderim sırasında kesildi — NES portalında belgenin oluşup oluşmadığını kontrol edin.",
      },
    });

    const due = await this.prisma.tenantInvoice.findMany({
      where: {
        status: "PAID",
        totalCents: { gt: 0 },
        kind: { not: "comp" },
        issuedAt: { gte: from },
        eDocumentAttempts: { lt: MAX_ATTEMPTS },
        OR: [{ eDocumentStatus: null }, { eDocumentStatus: "FAILED" }],
      },
      include: { lines: { orderBy: { lineNo: "asc" } } },
      orderBy: { issuedAt: "asc" },
      take: BATCH,
    });

    let sent = 0;
    for (const inv of due) {
      if (await this.issue(inv)) sent++;
    }
    return sent;
  }

  private async issue(inv: any): Promise<boolean> {
    // Claim: only one worker may dispatch a given invoice.
    const claim = await this.prisma.tenantInvoice.updateMany({
      where: {
        id: inv.id,
        OR: [{ eDocumentStatus: null }, { eDocumentStatus: "FAILED" }],
      },
      data: {
        eDocumentStatus: "SENDING",
        eDocumentAttempts: { increment: 1 },
        eDocumentClaimedAt: new Date(),
      },
    });
    if (claim.count === 0) return false;

    try {
      const apiKey = process.env.NES_PLATFORM_API_KEY as string;
      const apiUrl = process.env.NES_PLATFORM_API_URL || "";
      const adapter = this.createAdapter().setApiBase(apiUrl);

      const buyer = await this.buyerFor(inv.tenantId, inv.taxIdSnapshot);
      const registered = isValidTaxId(buyer.taxId)
        ? await adapter.isRegisteredEFaturaUser(apiKey, apiUrl, buyer.taxId!)
        : false;
      let type = resolveEDocumentType({
        taxId: buyer.taxId,
        taxOffice: buyer.taxOffice,
        isRegisteredEFaturaUser: registered,
      });
      // A registered buyer with no tax office on file can't get a valid
      // e-Fatura; e-Arşiv is the lawful fallback rather than no document.
      if (
        type === "EFATURA" &&
        validateBuyerFor(type, {
          taxId: buyer.taxId,
          taxOffice: buyer.taxOffice,
        }).length > 0
      ) {
        type = "EARSIVFATURA";
      }

      const number =
        inv.eDocumentNumber ?? (await this.nextNumber(inv.issuedAt));
      // Persist the number before dispatch so a retry reuses it (NES answers
      // 409 on a number it already holds instead of minting a duplicate).
      await this.prisma.tenantInvoice.update({
        where: { id: inv.id },
        data: { eDocumentNumber: number, eDocumentType: type },
      });

      const data = this.buildInvoiceData(inv, number, type, buyer);
      const { externalId } = await adapter.pushInvoice(apiKey, "", data);

      await this.prisma.tenantInvoice.update({
        where: { id: inv.id },
        data: {
          eDocumentStatus: "SENT",
          eDocumentUuid: externalId,
          eDocumentError: null,
          eDocumentSentAt: new Date(),
        },
      });
      this.logger.log(
        `Platform ${type} ${number} issued for ${inv.invoiceNumber} (NES ${externalId})`,
      );
      return true;
    } catch (err: any) {
      const detail =
        err?.response?.data?.message ??
        err?.response?.data?.errors?.[0]?.description ??
        err?.message ??
        String(err);
      await this.prisma.tenantInvoice.update({
        where: { id: inv.id },
        data: {
          eDocumentStatus: "FAILED",
          eDocumentError: String(detail).slice(0, 1000),
        },
      });
      this.logger.error(
        `Platform e-document failed for ${inv.invoiceNumber}: ${detail}`,
      );
      return false;
    }
  }

  private async buyerFor(tenantId: string, taxIdSnapshot: string | null) {
    const [tenant, acct] = await Promise.all([
      this.prisma.tenant.findUnique({
        where: { id: tenantId },
        select: { name: true, taxId: true, taxOffice: true },
      }),
      this.prisma.accountingSettings.findFirst({
        where: { tenantId, branchId: null },
        select: {
          companyName: true,
          companyTaxId: true,
          companyTaxOffice: true,
        },
      }),
    ]);
    return {
      name: acct?.companyName || tenant?.name || "Nihai Tüketici",
      taxId: taxIdSnapshot || acct?.companyTaxId || tenant?.taxId || undefined,
      taxOffice: acct?.companyTaxOffice || tenant?.taxOffice || undefined,
    };
  }

  /** GİB numbering: 3-letter series + year + 9-digit sequence. */
  async nextNumber(issuedAt: Date): Promise<string> {
    const series = (process.env.PLATFORM_EDOC_SERIES || "HTA")
      .toUpperCase()
      .slice(0, 3);
    const year = issuedAt.getFullYear();
    const prefix = `${series}${year}`;
    const last = await this.prisma.tenantInvoice.findFirst({
      where: { eDocumentNumber: { startsWith: prefix } },
      orderBy: { eDocumentNumber: "desc" },
      select: { eDocumentNumber: true },
    });
    const seq = last?.eDocumentNumber
      ? Number(last.eDocumentNumber.slice(prefix.length)) + 1
      : 1;
    return `${prefix}${String(seq).padStart(9, "0")}`;
  }

  /**
   * Lines are KDV-INCLUSIVE gross amounts; a coupon can make them sum to more
   * than what was charged. Scale the gross lines to the charged goods total,
   * then split each into net + KDV so the parts add up EXACTLY to the
   * invoice's stored subtotal/tax (the remainder lands on the last line).
   */
  buildInvoiceData(
    inv: any,
    number: string,
    type: "EFATURA" | "EARSIVFATURA",
    buyer: { name: string; taxId?: string; taxOffice?: string },
  ): AccountingInvoiceData {
    const s = this.seller();
    const raw: Array<{ name: string; qty: number; gross: number }> =
      inv.lines.map((l: any) => ({
        name: l.name,
        qty: l.qty || 1,
        gross: l.subtotalCents,
      }));
    if (inv.shippingCents > 0) {
      raw.push({ name: "Kargo", qty: 1, gross: inv.shippingCents });
    }
    const rawSum = raw.reduce((a, r) => a + r.gross, 0);
    const target = inv.totalCents;
    let grossLeft = target;
    let netLeft = inv.subtotalCents;
    const items = raw.map((r, i) => {
      const last = i === raw.length - 1;
      const gross = last
        ? grossLeft
        : rawSum > 0
          ? Math.round((r.gross * target) / rawSum)
          : 0;
      grossLeft -= gross;
      const net = last ? netLeft : Math.round((gross * 100) / (100 + KDV_RATE));
      netLeft -= net;
      const tax = gross - net;
      return {
        description: r.name,
        quantity: r.qty,
        unitPrice: Number((net / 100 / r.qty).toFixed(2)),
        taxRate: KDV_RATE,
        lineSubtotal: net / 100,
        lineTax: tax / 100,
      };
    });

    return {
      invoiceNumber: number,
      issueDate: istanbulDateTime(new Date(inv.issuedAt)).date,
      issueTime: istanbulDateTime(new Date(inv.issuedAt)).time,
      customerName: buyer.name,
      customerTaxId: buyer.taxId,
      customerTaxOffice: buyer.taxOffice,
      eDocumentType: type,
      sellerName: s.name,
      sellerTaxId: s.taxId,
      sellerTaxOffice: s.taxOffice,
      sellerAddress: s.address,
      sellerPhone: s.phone,
      sellerEmail: s.email,
      currency: inv.currency || "TRY",
      items,
      paymentMethod: "KREDIKARTI/BANKAKARTI",
      totalAmount: target / 100,
      notes: `HummyTummy sipariş no: ${inv.invoiceNumber}`,
    };
  }
}
