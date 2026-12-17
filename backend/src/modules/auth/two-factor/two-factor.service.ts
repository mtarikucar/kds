import {
  BadRequestException,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import { createHash, randomBytes, timingSafeEqual } from "crypto";
import * as speakeasy from "speakeasy";
import * as QRCode from "qrcode";
import { PrismaService } from "../../../prisma/prisma.service";
import {
  decryptString,
  encryptString,
} from "../../../common/helpers/encryption.helper";

/** ±1 step (≈90s drift), same hardening as the superadmin 2FA. */
const TOTP_WINDOW = 1;
const BACKUP_CODE_COUNT = 8;

export const TWO_FACTOR_REQUIRED = "TWO_FACTOR_REQUIRED";
export const TWO_FACTOR_INVALID = "TWO_FACTOR_INVALID";

const hash = (v: string) => createHash("sha256").update(v).digest("hex");
const normalize = (code: string) => code.replace(/[\s-]/g, "").toLowerCase();

/**
 * İki adımlı doğrulama for business users (any role). TOTP via an
 * authenticator app, plus one-time backup codes. The secret is encrypted at
 * rest and bound to the user id; a TOTP step is accepted once (replay lock).
 */
@Injectable()
export class TwoFactorService {
  constructor(private readonly prisma: PrismaService) {}

  private ctx(userId: string) {
    return `user-2fa:${userId}`;
  }

  async status(userId: string) {
    const u = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { twoFactorEnabled: true, twoFactorBackupCodes: true },
    });
    return {
      enabled: !!u?.twoFactorEnabled,
      backupCodesLeft: u?.twoFactorBackupCodes?.length ?? 0,
    };
  }

  /** Starts setup: a fresh pending secret, shown as a QR code once. */
  async setup(userId: string) {
    const u = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { email: true, twoFactorEnabled: true },
    });
    if (!u) throw new UnauthorizedException();
    if (u.twoFactorEnabled) {
      throw new BadRequestException("İki adımlı doğrulama zaten açık.");
    }
    const secret = speakeasy.generateSecret({
      length: 20,
      name: `HummyTummy (${u.email})`,
      issuer: "HummyTummy",
    });
    await this.prisma.user.update({
      where: { id: userId },
      data: {
        twoFactorPendingSecret: encryptString(secret.base32, this.ctx(userId)),
      },
    });
    const otpauthUrl = secret.otpauth_url as string;
    return {
      secret: secret.base32,
      otpauthUrl,
      qrDataUrl: await QRCode.toDataURL(otpauthUrl, { margin: 1, width: 220 }),
    };
  }

  /** Confirms setup with a code from the app; returns one-time backup codes. */
  async enable(userId: string, code: string) {
    const u = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { twoFactorPendingSecret: true, twoFactorEnabled: true },
    });
    if (!u?.twoFactorPendingSecret || u.twoFactorEnabled) {
      throw new BadRequestException("Önce kurulumu başlatın.");
    }
    const secret = decryptString(u.twoFactorPendingSecret, this.ctx(userId));
    const step = this.matchStep(secret, code);
    if (step === null) {
      throw new BadRequestException({
        message: "Kod doğru değil. Uygulamadaki güncel kodu girin.",
        errorCode: TWO_FACTOR_INVALID,
      });
    }
    const codes = Array.from({ length: BACKUP_CODE_COUNT }, () =>
      randomBytes(5).toString("hex"),
    );
    await this.prisma.user.update({
      where: { id: userId },
      data: {
        twoFactorEnabled: true,
        twoFactorSecret: u.twoFactorPendingSecret,
        twoFactorPendingSecret: null,
        twoFactorBackupCodes: codes.map(hash),
        twoFactorLastStep: step,
      },
    });
    return { enabled: true, backupCodes: codes };
  }

  async disable(userId: string, code: string) {
    const ok = await this.verify(userId, code);
    if (!ok) {
      throw new BadRequestException({
        message: "Kod doğru değil.",
        errorCode: TWO_FACTOR_INVALID,
      });
    }
    await this.prisma.user.update({
      where: { id: userId },
      data: {
        twoFactorEnabled: false,
        twoFactorSecret: null,
        twoFactorPendingSecret: null,
        twoFactorBackupCodes: [],
        twoFactorLastStep: null,
        // Sessions opened while 2FA was on stay valid; nothing to revoke.
      },
    });
    return { enabled: false };
  }

  /**
   * Gate for every sign-in path. No-op when 2FA is off; otherwise a valid
   * TOTP or unused backup code is required.
   */
  async assertSecondFactor(userId: string, code?: string | null) {
    const u = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { twoFactorEnabled: true },
    });
    if (!u?.twoFactorEnabled) return;
    if (!code || !code.trim()) {
      throw new UnauthorizedException({
        message: "İki adımlı doğrulama kodu gerekli.",
        errorCode: TWO_FACTOR_REQUIRED,
      });
    }
    if (!(await this.verify(userId, code))) {
      throw new UnauthorizedException({
        message: "Doğrulama kodu hatalı.",
        errorCode: TWO_FACTOR_INVALID,
      });
    }
  }

  /** TOTP (once per step) or a backup code (consumed). */
  async verify(userId: string, code: string): Promise<boolean> {
    const u = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        twoFactorEnabled: true,
        twoFactorSecret: true,
        twoFactorBackupCodes: true,
        twoFactorLastStep: true,
      },
    });
    if (!u?.twoFactorEnabled || !u.twoFactorSecret) return false;
    const c = normalize(code);

    if (/^\d{6}$/.test(c)) {
      const secret = decryptString(u.twoFactorSecret, this.ctx(userId));
      const step = this.matchStep(secret, c);
      if (step === null) return false;
      if (u.twoFactorLastStep != null && step <= u.twoFactorLastStep) {
        return false; // replay of an already used (or older) code
      }
      // Conditional write: two parallel logins with one code, one wins.
      const res = await this.prisma.user.updateMany({
        where: {
          id: userId,
          OR: [
            { twoFactorLastStep: null },
            { twoFactorLastStep: { lt: step } },
          ],
        },
        data: { twoFactorLastStep: step },
      });
      return res.count === 1;
    }

    if (/^[0-9a-f]{10}$/.test(c)) {
      const h = hash(c);
      const match = u.twoFactorBackupCodes.find(
        (x) =>
          x.length === h.length &&
          timingSafeEqual(Buffer.from(x), Buffer.from(h)),
      );
      if (!match) return false;
      await this.prisma.user.update({
        where: { id: userId },
        data: {
          twoFactorBackupCodes: u.twoFactorBackupCodes.filter(
            (x) => x !== match,
          ),
        },
      });
      return true;
    }
    return false;
  }

  /** The 30s step the code belongs to, or null. */
  private matchStep(secret: string, code: string): bigint | null {
    const token = normalize(code);
    if (!/^\d{6}$/.test(token)) return null;
    const delta = speakeasy.totp.verifyDelta({
      secret,
      encoding: "base32",
      token,
      window: TOTP_WINDOW,
    });
    if (!delta) return null;
    return BigInt(Math.floor(Date.now() / 30_000) + delta.delta);
  }
}
