import { ConfigService } from "@nestjs/config";
import { DeliveryPlatformConfig } from "@prisma/client";
import { DeliveryPlatform } from "../constants/platform.enum";
import { GetirAdapter, GETIR_PROD_BASE_URL } from "./getir.adapter";

/**
 * Locks GetirAdapter to the public GetirFood API spec (v1.5.8,
 * food-external-api-gateway.getirapi.com/swagger.json).
 */
describe("GetirAdapter (GetirFood external API)", () => {
  let adapter: GetirAdapter;
  let findFirst: jest.Mock;
  let requestSpy: jest.SpyInstance;

  const configService = {
    get: jest.fn().mockReturnValue(undefined),
  } as unknown as ConfigService;

  beforeEach(() => {
    findFirst = jest.fn().mockResolvedValue(null);
    adapter = new GetirAdapter(configService, { order: { findFirst } } as any);
    requestSpy = jest
      .spyOn(adapter as any, "request")
      .mockResolvedValue({ status: 200, data: {} } as any);
  });

  const cfg = (over: Partial<DeliveryPlatformConfig> = {}) =>
    ({
      tenantId: "t1",
      accessToken: "getir-token",
      remoteRestaurantId: "rest-1",
      credentials: {},
      ...over,
    }) as unknown as DeliveryPlatformConfig;

  const sent = (i = 0) => requestSpy.mock.calls[i][0] as any;

  it("targets the real gateway host and sends the token header", async () => {
    expect((adapter as any).baseURL).toBe(GETIR_PROD_BASE_URL);
    await adapter.markReady(cfg(), "o1");
    expect(sent().headers).toEqual({ token: "getir-token" });
    expect(sent().url).toBe("/food-orders/o1/prepare");
  });

  it("logs in with the app/restaurant secret keys", async () => {
    requestSpy.mockResolvedValue({ data: { token: "g", restaurantId: "r" } });
    const before = Date.now();
    const out = await adapter.authenticate(
      cfg({
        credentials: { appSecretKey: "a", restaurantSecretKey: "b" } as any,
      }),
    );
    expect(sent().url).toBe("/auth/login");
    expect(sent().data).toEqual({
      appSecretKey: "a",
      restaurantSecretKey: "b",
    });
    expect(out.token).toBe("g");
    expect(out.expiresAt.getTime() - before).toBeLessThanOrEqual(
      55 * 60_000 + 1000,
    );
  });

  describe("order lifecycle", () => {
    it("verifies a normal order", async () => {
      await adapter.acceptOrder(cfg(), "o1");
      expect(sent().url).toBe("/food-orders/o1/verify");
    });

    it("uses verify-scheduled for a scheduled order", async () => {
      findFirst.mockResolvedValue({ externalData: { isScheduled: true } });
      await adapter.acceptOrder(cfg(), "o1");
      expect(sent().url).toBe("/food-orders/o1/verify-scheduled");
    });

    it("cancels with a reason id Getir offered for that order", async () => {
      requestSpy.mockResolvedValueOnce({
        data: [
          { id: "r-busy", message: "Restoran çok yoğun" },
          { id: "r-stock", message: "Ürün stokta yok" },
        ],
      });
      await adapter.rejectOrder(cfg(), "o1", "Ürün stokta kalmadı");
      expect(sent(0).method).toBe("GET");
      expect(sent(0).url).toBe("/food-orders/o1/cancel-options");
      expect(sent(1).url).toBe("/food-orders/o1/cancel");
      expect(sent(1).data).toEqual({
        cancelReasonId: "r-stock",
        cancelNote: "Ürün stokta kalmadı",
      });
    });

    it("falls back to the first offered reason", async () => {
      requestSpy.mockResolvedValueOnce({
        data: [{ id: "r-first", message: "Diğer" }],
      });
      await adapter.cancelOrder(cfg(), "o1");
      expect(sent(1).data.cancelReasonId).toBe("r-first");
    });

    it("refuses to cancel when Getir offers no reason", async () => {
      requestSpy.mockResolvedValueOnce({ data: [] });
      await expect(adapter.cancelOrder(cfg(), "o1")).rejects.toThrow(
        /no cancel reason/,
      );
    });

    it("markPreparing sends nothing", async () => {
      await adapter.markPreparing();
      expect(requestSpy).not.toHaveBeenCalled();
    });

    it("hands over only restaurant-courier orders", async () => {
      findFirst.mockResolvedValue({ externalData: { deliveryType: 1 } });
      await adapter.markPickedUp(cfg(), "o1");
      expect(requestSpy).not.toHaveBeenCalled();

      findFirst.mockResolvedValue({ externalData: { deliveryType: 2 } });
      await adapter.markPickedUp(cfg(), "o1");
      expect(sent().url).toBe("/food-orders/o1/handover");
    });
  });

  describe("restaurant and products", () => {
    it("sets product status with Getir's status codes", async () => {
      await adapter.updateItemAvailability(cfg(), "p1", false);
      expect(sent().method).toBe("PUT");
      expect(sent().url).toBe("/products/p1/status");
      expect(sent().data).toEqual({ status: 200 });
      await adapter.updateItemAvailability(cfg(), "p1", true);
      expect(sent(1).data).toEqual({ status: 100 });
    });

    it("opens and closes on the documented routes", async () => {
      await adapter.openRestaurant(cfg());
      await adapter.closeRestaurant(cfg());
      expect(sent(0).url).toBe("/restaurants/status/open");
      expect(sent(1).url).toBe("/restaurants/status/close");
    });
  });

  describe("polled order mapping", () => {
    const raw = {
      id: "GTR-500",
      confirmationId: "AB12",
      isScheduled: false,
      deliveryType: 2,
      doNotKnock: true,
      checkoutDate: "2026-12-15T09:30:00.000Z",
      client: {
        name: "Ada Y.",
        clientPhoneNumber: "masked",
        clientUnmaskedPhoneNumber: "+905550000000",
        deliveryAddress: {
          address: "Atatürk Cd. 5",
          aptNo: "3",
          floor: "2",
          doorNo: "7",
          district: "Kadıköy",
          city: "İstanbul",
          description: "Mavi kapı",
        },
      },
      clientNote: "Soğansız",
      paymentMethodText: { tr: "Kapıda Nakit", en: "Cash" },
      products: [
        {
          id: "line-1",
          product: "gp-1",
          chainProduct: "cp-1",
          name: { tr: "Burger", en: "Burger" },
          count: 2,
          price: 120,
          note: "İyi pişmiş",
          optionCategories: [
            {
              options: [
                { name: { tr: "Peynir" }, price: 15, count: 1 },
                {
                  name: { tr: "Menü içeceği" },
                  price: 0,
                  optionCategories: [
                    { options: [{ name: { tr: "Ayran" }, price: 5 }] },
                  ],
                },
              ],
            },
          ],
        },
      ],
      totalPrice: 260,
      totalDiscountedPrice: 210,
    };

    it("maps the GetirFood order schema", async () => {
      requestSpy.mockResolvedValue({ data: [raw] });
      const [o] = await adapter.pollNewOrders(cfg());
      expect(sent().url).toBe("/food-orders/periodic/unapproved");
      expect(o.platform).toBe(DeliveryPlatform.GETIR);
      expect(o.externalOrderId).toBe("GTR-500");
      expect(o.customerName).toBe("Ada Y.");
      expect(o.customerPhone).toBe("+905550000000");
      expect(o.customerAddress).toBe(
        "Atatürk Cd. 5, Apt 3, Kat 2, Daire 7, Kadıköy, İstanbul, Mavi kapı",
      );
      expect(o.notes).toBe(
        "Soğansız · Getir #AB12 · Restoran kuryesiyle teslim · Ödeme: Kapıda Nakit · Kapıyı çalmayın",
      );
      expect(o.totalAmount).toBe(260);
      expect(o.finalAmount).toBe(210);
      expect(o.discount).toBe(50);
      expect(o.createdAt).toEqual(new Date("2026-12-15T09:30:00.000Z"));
      expect(o.items).toEqual([
        {
          externalItemId: "gp-1",
          name: "Burger",
          quantity: 2,
          unitPrice: 120,
          notes: "İyi pişmiş",
          modifiers: [
            { name: "Peynir", price: 15, quantity: 1 },
            { name: "Menü içeceği", price: 0, quantity: 1 },
            { name: "Ayran", price: 5, quantity: 1 },
          ],
        },
      ]);
    });

    it("treats a missing discounted price as no discount", async () => {
      requestSpy.mockResolvedValue({
        data: [{ id: "x", totalPrice: 100, products: [] }],
      });
      const [o] = await adapter.pollNewOrders(cfg());
      expect(o.finalAmount).toBe(100);
      expect(o.discount).toBe(0);
      expect(o.customerAddress).toBeUndefined();
    });
  });
});
