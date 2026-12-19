import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { createHash } from "crypto";
import { promises as fs } from "fs";
import * as path from "path";
import sharp from "sharp";
import { PrismaService } from "../../prisma/prisma.service";
import {
  appUrls,
  CustomerAppConfig,
  letterIconSvg,
  resolveCustomerAppConfig,
} from "./customer-app.config";

const ICON_DIR = path.join(process.cwd(), "uploads", "app-icons");
const PLATFORM_HOSTS = ["hummytummy.com", "staging.hummytummy.com"];
const ICON_SIZES = [192, 512] as const;

@Injectable()
export class CustomerAppService {
  private iconCache = new Map<string, Buffer>();

  constructor(private readonly prisma: PrismaService) {}

  async getConfig(tenantId: string): Promise<CustomerAppConfig> {
    const row = await this.prisma.posSettings.findFirst({
      where: { tenantId, branchId: null },
      select: { customerAppSettings: true },
    });
    return resolveCustomerAppConfig(row?.customerAppSettings);
  }

  private async write(tenantId: string, cfg: CustomerAppConfig) {
    const existing = await this.prisma.posSettings.findFirst({
      where: { tenantId, branchId: null },
      select: { id: true },
    });
    if (existing) {
      await this.prisma.posSettings.update({
        where: { id: existing.id },
        data: { customerAppSettings: cfg as any },
      });
    } else {
      await this.prisma.posSettings.create({
        data: { tenantId, customerAppSettings: cfg as any },
      });
    }
  }

  /** Staff view: config plus defaults the form can prefill from the tenant. */
  async staffView(tenantId: string) {
    const [cfg, tenant] = await Promise.all([
      this.getConfig(tenantId),
      this.prisma.tenant.findUnique({
        where: { id: tenantId },
        select: { name: true },
      }),
    ]);
    return {
      ...cfg,
      restaurantName: tenant?.name ?? "",
      hasIcon: !!cfg.iconPath,
    };
  }

  async saveConfig(tenantId: string, input: Record<string, unknown>) {
    const current = await this.getConfig(tenantId);
    // iconPath only changes through the upload endpoint.
    const next = resolveCustomerAppConfig({
      ...current,
      ...input,
      iconPath: current.iconPath,
    });
    if (next.enabled && !next.name) {
      throw new BadRequestException("App name is required to publish");
    }
    if (next.enabled && (!current.enabled || !next.publishedAt)) {
      next.publishedAt = new Date().toISOString();
    }
    if (!next.shortName && next.name)
      next.shortName = next.name.slice(0, 12).trim();
    await this.write(tenantId, next);
    this.iconCache.clear();
    return this.staffView(tenantId);
  }

  async saveIcon(tenantId: string, buffer: Buffer) {
    let meta: Awaited<ReturnType<ReturnType<typeof sharp>["metadata"]>>;
    try {
      meta = await sharp(buffer).metadata();
    } catch {
      throw new BadRequestException("Invalid image");
    }
    if (!meta.format || !["png", "jpeg", "webp"].includes(meta.format)) {
      throw new BadRequestException("Invalid image");
    }
    const png = await sharp(buffer)
      .resize(512, 512, { fit: "cover", position: "centre" })
      .png()
      .toBuffer();
    await fs.mkdir(ICON_DIR, { recursive: true });
    const file = `${tenantId}-${Date.now()}.png`;
    await fs.writeFile(path.join(ICON_DIR, file), png);
    const cfg = await this.getConfig(tenantId);
    if (cfg.iconPath) {
      await fs
        .unlink(path.join(process.cwd(), cfg.iconPath))
        .catch(() => undefined);
    }
    await this.write(tenantId, {
      ...cfg,
      iconPath: `uploads/app-icons/${file}`,
    });
    this.iconCache.clear();
    return this.staffView(tenantId);
  }

  async removeIcon(tenantId: string) {
    const cfg = await this.getConfig(tenantId);
    if (cfg.iconPath) {
      await fs
        .unlink(path.join(process.cwd(), cfg.iconPath))
        .catch(() => undefined);
    }
    await this.write(tenantId, { ...cfg, iconPath: null });
    this.iconCache.clear();
    return this.staffView(tenantId);
  }

  private async liveConfig(tenantId: string) {
    const tenant = await this.prisma.tenant.findFirst({
      where: { id: tenantId, status: "ACTIVE" },
      select: {
        id: true,
        name: true,
        subdomain: true,
        customDomain: true,
        customDomainStatus: true,
      },
    });
    if (!tenant) throw new NotFoundException("Restaurant not found");
    const cfg = await this.getConfig(tenantId);
    return { tenant, cfg };
  }

