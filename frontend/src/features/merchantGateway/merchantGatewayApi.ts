import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import i18n from "../../i18n/config";
import { api } from "../../lib/api";
import { getApiErrorMessage } from "../../lib/api-error";

/** The restaurant's own virtual POS for QR self-pay (masadan ödeme). */
export interface MerchantGatewayStatus {
  configured: boolean;
  enabled: boolean;
  provider: MerchantGatewayProvider | null;
  testMode: boolean;
  paytr: {
    merchantId: string;
    integration: "iframe" | "direct";
    hasMerchantKey: boolean;
    hasMerchantSalt: boolean;
    notificationUrl: string;
  };
  iyzico: { hasApiKey: boolean; hasSecretKey: boolean };
  bank?: {
    bank: string | null;
    bankName: string | null;
    platform: BankPlatform | null;
    merchantId: string;
    terminalId: string;
    userCode?: string;
    hasStoreKey: boolean;
    hasProvisionPassword: boolean;
    callbackUrl: string;
  };
  verifiedAt: string | null;
  verifyMessage: string | null;
}

export type MerchantGatewayProvider = "paytr" | "iyzico" | "bank";

export type BankPlatform =
  | "nestpay"
  | "garanti"
  | "interpos"
  | "payfor"
  | "akbankpos"
  | "payflexcp";

/**
 * Bank virtual POS accounts we can drive in hosted-page mode (the card is
 * typed on the bank's own page). Codes and platforms match backend
 * bank-pos.ts.
 */
export const BANK_OPTIONS: Array<{
  code: string;
  name: string;
  platform: BankPlatform;
}> = [
  { code: "isbank", name: "Türkiye İş Bankası", platform: "nestpay" },
  { code: "akbankpos", name: "Akbank (yeni sanal POS)", platform: "akbankpos" },
  {
    code: "akbank",
    name: "Akbank (eski sanal POS, Nestpay)",
    platform: "nestpay",
  },
  { code: "garanti", name: "Garanti BBVA", platform: "garanti" },
  { code: "ziraat", name: "Ziraat Bankası", platform: "nestpay" },
  { code: "halkbank", name: "Halkbank", platform: "nestpay" },
  { code: "vakifbank", name: "VakıfBank", platform: "payflexcp" },
  { code: "denizbank", name: "Denizbank", platform: "interpos" },
  { code: "qnbpayfor", name: "QNB (PayFor)", platform: "payfor" },
  { code: "qnb", name: "QNB (eski sanal POS, Nestpay)", platform: "nestpay" },
  { code: "teb", name: "TEB", platform: "nestpay" },
  { code: "ingbank", name: "ING", platform: "nestpay" },
  { code: "sekerbank", name: "Şekerbank", platform: "nestpay" },
  { code: "anadolubank", name: "Anadolubank", platform: "nestpay" },
];

/** Which fields each platform asks for (mirrors backend PLATFORM_FIELDS). */
export const BANK_PLATFORM_FIELDS: Record<
  BankPlatform,
  {
    terminalId: boolean;
    userCode: boolean;
    password: boolean;
    storeKey: boolean;
  }
> = {
  nestpay: {
    terminalId: false,
    userCode: false,
    password: false,
    storeKey: true,
  },
  garanti: {
    terminalId: true,
    userCode: false,
    password: true,
    storeKey: true,
  },
  interpos: {
    terminalId: false,
    userCode: false,
    password: false,
    storeKey: true,
  },
  payfor: {
    terminalId: false,
    userCode: true,
    password: false,
    storeKey: true,
  },
  akbankpos: {
    terminalId: true,
    userCode: false,
    password: false,
    storeKey: true,
  },
  payflexcp: {
    terminalId: true,
    userCode: false,
    password: true,
    storeKey: false,
  },
};

export interface SaveMerchantGateway {
  provider: MerchantGatewayProvider;
  merchantId?: string;
  merchantKey?: string;
  merchantSalt?: string;
  integration?: "iframe" | "direct";
  apiKey?: string;
  secretKey?: string;
  bank?: string;
  bankMerchantId?: string;
  bankTerminalId?: string;
  bankUserCode?: string;
  bankProvisionPassword?: string;
  bankStoreKey?: string;
  testMode?: boolean;
}

export const merchantGatewayKey = ["merchant-gateway"] as const;

export const useMerchantGateway = (enabled = true) =>
  useQuery({
    queryKey: merchantGatewayKey,
    queryFn: async () =>
      (await api.get("/v1/merchant-gateway")).data as MerchantGatewayStatus,
    enabled,
  });

export const useSaveMerchantGateway = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: SaveMerchantGateway) =>
      (await api.put("/v1/merchant-gateway", input))
        .data as MerchantGatewayStatus,
    onSuccess: (data) => {
      qc.setQueryData(merchantGatewayKey, data);
      toast.success(i18n.t("settings:merchantGateway.saved"));
    },
    onError: (e) =>
      toast.error(
        getApiErrorMessage(e, i18n.t("settings:merchantGateway.saveFailed")),
      ),
  });
};

export const useTestMerchantGateway = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () =>
      (await api.post("/v1/merchant-gateway/test")).data as {
        ok: boolean;
        message: string | null;
      },
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: merchantGatewayKey });
      if (r.ok) toast.success(i18n.t("settings:merchantGateway.testOk"));
      else
        toast.error(r.message || i18n.t("settings:merchantGateway.testFailed"));
    },
    onError: (e) =>
      toast.error(
        getApiErrorMessage(e, i18n.t("settings:merchantGateway.testFailed")),
      ),
  });
};

export const useRemoveMerchantGateway = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () =>
      (await api.delete("/v1/merchant-gateway")).data as MerchantGatewayStatus,
    onSuccess: (data) => {
      qc.setQueryData(merchantGatewayKey, data);
      qc.invalidateQueries({ queryKey: ["posSettings"] });
      toast.success(i18n.t("settings:merchantGateway.removed"));
    },
    onError: (e) =>
      toast.error(
        getApiErrorMessage(e, i18n.t("settings:merchantGateway.saveFailed")),
      ),
  });
};
