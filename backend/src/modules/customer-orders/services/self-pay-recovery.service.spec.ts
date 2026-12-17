import { Prisma } from "@prisma/client";
import * as Sentry from "@sentry/node";

// Sentry.captureException/captureMessage are non-configurable on the real
// module; mock the surface the recovery + webhook paths touch.
jest.mock("@sentry/node", () => ({
  captureException: jest.fn(),
  captureMessage: jest.fn(),
}));

import {
  mockPrismaClient,
  MockPrismaClient,
} from "../../../common/test/prisma-mock.service";
import { SelfPayWebhookService } from "./self-pay-webhook.service";
import { SelfPayRecoveryService } from "./self-pay-recovery.service";

/**
 * Spec for the sweep-3 finding #4 fix: QR self-pay PayTR inquiry-recovery.
 *
 * Covers the two halves of the fix:
 *   (A) SelfPayWebhookService.handleWebhookSuccess re-settles an
 *       EXPIRED-but-actually-PAID intent (late/lost callback) instead of
 *       dropping it, and is idempotent against a concurrent webhook retry.
 *   (B) SelfPayRecoveryService (hourly cron) inquires PayTR for terminal
 *       rows and replays settlement on success.
 */
describe("self-pay inquiry-recovery (sweep-3 #4)", () => {
  const TENANT_ID = "tenant-1";
  const SESSION_ID = "session-1";

  let prisma: MockPrismaClient;
  let paymentsService: { payByItems: jest.Mock };

  /** $transaction(fn) runs its callback against the same mock inline. */
  function wireTransaction() {
    (prisma.$transaction as unknown as jest.Mock).mockImplementation(
      async (fn: any) => {
        if (typeof fn === "function") return fn(prisma);
        return Promise.all(fn);
      },
    );
    (prisma.$queryRaw as unknown as jest.Mock).mockResolvedValue([
      { id: "order-A" },
    ]);
  }

  beforeEach(() => {
    jest.clearAllMocks();
    prisma = mockPrismaClient();
    paymentsService = {
      payByItems: jest.fn().mockResolvedValue({ id: "pay-1" }),
    };
  });

  // ────────────────────────────────────────────────────────────────
  // (A) webhook re-settles an EXPIRED-but-PAID intent
  // ────────────────────────────────────────────────────────────────
  describe("handleWebhookSuccess — recovery replay", () => {
    function makeWebhook() {
      return new SelfPayWebhookService(prisma as any, paymentsService as any);
    }

    function expiredIntent(overrides: Record<string, unknown> = {}) {
      return {
        id: "intent-1",
        merchantOid: "SPx",
        status: "EXPIRED",
        failureReason: "TTL expired (sweeper)",
        tenantId: TENANT_ID,
        sessionId: SESSION_ID,
        customerPhone: "+905551112233",
        amount: new Prisma.Decimal("25.00"),
        itemsByOrder: [
          { orderId: "order-A", items: [{ orderItemId: "oi-1", quantity: 1 }] },
        ],
        ...overrides,
      };
    }

    it("re-opens an EXPIRED intent PayTR confirmed paid, settles it, flips to SUCCEEDED, and alerts the near-miss", async () => {
      wireTransaction();
      const svc = makeWebhook();
      (prisma.pendingSelfPayment.findUnique as any).mockResolvedValue(
        expiredIntent(),
      );
      // reopen EXPIRED→PENDING succeeds (1 row), success-write succeeds.
      (prisma.pendingSelfPayment.updateMany as any).mockResolvedValue({
        count: 1,
      });
      // pre-validate: item exists, qty 1, nothing paid.
      (prisma.orderItem.findMany as any).mockResolvedValue([
        { id: "oi-1", quantity: 1, orderItemPayments: [] },
      ]);
      // booked-sum reconciliation read.
      (prisma.payment.aggregate as any).mockResolvedValue({
        _sum: { amount: new Prisma.Decimal("25.00") },
      });

      await svc.handleWebhookSuccess("SPx", "card");

      // Money was actually booked (NOT dropped).
      expect(paymentsService.payByItems).toHaveBeenCalledTimes(1);
      const [orderId, body] = paymentsService.payByItems.mock.calls[0];
      expect(orderId).toBe("order-A");
      // Idempotency key still per-order so the late webhook can't double-book.
      expect(body.idempotencyKey).toBe("selfpay:SPx:order-A");

      // The reopen write targets only still-terminal rows.
      const reopenWrite = (
        prisma.pendingSelfPayment.updateMany as any
      ).mock.calls.find((c: any[]) => c[0].data.status === "PENDING");
      expect(reopenWrite[0].where).toEqual({
        id: "intent-1",
        status: { in: ["EXPIRED", "FAILED"] },
      });

      // Then promoted to SUCCEEDED via the compound-WHERE success write.
      const successWrite = (
        prisma.pendingSelfPayment.updateMany as any
      ).mock.calls.find((c: any[]) => c[0].data.status === "SUCCEEDED");
      expect(successWrite[0].where).toEqual({
        id: "intent-1",
        status: { in: ["PENDING", "PARTIALLY_SETTLED"] },
      });

      // Near-miss surfaced for ops.
      expect(Sentry.captureMessage).toHaveBeenCalledWith(
        "SELF_PAY_RECOVERED_ON_WEBHOOK",
        expect.objectContaining({
          tags: expect.objectContaining({
            event: "SELF_PAY_RECOVERED_ON_WEBHOOK",
          }),
        }),
      );
    });

    it("does NOT double-settle when the webhook ALSO lands after recovery already reopened+settled (reopen race loses)", async () => {
      const svc = makeWebhook();
      (prisma.pendingSelfPayment.findUnique as any).mockResolvedValue(
        expiredIntent(),
      );
      // The reopen race is lost: another caller already reopened + settled,
      // so the compound-WHERE reopen matches 0 rows.
      (prisma.pendingSelfPayment.updateMany as any).mockResolvedValue({
        count: 0,
      });

      await svc.handleWebhookSuccess("SPx", "card");

      // We bailed before settling — no double charge.
      expect(paymentsService.payByItems).not.toHaveBeenCalled();
      // Only the (failed) reopen attempt happened; no SUCCEEDED/FAILED write.
      const nonReopenWrites = (
        prisma.pendingSelfPayment.updateMany as any
      ).mock.calls.filter((c: any[]) => c[0].data.status !== "PENDING");
      expect(nonReopenWrites).toHaveLength(0);
    });

    it("still short-circuits a truly terminal SUCCEEDED intent (PayTR retry no-op)", async () => {
      const svc = makeWebhook();
      (prisma.pendingSelfPayment.findUnique as any).mockResolvedValue(
        expiredIntent({ status: "SUCCEEDED", failureReason: null }),
      );

      await svc.handleWebhookSuccess("SPx", "card");

      expect(paymentsService.payByItems).not.toHaveBeenCalled();
      expect(prisma.pendingSelfPayment.updateMany).not.toHaveBeenCalled();
      expect(Sentry.captureMessage).not.toHaveBeenCalled();
    });
  });

  // ────────────────────────────────────────────────────────────────
  // (B) recovery cron
  // ────────────────────────────────────────────────────────────────
  describe("SelfPayRecoveryService — hourly cron", () => {
    let paytr: { inquiryStatus: jest.Mock };
    let webhook: { handleWebhookSuccess: jest.Mock };
    // Task 10 — CountryCapabilityResolver gate, checked per-row before the
    // adapter is touched. Defaults every tenant to "paytr" (matching this
    // file's TR-only fixtures); the UZ test below overrides per-tenantId.
    let countryCapability: { paymentProviderFor: jest.Mock };
    let svc: SelfPayRecoveryService;
    const RESTAURANT_OVERRIDE = {
      merchantId: "999",
      merchantKey: "k",
      merchantSalt: "s",
      testMode: "0",
      integration: "iframe",
    };
    let merchantGateway: { load: jest.Mock; toPaytrOverride: jest.Mock };
    let iyzico: { retrieveCheckout: jest.Mock };

    beforeEach(() => {
      // Advisory lock acquired (v2: xact lock inside a $transaction).
      (prisma.$queryRawUnsafe as unknown as jest.Mock).mockResolvedValue([
        { locked: true },
      ]);
      (prisma.$transaction as unknown as jest.Mock).mockImplementation(
        async (cb: any) =>
          typeof cb === "function" ? cb(prisma) : Promise.all(cb),
      );

      paytr = { inquiryStatus: jest.fn() };
      webhook = {
        handleWebhookSuccess: jest.fn().mockResolvedValue(undefined),
      };
      countryCapability = {
        paymentProviderFor: jest.fn().mockResolvedValue({ id: "paytr" }),
      };
      merchantGateway = {
        load: jest.fn().mockResolvedValue({ provider: "paytr" }),
        toPaytrOverride: jest.fn().mockReturnValue(RESTAURANT_OVERRIDE),
      };
      iyzico = { retrieveCheckout: jest.fn() };
      svc = new SelfPayRecoveryService(
        prisma as any,
        paytr as any,
        webhook as any,
        countryCapability as any,
        merchantGateway as any,
        iyzico as any,
      );
    });

    it("inquires the RESTAURANT's own PayTR store for a restaurant-account row", async () => {
      (prisma.pendingSelfPayment.findMany as any).mockResolvedValue([
        {
          id: "intent-9",
          merchantOid: "SPr",
          tenantId: TENANT_ID,
          gateway: "paytr",
          paytrToken: "t",
        },
      ]);
      paytr.inquiryStatus.mockResolvedValue({
        status: "success",
        paymentType: "card",
        raw: {},
      });
      await svc.recoverStuckIntents();
      expect(paytr.inquiryStatus).toHaveBeenCalledWith(
        "SPr",
        RESTAURANT_OVERRIDE,
      );
      expect(webhook.handleWebhookSuccess).toHaveBeenCalledWith("SPr", "card");
    });

    it("asks iyzico (restaurant keys, stored token) for an iyzico row", async () => {
      merchantGateway.load.mockResolvedValue({
        provider: "iyzico",
        apiKey: "a",
        secretKey: "s",
        sandbox: false,
      });
      iyzico.retrieveCheckout.mockResolvedValue({
        status: "success",
        basketId: "SPi",
        raw: {},
      });
      (prisma.pendingSelfPayment.findMany as any).mockResolvedValue([
        {
          id: "intent-8",
          merchantOid: "SPi",
          tenantId: TENANT_ID,
          gateway: "iyzico",
          paytrToken: "iyz-tok",
        },
      ]);
      await svc.recoverStuckIntents();
      expect(paytr.inquiryStatus).not.toHaveBeenCalled();
      expect(iyzico.retrieveCheckout).toHaveBeenCalledWith(
        expect.objectContaining({ provider: "iyzico" }),
        "iyz-tok",
        "SPi",
      );
      expect(webhook.handleWebhookSuccess).toHaveBeenCalledWith("SPi", "card");
    });

    it("inquires PayTR for an EXPIRED row and replays settlement on success", async () => {
      (prisma.pendingSelfPayment.findMany as any).mockResolvedValue([
        { id: "intent-1", merchantOid: "SPx", tenantId: TENANT_ID },
      ]);
      paytr.inquiryStatus.mockResolvedValue({
        status: "success",
        paymentType: "card",
        raw: {},
      });

      await svc.recoverStuckIntents();

      expect(paytr.inquiryStatus).toHaveBeenCalledWith("SPx");
      expect(webhook.handleWebhookSuccess).toHaveBeenCalledWith("SPx", "card");
      expect(Sentry.captureMessage).toHaveBeenCalledWith(
        "SELF_PAY_INQUIRY_PAID_BUT_EXPIRED",
        expect.objectContaining({
          tags: expect.objectContaining({
            event: "SELF_PAY_INQUIRY_PAID_BUT_EXPIRED",
          }),
        }),
      );
    });

    it("pins a row to FAILED when PayTR confirms it was never charged", async () => {
      (prisma.pendingSelfPayment.findMany as any).mockResolvedValue([
        { id: "intent-1", merchantOid: "SPx", tenantId: TENANT_ID },
      ]);
      paytr.inquiryStatus.mockResolvedValue({ status: "failed", raw: {} });
      (prisma.pendingSelfPayment.updateMany as any).mockResolvedValue({
        count: 1,
      });

      await svc.recoverStuckIntents();

      expect(webhook.handleWebhookSuccess).not.toHaveBeenCalled();
      const failWrite = (prisma.pendingSelfPayment.updateMany as any).mock
        .calls[0];
      expect(failWrite[0].data.status).toBe("FAILED");
      expect(failWrite[0].data.failureReason).toBe("inquiry_confirmed_unpaid");
      expect(failWrite[0].where.status).toEqual({ in: ["PENDING", "EXPIRED"] });
    });

    it("leaves a row alone on pending/unknown inquiry", async () => {
      (prisma.pendingSelfPayment.findMany as any).mockResolvedValue([
        { id: "intent-1", merchantOid: "SPx", tenantId: TENANT_ID },
      ]);
      paytr.inquiryStatus.mockResolvedValue({ status: "unknown", raw: {} });

      await svc.recoverStuckIntents();

      expect(webhook.handleWebhookSuccess).not.toHaveBeenCalled();
      expect(prisma.pendingSelfPayment.updateMany).not.toHaveBeenCalled();
    });

    it("isolates per-row failure: a throw on row #1 does not abort row #2", async () => {
      (prisma.pendingSelfPayment.findMany as any).mockResolvedValue([
        { id: "intent-1", merchantOid: "SPa", tenantId: TENANT_ID },
        { id: "intent-2", merchantOid: "SPb", tenantId: TENANT_ID },
      ]);
      paytr.inquiryStatus
        .mockRejectedValueOnce(new Error("paytr 500"))
        .mockResolvedValueOnce({
          status: "success",
          paymentType: "card",
          raw: {},
        });

      await svc.recoverStuckIntents();

      // Row #2 still got recovered despite row #1 throwing.
      expect(webhook.handleWebhookSuccess).toHaveBeenCalledWith("SPb", "card");
    });

    it("no-ops cleanly when there are no candidates", async () => {
      (prisma.pendingSelfPayment.findMany as any).mockResolvedValue([]);

      await svc.recoverStuckIntents();

      expect(paytr.inquiryStatus).not.toHaveBeenCalled();
    });

    it("skips entirely when the advisory lock is held by another replica", async () => {
      (prisma.$queryRawUnsafe as unknown as jest.Mock).mockResolvedValue([
        { locked: false },
      ]);

      await svc.recoverStuckIntents();

      expect(prisma.pendingSelfPayment.findMany).not.toHaveBeenCalled();
    });

    // Task 10 — a row belonging to a tenant whose country has no payment
    // provider must never reach PayTR's inquiry API, even inside the
    // per-row isolation loop. Per-row isolation means this doesn't abort
    // the batch — it's treated exactly like any other per-row failure.
    it("never inquires PayTR for a row whose tenant resolves to no payment provider (UZ-like)", async () => {
      const UZ_TENANT_ID = "tenant-uz";
      (prisma.pendingSelfPayment.findMany as any).mockResolvedValue([
        { id: "intent-uz", merchantOid: "SPuz", tenantId: UZ_TENANT_ID },
        { id: "intent-tr", merchantOid: "SPtr", tenantId: TENANT_ID },
      ]);
      countryCapability.paymentProviderFor.mockImplementation(
        (tenantId: string) =>
          tenantId === UZ_TENANT_ID
            ? Promise.reject(
                new Error(
                  "No payment provider configured for UZ — the country " +
                    "profile lists none yet.",
                ),
              )
            : Promise.resolve({ id: "paytr" }),
      );
      paytr.inquiryStatus.mockResolvedValue({
        status: "success",
        paymentType: "card",
        raw: {},
      });

      await svc.recoverStuckIntents();

      // The UZ row's oid never reached PayTR...
      expect(paytr.inquiryStatus).not.toHaveBeenCalledWith("SPuz");
      // ...but the TR row in the same batch still did (per-row isolation —
      // the UZ refusal didn't abort the rest of the batch).
      expect(paytr.inquiryStatus).toHaveBeenCalledWith("SPtr");
      expect(webhook.handleWebhookSuccess).toHaveBeenCalledWith("SPtr", "card");
      expect(webhook.handleWebhookSuccess).not.toHaveBeenCalledWith(
        "SPuz",
        expect.anything(),
      );
    });
  });
});
