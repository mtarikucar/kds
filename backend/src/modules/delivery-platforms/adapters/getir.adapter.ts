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
 * GetirFood external API, v1.5.8.
 * Public spec: https://food-external-api-gateway.getirapi.com/swagger.json
 * (linked from developers.getir.com).
 *
 * - Every call carries the login token in a `token` header (not Bearer).
 * - New orders are polled from /food-orders/periodic/unapproved.
 * - Money fields are plain numbers in TL (swagger types them `number`).
 */
export const GETIR_PROD_BASE_URL =
  "https://food-external-api-gateway.getirapi.com";
// Getir gives integrators a test restaurant on the production gateway; there
// is no separate public sandbox host. Sandbox configs therefore fail closed
// (hasRealSandbox() === false) unless GETIR_SANDBOX_API_BASE_URL is set.
const GETIR_SANDBOX_BASE_URL = GETIR_PROD_BASE_URL;

/** Product status codes from the spec (PUT /products/{id}/status). */
export const GETIR_PRODUCT_STATUS = {
  ACTIVE: 100,
  INACTIVE: 200,
  DAILY_INACTIVE: 400,
} as const;

/** deliveryType 2 = the restaurant's own courier delivers. */
const GETIR_RESTAURANT_DELIVERY = 2;

const num = (v: unknown): number => {
  const n = typeof v === "number" ? v : parseFloat(String(v ?? ""));
  return Number.isFinite(n) ? n : 0;
};

const text = (v: any): string =>
  typeof v === "string" ? v : (v?.tr ?? v?.en ?? "");

@Injectable()
export class GetirAdapter extends BaseAdapter implements PlatformAdapter {
  constructor(
    private configService: ConfigService,
    @Optional() private readonly prisma?: PrismaService,
  ) {
    super(
      "GetirAdapter",
      GETIR_PROD_BASE_URL,
      configService,
      undefined,
      GETIR_SANDBOX_BASE_URL,
    );
    this.overrideBaseURL(this.configService.get<string>("GETIR_API_BASE_URL"));
    this.overrideSandboxBaseURL(
      this.configService.get<string>("GETIR_SANDBOX_API_BASE_URL"),
    );
  }

  /** Getir reads the session token from a `token` header. */
  protected getAuthHeaders(token: string): Record<string, string> {
    return { token };
  }

  async authenticate(config: DeliveryPlatformConfig): Promise<AuthResult> {
    const credentials = (config.credentials ?? {}) as any;
    const response = await this.request({
      method: "POST",
      baseURL: this.resolveBaseURL(config),
      url: "/auth/login",
      data: {
        appSecretKey: credentials.appSecretKey,
        restaurantSecretKey: credentials.restaurantSecretKey,
      },
    });

    const token = response.data.token;
    // The spec does not state a lifetime; refresh well inside an hour.
    const expiresAt = new Date(Date.now() + 55 * 60 * 1000);
    return { token, expiresAt };
  }

  private async loadOrder(
    config: DeliveryPlatformConfig,
    externalOrderId: string,
  ): Promise<any> {
    if (!this.prisma) return null;
    const order = await this.prisma.order.findFirst({
      where: {
        tenantId: config.tenantId,
        source: DeliveryPlatform.GETIR,
        externalOrderId,
      },
      select: { externalData: true },
    });
    return order?.externalData ?? null;
  }

  private post(config: DeliveryPlatformConfig, url: string, data?: unknown) {
    return this.request({
      method: "POST",
      baseURL: this.resolveBaseURL(config),
      url,
      headers: this.getAuthHeaders(config.accessToken!),
      ...(data !== undefined ? { data } : {}),
    });
  }

  async acceptOrder(
    config: DeliveryPlatformConfig,
    externalOrderId: string,
  ): Promise<void> {
    const raw = await this.loadOrder(config, externalOrderId);
    const id = encodeURIComponent(externalOrderId);
    await this.post(
      config,
      raw?.isScheduled
        ? `/food-orders/${id}/verify-scheduled`
        : `/food-orders/${id}/verify`,
    );
  }

