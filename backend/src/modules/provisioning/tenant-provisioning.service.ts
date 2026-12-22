import { Injectable, Logger, Optional } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { randomBytes } from "crypto";
import { addDays, addMonths, addYears } from "date-fns";
import * as bcrypt from "bcryptjs";
import { ConfigService } from "@nestjs/config";
import { PrismaService } from "../../prisma/prisma.service";
import { PlanProjectorService } from "../entitlements/plan-projector.service";
import {
  isSubdomainQuarantined,
  randomSubdomainSuffix,
} from "../../common/helpers/subdomain.helper";
import { CoreProvisioningPort } from "../../core-contracts/provisioning/tenant-provisioning.port";
import {
  ProvisionTenantForLeadCommand,
  ProvisionTenantForLeadResult,
  ProvisionedPlanFacts,
  ProvisionedLeadRecord,
  PlanSnapshot,
  CoreProvisioningEmailInUseError,
  CoreProvisioningPlanInvalidError,
  CoreProvisioningSubdomainError,
} from "../../core-contracts/provisioning/tenant-provisioning.types";
import { resolveCountryProfile } from "../../common/country/country.service";

type PlanRow = NonNullable<
  Awaited<ReturnType<PrismaService["subscriptionPlan"]["findUnique"]>>
>;
type LedgerRow = NonNullable<
  Awaited<ReturnType<PrismaService["tenantProvisioningLog"]["findUnique"]>>
>;

/**
 * Fallback signup-commission rate when a plan converts without a readable
 * `commissionRate` (cold seed without the column). Mirrors the historical
 * default that previously lived in MarketingLeadsService.
 */
const DEFAULT_SIGNUP_COMMISSION_RATE = 0.1;

/**
 * CORE-owned implementation of {@link CoreProvisioningPort}. Owns every write
 * to tenant / user / subscription that used to live inside
 * `MarketingLeadsService.convert`. Idempotent on the lead via the
 * `tenant_provisioning_log` ledger so a retried conversion never mints a
 * second tenant.
 */
@Injectable()
export class TenantProvisioningService implements CoreProvisioningPort {
  private readonly logger = new Logger(TenantProvisioningService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    @Optional() private readonly projector?: PlanProjectorService,
  ) {}

