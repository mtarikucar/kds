import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
  Optional,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../../prisma/prisma.service";
import { EmailService } from "../../../common/services/email.service";
import { EntitlementService } from "../../entitlements/entitlement.service";
import { setCustomDomainOrigins } from "../../../common/net/custom-domain-origins";
import {
  CloudflareSaasClient,
  CustomHostnameState,
} from "./cloudflare-saas.client";
import { isApexLike, normalizeDomain } from "./custom-domain.util";

export interface DnsRecord {
  type: string;
  name: string;
  value: string;
  purpose: "route" | "verify";
}

export interface CustomDomainView {
  domain: string | null;
  status: "NONE" | "PENDING" | "ACTIVE" | "FAILED";
  records: DnsRecord[];
  error: string | null;
  checkedAt: Date | null;
  apexLike: boolean;
  /** false until the platform's Cloudflare for SaaS keys are set. */
  providerReady: boolean;
  target: string;
}

const RECHECK_MS = 30_000;
const ORIGIN_REFRESH_MS = 60_000;

@Injectable()
export class CustomDomainService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger(CustomDomainService.name);
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly cf: CloudflareSaasClient,
    @Optional() private readonly email?: EmailService,
    @Optional() private readonly entitlements?: EntitlementService,
  ) {}

  /** Own domain is the paid `custom_domain` add-on (feature.customDomain). */
  private async entitled(tenantId: string): Promise<boolean> {
    if (!this.entitlements) return true;
    try {
      const set = await this.entitlements.getForTenant(tenantId);
      return !!set.features?.customDomain;
    } catch {
      return false;
    }
  }

  /**
   * Cloudflare for SaaS includes 100 custom hostnames for free; past that
   * each one is billed. We never cross the limit on our own: new domains
   * are refused at the limit and the team is emailed as it gets close.
   */
  get limit(): number {
    const n = Number(process.env.CUSTOM_DOMAIN_LIMIT);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 100;
  }

  private async enforceLimit(): Promise<void> {
    const used = await this.prisma.tenant.count({
      where: { customDomain: { not: null } },
    });
    if (used >= this.limit) {
      throw new ConflictException({
        message: "Custom domain limit reached",
        errorCode: "DOMAIN_LIMIT",
      });
    }
    const after = used + 1;
    const warnAt = Math.max(1, this.limit - 10);
    if (after >= warnAt && this.email) {
      void this.email
        .sendPlainEmail(
          process.env.CUSTOM_DOMAIN_ALERT_EMAIL || "admin@hummytummy.com",
          `Kendi alan adı sınırına yaklaşıldı (${after}/${this.limit})`,
          `${after} işletme kendi alan adını bağladı. Cloudflare for SaaS ilk ${this.limit} alan adında ücretsiz; sınıra ulaşınca yeni alan adı kabul edilmez. Sınırı CUSTOM_DOMAIN_LIMIT ile yükseltmeden önce Cloudflare ücretini kontrol edin.`,
        )
        .catch(() => undefined);
    }
  }

  /** Where the restaurant's CNAME must point (our Cloudflare fallback origin). */
  get target(): string {
    return process.env.CUSTOM_DOMAIN_TARGET || "domains.hummytummy.com";
  }

  async onModuleInit() {
    await this.refreshOrigins();
    this.timer = setInterval(
      () => void this.refreshOrigins(),
      ORIGIN_REFRESH_MS,
    );
    this.timer.unref?.();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async refreshOrigins(): Promise<void> {
    try {
      const rows = await this.prisma.tenant.findMany({
        where: {
          customDomainStatus: "ACTIVE",
          customDomain: { not: null },
          status: "ACTIVE",
        },
        select: { id: true, customDomain: true },
      });
      const live: string[] = [];
      for (const r of rows) {
        if (await this.entitled(r.id)) live.push(r.customDomain as string);
      }
      setCustomDomainOrigins(live);
    } catch (e) {
      this.log.warn(
        `custom domain origin refresh failed: ${(e as Error).message}`,
      );
    }
  }

  private view(t: {
    customDomain: string | null;
    customDomainStatus: string | null;
    customDomainRecords: Prisma.JsonValue | null;
    customDomainError: string | null;
    customDomainCheckedAt: Date | null;
  }): CustomDomainView {
    const domain = t.customDomain;
    const records = Array.isArray(t.customDomainRecords)
      ? (t.customDomainRecords as unknown as DnsRecord[])
      : [];
    return {
      domain,
      status: domain
        ? ((t.customDomainStatus as CustomDomainView["status"]) ?? "PENDING")
        : "NONE",
      records,
      error: t.customDomainError,
      checkedAt: t.customDomainCheckedAt,
      apexLike: domain ? isApexLike(domain) : false,
      providerReady: this.cf.isConfigured(),
      target: this.target,
    };
  }

  private recordsFor(
    domain: string,
    state?: CustomHostnameState | null,
  ): DnsRecord[] {
    const recs: DnsRecord[] = [
      { type: "CNAME", name: domain, value: this.target, purpose: "route" },
    ];
    if (state?.ownership && state.status !== "active") {
      recs.push({ ...state.ownership, purpose: "verify" });
    }
    return recs;
  }

  private statusFrom(state: CustomHostnameState): CustomDomainView["status"] {
    if (state.status === "active" && state.sslStatus === "active")
      return "ACTIVE";
    if (["moved", "deleted", "blocked"].includes(state.status)) return "FAILED";
    return "PENDING";
  }

  private select = {
    customDomain: true,
    customDomainStatus: true,
    customDomainProviderId: true,
    customDomainRecords: true,
    customDomainError: true,
    customDomainCheckedAt: true,
  } as const;

  async get(tenantId: string): Promise<CustomDomainView> {
    const t = await this.prisma.tenant.findUniqueOrThrow({
      where: { id: tenantId },
      select: this.select,
    });
    // Check-on-read: a pending domain is re-checked at most every 30 s
    // while the owner has the settings page open.
    if (
      t.customDomain &&
      t.customDomainStatus === "PENDING" &&
      (!t.customDomainCheckedAt ||
        Date.now() - t.customDomainCheckedAt.getTime() > RECHECK_MS)
    ) {
      return this.check(tenantId);
    }
    return this.view(t);
  }

  async set(tenantId: string, input: string): Promise<CustomDomainView> {
    const parsed = normalizeDomain(input);
    if ("error" in parsed) {
      throw new BadRequestException({
        message: "Invalid domain",
        errorCode: parsed.error,
      });
    }
    const domain = parsed.domain;
    const current = await this.prisma.tenant.findUniqueOrThrow({
      where: { id: tenantId },
      select: this.select,
    });
    if (current.customDomain === domain) return this.get(tenantId);

    const owner = await this.prisma.tenant.findFirst({
      where: { customDomain: domain, NOT: { id: tenantId } },
      select: { id: true },
    });
    if (owner) {
      throw new ConflictException({
        message: "Domain already in use",
        errorCode: "DOMAIN_TAKEN",
      });
    }

    if (!current.customDomain) await this.enforceLimit();

    if (current.customDomainProviderId)
      await this.cf.remove(current.customDomainProviderId);

    let state: CustomHostnameState | null = null;
    let error: string | null = null;
    if (this.cf.isConfigured()) {
      try {
        state = await this.cf.create(domain);
      } catch (e) {
        error = (e as Error).message.slice(0, 300);
      }
    }
    try {
      await this.prisma.tenant.update({
        where: { id: tenantId },
        data: {
          customDomain: domain,
          customDomainStatus: state
            ? this.statusFrom(state)
            : error
              ? "FAILED"
              : "PENDING",
          customDomainProviderId: state?.id ?? null,
          customDomainRecords: this.recordsFor(
            domain,
            state,
          ) as unknown as Prisma.InputJsonValue,
          customDomainError: error ?? (state?.errors[0]?.slice(0, 300) || null),
          customDomainCheckedAt: new Date(),
        },
      });
    } catch (e) {
      if ((e as Prisma.PrismaClientKnownRequestError).code === "P2002") {
        throw new ConflictException({
          message: "Domain already in use",
          errorCode: "DOMAIN_TAKEN",
        });
      }
      throw e;
    }
    await this.refreshOrigins();
    return this.get(tenantId);
  }

  async check(tenantId: string): Promise<CustomDomainView> {
    const t = await this.prisma.tenant.findUniqueOrThrow({
      where: { id: tenantId },
      select: this.select,
    });
    if (!t.customDomain) return this.view(t);

    let providerId = t.customDomainProviderId;
    let state: CustomHostnameState | null = null;
    let error: string | null = t.customDomainError;
    if (this.cf.isConfigured()) {
      try {
        // Saved before the keys existed: register it now.
        state = providerId
          ? await this.cf.get(providerId)
          : await this.cf.create(t.customDomain);
        if (state) {
          providerId = state.id;
          error = state.errors[0]?.slice(0, 300) || null;
        }
      } catch (e) {
        error = (e as Error).message.slice(0, 300);
      }
    }
    const status = state
      ? this.statusFrom(state)
      : (t.customDomainStatus ?? "PENDING");
    const updated = await this.prisma.tenant.update({
      where: { id: tenantId },
      data: {
        customDomainStatus: status,
        customDomainProviderId: providerId,
        customDomainRecords: this.recordsFor(
          t.customDomain,
          state,
        ) as unknown as Prisma.InputJsonValue,
        customDomainError: status === "ACTIVE" ? null : error,
        customDomainCheckedAt: new Date(),
      },
      select: this.select,
    });
    if (status !== t.customDomainStatus) await this.refreshOrigins();
    return this.view(updated);
  }

  async remove(tenantId: string): Promise<CustomDomainView> {
    const t = await this.prisma.tenant.findUniqueOrThrow({
      where: { id: tenantId },
      select: this.select,
    });
    if (t.customDomainProviderId)
      await this.cf.remove(t.customDomainProviderId);
    const updated = await this.prisma.tenant.update({
      where: { id: tenantId },
      data: {
        customDomain: null,
        customDomainStatus: null,
        customDomainProviderId: null,
        customDomainRecords: Prisma.DbNull,
        customDomainError: null,
        customDomainCheckedAt: null,
      },
      select: this.select,
    });
    await this.refreshOrigins();
    return this.view(updated);
  }

  /** Public lookup for the QR menu served on the restaurant's own domain. */
  async tenantIdForHost(host: string): Promise<string | null> {
    const parsed = normalizeDomain(host);
    if ("error" in parsed) return null;
    const t = await this.prisma.tenant.findFirst({
      where: {
        customDomain: parsed.domain,
        customDomainStatus: "ACTIVE",
        status: "ACTIVE",
      },
      select: { id: true },
    });
    if (!t || !(await this.entitled(t.id))) return null;
    return t.id;
  }
}
