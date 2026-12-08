import { OrderPollingScheduler } from "./order-polling.scheduler";
import { PrismaService } from "../../../prisma/prisma.service";
import { AdapterFactory } from "../adapters/adapter-factory";
import { DeliveryOrderService } from "../services/delivery-order.service";
import { DeliveryAuthService } from "../services/delivery-auth.service";
import { DeliveryConfigService } from "../services/delivery-config.service";
import { DeliveryLogService } from "../services/delivery-log.service";

/**
 * Long-tail spec for the order-polling cron's coordination shell. Load-
 * bearing contracts: a transaction-scoped advisory lock gates work across
 * replicas (loser skips, winner runs runOnce; no session unlock that could
 * land on another pooled connection), and an overrunning tick is never
 * raced by the next one (double-polling = double-billed API quota).
 */
describe("OrderPollingScheduler", () => {
  function makeScheduler(locked: boolean) {
    const calls: string[] = [];
    const mock: any = {
      $queryRawUnsafe: jest.fn((sql: string) => {
        calls.push(sql);
        if (sql.includes("pg_try_advisory")) {
          return Promise.resolve([{ locked }]);
        }
        return Promise.resolve([]);
      }),
    };
    mock.$transaction = jest.fn(async (cb: any) => cb(mock));
    const prisma = mock as PrismaService;
    const sched = new OrderPollingScheduler(
      prisma,
      {} as AdapterFactory,
      {} as DeliveryOrderService,
      {} as DeliveryAuthService,
      {} as DeliveryConfigService,
      {} as DeliveryLogService,
    );
    const runOnce = jest
      .spyOn(sched as any, "runOnce")
      .mockResolvedValue(undefined);
    return { sched, calls, runOnce };
  }

  it("runs once under a transaction-scoped lock when the lock is acquired", async () => {
    const { sched, calls, runOnce } = makeScheduler(true);
    await sched.pollOrders();
    expect(runOnce).toHaveBeenCalledTimes(1);
    expect(calls).toEqual([
      expect.stringContaining("pg_try_advisory_xact_lock"),
    ]);
  });

  it("skips runOnce when another replica holds the lock", async () => {
    const { sched, runOnce } = makeScheduler(false);
    await sched.pollOrders();
    expect(runOnce).not.toHaveBeenCalled();
  });

  it("skips a re-entrant tick while one is in flight", async () => {
    const { sched, runOnce } = makeScheduler(true);
    let finish!: () => void;
    runOnce.mockImplementationOnce(
      () => new Promise<void>((resolve) => (finish = resolve)),
    );
    const first = sched.pollOrders();
    await new Promise((r) => setImmediate(r));
    await sched.pollOrders(); // overlapping tick
    expect(runOnce).toHaveBeenCalledTimes(1);
    finish();
    await first;
  });
});
