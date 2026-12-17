import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import * as bcrypt from "bcryptjs";
import { PrismaService } from "../../prisma/prisma.service";
import { EmailService } from "../../common/services/email.service";

export const ANONYMIZED_NAME = "Silinmiş müşteri";
/** Upper bound for one business export, so one request can't pin the API. */
const EXPORT_ORDER_LIMIT = 20_000;

/**
 * KVKK (Türkiye's data protection law) tools:
 *  - a guest's data: export (bilgi talebi) and anonymize (silme talebi),
 *    keeping orders and money records for tax law but without the person;
 *  - the business's own data: full JSON export and an account-closure
 *    request that reaches HummyTummy by email.
 */
@Injectable()
export class PrivacyService {
  private readonly logger = new Logger(PrivacyService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly email?: EmailService,
  ) {}

  private async customerOr404(tenantId: string, customerId: string) {
    const c = await this.prisma.customer.findFirst({
      where: { id: customerId, tenantId },
    });
    if (!c) throw new NotFoundException("Customer not found");
    return c;
  }

  async exportCustomer(tenantId: string, customerId: string) {
    const customer = await this.customerOr404(tenantId, customerId);
    const contact = [
      customer.phone ? { customerPhone: customer.phone } : null,
      customer.email ? { customerEmail: customer.email } : null,
    ].filter(Boolean) as Prisma.ReservationWhereInput[];
    const [orders, loyalty, account, reservations] = await Promise.all([
      this.prisma.order.findMany({
        where: { tenantId, customerId },
        orderBy: { createdAt: "asc" },
        select: {
          orderNumber: true,
          createdAt: true,
          type: true,
          status: true,
          finalAmount: true,
          customerName: true,
          customerPhone: true,
          deliveryAddress: true,
          orderItems: {
            select: {
              quantity: true,
              subtotal: true,
              product: { select: { name: true } },
            },
          },
        },
      }),
      this.prisma.loyaltyTransaction.findMany({
        where: { customerId },
        orderBy: { createdAt: "asc" },
      }),
      this.prisma.customerAccountEntry.findMany({
        where: { tenantId, customerId },
        orderBy: { createdAt: "asc" },
      }),
      contact.length
        ? this.prisma.reservation.findMany({
            where: { tenantId, OR: contact },
            orderBy: { date: "asc" },
            select: {
              reservationNumber: true,
              date: true,
              guestCount: true,
              status: true,
              customerName: true,
              customerPhone: true,
              customerEmail: true,
            },
          })
        : [],
    ]);
    return {
      exportedAt: new Date().toISOString(),
      customer,
      orders,
      loyaltyTransactions: loyalty,
      accountEntries: account,
      reservations,
    };
  }

  /**
   * Silme talebi. Personal fields go; the orders, payments and point
   * history stay (they are the business's tax records) but no longer
   * point to a person. Refused while the guest owes on veresiye, because
   * the debt would become uncollectable without anyone noticing.
   */
  async anonymizeCustomer(tenantId: string, customerId: string) {
    const c = await this.customerOr404(tenantId, customerId);
    if (new Prisma.Decimal(c.accountBalance).gt(0)) {
      throw new BadRequestException(
        "Müşterinin açık hesap (veresiye) borcu var. Önce hesabı kapatın.",
      );
    }
    const contact = [
      c.phone ? { customerPhone: c.phone } : null,
      c.email ? { customerEmail: c.email } : null,
    ].filter(Boolean) as Prisma.ReservationWhereInput[];

    await this.prisma.$transaction([
      this.prisma.customer.update({
        where: { id: c.id },
        data: {
          name: ANONYMIZED_NAME,
          email: null,
          phone: null,
          phoneVerified: false,
          address: null,
          notes: null,
          birthday: null,
          preferences: Prisma.DbNull,
          tags: [],
          referralCode: null,
          loyaltyPoints: 0,
        },
      }),
      this.prisma.order.updateMany({
        where: { tenantId, customerId: c.id },
        data: {
          customerName: null,
          customerPhone: null,
          deliveryAddress: null,
        },
      }),
      this.prisma.customerSession.deleteMany({
        where: { customerId: c.id },
      }),
      ...(contact.length
        ? [
            this.prisma.reservation.updateMany({
              where: { tenantId, OR: contact },
              data: {
                customerName: ANONYMIZED_NAME,
                customerPhone: null,
                customerEmail: null,
              },
            }),
          ]
        : []),
    ]);
    return { id: c.id, anonymized: true };
  }

