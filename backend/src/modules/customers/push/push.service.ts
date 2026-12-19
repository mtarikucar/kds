import { BadRequestException, Injectable, Logger } from "@nestjs/common";
import * as webpush from "web-push";
import { PrismaService } from "../../../prisma/prisma.service";
import {
  decryptString,
  encryptString,
} from "../../../common/helpers/encryption.helper";
import { CustomerAppService } from "../customer-app.service";
import { appUrls } from "../customer-app.config";
import { StampCardService } from "../stamp-card.service";

export interface PushPayload {
  title: string;
  body: string;
  icon?: string;
  tag?: string;
}

const VAPID_CONTEXT = "push-vapid";
const SUBJECT = "mailto:admin@hummytummy.com";
const B64URL = /^[A-Za-z0-9_-]+$/;

@Injectable()
export class PushService {
  private readonly log = new Logger(PushService.name);
  private keys?: Promise<{ publicKey: string; privateKey: string }>;

  constructor(
    private readonly prisma: PrismaService,
    private readonly app: CustomerAppService,
    private readonly members: StampCardService,
  ) {}

  /** Platform VAPID pair: env first, else generated once and kept in the DB. */
  vapid(): Promise<{ publicKey: string; privateKey: string }> {
    if (!this.keys) {
      this.keys = (async () => {
        const { VAPID_PUBLIC_KEY: pub, VAPID_PRIVATE_KEY: priv } = process.env;
        if (pub && priv) return { publicKey: pub, privateKey: priv };
        let row = await this.prisma.pushVapidKey.findUnique({
          where: { id: "default" },
        });
        if (!row) {
          const k = webpush.generateVAPIDKeys();
          row = await this.prisma.pushVapidKey.upsert({
            where: { id: "default" },
            create: {
              id: "default",
              publicKey: k.publicKey,
              privateKey: encryptString(k.privateKey, VAPID_CONTEXT),
            },
            update: {},
          });
        }
        return {
          publicKey: row.publicKey,
          privateKey: decryptString(row.privateKey, VAPID_CONTEXT),
        };
      })().catch((e) => {
        this.keys = undefined;
        throw e;
      });
    }
    return this.keys;
  }

  async publicKey() {
    return { publicKey: (await this.vapid()).publicKey };
  }

  async subscribe(input: {
    tenantId: string;
    token?: string;
    origin?: string;
    subscription: { endpoint: string; keys: { p256dh: string; auth: string } };
  }) {
    const { tenantId, subscription: s } = input;
    let endpoint: URL;
    try {
      endpoint = new URL(s.endpoint);
    } catch {
      throw new BadRequestException("Invalid subscription");
    }
    if (
      endpoint.protocol !== "https:" ||
      !B64URL.test(s.keys?.p256dh ?? "") ||
      !B64URL.test(s.keys?.auth ?? "")
    ) {
      throw new BadRequestException("Invalid subscription");
    }
    const tenant = await this.prisma.tenant.findFirst({
      where: { id: tenantId, status: "ACTIVE" },
      select: {
        id: true,
        subdomain: true,
        customDomain: true,
        customDomainStatus: true,
      },
    });
    if (!tenant) throw new BadRequestException("Restaurant not found");

    let customerId: string | null = null;
    if (input.token) {
      customerId = await this.members
        .customerByToken(tenantId, input.token)
        .then((c) => c.id)
        .catch(() => null);
    }
    const { origin } = this.app.resolveOrigin(input.origin, tenant);
    const data = {
      tenantId,
      customerId,
      p256dh: s.keys.p256dh,
      auth: s.keys.auth,
      origin,
      failures: 0,
    };
    await this.prisma.pushSubscription.upsert({
      where: { endpoint: s.endpoint },
      create: { endpoint: s.endpoint, ...data },
      update: data,
    });
    return { subscribed: true };
  }

  async unsubscribe(endpoint: string) {
    await this.prisma.pushSubscription.deleteMany({ where: { endpoint } });
    return { subscribed: false };
  }

  async audienceSize(tenantId: string) {
    return this.prisma.pushSubscription.count({ where: { tenantId } });
  }

  /** Send to every subscribed device of a restaurant. Gone devices (404/410)
   * are removed; others are retried next campaign and dropped after 5 fails. */
  async sendToTenant(tenantId: string, payload: PushPayload) {
    const { publicKey, privateKey } = await this.vapid();
    const subs = await this.prisma.pushSubscription.findMany({
      where: { tenantId },
    });
    let sent = 0;
    let failed = 0;
    const gone: string[] = [];
    const ok: string[] = [];
    const soft: string[] = [];
    const queue = [...subs];
    const worker = async () => {
      for (let s = queue.shift(); s; s = queue.shift()) {
        const platformRoot = isPlatformHost(s.origin);
        const url = appUrls(s.origin, tenantId, platformRoot).start.replace(
          "source=app",
          "source=push",
        );
        try {
          await webpush.sendNotification(
            { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
            JSON.stringify({ ...payload, url }),
            {
              vapidDetails: { subject: SUBJECT, publicKey, privateKey },
              TTL: 6 * 3600,
              urgency: "normal",
            },
          );
          sent++;
          ok.push(s.id);
        } catch (e: any) {
          failed++;
          if (e?.statusCode === 404 || e?.statusCode === 410 || s.failures >= 4)
            gone.push(s.id);
          else soft.push(s.id);
        }
      }
    };
    await Promise.all(
      Array.from({ length: Math.min(10, subs.length) }, worker),
    );
    if (gone.length)
      await this.prisma.pushSubscription.deleteMany({
        where: { id: { in: gone } },
      });
    if (ok.length) {
      await this.prisma.pushSubscription.updateMany({
        where: { id: { in: ok } },
        data: { lastSuccessAt: new Date(), failures: 0 },
      });
    }
    if (soft.length) {
      await this.prisma.pushSubscription.updateMany({
        where: { id: { in: soft } },
        data: { failures: { increment: 1 } },
      });
    }
    if (failed)
      this.log.warn(
        `push tenant=${tenantId} sent=${sent} failed=${failed} removed=${gone.length}`,
      );
    return { sent, failed };
  }
}

/** hummytummy.com / staging.hummytummy.com / local dev serve the menu under
 * /qr-menu/:tenantId; a restaurant subdomain or own domain serves it at /. */
export function isPlatformHost(origin: string): boolean {
  try {
    const h = new URL(origin).hostname;
    return (
      h === "hummytummy.com" ||
      h === "staging.hummytummy.com" ||
      h === "localhost" ||
      h === "127.0.0.1"
    );
  } catch {
    return true;
  }
}
