import { Injectable, Optional } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { DeliveryPlatformConfig } from "@prisma/client";
import { PrismaService } from "../../../prisma/prisma.service";
import { DeliveryPlatform } from "../constants/platform.enum";
import {
  AuthResult,
  PlatformAdapter,
} from "../interfaces/platform-adapter.interface";
import {
  NormalizedOrder,
  NormalizedOrderModifier,
} from "../interfaces/platform-order.interface";
import { BaseAdapter } from "./base.adapter";

/**
 * Uber Eats Trendyol Go — Yemek integration.
 * Docs: https://developers.tgoapps.com/docs/category/8-uber-eats-trendyol-go---yemek-entegrasyonu
 *
 * - Basic auth with the panel's API KEY : API SECRET KEY; every call also
 *   carries x-agentname (integrator) and x-executor-user (an email).
 * - Orders are "packages", polled with packageStatuses=Created.
 * - Accept = picked, ready = invoiced, restaurant cancel = unsupplied (with
 *   every packageItemId and a reason id from the docs' list).
 */
export const TRENDYOL_PROD_BASE_URL = "https://api.tgoapis.com";
export const TRENDYOL_SANDBOX_BASE_URL = "https://stageapi.tgoapis.com";

const AGENT_NAME = "HummyTummy";
const DEFAULT_PREPARATION_MIN = 20;

/** Restaurant-side cancel reasons (Paket Modelleri page). */
export const TRENDYOL_UNSUPPLY_REASON = {
  SUPPLY_PROBLEM: 621,
  STORE_CLOSED: 622,
  CANNOT_PREPARE: 623,
  BUSY_NO_COURIER: 624, // own-courier restaurants only
  OUT_OF_AREA: 626, // own-courier restaurants only
  ORDER_MIXUP: 627,
} as const;

const num = (v: unknown): number => {
  const n = typeof v === "number" ? v : parseFloat(String(v ?? ""));
  return Number.isFinite(n) ? n : 0;
};

export function toTrendyolUnsupplyReason(
  reason: string | undefined,
  ownCourier: boolean,
): number {
  const t = (reason ?? "").toLocaleLowerCase("tr");
  if (/stok|tükendi|tukendi|kalmad|malzeme|unavailable/.test(t))
    return TRENDYOL_UNSUPPLY_REASON.SUPPLY_PROBLEM;
  if (/kapal|closed/.test(t)) return TRENDYOL_UNSUPPLY_REASON.STORE_CLOSED;
  if (/karış|karis|yanlış|yanlis|mix/.test(t))
    return TRENDYOL_UNSUPPLY_REASON.ORDER_MIXUP;
  if (ownCourier && /kurye|yoğun|yogun|busy|courier/.test(t))
    return TRENDYOL_UNSUPPLY_REASON.BUSY_NO_COURIER;
  if (ownCourier && /bölge|bolge|alan|area|mesafe/.test(t))
    return TRENDYOL_UNSUPPLY_REASON.OUT_OF_AREA;
  return TRENDYOL_UNSUPPLY_REASON.CANNOT_PREPARE;
}

@Injectable()
export class TrendyolAdapter extends BaseAdapter implements PlatformAdapter {
  constructor(
    private configService: ConfigService,
    @Optional() private readonly prisma?: PrismaService,
  ) {
    super(
      "TrendyolAdapter",
      TRENDYOL_PROD_BASE_URL,
      configService,
      undefined,
      TRENDYOL_SANDBOX_BASE_URL,
    );
    this.overrideBaseURL(
      this.configService.get<string>("TRENDYOL_API_BASE_URL"),
    );
    this.overrideSandboxBaseURL(
      this.configService.get<string>("TRENDYOL_SANDBOX_API_BASE_URL"),
    );
  }