  /** Everything the business keeps in HummyTummy, as one JSON file. */
  async exportBusiness(tenantId: string) {
    const [
      tenant,
      users,
      branches,
      categories,
      products,
      customers,
      orders,
      reservations,
      expenses,
    ] = await Promise.all([
      this.prisma.tenant.findUnique({
        where: { id: tenantId },
        select: {
          id: true,
          name: true,
          subdomain: true,
          currency: true,
          createdAt: true,
        },
      }),
      this.prisma.user.findMany({
        where: { tenantId },
        select: {
          firstName: true,
          lastName: true,
          email: true,
          phone: true,
          role: true,
          status: true,
          createdAt: true,
          lastLogin: true,
        },
      }),
      this.prisma.branch.findMany({ where: { tenantId } }),
      this.prisma.category.findMany({ where: { tenantId } }),
      this.prisma.product.findMany({ where: { tenantId } }),
      this.prisma.customer.findMany({ where: { tenantId } }),
      this.prisma.order.findMany({
        where: { tenantId },
        orderBy: { createdAt: "desc" },
        take: EXPORT_ORDER_LIMIT,
        include: {
          orderItems: {
            select: {
              productId: true,
              quantity: true,
              unitPrice: true,
              subtotal: true,
              notes: true,
            },
          },
          payments: {
            select: {
              amount: true,
              method: true,
              status: true,
              createdAt: true,
            },
          },
        },
      }),
      this.prisma.reservation.findMany({ where: { tenantId } }),
      this.prisma.expense.findMany({ where: { tenantId } }),
    ]);
    if (!tenant) throw new NotFoundException("Tenant not found");
    return {
      exportedAt: new Date().toISOString(),
      note:
        orders.length === EXPORT_ORDER_LIMIT
          ? `En son ${EXPORT_ORDER_LIMIT} sipariş dahil; daha eskileri için contact@hummytummy.com`
          : undefined,
      tenant,
      users,
      branches,
      categories,
      products,
      customers,
      orders,
      reservations,
      expenses,
    };
  }

  /**
   * Hesap kapatma talebi. Deleting a business is not undoable and its
   * invoices must be kept for years, so the request goes to HummyTummy by
   * email (handled within 30 days, as KVKK requires) instead of wiping
   * data on a click. The admin's password confirms it is really them.
   */
  async requestClosure(
    tenantId: string,
    userId: string,
    password: string,
    reason?: string,
  ) {
    const user = await this.prisma.user.findFirst({
      where: { id: userId, tenantId },
      select: {
        password: true,
        email: true,
        firstName: true,
        lastName: true,
        phone: true,
      },
    });
    if (!user || !(await bcrypt.compare(password, user.password))) {
      throw new BadRequestException("Şifre doğru değil.");
    }
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { name: true, subdomain: true },
    });
    const context = {
      restaurantName: tenant?.name ?? "-",
      subdomain: tenant?.subdomain ?? "-",
      tenantId,
      contactName: `${user.firstName ?? ""} ${user.lastName ?? ""}`.trim(),
      email: user.email,
      phone: user.phone ?? "-",
      reason: reason?.trim() || "-",
      requestedAt: new Date().toLocaleString("tr-TR", {
        timeZone: "Europe/Istanbul",
      }),
    };
    const sentToUs = await this.email
      ?.sendEmail({
        to: process.env.ADMIN_EMAIL || "contact@hummytummy.com",
        subject: `Hesap kapatma talebi: ${context.restaurantName}`,
        template: "account-closure-request",
        context,
      })
      .catch((err) => {
        this.logger.warn(`closure email failed: ${(err as Error).message}`);
        return false;
      });
    if (!sentToUs) {
      // Say so: the business must not believe a request was filed when it
      // never left the server.
      throw new BadRequestException(
        "Talep iletilemedi. Lütfen contact@hummytummy.com adresine yazın.",
      );
    }
    await this.email
      ?.sendEmail({
        to: user.email,
        subject: "Hesap kapatma talebiniz alındı - HummyTummy",
        template: "account-closure-received",
        context,
      })
      .catch(() => false);
    return { requested: true };
  }
}
