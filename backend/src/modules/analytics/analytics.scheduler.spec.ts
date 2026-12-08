import { AnalyticsScheduler } from "./analytics.scheduler";

/**
 * Spec for the nightly AnalyticsScheduler. Covers the real control flow:
 *  - advisory lock not acquired → no tenant work, no unlock
 *  - lock acquired → generateInsights per ACTIVE branch of each ACTIVE
 *    tenant + archiveExpiredInsights per tenant, inside the shared
 *    withAdvisoryLock (transaction-scoped lock: nothing to unlock)
 *  - a failing branch/tenant is isolated (others still processed; no throw)
 *  - an overlapping tick is skipped
 */
function makePrisma() {
  const prisma: any = {
    $queryRawUnsafe: jest.fn(),
    tenant: { findMany: jest.fn().mockResolvedValue([]) },
  };
  prisma.$transaction = jest.fn(async (cb: any) => cb(prisma));
  return prisma;
}

const lockSqls = (prisma: any) =>
  prisma.$queryRawUnsafe.mock.calls.map((c: any[]) => c[0] as string);

function makeInsights() {
  return {
    generateInsights: jest.fn().mockResolvedValue(0),
    archiveExpiredInsights: jest.fn().mockResolvedValue(0),
  };
}

describe("AnalyticsScheduler.handleDailyInsights", () => {
  it("does no tenant work and does not unlock when the advisory lock is not acquired", async () => {
    const prisma = makePrisma();
    prisma.$queryRawUnsafe.mockResolvedValueOnce([{ locked: false }]);
    const insights = makeInsights();
    const sched = new AnalyticsScheduler(prisma as any, insights as any);

    await sched.handleDailyInsights();

    expect(prisma.tenant.findMany).not.toHaveBeenCalled();
    expect(insights.generateInsights).not.toHaveBeenCalled();
    expect(insights.archiveExpiredInsights).not.toHaveBeenCalled();
    // only the try-lock SELECT ran
    expect(prisma.$queryRawUnsafe).toHaveBeenCalledTimes(1);
  });

  it("generates insights per ACTIVE branch and archives per tenant under a transaction-scoped lock", async () => {
    const prisma = makePrisma();
    prisma.$queryRawUnsafe
      .mockResolvedValueOnce([{ locked: true }]) // acquire
      .mockResolvedValueOnce([{}]); // unlock
    prisma.tenant.findMany.mockResolvedValue([
      { id: "t1", branches: [{ id: "b1" }, { id: "b2" }] },
      { id: "t2", branches: [{ id: "b3" }] },
    ]);
    const insights = makeInsights();
    const sched = new AnalyticsScheduler(prisma as any, insights as any);

    await sched.handleDailyInsights();

    // generateInsights signature is (tenantId, branchId) — one call per branch
    expect(insights.generateInsights).toHaveBeenCalledTimes(3);
    expect(insights.generateInsights).toHaveBeenCalledWith("t1", "b1");
    expect(insights.generateInsights).toHaveBeenCalledWith("t1", "b2");
    expect(insights.generateInsights).toHaveBeenCalledWith("t2", "b3");
    // archive is tenant-wide — one call per tenant
    expect(insights.archiveExpiredInsights).toHaveBeenCalledTimes(2);
    expect(insights.archiveExpiredInsights).toHaveBeenCalledWith("t1");
    expect(insights.archiveExpiredInsights).toHaveBeenCalledWith("t2");
    // xact lock only: a session lock + unlock pair could land on two
    // different pooled connections and leak the lock
    expect(lockSqls(prisma)).toEqual([
      expect.stringContaining("pg_try_advisory_xact_lock"),
    ]);
  });

  it("only loads ACTIVE tenants and their ACTIVE branches", async () => {
    const prisma = makePrisma();
    prisma.$queryRawUnsafe
      .mockResolvedValueOnce([{ locked: true }])
      .mockResolvedValueOnce([{}]);
    const sched = new AnalyticsScheduler(prisma as any, makeInsights() as any);

    await sched.handleDailyInsights();

    const arg = prisma.tenant.findMany.mock.calls[0][0];
    expect(arg.where).toEqual({ status: "ACTIVE" });
    expect(arg.select.branches.where).toEqual({ status: "active" });
  });

  it("isolates a failing branch so the other branches + the archive still run, without throwing", async () => {
    const prisma = makePrisma();
    prisma.$queryRawUnsafe
      .mockResolvedValueOnce([{ locked: true }])
      .mockResolvedValueOnce([{}]);
    prisma.tenant.findMany.mockResolvedValue([
      { id: "t1", branches: [{ id: "bad" }, { id: "good" }] },
    ]);
    const insights = makeInsights();
    insights.generateInsights
      .mockImplementationOnce(() => Promise.reject(new Error("boom"))) // branch "bad"
      .mockResolvedValue(0);
    const sched = new AnalyticsScheduler(prisma as any, insights as any);

    await expect(sched.handleDailyInsights()).resolves.toBeUndefined();
    expect(insights.generateInsights).toHaveBeenCalledWith("t1", "good");
    expect(insights.archiveExpiredInsights).toHaveBeenCalledWith("t1");
    expect(lockSqls(prisma).some((q: string) => q.includes("unlock"))).toBe(
      false,
    );
  });

  it("isolates a failing archive so the next tenant is still processed", async () => {
    const prisma = makePrisma();
    prisma.$queryRawUnsafe
      .mockResolvedValueOnce([{ locked: true }])
      .mockResolvedValueOnce([{}]);
    prisma.tenant.findMany.mockResolvedValue([
      { id: "t1", branches: [] },
      { id: "t2", branches: [{ id: "b2" }] },
    ]);
    const insights = makeInsights();
    insights.archiveExpiredInsights
      .mockImplementationOnce(() => Promise.reject(new Error("archive boom")))
      .mockResolvedValue(0);
    const sched = new AnalyticsScheduler(prisma as any, insights as any);

    await expect(sched.handleDailyInsights()).resolves.toBeUndefined();
    expect(insights.generateInsights).toHaveBeenCalledWith("t2", "b2");
    expect(insights.archiveExpiredInsights).toHaveBeenCalledWith("t2");
  });

  it("uses the same lock id on every run (stable across replicas)", async () => {
    const p1 = makePrisma();
    const p2 = makePrisma();
    p1.$queryRawUnsafe.mockResolvedValueOnce([{ locked: true }]);
    p2.$queryRawUnsafe.mockResolvedValueOnce([{ locked: true }]);
    await new AnalyticsScheduler(
      p1,
      makeInsights() as any,
    ).handleDailyInsights();
    await new AnalyticsScheduler(
      p2,
      makeInsights() as any,
    ).handleDailyInsights();

    expect(lockSqls(p1)[0]).toMatch(/pg_try_advisory_xact_lock\((-?\d+)\)/);
    expect(lockSqls(p1)[0]).toBe(lockSqls(p2)[0]);
  });

  it("skips an overlapping run while the previous one is in progress", async () => {
    const prisma = makePrisma();
    let releaseLockQuery: (v: any) => void;
    prisma.$queryRawUnsafe.mockImplementationOnce(
      () => new Promise((resolve) => (releaseLockQuery = resolve)),
    );
    const insights = makeInsights();
    const sched = new AnalyticsScheduler(prisma as any, insights as any);

    const first = sched.handleDailyInsights(); // parks on the try-lock query
    await sched.handleDailyInsights(); // overlapping call → guard returns

    expect(prisma.$queryRawUnsafe).toHaveBeenCalledTimes(1);

    releaseLockQuery!([{ locked: false }]);
    await first;
  });
});
