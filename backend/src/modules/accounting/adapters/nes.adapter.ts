import { Logger } from "@nestjs/common";
import axios, { AxiosInstance } from "axios";
import {
  AccountingAdapter,
  AccountingInvoiceData,
  DespatchDispatch,
  EDocumentInbox,
  IncomingInvoiceSummary,
} from "./accounting-adapter.interface";
import { generateUblTrXml } from "../providers/ubl-tr-builder";

/**
 * NES Bilgi özel entegratör adapter'ı — e-Arşiv (B2C, birincil) + e-Fatura (B2B).
 *
 * HummyTummy, NES'in "Sabit Paket" iş ortağıdır: restoran NES hesabını
 * (bizim bayi hesabımız altında ya da kendi açtığı) portaldaki
 * Yönetim Paneli > API Tanımları ekranından ürettiği anahtarla bağlar.
 *
 * Auth modeli Nilvera ile aynı: statik API anahtarı her isteğe `Bearer`
 * olarak konur, ayrı bir token ucu yoktur. authenticate() ağa çıkmaz;
 * ağ doğrulaması testConnection()'da kontör özeti ucuyla yapılır.
 *
 * Uç noktalar NES'in public OpenAPI tanımlarından (apitest.nes.com.tr/
 * {einvoice,earchive,general}/v1/swagger.json) alınıp tek yerde toplandı.
 * Canlı NES anahtarıyla henüz denenmedi: aktivasyon günü bir sapma çıkarsa
 * düzeltme tek-sabit değişikliğidir. Yanıt ayrıştırma bilinçli savunmacıdır.
 *
 * İmza: NES belgeyi sunucu tarafında kendi mali mührüyle imzalar, yerel
 * imzacı bağlanmaz (Nilvera ile aynı politika).
 */
export const NES_LIVE_API_URL = "https://api.nes.com.tr";
export const NES_TEST_API_URL = "https://apitest.nes.com.tr";

const EARCHIVE_UPLOAD_PATH = "/earchive/v1/uploads/document";
const EINVOICE_UPLOAD_PATH = "/einvoice/v1/uploads/document";
const EARCHIVE_CANCEL_PATH = "/earchive/v1/invoices/cancel";
const CREDIT_SUMMARY_PATH = "/general/v1/management/creditsummary";
const DESPATCH_UPLOAD_PATH = "/edespatch/v1/uploads/document";
const INCOMING_INVOICES_PATH = "/einvoice/v1/incoming/invoices";
const userPath = (module: "einvoice" | "edespatch", vkn: string) =>
  `/${module}/v1/users/${encodeURIComponent(vkn)}/All`;
// 5 × 100 invoices is far past what a restaurant receives in a month.
const INBOX_PAGE_SIZE = 100;
const INBOX_MAX_PAGES = 5;

// NES upload'ı zorunlu bir SourceApp alanı ister (gönderen yazılım adı).
const SOURCE_APP = "HummyTummy";
// Sender (GB) aliases issued by NES end with this domain.
const NES_ALIAS_DOMAIN = "nes.com.tr";

type NesAlias = { alias?: string; type?: string };

export class NesAdapter implements AccountingAdapter, EDocumentInbox {
  readonly name = "NES";
  private readonly logger = new Logger(NesAdapter.name);
  private httpClient: AxiosInstance;

  constructor() {
    this.httpClient = axios.create({ timeout: 30000 });
  }

  /**
   * Pin the dispatch host to the tenant-configured apiUrl on EVERY sync/cancel
   * (same reason as NilveraAdapter.setApiBase: the token cache can skip
   * authenticate(), which is otherwise the only place baseURL is set).
   */
  setApiBase(url: string): this {
    if (url) this.httpClient.defaults.baseURL = url;
    return this;
  }

  private authHeaders(token: string) {
    return { Authorization: `Bearer ${token}` };
  }