  async provisionTenantForLead(
    command: ProvisionTenantForLeadCommand,
  ): Promise<ProvisionTenantForLeadResult> {
    // Idempotent fast-path: a prior provision for this lead returns the same
    // tenant without writing anything.
    const prior = await this.prisma.tenantProvisioningLog.findUnique({
      where: { leadId: command.leadId },
    });
    if (prior) return this.replayResult(prior);

    // CORE owns SubscriptionPlan — validate + read the facts we need.
    let planRow: PlanRow | null = null;
    if (command.plan) {
      planRow = await this.prisma.subscriptionPlan.findUnique({
        where: { id: command.plan.planId },
      });
      if (!planRow || !planRow.isActive) {
        throw new CoreProvisioningPlanInvalidError(command.plan.planId);
      }
    }

    // Pre-flight email-collision check → typed port error instead of a raw P2002.
    const emailCollision = await this.prisma.user.findUnique({
      where: { email: command.admin.email },
      select: { id: true },
    });
    if (emailCollision) {
      throw new CoreProvisioningEmailInUseError(command.admin.email);
    }

    const now = new Date();
    // SECURITY (deep-review H8 + verification follow-up #2): a caller-supplied
    // trialDaysOverride (a marketing offer term, unvalidated upstream) may only
    // REDUCE the plan's server-defined trial — NEVER extend it. Left unbounded
    // it was a grant-before-pay vector: trialDaysOverride=3650 on a paid plan
    // mints a ~10-year free TRIALING subscription (TRIALING grants full paid
    // entitlements). This mirrors auth-provisioning, which trusts only the
    // server-owned plan.trialDays. A plan offering no trial (trialDays=0) can
    // never become trialable via the override -> trialDays clamps to 0 -> the
    // paid-plan guard below rejects the grant-before-pay.
    const planTrialDays = Number(planRow?.trialDays ?? 0);
    const trialDays = planRow
      ? Math.max(
          0,
          Math.min(
            Number(command.plan!.trialDaysOverride ?? planTrialDays),
            planTrialDays,
          ),
        )
      : 0;
    const canTrial = !!planRow && trialDays > 0 && planRow.name !== "FREE";
    const trialStart = canTrial ? now : null;
    const trialEnd = canTrial ? addDays(now, trialDays) : null;
    const currentPeriodEnd = canTrial
      ? (trialEnd as Date)
      : planRow
        ? addMonths(now, 1)
        : addYears(now, 10);
    const subscriptionAmount: Prisma.Decimal | number | null = planRow
      ? (command.plan!.amountOverride ?? planRow.monthlyPrice)
      : null;

    // SECURITY (deep-review H8): never mint a paid, immediately-ACTIVE
    // subscription here — that is grant-before-pay. If a lead is converted
    // onto a paid plan with no trial (canTrial=false) and a positive amount,
    // the tenant would get full paid access for free until the next renewal
    // cycle (PlanFeatureGuard treats ACTIVE as live). A paid plan must either
    // offer a trial or be collected through real PayTR checkout — mirror the
    // register/social loadBusinessPlanOrThrow `trialDays <= 0` guard. FREE
    // plans (amount 0) are unaffected and provision ACTIVE as before.
    // The guard keys on the PLAN's real price, NOT the caller-supplied
    // amountOverride (deep-review H8 + verification follow-up). amountOverride
    // is a marketing-owned offer term (offer.customPrice) with no positivity
    // validation; an amountOverride of 0 — or a negative value — would slip a
    // paid plan past an `amount > 0` check and mint a free (or negative) ACTIVE
    // paid subscription, which plan-projector grants full entitlements for.
    const planIsPaid = !!planRow && Number(planRow.monthlyPrice) > 0;
    if (planIsPaid && !canTrial) {
      throw new CoreProvisioningPlanInvalidError(planRow!.id);
    }
    // A negative override is never valid (no negative-amount subscriptions).
    if (
      planRow &&
      command.plan?.amountOverride != null &&
      Number(command.plan.amountOverride) < 0
    ) {
      throw new CoreProvisioningPlanInvalidError(planRow.id);
    }

    const baseSubdomain = command.tenantName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
    const subdomain = await this.allocateSubdomain(baseSubdomain);

    // Written EXPLICITLY on every tenant this creates — command.countryCode
    // is optional (marketing doesn't send one yet), but resolveCountryProfile
    // always returns a real profile (falling back to DEFAULT_COUNTRY), so the
    // write itself is never left to the Prisma column default.
    const countryProfile = resolveCountryProfile(command.countryCode);

    // Random admin password the rep never sees — delivered to the new owner by
    // marketing's welcome email and rotated on first login.
    const rawPassword = randomBytes(12).toString("base64url");
    const hashedPassword = await bcrypt.hash(rawPassword, this.bcryptCost());

    try {
      const created = await this.prisma.$transaction(async (tx) => {
        const tenant = await tx.tenant.create({
          data: {
            name: command.tenantName,
            subdomain,
            countryCode: countryProfile.code,
            currency: countryProfile.currency,
            timezone: countryProfile.defaultTimezone,
            // v3.3.0 — provisioning no longer seeds featureOverrides.
            //
            // It used to mirror the plan's TRUE flags so PlanFeatureGuard's
            // fallback resolved during the projector's warm-up. Under
            // à-la-carte the projector turns every key in that map into an
            // `override:admin` grant, so the seed would hand a brand-new
            // tenant the entire paid feature set permanently — and the
            // nightly reconcile would keep re-asserting it. The free core is
            // projected from FREE_BASELINE_GRANTS for everyone instead, with
            // no warm-up window to paper over.
            ...(planRow ? { currentPlanId: planRow.id } : {}),
            ...(canTrial && planRow
              ? {
                  trialUsed: true,
                  trialStartedAt: trialStart,
                  trialEndsAt: trialEnd,
                  usedTrialPlanIds: [planRow.id],
                }
              : {}),
          },
        });

        // deep-review H7: every signup path MUST seed a Main branch and
        // point the ADMIN's primaryBranchId at it (new-tenant provisioning
        // parity). Without this the converted tenant has zero branches and a
        // null primaryBranchId, so resolve-primary-branch returns null, the
        // SPA resolves branchId=null, and the api interceptor hard-rejects
        // every branch-scoped request — the documented "null primaryBranchId
        // bricked the app" state. Mirror AuthProvisioningService exactly.
        const mainBranch = await tx.branch.create({
          data: {
            tenantId: tenant.id,
            name: "Main",
            status: "active",
            timezone: countryProfile.defaultTimezone,
            // The first branch is the tenant's Merkez/HQ (central-device home).
            isHeadquarters: true,
          },
          select: { id: true },
        });

        const adminUser = await tx.user.create({
          data: {
            email: command.admin.email,
            password: hashedPassword,
            firstName: command.admin.firstName,
            lastName: command.admin.lastName,
            role: "ADMIN",
            status: "ACTIVE",
            emailVerified: true,
            tenantId: tenant.id,
            primaryBranchId: mainBranch.id,
          },
        });

        let subscriptionId: string | null = null;
        if (planRow && subscriptionAmount != null) {
          const sub = await tx.subscription.create({
            data: {
              tenantId: tenant.id,
              planId: planRow.id,
              status: canTrial ? "TRIALING" : "ACTIVE",
              billingCycle: "MONTHLY",
              paymentProvider: "PAYTR",
              startDate: now,
              currentPeriodStart: now,
              currentPeriodEnd,
              isTrialPeriod: canTrial,
              trialStart,
              trialEnd,
              amount: subscriptionAmount,
              currency: planRow.currency,
              cancelAtPeriodEnd: false,
            },
          });
          subscriptionId = sub.id;
        }

        // Ledger: durable idempotency + reconciliation anchor. Unique on leadId
        // AND idempotencyKey, so a racing double-provision throws P2002 and the
        // catch below converges on the winner's tenant.
        await tx.tenantProvisioningLog.create({
          data: {
            leadId: command.leadId,
            idempotencyKey: command.idempotencyKey,
            tenantId: tenant.id,
            adminUserId: adminUser.id,
            subscriptionId,
          },
        });

        return {
          tenantId: tenant.id,
          adminUserId: adminUser.id,
          subscriptionId,
        };
      });

      // Post-commit: project the free core now. A new tenant fires no
      // subscription/add-on event, so otherwise it would sit with zero
      // entitlement rows until the nightly reconcile. Best-effort.
      if (this.projector) {
        await this.projector
          .projectTenant(created.tenantId)
          .catch((e) =>
            this.logger.warn(
              `Free-core projection failed for tenant=${created.tenantId}: ${(e as Error).message}`,
            ),
          );
      }

      return {
        tenantId: created.tenantId,
        adminUserId: created.adminUserId,
        subscriptionId: created.subscriptionId,
        subdomain,
        adminTempPassword: rawPassword,
        planFacts: this.planFacts(planRow),
        created: true,
      };
    } catch (err) {
      // A concurrent provision for the same lead won the ledger's unique
      // constraint (or the subdomain / admin-email unique index). Re-read the
      // ledger and return the winner's tenant — idempotent, no second tenant.
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === "P2002"
      ) {
        const winner = await this.prisma.tenantProvisioningLog.findUnique({
          where: { leadId: command.leadId },
        });
        if (winner) return this.replayResult(winner);
      }
      throw err;
    }
  }

  private planFacts(planRow: PlanRow | null): ProvisionedPlanFacts | null {
    if (!planRow) return null;
    return {
      monthlyPrice: Number(planRow.monthlyPrice),
      commissionRate:
        planRow.commissionRate != null
          ? Number(planRow.commissionRate)
          : DEFAULT_SIGNUP_COMMISSION_RATE,
      planCode: planRow.name,
    };
  }

  /**
   * Rebuild the result for an already-provisioned lead. The temp password is
   * intentionally empty (it was delivered on the first call); marketing only
   * sends the welcome email when `created === true`.
   */
  private async replayResult(
    log: LedgerRow,
  ): Promise<ProvisionTenantForLeadResult> {
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: log.tenantId },
      select: { subdomain: true },
    });
    const planFacts = await this.planFactsForSubscription(log.subscriptionId);

    return {
      tenantId: log.tenantId,
      adminUserId: log.adminUserId,
      subscriptionId: log.subscriptionId,
      subdomain: tenant?.subdomain ?? "",
      adminTempPassword: "",
      planFacts,
      created: false,
    };
  }

  async listProvisionedLeads(
    createdAfter: Date,
    createdBefore: Date,
  ): Promise<ProvisionedLeadRecord[]> {
    const logs = await this.prisma.tenantProvisioningLog.findMany({
      where: { createdAt: { gte: createdAfter, lte: createdBefore } },
      select: { leadId: true, tenantId: true, subscriptionId: true },
    });
    const records: ProvisionedLeadRecord[] = [];
    for (const log of logs) {
      records.push({
        leadId: log.leadId,
        tenantId: log.tenantId,
        planFacts: await this.planFactsForSubscription(log.subscriptionId),
      });
    }
    return records;
  }

  async describePlan(planId: string): Promise<PlanSnapshot | null> {
    const plan = await this.prisma.subscriptionPlan.findUnique({
      where: { id: planId },
      select: {
        name: true,
        displayName: true,
        monthlyPrice: true,
        currency: true,
      },
    });
    if (!plan) return null;
    return {
      planCode: plan.name,
      planName: plan.displayName,
      monthlyPrice: Number(plan.monthlyPrice),
      currency: plan.currency,
    };
  }

  /** Plan facts (commission basis) for a provisioned subscription, or null. */
  private async planFactsForSubscription(
    subscriptionId: string | null,
  ): Promise<ProvisionedPlanFacts | null> {
    if (!subscriptionId) return null;
    const sub = await this.prisma.subscription.findUnique({
      where: { id: subscriptionId },
      select: {
        plan: {
          select: { monthlyPrice: true, commissionRate: true, name: true },
        },
      },
    });
    if (!sub?.plan) return null;
    return {
      monthlyPrice: Number(sub.plan.monthlyPrice),
      commissionRate:
        sub.plan.commissionRate != null
          ? Number(sub.plan.commissionRate)
          : DEFAULT_SIGNUP_COMMISSION_RATE,
      planCode: sub.plan.name,
    };
  }

  /**
   * Pick a free subdomain for the converted tenant. Moved verbatim from
   * MarketingLeadsService.allocateSubdomain — it reads the core `tenants`
   * table, so it must live on the core side of the boundary.
   */
  private async allocateSubdomain(base: string): Promise<string> {
    const baseClean = base || "restaurant";
    const preferredTaken =
      (await isSubdomainQuarantined(this.prisma, baseClean)) ||
      (await this.prisma.tenant.findUnique({
        where: { subdomain: baseClean },
      }));
    if (!preferredTaken) return baseClean;
    for (let i = 0; i < 5; i += 1) {
      const candidate = `${baseClean}-${randomSubdomainSuffix()}`;
      const taken =
        (await isSubdomainQuarantined(this.prisma, candidate)) ||
        (await this.prisma.tenant.findUnique({
          where: { subdomain: candidate },
        }));
      if (!taken) return candidate;
    }
    throw new CoreProvisioningSubdomainError();
  }

  private bcryptCost(): number {
    const raw = this.config.get<string>("BCRYPT_COST");
    const parsed = raw ? parseInt(raw, 10) : NaN;
    return Number.isFinite(parsed) && parsed >= 10 && parsed <= 15
      ? parsed
      : 12;
  }
}
