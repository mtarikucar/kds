import { Injectable, Optional } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { DeliveryPlatformConfig } from "@prisma/client";
import { PrismaService } from "../../../prisma/prisma.service";
import { DeliveryPlatform } from "../constants/platform.enum";
import {
  AuthResult,
  MenuSyncItem,
  PlatformAdapter,
} from "../interfaces/platform-adapter.interface";
import {
  NormalizedOrder,
  NormalizedOrderModifier,
} from "../interfaces/platform-order.interface";
import { BaseAdapter } from "./base.adapter";

/**
 * Yemeksepeti runs on Delivery Hero's POS Integration Middleware.
 * Spec: https://developers.deliveryhero.com/documentation/pos.html
 *   - middlewareExternalApi.yaml (calls WE make)
 *   - pluginApi.yaml            (calls DH makes to us; see the webhook controller)
 *
 * The production host is regional. Turkey is served by the Middle East
 * region; override with YEMEKSEPETI_API_BASE_URL if DH assigns another one
 * during onboarding.
 */
export const YEMEKSEPETI_PROD_BASE_URL =
  "https://integration-middleware.me.restaurant-partners.com";
export const YEMEKSEPETI_SANDBOX_BASE_URL =
  "https://integration-middleware.stg.restaurant-partners.com";

/** Reasons DH accepts on `order_rejected`. */
export const YEMEKSEPETI_REJECT_REASONS = [
  "ADDRESS_INCOMPLETE_MISSTATED",
  "BAD_WEATHER",
  "BLACKLISTED",
  "CARD_READER_NOT_AVAILABLE",
  "CLOSED",
  "CONTENT_WRONG_MISLEADING",
  "FOOD_QUALITY_SPILLAGE",
  "FRAUD_PRANK",
  "ITEM_UNAVAILABLE",
  "LATE_DELIVERY",
  "MENU_ACCOUNT_SETTINGS",
  "MOV_NOT_REACHED",
  "NO_COURIER",
  "NO_PICKER",
  "NO_RESPONSE",
  "OUTSIDE_DELIVERY_AREA",
  "TECHNICAL_PROBLEM",
  "TEST_ORDER",
  "TOO_BUSY",
  "UNABLE_TO_FIND",
  "UNABLE_TO_PAY",
  "UNPROFESSIONAL_BEHAVIOUR",
  "WILL_NOT_WORK_WITH_PLATFORM",
  "WRONG_ORDER_ITEMS_DELIVERED",
] as const;
export type YemeksepetiRejectReason =
  (typeof YEMEKSEPETI_REJECT_REASONS)[number];

/** DH requires acceptanceTime to be at least 2 minutes in the future. */
const MIN_ACCEPTANCE_LEAD_MS = 2 * 60_000;
const DEFAULT_PREPARATION_MS = 20 * 60_000;

const MENU_ID = "HT_MENU_DELIVERY";
const CATEGORY_ID = "HT_CATEGORY_ALL";

type CallbackUrls = {
  orderAcceptedUrl?: string;
  orderRejectedUrl?: string;
  orderPickedUpUrl?: string;
  orderPreparedUrl?: string;
};

type OrderContext = {
  callbackUrls: CallbackUrls;
  expectedTime?: string;
  isVendorDelivery: boolean;
  isPickup: boolean;
};

const num = (v: unknown): number => {
  const n = typeof v === "number" ? v : parseFloat(String(v ?? ""));
  return Number.isFinite(n) ? n : 0;
};

const money = (v: number): string => (Math.round(v * 100) / 100).toFixed(2);

/** Map free text from our UI to DH's reject reason enum. */
export function toYemeksepetiRejectReason(
  reason?: string,
): YemeksepetiRejectReason {
  const raw = (reason ?? "").trim();
  const upper = raw.toUpperCase().replace(/[\s-]+/g, "_");
  if ((YEMEKSEPETI_REJECT_REASONS as readonly string[]).includes(upper)) {
    return upper as YemeksepetiRejectReason;
  }
  const t = raw.toLocaleLowerCase("tr");
  if (/stok|tükendi|tukendi|kalmad|unavailable|out of stock/.test(t))
    return "ITEM_UNAVAILABLE";
  if (/kapal|closed/.test(t)) return "CLOSED";
  if (/kurye|courier/.test(t)) return "NO_COURIER";
  if (/adres|address/.test(t)) return "ADDRESS_INCOMPLETE_MISSTATED";
  if (/bölge|bolge|area|mesafe/.test(t)) return "OUTSIDE_DELIVERY_AREA";
  if (/test/.test(t)) return "TEST_ORDER";
  if (/teknik|technical|arıza|ariza|error/.test(t)) return "TECHNICAL_PROBLEM";
  if (/hava|weather/.test(t)) return "BAD_WEATHER";
  return "TOO_BUSY";
}

