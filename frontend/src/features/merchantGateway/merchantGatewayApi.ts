import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import i18n from "../../i18n/config";
import { api } from "../../lib/api";
import { getApiErrorMessage } from "../../lib/api-error";

/** The restaurant's own virtual POS for QR self-pay (masadan ödeme). */
export interface MerchantGatewayStatus {
  configured: boolean;
  enabled: boolean;
  provider: "paytr" | "iyzico" | null;
  testMode: boolean;
  paytr: {
    merchantId: string;
    integration: "iframe" | "direct";
    hasMerchantKey: boolean;
    hasMerchantSalt: boolean;
    notificationUrl: string;
  };
  iyzico: { hasApiKey: boolean; hasSecretKey: boolean };
  verifiedAt: string | null;
  verifyMessage: string | null;
}

export interface SaveMerchantGateway {
  provider: "paytr" | "iyzico";
  merchantId?: string;
  merchantKey?: string;
  merchantSalt?: string;
  integration?: "iframe" | "direct";
  apiKey?: string;
  secretKey?: string;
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
