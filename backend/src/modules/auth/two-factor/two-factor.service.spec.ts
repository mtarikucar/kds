import * as speakeasy from "speakeasy";
import { TwoFactorService } from "./two-factor.service";

/** One in-memory user row, enough of Prisma for the service. */
function fakePrisma() {
  const row: any = {
    id: "u1",
    email: "a@b.co",
    twoFactorEnabled: false,
    twoFactorSecret: null,
    twoFactorPendingSecret: null,
    twoFactorBackupCodes: [],
    twoFactorLastStep: null,
  };
  const pick = (select?: any) =>
    select
      ? Object.fromEntries(Object.keys(select).map((k) => [k, row[k]]))
      : { ...row };
  return {
    row,
    user: {
      findUnique: jest.fn(async ({ select }: any) => pick(select)),
      update: jest.fn(async ({ data }: any) => Object.assign(row, data)),
      updateMany: jest.fn(async ({ where, data }: any) => {
        const ok = where.OR.some((c: any) =>
          c.twoFactorLastStep === null
            ? row.twoFactorLastStep === null
            : row.twoFactorLastStep < c.twoFactorLastStep.lt,
        );
        if (ok) Object.assign(row, data);
        return { count: ok ? 1 : 0 };
      }),
    },
  };
}

const codeFor = (secret: string, offsetSteps = 0) =>
  speakeasy.totp({
    secret,
    encoding: "base32",
    time: Math.floor(Date.now() / 1000) + offsetSteps * 30,
  });

describe("TwoFactorService", () => {
  const originalKey = process.env.ENCRYPTION_MASTER_KEY;
  beforeAll(() => {
    process.env.ENCRYPTION_MASTER_KEY =
      "test-master-key-at-least-32-chars-long-xx";
  });
  afterAll(() => {
    if (originalKey === undefined) delete process.env.ENCRYPTION_MASTER_KEY;
    else process.env.ENCRYPTION_MASTER_KEY = originalKey;
  });

  async function enabled() {
    const prisma = fakePrisma();
    const svc = new TwoFactorService(prisma as any);
    const { secret, qrDataUrl } = await svc.setup("u1");
    expect(qrDataUrl.startsWith("data:image/png")).toBe(true);
    // The secret is stored encrypted, never in the clear.
    expect(prisma.row.twoFactorPendingSecret).not.toContain(secret);
    const { backupCodes } = await svc.enable("u1", codeFor(secret, -1));
    return { prisma, svc, secret, backupCodes };
  }

  it("does nothing at sign-in when 2FA is off", async () => {
    const svc = new TwoFactorService(fakePrisma() as any);
    await expect(svc.assertSecondFactor("u1")).resolves.toBeUndefined();
  });

  it("rejects a wrong code when enabling", async () => {
    const prisma = fakePrisma();
    const svc = new TwoFactorService(prisma as any);
    await svc.setup("u1");
    await expect(svc.enable("u1", "000000")).rejects.toThrow(/Kod doğru değil/);
    expect(prisma.row.twoFactorEnabled).toBe(false);
  });

  it("enables with a valid code and returns 8 backup codes", async () => {
    const { prisma, backupCodes } = await enabled();
    expect(prisma.row.twoFactorEnabled).toBe(true);
    expect(backupCodes).toHaveLength(8);
    // Only hashes are stored.
    expect(prisma.row.twoFactorBackupCodes).not.toContain(backupCodes[0]);
  });

  it("asks for a code, then accepts a fresh TOTP once (no replay)", async () => {
    const { svc, secret } = await enabled();
    await expect(svc.assertSecondFactor("u1")).rejects.toMatchObject({
      response: { errorCode: "TWO_FACTOR_REQUIRED" },
    });
    const code = codeFor(secret);
    await expect(svc.assertSecondFactor("u1", code)).resolves.toBeUndefined();
    await expect(svc.assertSecondFactor("u1", code)).rejects.toMatchObject({
      response: { errorCode: "TWO_FACTOR_INVALID" },
    });
  });

  it("accepts each backup code exactly once", async () => {
    const { svc, prisma, backupCodes } = await enabled();
    await expect(
      svc.assertSecondFactor("u1", backupCodes[2].toUpperCase()),
    ).resolves.toBeUndefined();
    expect(prisma.row.twoFactorBackupCodes).toHaveLength(7);
    await expect(svc.assertSecondFactor("u1", backupCodes[2])).rejects.toThrow();
  });

  it("disables only with a valid code", async () => {
    const { svc, prisma, secret } = await enabled();
    await expect(svc.disable("u1", "123")).rejects.toThrow();
    await svc.disable("u1", codeFor(secret, 1));
    expect(prisma.row).toMatchObject({
      twoFactorEnabled: false,
      twoFactorSecret: null,
      twoFactorBackupCodes: [],
    });
  });
});
