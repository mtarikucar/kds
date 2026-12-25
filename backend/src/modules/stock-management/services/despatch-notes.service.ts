import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../../prisma/prisma.service";
import { BranchScope } from "../../../common/scoping/branch-scope";
import { integratorMessage } from "../../accounting/adapters/integrator-message";
import { STUCK_SYNCING_THRESHOLD_MS } from "../../accounting/constants/accounting.enum";
import { isValidTaxId } from "../../accounting/e-document-routing";
import {
  istanbulDateTime,
  toGibInvoiceId,
} from "../../accounting/providers/ubl-tr-builder";
import { generateTransferDespatchXml } from "../../accounting/providers/ubl-tr-despatch-builder";
import { AccountingSettingsService } from "../../accounting/services/accounting-settings.service";
import { AccountingSyncService } from "../../accounting/services/accounting-sync.service";
import { SendDespatchNoteDto } from "../dto/despatch-note.dto";

/** Turkish postal codes start with the province code (01-81). */
const POSTAL_CODE = /^(0[1-9]|[1-7]\d|8[01])\d{3}$/;

/**
 * e-İrsaliye for goods moving to another branch. The law wants it before the
 * goods leave, so it can be sent as soon as the transfer exists.
 */
@Injectable()
export class DespatchNotesService {
  private readonly logger = new Logger(DespatchNotesService.name);

  constructor(
    private prisma: PrismaService,
    private accounting: AccountingSyncService,
    private accountingSettings: AccountingSettingsService,
  ) {}

  async send(scope: BranchScope, transferId: string, dto: SendDespatchNoteDto) {
    const { tenantId } = scope;
    const transfer = await this.prisma.stockTransfer.findFirst({
      // The branch the goods leave is the one that sends it.
      where: { id: transferId, tenantId, fromBranchId: scope.branchId },
      include: { items: true },
    });
    if (!transfer || transfer.status === "CANCELLED") {
      throw new NotFoundException("Transfer not found or cancelled");
    }
    const [branch, stock, company, can] = await Promise.all([
      this.prisma.branch.findFirstOrThrow({
        where: { id: transfer.toBranchId, tenantId },
        select: { name: true, address: true },
      }),
      this.prisma.stockItem.findMany({
        where: {
          id: { in: transfer.items.map((i) => i.sourceStockItemId) },
          tenantId,
        },
        select: { id: true, name: true, unit: true, costPerUnit: true },
      }),
      this.accountingSettings.findByTenant(tenantId),
      this.accounting.eDocumentCapabilities(tenantId),
    ]);
    const refuse = (code: string, message: string) => {
      throw new BadRequestException({ code, message });
    };
    if (!can.despatch) {
      refuse(
        "E_DOCUMENT_PROVIDER_REQUIRED",
        "Connect a NES or Nilvera account in the accounting settings first",
      );
    }
    if (!company.companyName || !isValidTaxId(company.companyTaxId)) {
      refuse("COMPANY_DETAILS_MISSING", "Company name and tax number needed");
    }
    const address = (branch.address ?? {}) as Record<string, unknown>;
    const part = (key: string) =>
      typeof address[key] === "string" ? (address[key] as string).trim() : "";
    if (
      !part("district") ||
      !part("city") ||
      !POSTAL_CODE.test(part("postalCode"))
    ) {
      refuse(
        "BRANCH_ADDRESS_MISSING",
        "The receiving branch needs a district, city and postal code",
      );
    }

    const lines = transfer.items.map((i) => {
      const item = stock.find((s) => s.id === i.sourceStockItemId);
      return {
        name: item?.name ?? "-",
        unit: item?.unit ?? "PCS",
        quantity: i.quantity,
        value: i.quantity.mul(i.unitCost ?? item?.costPerUnit ?? 0),
      };
    });
    const now = new Date();
    // It can't have left before its document was written.
    const wanted = dto.despatchAt ? new Date(dto.despatchAt) : now;
    const despatchAt = wanted > now ? wanted : now;

    const note = await this.claim(scope, transferId, now, {
      despatchAt,
      plate: dto.plate,
      driverName: dto.driverNationalId
        ? `${dto.driverFirstName} ${dto.driverLastName}`
        : null,
      carrierName: dto.carrierTaxId ? (dto.carrierName ?? null) : null,
    });

    const issued = istanbulDateTime(now);
    const leaves = istanbulDateTime(despatchAt);
    let outcome: Prisma.DespatchNoteUpdateManyMutationInput;
    try {
      const xml = generateTransferDespatchXml({
        uuid: note.id,
        documentNumber: note.documentNumber,
        issueDate: issued.date,
        issueTime: issued.time,
        despatchDate: leaves.date,
        despatchTime: leaves.time,
        company: {
          name: company.companyName!,
          taxId: company.companyTaxId!,
          taxOffice: company.companyTaxOffice ?? undefined,
          address: company.companyAddress ?? undefined,
          phone: company.companyPhone ?? undefined,
          email: company.companyEmail ?? undefined,
        },
        deliverTo: {
          street: part("line1") || undefined,
          district: part("district"),
          city: part("city"),
          postalCode: part("postalCode"),
        },
        plate: dto.plate,
        driver: dto.driverNationalId
          ? {
              firstName: dto.driverFirstName!,
              lastName: dto.driverLastName!,
              nationalId: dto.driverNationalId,
            }
          : undefined,
        carrier: dto.carrierTaxId
          ? { name: dto.carrierName!, taxId: dto.carrierTaxId }
          : undefined,
        note: `${transfer.transferNumber} ${branch.name}`,
        goodsValue: lines
          .reduce((s, l) => s.add(l.value), new Prisma.Decimal(0))
          .toFixed(2),
        lines: lines.map((l) => ({ ...l, quantity: l.quantity.toString() })),
      });
      const sent = await this.accounting.pushDespatch(tenantId, {
        xml,
        documentNumber: note.documentNumber,
        taxId: company.companyTaxId!,
      });
      outcome = {
        externalId: sent.externalId,
        externalProvider: sent.provider,
        externalStatus: "SYNCED",
      };
    } catch (err) {
      const reason = integratorMessage(err);
      this.logger.warn(
        `Despatch note ${note.documentNumber} refused: ${reason}`,
      );
      outcome = { externalStatus: "FAILED", syncError: reason };
    }
    await this.prisma.despatchNote.updateMany({
      where: { id: note.id, tenantId },
      data: outcome,
    });
    return this.prisma.despatchNote.findFirstOrThrow({
      where: { id: note.id, tenantId },
    });
  }

