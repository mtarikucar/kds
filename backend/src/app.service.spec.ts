import { AppService } from './app.service';

// Mock ioredis so the constructor's `new Redis(url)` does not open a real
// socket handle — which would keep Jest's event loop alive past the test
// and produce the spec-suite-hangs-forever symptom this file would
// otherwise hit.
jest.mock('ioredis', () => {
  return jest.fn().mockImplementation(() => ({
    ping: jest.fn().mockResolvedValue('PONG'),
    quit: jest.fn().mockResolvedValue(undefined),
    on: jest.fn(),
    disconnect: jest.fn(),
  }));
});

/**
 * Regression spec for the iter-16 readiness-probe timeout fix.
 *
 * Before iter-16, AppService.getHealth() awaited prisma.$queryRaw + redis.ping
 * with no upper bound — a hung downstream would stall the readiness probe
 * past K8s' timeoutSeconds, the kubelet would mark every pod NotReady, the
 * load balancer would drain the replica set, and the cascading restart
 * loop would amplify the back-pressure.
 *
 * iter-16 wrapped each probe in a 2-second Promise.race timeout. This
 * spec pins:
 *   - happy path returns healthy/ok
 *   - hung DB → degraded with database='unhealthy', still resolves
 *   - hung Redis → degraded with redis='unhealthy', still resolves
 *   - both hung → still resolves within ~the timeout (not the wall clock)
 *
 * The "still resolves" part is the load-bearing invariant. If a future
 * refactor drops the Promise.race wrapper, these tests time out via
 * Jest's default 5s and fail — fast enough that the regression is
 * caught at PR time instead of in production.
 */
describe('AppService.getHealth (iter-16 probe timeout)', () => {
  let svc: AppService;
  let prismaMock: any;
  let redisMock: any;

  beforeEach(() => {
    prismaMock = {
      // Tagged-template literal call — jest.fn() works because the
      // service awaits the return value, not the call shape.
      $queryRaw: jest.fn().mockResolvedValue([{ '?column?': 1 }]),
    };
    svc = new AppService(prismaMock);
    // Override the ioredis client the constructor created (it's lazy-
    // connect so no socket has opened) with a fully mockable shape.
    redisMock = { ping: jest.fn().mockResolvedValue('PONG'), quit: jest.fn() };
    (svc as any).redis = redisMock;
  });

  it('returns status=ok with both subsystems healthy on the happy path', async () => {
    const out: any = await svc.getHealth();
    expect(out.status).toBe('ok');
    expect(out.checks.database).toBe('healthy');
    expect(out.checks.redis).toBe('healthy');
  });

  it('returns degraded when the DB query hangs past the 2s ceiling — does not stall', async () => {
    // never-resolving DB query.
    prismaMock.$queryRaw.mockImplementation(() => new Promise(() => {}));

    const start = Date.now();
    const out: any = await svc.getHealth();
    const elapsed = Date.now() - start;

    // The DB probe gives up after 2000ms (HEALTH_PROBE_TIMEOUT_MS) +
    // Redis runs after, also bounded by 2s. So the total wall-clock
    // upper bound here is roughly 4-5s. Give the test some slack.
    expect(elapsed).toBeLessThan(5000);
    expect(out.status).toBe('degraded');
    expect(out.checks.database).toBe('unhealthy');
    // Redis still ran independently and succeeded.
    expect(out.checks.redis).toBe('healthy');
  }, 8000);

  it('returns degraded when Redis ping hangs past the 2s ceiling', async () => {
    redisMock.ping.mockImplementation(() => new Promise(() => {}));

    const start = Date.now();
    const out: any = await svc.getHealth();
    const elapsed = Date.now() - start;

    expect(elapsed).toBeLessThan(5000);
    expect(out.status).toBe('degraded');
    expect(out.checks.database).toBe('healthy');
    expect(out.checks.redis).toBe('unhealthy');
  }, 8000);

  it('returns degraded when both subsystems hang (does not amplify wall-clock)', async () => {
    prismaMock.$queryRaw.mockImplementation(() => new Promise(() => {}));
    redisMock.ping.mockImplementation(() => new Promise(() => {}));

    const start = Date.now();
    const out: any = await svc.getHealth();
    const elapsed = Date.now() - start;

    // Sequential awaits: db (2s) then redis (2s) = ~4s total. The
    // tests run sequentially in this `describe` so this is also the
    // total cost. Anything close to ∞ means the timeout regressed.
    expect(elapsed).toBeLessThan(6000);
    expect(out.status).toBe('degraded');
    expect(out.checks.database).toBe('unhealthy');
    expect(out.checks.redis).toBe('unhealthy');
  }, 10000);

  it('returns degraded when DB query throws (not just hangs)', async () => {
    prismaMock.$queryRaw.mockRejectedValue(new Error('connection terminated'));

    const out: any = await svc.getHealth();
    expect(out.status).toBe('degraded');
    expect(out.checks.database).toBe('unhealthy');
  });

  it('returns degraded when Redis ping throws (not just hangs)', async () => {
    redisMock.ping.mockRejectedValue(new Error('ECONNREFUSED'));

    const out: any = await svc.getHealth();
    expect(out.status).toBe('degraded');
    expect(out.checks.redis).toBe('unhealthy');
  });
});
