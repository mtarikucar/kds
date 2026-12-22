import { Injectable, Logger, Optional } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { addDays } from "date-fns";
import * as Sentry from "@sentry/node";
import { PrismaService } from "../../../prisma/prisma.service";
import { PlanProjectorService } from "../../entitlements/plan-projector.service";
import { EntitlementService } from "../../entitlements/entitlement.service";
import { PRO_TRIAL_SOURCE, proTrialGrants } from "../../entitlements/pro-trial";
import { EmailService } from "../../../common/services/email.service";
import {
  HARD_RESTRICTED_ROLES,
  UserRole,
} from "../../../common/constants/roles.enum";
import { PaymentProvider } from "../../../common/constants/subscription.enum";
import {
  isSubdomainQuarantined,
  randomSubdomainSuffix,
} from "../../../common/helpers/subdomain.helper";
import {
  ResourceAlreadyExistsException,
  ResourceNotFoundException,
} from "../../../common/exceptions";
import { resolveCountryProfile } from "../../../common/country/country.service";
import { DEFAULT_COUNTRY } from "../../../common/country/country-profile.const";

/**
 * Parameters for the shared user-creation step. Mirrors the closure the
 * original AuthService.register defined inline; lifted here so both the
 * new-tenant (scenario 1) and join (scenario 2) paths share one user
 * `data`/`select` shape and the same restricted-role allow-list rule.
 */
export interface CreateUserParams {
  email: string;
  hashedPassword: string;
  firstName: string;
  lastName: string;
  userRole: UserRole;
  userStatus: string;
  // Required at registration (PayTR checkout needs it); normalized to E.164
  // by RegisterDto's @NormalizePhone before it reaches here.
  phone: string;
}

/**
 * AuthProvisioningService — owns tenant + subscription + branch + user
 * creation. The tenant/subscription/branch/user writes accept a transaction
 * client (`tx`) so the caller controls the rollback boundary: register()'s
 * scenario 1 threads ITS OWN $transaction in so a user.create failure rolls
 * back the tenant (no orphan tenant / consumed subdomain). The P2002 ->
 * ResourceAlreadyExistsException mapping covering the whole tx (including
 * user.create) is preserved in the caller; the social path keeps its own
 * mapping here.
 *
 * Extracted verbatim from AuthService — the tenant/subscription/branch data
 * shapes, the trial bookkeeping, and the featureOverrides seed are
 * byte-for-byte identical.
 */
@Injectable()
export class AuthProvisioningService {
  private readonly logger = new Logger(AuthProvisioningService.name);

  constructor(
    private prisma: PrismaService,
    // Optional so the service stays constructable bare in unit tests and in
    // AuthService's in-place fallback wiring.
    @Optional() private readonly projector?: PlanProjectorService,
    @Optional() private readonly email?: EmailService,
    @Optional() private readonly entitlements?: EntitlementService,
  ) {}

  /**
   * Tell the operator a new restaurant just signed up.
   *
   * With zero customers every signup is a lead, and the system used to stay
   * silent: a real restaurant registered, verified its email and left three
   * minutes later without anyone noticing. Goes to ADMIN_EMAIL (the same
   * inbox the contact form uses) with the details needed to call them back.
   *
   * Best-effort and never awaited by the signup path's success: a mail
   * failure must not fail the registration.
   */
  async announceNewTenant(tenantId: string, via: string): Promise<void> {
    if (!this.email) return;
    try {
      const tenant = await this.prisma.tenant.findUnique({
        where: { id: tenantId },
        select: { name: true, subdomain: true, createdAt: true },
      });
      const admin = await this.prisma.user.findFirst({
        where: { tenantId, role: UserRole.ADMIN },
        orderBy: { createdAt: "asc" },
        select: { firstName: true, lastName: true, email: true, phone: true },
      });
      if (!tenant || !admin) return;
      await this.email.sendEmail({
        to: process.env.ADMIN_EMAIL || "contact@hummytummy.com",
        subject: `Yeni kayıt: ${tenant.name}`,
        template: "new-signup-admin",
        context: {
          restaurantName: tenant.name,
          subdomain: tenant.subdomain,
          contactName:
            `${admin.firstName ?? ""} ${admin.lastName ?? ""}`.trim(),
          email: admin.email,
          phone: admin.phone ?? "-",
          via,
          createdAt: tenant.createdAt.toLocaleString("tr-TR", {
            timeZone: "Europe/Istanbul",
          }),
        },
      });
    } catch (err) {
      this.logger.warn(
        `New-signup notification failed for tenant=${tenantId}: ${(err as Error).message}`,
      );
    }
    await this.sendWelcome(tenantId);
  }

