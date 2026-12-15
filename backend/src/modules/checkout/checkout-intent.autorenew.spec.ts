import { NotFoundException } from "@nestjs/common";
import {
  AUTO_RENEW_CONSENT_SOURCE,
  CheckoutIntentService,
  newCheckoutPaymentRef,
} from "./checkout-intent.service";
import { CartQuote } from "./checkout.types";

/**
 * PayTR Direkt API additions to CheckoutIntentService:
 *  - store-card hints forwarded to the payment page (annual items only);
 *  - createAutoRenewIntent: same pricing/persistence as a checkout, no
 *    consent capture, consentSource=auto_renew_stored, no gateway call.
 */
describe("CheckoutIntentService — Direkt API / auto-renew", () => {
  let prisma: any;
  let payments: any;
  let quoteSvc: any;
  let consent: any;
  let svc: CheckoutIntentService;

  const annualQuote = (over: Partial<CartQuote> = {}): CartQuote => ({
    lines: [
      {
        type: "addon",
        code: "license",
        name: "Bakım, Destek ve Güncelleme",
        qty: 1,
        unitCents: 499_000,
        subtotalCents: 499_000,
        cadence: "yearly",
        meta: {
          annualPriceCents: 1_200_000,
          periodStart: "2026-12-15T00:00:00.000Z",
          periodEnd: "2027-12-15T00:00:00.000Z",
        },
      },
    ],
    currency: "TRY",
    subtotalCents: 415_833,
    taxCents: 83_167,
    shippingCents: 0,
    totalCents: 499_000,
    warnings: [],
    isPureRecurring: true,
    couponCode: "KURUCU",
    renewalCents: 695_000,
    ...over,
  });

  beforeEach(() => {
    prisma = {
      checkoutIntent: { create: jest.fn().mockResolvedValue({}) },
      renewalCycle: {
        findFirst: jest.fn().mockResolvedValue({
          id: "rc-1",
          tenantId: "t-1",
          status: "open",
          anniversaryAt: new Date("2027-12-15T00:00:00Z"),
          cartJson: {
            items: [{ type: "addon", code: "license", qty: 1 }],
            couponCode: "KURUCU",
            couponRenewal: true,
          },
        }),
      },
    };
    payments = {
      createIntent: jest.fn().mockResolvedValue({
        clientAction: { iframeToken: "s", paymentLink: "https://x/pay/s" },
      }),
    };
    quoteSvc = { quote: jest.fn().mockResolvedValue(annualQuote()) };
    consent = { verifyAndRecord: jest.fn().mockResolvedValue(undefined) };
    svc = new CheckoutIntentService(
      prisma,
      quoteSvc,
      payments,
      { assertPurchasable: jest.fn().mockResolvedValue(undefined) } as any,
      { getAvailableStock: jest.fn().mockResolvedValue(999) } as any,
      { resolveReferralCode: jest.fn().mockResolvedValue(null) } as any,
      {
        paymentProviderFor: jest.fn().mockResolvedValue({ id: "paytr" }),
      } as any,
      { assertNotDemo: jest.fn().mockResolvedValue(undefined) } as any,
      consent,
    );
  });

  it("newCheckoutPaymentRef is PayTR-safe: CK + 32 hex, alphanumeric", () => {
    const ref = newCheckoutPaymentRef();
    expect(ref).toMatch(/^CK[0-9a-f]{32}$/);
    expect(ref.length).toBeLessThanOrEqual(64);
  });

  it("offers card storage for annual carts, with the renewal amount and charge date", async () => {
    await svc.createIntent({
      tenantId: "t-1",
      cart: { items: [{ type: "addon", code: "license", qty: 1 }] },
      buyer: { email: "a@b.com", name: "A", phone: "+905551112233" },
      buyerIp: "1.2.3.4",
    });
    const req = payments.createIntent.mock.calls[0][1];
    expect(req.metadata).toEqual({
      paytrPurpose: "checkout",
      offerStoreCard: true,
      // yearly: storing the card stays optional
      requireStoreCard: false,
      billingInterval: "annual",
      renewalCents: 695_000,
      // one day before the purchased period ends
      renewalChargeAt: "2027-12-14T00:00:00.000Z",
    });
    expect(
      prisma.checkoutIntent.create.mock.calls[0][0].data.consentSource,
    ).toBeNull();
  });

  it("monthly carts REQUIRE card storage, quote the monthly renewal and freeze the interval on the cart", async () => {
    quoteSvc.quote.mockResolvedValue(
      annualQuote({
        lines: [
          {
            type: "addon",
            code: "license",
            name: "Lisans",
            qty: 1,
            unitCents: 49_000,
            subtotalCents: 49_000,
            cadence: "monthly",
            meta: {
              annualPriceCents: 490_000,
              billingInterval: "monthly",
              cyclePriceCents: 49_000,
              periodStart: "2026-12-15T00:00:00.000Z",
              periodEnd: "2027-01-15T00:00:00.000Z",
            },
          },
        ],
        totalCents: 49_000,
        couponCode: undefined,
        renewalCents: 49_000,
        billingInterval: "monthly",
      }),
    );
    await svc.createIntent({
      tenantId: "t-1",
      cart: { items: [{ type: "addon", code: "license", qty: 1 }] },
      buyer: { email: "a@b.com", name: "A", phone: "+905551112233" },
      buyerIp: "1.2.3.4",
    });
    expect(payments.createIntent.mock.calls[0][1].metadata).toEqual({
      paytrPurpose: "checkout",
      offerStoreCard: true,
      requireStoreCard: true,
      billingInterval: "monthly",
      renewalCents: 49_000,
      renewalChargeAt: "2027-01-14T00:00:00.000Z",
    });
    // The interval the cart was priced in travels with the intent, so the
    // settlement re-quote reproduces it.
    expect(
      prisma.checkoutIntent.create.mock.calls[0][0].data.cartJson
        .billingInterval,
    ).toBe("monthly");
  });

  it("does not offer card storage for hardware-only / one-time carts", async () => {
    quoteSvc.quote.mockResolvedValue(
      annualQuote({
        lines: [
          {
            type: "hardware",
            code: "printer",
            name: "Yazıcı",
            qty: 1,
            unitCents: 300_000,
            subtotalCents: 300_000,
            cadence: "oneTime",
            meta: { productId: "p-1" },
          },
        ],
        totalCents: 305_000,
        renewalCents: 0,
      }),
    );
    await svc.createIntent({
      tenantId: "t-1",
      cart: { items: [{ type: "hardware", sku: "printer", qty: 1 }] },
      buyer: { email: "a@b.com", name: "A", phone: "+905551112233" },
      buyerIp: "1.2.3.4",
    });
    expect(payments.createIntent.mock.calls[0][1].metadata).toMatchObject({
      offerStoreCard: false,
      renewalCents: null,
      renewalChargeAt: null,
    });
  });

  it("a renewal payment is marked as such for the payment page", async () => {
    await svc.createIntent({
      tenantId: "t-1",
      cart: { items: [], renewalCycleId: "rc-1" },
      buyer: { email: "a@b.com", name: "A", phone: "+905551112233" },
      buyerIp: "1.2.3.4",
    });
    expect(payments.createIntent.mock.calls[0][1].metadata.paytrPurpose).toBe(
      "renewal",
    );
  });

  describe("createAutoRenewIntent", () => {
    it("prices the cycle's frozen cart as of the anniversary, persists with consentSource=auto_renew_stored, no consent capture, no gateway call", async () => {
      const out = await svc.createAutoRenewIntent({
        tenantId: "t-1",
        renewalCycleId: "rc-1",
      });
      expect(out.paymentRef).toMatch(/^CK[0-9a-f]{32}$/);
      expect(quoteSvc.quote).toHaveBeenCalledWith(
        expect.objectContaining({
          renewalCycleId: "rc-1",
          couponCode: "KURUCU",
          couponRenewal: true,
        }),
        "t-1",
        { now: new Date("2027-12-15T00:00:00Z") },
      );
      const data = prisma.checkoutIntent.create.mock.calls[0][0].data;
      expect(data).toMatchObject({
        tenantId: "t-1",
        paymentRef: out.paymentRef,
        renewalCycleId: "rc-1",
        consentSource: AUTO_RENEW_CONSENT_SOURCE,
        status: "pending",
        amountCents: 499_000,
      });
      expect(consent.verifyAndRecord).not.toHaveBeenCalled();
      expect(payments.createIntent).not.toHaveBeenCalled();
      expect(out.basket).toEqual([
        {
          name: "Bakım, Destek ve Güncelleme (yıllık)",
          priceCents: 499_000,
          qty: 1,
        },
      ]);
    });

    it("refuses a cycle that is no longer open", async () => {
      prisma.renewalCycle.findFirst.mockResolvedValue(null);
      await expect(
        svc.createAutoRenewIntent({ tenantId: "t-1", renewalCycleId: "rc-1" }),
      ).rejects.toThrow(NotFoundException);
      expect(prisma.checkoutIntent.create).not.toHaveBeenCalled();
    });
  });
});
