import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  OnModuleInit,
  Optional,
  ServiceUnavailableException,
} from "@nestjs/common";
import { Cron, CronExpression } from "@nestjs/schedule";
import { PrismaService } from "../../../prisma/prisma.service";
import { EmailService } from "../../../common/services/email.service";
import { DomainEventBus } from "../../outbox/domain-event-bus.service";
import { EventTypes } from "../../outbox/event-types";
import {
  CloudflareRegistrarClient,
  DomainQuote,
} from "./cloudflare-registrar.client";
import { CustomDomainService } from "./custom-domain.service";
import { setDomainSalesOpen } from "../../marketplace/preorder.const";

export const DOMAIN_ADDON_CODE = "domain_registration";

export type RegisteredDomainStatus =
  | "NONE"
  | "RESERVED"
  | "REGISTERING"
  | "REGISTERED"
  | "FAILED";

export interface DomainSearchResult {
  domain: string;
  available: boolean;
  /** Why it can't be bought: taken | premium | unsupported | too_expensive */
  reason?: string;
}

export interface RegisteredDomainView {
  domain: string | null;
  status: RegisteredDomainStatus;
  error: string | null;
  registeredAt: Date | null;
  expiresAt: Date | null;
  autoRenew: boolean;
  /** The yearly domain add-on is paid and live. */
  paid: boolean;
  /** Platform keys are set; without them nothing can be registered. */
  providerReady: boolean;
  tlds: string[];
  priceCents: number | null;
}

/** Turkish letters → ASCII, everything else not [a-z0-9-] dropped. */
export function toLabel(input: string): string {
  const map: Record<string, string> = {
    ç: "c",
    ğ: "g",
    ı: "i",
    İ: "i",
    ö: "o",
    ş: "s",
    ü: "u",
    Ç: "c",
    Ğ: "g",
    Ö: "o",
    Ş: "s",
    Ü: "u",
    â: "a",
    î: "i",
    û: "u",
  };
  return input
    .trim()
    .replace(/[çğıİöşüÇĞÖŞÜâîû]/g, (c) => map[c] ?? c)
    .toLowerCase()
    .replace(/\s+/g, "-")
    .replace(/[^a-z0-9-]/g, "")
    .replace(/-{2,}/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 63);
}

const UNPAID_HOLD_MS = 2 * 60 * 60 * 1000;
const STUCK_MS = 15 * 60 * 1000;

/**
 * Domain names sold through HummyTummy. The restaurant searches in the panel,
 * picks one (RESERVED), pays the yearly `domain_registration` add-on, and the
 * paid event registers it at Cloudflare Registrar, creates the DNS record and
 * connects it as the restaurant's own domain.
 *
 * Money rule (owner, 20 Dec 2026: no spend before a customer pays): nothing
 * billable runs unless the add-on is paid and live; the live price is
 * re-checked against DOMAIN_MAX_COST_USD right before registering; and the
 * Cloudflare auto-renewal follows the add-on (off as soon as it is cancelled
 * or lapses).
 */
@Injectable()
export class DomainRegistrationService implements OnModuleInit {
  private readonly log = new Logger(DomainRegistrationService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly cf: CloudflareRegistrarClient,
    private readonly customDomains: CustomDomainService,
    @Optional() private readonly bus?: DomainEventBus,
    @Optional() private readonly email?: EmailService,
  ) {}

  onModuleInit() {
    void this.refreshSalesOpen();
    this.bus?.on(EventTypes.AddOnPurchased, async (event) => {
      const p = event.payload as { tenantId?: string; addOnCode?: string };
      if (p?.addOnCode !== DOMAIN_ADDON_CODE || !p.tenantId) return;
      try {
        await this.onPaid(p.tenantId);
      } catch (e) {
        this.log.error(
          `domain fulfilment failed tenant=${p.tenantId}: ${(e as Error).message}`,
        );
      }
    });
    this.bus?.on(EventTypes.AddOnCancelled, async (event) => {
      const p = event.payload as { tenantId?: string; addOnCode?: string };
      if (p?.addOnCode !== DOMAIN_ADDON_CODE || !p.tenantId) return;
      try {
        await this.syncAutoRenew(p.tenantId);
      } catch (e) {
        this.log.error(
          `domain auto-renew off failed tenant=${p.tenantId}: ${(e as Error).message}`,
        );
      }
    });
  }