  /**
   * Welcome e-mail to the business owner, right at signup: the three steps
   * to a first order (the same three the app's setup checklist and the
   * day-1/day-4 setup reminders use) and a human to call. The template
   * existed for a long time but nothing ever sent it.
   */
  private async sendWelcome(tenantId: string): Promise<void> {
    if (!this.email) return;
    try {
      const tenant = await this.prisma.tenant.findUnique({
        where: { id: tenantId },
        select: { name: true },
      });
      const admin = await this.prisma.user.findFirst({
        where: { tenantId, role: UserRole.ADMIN },
        orderBy: { createdAt: "asc" },
        select: { firstName: true, email: true },
      });
      if (!tenant || !admin) return;
      const appUrl = (
        process.env.FRONTEND_URL || "https://hummytummy.com"
      ).replace(/\/+$/, "");
      await this.email.sendEmail({
        to: admin.email,
        subject: `${tenant.name} HummyTummy'de hazır — ilk siparişe 3 adım`,
        template: "welcome",
        context: {
          userName: admin.firstName || "",
          restaurantName: tenant.name,
          setupLink: `${appUrl}/setup`,
          currentYear: new Date().getFullYear(),
        },
      });
    } catch (err) {
      this.logger.warn(
        `Welcome e-mail failed for tenant=${tenantId}: ${(err as Error).message}`,
      );
    }
  }

  /**
   * Project the free core onto a freshly created tenant, right after its
   * creating transaction commits.
   *
   * Nothing else does this at signup: the projector only reacts to
   * subscription / add-on / override events, and a brand-new tenant fires
   * none of them. Without this call the tenant had zero entitlement rows
   * until the 03:15 UTC reconcile, so the SPA (which fails closed on a
   * missing limit) showed "Limitinize ulaştınız (0/0)" on the menu, tables
   * and team screens for the whole first day.
   *
   * Best-effort: a failure here must not fail the signup, and the nightly
   * reconcile still covers it.
   */
  async projectNewTenant(tenantId: string): Promise<void> {
    if (this.projector) {
      try {
        await this.projector.projectTenant(tenantId);
      } catch (err) {
        this.logger.warn(
          `Free-core projection failed for new tenant=${tenantId}: ${(err as Error).message}`,
        );
      }
    }
    await this.startProTrial(tenantId);
  }

  /**
   * Every new restaurant tries the Pro package free for 14 days (see
   * entitlements/pro-trial.ts). Only called for a tenant created a moment
   * ago, so it can never extend or restart someone's trial. Best-effort,
   * like the projection above.
   */
  async startProTrial(tenantId: string, now = new Date()): Promise<void> {
    if (!this.entitlements) return;
    try {
      await this.entitlements.setGrantsForSource(
        tenantId,
        PRO_TRIAL_SOURCE,
        proTrialGrants(now),
      );
    } catch (err) {
      this.logger.warn(
        `Pro trial grant failed for new tenant=${tenantId}: ${(err as Error).message}`,
      );
    }
  }