  /**
   * Getir only accepts cancel reasons from its own list, fetched per order.
   * We pick the option whose text best matches ours, else the first one.
   */
  private async cancel(
    config: DeliveryPlatformConfig,
    externalOrderId: string,
    reason: string,
  ): Promise<void> {
    const id = encodeURIComponent(externalOrderId);
    const opts = await this.request({
      method: "GET",
      baseURL: this.resolveBaseURL(config),
      url: `/food-orders/${id}/cancel-options`,
      headers: this.getAuthHeaders(config.accessToken!),
    });
    const options: Array<{ id: string; message: string }> = Array.isArray(
      opts.data,
    )
      ? opts.data
      : [];
    if (options.length === 0) {
      throw new Error(
        `Getir offers no cancel reason for order ${externalOrderId}`,
      );
    }
    const needle = reason.toLocaleLowerCase("tr");
    const words = needle.split(/\s+/).filter((w) => w.length > 3);
    const match =
      options.find((o) =>
        words.some((w) =>
          String(o.message ?? "")
            .toLocaleLowerCase("tr")
            .includes(w),
        ),
      ) ?? options[0];
    await this.post(config, `/food-orders/${id}/cancel`, {
      cancelReasonId: match.id,
      cancelNote: reason.slice(0, 250),
    });
  }

  async rejectOrder(
    config: DeliveryPlatformConfig,
    externalOrderId: string,
    reason?: string,
  ): Promise<void> {
    await this.cancel(
      config,
      externalOrderId,
      reason || "Restoran siparişi kabul edemedi",
    );
  }

  async cancelOrder(
    config: DeliveryPlatformConfig,
    externalOrderId: string,
    reason?: string,
  ): Promise<void> {
    await this.cancel(
      config,
      externalOrderId,
      reason || "Restoran siparişi iptal etti",
    );
  }

  /** Verifying the order already tells Getir the kitchen is on it. */
  async markPreparing(): Promise<void> {
    return;
  }

  /** "prepare" = the food is ready (Getir's "Hazırlandı"). */
  async markReady(
    config: DeliveryPlatformConfig,
    externalOrderId: string,
  ): Promise<void> {
    await this.post(
      config,
      `/food-orders/${encodeURIComponent(externalOrderId)}/prepare`,
    );
  }

  /**
   * Restaurant-courier orders: hand over to our courier. Getir-courier
   * orders are tracked by Getir itself, so nothing is sent.
   */
  async markPickedUp(
    config: DeliveryPlatformConfig,
    externalOrderId: string,
  ): Promise<void> {
    const raw = await this.loadOrder(config, externalOrderId);
    if (num(raw?.deliveryType) !== GETIR_RESTAURANT_DELIVERY) {
      this.logger.debug(
        `Order ${externalOrderId}: Getir courier, no handover call`,
      );
      return;
    }
    await this.post(
      config,
      `/food-orders/${encodeURIComponent(externalOrderId)}/handover`,
    );
  }

  async pollNewOrders(
    config: DeliveryPlatformConfig,
  ): Promise<NormalizedOrder[]> {
    const response = await this.post(
      config,
      "/food-orders/periodic/unapproved",
    );
    const orders = Array.isArray(response.data) ? response.data : [];
    return orders.map((order: any) => this.normalizeOrder(order));
  }

  async updateItemAvailability(
    config: DeliveryPlatformConfig,
    externalItemId: string,
    available: boolean,
  ): Promise<void> {
    await this.request({
      method: "PUT",
      baseURL: this.resolveBaseURL(config),
      url: `/products/${encodeURIComponent(externalItemId)}/status`,
      headers: this.getAuthHeaders(config.accessToken!),
      data: {
        status: available
          ? GETIR_PRODUCT_STATUS.ACTIVE
          : GETIR_PRODUCT_STATUS.INACTIVE,
      },
    });
  }

