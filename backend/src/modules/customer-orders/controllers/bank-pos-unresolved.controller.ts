import {
  BadRequestException,
  Controller,
  Get,
  Logger,
  NotFoundException,
  Param,
  Post,
  UseGuards,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import * as Sentry from "@sentry/node";
import { JwtAuthGuard } from "../../auth/guards/jwt-auth.guard";
import { RolesGuard } from "../../auth/guards/roles.guard";
import { TenantGuard } from "../../auth/guards/tenant.guard";
import { Roles } from "../../auth/decorators/roles.decorator";
import { CurrentScope } from "../../auth/decorators/current-scope.decorator";
import { BranchScope } from "../../../common/scoping/branch-scope";
import { UserRole } from "../../../common/constants/roles.enum";
import { PrismaService } from "../../../prisma/prisma.service";
import { SelfPayWebhookService } from "../services/self-pay-webhook.service";

/** How far back an unanswered bank payment is still shown to staff. */
const LOOKBACK_HOURS = 48;

/**
 * Masadan banka POS'u ile ödeme: the bank's result reaches us only through
 * the diner's browser. If the diner closes the page after paying, no result
 * arrives and the order stays open. These endpoints show staff such bank
 * payments (started, timed out, no result) so they can check the bank panel
 * and mark each one paid (settles the order exactly like the bank callback)
 * or not paid.
 */
@ApiTags("self-pay")
@ApiBearerAuth()
@Controller("self-pay/bank-unresolved")
@UseGuards(JwtAuthGuard, TenantGuard, RolesGuard)
export class BankPosUnresolvedController {
  private readonly logger = new Logger(BankPosUnresolvedController.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly webhook: SelfPayWebhookService,
  ) {}

  @Get()
  @Roles(UserRole.ADMIN, UserRole.MANAGER, UserRole.WAITER)
  @ApiOperation({ summary: "Bank table payments with no result from the bank" })
  async list(@CurrentScope() scope: BranchScope) {
    const now = new Date();
    const rows = await this.prisma.pendingSelfPayment.findMany({
      where: {
        tenantId: scope.tenantId,
        branchId: scope.branchId,
        gateway: "bank",
        createdAt: { gte: new Date(now.getTime() - LOOKBACK_HOURS * 3600_000) },
        OR: [
          { status: "PENDING", expiresAt: { lt: now } },
          { status: "EXPIRED" },
        ],
      },
      orderBy: { createdAt: "desc" },
      take: 50,
    });
    const orderIds = [
      ...new Set(
        rows.flatMap((r) =>
          ((r.itemsByOrder as any[]) ?? [])
            .map((b) => b?.orderId)
            .filter(Boolean),
        ),
      ),
    ] as string[];
    const orders = orderIds.length
      ? await this.prisma.order.findMany({
          where: { id: { in: orderIds }, tenantId: scope.tenantId },
          select: {
            id: true,
            orderNumber: true,
            status: true,
            table: { select: { number: true } },
          },
        })
      : [];
    const byId = new Map(orders.map((o) => [o.id, o]));
    return (
      rows
        .map((r) => {
          const os = ((r.itemsByOrder as any[]) ?? [])
            .map((b) => byId.get(b?.orderId))
            .filter(Boolean) as typeof orders;
          return {
            merchantOid: r.merchantOid,
            amount: Number(r.amount),
            createdAt: r.createdAt,
            customerPhone: r.customerPhone,
            orders: os.map((o) => ({
              id: o.id,
              orderNumber: o.orderNumber,
              status: o.status,
              tableNumber: o.table?.number ?? null,
            })),
          };
        })
        // Nothing to decide once every order is closed some other way.
        .filter((r) =>
          r.orders.some((o) => o.status !== "PAID" && o.status !== "CANCELLED"),
        )
    );
  }

  @Post(":oid/paid")
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  @ApiOperation({ summary: "Staff saw the money in the bank panel: settle it" })
  async markPaid(
    @CurrentScope() scope: BranchScope,
    @Param("oid") oid: string,
  ) {
    const row = await this.load(scope, oid);
    Sentry.captureMessage("SELF_PAY_BANK_MANUAL_CONFIRM", {
      level: "info",
      tags: { tenantId: scope.tenantId },
      extra: {
        merchantOid: oid,
        userId: scope.userId,
        amount: Number(row.amount),
      },
    });
    this.logger.log(
      `bank self-pay ${oid} marked PAID by user=${scope.userId} tenant=${scope.tenantId}`,
    );
    await this.webhook.handleWebhookSuccess(oid, "banka, kasadan onaylandı");
    const after = await this.prisma.pendingSelfPayment.findUnique({
      where: { merchantOid: oid },
      select: { status: true, failureReason: true },
    });
    return {
      status: after?.status,
      failureReason: after?.failureReason ?? null,
    };
  }

  @Post(":oid/not-paid")
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  @ApiOperation({ summary: "No money in the bank panel: close the attempt" })
  async markNotPaid(
    @CurrentScope() scope: BranchScope,
    @Param("oid") oid: string,
  ) {
    await this.load(scope, oid);
    const res = await this.prisma.pendingSelfPayment.updateMany({
      where: { merchantOid: oid, status: { in: ["PENDING", "EXPIRED"] } },
      data: {
        status: "FAILED",
        failureReason: `STAFF_NOT_PAID:${scope.userId}`,
      },
    });
    if (res.count === 0) {
      throw new BadRequestException("Bu ödeme zaten sonuçlanmış");
    }
    return { status: "FAILED" };
  }

  private async load(scope: BranchScope, oid: string) {
    const row = await this.prisma.pendingSelfPayment.findFirst({
      where: {
        merchantOid: oid,
        tenantId: scope.tenantId,
        branchId: scope.branchId,
        gateway: "bank",
      },
    });
    if (!row) throw new NotFoundException("Ödeme bulunamadı");
    if (row.status === "SUCCEEDED") {
      throw new BadRequestException("Bu ödeme zaten alınmış");
    }
    return row;
  }
}
