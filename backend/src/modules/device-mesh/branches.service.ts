import {
  BadRequestException,
  Injectable,
  NotFoundException,
  Optional,
} from "@nestjs/common";
import { UserRole } from "../../common/constants/roles.enum";
import { PEOPLE_ONLY } from "../../common/constants/device-account";
import {
  getTenantMidnight,
  getTenantTimezone,
} from "../../common/helpers/timezone.helper";
import { PrismaService } from "../../prisma/prisma.service";
import { DeviceService } from "./device.service";
import { BranchGuard } from "../auth/guards/branch.guard";
import { EntitlementService } from "../entitlements/entitlement.service";
import { EntitlementOfferResolver } from "../entitlements/entitlement-offer.resolver";
import { EntitlementRequiredException } from "../entitlements/entitlement-required.exception";

/** The caller's branch-access context (role + allow-list) for hub scoping. */
export interface BranchAccess {
  role: string;
  primaryBranchId: string | null;
  allowedBranchIds: readonly string[];
}

/**
 * Branch CRUD. Each tenant is guaranteed (via migration backfill) to have
 * at least one branch, named "Main" by default. Features that haven't yet
 * adopted branch-scoping keep operating on the tenant level — this service
 * exists so multi-branch chains can be modelled cleanly when downstream
 * modules adopt branchId.
 */
