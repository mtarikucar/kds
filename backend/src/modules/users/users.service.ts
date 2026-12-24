import { PEOPLE_ONLY } from "../../common/constants/device-account";
import {
  Injectable,
  Logger,
  NotFoundException,
  ConflictException,
  BadRequestException,
  ForbiddenException,
  Inject,
  forwardRef,
} from "@nestjs/common";
import * as bcrypt from "bcryptjs";
import { Prisma } from "@prisma/client";
import { ConfigService } from "@nestjs/config";
import { PrismaService } from "../../prisma/prisma.service";
import { CreateUserDto } from "./dto/create-user.dto";
import { UpdateUserDto } from "./dto/update-user.dto";
import { UpdateProfileDto, UpdateEmailDto } from "./dto/update-profile.dto";
import { AuthService } from "../auth/auth.service";
import {
  UserRole,
  isHardRestrictedRole,
} from "../../common/constants/roles.enum";
import { EntitlementService } from "../entitlements/entitlement.service";

const LIST_SELECT = {
  id: true,
  email: true,
  firstName: true,
  lastName: true,
  role: true,
  status: true,
  tenantId: true,
  approvedAt: true,
  approvedById: true,
  approvedBy: {
    select: { id: true, firstName: true, lastName: true, email: true },
  },
  reactivatedAt: true,
  reactivatedById: true,
  createdAt: true,
  updatedAt: true,
} as const;

export interface UserListFilters {
  status?: string;
  role?: string;
  search?: string;
  page?: number;
  limit?: number;
}

@Injectable()
export class UsersService {
  private readonly logger = new Logger(UsersService.name);

  constructor(
    private prisma: PrismaService,
    private configService: ConfigService,
    @Inject(forwardRef(() => AuthService))
    private authService: AuthService,
    // v2.8.90: maxUsers cap reads now route through the entitlement
    // engine so add-on capacity grants (extra users / kds seats) are
    // honoured. Pre-v2.8.90 `subscription.plan.maxUsers` was read
    // directly at three call sites (create, approve, reactivate),
    // bypassing both override and add-on SUM.
    private entitlements: EntitlementService,
  ) {}

  /**
   * v2.8.90 — resolve the effective maxUsers cap for this tenant.
   * Engine wins when populated; falls back to the plan column on
   * empty engine (projector race / brand-new tenant).
   */
  private async resolveMaxUsers(
    tenantId: string,
    planMaxUsers: number,
  ): Promise<number> {
    const set = await this.entitlements.getForTenant(tenantId, null);
    const engineLimit = set.limits["limit.maxUsers"];
    if (typeof engineLimit === "number") return engineLimit;
    return planMaxUsers;
  }

  private bcryptCost(): number {
    const raw = this.configService.get<string>("BCRYPT_COST");
    const parsed = raw ? parseInt(raw, 10) : NaN;
    return Number.isFinite(parsed) && parsed >= 10 && parsed <= 15
      ? parsed
      : 12;
  }

  /**
   * Count active ADMINs in a tenant, excluding an optional user id
   * (the one we're about to demote / deactivate). Used to block the
   * "orphan tenant" case where the last admin loses admin powers.
   */
  private async countActiveAdminsExcept(
    tenantId: string,
    excludeUserId?: string,
  ): Promise<number> {
    return this.prisma.user.count({
      where: {
        tenantId,
        role: UserRole.ADMIN,
        status: "ACTIVE",
        ...(excludeUserId ? { NOT: { id: excludeUserId } } : {}),
      },
    });
  }

  private async assertNotLastAdmin(
    targetUserId: string,
    tenantId: string,
  ): Promise<void> {
    const target = await this.prisma.user.findFirst({
      where: { id: targetUserId, tenantId },
      select: { role: true, status: true },
    });
    if (!target) return;
    if (target.role !== UserRole.ADMIN || target.status !== "ACTIVE") return;
    const otherAdmins = await this.countActiveAdminsExcept(
      tenantId,
      targetUserId,
    );
    if (otherAdmins === 0) {
      throw new BadRequestException(
        "Cannot demote or deactivate the last active admin of this restaurant",
      );
    }
  }