  private requireBaseUrl(override?: string): string {
    // Empty apiUrl means the live host; a test key only works on apitest and
    // a tenant on the test system sets that host explicitly.
    const url =
      override || this.httpClient.defaults.baseURL || NES_LIVE_API_URL;
    return url.replace(/\/+$/, "");
  }

  async authenticate(
    credentials: Record<string, string>,
  ): Promise<{ accessToken: string; expiresAt?: Date }> {
    const apiKey = credentials.apiKey;
    if (!apiKey) {
      throw new Error("NES API key missing (accounting settings)");
    }
    if (credentials.apiUrl) {
      this.httpClient.defaults.baseURL = credentials.apiUrl;
    }
    return {
      accessToken: apiKey,
      expiresAt: new Date(Date.now() + 24 * 3600 * 1000),
    };
  }

  /**
   * GİB kayıtlı kullanıcı listesindeki etiketler (alias) — e-Fatura gönderimi
   * için göndericinin GB (gönderici birim) ve alıcının PK (posta kutusu)
   * etiketi gerekir. 404 = kayıtlı değil → []. Diğer hatalar null.
   */
  private async fetchAliases(
    token: string,
    base: string,
    vkn: string,
    module: "einvoice" | "edespatch" = "einvoice",
  ): Promise<NesAlias[] | null> {
    try {
      const response = await this.httpClient.get(
        `${base}${userPath(module, vkn)}`,
        { headers: this.authHeaders(token) },
      );
      const d = response.data;
      const list = Array.isArray(d)
        ? d.flatMap((u: any) => u?.aliases ?? u?.Aliases ?? [])
        : (d?.aliases ?? d?.Aliases ?? []);
      return (Array.isArray(list) ? list : []).map((a: any) => ({
        alias: a?.alias ?? a?.Alias ?? a?.name,
        type: String(a?.type ?? a?.Type ?? "").toUpperCase(),
      }));
    } catch (err: any) {
      if (err?.response?.status === 404) return [];
      this.logger.warn(
        `NES alias lookup failed for ${vkn}: ${err?.message ?? err}`,
      );
      return null;
    }
  }

  private pickAlias(
    aliases: NesAlias[] | null,
    type: "GB" | "PK",
    preferDomain?: string,
  ) {
    if (!aliases) return undefined;
    const ofType = aliases.filter((a) => a.alias && a.type === type);
    // Some responses carry no type; GB etiketleri "urn:mail:defaultgb@…",
    // PK etiketleri "urn:mail:defaultpk@…" biçimindedir.
    const candidates = ofType.length
      ? ofType
      : aliases.filter((a) =>
          a.alias?.toLowerCase().includes(type.toLowerCase()),
        );
    if (preferDomain) {
      const own = candidates.find((a) =>
        a.alias?.toLowerCase().endsWith(`@${preferDomain}`),
      );
      if (own) return own.alias;
    }
    return candidates[0]?.alias;
  }

  async pushInvoice(
    token: string,
    _companyId: string,
    invoice: AccountingInvoiceData,
  ): Promise<{ externalId: string }> {
    const base = this.requireBaseUrl();
    const ublXml = generateUblTrXml(invoice);
    const isEFatura = invoice.eDocumentType === "EFATURA";

    const form = this.uploadForm(ublXml, invoice.invoiceNumber || "invoice");

    if (isEFatura) {
      if (!invoice.sellerTaxId) {
        throw new Error(
          "NES e-Fatura needs the seller tax id (accounting settings → company info)",
        );
      }
      const sender = this.pickAlias(
        await this.fetchAliases(token, base, invoice.sellerTaxId),
        "GB",
        // The GİB list holds the seller's aliases at EVERY integrator; NES
        // only accepts its own ("GONDERICI ETIKETI HATALI" otherwise).
        NES_ALIAS_DOMAIN,
      );
      if (!sender) {
        throw new Error(
          `NES e-Fatura: no sender (GB) alias found for seller ${invoice.sellerTaxId} — is the company an active e-Fatura user at NES?`,
        );
      }
      form.append("SenderAlias", sender);
      if (invoice.customerTaxId) {
        const receiver = this.pickAlias(
          await this.fetchAliases(token, base, invoice.customerTaxId),
          "PK",
        );
        if (receiver) form.append("ReceiverAlias", receiver);
      }
    }

    const path = isEFatura ? EINVOICE_UPLOAD_PATH : EARCHIVE_UPLOAD_PATH;
    return this.upload(token, base, path, form);
  }

