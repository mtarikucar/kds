import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import * as bcrypt from "bcryptjs";
import { PrismaService } from "../../prisma/prisma.service";
import { BranchScope } from "../../common/scoping/branch-scope";
import { UserRole } from "../../common/constants/roles.enum";
import { ControlInput } from "./control-context.decorator";
import {
  CONTROL_REQUIRED_CODE,
  OrderAuditType,
  OrderPermission,
} from "./order-controls.constants";

/** One money-reducing action a request wants to perform. */
export interface ControlledAction {
  permission: OrderPermission;
  /** Cancel / void / comp need a reason; discount does not. */
  needsReason: boolean;
  /** Discount only: requested discount as % of the items total. */
  discountPercent?: number;
}

export interface ControlActor {
  id: string;
  name: string;
  role: string;
}

export interface ControlDecision {
  actor: ControlActor;
  approver: ControlActor | null;
  reason: string | null;
}

export interface AuditEventInput {
  type: OrderAuditType;
  orderId?: string | null;
  orderNumber?: string | null;
  amount?: number | Prisma.Decimal;
  details?: Record<string, unknown>;
}

type Db = Pick<PrismaService, "orderAuditEvent"> | Prisma.TransactionClient;

const MANAGER_ROLES = new Set<string>([UserRole.ADMIN, UserRole.MANAGER]);

/** Failed PIN attempts per (tenant, acting user) before a 10-minute lock. */
const MAX_PIN_FAILURES = 5;
const PIN_LOCK_MS = 10 * 60 * 1000;

/**
 * Indirim / iptal / ikram / kalem silme kontrolü.
 *
 * `authorize()` is called BEFORE the write with every action the request
 * would perform. It throws one structured error naming everything missing
 * (reason and/or manager approval) so the POS can ask for both in a single
 * dialog and retry. `record()` writes the append-only audit row, normally in
 * the same transaction as the write it describes.
 */
@Injectable()
export class OrderControlService {
  private readonly logger = new Logger(OrderControlService.name);
  private readonly pinFailures = new Map<
    string,
    { count: number; until: number }
  >();

  constructor(private readonly prisma: PrismaService) {}

  static hasPermission(
    user: { role: string; permissions?: string[] | null },
    permission: OrderPermission,
  ): boolean {
    if (MANAGER_ROLES.has(user.role)) return true;
    return (user.permissions ?? []).includes(permission);
  }

  async authorize(
    scope: BranchScope,
    actions: ControlledAction[],
    input: ControlInput = {},
  ): Promise<ControlDecision> {
    const user = await this.prisma.user.findFirst({
      where: { id: scope.userId, tenantId: scope.tenantId },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        role: true,
        permissions: true,
        maxDiscountPercent: true,
      },
    });
    const actor: ControlActor = user
      ? {
          id: user.id,
          name: `${user.firstName} ${user.lastName}`.trim(),
          role: user.role,
        }
      : { id: scope.userId, name: "Bilinmeyen kullanıcı", role: scope.role };
    const reason = input.reason?.trim() || null;
    if (actions.length === 0) return { actor, approver: null, reason };

    const needReason = actions.some((a) => a.needsReason) && !reason;
    const missing = actions.filter((a) => {
      const holder = user ?? { role: scope.role, permissions: [] };
      if (!OrderControlService.hasPermission(holder, a.permission)) return true;
      if (
        a.permission === OrderPermission.ORDER_DISCOUNT &&
        !MANAGER_ROLES.has(holder.role) &&
        user?.maxDiscountPercent != null &&
        (a.discountPercent ?? 0) > user.maxDiscountPercent + 1e-9
      ) {
        return true;
      }
      return false;
    });

    let approver: ControlActor | null = null;
    if (missing.length > 0 && input.approverPin) {
      approver = await this.verifyApprovalPin(scope, input.approverPin);
    }
    const needApproval = missing.length > 0 && !approver;

