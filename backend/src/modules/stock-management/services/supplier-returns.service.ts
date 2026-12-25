import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../../prisma/prisma.service";
import { BranchScope, branchScope } from "../../../common/scoping/branch-scope";
import { integratorMessage } from "../../accounting/adapters/integrator-message";
import { STUCK_SYNCING_THRESHOLD_MS } from "../../accounting/constants/accounting.enum";
import { isValidTaxId } from "../../accounting/e-document-routing";
import {
  gibUnitCode,
  isGibInvoiceId,
  istanbulDateTime,
} from "../../accounting/providers/ubl-tr-builder";
import { AccountingSettingsService } from "../../accounting/services/accounting-settings.service";
import { AccountingSyncService } from "../../accounting/services/accounting-sync.service";
import { BillReturnDto } from "../dto/bill-return.dto";
import { putBackReturned, takeOutReturned } from "./supplier-return-stock";

const D = (v: Prisma.Decimal | number) => new Prisma.Decimal(v);
const withItems = { items: true } as const;

/**
 * Goods of a vendor bill sent back to the supplier: they leave the stock, the
 * bill owes less, and the return can be issued as an IADE e-document.
 */
@Injectable()
export class SupplierReturnsService {
  private readonly logger = new Logger(SupplierReturnsService.name);

  constructor(
    private prisma: PrismaService,
    private accounting: AccountingSyncService,
    private accountingSettings: AccountingSettingsService,
  ) {}

  list(scope: BranchScope, billId: string) {
    return this.prisma.supplierReturn.findMany({
      where: { purchaseInvoiceId: billId, ...branchScope(scope) },
      include: withItems,
      orderBy: { createdAt: "asc" },
    });
  }