  get tlds(): string[] {
    return (process.env.DOMAIN_TLDS || "com,net,org,xyz,app")
      .split(",")
      .map((s) => s.trim().toLowerCase().replace(/^\./, ""))
      .filter(Boolean);
  }

  /** Highest first-year or renewal cost (USD) we accept for one domain. */
  get maxCostUsd(): number {
    const n = Number(process.env.DOMAIN_MAX_COST_USD);
    return Number.isFinite(n) && n > 0 ? n : 15;
  }

  private get opsEmail() {
    return process.env.DOMAIN_ORDER_EMAIL || "admin@hummytummy.com";
  }

  private select = {
    registeredDomain: true,
    registeredDomainStatus: true,
    registeredDomainError: true,
    registeredDomainAt: true,
    registeredDomainExpiresAt: true,
    registeredDomainAutoRenew: true,
    registeredDomainUpdatedAt: true,
  } as const;

  /** The live add-on row, if any (active = paid for the current period). */
  private async addOn(tenantId: string) {
    return this.prisma.tenantAddOn.findFirst({
      where: {
        tenantId,
        status: "active",
        addOn: { code: DOMAIN_ADDON_CODE },
      },
      select: { id: true, cancelAtPeriodEnd: true },
      orderBy: { activatedAt: "desc" },
    });
  }

  private async price(): Promise<number | null> {
    const row = await this.prisma.marketplaceAddOn.findFirst({
      where: { code: DOMAIN_ADDON_CODE },
      select: { priceCents: true },
    });
    return row?.priceCents ?? null;
  }

  async get(tenantId: string): Promise<RegisteredDomainView> {
    const [t, addOn, priceCents] = await Promise.all([
      this.prisma.tenant.findUniqueOrThrow({
        where: { id: tenantId },
        select: this.select,
      }),
      this.addOn(tenantId),
      this.price(),
    ]);
    return {
      domain: t.registeredDomain,
      status: t.registeredDomain
        ? ((t.registeredDomainStatus as RegisteredDomainStatus) ?? "RESERVED")
        : "NONE",
      error: t.registeredDomainError,
      registeredAt: t.registeredDomainAt,
      expiresAt: t.registeredDomainExpiresAt,
      autoRenew: t.registeredDomainAutoRenew,
      paid: !!addOn,
      providerReady: await this.cf.isReady(),
      tlds: this.tlds,
      priceCents,
    };
  }

  private parse(domain: string): { label: string; tld: string } | null {
    const d = domain.trim().toLowerCase().replace(/\.$/, "");
    const tld = this.tlds.find((x) => d.endsWith(`.${x}`));
    if (!tld) return null;
    const label = d.slice(0, -(tld.length + 1));
    if (!/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(label)) return null;
    return { label, tld };
  }

  private verdict(
    q: DomainQuote | undefined,
  ): DomainSearchResult["reason"] | null {
    if (!q) return "unsupported";
    if (q.tier === "premium" || q.reason === "domain_premium") return "premium";
    if (!q.registrable) {
      return q.reason === "domain_unavailable" ? "taken" : "unsupported";
    }
    if (q.currency && q.currency !== "USD") return "too_expensive";
    const worst = Math.max(q.registrationCost ?? 0, q.renewalCost ?? 0);
    if (!worst || worst > this.maxCostUsd) return "too_expensive";
    return null;
  }

  async search(
    query: string,
    tenantId?: string,
  ): Promise<DomainSearchResult[]> {
    if (!(await this.cf.isReady())) {
      throw new ServiceUnavailableException({
        message: "Domain registration is not set up yet",
        errorCode: "REGISTRAR_NOT_READY",
      });
    }
    const raw = query.trim().toLowerCase();
    // "lezzet.com" → label "lezzet", that extension first.
    const typed = this.tlds.find((x) => raw.endsWith(`.${x}`));
    const label = toLabel(
      typed ? raw.slice(0, -(typed.length + 1)) : raw.split(".")[0],
    );
    if (label.length < 2) {
      throw new BadRequestException({
        message: "Name too short",
        errorCode: "DOMAIN_NAME_TOO_SHORT",
      });
    }
    const order = typed
      ? [typed, ...this.tlds.filter((x) => x !== typed)]
      : this.tlds;
    const names = order.map((tld) => `${label}.${tld}`);
    const quotes = await this.cf.check(names);
    const byName = new Map(quotes.map((q) => [q.domain, q]));
    const taken = await this.prisma.tenant.findMany({
      where: {
        registeredDomain: { in: names },
        ...(tenantId ? { NOT: { id: tenantId } } : {}),
        OR: [
          { registeredDomainStatus: { not: "RESERVED" } },
          {
            registeredDomainUpdatedAt: {
              gt: new Date(Date.now() - UNPAID_HOLD_MS),
            },
          },
        ],
      },
      select: { registeredDomain: true },
    });
    const held = new Set(taken.map((t) => t.registeredDomain));
    return names.map((domain) => {
      const reason = held.has(domain)
        ? "taken"
        : this.verdict(byName.get(domain));
      return reason
        ? { domain, available: false, reason }
        : { domain, available: true };
    });
  }