  async create(
    createUserDto: CreateUserDto,
    tenantId: string,
    actor: { id: string; role: string },
    // The acting admin's current branch scope (X-Branch-Id). Front-line roles
    // (WAITER/KITCHEN/COURIER) REQUIRE a primaryBranchId — the DB CHECK
    // `users_restricted_role_requires_primary_branch` rejects the insert
    // otherwise — so we pin them to this branch (falling back to the tenant's
    // first active branch). Without it, "Add Staff" crashed with an opaque 500.
    scopeBranchId?: string,
  ) {
    // A MANAGER must not be able to mint an ADMIN — that would be a
    // privilege escalation. Only an existing ADMIN can create ADMINs.
    if (
      createUserDto.role === UserRole.ADMIN &&
      actor.role !== UserRole.ADMIN
    ) {
      throw new ForbiddenException("Only an ADMIN can create another ADMIN");
    }

    const existingUser = await this.prisma.user.findUnique({
      where: { email: createUserDto.email },
    });
    if (existingUser) {
      // Generic message — prevents cross-tenant email enumeration.
      throw new ConflictException("Email is not available");
    }

    const hashedPassword = await bcrypt.hash(
      createUserDto.password,
      this.bcryptCost(),
    );

    // Enforce the subscription's maxUsers cap. Without this, an ADMIN
    // on a 3-user plan can mint 100 users — reactivateUser already
    // checks it, this path used to bypass entirely. The cap check +
    // insert must share a transaction so two concurrent creates can't
    // both observe "below cap" and both succeed past the limit;
    // PAST_DUE counts as live (same grace-window logic as
    // PlanFeatureGuard / reactivateUser).
    return this.prisma.$transaction(async (tx) => {
      const subscription = await tx.subscription.findFirst({
        where: { tenantId, status: { in: ["ACTIVE", "TRIALING", "PAST_DUE"] } },
        include: { plan: true },
      });
      if (subscription?.plan) {
        const effectiveMax = await this.resolveMaxUsers(
          tenantId,
          subscription.plan.maxUsers,
        );
        if (effectiveMax !== -1) {
          const activeCount = await tx.user.count({
            where: { tenantId, status: "ACTIVE", ...PEOPLE_ONLY },
          });
          if (activeCount >= effectiveMax) {
            throw new ForbiddenException(
              `User limit reached (${effectiveMax}). Users are unlimited in every package, so this account has a capacity override — please contact support.`,
            );
          }
        }
      }

      // Restricted roles (WAITER/KITCHEN/COURIER) must land on a concrete
      // branch or the users_restricted_role_requires_primary_branch CHECK
      // rejects the INSERT (previously surfaced as an opaque 500). Prefer the
      // admin's current branch scope; fall back to the tenant's first active
      // branch (mirrors auth registration). ADMIN/MANAGER stay branch-less
      // (they roam; the CHECK exempts them).
      let primaryBranchId: string | null = null;
      if (isHardRestrictedRole(createUserDto.role)) {
        if (scopeBranchId) {
          const inTenant = await tx.branch.findFirst({
            where: { id: scopeBranchId, tenantId, status: "active" },
            select: { id: true },
          });
          primaryBranchId = inTenant?.id ?? null;
        }
        if (!primaryBranchId) {
          const firstBranch = await tx.branch.findFirst({
            where: { tenantId, status: "active" },
            orderBy: { createdAt: "asc" },
            select: { id: true },
          });
          if (!firstBranch) {
            throw new BadRequestException(
              "Tenant has no active branch — add a branch before creating front-line staff (waiter/kitchen/courier).",
            );
          }
          primaryBranchId = firstBranch.id;
        }
      }

      const created = await tx.user.create({
        data: {
          email: createUserDto.email,
          password: hashedPassword,
          firstName: createUserDto.firstName,
          lastName: createUserDto.lastName,
          role: createUserDto.role,
          hourlyRate: createUserDto.hourlyRate ?? null,
          // Admin/Manager-created accounts are already vetted — skip the
          // PENDING_APPROVAL flow used by public self-registration.
          status: "ACTIVE",
          tenantId,
          primaryBranchId,
        },
        select: LIST_SELECT,
      });

      // Restricted roles get an explicit allow-list row equal to their primary
      // branch (mirrors auth-provisioning.createUserWithAssignment) so the
      // admin branch view is uniform across roles.
      if (primaryBranchId && isHardRestrictedRole(createUserDto.role)) {
        await tx.userBranchAssignment.create({
          data: { userId: created.id, branchId: primaryBranchId, tenantId },
        });
      }

      return created;
    });
  }

