import {
  BadRequestException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from "@nestjs/common";
import { createHash, randomBytes } from "crypto";
import { PrismaService } from "../../prisma/prisma.service";
import { ScreenSessionService, MintingKey } from "./screen-session.service";
import { PartnerScope } from "./partner.constants";

/** keyId prefix of the tenant's built-in kiosk key (not a partner's key). */
export const KIOSK_KEY_PREFIX = "pk_kiosk_";
export const KIOSK_KEY_NAME = "HummyTummy Kiosk";
const KIOSK_SCOPES: PartnerScope[] = [
  "menu:read",
  "orders:write",
  "orders:read",
];

const sha256Hex = (s: string) => createHash("sha256").update(s).digest("hex");

/**
 * Self-order kiosk. A kiosk is a first-party "screen": it rides the same
 * screen-session tokens and /v1/display surface a partner screen uses, but
 * the session is minted by a signed-in ADMIN/MANAGER on the device itself,
 * through a built-in per-tenant key (no partner backend involved).
 */
@Injectable()
export class KioskService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly screenSessions: ScreenSessionService,
  ) {}

  /** The tenant's built-in kiosk key, created on first use. */
  private async kioskKey(tenantId: string): Promise<MintingKey> {
    const existing = await this.prisma.partnerApiKey.findFirst({
      where: {
        tenantId,
        status: "active",
        keyId: { startsWith: KIOSK_KEY_PREFIX },
      },
      select: {
        id: true,
        tenantId: true,
        scopes: true,
        allowedBranchIds: true,
      },
    });
    if (existing) return existing;
    return this.prisma.partnerApiKey.create({
      data: {
        tenantId,
        keyId: `${KIOSK_KEY_PREFIX}${randomBytes(9).toString("base64url")}`,
        // Never used to authenticate: kiosk sessions are minted over JWT.
        secretHash: sha256Hex(randomBytes(32).toString("hex")),
        name: KIOSK_KEY_NAME,
        scopes: KIOSK_SCOPES,
      },
      select: {
        id: true,
        tenantId: true,
        scopes: true,
        allowedBranchIds: true,
      },
    });
  }

  /** Turn the current device into a kiosk for one branch. Tokens returned once. */
  async start(tenantId: string, branchId: string | null | undefined) {
    const branch = branchId
      ? { id: branchId }
      : await this.prisma.branch.findFirst({
          where: { tenantId, status: "active" },
          orderBy: { createdAt: "asc" },
          select: { id: true },
        });
    if (!branch)
      throw new BadRequestException("No active branch for the kiosk");
    const key = await this.kioskKey(tenantId);
    return this.screenSessions.mint(key, {
      branchId: branch.id,
      scopes: KIOSK_SCOPES,
    });
  }

  /** Kiosk-side token rotation, by refresh token only (the device has no JWT). */
  async refresh(rawRefresh: string) {
    if (!rawRefresh) throw new UnauthorizedException("Missing refresh token");
    const session = await this.prisma.screenSession.findFirst({
      where: { refreshTokenHash: sha256Hex(rawRefresh), status: "active" },
      select: {
        partnerApiKey: {
          select: {
            id: true,
            tenantId: true,
            scopes: true,
            allowedBranchIds: true,
            keyId: true,
            status: true,
          },
        },
      },
    });
    const key = session?.partnerApiKey;
    if (
      !key ||
      key.status !== "active" ||
      !key.keyId.startsWith(KIOSK_KEY_PREFIX)
    ) {
      throw new UnauthorizedException("Invalid or expired refresh token");
    }
    return this.screenSessions.refresh(key, rawRefresh);
  }

  /** Active kiosks of the tenant (for the admin list). */
  list(tenantId: string) {
    return this.prisma.screenSession.findMany({
      where: {
        tenantId,
        status: "active",
        partnerApiKey: { keyId: { startsWith: KIOSK_KEY_PREFIX } },
      },
      select: { id: true, branchId: true, createdAt: true, lastSeenAt: true },
      orderBy: { createdAt: "desc" },
    });
  }

  async revoke(tenantId: string, id: string) {
    const row = await this.prisma.screenSession.findFirst({
      where: {
        id,
        tenantId,
        partnerApiKey: { keyId: { startsWith: KIOSK_KEY_PREFIX } },
      },
      select: { id: true },
    });
    if (!row) throw new NotFoundException("Kiosk not found");
    await this.screenSessions.revoke(tenantId, id);
    return { revoked: true };
  }
}