@Injectable()
export class YemeksepetiAdapter extends BaseAdapter implements PlatformAdapter {
  constructor(
    private configService: ConfigService,
    @Optional() private readonly prisma?: PrismaService,
  ) {
    super(
      "YemeksepetiAdapter",
      YEMEKSEPETI_PROD_BASE_URL,
      configService,
      undefined,
      YEMEKSEPETI_SANDBOX_BASE_URL,
    );
    this.overrideBaseURL(
      this.configService.get<string>("YEMEKSEPETI_API_BASE_URL"),
    );
    this.overrideSandboxBaseURL(
      this.configService.get<string>("YEMEKSEPETI_SANDBOX_API_BASE_URL"),
    );
  }

  /**
   * POST /v2/login, form-encoded. DH issues `username` + `password` for the
   * integration; older configs stored them as clientId/clientSecret.
   */
  async authenticate(config: DeliveryPlatformConfig): Promise<AuthResult> {
    const credentials = (config.credentials ?? {}) as any;
    const username = credentials.username ?? credentials.clientId;
    const password = credentials.password ?? credentials.clientSecret;
    const form = new URLSearchParams({
      username: String(username ?? ""),
      password: String(password ?? ""),
      grant_type: "client_credentials",
    });
    const response = await this.request({
      method: "POST",
      baseURL: this.resolveBaseURL(config),
      url: "/v2/login",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      data: form.toString(),
    });

    const token = response.data.access_token;
    const expiresIn = num(response.data.expires_in) || 1800;
    // Refresh a little early, but never schedule a refresh in the past.
    const marginSec = Math.min(300, Math.floor(expiresIn / 5));
    const expiresAt = new Date(Date.now() + (expiresIn - marginSec) * 1000);
    return { token, expiresAt };
  }

  // ---------------------------------------------------------------------
  // Order lifecycle
  // ---------------------------------------------------------------------

  /**
   * Reads what DH sent with the order (callback URLs, promised times). The
   * order payload is stored on Order.externalData when it arrives.
   */
  private async loadOrderContext(
    config: DeliveryPlatformConfig,
    token: string,
  ): Promise<OrderContext> {
    let raw: any = null;
    if (this.prisma) {
      const order = await this.prisma.order.findFirst({
        where: {
          tenantId: config.tenantId,
          source: DeliveryPlatform.YEMEKSEPETI,
          externalOrderId: token,
        },
        select: { externalData: true },
      });
      raw = order?.externalData ?? null;
    }
    const callbackUrls: CallbackUrls = raw?.callbackUrls ?? {};
    const delivery = raw?.delivery ?? null;
    const isPickup = raw?.expeditionType === "pickup";
    const expectedTime: string | undefined = isPickup
      ? (raw?.pickup?.pickupTime ?? undefined)
      : (delivery?.expectedDeliveryTime ?? undefined);
    // riderPickupTime null on a delivery order means the restaurant delivers.
    const isVendorDelivery =
      !isPickup && !!delivery && delivery.riderPickupTime == null;
    return { callbackUrls, expectedTime, isVendorDelivery, isPickup };
  }

  /** Callback URL from the payload when given, else the documented route. */
  private statusTarget(
    config: DeliveryPlatformConfig,
    callbackUrl: string | undefined,
    fallbackPath: string,
  ): { baseURL?: string; url: string } {
    if (callbackUrl && /^https:\/\//i.test(callbackUrl)) {
      return { url: callbackUrl };
    }
    return { baseURL: this.resolveBaseURL(config), url: fallbackPath };
  }

  private acceptanceTime(expected?: string): string {
    const min = Date.now() + MIN_ACCEPTANCE_LEAD_MS;
    const t = expected ? Date.parse(expected) : NaN;
    if (Number.isFinite(t) && t >= min) return new Date(t).toISOString();
    return new Date(Date.now() + DEFAULT_PREPARATION_MS).toISOString();
  }