  /**
   * Iter-74: the search filter feeds Prisma's `contains` (ILIKE) directly.
   * Without a length cap an admin (or a compromised admin token, or a
   * naive script with a runaway loop) can post a 1MB search string and
   * make Postgres do a full-scan ILIKE on every user row. 200 covers
   * any realistic "find Mehmet" UI; longer needles aren't a legitimate
   * use case here.
   */
  private static readonly USER_SEARCH_MAX_LEN = 200;
  /**
   * Allowed values for the status/role @Query filters. Matches the
   * canonical roles.enum.ts + the User.status state machine. Unknown
   * values used to fall through to Prisma and silently no-match —
   * 400ing instead surfaces typos at the admin UI rather than leaving
   * the operator wondering why the filter returned zero rows.
   *
   * v3.2.x fix: this used to contain "PENDING" (a typo — the value the
   * app actually writes is "PENDING_APPROVAL", set at signup for a
   * non-owner account and read back in approveUser/rejectUser) and
   * "SUSPENDED", which is never written to User.status at all (it's a
   * Tenant.status value — see TenantStatus). A `?status=PENDING_APPROVAL`
   * query 400'd today; masked only because the admin UI filters
   * client-side instead of relying on this query param. Verified via
   * `grep -rn '"status:' users.service.ts / auth.service.ts /
   * auth-provisioning.service.ts` — the only User.status literals ever
   * written are ACTIVE, INACTIVE, PENDING_APPROVAL, and REJECTED (the
   * rejectUser() soft-delete tombstone).
   */
  private static readonly USER_STATUS_ALLOW = new Set([
    "ACTIVE",
    "INACTIVE",
    "PENDING_APPROVAL",
    "REJECTED",
  ]);

  async findAll(tenantId: string, filters: UserListFilters = {}) {
    const page = Math.max(1, filters.page ?? 1);
    const limit = Math.min(100, Math.max(1, filters.limit ?? 50));

    if (filters.status && !UsersService.USER_STATUS_ALLOW.has(filters.status)) {
      throw new BadRequestException(
        `status must be one of: ${[...UsersService.USER_STATUS_ALLOW].join(", ")}`,
      );
    }
    if (
      filters.role &&
      !Object.values(UserRole).includes(filters.role as UserRole)
    ) {
      throw new BadRequestException(
        `role must be one of: ${Object.values(UserRole).join(", ")}`,
      );
    }
    if (
      filters.search &&
      filters.search.length > UsersService.USER_SEARCH_MAX_LEN
    ) {
      throw new BadRequestException(
        `search must be ${UsersService.USER_SEARCH_MAX_LEN} chars or less`,
      );
    }

    const where: Prisma.UserWhereInput = { tenantId, ...PEOPLE_ONLY };
    if (filters.status) where.status = filters.status;
    if (filters.role) where.role = filters.role;
    if (filters.search) {
      where.OR = [
        { firstName: { contains: filters.search, mode: "insensitive" } },
        { lastName: { contains: filters.search, mode: "insensitive" } },
        { email: { contains: filters.search, mode: "insensitive" } },
      ];
    }

    const [data, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        select: LIST_SELECT,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.user.count({ where }),
    ]);

