import { Injectable, Logger } from "@nestjs/common";
import axios from "axios";

/**
 * Thin client for Cloudflare for SaaS "custom hostnames". Cloudflare gives
 * the restaurant's domain a certificate and routes it to our fallback origin
 * once the restaurant points a CNAME at CUSTOM_DOMAIN_TARGET.
 *
 * Env: CLOUDFLARE_SAAS_API_TOKEN (zone "SSL and Certificates: Edit"),
 * CLOUDFLARE_ZONE_ID. Without them the feature still records the domain and
 * shows the DNS step, but cannot activate it.
 */
export interface CustomHostnameState {
  id: string;
  /** Cloudflare's hostname status: pending | active | moved | deleted … */
  status: string;
  /** Certificate status: initializing | pending_validation | active … */
  sslStatus: string;
  ownership?: { type: string; name: string; value: string };
  errors: string[];
}

@Injectable()
export class CloudflareSaasClient {
  private readonly log = new Logger(CloudflareSaasClient.name);

  private get token() {
    return process.env.CLOUDFLARE_SAAS_API_TOKEN || "";
  }
  private get zone() {
    return process.env.CLOUDFLARE_ZONE_ID || "";
  }

  isConfigured(): boolean {
    return !!this.token && /^[a-f0-9]{32}$/.test(this.zone);
  }

  private async call<T>(
    method: "GET" | "POST" | "DELETE",
    path: string,
    data?: unknown,
  ): Promise<T> {
    const res = await axios.request({
      method,
      url: `https://api.cloudflare.com/client/v4/zones/${this.zone}/custom_hostnames${path}`,
      data,
      headers: { Authorization: `Bearer ${this.token}` },
      timeout: 15_000,
      validateStatus: () => true,
    });
    const body = res.data ?? {};
    if (res.status >= 300 || body.success === false) {
      const msg = (body.errors ?? [])
        .map((e: any) => e?.message)
        .filter(Boolean)
        .join("; ");
      throw new Error(msg || `Cloudflare HTTP ${res.status}`);
    }
    return body.result as T;
  }

  private toState(r: any): CustomHostnameState {
    const own = r?.ownership_verification;
    const errors = [
      ...(r?.verification_errors ?? []),
      ...((r?.ssl?.validation_errors ?? []) as any[]).map((e) => e?.message),
    ].filter((x) => typeof x === "string" && x);
    return {
      id: String(r?.id ?? ""),
      status: String(r?.status ?? "pending"),
      sslStatus: String(r?.ssl?.status ?? "initializing"),
      ownership:
        own && own.name && own.value
          ? {
              type: String(own.type ?? "txt").toUpperCase(),
              name: own.name,
              value: own.value,
            }
          : undefined,
      errors,
    };
  }

  async create(hostname: string): Promise<CustomHostnameState> {
    const r = await this.call<any>("POST", "", {
      hostname,
      ssl: { method: "http", type: "dv", settings: { min_tls_version: "1.2" } },
    });
    return this.toState(r);
  }

  async get(id: string): Promise<CustomHostnameState | null> {
    try {
      return this.toState(
        await this.call<any>("GET", `/${encodeURIComponent(id)}`),
      );
    } catch (e) {
      this.log.warn(
        `custom hostname ${id} lookup failed: ${(e as Error).message}`,
      );
      return null;
    }
  }

  async remove(id: string): Promise<void> {
    try {
      await this.call("DELETE", `/${encodeURIComponent(id)}`);
    } catch (e) {
      this.log.warn(
        `custom hostname ${id} delete failed: ${(e as Error).message}`,
      );
    }
  }
}