  async acceptOrder(
    config: DeliveryPlatformConfig,
    externalOrderId: string,
  ): Promise<void> {
    const ctx = await this.loadOrderContext(config, externalOrderId);
    await this.request({
      method: "POST",
      ...this.statusTarget(
        config,
        ctx.callbackUrls.orderAcceptedUrl,
        `/v2/order/status/${encodeURIComponent(externalOrderId)}`,
      ),
      headers: this.getAuthHeaders(config.accessToken!),
      data: {
        status: "order_accepted",
        acceptanceTime: this.acceptanceTime(ctx.expectedTime),
        // We hand DH its own order token as our remote order id (see the
        // webhook controller), so both sides key the order the same way.
        remoteOrderId: externalOrderId,
      },
    });
  }

  async rejectOrder(
    config: DeliveryPlatformConfig,
    externalOrderId: string,
    reason?: string,
  ): Promise<void> {
    const ctx = await this.loadOrderContext(config, externalOrderId);
    await this.request({
      method: "POST",
      ...this.statusTarget(
        config,
        ctx.callbackUrls.orderRejectedUrl,
        `/v2/order/status/${encodeURIComponent(externalOrderId)}`,
      ),
      headers: this.getAuthHeaders(config.accessToken!),
      data: {
        status: "order_rejected",
        reason: toYemeksepetiRejectReason(reason),
        message: (reason || "Restaurant rejected the order").slice(0, 250),
      },
    });
  }

  /** DH has no "preparing" event: accepting the order already says so. */
  async markPreparing(): Promise<void> {
    return;
  }

  async markReady(
    config: DeliveryPlatformConfig,
    externalOrderId: string,
  ): Promise<void> {
    const ctx = await this.loadOrderContext(config, externalOrderId);
    await this.request({
      method: "POST",
      ...this.statusTarget(
        config,
        ctx.callbackUrls.orderPreparedUrl,
        `/v2/orders/${encodeURIComponent(externalOrderId)}/preparation-completed`,
      ),
      headers: this.getAuthHeaders(config.accessToken!),
    });
  }

  /**
   * Only for orders the restaurant hands over itself (pickup, or vendor
   * delivery). For platform couriers DH tracks the pickup on its own and the
   * event is not accepted.
   */
  async markPickedUp(
    config: DeliveryPlatformConfig,
    externalOrderId: string,
  ): Promise<void> {
    const ctx = await this.loadOrderContext(config, externalOrderId);
    if (!ctx.isPickup && !ctx.isVendorDelivery) {
      this.logger.debug(
        `Skipping order_picked_up for ${externalOrderId}: platform courier`,
      );
      return;
    }
    await this.request({
      method: "POST",
      ...this.statusTarget(
        config,
        ctx.callbackUrls.orderPickedUpUrl,
        `/v2/order/status/${encodeURIComponent(externalOrderId)}`,
      ),
      headers: this.getAuthHeaders(config.accessToken!),
      data: { status: "order_picked_up" },
    });
  }

  /** A restaurant-side cancel is an `order_rejected` in DH's model. */
  async cancelOrder(
    config: DeliveryPlatformConfig,
    externalOrderId: string,
    reason?: string,
  ): Promise<void> {
    await this.rejectOrder(config, externalOrderId, reason);
  }

  // ---------------------------------------------------------------------
  // Inbound order payload
  // ---------------------------------------------------------------------