    return {
      data,
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async findOne(id: string, tenantId: string) {
    const user = await this.prisma.user.findFirst({
      where: { id, tenantId },
      select: LIST_SELECT,
    });

    if (!user) {
      throw new NotFoundException(`User with ID ${id} not found`);
    }

    return user;
  }

  async update(
    id: string,
    dto: UpdateUserDto,
    tenantId: string,
    actor: { id: string; role: string },
  ) {
    const existing = await this.prisma.user.findFirst({
      where: { id, tenantId },
      select: { id: true, role: true, email: true, status: true },
    });
    if (!existing) {
      throw new NotFoundException(`User with ID ${id} not found`);
    }

    // Security (audit 2026-07): a lower-privileged actor must not mutate an
    // ADMIN target. The role-change block below gates only the ROLE field on
    // the actor's role — credential fields (password/email) and status were
    // ungated, so a MANAGER could PATCH an ADMIN's password, revoke its
    // sessions, and log in as that admin (full account takeover). Block any
    // sub-ADMIN actor from writing to an ADMIN target regardless of field.
    if (existing.role === UserRole.ADMIN && actor.role !== UserRole.ADMIN) {
      throw new ForbiddenException(
        "Only an ADMIN can modify another ADMIN account",
      );
    }

    // Role changes are privileged: only ADMIN can do them, and nobody can
    // change their own role (avoids "MANAGER promotes self to ADMIN").
    if (dto.role !== undefined && dto.role !== existing.role) {
      if (actor.role !== UserRole.ADMIN) {
        throw new ForbiddenException("Only ADMIN can change roles");
      }
      if (actor.id === id) {
        throw new ForbiddenException("You cannot change your own role");
      }
      // If the target is currently the only active admin, don't demote.
      if (
        existing.role === UserRole.ADMIN &&
        dto.role !== UserRole.ADMIN &&
        existing.status === "ACTIVE"
      ) {
        const otherAdmins = await this.countActiveAdminsExcept(tenantId, id);
        if (otherAdmins === 0) {
          throw new BadRequestException(
            "Cannot demote the last active admin of this restaurant",
          );
        }
      }
    }

    if (dto.email && dto.email !== existing.email) {
      const collision = await this.prisma.user.findUnique({
        where: { email: dto.email },
      });
      if (collision && collision.id !== id) {
        throw new ConflictException("Email is not available");
      }
    }

    // Build the update object explicitly — never spread the DTO into
    // Prisma data, since future DTO fields would silently become updatable.
    const data: Prisma.UserUpdateInput = {};
    if (dto.email !== undefined) data.email = dto.email;
    if (dto.firstName !== undefined) data.firstName = dto.firstName;
    if (dto.lastName !== undefined) data.lastName = dto.lastName;
    if (dto.role !== undefined) data.role = dto.role;
    if (dto.hourlyRate !== undefined) data.hourlyRate = dto.hourlyRate;
    if (dto.password !== undefined) {
      data.password = await bcrypt.hash(dto.password, this.bcryptCost());
    }

    // If we're flipping a credential (password) or the login identifier
    // (email), bump tokenVersion and revoke every refresh token for the
    // target. Without this, the user whose password an admin just reset
    // would still be usable on their old sessions until JWT exp.
    const credentialChanged =
      dto.password !== undefined ||
      (dto.email !== undefined && dto.email !== existing.email);
    if (credentialChanged) {
      data.tokenVersion = { increment: 1 };
    }

    return this.prisma.$transaction(async (tx) => {
      // Compound WHERE with tenantId guards against IDOR even if the
      // pre-check above is regressed in the future. The pattern mirrors
      // stock-management B41-B45 — `updateMany` + count check is the
      // canonical defence-in-depth idiom in this codebase.
      const result = await tx.user.updateMany({
        where: { id, tenantId },
        data,
      });
      if (result.count === 0) {
        throw new NotFoundException(`User with ID ${id} not found`);
      }
      const updated = await tx.user.findUnique({
        where: { id },
        select: LIST_SELECT,
      });
      if (credentialChanged) {
        await tx.refreshToken.updateMany({
          where: { userId: id, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }

      // Audit trail for privileged user-record changes. Role bumps and
      // credential rotations are the standard "what changed and who did
      // it" forensic questions, so they need to land in user_activities.
      if (dto.role !== undefined && dto.role !== existing.role) {
        await tx.userActivity.create({
          data: {
            userId: id,
            tenantId,
            action: "ROLE_CHANGED",
            metadata: {
              by: actor.id,
              from: existing.role,
              to: dto.role,
            },
          },
        });
      }
      if (credentialChanged) {
        await tx.userActivity.create({
          data: {
            userId: id,
            tenantId,
            action: "CREDENTIAL_CHANGED",
            metadata: {
              by: actor.id,
              fields: [
                dto.password !== undefined ? "password" : null,
                dto.email !== undefined && dto.email !== existing.email
                  ? "email"
                  : null,
              ].filter(Boolean),
            },
          },
        });
      }
      return updated;
    });
  }

  async remove(
    id: string,
    tenantId: string,
    actor: { id: string; role: string },
  ) {
    if (id === actor.id) {
      throw new BadRequestException("You cannot delete your own account");
    }

    const target = await this.prisma.user.findFirst({
      where: { id, tenantId },
      select: { id: true, email: true, role: true, status: true },
    });
    if (!target) {
      throw new NotFoundException(`User with ID ${id} not found`);
    }

    // Security (audit 2026-07): mirror update()'s privilege boundary — a
    // MANAGER must not be able to deactivate an ADMIN (it would revoke the
    // admin's sessions and lock them out). Only an ADMIN removes an ADMIN.
    if (target.role === UserRole.ADMIN && actor.role !== UserRole.ADMIN) {
      throw new ForbiddenException(
        "Only an ADMIN can deactivate another ADMIN account",
      );
    }

    // Cannot deactivate the only remaining active admin.
    await this.assertNotLastAdmin(id, tenantId);

    // Soft delete. Tombstone the email so the same address can be used
    // to sign up again (global uniqueness otherwise blocks re-hires and
    // role-based addresses like info@restaurant.com).
    const tombstonedEmail = target.email.endsWith("@tombstone.kds")
      ? target.email
      : `${target.email}+deleted-${id}@tombstone.kds`;

    // Deactivation revokes every live session: JwtStrategy rejects non-
    // ACTIVE users, but a stolen refresh token could still be replayed
    // against the tenant realm unless we invalidate it here.
    return this.prisma.$transaction(async (tx) => {
      // Defence-in-depth tenant filter (see B41 pattern).
      const claim = await tx.user.updateMany({
        where: { id, tenantId },
        data: {
          status: "INACTIVE",
          email: tombstonedEmail,
          tokenVersion: { increment: 1 },
        },
      });
      if (claim.count === 0) {
        throw new NotFoundException(`User with ID ${id} not found`);
      }
      const updated = await tx.user.findUnique({
        where: { id },
        select: {
          id: true,
          email: true,
          firstName: true,
          lastName: true,
          role: true,
          status: true,
        },
      });
      await tx.refreshToken.updateMany({
        where: { userId: id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      return updated;
    });
  }

  /**
   * Update current user's profile
   */
  async updateProfile(userId: string, updateProfileDto: UpdateProfileDto) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
    });

    if (!user) {
      throw new NotFoundException("User not found");
    }

    return this.prisma.user.update({
      where: { id: userId },
      data: updateProfileDto,
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        phone: true,
        avatar: true,
        role: true,
        status: true,
        emailVerified: true,
        tenantId: true,
        createdAt: true,
        updatedAt: true,
      },
    });
  }

  /**
   * Update user email (requires password confirmation)
   */
  async updateEmail(userId: string, updateEmailDto: UpdateEmailDto) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
    });

    if (!user) {
      throw new NotFoundException("User not found");
    }

    const isPasswordValid = await bcrypt.compare(
      updateEmailDto.currentPassword,
      user.password,
    );
    if (!isPasswordValid) {
      throw new BadRequestException("Current password is incorrect");
    }

    const existing = await this.prisma.user.findUnique({
      where: { email: updateEmailDto.email },
    });
    if (existing && existing.id !== userId) {
      throw new ConflictException("Email is not available");
    }

    const updatedUser = await this.prisma.$transaction(async (tx) => {
      const u = await tx.user.update({
        where: { id: userId },
        data: {
          email: updateEmailDto.email,
          emailVerified: false,
          // Email changed → force-logout every existing session. Without
          // this, a compromised old email+password could keep a token
          // alive after the legitimate owner moved to a new email.
          tokenVersion: { increment: 1 },
        },
        select: {
          id: true,
          email: true,
          firstName: true,
          lastName: true,
          phone: true,
          avatar: true,
          role: true,
          status: true,
          emailVerified: true,
          tenantId: true,
          createdAt: true,
          updatedAt: true,
        },
      });
      await tx.refreshToken.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      return u;
    });

    try {
      await this.authService.sendEmailVerification(userId);
    } catch (error) {
      this.logger.error(
        "Failed to send verification email after email update",
        error as any,
      );
    }

    return updatedUser;
  }

