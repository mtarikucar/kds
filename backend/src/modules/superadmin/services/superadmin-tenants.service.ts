import { Injectable, Logger, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../../prisma/prisma.service";
import {
  TenantFilterDto,
  UpdateTenantStatusDto,
  TenantStatus,
} from "../dto/tenant-filter.dto";
import { UpdateTenantOverridesDto } from "../dto/update-tenant-overrides.dto";
import { UpdateTenantCountryDto } from "../dto/update-tenant-country.dto";
import { UpdateFounderSignDto } from "../dto/update-founder-sign.dto";
import { SuperAdminAuditService } from "./superadmin-audit.service";
import { AuditAction, EntityType } from "../dto/audit-filter.dto";
import { NotificationsService } from "../../notifications/notifications.service";
import { NotificationType } from "../../notifications/dto/create-notification.dto";
import { EmailService } from "../../../common/services/email.service";
import { reserveSubdomain } from "../../../common/helpers/subdomain.helper";
import { OutboxService } from "../../outbox/outbox.service";
import { EventTypes } from "../../outbox/event-types";
import { FEATURE_KEYS as CANONICAL_FEATURE_KEYS } from "../../entitlements/entitlement-keys.const";
import { EntitlementService } from "../../entitlements/entitlement.service";
import {
  CountryService,
  resolveCountryProfile,
} from "../../../common/country/country.service";

/**
 * Override whitelist — deliberately the canonical entitlement vocabulary and
 * nothing more.
 *
 * `license` is excluded on purpose. It is granted by owning the licence
 * product and by nothing else; an override that forged it would hand a tenant
 * the entire paid catalogue for free while leaving no ownership row, no
 * anniversary and no renewal. Comp the licence product instead
 * (POST /v1/superadmin/marketplace/comp) — that path is auditable and expires.
 */
type PlanFeatureKey = (typeof FEATURE_KEYS)[number];
const FEATURE_KEYS = CANONICAL_FEATURE_KEYS.filter(
  (k): k is Exclude<(typeof CANONICAL_FEATURE_KEYS)[number], "license"> =>
    k !== "license",
);

/**
 * The only cap left in the product.
 *
 * maxUsers/maxTables/maxProducts/maxCategories/maxMonthlyOrders were removed
 * in v3.3.0 — the free baseline grants them as -1 and no call site reads them,
 * so an override here would have written a number that changed nothing while
 * looking like a working control. The AI-quota caps went the same way: usage
 * is prepaid credits now, not a monthly ceiling.
 */
type PlanLimitKey = "maxBranches";
const LIMIT_KEYS: readonly PlanLimitKey[] = ["maxBranches"];

@Injectable()
export class SuperAdminTenantsService {
  private readonly logger = new Logger(SuperAdminTenantsService.name);

  constructor(
    private prisma: PrismaService,
    private auditService: SuperAdminAuditService,
    private notificationsService: NotificationsService,
    private emailService: EmailService,
    // OutboxModule is @Global, so no module import is needed. Override edits
    // by super-admin are entitlement-shaping events: the projector reads the
    // freshly written Tenant row and rebuilds grants.
    private readonly outbox: OutboxService,
    // EntitlementsModule is @Global. The override editor reads the engine's
    // own projection rather than plan columns, which no longer carry anything.
    private readonly entitlements: EntitlementService,
    // CommonModule is @Global. Injected so updateCountry() can invalidate
    // the process-lifetime tenant→country cache the moment it writes a new
    // countryCode — see the method for why that call is load-bearing.
    private readonly country: CountryService,
  ) {}

  async findAll(filters: TenantFilterDto) {
    const {
      search,
      status,
      planId,
      page = 1,
      limit = 20,
      sortBy = "createdAt",
      sortOrder = "desc",
    } = filters;

    const where: Prisma.TenantWhereInput = {};

    if (search) {
      where.OR = [
        { name: { contains: search, mode: "insensitive" } },
        { subdomain: { contains: search, mode: "insensitive" } },
      ];
    }

    if (status) {
      where.status = status;
    }

    if (planId) {
      where.currentPlanId = planId;
    }

    const allowedSortFields = [
      "createdAt",
      "updatedAt",
      "name",
      "subdomain",
      "status",
    ];
    const sortField = allowedSortFields.includes(sortBy) ? sortBy : "createdAt";

    const [tenants, total] = await Promise.all([
      this.prisma.tenant.findMany({
        where,
        orderBy: { [sortField]: sortOrder },
        skip: (page - 1) * limit,
        take: limit,
        include: {
          currentPlan: {
            select: { id: true, name: true, displayName: true },
          },
          _count: {
            select: {
              users: true,
              orders: true,
              tables: true,
              products: true,
            },
          },
        },
      }),
      this.prisma.tenant.count({ where }),
    ]);

    return {
      data: tenants,
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async findOne(id: string) {
    const tenant = await this.prisma.tenant.findUnique({
      where: { id },
      include: {
        currentPlan: true,
        subscriptions: {
          orderBy: { createdAt: "desc" },
          take: 5,
          include: {
            plan: {
              select: { id: true, name: true, displayName: true },
            },
          },
        },
        _count: {
          select: {
            users: true,
            orders: true,
            tables: true,
            products: true,
            categories: true,
            customers: true,
          },
        },
      },
    });

    if (!tenant) {
      throw new NotFoundException("Tenant not found");
    }

    // Compute date boundaries without mutating a shared `Date` instance.
    const now = new Date();
    const startOfDay = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate(),
    );
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

    const [totalRevenue, ordersToday, ordersThisMonth] = await Promise.all([
      this.prisma.order.aggregate({
        where: { tenantId: id, status: "PAID" },
        _sum: { finalAmount: true },
      }),
      this.prisma.order.count({
        where: { tenantId: id, createdAt: { gte: startOfDay } },
      }),
      this.prisma.order.count({
        where: { tenantId: id, createdAt: { gte: startOfMonth } },
      }),
    ]);

    return {
      ...tenant,
      stats: {
        totalRevenue: Number(totalRevenue._sum.finalAmount) || 0,
        ordersToday,
        ordersThisMonth,
      },
    };
  }

  async updateStatus(
    id: string,
    updateDto: UpdateTenantStatusDto,
    actorId: string,
    actorEmail: string,
  ) {
    const tenant = await this.prisma.tenant.findUnique({
      where: { id },
    });

    if (!tenant) {
      throw new NotFoundException("Tenant not found");
    }

    const previousStatus = tenant.status;

    // No-op — skip the write and the audit row so operator noise stays low.
    if (previousStatus === updateDto.status) {
      return this.prisma.tenant.findUnique({
        where: { id },
        include: {
          currentPlan: { select: { id: true, name: true, displayName: true } },
        },
      });
    }

    // Transaction: status flip + quarantine released subdomain + revoke
    // outstanding tokens atomically. Bumping tokenVersion on every member
    // makes the per-request jwt.strategy DB check (auth.service.ts) reject
    // any access token still in flight; refresh tokens are revoked at the
    // DB layer below. Without this a SUSPENDED tenant's users kept working
    // sessions until their access token TTL elapsed.
    const updated = await this.prisma.$transaction(async (tx) => {
      const next = await tx.tenant.update({
        where: { id },
        data: { status: updateDto.status },
        include: {
          currentPlan: {
            select: { id: true, name: true, displayName: true },
          },
        },
      });

      // If we're suspending/deleting and the tenant owns a subdomain,
      // park it so a new tenant cannot claim it and phish old links.
      if (
        next.subdomain &&
        (updateDto.status === TenantStatus.SUSPENDED ||
          updateDto.status === TenantStatus.DELETED) &&
        previousStatus === TenantStatus.ACTIVE
      ) {
        // Stamped with the tenant id: if the tenant is later reactivated it
        // can reclaim its own parked subdomain; other tenants stay blocked.
        await reserveSubdomain(
          tx,
          next.subdomain,
          updateDto.status === TenantStatus.DELETED
            ? "tenant_deleted"
            : "tenant_suspended",
          next.id,
        );
      }

      // Revoke active sessions on ANY status transition that involves a
      // privilege change — both ACTIVE→SUSPENDED/DELETED *and* the
      // reverse (SUSPENDED→ACTIVE). Reactivating a tenant without
      // bumping tokenVersion would leave any still-living JWTs minted
      // before suspension valid as soon as the tenant is restored,
      // bypassing the JwtStrategy tenant-status guard during the
      // suspension window. Forcing a re-login is the safer default.
      const wasActive = previousStatus === TenantStatus.ACTIVE;
      const isActive = updateDto.status === TenantStatus.ACTIVE;
      if (wasActive !== isActive) {
        await tx.user.updateMany({
          where: { tenantId: id },
          data: { tokenVersion: { increment: 1 } },
        });
        // Revoke not-yet-revoked refresh tokens for this tenant's users.
        await tx.refreshToken.updateMany({
          where: {
            user: { tenantId: id },
            revokedAt: null,
          },
          data: { revokedAt: new Date() },
        });
      }

      return next;
    });

    // Determine audit action
    let action: AuditAction;
    switch (updateDto.status) {
      case TenantStatus.SUSPENDED:
        action = AuditAction.SUSPEND;
        break;
      case TenantStatus.ACTIVE:
        action = AuditAction.ACTIVATE;
        break;
      case TenantStatus.DELETED:
        action = AuditAction.DELETE;
        break;
      default:
        action = AuditAction.UPDATE;
    }

    await this.auditService.log({
      action,
      entityType: EntityType.TENANT,
      entityId: id,
      actorId,
      actorEmail,
      previousData: { status: previousStatus },
      newData: { status: updateDto.status, reason: updateDto.reason },
      targetTenantId: id,
      targetTenantName: tenant.name,
    });

    // Best-effort owner notification (in-app + email) so the restaurant
    // actually learns that its account state changed.
    if (previousStatus !== updateDto.status) {
      await this.notifyTenantStatusChange(id, tenant.name, updateDto).catch(
        (err) => {
          this.logger.error(
            "Failed to notify tenant of status change",
            err as any,
          );
        },
      );
    }

    return updated;
  }

  private async notifyTenantStatusChange(
    tenantId: string,
    tenantName: string,
    updateDto: UpdateTenantStatusDto,
  ): Promise<void> {
    const admins = await this.prisma.user.findMany({
      where: { tenantId, role: "ADMIN" },
      select: { id: true, email: true, firstName: true, lastName: true },
    });

    const title =
      updateDto.status === TenantStatus.SUSPENDED
        ? "Account Suspended"
        : updateDto.status === TenantStatus.DELETED
          ? "Account Deleted"
          : updateDto.status === TenantStatus.ACTIVE
            ? "Account Reactivated"
            : "Account Status Changed";
    const reason = updateDto.reason ? ` Reason: ${updateDto.reason}` : "";
    const message = `${tenantName} status is now ${updateDto.status}.${reason}`;

    // Fan out in parallel so a slow SMTP can't block the HTTP response.
    await Promise.allSettled(
      admins.flatMap((admin) => [
        this.notificationsService
          .createAndSend({
            title,
            message,
            type:
              updateDto.status === TenantStatus.ACTIVE
                ? NotificationType.SUCCESS
                : NotificationType.WARNING,
            userId: admin.id,
            tenantId,
            data: { action: "TENANT_STATUS_CHANGE", status: updateDto.status },
          })
          .catch((err) => this.logger.error("notifyAdmins failed", err as any)),
        this.emailService
          .sendPlainEmail(admin.email, title, message)
          .catch((err) =>
            this.logger.error("sendPlainEmail failed", err as any),
          ),
      ]),
    );
  }

  /**
   * Correct a mis-registered tenant's country. Existing tenants are all
   * Turkish today, which is right — this exists for the case where an
   * operator picked the wrong country at signup and there is otherwise no
   * way to fix it (UpdateTenantSettingsDto deliberately has no countryCode
   * field — the operator's own tenant-settings surface is not where a
   * cross-cutting change like this belongs).
   *
   * currency is re-derived from the profile alongside countryCode — never
   * copied from the request — so the two columns can never disagree.
   *
   * CRITICAL: CountryService caches tenant→country for the process
   * lifetime (RequestContextInterceptor's synchronous fast path on every
   * request). Writing countryCode without calling invalidate() leaves the
   * correction inert until the process restarts — the tenant would keep
   * behaving as its OLD country for every request in between.
   */
  async updateCountry(
    tenantId: string,
    dto: UpdateTenantCountryDto,
    actorId: string,
    actorEmail: string,
  ) {
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
    });

    if (!tenant) {
      throw new NotFoundException("Tenant not found");
    }

    // DTO-level @IsIn already rejected anything outside COUNTRY_PROFILES,
    // so this resolves to the operator's actual choice — never a silent
    // DEFAULT_COUNTRY fallback masking a typo that should have 400'd.
    const profile = resolveCountryProfile(dto.countryCode);

    // No-op — skip the write, the audit row and the cache invalidation so
    // a no-op PATCH stays cheap and silent, mirroring updateStatus's rule.
    if (tenant.countryCode === profile.code) {
      return { countryCode: tenant.countryCode, currency: tenant.currency };
    }

    const previousCountryCode = tenant.countryCode;
    const previousCurrency = tenant.currency;

    const updated = await this.prisma.tenant.update({
      where: { id: tenantId },
      data: { countryCode: profile.code, currency: profile.currency },
      select: { id: true, countryCode: true, currency: true },
    });

    // Load-bearing: without this the correction never takes effect until
    // the process restarts. See CountryService.invalidate()'s own doc
    // comment — it was built for exactly this caller.
    this.country.invalidate(tenantId);

    await this.auditService.log({
      action: AuditAction.UPDATE,
      entityType: EntityType.TENANT,
      entityId: tenantId,
      actorId,
      actorEmail,
      previousData: {
        countryCode: previousCountryCode,
        currency: previousCurrency,
      },
      newData: {
        countryCode: updated.countryCode,
        currency: updated.currency,
      },
      targetTenantId: tenantId,
      targetTenantName: tenant.name,
    });

    return { countryCode: updated.countryCode, currency: updated.currency };
  }

  /** The name on the homepage restaurant's sign; an empty one takes it down. */
  async updateFounderSign(
    tenantId: string,
    dto: UpdateFounderSignDto,
    actorId: string,
    actorEmail: string,
  ) {
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { name: true, founderSign: true, founderSignAt: true },
    });
    if (!tenant) {
      throw new NotFoundException("Tenant not found");
    }

    const founderSign = dto.name || null;
    if (founderSign === tenant.founderSign) return { founderSign };

    await this.prisma.tenant.update({
      where: { id: tenantId },
      data: {
        founderSign,
        // A corrected spelling keeps its place in the row.
        founderSignAt: founderSign
          ? (tenant.founderSignAt ?? new Date())
          : null,
      },
    });
    await this.auditService.log({
      action: AuditAction.UPDATE,
      entityType: EntityType.TENANT,
      entityId: tenantId,
      actorId,
      actorEmail,
      previousData: { founderSign: tenant.founderSign },
      newData: { founderSign },
      targetTenantId: tenantId,
      targetTenantName: tenant.name,
    });
    return { founderSign };
  }

  async getTenantUsers(tenantId: string, page: number = 1, limit: number = 20) {
    const [users, total] = await Promise.all([
      this.prisma.user.findMany({
        where: { tenantId },
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
        select: {
          id: true,
          email: true,
          firstName: true,
          lastName: true,
          role: true,
          status: true,
          lastLogin: true,
          createdAt: true,
        },
      }),
      this.prisma.user.count({ where: { tenantId } }),
    ]);

    return {
      data: users,
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async getTenantOrders(
    tenantId: string,
    page: number = 1,
    limit: number = 20,
  ) {
    const [orders, total] = await Promise.all([
      this.prisma.order.findMany({
        where: { tenantId },
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
        select: {
          id: true,
          orderNumber: true,
          type: true,
          status: true,
          totalAmount: true,
          finalAmount: true,
          createdAt: true,
          table: {
            select: { number: true },
          },
        },
      }),
      this.prisma.order.count({ where: { tenantId } }),
    ]);

    return {
      data: orders,
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async getTenantStats(tenantId: string) {
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
    });

    if (!tenant) {
      throw new NotFoundException("Tenant not found");
    }

    // Build boundary dates without mutating a shared Date object.
    const now = new Date();
    const startOfDay = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate(),
    );
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

    const [
      totalOrders,
      ordersToday,
      ordersThisMonth,
      totalRevenue,
      revenueToday,
      revenueThisMonth,
      totalUsers,
      totalProducts,
      totalTables,
      totalCustomers,
    ] = await Promise.all([
      this.prisma.order.count({ where: { tenantId } }),
      this.prisma.order.count({
        where: { tenantId, createdAt: { gte: startOfDay } },
      }),
      this.prisma.order.count({
        where: { tenantId, createdAt: { gte: startOfMonth } },
      }),
      this.prisma.order.aggregate({
        where: { tenantId, status: "PAID" },
        _sum: { finalAmount: true },
      }),
      this.prisma.order.aggregate({
        where: { tenantId, status: "PAID", createdAt: { gte: startOfDay } },
        _sum: { finalAmount: true },
      }),
      this.prisma.order.aggregate({
        where: { tenantId, status: "PAID", createdAt: { gte: startOfMonth } },
        _sum: { finalAmount: true },
      }),
      this.prisma.user.count({ where: { tenantId } }),
      this.prisma.product.count({ where: { tenantId } }),
      this.prisma.table.count({ where: { tenantId } }),
      this.prisma.customer.count({ where: { tenantId } }),
    ]);

    return {
      orders: {
        total: totalOrders,
        today: ordersToday,
        thisMonth: ordersThisMonth,
      },
      revenue: {
        total: Number(totalRevenue._sum.finalAmount) || 0,
        today: Number(revenueToday._sum.finalAmount) || 0,
        thisMonth: Number(revenueThisMonth._sum.finalAmount) || 0,
      },
      resources: {
        users: totalUsers,
        products: totalProducts,
        tables: totalTables,
        customers: totalCustomers,
      },
    };
  }

  /**
   * What a tenant is entitled to, and where each grant comes from.
   *
   * This used to layer overrides on top of `tenant.currentPlan`'s columns.
   * Since v3.3.0 `currentPlanId` is null on every tenant and nothing reads
   * those columns, so `planDefaults` was an empty object and `effective`
   * showed only the overrides — the editor presented a tenant with the whole
   * free core plus everything they had bought as though they had nothing.
   *
   * The baseline is now the engine's own projection, which is the thing that
   * actually governs access, and the per-source breakdown is surfaced so an
   * operator can tell a free-core grant from a purchased one from an override
   * before deciding what to change.
   */
  async getOverrides(tenantId: string) {
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { id: true, featureOverrides: true, limitOverrides: true },
    });

    if (!tenant) {
      throw new NotFoundException("Tenant not found");
    }

    const featureOverrides =
      (tenant.featureOverrides as Record<string, boolean> | null) ?? null;
    const limitOverrides =
      (tenant.limitOverrides as Record<string, number> | null) ?? null;

    const [effective, rows] = await Promise.all([
      this.entitlements.getForTenant(tenantId, null),
      this.prisma.featureEntitlement.findMany({
        where: { tenantId, scope: "tenant" },
        select: { key: true, value: true, source: true },
      }),
    ]);

    // key → the sources granting it, so "why does this tenant have X" is
    // answerable from the panel instead of from a psql session.
    const sources: Record<string, string[]> = {};
    for (const row of rows) {
      (sources[row.key] ??= []).push(row.source);
    }

    return {
      featureOverrides,
      limitOverrides,
      effective: {
        features: effective.features,
        limits: effective.limits,
        integrations: effective.integrations,
      },
      sources,
    };
  }

  async updateOverrides(
    tenantId: string,
    dto: UpdateTenantOverridesDto,
    actorId: string,
    actorEmail: string,
  ) {
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
    });

    if (!tenant) {
      throw new NotFoundException("Tenant not found");
    }

    const previousFeatureOverrides =
      (tenant.featureOverrides as Record<string, boolean>) || {};
    const previousLimitOverrides =
      (tenant.limitOverrides as Record<string, number>) || {};

    // Merge only whitelisted keys; DTO-level validation also constrains values.
    let newFeatureOverrides: Record<string, boolean> | null = {
      ...previousFeatureOverrides,
    };
    if (dto.featureOverrides) {
      for (const key of FEATURE_KEYS) {
        const value = dto.featureOverrides[key];
        if (value === null || value === undefined) {
          delete newFeatureOverrides[key];
        } else {
          newFeatureOverrides[key] = value;
        }
      }
    }
    if (Object.keys(newFeatureOverrides).length === 0) {
      newFeatureOverrides = null;
    }

    let newLimitOverrides: Record<string, number> | null = {
      ...previousLimitOverrides,
    };
    if (dto.limitOverrides) {
      for (const key of LIMIT_KEYS) {
        const value = dto.limitOverrides[key];
        if (value === null || value === undefined) {
          delete newLimitOverrides[key];
        } else {
          newLimitOverrides[key] = value;
        }
      }
    }
    if (Object.keys(newLimitOverrides).length === 0) {
      newLimitOverrides = null;
    }

    // Persist the override AND queue the entitlement-reprojection event in ONE
    // transaction (tx-aware append). If the enqueue fails the override write
    // rolls back — otherwise the row would persist while the engine never
    // reprojects, so the grant/revoke wouldn't take effect until the ~24h
    // nightly reconcile (a swallowed .append().catch() lost the event). The
    // payload is minimal — the projector re-reads canonical state from Postgres.
    await this.prisma.$transaction(async (tx) => {
      await tx.tenant.update({
        where: { id: tenantId },
        data: {
          featureOverrides: newFeatureOverrides ?? Prisma.JsonNull,
          limitOverrides: newLimitOverrides ?? Prisma.JsonNull,
        },
      });
      await this.outbox.append(
        {
          type: EventTypes.TenantOverridesChanged,
          tenantId,
          payload: { tenantId },
        },
        tx,
      );
    });

    // Audit AFTER commit — forensic, must not roll the override back on a
    // logging hiccup.
    await this.auditService.log({
      action: AuditAction.UPDATE,
      entityType: EntityType.TENANT,
      entityId: tenantId,
      actorId,
      actorEmail,
      previousData: {
        featureOverrides: previousFeatureOverrides,
        limitOverrides: previousLimitOverrides,
      },
      newData: {
        featureOverrides: newFeatureOverrides,
        limitOverrides: newLimitOverrides,
      },
      targetTenantId: tenantId,
      targetTenantName: tenant.name,
    });

    return {
      featureOverrides: newFeatureOverrides,
      limitOverrides: newLimitOverrides,
    };
  }

  async resetOverrides(tenantId: string, actorId: string, actorEmail: string) {
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
    });

    if (!tenant) {
      throw new NotFoundException("Tenant not found");
    }

    const previousFeatureOverrides = tenant.featureOverrides;
    const previousLimitOverrides = tenant.limitOverrides;

    // Same atomicity as updateOverrides: clear the overrides AND queue the
    // reprojection event in one transaction so a failed enqueue can't leave
    // the tenant with stale (now-removed) overrides still projected until the
    // nightly reconcile.
    await this.prisma.$transaction(async (tx) => {
      await tx.tenant.update({
        where: { id: tenantId },
        data: {
          featureOverrides: Prisma.JsonNull,
          limitOverrides: Prisma.JsonNull,
        },
      });
      await this.outbox.append(
        {
          type: EventTypes.TenantOverridesChanged,
          tenantId,
          payload: { tenantId },
        },
        tx,
      );
    });

    await this.auditService.log({
      action: AuditAction.UPDATE,
      entityType: EntityType.TENANT,
      entityId: tenantId,
      actorId,
      actorEmail,
      previousData: {
        featureOverrides: previousFeatureOverrides,
        limitOverrides: previousLimitOverrides,
      },
      newData: {
        featureOverrides: null,
        limitOverrides: null,
      },
      targetTenantId: tenantId,
      targetTenantName: tenant.name,
    });

    return { featureOverrides: null, limitOverrides: null };
  }
}
