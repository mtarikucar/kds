import type { PrismaService } from "../../prisma/prisma.service";
import type { BankPosCredentials } from "./bank-pos";

/**
 * QR self-pay ("Masadan ödeme") is collected ONLY through the restaurant's
 * own virtual-POS account. HummyTummy never holds the diner's money: the
 * restaurant enters its PayTR, iyzico or bank virtual-POS keys, and every self-pay intent
 * is minted, verified and settled with those keys.
 *
 * Stored in IntegrationSettings (tenant-wide row, branchId null) with the
 * secrets AES-GCM encrypted and bound to the tenant.
 */
export const MERCHANT_GATEWAY_INTEGRATION_TYPE = "SELF_PAY_GATEWAY";

export type MerchantGatewayProvider = "paytr" | "iyzico" | "bank";
export const MERCHANT_GATEWAY_PROVIDERS: MerchantGatewayProvider[] = [
  "paytr",
  "iyzico",
  "bank",
];

export interface PaytrMerchantConfig {
  provider: "paytr";
  merchantId: string;
  merchantKey: string;
  merchantSalt: string;
  /** iFrame API (PayTR's default for new stores) or Direkt API. */
  integration: "iframe" | "direct";
  testMode: "0" | "1";
}

export interface IyzicoMerchantConfig {
  provider: "iyzico";
  apiKey: string;
  secretKey: string;
  sandbox: boolean;
}

/** The restaurant's own bank virtual POS (see bank-pos.ts). */
export interface BankMerchantConfig extends BankPosCredentials {
  provider: "bank";
}

export type MerchantGatewayConfig =
  | PaytrMerchantConfig
  | IyzicoMerchantConfig
  | BankMerchantConfig;

/**
 * Cheap existence check for read paths (QR menu, payable-items) that only
 * need to know whether the "Pay" button may be shown. Does not decrypt.
 */
export async function hasActiveMerchantGateway(
  prisma: Pick<PrismaService, "integrationSettings">,
  tenantId: string,
): Promise<boolean> {
  const row = await prisma.integrationSettings.findFirst({
    where: {
      tenantId,
      branchId: null,
      integrationType: MERCHANT_GATEWAY_INTEGRATION_TYPE,
      isEnabled: true,
      isConfigured: true,
    },
    select: { id: true },
  });
  return Boolean(row);
}
