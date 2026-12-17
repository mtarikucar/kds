import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { CreditCard, Copy } from "lucide-react";
import { toast } from "sonner";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "../../components/ui/Card";
import Button from "../../components/ui/Button";
import { useAuthStore } from "../../store/authStore";
import { UserRole } from "../../types";
import {
  useMerchantGateway,
  useRemoveMerchantGateway,
  useSaveMerchantGateway,
  useTestMerchantGateway,
} from "./merchantGatewayApi";

/**
 * "Masadan ödeme hesabı": the restaurant connects its OWN PayTR or iyzico
 * account, so a diner's QR card payment goes straight to the restaurant.
 * HummyTummy never touches the money. Admin only (the endpoints are too).
 */
const MerchantGatewayCard = () => {
  const isAdmin = useAuthStore((s) => s.user?.role) === UserRole.ADMIN;
  return isAdmin ? <MerchantGatewayForm /> : null;
};

const MerchantGatewayForm = () => {
  const { t } = useTranslation("settings");
  const status = useMerchantGateway();
  const save = useSaveMerchantGateway();
  const test = useTestMerchantGateway();
  const remove = useRemoveMerchantGateway();

  const s = status.data;
  const [provider, setProvider] = useState<"paytr" | "iyzico">("paytr");
  const [merchantId, setMerchantId] = useState("");
  const [merchantKey, setMerchantKey] = useState("");
  const [merchantSalt, setMerchantSalt] = useState("");
  const [integration, setIntegration] = useState<"iframe" | "direct">("iframe");
  const [apiKey, setApiKey] = useState("");
  const [secretKey, setSecretKey] = useState("");
  const [testMode, setTestMode] = useState(false);

  useEffect(() => {
    if (!s) return;
    if (s.provider) setProvider(s.provider);
    setMerchantId(s.paytr.merchantId);
    setIntegration(s.paytr.integration);
    setTestMode(s.testMode);
  }, [s]);

  const same = s?.provider === provider;
  const canSave =
    provider === "paytr"
      ? merchantId.trim() &&
        (merchantKey.trim() || (same && s?.paytr.hasMerchantKey)) &&
        (merchantSalt.trim() || (same && s?.paytr.hasMerchantSalt))
      : (apiKey.trim() || (same && s?.iyzico.hasApiKey)) &&
        (secretKey.trim() || (same && s?.iyzico.hasSecretKey));

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSave) return;
    save.mutate(
      provider === "paytr"
        ? {
            provider,
            merchantId: merchantId.trim(),
            merchantKey: merchantKey.trim() || undefined,
            merchantSalt: merchantSalt.trim() || undefined,
            integration,
            testMode,
          }
        : {
            provider,
            apiKey: apiKey.trim() || undefined,
            secretKey: secretKey.trim() || undefined,
            testMode,
          },
      {
        onSuccess: () => {
          setMerchantKey("");
          setMerchantSalt("");
          setApiKey("");
          setSecretKey("");
        },
      },
    );
  };

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(t("merchantGateway.copied"));
    } catch {
      /* clipboard blocked: the URL is still visible to copy by hand */
    }
  };

  const field = "rounded border border-slate-200 px-2 py-1.5 text-sm";
  const kept = t("merchantGateway.kept");

  return (
    <Card className="mb-6" data-testid="merchant-gateway-card">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <CreditCard className="h-5 w-5" />
          {t("merchantGateway.title")}
          {s?.enabled && (
            <span className="rounded bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700">
              {t("merchantGateway.connected", {
                provider: s.provider === "iyzico" ? "iyzico" : "PayTR",
              })}
            </span>
          )}
          {s?.enabled && s.testMode && (
            <span className="rounded bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700">
              {t("merchantGateway.testModeBadge")}
            </span>
          )}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-slate-600">{t("merchantGateway.intro")}</p>

        <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
          <label className="flex flex-col text-xs sm:col-span-2">
            <span className="mb-1 text-slate-600">
              {t("merchantGateway.provider")}
            </span>
            <select
              value={provider}
              onChange={(e) =>
                setProvider(e.target.value as "paytr" | "iyzico")
              }
              className={field}
            >
              <option value="paytr">PayTR</option>
              <option value="iyzico">iyzico</option>
            </select>
          </label>

          {provider === "paytr" ? (
            <>
              <label className="flex flex-col text-xs">
                <span className="mb-1 text-slate-600">
                  {t("merchantGateway.paytrMerchantId")}
                </span>
                <input
                  value={merchantId}
                  inputMode="numeric"
                  onChange={(e) => setMerchantId(e.target.value)}
                  className={field}
                />
              </label>
              <label className="flex flex-col text-xs">
                <span className="mb-1 text-slate-600">
                  {t("merchantGateway.paytrIntegration")}
                </span>
                <select
                  value={integration}
                  onChange={(e) =>
                    setIntegration(e.target.value as "iframe" | "direct")
                  }
                  className={field}
                >
                  <option value="iframe">
                    {t("merchantGateway.paytrIframe")}
                  </option>
                  <option value="direct">
                    {t("merchantGateway.paytrDirect")}
                  </option>
                </select>
              </label>
              <label className="flex flex-col text-xs">
                <span className="mb-1 text-slate-600">
                  {t("merchantGateway.paytrMerchantKey")}
                </span>
                <input
                  type="password"
                  autoComplete="off"
                  value={merchantKey}
                  onChange={(e) => setMerchantKey(e.target.value)}
                  placeholder={same && s?.paytr.hasMerchantKey ? kept : ""}
                  className={field}
                />
              </label>
              <label className="flex flex-col text-xs">
                <span className="mb-1 text-slate-600">
                  {t("merchantGateway.paytrMerchantSalt")}
                </span>
                <input
                  type="password"
                  autoComplete="off"
                  value={merchantSalt}
                  onChange={(e) => setMerchantSalt(e.target.value)}
                  placeholder={same && s?.paytr.hasMerchantSalt ? kept : ""}
                  className={field}
                />
              </label>
            </>
          ) : (
            <>
              <label className="flex flex-col text-xs">
                <span className="mb-1 text-slate-600">
                  {t("merchantGateway.iyzicoApiKey")}
                </span>
                <input
                  type="password"
                  autoComplete="off"
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  placeholder={same && s?.iyzico.hasApiKey ? kept : ""}
                  className={field}
                />
              </label>
              <label className="flex flex-col text-xs">
                <span className="mb-1 text-slate-600">
                  {t("merchantGateway.iyzicoSecretKey")}
                </span>
                <input
                  type="password"
                  autoComplete="off"
                  value={secretKey}
                  onChange={(e) => setSecretKey(e.target.value)}
                  placeholder={same && s?.iyzico.hasSecretKey ? kept : ""}
                  className={field}
                />
              </label>
            </>
          )}

          <label className="flex items-center gap-2 text-xs sm:col-span-2">
            <input
              type="checkbox"
              checked={testMode}
              onChange={(e) => setTestMode(e.target.checked)}
            />
            <span className="text-slate-600">
              {provider === "paytr"
                ? t("merchantGateway.testModePaytr")
                : t("merchantGateway.testModeIyzico")}
            </span>
          </label>

          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <Button
              type="submit"
              variant="primary"
              isLoading={save.isPending}
              disabled={!canSave || save.isPending}
            >
              {t("merchantGateway.save")}
            </Button>
            {s?.enabled && (
              <>
                <Button
                  type="button"
                  variant="secondary"
                  isLoading={test.isPending}
                  onClick={() => test.mutate()}
                >
                  {t("merchantGateway.test")}
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  isLoading={remove.isPending}
                  onClick={() => remove.mutate()}
                >
                  {t("merchantGateway.remove")}
                </Button>
              </>
            )}
          </div>
        </form>

        {s?.verifyMessage && (
          <p className="rounded border border-red-200 bg-red-50 p-2 text-xs text-red-800">
            {t("merchantGateway.lastCheckFailed", { message: s.verifyMessage })}
          </p>
        )}

        {provider === "paytr" && s && (
          <div className="rounded border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
            <p className="mb-1 font-medium">
              {t("merchantGateway.paytrNotifyTitle")}
            </p>
            <p className="mb-2">{t("merchantGateway.paytrNotifyBody")}</p>
            <div className="flex items-center gap-2">
              <code className="break-all rounded bg-white px-2 py-1">
                {s.paytr.notificationUrl}
              </code>
              <button
                type="button"
                onClick={() => copy(s.paytr.notificationUrl)}
                className="shrink-0 rounded p-1 hover:bg-slate-200"
                aria-label={t("merchantGateway.copy")}
              >
                <Copy className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-2 text-slate-500">
              {t("merchantGateway.paytrNotifyWarning")}
            </p>
          </div>
        )}

        <p className="text-xs text-slate-500">
          {t("merchantGateway.moneyNote")}
        </p>
      </CardContent>
    </Card>
  );
};

export default MerchantGatewayCard;
