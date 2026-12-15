import { ConfigService } from "@nestjs/config";
import { DeliveryPlatformConfig } from "@prisma/client";
import { DeliveryPlatform } from "../constants/platform.enum";
import {
  TrendyolAdapter,
  TRENDYOL_PROD_BASE_URL,
  TRENDYOL_SANDBOX_BASE_URL,
  toTrendyolUnsupplyReason,
} from "./trendyol.adapter";

/**
 * Locks TrendyolAdapter to the Uber Eats Trendyol Go — Yemek docs
 * (developers.tgoapps.com).
 */
describe("TrendyolAdapter (Trendyol Go Yemek)", () => {
  let adapter: TrendyolAdapter;
  let findFirst: jest.Mock;
  let requestSpy: jest.SpyInstance;

  const configService = {
    get: jest.fn().mockReturnValue(undefined),
  } as unknown as ConfigService;

  beforeEach(() => {
    findFirst = jest.fn().mockResolvedValue(null);
    adapter = new TrendyolAdapter(configService, {
      order: { findFirst },
    } as any);
    requestSpy = jest
      .spyOn(adapter as any, "request")
      .mockResolvedValue({ status: 200, data: {} } as any);
  });

  const cfg = (over: Partial<DeliveryPlatformConfig> = {}) =>
    ({
      tenantId: "t1",
      accessToken: "dG9rZW4=",
      remoteRestaurantId: "153",
      credentials: {
        supplierId: "107385",
        apiKey: "k",
        apiSecret: "s",
        executorEmail: "ops@example.com",
      },
      ...over,
    }) as unknown as DeliveryPlatformConfig;

  const sent = (i = 0) => requestSpy.mock.calls[i][0] as any;
  const pkgBase = "/integrator/order/meal/suppliers/107385/packages";

  it("targets the documented prod and stage hosts", () => {
    expect((adapter as any).baseURL).toBe(TRENDYOL_PROD_BASE_URL);
    expect((adapter as any).sandboxBaseURL).toBe(TRENDYOL_SANDBOX_BASE_URL);
  });

  it("builds the Basic token from API KEY : API SECRET KEY", async () => {
    const out = await adapter.authenticate(cfg());
    expect(out.token).toBe(Buffer.from("k:s").toString("base64"));
    await expect(
      adapter.authenticate(cfg({ credentials: {} as any })),
    ).rejects.toThrow(/supplierId/);
  });

  it("sends the required integrator headers", async () => {
    await adapter.markReady(cfg(), "pkg-1");
    expect(sent().headers).toEqual({
      Authorization: "Basic dG9rZW4=",
      "x-agentname": "HummyTummy",
      "x-executor-user": "ops@example.com",
      "User-Agent": "107385 - HummyTummy",
    });
  });

  describe("order lifecycle", () => {
    it("accepts with picked and a preparation time", async () => {
      await adapter.acceptOrder(cfg(), "pkg-1");
      expect(sent().method).toBe("PUT");
      expect(sent().url).toBe(`${pkgBase}/picked`);
      expect(sent().data).toEqual({ packageId: "pkg-1", preparationTime: 20 });
    });

    it("marks ready with invoiced", async () => {
      await adapter.markReady(cfg(), "pkg-1");
      expect(sent().url).toBe(`${pkgBase}/invoiced`);
      expect(sent().data).toEqual({ packageId: "pkg-1" });
    });

    it("cancels with unsupplied, every live item and a reason id", async () => {
      findFirst.mockResolvedValue({
        externalData: {
          deliveryType: "GO",
          lines: [
            {
              items: [
                { packageItemId: "i1", isCancelled: false },
                { packageItemId: "i2", isCancelled: true },
              ],
            },
            { items: [{ packageItemId: "i3" }] },
          ],
        },
      });
      await adapter.rejectOrder(cfg(), "pkg-1", "Malzeme tükendi");
      expect(sent().url).toBe(`${pkgBase}/unsupplied`);
      expect(sent().data).toEqual({
        packageId: "pkg-1",
        itemIdList: ["i1", "i3"],
        reasonId: 621,
      });
    });

    it("fetches the package from Trendyol when we have no copy", async () => {
      requestSpy.mockResolvedValueOnce({
        data: { lines: [{ items: [{ packageItemId: "i9" }] }] },
      });
      await adapter.cancelOrder(cfg(), "pkg-1");
      expect(sent(0).method).toBe("GET");
      expect(sent(0).url).toBe(`${pkgBase}/pkg-1`);
      expect(sent(1).data.itemIdList).toEqual(["i9"]);
      expect(sent(1).data.reasonId).toBe(623);
    });

    it("reports manual-shipped only for own-courier orders", async () => {
      findFirst.mockResolvedValue({
        externalData: { deliveryType: "GO", lines: [{}] },
      });
      await adapter.markPickedUp(cfg(), "pkg-1");
      expect(requestSpy).not.toHaveBeenCalled();

      findFirst.mockResolvedValue({
        externalData: { deliveryType: "STORE", lines: [{}] },
      });
      await adapter.markPickedUp(cfg(), "pkg-1");
      expect(sent().url).toBe(`${pkgBase}/pkg-1/manual-shipped`);
      expect(sent().data.actualDate).toBeLessThan(Date.now());
    });

    it("courier-only reasons are not used for platform-courier orders", () => {
      expect(toTrendyolUnsupplyReason("kurye yok", true)).toBe(624);
      expect(toTrendyolUnsupplyReason("kurye yok", false)).toBe(623);
      expect(toTrendyolUnsupplyReason("restoran kapalı", false)).toBe(622);
    });
  });

  describe("store and products", () => {
    it("sets product status ACTIVE/PASSIVE", async () => {
      await adapter.updateItemAvailability(cfg(), "29073", false);
      expect(sent().url).toBe(
        "/integrator/product/meal/suppliers/107385/stores/153/products/29073/status",
      );
      expect(sent().data).toEqual({ status: "PASSIVE" });
    });

    it("opens and closes the store", async () => {
      await adapter.openRestaurant(cfg());
      await adapter.closeRestaurant(cfg());
      expect(sent(0).url).toBe(
        "/integrator/store/meal/suppliers/107385/stores/153/status",
      );
      expect(sent(0).data).toEqual({ status: "OPEN" });
      expect(sent(1).data).toEqual({ status: "CLOSED" });
    });
  });

  describe("package mapping", () => {
    const pkg = {
      id: "425adca7",
      orderCode: "1E2",
      storePickupSelected: false,
      deliveryType: "GO",
      packageCreationDate: 1783520443716,
      totalPrice: 371.5,
      callCenterPhone: "0212 365 34 03",
      customer: { firstName: "Oms", lastName: "M" },
      payment: { paymentType: "PAY_WITH_CARD" },
      address: {
        address1: "Gündoğdu Koleji Yanı",
        floor: "2",
        district: "Kadıköy",
        city: "İstanbul",
        pinCode: "673985557",
      },
      customerNote: "Servis İstiyorum",
      lines: [
        {
          price: 91.0,
          unitSellingPrice: 91.0,
          items: [{ packageItemId: "1", isCancelled: false }],
          productId: 29073,
          name: "Penne Pollo Makarna Menü",
          modifierProducts: [
            { name: "Ayran (küçük)", price: 0, modifierProducts: [] },
            { name: "Patates Kızartması", price: 15, modifierProducts: [] },
            { name: "Sprite", price: 30.5, modifierProducts: [] },
          ],
          extraIngredients: [],
          removedIngredients: [{ name: "Soğan" }],
        },
        {
          price: 280.5,
          unitSellingPrice: 140.25,
          items: [{ packageItemId: "2" }, { packageItemId: "3" }],
          productId: 295710,
          name: "Kıymalı Pide",
          modifierProducts: [],
        },
      ],
    };

    it("polls Created packages for the store", async () => {
      requestSpy.mockResolvedValue({ data: { content: [pkg] } });
      const [o] = await adapter.pollNewOrders(cfg());
      expect(sent().url).toBe(pkgBase);
      expect(sent().params).toEqual({
        packageStatuses: "Created",
        size: 50,
        storeId: "153",
      });
      expect(o.platform).toBe(DeliveryPlatform.TRENDYOL);
      expect(o.externalOrderId).toBe("425adca7");
    });

    it("maps lines, modifiers, address and notes from the package model", () => {
      const o = adapter.parseWebhookOrder(pkg);
      expect(o.customerName).toBe("Oms M");
      expect(o.customerPhone).toBeUndefined();
      expect(o.customerAddress).toBe(
        "Gündoğdu Koleji Yanı, Kat 2, Kadıköy, İstanbul",
      );
      expect(o.notes).toBe(
        "Servis İstiyorum · Trendyol #1E2 · Müşteriye ulaşmak: 0212 365 34 03, kod 673985557",
      );
      expect(o.items[0]).toEqual({
        externalItemId: "29073",
        name: "Penne Pollo Makarna Menü",
        quantity: 1,
        unitPrice: 45.5,
        notes: "-Soğan",
        modifiers: [
          { name: "Ayran (küçük)", price: 0, quantity: 1 },
          { name: "Patates Kızartması", price: 15, quantity: 1 },
          { name: "Sprite", price: 30.5, quantity: 1 },
        ],
      });
      expect(o.items[1].quantity).toBe(2);
      expect(o.items[1].unitPrice).toBe(140.25);
      expect(o.finalAmount).toBe(371.5);
      expect(o.totalAmount).toBe(371.5);
      expect(o.discount).toBe(0);
      expect(o.createdAt).toEqual(new Date(1783520443716));
    });

    it("flags own-courier, cash on delivery and test packages", () => {
      const o = adapter.parseWebhookOrder({
        ...pkg,
        deliveryType: "STORE",
        testPackage: true,
        payment: {
          paymentType: "PAY_WITH_ON_DELIVERY",
          onDelivery: { paymentType: "CASH" },
        },
      });
      expect(o.notes).toContain("Restoran kuryesiyle teslim");
      expect(o.notes).toContain("Kapıda ödeme: CASH");
      expect(o.notes).toContain("TEST SİPARİŞİ");
    });
  });
});
