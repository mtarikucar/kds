import { randomUUID } from "node:crypto";
import { INestApplication, ValidationPipe } from "@nestjs/common";
import { Test, TestingModuleBuilder } from "@nestjs/testing";
import { SchedulerRegistry } from "@nestjs/schedule";
import * as bcrypt from "bcryptjs";
import request from "supertest";
import { AppModule } from "../../src/app.module";
import { useBodyParsers } from "../../src/common/http/body-parsers";
import { PrismaService } from "../../src/prisma/prisma.service";
import { HttpExceptionFilter } from "../../src/common/filters/http-exception.filter";

const cookieParser = require("cookie-parser");

/**
 * Real-database e2e harness.
 *
 * Boots the actual Nest DI container against a real (throwaway) Postgres so
 * write paths run against the real schema — the only way to catch the class of
 * bug where a Prisma create feeds null/undefined into a NOT NULL relation FK
 * (mocked-Prisma unit tests silently accept it; the real engine throws
 * "Argument `<relation>` is missing" / a NOT NULL violation).
 *
 * Requires DATABASE_URL pointing at a DB whose schema is in sync
 * (`prisma db push`) and a reachable Redis (REDIS_URL or the default
 * redis://localhost:6379) — AppService + the entitlement bus open Redis clients
 * at boot, and an unreachable one leaves a dangling handle so jest never exits.
 */

/**
 * Silence every scheduled job on a booted test app.
 *
 * Each e2e suite boots the full AppModule, which registers ScheduleModule at
 * the root — so every cron in the product starts firing against the same
 * 5-connection pool the tests are using. In CI that showed up as
 * "Timed out fetching a new connection from the connection pool" inside a
 * spec that had nothing to do with the job that stole the connection, i.e. a
 * failure that moves around between runs.
 *
 * The jobs are not under test here (they have their own unit specs), so they
 * are stopped immediately after init. Production wiring is untouched.
 */
function stopScheduledJobs(app: INestApplication): void {
  let registry: SchedulerRegistry;
  try {
    registry = app.get(SchedulerRegistry, { strict: false });
  } catch {
    return; // no scheduler in this module graph — nothing to stop
  }
  for (const [, job] of registry.getCronJobs()) {
    try {
      job.stop();
    } catch {
      // A job mid-tick can refuse to stop; it will not be re-scheduled.
    }
  }
  // getIntervals()/getTimeouts() return NAME ARRAYS (getCronJobs returns a
  // Map) — destructuring them like entries yields the first character of each
  // name and deletes nothing. Copy before deleting: the registry mutates the
  // same collection being iterated.
  for (const name of [...registry.getIntervals()]) {
    registry.deleteInterval(name);
  }
  for (const name of [...registry.getTimeouts()]) {
    registry.deleteTimeout(name);
  }
}

export async function bootE2EApp(): Promise<{
  app: INestApplication;
  prisma: PrismaService;
}> {
  const mod = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();
  const app = mod.createNestApplication();
  await app.init();
  stopScheduledJobs(app);
  const prisma = app.get(PrismaService);
  return { app, prisma };
}

/**
 * Wipe every row between tests. TRUNCATE ... CASCADE on every public table
 * (except Prisma's migration bookkeeping) — order-independent and fast.
 *
 * The app keeps writing briefly after a response (audit rows, projections), so
 * the previous test's last write can still hold one table while TRUNCATE holds
 * another. Postgres breaks that deadlock by cancelling one side; when it is
 * ours, nothing was wiped and the other side has finished or moves on, so try
 * again.
 */
export async function resetDb(prisma: PrismaService): Promise<void> {
  const rows = await prisma.$queryRawUnsafe<{ tablename: string }[]>(
    `SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`,
  );
  if (rows.length === 0) return;
  const list = rows.map((r) => `"public"."${r.tablename}"`).join(", ");
  for (let attempt = 1; ; attempt++) {
    try {
      await prisma.$executeRawUnsafe(
        `TRUNCATE TABLE ${list} RESTART IDENTITY CASCADE`,
      );
      return;
    } catch (error) {
      const deadlock = String((error as Error)?.message).includes("40P01");
      if (!deadlock || attempt === 5) throw error;
    }
  }
}

/**
 * Seed a tenant + its Main branch + an ADMIN user (primaryBranchId wired to the
 * branch). Enough to exercise branch-scoped write paths. The user email is
 * globally unique so seeds never collide even across spec files sharing the DB.
 */
export async function seedTenantBranchUser(
  prisma: PrismaService,
  opts: { userPhone?: string | null } = {},
): Promise<{ tenantId: string; branchId: string; userId: string }> {
  const uniq = randomUUID();
  const tenant = await prisma.tenant.create({
    data: { name: `E2E Tenant ${uniq}`, status: "ACTIVE" },
  });
  const branch = await prisma.branch.create({
    data: { tenantId: tenant.id, name: "Main" },
  });
  const user = await prisma.user.create({
    data: {
      email: `e2e-${uniq}@example.com`,
      password: "x".repeat(20),
      firstName: "E2E",
      lastName: "User",
      role: "ADMIN",
      tenantId: tenant.id,
      primaryBranchId: branch.id,
      phone: opts.userPhone ?? null,
    },
  });
  return { tenantId: tenant.id, branchId: branch.id, userId: user.id };
}