  private creds(config: DeliveryPlatformConfig) {
    const c = (config.credentials ?? {}) as any;
    const supplierId = String(c.supplierId ?? "").trim();
    const apiKey = c.apiKey ?? c.username;
    const apiSecret = c.apiSecret ?? c.password;
    const storeId = String(c.storeId ?? config.remoteRestaurantId ?? "").trim();
    const executor =
      c.executorEmail ||
      this.configService.get<string>("TRENDYOL_EXECUTOR_EMAIL") ||
      "integration@hummytummy.com";
    return { supplierId, apiKey, apiSecret, storeId, executor };
  }

  /** Basic auth needs no login round-trip: the token is the encoded pair. */
  async authenticate(config: DeliveryPlatformConfig): Promise<AuthResult> {
    const { apiKey, apiSecret, supplierId } = this.creds(config);
    if (!apiKey || !apiSecret || !supplierId) {
      throw new Error(
        "Trendyol needs supplierId, API KEY and API SECRET KEY from the seller panel",
      );
    }
    const token = Buffer.from(`${apiKey}:${apiSecret}`).toString("base64");
    return { token, expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000) };
  }

  private headers(config: DeliveryPlatformConfig): Record<string, string> {
    const { apiKey, apiSecret, supplierId, executor } = this.creds(config);
    const token =
      config.accessToken ||
      Buffer.from(`${apiKey}:${apiSecret}`).toString("base64");
    return {
      Authorization: `Basic ${token}`,
      "x-agentname": AGENT_NAME,
      "x-executor-user": executor,
      "User-Agent": `${supplierId} - ${AGENT_NAME}`,
    };
  }

  private orderPath(config: DeliveryPlatformConfig, suffix: string): string {
    const { supplierId } = this.creds(config);
    return `/integrator/order/meal/suppliers/${encodeURIComponent(supplierId)}/packages${suffix}`;
  }

  private put(config: DeliveryPlatformConfig, url: string, data: unknown) {
    return this.request({
      method: "PUT",
      baseURL: this.resolveBaseURL(config),
      url,
      headers: this.headers(config),
      data,
    });
  }

  private async loadPackage(
    config: DeliveryPlatformConfig,
    packageId: string,
  ): Promise<any> {
    let raw: any = null;
    if (this.prisma) {
      const order = await this.prisma.order.findFirst({
        where: {
          tenantId: config.tenantId,
          source: DeliveryPlatform.TRENDYOL,
          externalOrderId: packageId,
        },
        select: { externalData: true },
      });
      raw = order?.externalData ?? null;
    }
    if (!raw?.lines) {
      // Fall back to the platform's copy (needed for packageItemIds).
      const res = await this.request({
        method: "GET",
        baseURL: this.resolveBaseURL(config),
        url: this.orderPath(config, `/${encodeURIComponent(packageId)}`),
        headers: this.headers(config),
      });
      raw = res.data ?? raw;
    }
    return raw;
  }

  async acceptOrder(
    config: DeliveryPlatformConfig,
    externalOrderId: string,
  ): Promise<void> {
    const prep =
      num((config.credentials as any)?.preparationTime) ||
      DEFAULT_PREPARATION_MIN;
    await this.put(config, this.orderPath(config, "/picked"), {
      packageId: externalOrderId,
      preparationTime: prep,
    });
  }

  private async unsupply(
    config: DeliveryPlatformConfig,
    packageId: string,
    reason?: string,
  ): Promise<void> {
    const raw = await this.loadPackage(config, packageId);
    const itemIdList: string[] = (raw?.lines ?? []).flatMap((l: any) =>
      (l?.items ?? [])
        .filter((it: any) => !it?.isCancelled)
        .map((it: any) => String(it.packageItemId)),
    );
    if (itemIdList.length === 0) {
      throw new Error(`Trendyol package ${packageId} has no items to cancel`);
    }
    await this.put(config, this.orderPath(config, "/unsupplied"), {
      packageId,
      itemIdList,
      reasonId: toTrendyolUnsupplyReason(reason, raw?.deliveryType === "STORE"),
    });
  }

  async rejectOrder(
    config: DeliveryPlatformConfig,
    externalOrderId: string,
    reason?: string,
  ): Promise<void> {
    await this.unsupply(config, externalOrderId, reason);
  }

  async cancelOrder(
    config: DeliveryPlatformConfig,
    externalOrderId: string,
    reason?: string,
  ): Promise<void> {
    await this.unsupply(config, externalOrderId, reason);
  }

  /** "picked" (accept) already moves the package to Picking. */
  async markPreparing(): Promise<void> {
    return;
  }

  async markReady(
    config: DeliveryPlatformConfig,
    externalOrderId: string,
  ): Promise<void> {
    await this.put(config, this.orderPath(config, "/invoiced"), {
      packageId: externalOrderId,
    });
  }

  /** Own-courier (deliveryType STORE) orders only: the courier left. */
  async markPickedUp(
    config: DeliveryPlatformConfig,
    externalOrderId: string,
  ): Promise<void> {
    const raw = await this.loadPackage(config, externalOrderId);
    if (raw?.deliveryType !== "STORE" || raw?.storePickupSelected) {
      this.logger.debug(
        `Package ${externalOrderId}: platform courier or pickup, no manual-shipped`,
      );
      return;
    }
    await this.put(
      config,
      this.orderPath(
        config,
        `/${encodeURIComponent(externalOrderId)}/manual-shipped`,
      ),
      { actualDate: Date.now() - 1000 },
    );
  }

  async pollNewOrders(
    config: DeliveryPlatformConfig,
  ): Promise<NormalizedOrder[]> {
    const { storeId } = this.creds(config);
    const response = await this.request({
      method: "GET",
      baseURL: this.resolveBaseURL(config),
      url: this.orderPath(config, ""),
      headers: this.headers(config),
      params: {
        packageStatuses: "Created",
        size: 50,
        ...(storeId ? { storeId } : {}),
      },
    });
    const content = response.data?.content ?? [];
    return (Array.isArray(content) ? content : []).map((p: any) =>
      this.normalizeOrder(p),
    );
  }

  /** The webhook "created" event carries the same package model. */
  parseWebhookOrder(rawPayload: Record<string, any>): NormalizedOrder {
    return this.normalizeOrder(rawPayload);
  }

  async updateItemAvailability(
    config: DeliveryPlatformConfig,
    externalItemId: string,
    available: boolean,
  ): Promise<void> {
    const { supplierId, storeId } = this.creds(config);
    await this.put(
      config,
      `/integrator/product/meal/suppliers/${encodeURIComponent(supplierId)}/stores/${encodeURIComponent(storeId)}/products/${encodeURIComponent(externalItemId)}/status`,
      { status: available ? "ACTIVE" : "PASSIVE" },
    );
  }

  private async setStoreStatus(
    config: DeliveryPlatformConfig,
    status: "OPEN" | "CLOSED",
  ) {
    const { supplierId, storeId } = this.creds(config);
    await this.put(
      config,
      `/integrator/store/meal/suppliers/${encodeURIComponent(supplierId)}/stores/${encodeURIComponent(storeId)}/status`,
      { status },
    );
  }

  async openRestaurant(config: DeliveryPlatformConfig): Promise<void> {
    await this.setStoreStatus(config, "OPEN");
  }

  async closeRestaurant(config: DeliveryPlatformConfig): Promise<void> {
    await this.setStoreStatus(config, "CLOSED");
  }

  async testConnection(config: DeliveryPlatformConfig): Promise<boolean> {
    try {
      await this.request({
        method: "GET",
        baseURL: this.resolveBaseURL(config),
        url: this.orderPath(config, ""),
        headers: this.headers(config),
        params: { size: 1 },
      });
      return true;
    } catch {
      return false;
    }
  }

  private normalizeOrder(raw: any): NormalizedOrder {
    const flatten = (mods: any[] | undefined): NormalizedOrderModifier[] =>
      (mods ?? []).flatMap((m: any) => [
        { name: String(m?.name ?? ""), price: num(m?.price), quantity: 1 },
        ...flatten(m?.modifierProducts),
      ]);
    const ingredientNotes = (l: any): string[] => [
      ...(l?.extraIngredients ?? []).map((i: any) => `+${i?.name ?? i}`),
      ...(l?.removedIngredients ?? []).map((i: any) => `-${i?.name ?? i}`),
    ];

    const items = (raw.lines ?? []).map((l: any) => {
      const modifiers = flatten(l?.modifierProducts);
      const modTotal = modifiers.reduce((s, m) => s + m.price * m.quantity, 0);
      const live = (l?.items ?? []).filter((it: any) => !it?.isCancelled);
      // A line's price already includes its modifiers; split them out so
      // unit + modifiers adds back up to what the customer paid.
      const lineUnit = num(l?.unitSellingPrice ?? l?.price);
      const extras = ingredientNotes(l);
      return {
        externalItemId: String(l?.productId ?? ""),
        name: String(l?.name ?? ""),
        quantity: live.length || 1,
        unitPrice: Math.max(0, Math.round((lineUnit - modTotal) * 100) / 100),
        notes: extras.length ? extras.join(", ") : undefined,
        modifiers,
      };
    });

    const a = raw.address ?? {};
    const customerAddress =
      [
        a.address1,
        a.address2,
        a.apartmentNumber ? `Apt ${a.apartmentNumber}` : undefined,
        a.floor ? `Kat ${a.floor}` : undefined,
        a.doorNumber ? `Daire ${a.doorNumber}` : undefined,
        a.neighborhood,
        a.district,
        a.city,
        a.addressDescription,
      ]
        .filter((s) => s && String(s).trim())
        .join(", ") || undefined;

    const gross = items.reduce(
      (s: number, it: any) =>
        s +
        it.quantity *
          (it.unitPrice +
            it.modifiers.reduce(
              (m: number, x: NormalizedOrderModifier) => m + x.price,
              0,
            )),
      0,
    );
    const finalAmount = num(raw.totalPrice);
    const totalAmount = Math.max(gross, finalAmount);

    const notes: string[] = [];
    if (raw.customerNote) notes.push(String(raw.customerNote));
    if (raw.orderCode) notes.push(`Trendyol #${raw.orderCode}`);
    if (raw.storePickupSelected) notes.push("Gel-al siparişi");
    else if (raw.deliveryType === "STORE")
      notes.push("Restoran kuryesiyle teslim");
    const pin = a.pinCode;
    if (raw.callCenterPhone || a.phone) {
      notes.push(
        `Müşteriye ulaşmak: ${raw.callCenterPhone || a.phone}${pin ? `, kod ${pin}` : ""}`,
      );
    }
    const pay = raw.payment ?? {};
    if (pay.paymentType === "PAY_WITH_ON_DELIVERY") {
      notes.push(
        `Kapıda ödeme${pay.onDelivery?.paymentType ? `: ${pay.onDelivery.paymentType}` : ""}`,
      );
    } else if (pay.paymentType === "PAY_WITH_MEAL_CARD" || pay.mealCard) {
      notes.push("Yemek kartı ile ödendi");
    }
    if (raw.testPackage) notes.push("TEST SİPARİŞİ");

    const created = raw.packageCreationDate ?? raw.timestamp;
    const customerName =
      [raw.customer?.firstName, raw.customer?.lastName]
        .filter(Boolean)
        .join(" ") || undefined;

    return {
      platform: DeliveryPlatform.TRENDYOL,
      externalOrderId: String(raw.id ?? ""),
      customerName,
      // Trendyol masks the customer's number; the call centre + PIN is how
      // the restaurant reaches them (kept in notes).
      customerPhone: undefined,
      customerAddress,
      notes: notes.join(" · ") || undefined,
      items,
      totalAmount,
      discount: Math.max(
        0,
        Math.round((totalAmount - finalAmount) * 100) / 100,
      ),
      finalAmount,
      rawPayload: raw,
      createdAt:
        created && Number.isFinite(Number(created))
          ? new Date(Number(created))
          : undefined,
    };
  }
}