  /** Pick a domain. If the add-on is already paid, registers it right away. */
  async reserve(
    tenantId: string,
    input: string,
  ): Promise<RegisteredDomainView> {
    const parsed = this.parse(input);
    if (!parsed) {
      throw new BadRequestException({
        message: "Unsupported domain",
        errorCode: "DOMAIN_UNSUPPORTED",
      });
    }
    const domain = `${parsed.label}.${parsed.tld}`;
    const current = await this.prisma.tenant.findUniqueOrThrow({
      where: { id: tenantId },
      select: this.select,
    });
    if (
      current.registeredDomain &&
      ["REGISTERED", "REGISTERING"].includes(
        current.registeredDomainStatus ?? "",
      )
    ) {
      throw new ConflictException({
        message: "A domain is already registered for this business",
        errorCode: "DOMAIN_ALREADY_REGISTERED",
      });
    }
    if (!(await this.cf.isReady())) {
      throw new ServiceUnavailableException({
        message: "Domain registration is not set up yet",
        errorCode: "REGISTRAR_NOT_READY",
      });
    }
    const [quote] = await this.cf.check([domain]);
    const reason = this.verdict(quote);
    if (reason) {
      throw new ConflictException({
        message: "Domain not available",
        errorCode: reason === "taken" ? "DOMAIN_TAKEN" : "DOMAIN_UNAVAILABLE",
      });
    }

    // Another business holding it unpaid for over 2 h loses the hold.
    const other = await this.prisma.tenant.findFirst({
      where: { registeredDomain: domain, NOT: { id: tenantId } },
      select: {
        id: true,
        registeredDomainStatus: true,
        registeredDomainUpdatedAt: true,
      },
    });
    if (other) {
      const stale =
        other.registeredDomainStatus === "RESERVED" &&
        (!other.registeredDomainUpdatedAt ||
          Date.now() - other.registeredDomainUpdatedAt.getTime() >
            UNPAID_HOLD_MS);
      if (!stale) {
        throw new ConflictException({
          message: "Domain not available",
          errorCode: "DOMAIN_TAKEN",
        });
      }
      await this.prisma.tenant.updateMany({
        where: {
          id: other.id,
          registeredDomain: domain,
          registeredDomainStatus: "RESERVED",
        },
        data: {
          registeredDomain: null,
          registeredDomainStatus: null,
          registeredDomainError: null,
        },
      });
    }

    try {
      await this.prisma.tenant.update({
        where: { id: tenantId },
        data: {
          registeredDomain: domain,
          registeredDomainStatus: "RESERVED",
          registeredDomainError: null,
          registeredDomainUpdatedAt: new Date(),
        },
      });
    } catch (e) {
      if ((e as { code?: string }).code === "P2002") {
        throw new ConflictException({
          message: "Domain not available",
          errorCode: "DOMAIN_TAKEN",
        });
      }
      throw e;
    }

    if (await this.addOn(tenantId)) await this.register(tenantId);
    return this.get(tenantId);
  }

  /** Drop an unpaid or failed choice. */
  async release(tenantId: string): Promise<RegisteredDomainView> {
    await this.prisma.tenant.updateMany({
      where: {
        id: tenantId,
        registeredDomainStatus: { in: ["RESERVED", "FAILED"] },
      },
      data: {
        registeredDomain: null,
        registeredDomainStatus: null,
        registeredDomainError: null,
        registeredDomainUpdatedAt: new Date(),
      },
    });
    return this.get(tenantId);
  }

