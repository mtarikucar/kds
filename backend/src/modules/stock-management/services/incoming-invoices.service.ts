import {
  BadRequestException,
  ConflictException,
  Injectable,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../../prisma/prisma.service";
import { BranchScope } from "../../../common/scoping/branch-scope";
import { istanbulDateTime } from "../../accounting/providers/ubl-tr-builder";
import { ParsedInvoice } from "../../accounting/providers/ubl-tr-invoice-parser";
import { AccountingSyncService } from "../../accounting/services/accounting-sync.service";

/** Why an e-Fatura from the inbox can't become a vendor bill. */
const blockedBy = (i: { type: string; currency: string }) =>
  // A customer's return to us, not something we bought.
  i.type.endsWith("IADE")
    ? "CUSTOMER_RETURN"
    : // Bills carry no currency; booking euros as lira would be wrong.
      i.currency !== "TRY"
      ? "FOREIGN_CURRENCY"
      : null;

/**
 * e-Faturas suppliers sent to the restaurant, read from the integrator's inbox
 * and turned into vendor bills.
 */
@Injectable()
export class IncomingInvoicesService {
  constructor(
    private prisma: PrismaService,
    private accounting: AccountingSyncService,
  ) {}

  async list(scope: BranchScope, days: number) {
    const now = Date.now();
    const inbox = await this.accounting.listIncomingInvoices(scope.tenantId, {
      from: istanbulDateTime(new Date(now - days * 86_400_000)).date,
      to: istanbulDateTime(new Date(now)).date,
    });
    const known = await this.prisma.purchaseInvoice.findMany({
      where: {
        tenantId: scope.tenantId,
        externalUuid: { in: inbox.invoices.map((i) => i.uuid) },
      },
      select: { externalUuid: true },
    });
    const imported = new Set(known.map((k) => k.externalUuid));
    return {
      ...inbox,
      invoices: inbox.invoices.map((i) => ({
        ...i,
        imported: imported.has(i.uuid),
        blockedBy: blockedBy(i),
      })),
    };
  }

  /** The invoice itself, to look at before taking it in. */
  async read(scope: BranchScope, uuid: string) {
    const { invoice } = await this.accounting.readIncomingInvoice(
      scope.tenantId,
      uuid,
    );
    return invoice;
  }

  /** Take one e-Fatura in as a vendor bill. The same one is never taken twice. */
  async import(scope: BranchScope, uuid: string) {
    const { tenantId } = scope;
    const existing = () =>
      this.prisma.purchaseInvoice.findFirst({
        where: { tenantId, externalUuid: uuid },
      });
    const known = await existing();
    if (known) return known;

    const { invoice, provider } = await this.accounting.readIncomingInvoice(
      tenantId,
      uuid,
    );
    const blocked = blockedBy(invoice);
    if (blocked) {
      throw new BadRequestException({
        code: blocked,
        message: "This invoice can't be taken in as a vendor bill",
      });
    }
    try {
      return await this.prisma.$transaction((tx) =>
        this.book(tx, scope, uuid, provider, invoice),
      );
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === "P2002"
      ) {
        const twin = await existing();
        if (twin) return twin;
      }
      throw err;
    }
  }

  private async book(
    tx: Prisma.TransactionClient,
    scope: BranchScope,
    uuid: string,
    provider: string,
    invoice: ParsedInvoice,
  ) {
    const { tenantId } = scope;
    const supplierId = await this.supplierOf(tx, tenantId, invoice.seller);
    const source = { externalUuid: uuid, externalProvider: provider };

    // Somebody may have typed it in from the paper copy already.
    const typed = await tx.purchaseInvoice.findFirst({
      where: { tenantId, supplierId, invoiceNumber: invoice.invoiceNumber },
    });
    if (typed) {
      // This very e-Fatura, taken in by a second tap a moment ago.
      if (typed.externalUuid === uuid) return typed;
      if (typed.externalUuid || !typed.total.equals(invoice.total)) {
        throw new ConflictException({
          code: "BILL_ALREADY_ENTERED",
          message:
            "A bill with this number but a different total was already entered for this supplier",
        });
      }
      return tx.purchaseInvoice.update({
        where: { id: typed.id },
        data: source,
      });
    }

    return tx.purchaseInvoice.create({
      data: {
        ...source,
        tenantId,
        branchId: scope.branchId,
        supplierId,
        invoiceNumber: invoice.invoiceNumber,
        invoiceDate: new Date(invoice.issueDate),
        subtotal: invoice.subtotal,
        taxAmount: invoice.taxAmount,
        total: invoice.total,
        createdById: scope.userId,
      },
    });
  }

  /** The supplier with this tax number, completed or created from the invoice. */
  private async supplierOf(
    tx: Prisma.TransactionClient,
    tenantId: string,
    seller: ParsedInvoice["seller"],
  ): Promise<string> {
    if (!seller.taxId) {
      throw new BadRequestException({
        code: "INVOICE_UNREADABLE",
        message: "The invoice names no supplier tax number",
      });
    }
    const byTaxId = await tx.supplier.findFirst({
      where: { tenantId, taxId: seller.taxId },
      orderBy: { createdAt: "asc" },
      select: { id: true },
    });
    if (byTaxId) return byTaxId.id;

    const details = {
      taxId: seller.taxId,
      taxOffice: seller.taxOffice ?? null,
    };
    const byName = await tx.supplier.findFirst({
      where: {
        tenantId,
        taxId: null,
        name: { equals: seller.name, mode: "insensitive" },
      },
      select: { id: true, address: true },
    });
    if (byName) {
      await tx.supplier.update({
        where: { id: byName.id },
        data: {
          ...details,
          address: byName.address || (seller.address ?? null),
        },
      });
      return byName.id;
    }
    const created = await tx.supplier.create({
      data: {
        ...details,
        tenantId,
        name: seller.name || seller.taxId,
        address: seller.address ?? null,
        phone: seller.phone ?? null,
        email: seller.email ?? null,
      },
      select: { id: true },
    });
    return created.id;
  }
}
