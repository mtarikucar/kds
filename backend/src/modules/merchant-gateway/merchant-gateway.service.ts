import { BadRequestException, Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { PrismaService } from "../../prisma/prisma.service";
import {
  decryptString,
  encryptString,
} from "../../common/helpers/encryption.helper";
import {
  PaytrAdapter,
  PaytrMerchantOverride,
} from "../payments/adapters/paytr.adapter";
import { IyzicoClient } from "./iyzico.client";
import {
  IyzicoMerchantConfig,
  MERCHANT_GATEWAY_INTEGRATION_TYPE,
  MerchantGatewayConfig,
  MerchantGatewayProvider,
  PaytrMerchantConfig,
} from "./merchant-gateway.constants";
import { SaveMerchantGatewayDto } from "./dto/save-merchant-gateway.dto";

interface StoredConfig {
  provider?: MerchantGatewayProvider;
  merchantId?: string;
  merchantKeyEnc?: string;
  merchantSaltEnc?: string;
  integration?: "iframe" | "direct";
  apiKeyEnc?: string;
  secretKeyEnc?: string;
  testMode?: boolean;
  verifiedAt?: string | null;
  verifyMessage?: string | null;
}

/**
 * The restaurant's own virtual-POS account for QR self-pay. One row per
 * tenant (tenant-wide, branchId null). Secrets never leave the server once
 * saved; the panel only sees which fields are set.
 */
@Injectable()
export class MerchantGatewayService {
  private readonly logger = new Logger(MerchantGatewayService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly paytr: PaytrAdapter,
    private readonly iyzico: IyzicoClient,
  ) {}

  private context(tenantId: string, field: string) {
    return `merchant-gateway:${tenantId}:${field}`;
  }

  private findRow(tenantId: string) {
    return this.prisma.integrationSettings.findFirst({
      where: {
        tenantId,
        branchId: null,
        integrationType: MERCHANT_GATEWAY_INTEGRATION_TYPE,
      },
    });
  }

  /** Public base URL the restaurant's PayTR panel / iyzico must call. */
  apiBaseUrl(): string {
    return (
      this.config.get<string>("PAYTR_RETURN_BASE_URL") ||
      this.config.get<string>("FRONTEND_URL") ||
      "http://localhost:5173"
    ).replace(/\/+$/, "");
  }

  paytrNotificationUrl(tenantId: string): string {
    return `${this.apiBaseUrl()}/api/webhooks/paytr/merchant/${tenantId}`;
  }

  iyzicoCallbackUrl(tenantId: string, merchantOid: string): string {
    return `${this.apiBaseUrl()}/api/webhooks/iyzico/self-pay/${tenantId}?oid=${merchantOid}`;
  }

  async getStatus(tenantId: string) {
    const row = await this.findRow(tenantId);
    const cfg = (row?.config ?? {}) as StoredConfig;
    const configured = Boolean(row?.isConfigured);
    return {
      configured,
      enabled: Boolean(row?.isEnabled && row?.isConfigured),
      provider: cfg.provider ?? null,
      testMode: Boolean(cfg.testMode),
      paytr: {
        merchantId: cfg.merchantId ?? "",
        integration: cfg.integration ?? "iframe",
        hasMerchantKey: Boolean(cfg.merchantKeyEnc),
        hasMerchantSalt: Boolean(cfg.merchantSaltEnc),
        notificationUrl: this.paytrNotificationUrl(tenantId),
      },
      iyzico: {
        hasApiKey: Boolean(cfg.apiKeyEnc),
        hasSecretKey: Boolean(cfg.secretKeyEnc),
      },
      verifiedAt: cfg.verifiedAt ?? null,
      verifyMessage: cfg.verifyMessage ?? null,
    };
  }

  private enc(tenantId: string, field: string, value?: string, prev?: string) {
    const v = value?.trim();
    return v ? encryptString(v, this.context(tenantId, field)) : prev;
  }

  async save(tenantId: string, dto: SaveMerchantGatewayDto) {
    const row = await this.findRow(tenantId);
    const prev = (row?.config ?? {}) as StoredConfig;
    // Switching provider must not carry the other provider's secrets over.
    const same = prev.provider === dto.provider;
    let next: StoredConfig;
    if (dto.provider === "paytr") {
      const merchantId =
        dto.merchantId?.trim() || (same ? prev.merchantId : "");
      const merchantKeyEnc = this.enc(
        tenantId,
        "paytr-key",
        dto.merchantKey,
        same ? prev.merchantKeyEnc : undefined,
      );
      const merchantSaltEnc = this.enc(
        tenantId,
        "paytr-salt",
        dto.merchantSalt,
        same ? prev.merchantSaltEnc : undefined,
      );
      if (!merchantId || !merchantKeyEnc || !merchantSaltEnc) {
        throw new BadRequestException(
          "PayTR için Mağaza No, Mağaza Parola (merchant_key) ve Mağaza Gizli Anahtar (merchant_salt) gerekli.",
        );
      }
      next = {
        provider: "paytr",
        merchantId,
        merchantKeyEnc,
        merchantSaltEnc,
        integration:
          dto.integration ?? (same ? prev.integration : undefined) ?? "iframe",
        testMode: dto.testMode ?? false,
      };
    } else {
      const apiKeyEnc = this.enc(
        tenantId,
        "iyzico-api",
        dto.apiKey,
        same ? prev.apiKeyEnc : undefined,
      );
      const secretKeyEnc = this.enc(
        tenantId,
        "iyzico-secret",
        dto.secretKey,
        same ? prev.secretKeyEnc : undefined,
      );
      if (!apiKeyEnc || !secretKeyEnc) {
        throw new BadRequestException(
          "iyzico için API Anahtarı ve Güvenlik Anahtarı gerekli.",
        );
      }
      next = {
        provider: "iyzico",
        apiKeyEnc,
        secretKeyEnc,
        testMode: dto.testMode ?? false,
      };
    }

    // Verify before turning it on, so a typo never reaches a diner.
    const cfg = this.decrypt(tenantId, next);
    const check = cfg
      ? await this.verifyConfig(cfg)
      : { ok: false, message: "Anahtarlar okunamadı." };
    if (!check.ok) {
      throw new BadRequestException(
        `Ödeme hesabı doğrulanamadı: ${check.message ?? "bilinmeyen hata"}`,
      );
    }
    next.verifiedAt = new Date().toISOString();
    next.verifyMessage = null;

    const data = {
      provider: next.provider!,
      name:
        next.provider === "paytr"
          ? "PayTR (masadan ödeme)"
          : "iyzico (masadan ödeme)",
      config: next as any,
      isConfigured: true,
      isEnabled: true,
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
          integrationType: MERCHANT_GATEWAY_INTEGRATION_TYPE,
          ...data,
        },
      });
    }
    return this.getStatus(tenantId);
  }

  /**
   * Remove the account. Self-pay cannot run without it, so the QR "Pay"
   * toggle is switched off and in-flight intents are released in the same
   * transaction.
   */
  async remove(tenantId: string) {
    await this.prisma.$transaction(async (tx) => {
      await tx.integrationSettings.deleteMany({
        where: {
          tenantId,
          branchId: null,
          integrationType: MERCHANT_GATEWAY_INTEGRATION_TYPE,
        },
      });
      await tx.posSettings.updateMany({
        where: { tenantId },
        data: { enableCustomerSelfPay: false },
      });
      await tx.pendingSelfPayment.updateMany({
        where: { tenantId, status: "PENDING" },
        data: { status: "EXPIRED", failureReason: "merchant_gateway_removed" },
      });
    });
    return this.getStatus(tenantId);
  }

  /** Re-check the stored keys and record the outcome. */
  async test(tenantId: string) {
    const row = await this.findRow(tenantId);
    if (!row?.isConfigured) {
      throw new BadRequestException("Kayıtlı ödeme hesabı yok.");
    }
    const prev = (row.config ?? {}) as StoredConfig;
    const cfg = this.decrypt(tenantId, prev);
    const check = cfg
      ? await this.verifyConfig(cfg)
      : { ok: false, message: "Anahtarlar okunamadı." };
    await this.prisma.integrationSettings.update({
      where: { id: row.id },
      data: {
        config: {
          ...prev,
          verifiedAt: check.ok
            ? new Date().toISOString()
            : (prev.verifiedAt ?? null),
          verifyMessage: check.ok ? null : (check.message ?? null),
        } as any,
      },
    });
    return { ok: check.ok, message: check.message ?? null };
  }

  private verifyConfig(cfg: MerchantGatewayConfig) {
    return cfg.provider === "paytr"
      ? this.paytr.verifyMerchantCredentials(this.toPaytrOverride(cfg))
      : this.iyzico.verify(cfg);
  }

  private decrypt(
    tenantId: string,
    cfg: StoredConfig,
  ): MerchantGatewayConfig | null {
    try {
      if (cfg.provider === "paytr") {
        if (!cfg.merchantId || !cfg.merchantKeyEnc || !cfg.merchantSaltEnc) {
          return null;
        }
        return {
          provider: "paytr",
          merchantId: cfg.merchantId,
          merchantKey: decryptString(
            cfg.merchantKeyEnc,
            this.context(tenantId, "paytr-key"),
          ),
          merchantSalt: decryptString(
            cfg.merchantSaltEnc,
            this.context(tenantId, "paytr-salt"),
          ),
          integration: cfg.integration === "direct" ? "direct" : "iframe",
          testMode: cfg.testMode ? "1" : "0",
        } satisfies PaytrMerchantConfig;
      }
      if (cfg.provider === "iyzico") {
        if (!cfg.apiKeyEnc || !cfg.secretKeyEnc) return null;
        return {
          provider: "iyzico",
          apiKey: decryptString(
            cfg.apiKeyEnc,
            this.context(tenantId, "iyzico-api"),
          ),
          secretKey: decryptString(
            cfg.secretKeyEnc,
            this.context(tenantId, "iyzico-secret"),
          ),
          sandbox: Boolean(cfg.testMode),
        } satisfies IyzicoMerchantConfig;
      }
    } catch (err) {
      this.logger.error(
        `merchant gateway decrypt failed tenant=${tenantId}: ${(err as Error).message}`,
      );
    }
    return null;
  }

  /** Decrypted, active account — or null when self-pay must not run. */
  async load(tenantId: string): Promise<MerchantGatewayConfig | null> {
    const row = await this.findRow(tenantId);
    if (!row?.isEnabled || !row.isConfigured) return null;
    return this.decrypt(tenantId, (row.config ?? {}) as StoredConfig);
  }

  toPaytrOverride(cfg: PaytrMerchantConfig): PaytrMerchantOverride {
    return {
      merchantId: cfg.merchantId,
      merchantKey: cfg.merchantKey,
      merchantSalt: cfg.merchantSalt,
      testMode: cfg.testMode,
      integration: cfg.integration,
    };
  }

  /** The restaurant's PayTR store, when that is what it connected. */
  async paytrOverride(tenantId: string): Promise<PaytrMerchantOverride | null> {
    const cfg = await this.load(tenantId);
    return cfg?.provider === "paytr" ? this.toPaytrOverride(cfg) : null;
  }
}
