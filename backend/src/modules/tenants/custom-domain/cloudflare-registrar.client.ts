import { Injectable, Logger } from "@nestjs/common";
import axios from "axios";

/**
 * Thin client for Cloudflare Registrar (domain search, availability, at-cost
 * registration) and the DNS of the zones those domains get.
 *
 * Env:
 *   CLOUDFLARE_REGISTRAR_API_TOKEN  account token: Registrar Domains Admin,
 *                                   Zone Edit + DNS Edit (account's zones).
 *                                   Falls back to CLOUDFLARE_SAAS_API_TOKEN
 *                                   when that token carries these too.
 *   CLOUDFLARE_ACCOUNT_ID           the account that owns the registrations;
 *                                   defaults to the owner of CLOUDFLARE_ZONE_ID
 *   CLOUDFLARE_REGISTRAR_CONTACT    optional JSON registrant contact;
 *                                   defaults to HUMMYTUMMY_REGISTRANT (never
 *                                   the account's shared default entry)
 *
 * Registration is billable and non-refundable: it charges the account's
 * default payment method. Callers only register after the customer paid.
 */
export interface DomainQuote {
  domain: string;
  registrable: boolean;
  /** standard | premium; premium is never registered. */
  tier: string;
  reason?: string;
  currency?: string;
  registrationCost?: number;
  renewalCost?: number;
}

export interface RegistrationResult {
  /** succeeded | failed | pending | in_progress | action_required | blocked */
  state: string;
  completed: boolean;
  expiresAt: Date | null;
  error: string | null;
}

/** Seller of record (refund-policy.tr.md), mail to the business inbox. */
export const HUMMYTUMMY_REGISTRANT = {
  email: "admin@hummytummy.com",
  phone: "+90.8508407303",
  postal_info: {
    name: "Beyza Uçar",
    organization: "HummyTummy",
    address: {
      street: "Türbe Mah. 92236 Sk. İnan Apt. No: 14 İç Kapı No: 1",
      city: "Ereğli",
      state: "Konya",
      postal_code: "42310",
      country_code: "TR",
    },
  },
} as const;

@Injectable()
export class CloudflareRegistrarClient {
  private readonly log = new Logger(CloudflareRegistrarClient.name);

  private accountFromZone: string | null = null;

  /** Own token if set, else the custom-hostnames token (same account). */
  private get token() {
    return (
      process.env.CLOUDFLARE_REGISTRAR_API_TOKEN ||
      process.env.CLOUDFLARE_SAAS_API_TOKEN ||
      ""
    );
  }
  private get account() {
    return process.env.CLOUDFLARE_ACCOUNT_ID || this.accountFromZone || "";
  }

  isConfigured(): boolean {
    return (
      !!this.token &&
      (/^[a-f0-9]{32}$/.test(process.env.CLOUDFLARE_ACCOUNT_ID || "") ||
        /^[a-f0-9]{32}$/.test(process.env.CLOUDFLARE_ZONE_ID || ""))
    );
  }

  private probe: { ok: boolean; at: number } | null = null;

  /**
   * Keys set AND the token may use Registrar (the shared custom-hostnames
   * token may not). Probed with a read-only call, cached 10 minutes.
   */
  async isReady(): Promise<boolean> {
    if (!this.isConfigured()) return false;
    if (this.probe && Date.now() - this.probe.at < 10 * 60_000)
      return this.probe.ok;
    let ok = false;
    try {
      await this.ensureAccount();
      await this.call(
        "GET",
        `/accounts/${this.account}/registrar/registrations`,
      );
      ok = true;
    } catch (e) {
      this.log.warn(`registrar not usable: ${(e as Error).message}`);
    }
    this.probe = { ok, at: Date.now() };
    return ok;
  }

  /**
   * Without CLOUDFLARE_ACCOUNT_ID the account is the one that owns the
   * hummytummy.com zone (CLOUDFLARE_ZONE_ID), read once.
   */
  private async ensureAccount(): Promise<string> {
    if (this.account) return this.account;
    const { result } = await this.call<any>(
      "GET",
      `/zones/${process.env.CLOUDFLARE_ZONE_ID}`,
    );
    this.accountFromZone = String(result?.account?.id ?? "") || null;
    if (!this.accountFromZone) throw new Error("Cloudflare account not found");
    return this.accountFromZone;
  }

  private async call<T>(
    method: "GET" | "POST" | "PATCH",
    path: string,
    data?: unknown,
    params?: Record<string, string | number>,
  ): Promise<{ status: number; result: T }> {
    const res = await axios.request({
      method,
      url: `https://api.cloudflare.com/client/v4${path}`,
      data,
      params,
      headers: { Authorization: `Bearer ${this.token}` },
      // A registration holds the connection up to ~10 s while it completes.
      timeout: 30_000,
      validateStatus: () => true,
    });
    const body = res.data ?? {};
    if (res.status >= 300 || body.success === false) {
      const msg = (body.errors ?? [])
        .map((e: any) => e?.message)
        .filter(Boolean)
        .join("; ");
      const err = new Error(msg || `Cloudflare HTTP ${res.status}`);
      (err as any).status = res.status;
      throw err;
    }
    return { status: res.status, result: body.result as T };
  }

