import { Injectable } from "@nestjs/common";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { PrismaService } from "../../prisma/prisma.service";
import {
  decryptString,
  encryptString,
} from "../../common/helpers/encryption.helper";

const INTEGRATION_TYPE = "CALLER_ID";
const PROVIDER = "url-token";

/**
 * Per-tenant secret for the URL-token caller webhook
 * (`/v1/caller/hook/:tenantId/:token`). The restaurant pastes that URL into
 * its cloud PBX; no server env change or ops ticket is needed. Stored
 * encrypted in IntegrationSettings (tenant-wide row, branchId null).
 */
@Injectable()
export class CallerSettingsService {
  constructor(private readonly prisma: PrismaService) {}

  private context(tenantId: string) {
    return `caller-hook:${tenantId}`;
  }

  private findRow(tenantId: string) {
    return this.prisma.integrationSettings.findFirst({
      where: {
        tenantId,
        branchId: null,
        integrationType: INTEGRATION_TYPE,
        provider: PROVIDER,
      },
    });
  }

  async getStatus(tenantId: string) {
    const row = await this.findRow(tenantId);
    const cfg = (row?.config ?? {}) as { token?: string; rotatedAt?: string };
    return {
      configured: Boolean(row?.isEnabled && cfg.token),
      rotatedAt: cfg.rotatedAt ?? null,
    };
  }

  /** Mint a new token (the old URL stops working). Returned once. */
  async rotate(tenantId: string) {
    const token = randomBytes(24).toString("hex");
    const config = {
      token: encryptString(token, this.context(tenantId)),
      rotatedAt: new Date().toISOString(),
    };
    const row = await this.findRow(tenantId);
    if (row) {
      await this.prisma.integrationSettings.update({
        where: { id: row.id },
        data: { config, isEnabled: true, isConfigured: true },
      });
    } else {
      await this.prisma.integrationSettings.create({
        data: {
          tenantId,
          branchId: null,
          integrationType: INTEGRATION_TYPE,
          provider: PROVIDER,
          name: "Caller ID webhook",
          config,
          isEnabled: true,
          isConfigured: true,
        },
      });
    }
    return { token };
  }

  /** Constant-time check of a presented token. False on any problem. */
  async verify(tenantId: string, presented: string): Promise<boolean> {
    if (!presented || presented.length > 128) return false;
    const row = await this.findRow(tenantId);
    const cfg = (row?.config ?? {}) as { token?: string };
    if (!row?.isEnabled || !cfg.token) return false;
    let expected: string;
    try {
      expected = decryptString(cfg.token, this.context(tenantId));
    } catch {
      return false;
    }
    const a = Buffer.from(expected);
    const b = Buffer.from(presented);
    return a.length === b.length && timingSafeEqual(a, b);
  }
}