  /**
   * Find a free subdomain for a new tenant. Falls back to appending a
   * cryptographically-strong 6-hex suffix when the preferred slug is taken
   * or quarantined. Uniqueness is ultimately enforced by the DB unique
   * index (P2002 is caught by the caller); this just picks a candidate.
   */
  async allocateSubdomain(base: string): Promise<string> {
    const baseClean = base || "restaurant";
    const preferred = baseClean;
    const preferredTaken =
      (await isSubdomainQuarantined(this.prisma, preferred)) ||
      (await this.prisma.tenant.findUnique({
        where: { subdomain: preferred },
      }));
    if (!preferredTaken) return preferred;
    // Up to 5 attempts with random suffix — extraordinarily unlikely to collide.
    for (let i = 0; i < 5; i += 1) {
      const candidate = `${baseClean}-${randomSubdomainSuffix()}`;
      const taken =
        (await isSubdomainQuarantined(this.prisma, candidate)) ||
        (await this.prisma.tenant.findUnique({
          where: { subdomain: candidate },
        }));
      if (!taken) return candidate;
    }
    throw new Error("Could not allocate a free subdomain");
  }

  /**
   * Seed `featureOverrides` with the plan's TRUE features so PlanFeatureGuard's
   * fallback path resolves correctly during the first ~30 seconds while the
   * entitlement engine projector is still warming up.
   *
   * Emit ONLY truthy features. The projector turns EVERY featureOverrides key
   * — including `false` — into an `override:admin {__replace:false}` grant, and
   * the engine applies __replace AFTER the additive OR pass; a `false` override
   * therefore permanently SUPPRESSES a later-purchased marketplace add-on for
   * that feature (the tenant pays but the guard still 403s). Omitting the false
   * keys keeps this pure additive warm-up: a plan-lacking feature stays absent
   * (denied) until an add-on or plan change grants it. (v3.0.7 note: posAccess
   * used to be omitted entirely, briefly hiding POS on a fresh BUSINESS tenant
   * — a truthy posAccess is now included via the map below.)
   */
  /**
   * v3.3.0 — provisioning no longer seeds `featureOverrides`, and this
   * returns nothing.
   *
   * It used to mirror the plan's TRUE feature flags onto the tenant so
   * PlanFeatureGuard's fallback resolved during the projector's warm-up
   * window. Under à-la-carte that seed is actively dangerous: the projector
   * turns every key in that map into an `override:admin` grant, so a tenant
   * provisioned this way would hold permanent overrides for the full paid
   * feature set — every module, free, forever, re-asserted nightly by the
   * reconcile cron. The P3 migration archives and clears the column for
   * existing tenants; this stops new ones being created with it.
   *
   * Nothing needs to replace it. The free core is projected from
   * FREE_BASELINE_GRANTS for every tenant unconditionally, and paid products
   * come from ownership rows — neither has a warm-up window to paper over.
   *
   * Kept as a method (rather than deleted) so the ~6 call sites read as a
   * deliberate empty seed rather than a forgotten one.
   */
  buildPlanFeatureOverrides(): Record<string, boolean> {
    return {};
  }

