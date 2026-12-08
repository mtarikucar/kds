import { TokenRefreshScheduler } from "./token-refresh.scheduler";
import { PrismaService } from "../../../prisma/prisma.service";
import { DeliveryAuthService } from "../services/delivery-auth.service";

/**
 * Long-tail spec for the token-refresh cron. Load-bearing contracts:
 * a transaction-scoped advisory lock gates the work across replicas (loser
 * skips, winner runs; rollback releases it, so there is no unlock to send to
 * the wrong pooled connection), overlapping ticks are skipped, and a thrown
 * refresh is logged, never rethrown.
 */
describe("TokenRefreshScheduler", () => {
  function makePrisma(locked: boolean) {
    const calls: string[] = [];
    const $queryRawUnsafe = jest.fn((sql: string) => {
      calls.push(sql);
      if (sql.includes("pg_try_advisory")) {
        return Promise.resolve([{ locked }]);
      }
      return Promise.resolve([]);
    });
    const mock: any = { $queryRawUnsafe };
    mock.$transaction = jest.fn(async (cb: any) => cb(mock));
    return { prisma: mock as PrismaService, calls };
  }

  it("runs the refresh under a transaction-scoped lock when acquired", async () => {
    const { prisma, calls } = makePrisma(true);
    const auth = {
      refreshExpiringTokens: jest.fn().mockResolvedValue(2),
    } as unknown as DeliveryAuthService;
    const sched = new TokenRefreshScheduler(prisma, auth);
    await sched.refreshTokens();
    expect(auth.refreshExpiringTokens).toHaveBeenCalled();
    expect(calls).toEqual([
      expect.stringContaining("pg_try_advisory_xact_lock"),
    ]);
  });

  it("skips the work when another replica holds the lock", async () => {
    const { prisma } = makePrisma(false);
    const auth = {
      refreshExpiringTokens: jest.fn(),
    } as unknown as DeliveryAuthService;
    const sched = new TokenRefreshScheduler(prisma, auth);
    await sched.refreshTokens();
    expect(auth.refreshExpiringTokens).not.toHaveBeenCalled();
  });

  it("swallows a refresh failure", async () => {
    const { prisma } = makePrisma(true);
    const auth = {
      refreshExpiringTokens: jest.fn().mockRejectedValue(new Error("boom")),
    } as unknown as DeliveryAuthService;
    const sched = new TokenRefreshScheduler(prisma, auth);
    await expect(sched.refreshTokens()).resolves.toBeUndefined();
  });

  it("skips a re-entrant tick while one is already running", async () => {
    const { prisma } = makePrisma(true);
    let finish!: (n: number) => void;
    const auth = {
      refreshExpiringTokens: jest
        .fn()
        .mockImplementationOnce(
          () => new Promise<number>((resolve) => (finish = resolve)),
        ),
    } as unknown as DeliveryAuthService;
    const sched = new TokenRefreshScheduler(prisma, auth);
    const first = sched.refreshTokens();
    await new Promise((r) => setImmediate(r));
    await sched.refreshTokens(); // overlapping tick
    expect(auth.refreshExpiringTokens).toHaveBeenCalledTimes(1);
    finish(0);
    await first;
  });
});
