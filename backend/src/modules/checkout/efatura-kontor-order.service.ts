import { Injectable, Logger, OnModuleInit } from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";
import { EmailService } from "../../common/services/email.service";
import { DomainEventBus } from "../outbox/domain-event-bus.service";
import { EventTypes } from "../outbox/event-types";

/** Catalog codes of the NES e-Fatura kontör packs → units in the pack. */
export const EFATURA_KONTOR_PACKS: Readonly<Record<string, number>> = {
  efatura_kontor_100: 100,
  efatura_kontor_500: 500,
  efatura_kontor_1000: 1000,
  efatura_kontor_5000: 5000,
};

/**
 * NES e-Fatura kontör packs are fulfilled by hand: HummyTummy is a NES Bilgi
 * "Sabit Paket" partner, the units live on the restaurant's NES account, and
 * NES invoices us per sale. When a pack is paid for, email ops everything they
 * need to load it at NES (business, tax id, contact, pack size, payment ref).
 *
 * Per the DomainEventBus contract a throw here is only logged, never retried
 * into a second provisioning; at-least-once delivery may in rare cases send
 * the same email twice, which is harmless for an ops notice.
 */
@Injectable()
export class EfaturaKontorOrderService implements OnModuleInit {
  private readonly logger = new Logger(EfaturaKontorOrderService.name);

  constructor(
    private readonly bus: DomainEventBus,
    private readonly prisma: PrismaService,
    private readonly email: EmailService,
  ) {}

  onModuleInit(): void {
    this.bus.on(EventTypes.AddOnPurchased, async (event) => {
      const payload = event.payload as {
        tenantId?: string;
        addOnId?: string;
        addOnCode?: string;
        quantity?: number;
      };
      if (!payload?.addOnCode || !(payload.addOnCode in EFATURA_KONTOR_PACKS))
        return;
      try {
        await this.notifyOps(payload as Required<typeof payload>);
      } catch (err) {
        this.logger.error(
          `e-Fatura kontör order email failed tenant=${payload.tenantId} code=${payload.addOnCode}: ${(err as Error).message}`,
        );
      }
    });
  }

  async notifyOps(payload: {
    tenantId: string;
    addOnId: string;
    addOnCode: string;
    quantity: number;
  }): Promise<boolean> {
    const units = EFATURA_KONTOR_PACKS[payload.addOnCode];
    const [tenant, settings, row] = await Promise.all([
      this.prisma.tenant.findUnique({
        where: { id: payload.tenantId },
        select: {
          name: true,
          subdomain: true,
          users: {
            where: { role: "ADMIN", status: "ACTIVE" },
            select: {
              email: true,
              firstName: true,
              lastName: true,
              phone: true,
            },
            orderBy: { createdAt: "asc" },
            take: 1,
          },
        },
      }),
      this.prisma.accountingSettings.findFirst({
        where: { tenantId: payload.tenantId, branchId: null },
        select: {
          companyName: true,
          companyTaxId: true,
          companyTaxOffice: true,
          provider: true,
        },
      }),
      this.prisma.tenantAddOn.findFirst({
        where: { id: payload.addOnId, tenantId: payload.tenantId },
        select: { paymentRef: true, chargedCents: true, activatedAt: true },
      }),
    ]);
    if (!tenant) {
      this.logger.warn(`Tenant ${payload.tenantId} not found for kontör order`);
      return false;
    }
    const admin = tenant.users[0];
    const qty = payload.quantity || 1;
    const sent = await this.email.sendEmail({
      // admin@ is the mailbox the business reads and uses for NES (owner
      // rule, 19 Dec 2026); not ADMIN_EMAIL, which other notices still use.
      to: process.env.EFATURA_ORDER_EMAIL || "admin@hummytummy.com",
      subject: `NES kontör siparişi: ${tenant.name} — ${units * qty} kontör`,
      template: "efatura-kontor-order",
      context: {
        restaurantName: tenant.name,
        subdomain: tenant.subdomain,
        companyName: settings?.companyName || "—",
        taxId: settings?.companyTaxId || "— (muhasebe ayarlarında girilmemiş)",
        taxOffice: settings?.companyTaxOffice || "—",
        provider: settings?.provider || "NONE",
        contactName: admin
          ? `${admin.firstName ?? ""} ${admin.lastName ?? ""}`.trim()
          : "—",
        email: admin?.email || "—",
        phone: admin?.phone || "—",
        units: units * qty,
        packCode: payload.addOnCode,
        charged:
          row?.chargedCents != null
            ? `${(row.chargedCents / 100).toFixed(2)} TL (KDV dahil)`
            : "—",
        paymentRef: row?.paymentRef || "—",
        purchasedAt: (row?.activatedAt ?? new Date()).toISOString(),
      },
    });
    this.logger.log(
      `e-Fatura kontör order email ${sent ? "sent" : "NOT sent"} tenant=${payload.tenantId} units=${units * qty}`,
    );
    return sent;
  }
}