  /** The yearly add-on was paid (first purchase or renewal). */
  async onPaid(tenantId: string): Promise<void> {
    const t = await this.prisma.tenant.findUniqueOrThrow({
      where: { id: tenantId },
      select: this.select,
    });
    if (!t.registeredDomain) return; // paid first, picks the name in the panel
    if (t.registeredDomainStatus === "REGISTERED") {
      await this.syncAutoRenew(tenantId);
      return;
    }
    if (["RESERVED", "FAILED"].includes(t.registeredDomainStatus ?? "")) {
      await this.register(tenantId);
    }
  }

  /**
   * Billable step. Claims the row (RESERVED|FAILED → REGISTERING) so two
   * triggers can never register twice, re-checks price, then registers.
   */
  async register(tenantId: string): Promise<void> {
    const t = await this.prisma.tenant.findUniqueOrThrow({
      where: { id: tenantId },
      select: { ...this.select, name: true },
    });
    const domain = t.registeredDomain;
    if (!domain) return;
    if (!(await this.addOn(tenantId))) return; // never spend unpaid

    const claim = await this.prisma.tenant.updateMany({
      where: {
        id: tenantId,
        registeredDomain: domain,
        registeredDomainStatus: { in: ["RESERVED", "FAILED"] },
      },
      data: {
        registeredDomainStatus: "REGISTERING",
        registeredDomainError: null,
        registeredDomainUpdatedAt: new Date(),
      },
    });
    if (claim.count === 0) return;

    if (!(await this.cf.isReady())) {
      await this.fail(
        tenantId,
        domain,
        t.name,
        "Alan adı kaydı şu an yapılamıyor; ekibimiz bilgilendirildi. Ücret tekrar alınmaz.",
        true,
      );
      return;
    }

    let costCents: number | null = null;
    try {
      const [quote] = await this.cf.check([domain]);
      const reason = this.verdict(quote);
      if (reason) {
        await this.fail(
          tenantId,
          domain,
          t.name,
          reason === "taken"
            ? "Bu alan adı az önce başkası tarafından alındı. Başka bir alan adı seçin; ücret tekrar alınmaz."
            : "Bu alan adı şu an satın alınamıyor. Başka bir alan adı seçin; ücret tekrar alınmaz.",
          true,
        );
        return;
      }
      costCents = Math.round((quote.registrationCost ?? 0) * 100);
      const res = await this.cf.register(domain);
      if (res.state === "failed") {
        await this.fail(
          tenantId,
          domain,
          t.name,
          res.error || "Kayıt başarısız oldu. Başka bir alan adı deneyin.",
          true,
        );
        return;
      }
      if (res.completed && res.state === "succeeded") {
        await this.finalize(tenantId, domain, t.name, res.expiresAt, costCents);
      } else {
        // 202: still processing; the sweep polls it.
        await this.prisma.tenant.update({
          where: { id: tenantId },
          data: { registeredDomainCostCents: costCents },
        });
      }
    } catch (e) {
      const msg = (e as Error).message.slice(0, 250);
      // Unknown outcome: leave REGISTERING so the sweep asks Cloudflare
      // before anything is retried (a blind retry could pay twice).
      this.log.error(`register ${domain} tenant=${tenantId} error: ${msg}`);
      await this.prisma.tenant.update({
        where: { id: tenantId },
        data: {
          registeredDomainError: msg,
          registeredDomainCostCents: costCents,
        },
      });
    }
  }

  private async finalize(
    tenantId: string,
    domain: string,
    tenantName: string,
    expiresAt: Date | null,
    costCents: number | null,
  ) {
    await this.prisma.tenant.update({
      where: { id: tenantId },
      data: {
        registeredDomainStatus: "REGISTERED",
        registeredDomainError: null,
        registeredDomainAt: new Date(),
        registeredDomainExpiresAt:
          expiresAt ?? new Date(Date.now() + 365 * 24 * 3600 * 1000),
        registeredDomainAutoRenew: true,
        ...(costCents != null ? { registeredDomainCostCents: costCents } : {}),
        registeredDomainUpdatedAt: new Date(),
      },
    });
    void this.email
      ?.sendPlainEmail(
        this.opsEmail,
        `Alan adı satın alındı: ${domain} (${tenantName})`,
        `${tenantName} için ${domain} Cloudflare Registrar'da 1 yıllığına kaydedildi` +
          (costCents != null
            ? ` (maliyet ${(costCents / 100).toFixed(2)} USD)`
            : "") +
          `. Otomatik yenileme, işletmenin yıllık alan adı eki sürdükçe açık kalır.`,
      )
      .catch(() => undefined);
    await this.connect(tenantId, domain);
    // The add-on may have been cancelled while this was running.
    await this.syncAutoRenew(tenantId);
  }