  private uploadForm(xml: string, fileName: string): FormData {
    const form = new FormData();
    form.append("IsDirectSend", "true");
    form.append("PreviewType", "None");
    form.append("SourceApp", SOURCE_APP);
    form.append("AutoSaveCompany", "false");
    form.append(
      "File",
      new Blob([xml], { type: "application/xml" }),
      `${fileName}.xml`,
    );
    return form;
  }

  private async upload(
    token: string,
    base: string,
    path: string,
    form: FormData,
  ): Promise<{ externalId: string }> {
    const response = await this.httpClient.post(`${base}${path}`, form, {
      headers: this.authHeaders(token),
    });

    const d = response.data;
    const first = Array.isArray(d) ? d[0] : d;
    const externalId =
      first?.uuid ?? first?.UUID ?? first?.documentUuid ?? first?.id ?? null;
    if (!externalId) {
      this.logger.error(
        `NES dispatch returned no UUID — response: ${JSON.stringify(d).slice(0, 500)}`,
      );
      throw new Error("NES dispatch returned no invoice UUID");
    }
    this.logger.log(`NES ${path} dispatched: ${externalId}`);
    return { externalId: String(externalId) };
  }

  /** The restaurant's e-Fatura inbox (GET /einvoice/v1/incoming/invoices). */
  async listIncomingInvoices(
    token: string,
    range: { from: string; to: string },
  ): Promise<{ invoices: IncomingInvoiceSummary[]; truncated: boolean }> {
    const base = this.requireBaseUrl();
    const invoices: IncomingInvoiceSummary[] = [];
    let seen = 0;
    let total = 0;
    for (let page = 1; page <= INBOX_MAX_PAGES; page++) {
      const { data } = await this.httpClient.get(
        `${base}${INCOMING_INVOICES_PATH}`,
        {
          headers: this.authHeaders(token),
          params: {
            sort: "CreatedAt desc",
            pageSize: INBOX_PAGE_SIZE,
            page,
            startDate: range.from,
            endDate: range.to,
          },
        },
      );
      const rows: any[] = Array.isArray(data?.data) ? data.data : [];
      seen += rows.length;
      total = Number(data?.totalCount ?? seen);
      for (const r of rows) {
        const party = r.accountingSupplierParty ?? {};
        invoices.push({
          uuid: String(r.id ?? "").toLowerCase(),
          invoiceNumber: String(r.documentNumber ?? ""),
          issueDate: String(r.issueDate ?? r.createdAt ?? "").slice(0, 10),
          type: String(r.invoiceTypeCode ?? "").toUpperCase(),
          senderName:
            party.partyName ||
            [party.firstName, party.familyName].filter(Boolean).join(" "),
          senderTaxId: String(party.partyIdentification ?? ""),
          total: Number(r.payableAmount ?? 0),
          currency: r.documentCurrencyCode || "TRY",
        });
      }
      if (rows.length < INBOX_PAGE_SIZE || seen >= total) break;
    }
    return {
      invoices: invoices.filter((i) => i.uuid),
      truncated: seen < total,
    };
  }

  async fetchIncomingInvoiceXml(token: string, uuid: string): Promise<string> {
    const base = this.requireBaseUrl();
    const { data } = await this.httpClient.get(
      `${base}${INCOMING_INVOICES_PATH}/${encodeURIComponent(uuid)}/xml`,
      { headers: this.authHeaders(token), responseType: "text" },
    );
    return String(data);
  }

