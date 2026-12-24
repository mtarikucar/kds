import {
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../../../prisma/prisma.service";
import { DEVICE_AUTH_PROVIDER } from "../../../common/constants/device-account";
import { UserRole } from "../../../common/constants/roles.enum";
import { TenantStatus } from "../../../common/constants/subscription.enum";
import { DemoGuardService } from "../../demo/demo-guard.service";
import { AuthResponseDto } from "../dto/auth-response.dto";
import { TokenService } from "../services/token.service";

/**
 * The only roles a pair code can open. A code is read off a screen and typed
 * by whoever holds the tablet, so it must never lead to the office.
 */
const SCREEN_ROLES: Record<string, { role: UserRole; name: string }> = {
  kds_screen: { role: UserRole.KITCHEN, name: "Mutfak ekranı" },
  tablet_waiter: { role: UserRole.WAITER, name: "Garson tableti" },
};

const BAD_CODE = "Bu kod geçersiz ya da süresi dolmuş. Yeni bir kod alın.";

/**
 * Turns a browser into a kitchen screen or a waiter tablet: the pair code
 * from the branch page is swapped, once, for a session of the screen's own
 * account in that branch.
 */
@Injectable()
export class ScreenService {
  private readonly logger = new Logger(ScreenService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly tokens: TokenService,
    private readonly demo: DemoGuardService,
  ) {}

  async connect(
    code: string,
    ip?: string,
    userAgent?: string,
  ): Promise<{
    auth: AuthResponseDto;
    screen: { id: string; kind: string; name: string };
  }> {
    const now = new Date();
    const device = await this.prisma.device.findUnique({
      where: { pairCode: code },
      include: {
        tenant: { select: { status: true } },
        branch: { select: { status: true } },
      },
    });
    const as = device ? SCREEN_ROLES[device.kind] : undefined;
    if (
      !device ||
      !as ||
      device.status !== "unprovisioned" ||
      !device.pairCodeExpiresAt ||
      device.pairCodeExpiresAt <= now ||
      device.branch.status !== "active" ||
      device.tenant.status !== TenantStatus.ACTIVE
    ) {
      throw new NotFoundException(BAD_CODE);
    }
    // Anyone can walk into the demo restaurant and make a code there.
    if (await this.demo.isDemoTenant(device.tenantId)) {
      throw new ForbiddenException(
        "Demo restoranına ekran bağlanamaz. Kendi hesabınızla deneyin.",
      );
    }

    const name = device.name ?? as.name;
    const user = await this.prisma.$transaction(async (tx) => {
      // Single use: of two screens typing the same code, one gets it.
      const claim = await tx.device.updateMany({
        where: {
          id: device.id,
          pairCode: code,
          status: "unprovisioned",
          pairCodeExpiresAt: { gt: now },
        },
        data: {
          status: "online",
          lastSeenAt: now,
          pairCode: null,
          pairCodeExpiresAt: null,
        },
      });
      if (claim.count === 0) throw new NotFoundException(BAD_CODE);
      const account = await tx.user.create({
        data: {
          email: `screen-${device.id}@devices.invalid`,
          // Not a bcrypt hash, so no password can ever match it.
          password: "!",
          firstName: name,
          lastName: "",
          role: as.role,
          status: "ACTIVE",
          authProvider: DEVICE_AUTH_PROVIDER,
          emailVerified: true,
          onboardingData: { hasSeenWelcome: true, skipAllTours: true },
          tenantId: device.tenantId,
          primaryBranchId: device.branchId,
        },
        select: {
          id: true,
          email: true,
          firstName: true,
          lastName: true,
          role: true,
          status: true,
          tenantId: true,
        },
      });
      await tx.device.updateMany({
        where: { id: device.id, tenantId: device.tenantId },
        data: { userId: account.id },
      });
      return account;
    });

    this.logger.log(
      `Screen connected: device=${device.id} kind=${device.kind} tenant=${device.tenantId}`,
    );
    return {
      auth: await this.tokens.generateTokens(user, ip, userAgent),
      screen: { id: device.id, kind: device.kind, name },
    };
  }

  /** "Still here" from a signed-in screen; keeps it shown as online. */
  async alive(userId: string): Promise<{ screen: boolean }> {
    const res = await this.prisma.device.updateMany({
      where: { userId, status: { not: "retired" } },
      data: { status: "online", lastSeenAt: new Date() },
    });
    return { screen: res.count > 0 };
  }
}