  /** DNS → our fallback origin, then the restaurant's own-domain record. */
  async connect(tenantId: string, domain: string): Promise<void> {
    try {
      const zoneId = await this.cf.ensureZone(domain);
      await this.cf.upsertCname(zoneId, domain, this.customDomains.target);
      await this.customDomains.set(tenantId, domain);
    } catch (e) {
      const msg = (e as Error).message.slice(0, 250);
      this.log.error(`connect ${domain} tenant=${tenantId}: ${msg}`);
      await this.prisma.tenant.update({
        where: { id: tenantId },
        data: { registeredDomainError: `Bağlantı kurulamadı: ${msg}` },
      });
    }
  }

  private async fail(
    tenantId: string,
    domain: string,
    tenantName: string,
    message: string,
    notify: boolean,
  ) {
    await this.prisma.tenant.update({
      where: { id: tenantId },
      data: {
        registeredDomainStatus: "FAILED",
        registeredDomainError: message.slice(0, 300),
        registeredDomainUpdatedAt: new Date(),
      },
    });
    if (notify) {
      void this.email
        ?.sendPlainEmail(
          this.opsEmail,
          `Alan adı alınamadı: ${domain} (${tenantName})`,
          `${tenantName} ödeme yaptı ama ${domain} kaydedilemedi: ${message}\nİşletme panelden başka bir alan adı seçebilir (ücret tekrar alınmaz). Seçmezse iade gerekebilir.`,
        )
        .catch(() => undefined);
    }
  }

  /** Cloudflare auto-renew = add-on live and not set to end. */
  async syncAutoRenew(tenantId: string): Promise<void> {
    const t = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
      select: this.select,
    });
    if (!t?.registeredDomain || t.registeredDomainStatus !== "REGISTERED")
      return;
    const addOn = await this.addOn(tenantId);
    const want = !!addOn && !addOn.cancelAtPeriodEnd;
    if (want === t.registeredDomainAutoRenew) return;
    await this.cf.setAutoRenew(t.registeredDomain, want);
    await this.prisma.tenant.update({
      where: { id: tenantId },
      data: {
        registeredDomainAutoRenew: want,
        registeredDomainUpdatedAt: new Date(),
      },
    });
    this.log.log(`auto-renew ${want ? "on" : "off"} for ${t.registeredDomain}`);
  }

  /** Store sells the add-on only while registering is really possible. */
  async refreshSalesOpen(): Promise<boolean> {
    const ok = await this.cf.isReady().catch(() => false);
    setDomainSalesOpen(ok);
    return ok;
  }

  /** Finishes slow registrations and keeps auto-renew in line with payment. */
  @Cron(CronExpression.EVERY_10_MINUTES, { name: "domain-registration-sweep" })
  async sweep(): Promise<void> {
    if (!(await this.refreshSalesOpen())) return;
    const rows = await this.prisma.tenant.findMany({
      where: { registeredDomainStatus: { in: ["REGISTERING", "REGISTERED"] } },
      select: {
        id: true,
        name: true,
        registeredDomainCostCents: true,
        ...this.select,
      },
    });
    for (const r of rows) {
      try {
        if (r.registeredDomainStatus === "REGISTERED") {
          await this.syncAutoRenew(r.id);
          continue;
        }
        const domain = r.registeredDomain as string;
        const age = Date.now() - (r.registeredDomainUpdatedAt?.getTime() ?? 0);
        if (age < 60_000) continue;
        const st = await this.cf.registrationStatus(domain);
        if (st?.state === "succeeded") {
          await this.finalize(
            r.id,
            domain,
            r.name,
            st.expiresAt,
            r.registeredDomainCostCents,
          );
        } else if (st?.state === "failed") {
          await this.fail(
            r.id,
            domain,
            r.name,
            st.error || "Kayıt başarısız oldu.",
            true,
          );
        } else if (!st && age > STUCK_MS) {
          // Cloudflare never saw it: safe to let the owner try again.
          await this.fail(
            r.id,
            domain,
            r.name,
            "Kayıt tamamlanamadı. Tekrar deneyin ya da başka bir alan adı seçin.",
            true,
          );
        }
      } catch (e) {
        this.log.warn(
          `domain sweep ${r.registeredDomain}: ${(e as Error).message}`,
        );
      }
    }
  }
}
