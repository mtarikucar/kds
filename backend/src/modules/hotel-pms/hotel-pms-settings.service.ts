import { BadRequestException, Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { PrismaService } from "../../prisma/prisma.service";
import {
  decryptString,
  encryptString,
} from "../../common/helpers/encryption.helper";
import {
  HOTELRUNNER_DEFAULT_BASE_URL,
  HotelRunnerClient,
} from "./hotelrunner.client";
import { SaveHotelPmsSettingsDto } from "./dto/hotel-pms.dto";

export const HOTEL_PMS_INTEGRATION_TYPE = "HOTEL_PMS";
export const HOTELRUNNER_PROVIDER = "hotelrunner";

interface StoredConfig {
  hrId?: string;
  posId?: string;
  token?: string; // encrypted
  departmentId?: string;
  revenueAccountId?: string;
}

export interface HotelPmsConfig {
  hrId: string;
  posId: string;
  token: string;
  departmentId: string | null;
  revenueAccountId: string | null;
}

/**
 * Tenant-wide HotelRunner credentials, kept in IntegrationSettings with the
 * token encrypted. The token never leaves the server once saved.
 */
@Injectable()
export class HotelPmsSettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  private context(tenantId: string) {
    return `hotel-pms:${tenantId}`;
  }

  private findRow(tenantId: string) {
    return this.prisma.integrationSettings.findFirst({
      where: {
        tenantId,
        branchId: null,
        integrationType: HOTEL_PMS_INTEGRATION_TYPE,
        provider: HOTELRUNNER_PROVIDER,
      },
    });
  }

  baseUrl(): string {
    return (
      this.config.get<string>("HOTELRUNNER_BASE_URL") ||
      HOTELRUNNER_DEFAULT_BASE_URL
    );
  }

  async getStatus(tenantId: string) {
    const row = await this.findRow(tenantId);
    const cfg = (row?.config ?? {}) as StoredConfig;
    return {
      provider: HOTELRUNNER_PROVIDER,
      enabled: Boolean(row?.isEnabled && row?.isConfigured),
      hrId: cfg.hrId ?? "",
      posId: cfg.posId ?? "",
      hasToken: Boolean(cfg.token),
      departmentId: cfg.departmentId ?? "",
      revenueAccountId: cfg.revenueAccountId ?? "",
      lastSyncedAt: row?.lastSyncedAt ?? null,
    };
  }

  async save(tenantId: string, dto: SaveHotelPmsSettingsDto) {
    const row = await this.findRow(tenantId);
    const prev = (row?.config ?? {}) as StoredConfig;
    const token = dto.token?.trim()
      ? encryptString(dto.token.trim(), this.context(tenantId))
      : prev.token;
    if (!token) {
      throw new BadRequestException("HotelRunner token is required");
    }
    const config: StoredConfig = {
      hrId: dto.hrId.trim(),
      posId: dto.posId.trim(),
      token,
      departmentId: dto.departmentId?.trim() || undefined,
      revenueAccountId: dto.revenueAccountId?.trim() || undefined,
    };
    const data = {
      config: config as any,
      isConfigured: true,
      isEnabled: dto.enabled ?? row?.isEnabled ?? true,
    };
    if (row) {
      await this.prisma.integrationSettings.update({
        where: { id: row.id },
        data,
      });
    } else {
      await this.prisma.integrationSettings.create({
        data: {
          tenantId,
          branchId: null,
          integrationType: HOTEL_PMS_INTEGRATION_TYPE,
          provider: HOTELRUNNER_PROVIDER,
          name: "HotelRunner",
          ...data,
        },
      });
    }
    return this.getStatus(tenantId);
  }

  /** Decrypted config, or null when the integration is off or incomplete. */
  async load(tenantId: string): Promise<HotelPmsConfig | null> {
    const row = await this.findRow(tenantId);
    if (!row?.isEnabled || !row.isConfigured) return null;
    const cfg = (row.config ?? {}) as StoredConfig;
    if (!cfg.hrId || !cfg.posId || !cfg.token) return null;
    let token: string;
    try {
      token = decryptString(cfg.token, this.context(tenantId));
    } catch {
      return null;
    }
    return {
      hrId: cfg.hrId,
      posId: cfg.posId,
      token,
      departmentId: cfg.departmentId ?? null,
      revenueAccountId: cfg.revenueAccountId ?? null,
    };
  }

  async client(tenantId: string) {
    const cfg = await this.load(tenantId);
    if (!cfg) return null;
    return {
      cfg,
      client: new HotelRunnerClient({
        baseUrl: this.baseUrl(),
        token: cfg.token,
        hrId: cfg.hrId,
      }),
    };
  }

  async markSynced(tenantId: string) {
    const row = await this.findRow(tenantId);
    if (row) {
      await this.prisma.integrationSettings.update({
        where: { id: row.id },
        data: { lastSyncedAt: new Date() },
      });
    }
  }
}
