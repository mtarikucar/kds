import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from "@nestjs/common";
import { isPreorderOnly } from "../marketplace/preorder.const";
import { PrismaService } from "../../prisma/prisma.service";
import { CreateContactDto } from "./dto/create-contact.dto";
import { MailerService } from "./mailer.service";
import { paginated } from "../../common/pagination";
import { maskEmail } from "../../common/helpers/pii-mask.helper";

@Injectable()
export class ContactService {
  private readonly logger = new Logger(ContactService.name);

  constructor(
    private prisma: PrismaService,
    private mailerService: MailerService,
  ) {}

  async create(dto: CreateContactDto) {
    // Honeypot: silently accept-and-ignore rather than throwing so bots can't
    // probe whether the field is being inspected.
    if (dto.website && dto.website.trim().length > 0) {
      this.logger.warn(
        `Honeypot triggered from contact form (${maskEmail(dto.email)})`,
      );
      return {
        success: true,
        message:
          "Your message has been sent successfully. We will get back to you soon!",
      };
    }

    const contactMessage = await this.prisma.contactMessage.create({
      data: {
        name: dto.name,
        email: dto.email,
        phone: dto.phone,
        message: dto.message,
        status: "NEW",
      },
    });
    this.logger.log(
      `New contact message ${contactMessage.id} from ${maskEmail(dto.email)}`,
    );

    // Only admin notification is emailed. User confirmation was previously
    // sent to the submitter-supplied email address, which turned the SMTP
    // sender into a spam cannon (attacker posts `email = victim@...`). The
    // in-page success toast is sufficient confirmation for real users.
    const adminSent = await this.mailerService.sendAdminNotification({
      name: dto.name,
      email: dto.email,
      phone: dto.phone,
      message: dto.message,
    });
    if (!adminSent) {
      this.logger.warn(
        `Admin notification not sent for contact ${contactMessage.id}`,
      );
    }

    return {
      success: true,
      message:
        "Your message has been sent successfully. We will get back to you soon!",
    };
  }

  /**
   * Record a free pre-order for a product that is listed but cannot be
   * delivered yet. Idempotent per tenant and product: a second click finds
   * the first record instead of mailing the operator again.
   */
  async createPreorder(tenantId: string, userId: string, addOnCode: string) {
    if (!isPreorderOnly(addOnCode)) {
      throw new BadRequestException({
        code: "NOT_A_PREORDER_PRODUCT",
        message: "This product can be bought directly.",
      });
    }
    const marker = `[preorder:${addOnCode}:${tenantId}]`;
    const existing = await this.prisma.contactMessage.findFirst({
      where: { message: { contains: marker } },
      select: { id: true },
    });
    if (existing) return { success: true, alreadyRegistered: true };

    const [addOn, tenant, user] = await Promise.all([
      this.prisma.marketplaceAddOn.findUnique({
        where: { code: addOnCode },
        select: { name: true },
      }),
      this.prisma.tenant.findUnique({
        where: { id: tenantId },
        select: { name: true, subdomain: true },
      }),
      this.prisma.user.findUnique({
        where: { id: userId },
        select: { email: true, firstName: true, lastName: true },
      }),
    ]);
    if (!addOn || !tenant || !user) throw new NotFoundException();

    const name =
      `${user.firstName ?? ""} ${user.lastName ?? ""}`.trim() || tenant.name;
    const message =
      `Ön kayıt: ${addOn.name} (${addOnCode})\n` +
      `İşletme: ${tenant.name}${tenant.subdomain ? ` (${tenant.subdomain})` : ""}\n` +
      `Ürün açıldığında bu işletmeye haber verin.\n${marker}`;
    const row = await this.prisma.contactMessage.create({
      data: {
        name,
        email: user.email,

        message,
        status: "NEW",
      },
    });
    this.logger.log(
      `Pre-order ${row.id} for ${addOnCode} (tenant ${tenantId})`,
    );
    await this.mailerService.sendAdminNotification({
      name,
      email: user.email,

      message,
    });
    return { success: true, alreadyRegistered: false };
  }

  async findAll(page = 1, limit = 50) {
    const safeLimit = Math.min(Math.max(limit, 1), 200);
    const safePage = Math.max(page, 1);
    const [data, total] = await this.prisma.$transaction([
      this.prisma.contactMessage.findMany({
        orderBy: { createdAt: "desc" },
        skip: (safePage - 1) * safeLimit,
        take: safeLimit,
      }),
      this.prisma.contactMessage.count(),
    ]);
    return paginated(data, total, safePage, safeLimit);
  }

  async findOne(id: string) {
    const row = await this.prisma.contactMessage.findUnique({ where: { id } });
    if (!row) throw new NotFoundException("Contact message not found");
    return row;
  }

  async markAsRead(id: string) {
    const result = await this.prisma.contactMessage.updateMany({
      where: { id },
      data: { status: "READ" },
    });
    if (result.count !== 1)
      throw new NotFoundException("Contact message not found");
    return this.findOne(id);
  }
}