@Injectable()
export class BranchesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly devices: DeviceService,
    // Required: branch capacity is a paid dimension, and a missing
    // EntitlementService must never silently skip the cap.
    private readonly entitlements: EntitlementService,
    // Optional — without it the cap still holds, the 403 just cannot name
    // the product to buy.
    @Optional() private readonly offers?: EntitlementOfferResolver,
  ) {}

  list(tenantId: string) {
    return this.prisma.branch.findMany({
      where: { tenantId },
      orderBy: { createdAt: "asc" },
    });
  }

  async findOrThrow(tenantId: string, id: string) {
    // Compound WHERE rather than findUnique + manual !== check — same
    // defense-in-depth rationale as iter-9/12/33/34's write-path sweeps.
    // The previous shape returns the row from a find-by-id step before
    // the tenant guard, so a future refactor that extracts the find
    // into a helper would silently leak a cross-tenant row's contents.
    const row = await this.prisma.branch.findFirst({ where: { id, tenantId } });
    if (!row) throw new NotFoundException("Branch not found");
    return row;
  }

  /** Tenant-scoped "main" branch — convenience for legacy callers. */
  async defaultFor(tenantId: string) {
    return this.prisma.branch.findFirst({
      where: { tenantId, status: "active" },
      orderBy: { createdAt: "asc" },
    });
  }

  async create(
    tenantId: string,
    input: {
      name?: string;
      code?: string;
      timezone?: string;
      address?: Record<string, unknown>;
    },
  ) {
    // Branch count is the ONE numeric limit that survived à-la-carte: the
    // first branch is free, each `extra_branch` unit adds one.
    //
    // Enforced HERE rather than in a guard, for two reasons. A guard's usage
    // callback only receives the request and cannot reach Prisma to count
    // rows; and more importantly a guard check is TOCTOU on the single limit
    // where losing the race means a tenant gets capacity they did not pay
    // for. The advisory lock + count + insert inside one transaction is the
    // same shape the AI credit claim uses, for the same reason.
    //
    // Whatever needs a connection of its own stays outside the transaction:
    // the others wait for the lock with a connection in hand, and once those
    // are all taken nobody would get any further.
    const set = await this.entitlements.getForTenant(tenantId, null);
    const cap = set?.limits?.["limit.maxBranches"] ?? 1;

    const { branch, used } = await this.prisma.$transaction(async (tx) => {
      // $executeRaw: the lock returns `void`, which $queryRaw cannot read.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`branch-cap:${tenantId}`}, 0))`;

      const used = await tx.branch.count({
        where: { tenantId, status: "active" },
      });
      if (cap !== -1 && used >= cap) return { branch: null, used };
      const branch = await tx.branch.create({
        data: {
          tenantId,
          name: input.name ?? "New Branch",
          code: input.code ?? null,
          timezone: input.timezone ?? "UTC",
          address: (input.address ?? null) as any,
        },
      });
      return { branch, used };
    });
    if (branch) return branch;

    const offer = await this.offers
      ?.forKey(tenantId, "limit.maxBranches")
      .catch(() => null);
    throw new EntitlementRequiredException({
      requirement: {
        type: "limit",
        key: "limit.maxBranches",
        usage: used,
        cap,
      },
      offer: offer ?? null,
      licenseRequired: set?.features?.["feature.license"] !== true,
      reason: "not_owned",
      message: `Şube limitinize ulaştınız (${used}/${cap}). Ek şube satın alarak devam edebilirsiniz.`,
    });
  }

  async update(
    tenantId: string,
    id: string,
    input: {
      name?: string;
      code?: string;
      timezone?: string;
      address?: Record<string, unknown>;
      latitude?: number | null;
      longitude?: number | null;
      status?: string;
    },
  ) {
    await this.findOrThrow(tenantId, id);
    if (
      input.status &&
      !["active", "suspended", "archived"].includes(input.status)
    ) {
      throw new BadRequestException(`Invalid status: ${input.status}`);
    }
    // Compound WHERE (B41-B45 pattern, iter-31 onward). findOrThrow above
    // already proves ownership, but the surrounding codebase enforces
    // tenant scope at the query layer too so a future refactor that
    // drops the pre-check can't leak into a cross-tenant rename, status
    // flip, or timezone change. Surfacing count=0 as NotFoundException
    // also closes a TOCTOU window where the row is archived between
    // the findOrThrow read and the write.
    const claim = await this.prisma.branch.updateMany({
      where: { id, tenantId },
      data: {
        name: input.name,
        code: input.code,
        timezone: input.timezone,
        address: input.address as any,
        latitude: input.latitude,
        longitude: input.longitude,
        status: input.status,
      },
    });
    if (claim.count === 0) throw new NotFoundException("Branch not found");
    return this.prisma.branch.findFirstOrThrow({ where: { id, tenantId } });
  }

  async archive(tenantId: string, id: string) {
    // Soft delete — preserves device/order history that references the branch.
    return this.update(tenantId, id, { status: "archived" });
  }

  /**
   * Branch hub overview: every branch (HQ/Merkez first) with its live device
   * tallies (real online/total + pending pairings) and bridge count, in ONE
   * call (no N+1). Powers the branch cards on the consolidated hub.
   */
  async overview(tenantId: string, access: BranchAccess) {
    const all = await this.prisma.branch.findMany({
      where: { tenantId },
      orderBy: [{ isHeadquarters: "desc" }, { createdAt: "asc" }],
    });
    // Branch-restricted MANAGERs only see their assigned branches' inventory
    // (ADMIN with an empty allow-list = tenant-wide wildcard). Mirrors the
    // /v1/branches/visible filter so the hub never leaks unassigned-branch
    // device/bridge inventory.
    const branches = all.filter((b) =>
      BranchGuard.canAccessBranchStatic(
        access.role,
        b.id,
        access.primaryBranchId,
        access.allowedBranchIds,
      ),
    );
    const counts = await this.devices.countsByBranch(tenantId);
    const bridgeRows = await this.prisma.localBridgeAgent.groupBy({
      by: ["branchId"],
      where: { tenantId, status: { not: "retired" } },
      _count: { _all: true },
    });
    const bridgesByBranch: Record<string, number> = {};
    for (const r of bridgeRows) bridgesByBranch[r.branchId] = r._count._all;
    return branches.map((b) => ({
      id: b.id,
      name: b.name,
      code: b.code,
      timezone: b.timezone,
      status: b.status,
      isHeadquarters: b.isHeadquarters,
      createdAt: b.createdAt,
      devices: counts[b.id] ?? { total: 0, online: 0, pending: 0 },
      bridges: bridgesByBranch[b.id] ?? 0,
    }));
  }

  /**
   * The branch at a glance: how today goes, who and what works there. Money
   * and day boundaries match the reports (paid orders created today, in the
   * restaurant's timezone).
   */
  async summary(tenantId: string, branchId: string, access: BranchAccess) {
    if (
      !BranchGuard.canAccessBranchStatic(
        access.role,
        branchId,
        access.primaryBranchId,
        access.allowedBranchIds,
      )
    ) {
      throw new NotFoundException("Branch not found");
    }
    await this.findOrThrow(tenantId, branchId);
    const zone = await getTenantTimezone(this.prisma, tenantId);
    const today = getTenantMidnight(new Date(), zone);
    const here = { tenantId, branchId };
    const [sales, openOrders, tables, staff, devices, terminals, fiscal] =
      await Promise.all([
        this.prisma.order.aggregate({
          where: { ...here, status: "PAID", createdAt: { gte: today } },
          _sum: { finalAmount: true },
          _count: true,
        }),
        this.prisma.order.count({
          where: { ...here, status: { notIn: ["PAID", "CANCELLED"] } },
        }),
        this.prisma.table.groupBy({
          by: ["status"],
          where: here,
          _count: { _all: true },
        }),
        this.prisma.user.count({
          where: {
            tenantId,
            status: "ACTIVE",
            role: { not: UserRole.ADMIN },
            ...PEOPLE_ONLY,
            OR: [
              { primaryBranchId: branchId },
              { branchAssignments: { some: { branchId } } },
            ],
          },
        }),
        this.prisma.device.findMany({
          where: {
            ...here,
            status: { notIn: ["retired", "unprovisioned"] },
          },
          select: { kind: true, status: true },
        }),
        this.prisma.paymentTerminalRecord.count({ where: here }),
        this.prisma.fiscalDeviceRecord.count({ where: here }),
      ]);
    const tally = (kinds: string[]) => {
      const mine = devices.filter((d) => kinds.includes(d.kind));
      return {
        total: mine.length,
        online: mine.filter((d) => d.status === "online").length,
      };
    };
    return {
      today: {
        sales: Number(sales._sum.finalAmount ?? 0),
        orders: sales._count,
        openOrders,
      },
      tables: {
        total: tables.reduce((a, t) => a + t._count._all, 0),
        occupied: tables.find((t) => t.status === "OCCUPIED")?._count._all ?? 0,
      },
      staff,
      kitchenScreens: tally(["kds_screen", "bar_screen"]),
      waiterTablets: tally(["tablet_waiter"]),
      paymentTerminals: terminals,
      fiscalDevices: fiscal,
    };
  }

  /**
   * A branch's local-network topology ("şube içi ağ"): its bridges with the
   * devices behind each, plus the cloud-direct devices (no bridge). Retired
   * rows excluded. The acting tenant must own the branch (findOrThrow → 404).
   */
  async network(tenantId: string, branchId: string, access: BranchAccess) {
    // A branch-restricted MANAGER must not read an unassigned branch's network
    // inventory (serials/hostnames/agent versions). 404 (not 403) so we don't
    // leak which branch ids exist. ADMIN empty allow-list = wildcard.
    if (
      !BranchGuard.canAccessBranchStatic(
        access.role,
        branchId,
        access.primaryBranchId,
        access.allowedBranchIds,
      )
    ) {
      throw new NotFoundException("Branch not found");
    }
    await this.findOrThrow(tenantId, branchId);
    const bridges = await this.prisma.localBridgeAgent.findMany({
      where: { tenantId, branchId, status: { not: "retired" } },
      select: {
        id: true,
        hostname: true,
        productSku: true,
        status: true,
        agentVersion: true,
        lastSeenAt: true,
      },
      orderBy: { createdAt: "asc" },
    });
    const devices = await this.prisma.device.findMany({
      where: { tenantId, branchId, status: { not: "retired" } },
      select: {
        id: true,
        kind: true,
        status: true,
        bridgeId: true,
        serial: true,
        model: true,
        lastSeenAt: true,
      },
      orderBy: [{ bridgeId: "asc" }, { kind: "asc" }],
    });
    const behind: Record<string, typeof devices> = {};
    const cloudDirect: typeof devices = [];
    for (const d of devices) {
      if (d.bridgeId) (behind[d.bridgeId] ??= []).push(d);
      else cloudDirect.push(d);
    }
    return {
      bridges: bridges.map((br) => ({ ...br, devices: behind[br.id] ?? [] })),
      cloudDirect,
    };
  }
}