  /** What the QR menu needs to decide whether to offer the install. */
  async publicInfo(tenantId: string) {
    const { tenant, cfg } = await this.liveConfig(tenantId);
    if (!cfg.enabled) return { enabled: false as const };
    const v = createHash("sha1")
      .update(
        JSON.stringify([
          cfg.iconPath,
          cfg.themeColor,
          cfg.name,
          cfg.publishedAt,
        ]),
      )
      .digest("hex")
      .slice(0, 10);
    return {
      enabled: true as const,
      name: cfg.name || tenant.name,
      shortName: cfg.shortName || (cfg.name || tenant.name).slice(0, 12),
      themeColor: cfg.themeColor,
      backgroundColor: cfg.backgroundColor,
      version: v,
    };
  }

  /** Which origin the guest installs from; anything unknown falls back to
   * the platform address so a forged origin can't hijack start_url. */
  private resolveOrigin(
    raw: string | undefined,
    tenant: {
      subdomain: string | null;
      customDomain: string | null;
      customDomainStatus: string | null;
    },
  ): { origin: string; platformRoot: boolean } {
    const fallback = {
      origin: (process.env.FRONTEND_URL || "https://hummytummy.com").replace(
        /\/+$/,
        "",
      ),
      platformRoot: true,
    };
    let u: URL;
    try {
      u = new URL(String(raw ?? ""));
    } catch {
      return fallback;
    }
    const host = u.hostname.toLowerCase();
    const origin = `${u.protocol}//${u.host}`;
    if (u.protocol === "https:") {
      if (PLATFORM_HOSTS.includes(host)) return { origin, platformRoot: true };
      if (
        tenant.subdomain &&
        PLATFORM_HOSTS.some((p) => host === `${tenant.subdomain}.${p}`)
      ) {
        return { origin, platformRoot: false };
      }
      if (
        tenant.customDomain &&
        tenant.customDomainStatus === "ACTIVE" &&
        host === tenant.customDomain
      ) {
        return { origin, platformRoot: false };
      }
    }
    if (
      process.env.NODE_ENV !== "production" &&
      (host === "localhost" || host === "127.0.0.1")
    ) {
      return { origin, platformRoot: true };
    }
    return fallback;
  }

  async manifest(
    tenantId: string,
    rawOrigin: string | undefined,
    apiBase: string,
  ) {
    const { tenant, cfg } = await this.liveConfig(tenantId);
    if (!cfg.enabled) throw new NotFoundException("App not published");
    const { origin, platformRoot } = this.resolveOrigin(rawOrigin, tenant);
    const urls = appUrls(origin, tenantId, platformRoot);
    const info = await this.publicInfo(tenantId);
    const v = "version" in info ? info.version : "1";
    const icon = (size: number) =>
      `${apiBase}/customer-public/app/${tenantId}/icon-${size}.png?v=${v}`;
    const name = cfg.name || tenant.name;
    const shortcuts = [
      cfg.shortcuts.orders && { name: "Siparişlerim", url: urls.orders },
      cfg.shortcuts.loyalty && {
        name: "Puan ve damga kartım",
        url: urls.loyalty,
      },
    ].filter(Boolean);
    return {
      id: urls.start.replace(/\?.*$/, ""),
      name,
      short_name: cfg.shortName || name.slice(0, 12),
      description: `${name} menü ve sipariş`,
      lang: "tr",
      start_url: urls.start,
      scope: urls.scope,
      display: "standalone",
      orientation: "portrait",
      background_color: cfg.backgroundColor,
      theme_color: cfg.themeColor,
      icons: [
        ...ICON_SIZES.map((s) => ({
          src: icon(s),
          sizes: `${s}x${s}`,
          type: "image/png",
          purpose: "any",
        })),
        {
          src: icon(512),
          sizes: "512x512",
          type: "image/png",
          purpose: "maskable",
        },
      ],
      shortcuts,
    };
  }

  async iconPng(tenantId: string, size: number): Promise<Buffer> {
    if (!(ICON_SIZES as readonly number[]).includes(size) && size !== 180) {
      throw new NotFoundException();
    }
    const { tenant, cfg } = await this.liveConfig(tenantId);
    const key = `${tenantId}:${size}:${cfg.iconPath}:${cfg.themeColor}:${cfg.name}`;
    const hit = this.iconCache.get(key);
    if (hit) return hit;
    let src: Buffer | null = null;
    if (cfg.iconPath) {
      src = await fs
        .readFile(path.join(process.cwd(), cfg.iconPath))
        .catch(() => null);
    }
    const out = src
      ? await sharp(src).resize(size, size, { fit: "cover" }).png().toBuffer()
      : await sharp(
          Buffer.from(
            letterIconSvg(cfg.name || tenant.name, cfg.themeColor, size),
          ),
        )
          .png()
          .toBuffer();
    if (this.iconCache.size > 500) this.iconCache.clear();
    this.iconCache.set(key, out);
    return out;
  }
}
