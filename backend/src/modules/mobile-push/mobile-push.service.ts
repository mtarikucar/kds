import { Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { PrismaService } from "../../prisma/prisma.service";
import { UserRole } from "../../common/constants/roles.enum";
import { BranchGuard } from "../auth/guards/branch.guard";
import {
  PushEvent,
  pushLocale,
  pushText,
  PushTextValues,
} from "./mobile-push.texts";
import {
  ApnsSender,
  decodeSecret,
  FcmSender,
  PushMessage,
  PushSender,
} from "./push-senders";
import { RegisterDeviceDto } from "./mobile-push.dto";
import { PushKind } from "./mobile-push.kinds";

const FLOOR_ROLES = [UserRole.ADMIN, UserRole.MANAGER, UserRole.WAITER];

const EVENTS: Record<
  PushEvent,
  { kind: PushKind; roles: UserRole[]; path: string }
> = {
  orderToApprove: { kind: "order", roles: FLOOR_ROLES, path: "/pos" },
  platformOrder: { kind: "order", roles: FLOOR_ROLES, path: "/pos" },
  kitchenOrder: {
    kind: "kitchen",
    roles: [UserRole.KITCHEN],
    path: "/kitchen",
  },
  waiterCall: { kind: "call", roles: FLOOR_ROLES, path: "/pos" },
  billRequest: { kind: "call", roles: FLOOR_ROLES, path: "/pos" },
  deliveryAssigned: {
    kind: "delivery",
    roles: [UserRole.COURIER],
    path: "/deliveries",
  },
};

const APP_ID = "com.hummytummy.app";
/** Sent at once; a large chain's phones go out in several rounds. */
const BATCH = 100;

/**
 * Notifications to the HummyTummy phone app. Nothing here may slow down or
 * break the order that caused it: every public method returns at once and
 * swallows its own failures. Without Apple/Google keys it does nothing.
 */
@Injectable()
export class MobilePushService {
  private readonly logger = new Logger(MobilePushService.name);
  private readonly senders: { ios?: PushSender; android?: PushSender } = {};

  constructor(
    private readonly prisma: PrismaService,
    config: ConfigService,
  ) {
    const key = config.get<string>("APNS_KEY_P8");
    const keyId = config.get<string>("APNS_KEY_ID");
    const teamId = config.get<string>("APNS_TEAM_ID");
    if (key && keyId && teamId) {
      this.setUp("ios", () => {
        return new ApnsSender({
          key: decodeSecret(key),
          keyId,
          teamId,
          topic: APP_ID,
          host:
            config.get<string>("APNS_SANDBOX") === "true"
              ? "https://api.sandbox.push.apple.com"
              : "https://api.push.apple.com",
        });
      });
    }
    const account = config.get<string>("FCM_SERVICE_ACCOUNT_JSON");
    if (account) {
      this.setUp(
        "android",
        () => new FcmSender(JSON.parse(decodeSecret(account))),
      );
    }
  }

  private setUp(platform: "ios" | "android", make: () => PushSender) {
    try {
      this.senders[platform] = make();
    } catch (e) {
      // A badly pasted key must not stop the whole server from starting.
      this.logger.error(`${platform} push key unusable: ${(e as Error).name}`);
    }
  }

  /** Which phones can be notified, so the app only asks when it is useful. */
  available() {
    return { ios: !!this.senders.ios, android: !!this.senders.android };
  }

  async register(
    user: { id: string; tenantId: string },
    dto: RegisterDeviceDto,
  ) {
    const data = {
      userId: user.id,
      tenantId: user.tenantId,
      platform: dto.platform,
      locale: dto.locale ?? null,
      appVersion: dto.appVersion ?? null,
    };
    const device = await this.prisma.mobileDevice.upsert({
      where: { token: dto.token },
      // The phone may have changed hands: the last one to sign in owns it.
      create: { token: dto.token, ...data },
      update: data,
      select: { muted: true },
    });
    return { muted: device.muted };
  }

  async setMuted(userId: string, token: string, muted: string[]) {
    await this.prisma.mobileDevice.updateMany({
      where: { token, userId },
      data: { muted },
    });
    return { muted };
  }

  async unregister(userId: string, token: string) {
    await this.prisma.mobileDevice.deleteMany({ where: { token, userId } });
  }

  /** Tell the people of this branch whose job it is. */
  notifyBranch(
    event: PushEvent,
    where: { tenantId: string; branchId: string | null | undefined },
    values: PushTextValues = {},
  ): void {
    const { branchId, tenantId } = where;
    if (!branchId) return;
    this.run(event, async () => {
      const devices = await this.prisma.mobileDevice.findMany({
        where: {
          tenantId,
          NOT: { muted: { has: EVENTS[event].kind } },
          user: { status: "ACTIVE", role: { in: EVENTS[event].roles } },
        },
        select: {
          token: true,
          platform: true,
          locale: true,
          user: {
            select: {
              role: true,
              primaryBranchId: true,
              branchAssignments: { select: { branchId: true } },
            },
          },
        },
      });
      return devices
        .filter(({ user }) =>
          BranchGuard.canAccessBranchStatic(
            user.role,
            branchId,
            user.primaryBranchId,
            user.branchAssignments.map((a) => a.branchId),
          ),
        )
        .map((d) => ({
          ...d,
          message: {
            ...pushText(event, pushLocale(d.locale), values),
            path: EVENTS[event].path,
            channel: EVENTS[event].kind,
          },
        }));
    });
  }

  /** Tell one person, for example the courier a delivery was given to. */
  notifyUser(
    event: PushEvent,
    userId: string,
    values: PushTextValues = {},
  ): void {
    this.run(event, async () => {
      const devices = await this.prisma.mobileDevice.findMany({
        where: { userId, NOT: { muted: { has: EVENTS[event].kind } } },
        select: { token: true, platform: true, locale: true },
      });
      return devices.map((d) => ({
        ...d,
        message: {
          ...pushText(event, pushLocale(d.locale), values),
          path: EVENTS[event].path,
          channel: EVENTS[event].kind,
        },
      }));
    });
  }

  /** Repeat an in-app notification (already written in words) on the phone. */
  notifyNotice(userIds: string[], text: { title: string; body: string }): void {
    if (!userIds.length) return;
    this.run("notice", async () => {
      const devices = await this.prisma.mobileDevice.findMany({
        where: {
          userId: { in: userIds },
          NOT: { muted: { has: "notice" } },
        },
        select: { token: true, platform: true },
      });
      return devices.map((d) => ({
        ...d,
        message: { ...text, path: "/dashboard", channel: "notice" },
      }));
    });
  }

  private run(
    label: string,
    find: () => Promise<
      { token: string; platform: string; message: PushMessage }[]
    >,
  ): void {
    if (!this.senders.ios && !this.senders.android) return;
    void find()
      .then((targets) => this.deliver(targets))
      .catch((e: Error) =>
        this.logger.warn(`push "${label}" failed: ${e.message}`),
      );
  }

  private async deliver(
    targets: { token: string; platform: string; message: PushMessage }[],
  ) {
    for (const platform of ["ios", "android"] as const) {
      const sender = this.senders[platform];
      const mine = targets.filter((t) => t.platform === platform);
      if (!sender) continue;
      for (let i = 0; i < mine.length; i += BATCH) {
        const batch = mine.slice(i, i + BATCH);
        const results = await sender.send(batch);
        const gone = batch
          .filter((_, n) => results[n].outcome === "gone")
          .map((t) => t.token);
        if (gone.length) {
          await this.prisma.mobileDevice.deleteMany({
            where: { token: { in: gone } },
          });
        }
        const failed = results.find((r) => r.outcome === "failed");
        if (failed) {
          this.logger.warn(`${platform} push refused: ${failed.reason}`);
        }
      }
    }
  }
}