  async openRestaurant(config: DeliveryPlatformConfig): Promise<void> {
    await this.request({
      method: "PUT",
      baseURL: this.resolveBaseURL(config),
      url: "/restaurants/status/open",
      headers: this.getAuthHeaders(config.accessToken!),
    });
  }

  async closeRestaurant(config: DeliveryPlatformConfig): Promise<void> {
    await this.request({
      method: "PUT",
      baseURL: this.resolveBaseURL(config),
      url: "/restaurants/status/close",
      headers: this.getAuthHeaders(config.accessToken!),
      data: {},
    });
  }

  async testConnection(config: DeliveryPlatformConfig): Promise<boolean> {
    try {
      await this.authenticate(config);
      return true;
    } catch {
      return false;
    }
  }

  private normalizeOrder(raw: any): NormalizedOrder {
    const toModifiers = (cats: any[] | undefined): NormalizedOrderModifier[] =>
      (cats ?? []).flatMap((cat: any) =>
        (cat?.options ?? []).flatMap((opt: any) => [
          {
            name: text(opt?.name) || text(opt?.option),
            price: num(opt?.price),
            quantity: num(opt?.count) || 1,
          },
          // Options can carry their own option categories (e.g. a menu's
          // drink choice with a size).
          ...toModifiers(opt?.optionCategories),
        ]),
      );

    const items = (raw.products ?? []).map((p: any) => ({
      // `product` is the restaurant's product id; `chainProduct` the chain's.
      externalItemId: String(p?.product || p?.chainProduct || p?.id || ""),
      name: text(p?.name),
      quantity: num(p?.count) || 1,
      unitPrice: num(p?.price),
      notes: p?.note || undefined,
      modifiers: toModifiers(p?.optionCategories),
    }));

    const a = raw.client?.deliveryAddress ?? {};
    const customerAddress =
      [
        a.address,
        a.aptNo ? `Apt ${a.aptNo}` : undefined,
        a.floor ? `Kat ${a.floor}` : undefined,
        a.doorNo ? `Daire ${a.doorNo}` : undefined,
        a.district,
        a.city,
        a.description,
      ]
        .filter((s) => s && String(s).trim())
        .join(", ") || undefined;

    const totalAmount = num(raw.totalPrice);
    const discounted = num(raw.totalDiscountedPrice);
    const finalAmount =
      discounted > 0 && discounted <= totalAmount ? discounted : totalAmount;

    const notes: string[] = [];
    if (raw.clientNote) notes.push(String(raw.clientNote));
    if (raw.confirmationId) notes.push(`Getir #${raw.confirmationId}`);
    if (num(raw.deliveryType) === GETIR_RESTAURANT_DELIVERY) {
      notes.push("Restoran kuryesiyle teslim");
    }
    const pay = text(raw.paymentMethodText);
    if (pay) notes.push(`Ödeme: ${pay}`);
    if (raw.doNotKnock) notes.push("Kapıyı çalmayın");
    if (raw.isEcoFriendly) notes.push("Plastik çatal-bıçak istemiyor");
    if (raw.isScheduled && raw.scheduledDate) {
      notes.push(`İleri tarihli: ${raw.scheduledDate}`);
    }

    const created = raw.checkoutDate ?? raw.createdAt;
    return {
      platform: DeliveryPlatform.GETIR,
      externalOrderId: String(raw.id ?? ""),
      customerName: raw.client?.name || undefined,
      customerPhone:
        raw.client?.clientUnmaskedPhoneNumber ||
        raw.client?.contactPhoneNumber ||
        raw.client?.clientPhoneNumber ||
        undefined,
      customerAddress,
      notes: notes.join(" · ") || undefined,
      items,
      totalAmount,
      discount: Math.max(0, totalAmount - finalAmount),
      finalAmount,
      rawPayload: raw,
      createdAt:
        created && Number.isFinite(Date.parse(created))
          ? new Date(created)
          : undefined,
    };
  }
}