  parseWebhookOrder(rawPayload: Record<string, any>): NormalizedOrder {
    const toModifiers = (
      toppings: any[] | undefined,
    ): NormalizedOrderModifier[] => {
      const out: NormalizedOrderModifier[] = [];
      for (const t of toppings ?? []) {
        out.push({
          name: String(t?.name ?? ""),
          price: num(t?.price),
          quantity: num(t?.quantity) || 1,
        });
        if (Array.isArray(t?.children) && t.children.length) {
          out.push(...toModifiers(t.children));
        }
      }
      return out;
    };

    const items = (rawPayload.products ?? []).map((p: any) => ({
      // remoteCode is the id WE gave the product in the catalog push; the
      // platform id is only a fallback for items created on DH's side.
      externalItemId: String(p?.remoteCode || p?.sku || p?.id || ""),
      name: String(p?.name ?? p?.variation?.name ?? ""),
      quantity: num(p?.quantity) || 1,
      unitPrice: num(p?.unitPrice),
      notes: p?.comment || undefined,
      modifiers: toModifiers(p?.selectedToppings),
    }));

    const customer = rawPayload.customer ?? {};
    const customerName =
      [customer.firstName, customer.lastName].filter(Boolean).join(" ") ||
      undefined;
    const addr = rawPayload.delivery?.address;
    const customerAddress = addr
      ? [
          [addr.street, addr.number].filter(Boolean).join(" "),
          addr.building,
          addr.flatNumber ? `Daire ${addr.flatNumber}` : undefined,
          addr.floor ? `Kat ${addr.floor}` : undefined,
          addr.entrance,
          addr.district,
          [addr.postcode, addr.city].filter(Boolean).join(" "),
          addr.deliveryInstructions,
        ]
          .filter((s) => s && String(s).trim())
          .join(", ")
      : undefined;

    const discount = (rawPayload.discounts ?? []).reduce(
      (s: number, d: any) => s + num(d?.amount),
      0,
    );
    const grandTotal = num(rawPayload.price?.grandTotal);
    // grandTotal includes delivery/packaging fees; the item subtotal the
    // drift check compares against must not.
    const fees = (rawPayload.price?.deliveryFees ?? []).reduce(
      (s: number, f: any) => s + num(f?.value),
      0,
    );
    const totalAmount = Math.max(0, grandTotal - fees) + discount;

    const noteParts: string[] = [];
    if (rawPayload.comments?.customerComment) {
      noteParts.push(String(rawPayload.comments.customerComment));
    }
    if (rawPayload.shortCode || rawPayload.code) {
      noteParts.push(`Yemeksepeti #${rawPayload.shortCode || rawPayload.code}`);
    }
    if (rawPayload.expeditionType === "pickup") {
      noteParts.push("Gel-al siparişi");
    } else if (
      rawPayload.delivery &&
      rawPayload.delivery.riderPickupTime == null
    ) {
      noteParts.push("Restoran kuryesiyle teslim");
    }
    const collect = num(rawPayload.price?.collectFromCustomer);
    if (collect > 0) {
      noteParts.push(`Kapıda tahsil: ${money(collect)} TL`);
    }
    if (rawPayload.preOrder) noteParts.push("İleri tarihli sipariş");
    if (rawPayload.test) noteParts.push("TEST SİPARİŞİ");

    return {
      platform: DeliveryPlatform.YEMEKSEPETI,
      externalOrderId: String(rawPayload.token ?? rawPayload.id ?? ""),
      customerName,
      customerPhone: customer.mobilePhone || undefined,
      customerAddress,
      notes: noteParts.join(" · ") || undefined,
      items,
      totalAmount,
      discount,
      finalAmount: grandTotal,
      rawPayload,
      ...(rawPayload.createdAt &&
      Number.isFinite(Date.parse(rawPayload.createdAt))
        ? { createdAt: new Date(rawPayload.createdAt) }
        : {}),
    };
  }

  // ---------------------------------------------------------------------
  // Catalog and availability
  // ---------------------------------------------------------------------

  private vendorIds(config: DeliveryPlatformConfig) {
    const c = (config.credentials ?? {}) as any;
    const chainCode = c.chainCode;
    const posVendorId = c.posVendorId ?? config.remoteRestaurantId;
    if (!chainCode || !posVendorId) {
      throw new Error(
        "Yemeksepeti config needs chainCode and posVendorId (remote id)",
      );
    }
    return {
      chainCode: encodeURIComponent(String(chainCode)),
      posVendorId: encodeURIComponent(String(posVendorId)),
      rawVendorId: String(posVendorId),
    };
  }

  /** Build DH's catalog document from our menu. */
  buildCatalog(items: MenuSyncItem[]) {
    const catalogItems: Record<string, any> = {};
    const productRefs: Record<string, any> = {};
    items.forEach((it, i) => {
      const id = String(it.externalItemId);
      catalogItems[id] = {
        id,
        type: "Product",
        title: { default: it.name },
        price: money(num(it.price)),
        active: !!it.isAvailable,
      };
      productRefs[id] = { id, type: "Product", order: i + 1 };
    });
    catalogItems[CATEGORY_ID] = {
      id: CATEGORY_ID,
      type: "Category",
      title: { default: "Menü" },
      products: productRefs,
    };
    catalogItems[MENU_ID] = {
      id: MENU_ID,
      type: "Menu",
      menuType: "DELIVERY",
      title: { default: "Menü" },
      products: productRefs,
    };
    return { items: catalogItems };
  }