/**
 * Boot the app the way main.ts does for HTTP-level e2e: global `api` prefix,
 * cookie-parser, the same ValidationPipe, and the HttpExceptionFilter. Use this
 * (over bootE2EApp) when a spec drives real HTTP requests through the full guard
 * chain (Jwt → Roles → Tenant → Branch → SubscriptionStatus).
 *
 * `configure` is an optional hook into the `TestingModuleBuilder` before
 * `.compile()` — e.g. a spec that hammers one throttled route many times
 * (a kiosk-style endpoint tapped repeatedly across `it`s) can override the
 * `ThrottlerStorage` provider with its own resettable stand-in so the route's
 * real rate limiting still runs, without accumulating hits across unrelated
 * tests. Omit it and boot is identical to before this parameter existed.
 */
export async function bootHttpApp(
  configure?: (builder: TestingModuleBuilder) => TestingModuleBuilder,
): Promise<{
  app: INestApplication;
  prisma: PrismaService;
}> {
  let builder = Test.createTestingModule({
    imports: [AppModule],
  });
  if (configure) {
    builder = configure(builder);
  }
  const mod = await builder.compile();
  const app = mod.createNestApplication({ bodyParser: false });
  useBodyParsers(app);
  app.setGlobalPrefix("api");
  app.use(cookieParser());
  app.useGlobalFilters(new HttpExceptionFilter());
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: false,
      transformOptions: { enableImplicitConversion: true },
    }),
  );
  await app.init();
  stopScheduledJobs(app);
  const prisma = app.get(PrismaService);
  return { app, prisma };
}

const DEFAULT_PW = "Passw0rd1";

/**
 * Seed a tenant that is LIVE (a TRIALING subscription) so its branch-scoped
 * routes pass SubscriptionStatusGuard. Returns login-ready credentials. The
 * password is bcrypt-hashed so the real /auth/login flow works.
 */
export async function seedLiveTenant(
  prisma: PrismaService,
  opts: { role?: string; password?: string; lapsed?: boolean } = {},
): Promise<{
  tenantId: string;
  branchId: string;
  userId: string;
  email: string;
  password: string;
}> {
  const uniq = randomUUID();
  const password = opts.password ?? DEFAULT_PW;
  const plan = await prisma.subscriptionPlan.create({
    data: {
      name: `E2E_PLAN_${uniq}`,
      displayName: "E2E Plan",
      monthlyPrice: "0.00",
      yearlyPrice: "0.00",
    },
  });
  const tenant = await prisma.tenant.create({
    data: { name: `E2E Tenant ${uniq}`, status: "ACTIVE" },
  });
  const branch = await prisma.branch.create({
    data: { tenantId: tenant.id, name: "Main" },
  });
  const user = await prisma.user.create({
    data: {
      email: `e2e-${uniq}@example.com`,
      password: bcrypt.hashSync(password, 10),
      firstName: "E2E",
      lastName: "User",
      role: opts.role ?? "ADMIN",
      tenantId: tenant.id,
      primaryBranchId: branch.id,
      emailVerified: true,
    },
  });
  const now = new Date();
  await prisma.subscription.create({
    data: {
      tenantId: tenant.id,
      planId: plan.id,
      status: "TRIALING",
      billingCycle: "MONTHLY",
      paymentProvider: "EMAIL",
      currentPeriodStart: now,
      currentPeriodEnd: new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000),
      amount: "0.00",
    },
  });
  // No free package since 18 Dec 2026: a live tenant is one in its trial
  // (PackageAccessGuard reads feature.coreAccess). `lapsed` seeds one whose
  // trial is over.
  if (!opts.lapsed) {
    await prisma.featureEntitlement.create({
      data: {
        tenantId: tenant.id,
        scope: "tenant",
        key: "feature.coreAccess",
        value: true,
        source: "trial:pro",
        validUntil: new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000),
      },
    });
  }
  return {
    tenantId: tenant.id,
    branchId: branch.id,
    userId: user.id,
    email: user.email,
    password,
  };
}

/** Log in via the real HTTP endpoint and return the bearer access token. */
export async function loginAs(
  app: INestApplication,
  email: string,
  password: string,
): Promise<string> {
  const res = await request(app.getHttpServer())
    .post("/api/auth/login")
    .send({ email, password });
  if (!res.body?.accessToken) {
    throw new Error(
      `login failed (${res.status}): ${JSON.stringify(res.body)}`,
    );
  }
  return res.body.accessToken;
}