  async pushDespatch(
    token: string,
    despatch: DespatchDispatch,
  ): Promise<{ externalId: string }> {
    const base = this.requireBaseUrl();
    const aliases = await this.fetchAliases(
      token,
      base,
      despatch.taxId,
      "edespatch",
    );
    const sender = this.pickAlias(aliases, "GB", NES_ALIAS_DOMAIN);
    if (!sender) {
      throw new Error(
        `NES e-İrsaliye: no sender (GB) alias found for ${despatch.taxId} — is the company an active e-İrsaliye user at NES?`,
      );
    }
    const form = this.uploadForm(despatch.xml, despatch.documentNumber);
    form.append("SenderAlias", sender);
    const receiver = this.pickAlias(aliases, "PK", NES_ALIAS_DOMAIN);
    if (receiver) form.append("ReceiverAlias", receiver);
    return this.upload(token, base, DESPATCH_UPLOAD_PATH, form);
  }

  /**
   * e-Arşiv iptali (POST /earchive/v1/invoices/cancel, gövde { uuids: [...] }).
   * Sözleşme gereği ASLA throw etmez. B2B e-Fatura iptali GİB itiraz akışıdır;
   * NES reddederse mesaj operatöre "manuel iptal" olarak taşınır.
   */
  async cancelInvoice(
    accessToken: string,
    _companyId: string,
    externalInvoiceId: string,
  ): Promise<{ success: boolean; error?: string }> {
    try {
      const base = this.requireBaseUrl();
      await this.httpClient.post(
        `${base}${EARCHIVE_CANCEL_PATH}`,
        { uuids: [externalInvoiceId] },
        { headers: this.authHeaders(accessToken) },
      );
      this.logger.log(`NES e-Arşiv cancelled: ${externalInvoiceId}`);
      return { success: true };
    } catch (err: any) {
      const detail =
        err?.response?.data?.message ??
        err?.response?.data?.Message ??
        (err?.response?.status
          ? `HTTP ${err.response.status}`
          : (err?.message ?? "unknown error"));
      return {
        success: false,
        error: `NES cancel failed: ${detail} — cancel manually in the NES portal`,
      };
    }
  }

  async testConnection(credentials: Record<string, string>): Promise<boolean> {
    try {
      const { accessToken } = await this.authenticate(credentials);
      const base = this.requireBaseUrl(credentials.apiUrl);
      await this.httpClient.get(`${base}${CREDIT_SUMMARY_PATH}`, {
        headers: this.authHeaders(accessToken),
      });
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Kalan kontör (totalDefinedCount − totalUsedCount − totalExpiredUnUsedCount).
   * null = sorgulanamadı.
   */
  async getRemainingCredits(
    accessToken: string,
    apiUrl: string,
  ): Promise<{ remaining: number; used: number } | null> {
    try {
      const base = this.requireBaseUrl(apiUrl);
      const { data } = await this.httpClient.get(
        `${base}${CREDIT_SUMMARY_PATH}`,
        { headers: this.authHeaders(accessToken) },
      );
      const defined = Number(data?.totalDefinedCount ?? 0);
      const used = Number(data?.totalUsedCount ?? 0);
      const expired = Number(data?.totalExpiredUnUsedCount ?? 0);
      return { remaining: Math.max(0, defined - used - expired), used };
    } catch (err: any) {
      this.logger.warn(`NES credit summary failed: ${err?.message ?? err}`);
      return null;
    }
  }

  /**
   * VKN mükellef sorgusu. true/false kesin; null = sorgu yapılamadı.
   */
  async isRegisteredEFaturaUser(
    accessToken: string,
    apiUrl: string,
    taxId: string,
  ): Promise<boolean | null> {
    const aliases = await this.fetchAliases(
      accessToken,
      this.requireBaseUrl(apiUrl),
      taxId,
    );
    if (aliases === null) return null;
    return aliases.length > 0;
  }
}