  async syncMenu(
    config: DeliveryPlatformConfig,
    items: MenuSyncItem[],
  ): Promise<void> {
    const { chainCode, rawVendorId } = this.vendorIds(config);
    const callbackUrl = this.configService.get<string>(
      "YEMEKSEPETI_CATALOG_CALLBACK_URL",
    );
    await this.request({
      method: "PUT",
      baseURL: this.resolveBaseURL(config),
      url: `/v2/chains/${chainCode}/catalog`,
      headers: this.getAuthHeaders(config.accessToken!),
      data: {
        vendors: [rawVendorId],
        catalog: this.buildCatalog(items),
        ...(callbackUrl ? { callbackUrl } : {}),
      },
    });
  }

  async updateItemAvailability(
    config: DeliveryPlatformConfig,
    externalItemId: string,
    available: boolean,
  ): Promise<void> {
    const { chainCode, posVendorId } = this.vendorIds(config);
    await this.request({
      method: "PUT",
      baseURL: this.resolveBaseURL(config),
      url: `/v2/chains/${chainCode}/vendors/${posVendorId}/catalog/items/availability`,
      headers: this.getAuthHeaders(config.accessToken!),
      data: {
        items: [String(externalItemId)],
        type: "ITEM",
        isAvailable: available,
      },
    });
  }

  /**
   * Open/close goes through the availability endpoint. DH needs the
   * platformKey + platformRestaurantId it reports in the GET first, and each
   * platform lists which states, reasons and closing durations it accepts.
   */
  private async setAvailability(
    config: DeliveryPlatformConfig,
    open: boolean,
  ): Promise<void> {
    const { chainCode, posVendorId } = this.vendorIds(config);
    const path = `/v2/chains/${chainCode}/remoteVendors/${posVendorId}/availability`;
    const current = await this.request({
      method: "GET",
      baseURL: this.resolveBaseURL(config),
      url: path,
      headers: this.getAuthHeaders(config.accessToken!),
    });
    if (current.status === 204 || !current.data) {
      throw new Error(
        "Yemeksepeti has no availability data for this vendor yet, try again shortly",
      );
    }
    const list: any[] = Array.isArray(current.data)
      ? current.data
      : [current.data];
    const changeable = list.filter((e) => e && e.changeable !== false);
    if (changeable.length === 0) {
      throw new Error(
        "Yemeksepeti does not allow changing this vendor's availability from the POS",
      );
    }
    for (const entry of changeable) {
      const data: Record<string, unknown> = {
        platformKey: entry.platformKey,
        platformRestaurantId: entry.platformRestaurantId,
      };
      if (open) {
        data.availabilityState = "OPEN";
      } else {
        const states: string[] = entry.availabilityStates ?? [];
        const reasons: string[] = entry.closingReasons ?? [];
        data.closedReason = reasons.includes("TOO_BUSY_KITCHEN")
          ? "TOO_BUSY_KITCHEN"
          : reasons.includes("CLOSED")
            ? "CLOSED"
            : (reasons[0] ?? "OTHER");
        if (states.includes("CLOSED_TODAY")) {
          data.availabilityState = "CLOSED_TODAY";
        } else if (states.includes("CLOSED")) {
          data.availabilityState = "CLOSED";
        } else {
          const minutes: number[] = (entry.closingMinutes ?? [])
            .map(Number)
            .filter(Number.isFinite);
          data.availabilityState = "CLOSED_UNTIL";
          data.closingMinutes = minutes.length ? Math.max(...minutes) : 60;
        }
      }
      await this.request({
        method: "PUT",
        baseURL: this.resolveBaseURL(config),
        url: path,
        headers: this.getAuthHeaders(config.accessToken!),
        data,
      });
    }
  }

  async openRestaurant(config: DeliveryPlatformConfig): Promise<void> {
    await this.setAvailability(config, true);
  }

  async closeRestaurant(config: DeliveryPlatformConfig): Promise<void> {
    await this.setAvailability(config, false);
  }

  async testConnection(config: DeliveryPlatformConfig): Promise<boolean> {
    try {
      await this.authenticate(config);
      return true;
    } catch {
      return false;
    }
  }
}