  async create(scope: BranchScope, billId: string, dto: BillReturnDto) {
    const byKey = () =>
      dto.idempotencyKey
        ? this.prisma.supplierReturn.findFirst({
            where: {
              idempotencyKey: dto.idempotencyKey,
              purchaseInvoiceId: billId,
              ...branchScope(scope),
            },
            include: withItems,
          })
        : null;
    const done = await byKey();
    if (done) return done;

    try {
      return await this.prisma.$transaction(
        (tx) => this.record(tx, scope, billId, dto),
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (err) {
      // The same request arrived twice at once: the other one was recorded.
      const twin =
        err instanceof Prisma.PrismaClientKnownRequestError &&
        ["P2002", "P2034"].includes(err.code) &&
        (await byKey());
      if (twin) return twin;
      throw err;
    }
  }

  private async record(
    tx: Prisma.TransactionClient,
    scope: BranchScope,
    billId: string,
    dto: BillReturnDto,
  ) {
    const bill = await tx.purchaseInvoice.findFirst({
      where: { id: billId, ...branchScope(scope) },
    });
    if (!bill) throw new NotFoundException("Invoice not found");

    const stock = await tx.stockItem.findMany({
      where: {
        id: { in: dto.items.map((i) => i.stockItemId) },
        ...branchScope(scope),
      },
      select: { id: true, name: true, unit: true },
    });
    const items = dto.items.map((i) => {
      const item = stock.find((s) => s.id === i.stockItemId);
      if (!item) throw new BadRequestException("Stock item not found");
      const subtotal = D(i.quantity).mul(i.unitPrice).toDecimalPlaces(2);
      return {
        stockItemId: item.id,
        description: item.name,
        quantity: D(i.quantity),
        unit: item.unit,
        unitPrice: D(i.unitPrice),
        taxRate: i.taxRate,
        subtotal,
        taxAmount: subtotal.mul(i.taxRate).div(100).toDecimalPlaces(2),
      };
    });
    const subtotal = items.reduce((s, i) => s.add(i.subtotal), D(0));
    const taxAmount = items.reduce((s, i) => s.add(i.taxAmount), D(0));
    const total = subtotal.add(taxAmount);
    const returned = D(bill.returnedAmount).add(total);
    if (total.lte(0) || returned.gt(bill.total)) {
      throw new BadRequestException({
        code: "RETURN_EXCEEDS_BILL",
        message: "The return must be worth something and at most the bill",
      });
    }

    const claim = await tx.purchaseInvoice.updateMany({
      where: {
        id: billId,
        ...branchScope(scope),
        paidAmount: bill.paidAmount,
        returnedAmount: bill.returnedAmount,
      },
      data: {
        returnedAmount: returned,
        ...(bill.status === "APPROVED" &&
        returned.add(bill.paidAmount).gte(bill.total)
          ? { status: "PAID" }
          : {}),
      },
    });
    if (claim.count === 0) {
      throw new ConflictException("Invoice changed meanwhile, try again");
    }

    const created = await tx.supplierReturn.create({
      data: {
        tenantId: scope.tenantId,
        branchId: scope.branchId,
        supplierId: bill.supplierId,
        purchaseInvoiceId: billId,
        subtotal,
        taxAmount,
        total,
        reason: dto.reason ?? null,
        idempotencyKey: dto.idempotencyKey ?? null,
        createdById: scope.userId,
        items: { create: items },
      },
      include: withItems,
    });
    for (const i of items) {
      await takeOutReturned(tx, scope, {
        stockItemId: i.stockItemId,
        quantity: i.quantity,
        unitCost: i.unitPrice,
        notes: dto.reason || bill.invoiceNumber,
        referenceType: "SUPPLIER_RETURN",
        referenceId: created.id,
      });
    }
    return created;
  }

  /** Take back a return entered by mistake, unless its document went out. */
  async void(scope: BranchScope, billId: string, returnId: string) {
    return this.prisma.$transaction(
      async (tx) => {
        const claim = await tx.supplierReturn.updateMany({
          where: {
            id: returnId,
            purchaseInvoiceId: billId,
            ...branchScope(scope),
            voidedAt: null,
            externalId: null,
            OR: [{ externalStatus: null }, { externalStatus: "FAILED" }],
          },
          data: { voidedAt: new Date(), voidedById: scope.userId },
        });
        if (claim.count === 0) {
          throw new ConflictException({
            code: "RETURN_NOT_VOIDABLE",
            message: "Return not found, already voided, or already invoiced",
          });
        }
        const ret = await tx.supplierReturn.findUniqueOrThrow({
          where: { id: returnId },
          include: withItems,
        });
        const bill = await tx.purchaseInvoice.findFirstOrThrow({
          where: { id: billId, ...branchScope(scope) },
        });
        const returned = D(bill.returnedAmount).sub(ret.total);
        await tx.purchaseInvoice.updateMany({
          where: { id: billId, ...branchScope(scope) },
          data: {
            returnedAmount: returned,
            ...(bill.status === "PAID" &&
            returned.add(bill.paidAmount).lt(bill.total)
              ? { status: "APPROVED" }
              : {}),
          },
        });
        for (const i of ret.items) {
          await putBackReturned(tx, scope, {
            stockItemId: i.stockItemId,
            quantity: i.quantity,
            unitCost: i.unitPrice,
            notes: bill.invoiceNumber,
            referenceType: "SUPPLIER_RETURN",
            referenceId: ret.id,
          });
        }
        return ret;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }

  /**
   * Issue the return as an IADE invoice (e-Fatura when the supplier is a
   * registered user, e-Arşiv otherwise). A refusal is kept on the row, so the
   * same document can be sent again once the cause is fixed.
   */
  async send(scope: BranchScope, billId: string, returnId: string) {
    const { tenantId } = scope;
    const ret = await this.prisma.supplierReturn.findFirst({
      where: {
        id: returnId,
        purchaseInvoiceId: billId,
        ...branchScope(scope),
        voidedAt: null,
      },
      include: withItems,
    });
    if (!ret) throw new NotFoundException("Return not found");
    if (ret.externalId) return ret;

    const [bill, supplier, company, can] = await Promise.all([
      this.prisma.purchaseInvoice.findFirstOrThrow({
        where: { id: billId, ...branchScope(scope) },
      }),
      this.prisma.supplier.findFirstOrThrow({
        where: { id: ret.supplierId, tenantId },
      }),
      this.accountingSettings.findByTenant(tenantId),
      this.accounting.eDocumentCapabilities(tenantId),
    ]);
    const refuse = (code: string, message: string) => {
      throw new BadRequestException({ code, message });
    };
    if (!can.returnInvoice) {
      refuse(
        "RETURN_PROVIDER_REQUIRED",
        "Connect an integrator that can send return invoices first",
      );
    }
    if (!company.companyName || !isValidTaxId(company.companyTaxId)) {
      refuse("COMPANY_DETAILS_MISSING", "Company name and tax number needed");
    }
    if (!isValidTaxId(supplier.taxId)) {
      refuse("SUPPLIER_TAX_ID_MISSING", "The supplier has no tax number");
    }
    const billNumber = bill.invoiceNumber.trim().toUpperCase();
    if (!isGibInvoiceId(billNumber)) {
      refuse(
        "BILL_NUMBER_NOT_OFFICIAL",
        "The bill's number is not a 16-character e-document number",
      );
    }

    // One sender at a time. A row left SYNCING by a crash is picked up again
    // later; the document keeps its number and UUID, so the integrator would
    // refuse a second copy.
    const documentNumber = await this.prisma.$transaction(async (tx) => {
      const claim = await tx.supplierReturn.updateMany({
        where: {
          id: returnId,
          tenantId,
          voidedAt: null,
          externalId: null,
          OR: [
            { externalStatus: null },
            { externalStatus: "FAILED" },
            {
              externalStatus: "SYNCING",
              updatedAt: {
                lt: new Date(Date.now() - STUCK_SYNCING_THRESHOLD_MS),
              },
            },
          ],
        },
        data: { externalStatus: "SYNCING", syncError: null },
      });
      if (claim.count === 0) {
        throw new ConflictException({
          code: "ALREADY_SENDING",
          message: "This document is being sent",
        });
      }
      if (ret.documentNumber) return ret.documentNumber;
      const number = await this.accountingSettings.getNextInvoiceNumber(
        tenantId,
        tx,
      );
      await tx.supplierReturn.updateMany({
        where: { id: returnId, tenantId },
        data: { documentNumber: number },
      });
      return number;
    });

    const now = istanbulDateTime(new Date());
    let outcome: Prisma.SupplierReturnUpdateManyMutationInput;
    try {
      const sent = await this.accounting.pushReturnInvoice(tenantId, {
        uuid: ret.id,
        invoiceNumber: documentNumber,
        issueDate: now.date,
        issueTime: now.time,
        returnOf: {
          invoiceNumber: billNumber,
          issueDate: istanbulDateTime(bill.invoiceDate).date,
        },
        customerName: supplier.name,
        customerTaxId: supplier.taxId ?? undefined,
        customerTaxOffice: supplier.taxOffice ?? undefined,
        customerAddress: supplier.address ?? undefined,
        sellerName: company.companyName ?? undefined,
        sellerTaxId: company.companyTaxId ?? undefined,
        sellerTaxOffice: company.companyTaxOffice ?? undefined,
        sellerAddress: company.companyAddress ?? undefined,
        sellerPhone: company.companyPhone ?? undefined,
        sellerEmail: company.companyEmail ?? undefined,
        currency: "TRY",
        totalAmount: Number(ret.total),
        notes: ret.reason ?? undefined,
        items: ret.items.map((i) => ({
          description: i.description,
          quantity: Number(i.quantity),
          unitCode: gibUnitCode(i.unit),
          unitPrice: Number(i.unitPrice),
          taxRate: i.taxRate,
          lineSubtotal: Number(i.subtotal),
          lineTax: Number(i.taxAmount),
        })),
      });
      outcome = {
        externalId: sent.externalId,
        externalProvider: sent.provider,
        eDocumentType: sent.eDocumentType,
        externalStatus: "SYNCED",
      };
    } catch (err) {
      const reason = integratorMessage(err);
      this.logger.warn(`Return invoice ${documentNumber} refused: ${reason}`);
      outcome = { externalStatus: "FAILED", syncError: reason };
    }
    await this.prisma.supplierReturn.updateMany({
      where: { id: returnId, tenantId },
      data: outcome,
    });
    return this.prisma.supplierReturn.findFirstOrThrow({
      where: { id: returnId, tenantId },
      include: withItems,
    });
  }
}