  async getMyProfile(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        phone: true,
        avatar: true,
        role: true,
        status: true,
        emailVerified: true,
        lastLogin: true,
        tenantId: true,
        tenant: {
          select: {
            id: true,
            name: true,
            subdomain: true,
            status: true,
          },
        },
        createdAt: true,
        updatedAt: true,
      },
    });

    if (!user) {
      throw new NotFoundException("User not found");
    }

    return user;
  }

  /**
   * Approve a pending user. Uses a conditional updateMany so two admins
   * racing to approve the same user don't both flip approvedById — only
   * the first write sees status=PENDING_APPROVAL.
   *
   * The maxUsers plan cap is enforced INSIDE the transaction: without
   * it, approval could push the tenant past their billing tier (the
   * self-signup path queues users as PENDING_APPROVAL, which doesn't
   * count toward maxUsers — but the approval step previously didn't
   * check either, so the cap was a no-op for any tenant that grew via
   * self-signup + admin approve).
   */
  async approveUser(userId: string, approverId: string, tenantId: string) {
    return this.prisma.$transaction(async (tx) => {
      const subscription = await tx.subscription.findFirst({
        where: { tenantId, status: { in: ["ACTIVE", "TRIALING", "PAST_DUE"] } },
        include: { plan: true },
      });
      let effectiveMax: number | null = null;
      if (subscription?.plan) {
        effectiveMax = await this.resolveMaxUsers(
          tenantId,
          subscription.plan.maxUsers,
        );
      }
      if (effectiveMax !== null && effectiveMax !== -1) {
        const activeCount = await tx.user.count({
          where: { tenantId, status: "ACTIVE", ...PEOPLE_ONLY },
        });
        if (activeCount >= effectiveMax) {
          throw new ForbiddenException(
            `User limit reached (${effectiveMax}). Users are unlimited in every package, so this account has a capacity override — deactivate another user before approving, or contact support.`,
          );
        }
      }

      const result = await tx.user.updateMany({
        where: {
          id: userId,
          tenantId,
          status: "PENDING_APPROVAL",
        },
        data: {
          status: "ACTIVE",
          approvedAt: new Date(),
          approvedById: approverId,
        },
      });

      if (result.count === 0) {
        throw new NotFoundException("Onay bekleyen kullanıcı bulunamadı");
      }

      return tx.user.findUnique({
        where: { id: userId },
        select: LIST_SELECT,
      });
    });
  }

  /**
   * Reactivate an inactive user. Re-checks the plan's maxUsers limit
   * inside a transaction (the guard pre-check is TOCTOU-racy when two
   * reactivations happen concurrently).
   */
  async reactivateUser(userId: string, tenantId: string, actorId: string) {
    return this.prisma.$transaction(async (tx) => {
      const target = await tx.user.findFirst({
        where: { id: userId, tenantId, status: "INACTIVE" },
      });
      if (!target) {
        throw new NotFoundException("Pasif kullanıcı bulunamadı");
      }

      // PAST_DUE counts as live (grace window) to stay consistent with
      // PlanFeatureGuard, otherwise CRUD breaks while the feature gate
      // still says "you can do this".
      const subscription = await tx.subscription.findFirst({
        where: { tenantId, status: { in: ["ACTIVE", "TRIALING", "PAST_DUE"] } },
        include: { plan: true },
      });
      if (!subscription?.plan) {
        throw new ForbiddenException("No active subscription found");
      }
      const effectiveMax = await this.resolveMaxUsers(
        tenantId,
        subscription.plan.maxUsers,
      );
      if (effectiveMax !== -1) {
        const activeCount = await tx.user.count({
          where: { tenantId, status: "ACTIVE", ...PEOPLE_ONLY },
        });
        if (activeCount >= effectiveMax) {
          throw new ForbiddenException(
            `User limit reached (${effectiveMax}). Users are unlimited in every package, so this account has a capacity override — please contact support.`,
          );
        }
      }

      // Restore the original email if it was tombstoned during soft-delete.
      const emailUpdate = target.email.includes("+deleted-")
        ? { email: target.email.replace(/\+deleted-[^@]+@tombstone\.kds$/, "") }
        : {};

      return tx.user.update({
        where: { id: userId },
        data: {
          status: "ACTIVE",
          reactivatedAt: new Date(),
          reactivatedById: actorId,
          // Stale approval data is cleared so audit reflects "reactivation,
          // not original approval."
          approvedAt: null,
          approvedById: null,
          ...emailUpdate,
        },
        select: LIST_SELECT,
      });
    });
  }

  /**
   * Reject a pending user via soft delete (status REJECTED + tombstone
   * email). Hard delete would break FK relations if any related row exists.
   */
  async rejectUser(userId: string, tenantId: string) {
    const target = await this.prisma.user.findFirst({
      where: { id: userId, tenantId, status: "PENDING_APPROVAL" },
      select: { id: true, email: true },
    });
    if (!target) {
      throw new NotFoundException("Onay bekleyen kullanıcı bulunamadı");
    }

    const tombstonedEmail = target.email.endsWith("@tombstone.kds")
      ? target.email
      : `${target.email}+rejected-${userId}@tombstone.kds`;

    // Defence-in-depth: compound WHERE prevents IDOR even if the
    // pre-check above is later regressed. Status filter also serializes
    // concurrent reject calls — only the first one transitions the row.
    const claim = await this.prisma.user.updateMany({
      where: { id: userId, tenantId, status: "PENDING_APPROVAL" },
      data: {
        status: "REJECTED",
        email: tombstonedEmail,
      },
    });
    if (claim.count === 0) {
      throw new NotFoundException("Onay bekleyen kullanıcı bulunamadı");
    }
    return this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        status: true,
      },
    });
  }
}