  /** Authoritative availability + price (max 20 per call). */
  async check(domains: string[]): Promise<DomainQuote[]> {
    if (!domains.length) return [];
    await this.ensureAccount();
    const { result } = await this.call<any>(
      "POST",
      `/accounts/${this.account}/registrar/domain-check`,
      { domains: domains.slice(0, 20) },
    );
    return ((result?.domains ?? []) as any[]).map((d) => ({
      domain: String(d.name),
      registrable: d.registrable === true,
      tier: String(d.tier ?? "standard"),
      reason: d.reason,
      currency: d.pricing?.currency,
      registrationCost:
        d.pricing?.registration_cost != null
          ? Number(d.pricing.registration_cost)
          : undefined,
      renewalCost:
        d.pricing?.renewal_cost != null
          ? Number(d.pricing.renewal_cost)
          : undefined,
    }));
  }

  /**
   * Registrant for every domain we register. Always sent explicitly: the
   * Cloudflare account is shared with the owner's other businesses, whose
   * default address-book entry must never end up on a HummyTummy domain.
   * Defaults to the seller on HummyTummy's legal pages (tax certificate);
   * CLOUDFLARE_REGISTRAR_CONTACT (JSON) overrides it.
   */
  private contact(): Record<string, unknown> {
    const raw = process.env.CLOUDFLARE_REGISTRAR_CONTACT;
    if (raw) {
      try {
        return { registrant: JSON.parse(raw) };
      } catch {
        this.log.warn(
          "CLOUDFLARE_REGISTRAR_CONTACT is not valid JSON; ignored",
        );
      }
    }
    return { registrant: HUMMYTUMMY_REGISTRANT };
  }

  private toResult(r: any): RegistrationResult {
    const reg = r?.context?.registration;
    return {
      state: String(r?.state ?? "pending"),
      completed: r?.completed === true,
      expiresAt: reg?.expires_at ? new Date(reg.expires_at) : null,
      error: r?.error?.message ? String(r.error.message) : null,
    };
  }

  /** Billable. 1 year, auto-renew on, WHOIS redacted. */
  async register(domain: string): Promise<RegistrationResult> {
    const contacts = this.contact();
    await this.ensureAccount();
    const { result } = await this.call<any>(
      "POST",
      `/accounts/${this.account}/registrar/registrations`,
      {
        domain_name: domain,
        years: 1,
        auto_renew: true,
        privacy_mode: "redaction",
        contacts,
      },
    );
    return this.toResult(result);
  }

  async registrationStatus(domain: string): Promise<RegistrationResult | null> {
    await this.ensureAccount();
    try {
      const { result } = await this.call<any>(
        "GET",
        `/accounts/${this.account}/registrar/registrations/${encodeURIComponent(domain)}/registration-status`,
      );
      return this.toResult(result);
    } catch (e) {
      if ((e as any).status === 404) return null;
      throw e;
    }
  }

  async setAutoRenew(domain: string, on: boolean): Promise<void> {
    await this.ensureAccount();
    await this.call(
      "PATCH",
      `/accounts/${this.account}/registrar/registrations/${encodeURIComponent(domain)}`,
      { auto_renew: on },
    );
  }

  /** The zone of a registered domain; created if Cloudflare did not. */
  async ensureZone(domain: string): Promise<string> {
    await this.ensureAccount();
    const { result } = await this.call<any[]>("GET", "/zones", undefined, {
      name: domain,
      "account.id": this.account,
    });
    if (result?.[0]?.id) return String(result[0].id);
    const created = await this.call<any>("POST", "/zones", {
      name: domain,
      account: { id: this.account },
      type: "full",
    });
    return String(created.result.id);
  }

  /** Create or repoint a DNS-only CNAME (apex CNAMEs are flattened). */
  async upsertCname(zoneId: string, name: string, target: string) {
    const { result } = await this.call<any[]>(
      "GET",
      `/zones/${zoneId}/dns_records`,
      undefined,
      { name },
    );
    const body = {
      type: "CNAME",
      name,
      content: target,
      ttl: 1,
      proxied: false,
    };
    // Any A/AAAA/CNAME on that name (a parking record) would conflict.
    const existing = (result ?? []).find((r) =>
      ["A", "AAAA", "CNAME"].includes(r.type),
    );
    if (existing) {
      if (existing.type === "CNAME" && existing.content === target) return;
      await this.call(
        "PATCH",
        `/zones/${zoneId}/dns_records/${existing.id}`,
        body,
      );
      return;
    }
    await this.call("POST", `/zones/${zoneId}/dns_records`, body);
  }
}