  /**
   * The transfer's one note, marked as being sent. A retry keeps number and
   * UUID, so the integrator would refuse a second copy.
   */
  private async claim(
    scope: BranchScope,
    transferId: string,
    now: Date,
    data: {
      despatchAt: Date;
      plate: string;
      driverName: string | null;
      carrierName: string | null;
    },
  ) {
    const { tenantId } = scope;
    const busy = () =>
      new ConflictException({
        code: "DESPATCH_ALREADY_SENT",
        message: "This transfer's despatch note is sent or being sent",
      });
    try {
      return await this.prisma.$transaction(async (tx) => {
        const existing = await tx.despatchNote.findFirst({
          where: { transferId, tenantId },
        });
        if (existing) {
          const claim = await tx.despatchNote.updateMany({
            where: {
              id: existing.id,
              tenantId,
              externalId: null,
              OR: [
                { externalStatus: "FAILED" },
                {
                  externalStatus: "SYNCING",
                  updatedAt: {
                    lt: new Date(now.getTime() - STUCK_SYNCING_THRESHOLD_MS),
                  },
                },
              ],
            },
            data: { ...data, externalStatus: "SYNCING", syncError: null },
          });
          if (claim.count === 0) throw busy();
          return existing;
        }
        const next = await tx.accountingSettings.updateManyAndReturn({
          where: { tenantId, branchId: null },
          data: { nextDespatchNumber: { increment: 1 } },
          select: { nextDespatchNumber: true },
        });
        const sequence = next[0].nextDespatchNumber - 1;
        return tx.despatchNote.create({
          data: {
            ...data,
            tenantId,
            transferId,
            documentNumber: toGibInvoiceId(
              `IRS-${sequence}`,
              istanbulDateTime(now).date,
            ),
            externalStatus: "SYNCING",
            createdById: scope.userId,
          },
        });
      });
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === "P2002"
      ) {
        throw busy();
      }
      throw err;
    }
  }
}