  /**
   * Shared user-creation step. Creates the user + (for restricted roles) the
   * matching userBranchAssignment allow-list row, all on the provided
   * transaction client. Runs INSIDE the caller's tx so a failure here rolls
   * back the whole provisioning. Restricted roles get an explicit allow-list
   * row equal to their primary branch.
   */
  async createUserWithAssignment(
    tx: Prisma.TransactionClient,
    txTenantId: string,
    txPrimaryBranchId: string,
    params: CreateUserParams,
  ) {
    const {
      email,
      hashedPassword,
      firstName,
      lastName,
      userRole,
      userStatus,
      phone,
    } = params;
    const created = await tx.user.create({
      data: {
        email,
        password: hashedPassword,
        firstName,
        lastName,
        phone,
        role: userRole,
        tenantId: txTenantId,
        status: userStatus,
        primaryBranchId: txPrimaryBranchId,
      },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        role: true,
        status: true,
        tenantId: true,
        primaryBranchId: true,
      },
    });
    // Restricted roles get an explicit allow-list row equal to
    // their primary branch. BranchGuard short-circuits on
    // primaryBranchId for these roles, but the row gives admin UI
    // a uniform place to inspect "which branches does this user
    // see" without role-conditional branching.
    if ((HARD_RESTRICTED_ROLES as readonly string[]).includes(userRole)) {
      await tx.userBranchAssignment.create({
        data: {
          userId: created.id,
          branchId: txPrimaryBranchId,
          tenantId: txTenantId,
        },
      });
    }
    return created;
  }

  /**
   * Scenario 1 (new restaurant) provisioning, run INSIDE the caller's
   * transaction `tx`. Creates tenant + TRIALING BUSINESS subscription + Main
   * branch + the ADMIN user (via createUserWithAssignment) — all sharing the
   * caller's rollback boundary. The caller owns the $transaction and the
   * P2002 mapping so a user.create failure rolls back the tenant.
   */
  /**
   * Create a tenant with its ADMIN and a Main branch.
   *
   * v3.3.0 — no plan, no subscription row, no trial.
   *
   * Signup used to require a seeded `TRIAL` SubscriptionPlan and would refuse
   * to register without one, then stamp `currentPlanId`, a TRIALING
   * subscription and a trial countdown onto every new tenant. None of that
   * governs access any more: entitlement comes from the free baseline plus
   * what the tenant owns, and nothing reads `trialEndsAt`. What remained was a
   * hard dependency on a retired table — deleting one leftover plan row would
   * have taken registration down with it — plus a `featureOverrides` seed that
   * had already had to be emptied once because it granted the paid catalogue
   * to everyone.
   *
   * A new tenant now gets exactly what the product promises: the free core.
   */
  async provisionNewTenantWithAdmin(
    tx: Prisma.TransactionClient,
    args: {
      restaurantName: string;
      finalSubdomain: string;
      // The operator's own choice (RegisterDto#countryCode), validated
      // against COUNTRY_PROFILES at the DTO boundary. Resolved again here
      // through resolveCountryProfile() (the ONE door to a profile) rather
      // than trusted as-is, so an unexpected value degrades to
      // DEFAULT_COUNTRY instead of writing garbage to a NOT NULL column.
      countryCode: string;
      userParams: CreateUserParams;
    },
  ) {
    const { restaurantName, finalSubdomain, countryCode, userParams } = args;
    const countryProfile = resolveCountryProfile(countryCode);

    const created = await tx.tenant.create({
      data: {
        name: restaurantName,
        subdomain: finalSubdomain,
        // The single piece of country DATA, plus its DERIVED currency
        // mirror — never written from user input directly (Task 7's rule).
        // Before this, no tenant-creating path ever wrote countryCode at
        // all, so every tenant silently landed on the schema default ("TR")
        // with no way to leave it.
        countryCode: countryProfile.code,
        currency: countryProfile.currency,
        // The schema default is UTC; a restaurant's day (reports, Z report)
        // starts at midnight where it is.
        timezone: countryProfile.defaultTimezone,
      },
    });
    // v3.0.0 — every new tenant ships with a Main branch.
    // Bundled into the same tx as tenant + subscription so other
    // modules never observe a tenant without one. The DB CHECK
    // constraint on users requires WAITER/KITCHEN/COURIER to
    // carry a primaryBranchId, so the tenant being usable
    // depends on this row existing.
    const mainBranch = await tx.branch.create({
      data: {
        tenantId: created.id,
        name: "Main",
        status: "active",
        timezone: countryProfile.defaultTimezone,
        // The first branch is the tenant's Merkez/HQ (central-device home).
        isHeadquarters: true,
      },
      select: { id: true },
    });
    // Create the ADMIN user inside the SAME transaction as the
    // tenant + subscription + branch. If anything here (or the
    // user create itself) throws, the whole tx rolls back and no
    // orphan tenant / consumed subdomain is left behind.
    const createdUser = await this.createUserWithAssignment(
      tx,
      created.id,
      mainBranch.id,
      userParams,
    );
    return {
      tenant: created,
      mainBranchId: mainBranch.id,
      user: createdUser,
    };
  }

  /**
   * Create a new user from social auth (Google/Apple). Auto-creates a tenant
   * subscribed to the BUSINESS trial + a Main branch + the ADMIN user — in
   * one transaction so a failure midway does not leave orphaned rows. Returns
   * the created user row; the caller mints tokens.
   */
  async createSocialAuthUser(data: {
    email: string;
    firstName: string;
    lastName: string;
    googleId?: string;
    appleId?: string;
    authProvider: string;
  }) {
    const { email, firstName, lastName, googleId, appleId, authProvider } =
      data;

    // Generate restaurant name from email or name
    const restaurantName =
      firstName && firstName !== "User"
        ? `${firstName}'s Restaurant`
        : `Restaurant ${email.split("@")[0]}`;

    const baseSubdomain = restaurantName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
    const subdomain = await this.allocateSubdomain(baseSubdomain);

    // Social signups get the SAME provisioning as email registration: the
    // free core plus an auto-created Main branch. Keep this in lockstep with
    // register()'s ADMIN scenario.
    //
    // Tenant + Main branch + user in one transaction so a failure midway does
    // not leave orphaned rows.
    // Social sign-up (Google/Apple) carries no explicit country signal — the
    // OAuth callback has no registration form to collect one from. Writing
    // DEFAULT_COUNTRY explicitly (rather than omitting the field and
    // leaning on the schema default) keeps the intent visible in the write
    // itself, matching every other tenant-creating path in this file.
    const socialCountryProfile = resolveCountryProfile(DEFAULT_COUNTRY);

    let user;
    try {
      user = await this.prisma.$transaction(async (tx) => {
        const tenant = await tx.tenant.create({
          data: {
            name: restaurantName,
            subdomain,
            countryCode: socialCountryProfile.code,
            currency: socialCountryProfile.currency,
            timezone: socialCountryProfile.defaultTimezone,
          },
        });
        // Every new tenant ships with a Main branch (matches register()), so
        // the dashboard never prompts "create a branch" against the
        // MULTI_LOCATION gate.
        const mainBranch = await tx.branch.create({
          data: {
            tenantId: tenant.id,
            name: "Main",
            status: "active",
            timezone: socialCountryProfile.defaultTimezone,
            // The first branch is the tenant's Merkez/HQ (central-device home).
            isHeadquarters: true,
          },
          select: { id: true },
        });
        return tx.user.create({
          data: {
            email,
            password: "",
            firstName,
            lastName,
            role: UserRole.ADMIN,
            tenantId: tenant.id,
            primaryBranchId: mainBranch.id,
            googleId,
            appleId,
            authProvider,
            emailVerified: true,
          },
          select: {
            id: true,
            email: true,
            firstName: true,
            lastName: true,
            role: true,
            tenantId: true,
          },
        });
      });
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === "P2002"
      ) {
        throw new ResourceAlreadyExistsException(
          "Tenant",
          "subdomain",
          subdomain,
        );
      }
      throw err;
    }

    await this.projectNewTenant(user.tenantId);
    void this.announceNewTenant(user.tenantId, "Google/Apple");

    // Track new social auth registration in Sentry — email + name omitted
    // (PII scrub policy). restaurantName is business metadata not PII.
    Sentry.captureMessage("New user registered via social auth", {
      level: "info",
      tags: {
        event: "user.register.social",
        provider: authProvider,
        role: user.role,
      },
      extra: {
        userId: user.id,
        tenantId: user.tenantId,
        restaurantName,
      },
    });

    return user;
  }
}