    if (needReason || needApproval) {
      const control = {
        needReason,
        needApproval,
        wrongPin: needApproval && !!input.approverPin,
        actions: actions.map((a) => a.permission),
      };
      throw new HttpException(
        {
          statusCode: needApproval
            ? HttpStatus.FORBIDDEN
            : HttpStatus.BAD_REQUEST,
          code: CONTROL_REQUIRED_CODE,
          ...control,
          control,
          message: needApproval
            ? input.approverPin
              ? "Onay PIN'i hatalı ya da bu şubede yetkili bir yönetici bulunamadı."
              : "Bu işlem için yönetici onayı gerekiyor."
            : "Bu işlem için bir neden yazmalısınız.",
        },
        needApproval ? HttpStatus.FORBIDDEN : HttpStatus.BAD_REQUEST,
      );
    }
    return { actor, approver, reason };
  }

  /**
   * Find an ADMIN, or a MANAGER who works at this branch, whose approval PIN
   * matches. Locks the acting user out of PIN attempts after repeated misses
   * so a 4-digit PIN can't be brute-forced from a waiter tablet.
   */
  private async verifyApprovalPin(
    scope: BranchScope,
    pin: string,
  ): Promise<ControlActor | null> {
    const key = `${scope.tenantId}:${scope.userId}`;
    const now = Date.now();
    const state = this.pinFailures.get(key);
    if (state && state.until > now && state.count >= MAX_PIN_FAILURES) {
      throw new ForbiddenException({
        code: CONTROL_REQUIRED_CODE,
        needApproval: true,
        needReason: false,
        locked: true,
        control: { needReason: false, needApproval: true, locked: true },
        message:
          "Çok fazla hatalı PIN denemesi. 10 dakika sonra tekrar deneyin.",
      });
    }

    const candidates = await this.prisma.user.findMany({
      where: {
        tenantId: scope.tenantId,
        status: "ACTIVE",
        role: { in: [UserRole.ADMIN, UserRole.MANAGER] },
        approvalPinHash: { not: null },
        OR: [
          { role: UserRole.ADMIN },
          { primaryBranchId: scope.branchId },
          { branchAssignments: { some: { branchId: scope.branchId } } },
        ],
      },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        role: true,
        approvalPinHash: true,
      },
      take: 50,
    });
    for (const c of candidates) {
      if (c.approvalPinHash && (await bcrypt.compare(pin, c.approvalPinHash))) {
        this.pinFailures.delete(key);
        return {
          id: c.id,
          name: `${c.firstName} ${c.lastName}`.trim(),
          role: c.role,
        };
      }
    }
    const prev =
      state && state.until > now
        ? state
        : { count: 0, until: now + PIN_LOCK_MS };
    this.pinFailures.set(key, { count: prev.count + 1, until: prev.until });
    return null;
  }

  async record(
    db: Db,
    scope: BranchScope,
    decision: ControlDecision,
    event: AuditEventInput,
  ): Promise<void> {
    await (db as any).orderAuditEvent.create({
      data: {
        tenantId: scope.tenantId,
        branchId: scope.branchId,
        orderId: event.orderId ?? null,
        orderNumber: event.orderNumber ?? null,
        type: event.type,
        amount: new Prisma.Decimal(event.amount ?? 0).toDecimalPlaces(2),
        reason: decision.reason,
        actorId: decision.actor.id,
        actorName: decision.actor.name,
        actorRole: decision.actor.role,
        approvedById: decision.approver?.id ?? null,
        approvedByName: decision.approver?.name ?? null,
        details: (event.details ?? undefined) as any,
      },
    });
  }

  /** Best-effort variant for paths where the write already committed. */
  async recordSafe(
    scope: BranchScope,
    decision: ControlDecision,
    event: AuditEventInput,
  ): Promise<void> {
    try {
      await this.record(this.prisma, scope, decision, event);
    } catch (err: any) {
      this.logger.error(
        `Failed to write order audit event ${event.type} for ${event.orderId}: ${err?.message}`,
      );
    }
  }

  // ---------------------------------------------------------------- PIN admin

  async setApprovalPin(
    tenantId: string,
    userId: string,
    role: string,
    pin: string | null,
  ): Promise<{ hasApprovalPin: boolean }> {
    if (!MANAGER_ROLES.has(role)) {
      throw new ForbiddenException(
        "Yalnız yönetici ve müdürler onay PIN'i belirleyebilir.",
      );
    }
    if (pin !== null && !/^\d{4,8}$/.test(pin)) {
      throw new BadRequestException("PIN 4-8 haneli bir sayı olmalı.");
    }
    if (pin !== null) {
      // Two managers sharing a PIN would make the audit name ambiguous.
      const others = await this.prisma.user.findMany({
        where: {
          tenantId,
          id: { not: userId },
          approvalPinHash: { not: null },
        },
        select: { approvalPinHash: true },
        take: 100,
      });
      for (const o of others) {
        if (
          o.approvalPinHash &&
          (await bcrypt.compare(pin, o.approvalPinHash))
        ) {
          throw new BadRequestException(
            "Bu PIN başka bir yönetici tarafından kullanılıyor; farklı bir PIN seçin.",
          );
        }
      }
    }
    await this.prisma.user.update({
      where: { id: userId },
      data: {
        approvalPinHash: pin === null ? null : await bcrypt.hash(pin, 10),
      },
    });
    return { hasApprovalPin: pin !== null };
  }

  // ---------------------------------------------------------------- reports

  async listEvents(
    tenantId: string,
    q: {
      branchId?: string;
      from: Date;
      to: Date;
      type?: string;
      limit?: number;
    },
  ) {
    const where: Prisma.OrderAuditEventWhereInput = {
      tenantId,
      createdAt: { gte: q.from, lte: q.to },
      ...(q.branchId ? { branchId: q.branchId } : {}),
      ...(q.type ? { type: q.type } : {}),
    };
    const [events, grouped, byUser] = await Promise.all([
      this.prisma.orderAuditEvent.findMany({
        where,
        orderBy: { createdAt: "desc" },
        take: Math.min(Math.max(q.limit ?? 500, 1), 2000),
      }),
      this.prisma.orderAuditEvent.groupBy({
        by: ["type"],
        where,
        _count: { _all: true },
        _sum: { amount: true },
      }),
      this.prisma.orderAuditEvent.groupBy({
        by: ["actorName", "type"],
        where,
        _count: { _all: true },
        _sum: { amount: true },
      }),
    ]);
    return {
      events,
      summary: grouped.map((g) => ({
        type: g.type,
        count: g._count._all,
        amount: Number(g._sum.amount ?? 0),
      })),
      byUser: byUser.map((g) => ({
        actorName: g.actorName,
        type: g.type,
        count: g._count._all,
        amount: Number(g._sum.amount ?? 0),
      })),
    };
  }
}
