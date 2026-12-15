import { ConfigService } from "@nestjs/config";
import { DeliveryPlatformConfig } from "@prisma/client";
import { DeliveryPlatform } from "../constants/platform.enum";
import {
  YemeksepetiAdapter,
  YEMEKSEPETI_PROD_BASE_URL,
  YEMEKSEPETI_SANDBOX_BASE_URL,
  toYemeksepetiRejectReason,
} from "./yemeksepeti.adapter";

/**
 * Locks the adapter to Delivery Hero's POS middleware contract
 * (middlewareExternalApi.yaml / pluginOrder.yaml), which Yemeksepeti uses.
 */
describe("YemeksepetiAdapter (Delivery Hero POS middleware)", () => {
  let adapter: YemeksepetiAdapter;
  let findFirst: jest.Mock;
  let requestSpy: jest.SpyInstance;

  const configService = {
    get: jest.fn().mockReturnValue(undefined),
  } as unknown as ConfigService;

  beforeEach(() => {
    findFirst = jest.fn().mockResolvedValue(null);
    adapter = new YemeksepetiAdapter(configService, {
      order: { findFirst },
    } as any);
    requestSpy = jest
      .spyOn(adapter as any, "request")
      .mockResolvedValue({ status: 200, data: {} } as any);
  });

  const cfg = (over: Partial<DeliveryPlatformConfig> = {}) =>
    ({
      tenantId: "t1",
      accessToken: "ys-token",
      remoteRestaurantId: "vendor-1",
      credentials: {
        username: "u",
        password: "p",
        chainCode: "chain-1",
        posVendorId: "vendor-1",
      },
      ...over,
    }) as unknown as DeliveryPlatformConfig;

  const sent = (i = 0) => requestSpy.mock.calls[i][0] as any;

  it("defaults to the real DH middleware hosts", () => {
    expect((adapter as any).baseURL).toBe(YEMEKSEPETI_PROD_BASE_URL);
    expect((adapter as any).sandboxBaseURL).toBe(YEMEKSEPETI_SANDBOX_BASE_URL);
    expect(adapter.hasRealSandbox()).toBe(true);
  });

  describe("authenticate", () => {
    it("logs in form-encoded with username/password and honours expires_in", async () => {
      requestSpy.mockResolvedValue({
        data: { access_token: "jwt", expires_in: 1800 },
      });
      const before = Date.now();
      const out = await adapter.authenticate(cfg());
      expect(sent().url).toBe("/v2/login");
      expect(sent().headers["Content-Type"]).toBe(
        "application/x-www-form-urlencoded",
      );
      const form = new URLSearchParams(sent().data);
      expect(form.get("username")).toBe("u");
      expect(form.get("password")).toBe("p");
      expect(form.get("grant_type")).toBe("client_credentials");
      expect(out.token).toBe("jwt");
      const ttl = out.expiresAt.getTime() - before;
      expect(ttl).toBeGreaterThan((1800 - 300 - 1) * 1000);
      expect(ttl).toBeLessThanOrEqual((1800 - 300) * 1000 + 1000);
    });

    it("accepts legacy clientId/clientSecret credentials", async () => {
      requestSpy.mockResolvedValue({ data: { access_token: "jwt" } });
      await adapter.authenticate(
        cfg({ credentials: { clientId: "cid", clientSecret: "cs" } as any }),
      );
      const form = new URLSearchParams(sent().data);
      expect(form.get("username")).toBe("cid");
      expect(form.get("password")).toBe("cs");
    });
  });

  describe("order status", () => {
    it("accepts with order_accepted, remoteOrderId and a future acceptanceTime", async () => {
      const expected = new Date(Date.now() + 40 * 60_000).toISOString();
      findFirst.mockResolvedValue({
        externalData: {
          expeditionType: "delivery",
          delivery: { expectedDeliveryTime: expected, riderPickupTime: "x" },
          callbackUrls: {
            orderAcceptedUrl: "https://cb.example/accept",
          },
        },
      });
      await adapter.acceptOrder(cfg(), "tok-1");
      expect(findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            tenantId: "t1",
            source: DeliveryPlatform.YEMEKSEPETI,
            externalOrderId: "tok-1",
          },
        }),
      );
      expect(sent().url).toBe("https://cb.example/accept");
      expect(sent().data).toEqual({
        status: "order_accepted",
        acceptanceTime: expected,
        remoteOrderId: "tok-1",
      });
    });

    it("falls back to the documented route and now+20min when the promise is too close", async () => {
      findFirst.mockResolvedValue({
        externalData: {
          delivery: { expectedDeliveryTime: new Date().toISOString() },
        },
      });
      const before = Date.now();
      await adapter.acceptOrder(cfg(), "tok-1");
      expect(sent().url).toBe("/v2/order/status/tok-1");
      const t = Date.parse(sent().data.acceptanceTime);
      expect(t - before).toBeGreaterThanOrEqual(20 * 60_000 - 1000);
    });

    it("rejects with a reason from DH's enum and the free text as message", async () => {
      await adapter.rejectOrder(cfg(), "tok-1", "Ürün stokta kalmadı");
      expect(sent().data).toEqual({
        status: "order_rejected",
        reason: "ITEM_UNAVAILABLE",
        message: "Ürün stokta kalmadı",
      });
    });

    it("cancel is an order_rejected in DH's model", async () => {
      await adapter.cancelOrder(cfg(), "tok-1");
      expect(sent().data.status).toBe("order_rejected");
      expect(sent().data.reason).toBe("TOO_BUSY");
    });

    it("markPreparing sends nothing", async () => {
      await adapter.markPreparing();
      expect(requestSpy).not.toHaveBeenCalled();
    });

    it("markReady posts preparation-completed", async () => {
      await adapter.markReady(cfg(), "tok-1");
      expect(sent().url).toBe("/v2/orders/tok-1/preparation-completed");
    });

    it("markPickedUp is skipped for platform-courier orders", async () => {
      findFirst.mockResolvedValue({
        externalData: {
          expeditionType: "delivery",
          delivery: { riderPickupTime: "2026-12-15T12:00:00Z" },
        },
      });
      await adapter.markPickedUp(cfg(), "tok-1");
      expect(requestSpy).not.toHaveBeenCalled();
    });

    it("markPickedUp sends order_picked_up for pickup orders", async () => {
      findFirst.mockResolvedValue({
        externalData: { expeditionType: "pickup" },
      });
      await adapter.markPickedUp(cfg(), "tok-1");
      expect(sent().data).toEqual({ status: "order_picked_up" });
    });
  });

  describe("parseWebhookOrder", () => {
    const payload = {
      token: "5f37-tok",
      code: "n0s1-w0k1",
      shortCode: "42",
      createdAt: "2026-12-15T10:00:00.000Z",
      expeditionType: "delivery",
      comments: { customerComment: "Zile basmayın" },
      customer: {
        firstName: "Ada",
        lastName: "Yılmaz",
        mobilePhone: "+90 555 000 00 00",
      },
      delivery: {
        address: {
          street: "Atatürk Cd.",
          number: "12",
          postcode: "34000",
          city: "İstanbul",
        },
        expectedDeliveryTime: "2026-12-15T10:40:00.000Z",
        riderPickupTime: "2026-12-15T10:25:00.000Z",
      },
      discounts: [{ name: "İlk sipariş", amount: "10.00" }],
      price: {
        grandTotal: "205.00",
        collectFromCustomer: "0",
        deliveryFees: [{ name: "packaging", value: 5 }],
      },
      products: [
        {
          id: "DH-1",
          remoteCode: "prod-uuid-1",
          name: "Lahmacun",
          quantity: "2",
          unitPrice: "90.00",
          comment: "Acılı",
          selectedToppings: [
            {
              name: "Ayran",
              price: "15.00",
              quantity: 1,
              children: [{ name: "Büyük", price: "5.00", quantity: 1 }],
            },
          ],
        },
      ],
    };

    it("maps DH's order payload", () => {
      const o = adapter.parseWebhookOrder(payload);
      expect(o.platform).toBe(DeliveryPlatform.YEMEKSEPETI);
      expect(o.externalOrderId).toBe("5f37-tok");
      expect(o.customerName).toBe("Ada Yılmaz");
      expect(o.customerPhone).toBe("+90 555 000 00 00");
      expect(o.customerAddress).toBe("Atatürk Cd. 12, 34000 İstanbul");
      expect(o.notes).toContain("Zile basmayın");
      expect(o.notes).toContain("Yemeksepeti #42");
      expect(o.finalAmount).toBe(205);
      expect(o.discount).toBe(10);
      // grandTotal - fees + discount
      expect(o.totalAmount).toBe(210);
      expect(o.createdAt).toEqual(new Date("2026-12-15T10:00:00.000Z"));
      expect(o.items).toEqual([
        {
          externalItemId: "prod-uuid-1",
          name: "Lahmacun",
          quantity: 2,
          unitPrice: 90,
          notes: "Acılı",
          modifiers: [
            { name: "Ayran", price: 15, quantity: 1 },
            { name: "Büyük", price: 5, quantity: 1 },
          ],
        },
      ]);
    });

    it("flags vendor delivery, cash to collect and test orders in the notes", () => {
      const o = adapter.parseWebhookOrder({
        ...payload,
        test: true,
        delivery: { ...payload.delivery, riderPickupTime: null },
        price: { ...payload.price, collectFromCustomer: "205.00" },
      });
      expect(o.notes).toContain("Restoran kuryesiyle teslim");
      expect(o.notes).toContain("Kapıda tahsil: 205.00 TL");
      expect(o.notes).toContain("TEST SİPARİŞİ");
    });

    it("falls back to the platform id when no remoteCode was sent", () => {
      const o = adapter.parseWebhookOrder({
        token: "t",
        products: [{ id: "DH-9", name: "X", quantity: "1", unitPrice: "1" }],
      });
      expect(o.items[0].externalItemId).toBe("DH-9");
    });
  });

  describe("catalog and availability", () => {
    it("pushes the catalog in DH's schema to the chain endpoint", async () => {
      await adapter.syncMenu(cfg(), [
        {
          externalItemId: "p1",
          name: "Lahmacun",
          price: 90,
          isAvailable: true,
        },
        {
          externalItemId: "p2",
          name: "Ayran",
          price: 15.5,
          isAvailable: false,
        },
      ]);
      expect(sent().method).toBe("PUT");
      expect(sent().url).toBe("/v2/chains/chain-1/catalog");
      expect(sent().data.vendors).toEqual(["vendor-1"]);
      const items = sent().data.catalog.items;
      expect(items.p1).toEqual({
        id: "p1",
        type: "Product",
        title: { default: "Lahmacun" },
        price: "90.00",
        active: true,
      });
      expect(items.p2.price).toBe("15.50");
      expect(items.p2.active).toBe(false);
      expect(items.HT_MENU_DELIVERY.type).toBe("Menu");
      expect(Object.keys(items.HT_CATEGORY_ALL.products)).toEqual(["p1", "p2"]);
    });

    it("updates one item's availability with DH's body", async () => {
      await adapter.updateItemAvailability(cfg(), "p1", false);
      expect(sent().url).toBe(
        "/v2/chains/chain-1/vendors/vendor-1/catalog/items/availability",
      );
      expect(sent().data).toEqual({
        items: ["p1"],
        type: "ITEM",
        isAvailable: false,
      });
    });

    it("closes using a state, reason and duration the platform allows", async () => {
      requestSpy.mockResolvedValueOnce({
        status: 200,
        data: [
          {
            changeable: true,
            platformKey: "YS_TR",
            platformRestaurantId: "r1",
            availabilityStates: ["CLOSED_UNTIL", "OPEN"],
            closingReasons: ["OTHER", "TOO_BUSY_KITCHEN"],
            closingMinutes: [30, 120, 60],
          },
          { changeable: false, platformKey: "X", platformRestaurantId: "r2" },
        ],
      });
      await adapter.closeRestaurant(cfg());
      expect(sent(0).method).toBe("GET");
      expect(sent(0).url).toBe(
        "/v2/chains/chain-1/remoteVendors/vendor-1/availability",
      );
      expect(requestSpy).toHaveBeenCalledTimes(2);
      expect(sent(1).data).toEqual({
        platformKey: "YS_TR",
        platformRestaurantId: "r1",
        availabilityState: "CLOSED_UNTIL",
        closedReason: "TOO_BUSY_KITCHEN",
        closingMinutes: 120,
      });
    });

    it("opens with availabilityState OPEN", async () => {
      requestSpy.mockResolvedValueOnce({
        status: 200,
        data: [{ platformKey: "YS_TR", platformRestaurantId: "r1" }],
      });
      await adapter.openRestaurant(cfg());
      expect(sent(1).data).toEqual({
        platformKey: "YS_TR",
        platformRestaurantId: "r1",
        availabilityState: "OPEN",
      });
    });

    it("refuses when DH has no availability data yet (204)", async () => {
      requestSpy.mockResolvedValueOnce({ status: 204, data: "" });
      await expect(adapter.openRestaurant(cfg())).rejects.toThrow(/try again/);
    });
  });

  it("maps free text to DH reject reasons", () => {
    expect(toYemeksepetiRejectReason("NO_COURIER")).toBe("NO_COURIER");
    expect(toYemeksepetiRejectReason("restoran kapalı")).toBe("CLOSED");
    expect(toYemeksepetiRejectReason("adres eksik")).toBe(
      "ADDRESS_INCOMPLETE_MISSTATED",
    );
    expect(toYemeksepetiRejectReason(undefined)).toBe("TOO_BUSY");
  });
});
