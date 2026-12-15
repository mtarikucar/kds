import {
  AUTO_CHARGE_MAX_ATTEMPTS,
  RenewalAutoChargeService,
  toPaytrBasket,
} from "./renewal-auto-charge.service";
import { AUTO_RENEW_CONSENT_SOURCE } from "../checkout/checkout-intent.service";

/**
 * Automatic renewal from the stored card. The properties that matter:
 * never charge twice, never charge without auto-renew + a card, settle on a
 * synchronous success, retry on failure (4 attempts, one per day, inside
 * grace) with the right emails, and leave wait_callback/unknown to the
 * notification.
 */
const NOW = new Date("2027-12-14T04:00:00Z"); // 07:00 Istanbul, T-1

function cycle(over: Record<string, unknown> = {}) {
  return {
    id: "rc-1",
    tenantId: "t-1",
    anniversaryAt: new Date("2027-12-15T00:00:00Z"),
    graceEndsAt: new Date("2027-12-22T00:00:00Z"),
    totalCents: 695_000,
    currency: "TRY",
    autoChargeAttempts: 0,
    ...over,
  };
}

describe("RenewalAutoChargeService", () => {
  let prisma: any;
  let intents: { createAutoRenewIntent: jest.Mock };
  let settlement: { handleSuccess: jest.Mock; handleFailure: jest.Mock };
  let paytr: { chargeStoredCard: jest.Mock; inquiryStatus: jest.Mock };
  let billing: { chargeableCard: jest.Mock };
  let notifications: {
    sendAutoRenewFailed: jest.Mock;
    sendAutoRenewSucceeded: jest.Mock;
  };
  let svc: RenewalAutoChargeService;

  beforeEach(() => {
    prisma = {
      renewalCycle: {
        findMany: jest.fn().mockResolvedValue([]),
        findUnique: jest.fn().mockResolvedValue({ ...cycle(), status: "paid" }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        update: jest.fn().mockResolvedValue({}),
      },
      tenantBillingProfile: {
        findUnique: jest
          .fn()
          .mockResolvedValue({ autoRenew: true, cardLast4: "4242" }),
      },
      checkoutIntent: {
        findMany: jest.fn().mockResolvedValue([]),
        findUnique: jest.fn().mockResolvedValue(null),
      },
      tenant: {
        findUnique: jest
          .fn()
          .mockResolvedValue({ name: "Kadıköy Restoran", reportEmails: [] }),
      },
      user: {
        findMany: jest
          .fn()
          .mockResolvedValue([
            { email: "owner@example.com" },
            { email: "partner@example.com" },
          ]),
        findFirst: jest.fn().mockResolvedValue({
          email: "owner@example.com",
          firstName: "Ayşe",
          lastName: "Yılmaz",
          phone: "+905551112233",
        }),
      },
    };
    intents = {
      createAutoRenewIntent: jest.fn().mockResolvedValue({
        paymentRef: "CK0193auto",
        quote: { totalCents: 695_000 },
        basket: [{ name: "Lisans (yıllık)", priceCents: 695_000, qty: 1 }],
        cart: {},
        providerId: "paytr",
      }),
    };
    settlement = {
      handleSuccess: jest.fn().mockResolvedValue(undefined),
      handleFailure: jest.fn().mockResolvedValue(undefined),
    };
    paytr = {
      chargeStoredCard: jest.fn().mockResolvedValue({ status: "success" }),
      inquiryStatus: jest.fn().mockResolvedValue({ status: "unknown" }),
    };
    billing = {
      chargeableCard: jest.fn().mockResolvedValue({
        utoken: "UT",
        ctoken: "CT",
        cardIp: "85.105.1.2",
        requireCvv: false,
      }),
    };
    notifications = {
      sendAutoRenewFailed: jest.fn().mockResolvedValue(true),
      sendAutoRenewSucceeded: jest.fn().mockResolvedValue(true),
    };
    svc = new RenewalAutoChargeService(
      prisma,
      intents as any,
      settlement as any,
      paytr as any,
      billing as any,
      notifications as any,
      {
        get: (k: string) =>
          k === "FRONTEND_URL" ? "https://hummytummy.com" : undefined,
      } as any,
    );
  });

  it("selects open cycles due within a day, inside grace, with attempts left and due now", async () => {
    await svc.run(NOW);
    const where = prisma.renewalCycle.findMany.mock.calls.at(-1)[0].where;
    expect(where).toEqual({
      status: "open",
      anniversaryAt: { lte: new Date(NOW.getTime() + 86_400_000) },
      graceEndsAt: { gt: NOW },
      autoChargeAttempts: { lt: AUTO_CHARGE_MAX_ATTEMPTS },
      OR: [{ nextAutoChargeAt: null }, { nextAutoChargeAt: { lte: NOW } }],
    });
  });

  it("success: claims the attempt, charges the frozen amount from the stored card, settles and sends the receipt", async () => {
    const out = await svc.processCycle(cycle(), NOW);
    expect(out).toBe("charged");
    // claim
    expect(prisma.renewalCycle.updateMany.mock.calls[0][0]).toMatchObject({
      where: { id: "rc-1", status: "open", autoChargeAttempts: 0 },
      data: { autoChargeAttempts: { increment: 1 }, lastAutoChargeAt: NOW },
    });
    expect(intents.createAutoRenewIntent).toHaveBeenCalledWith({
      tenantId: "t-1",
      renewalCycleId: "rc-1",
    });
    expect(paytr.chargeStoredCard).toHaveBeenCalledWith(
      expect.objectContaining({
        merchantOid: "CK0193auto",
        amountCents: 695_000,
        utoken: "UT",
        ctoken: "CT",
        userIp: "85.105.1.2",
        email: "owner@example.com",
        userName: "Ayşe Yılmaz",
        basket: [["Lisans (yıllık)", "6950.00", 1]],
      }),
    );
    expect(settlement.handleSuccess).toHaveBeenCalledWith("CK0193auto", "card");
    expect(notifications.sendAutoRenewSucceeded).toHaveBeenCalledTimes(2);
    expect(notifications.sendAutoRenewFailed).not.toHaveBeenCalled();
  });

  it("receipt goes out once even if success is processed twice", async () => {
    prisma.renewalCycle.updateMany
      .mockResolvedValueOnce({ count: 1 }) // claim
      .mockResolvedValueOnce({ count: 1 }) // receipt claim
      .mockResolvedValueOnce({ count: 0 }); // second receipt claim
    await svc.processCycle(cycle(), NOW);
    await (svc as any).sendReceipt("rc-1");
    expect(notifications.sendAutoRenewSucceeded).toHaveBeenCalledTimes(2); // 2 admins, once
  });

  it("failure: marks the intent failed, records the error, emails admins + billing inbox with tomorrow's retry", async () => {
    paytr.chargeStoredCard.mockResolvedValue({
      status: "failed",
      reason: "Yetersiz bakiye",
    });
    const out = await svc.processCycle(cycle(), NOW);
    expect(out).toBe("failed");
    expect(settlement.handleFailure).toHaveBeenCalledWith(
      "CK0193auto",
      "auto-renew: Yetersiz bakiye",
    );
    expect(prisma.renewalCycle.update).toHaveBeenCalledWith({
      where: { id: "rc-1" },
      data: { lastAutoChargeError: "Yetersiz bakiye" },
    });
    const recipients = notifications.sendAutoRenewFailed.mock.calls.map(
      (c) => c[0],
    );
    expect(recipients).toEqual([
      "owner@example.com",
      "partner@example.com",
      "contact@hummytummy.com",
    ]);
    const args = notifications.sendAutoRenewFailed.mock.calls[0][1];
    expect(args).toMatchObject({
      attempt: 1,
      maxAttempts: 4,
      reason: "Yetersiz bakiye",
      renewalCycleId: "rc-1",
      cardLast4: "4242",
    });
    expect(args.nextAttemptAt).toEqual(new Date(NOW.getTime() + 86_400_000));
  });

  it("final (4th) failure: no retry date — the email says pay manually", async () => {
    paytr.chargeStoredCard.mockResolvedValue({ status: "failed", reason: "x" });
    await svc.processCycle(cycle({ autoChargeAttempts: 3 }), NOW);
    const args = notifications.sendAutoRenewFailed.mock.calls[0][1];
    expect(args.attempt).toBe(4);
    expect(args.nextAttemptAt).toBeNull();
  });

  it("no retry past the grace window even with attempts left", async () => {
    paytr.chargeStoredCard.mockResolvedValue({ status: "failed", reason: "x" });
    await svc.processCycle(
      cycle({ graceEndsAt: new Date(NOW.getTime() + 3_600_000) }),
      NOW,
    );
    expect(
      notifications.sendAutoRenewFailed.mock.calls[0][1].nextAttemptAt,
    ).toBeNull();
  });

  it("wait_callback: leaves the intent pending for the notification, no emails", async () => {
    paytr.chargeStoredCard.mockResolvedValue({ status: "wait_callback" });
    const out = await svc.processCycle(cycle(), NOW);
    expect(out).toBe("pending");
    expect(settlement.handleSuccess).not.toHaveBeenCalled();
    expect(settlement.handleFailure).not.toHaveBeenCalled();
    expect(notifications.sendAutoRenewFailed).not.toHaveBeenCalled();
  });

  it("unknown outcome (network error) is treated like wait_callback, never as a failure", async () => {
    paytr.chargeStoredCard.mockResolvedValue({
      status: "unknown",
      reason: "paytr_unreachable",
    });
    await expect(svc.processCycle(cycle(), NOW)).resolves.toBe("pending");
    expect(settlement.handleFailure).not.toHaveBeenCalled();
  });

  describe("no double charge", () => {
    it("another runner won the claim → skip", async () => {
      prisma.renewalCycle.updateMany.mockResolvedValueOnce({ count: 0 });
      await expect(svc.processCycle(cycle(), NOW)).resolves.toBe("skipped");
      expect(intents.createAutoRenewIntent).not.toHaveBeenCalled();
      expect(paytr.chargeStoredCard).not.toHaveBeenCalled();
    });

    it.each(["succeeded", "provisioned"])(
      "an intent for the cycle is %s → skip",
      async (status) => {
        prisma.checkoutIntent.findMany.mockResolvedValue([
          {
            paymentRef: "CKx",
            status,
            createdAt: new Date(0),
            consentSource: null,
          },
        ]);
        await expect(svc.processCycle(cycle(), NOW)).resolves.toBe("skipped");
        expect(paytr.chargeStoredCard).not.toHaveBeenCalled();
        expect(prisma.renewalCycle.updateMany).not.toHaveBeenCalled();
      },
    );

    it("a pending intent younger than 2 h (buyer paying by hand right now) → skip", async () => {
      prisma.checkoutIntent.findMany.mockResolvedValue([
        {
          paymentRef: "CKmanual",
          status: "pending",
          createdAt: new Date(NOW.getTime() - 30 * 60_000),
          consentSource: null,
        },
      ]);
      await expect(svc.processCycle(cycle(), NOW)).resolves.toBe("skipped");
      expect(paytr.chargeStoredCard).not.toHaveBeenCalled();
    });

    it("an older pending AUTO charge with unknown outcome → inquiry; still unknown → skip", async () => {
      prisma.checkoutIntent.findMany.mockResolvedValue([
        {
          paymentRef: "CKauto0",
          status: "pending",
          createdAt: new Date(NOW.getTime() - 24 * 3_600_000),
          consentSource: AUTO_RENEW_CONSENT_SOURCE,
        },
      ]);
      await expect(svc.processCycle(cycle(), NOW)).resolves.toBe("skipped");
      expect(paytr.inquiryStatus).toHaveBeenCalledWith("CKauto0");
      expect(paytr.chargeStoredCard).not.toHaveBeenCalled();
    });

    it("…inquiry says success → settle it, do not charge again", async () => {
      prisma.checkoutIntent.findMany.mockResolvedValue([
        {
          paymentRef: "CKauto0",
          status: "pending",
          createdAt: new Date(NOW.getTime() - 24 * 3_600_000),
          consentSource: AUTO_RENEW_CONSENT_SOURCE,
        },
      ]);
      paytr.inquiryStatus.mockResolvedValue({ status: "success" });
      await expect(svc.processCycle(cycle(), NOW)).resolves.toBe("charged");
      expect(settlement.handleSuccess).toHaveBeenCalledWith("CKauto0", "card");
      expect(paytr.chargeStoredCard).not.toHaveBeenCalled();
    });

    it("…inquiry says failed → mark it failed and try again now", async () => {
      prisma.checkoutIntent.findMany.mockResolvedValue([
        {
          paymentRef: "CKauto0",
          status: "pending",
          createdAt: new Date(NOW.getTime() - 24 * 3_600_000),
          consentSource: AUTO_RENEW_CONSENT_SOURCE,
        },
      ]);
      paytr.inquiryStatus.mockResolvedValue({
        status: "failed",
        failedReasonMsg: "declined",
      });
      await expect(svc.processCycle(cycle(), NOW)).resolves.toBe("charged");
      expect(settlement.handleFailure).toHaveBeenCalledWith(
        "CKauto0",
        "declined",
      );
      expect(paytr.chargeStoredCard).toHaveBeenCalledTimes(1);
    });
  });

  describe("skips", () => {
    it("auto-renew off", async () => {
      prisma.tenantBillingProfile.findUnique.mockResolvedValue({
        autoRenew: false,
      });
      await expect(svc.processCycle(cycle(), NOW)).resolves.toBe("skipped");
      expect(prisma.renewalCycle.updateMany).not.toHaveBeenCalled();
    });

    it("no profile", async () => {
      prisma.tenantBillingProfile.findUnique.mockResolvedValue(null);
      await expect(svc.processCycle(cycle(), NOW)).resolves.toBe("skipped");
    });

    it("no stored card", async () => {
      billing.chargeableCard.mockResolvedValue(null);
      await expect(svc.processCycle(cycle(), NOW)).resolves.toBe("skipped");
      expect(paytr.chargeStoredCard).not.toHaveBeenCalled();
    });
  });

  it("a card that needs the CVV every time cannot be charged: counted as a failed attempt with a clear reason", async () => {
    billing.chargeableCard.mockResolvedValue({
      utoken: "UT",
      ctoken: "CT",
      cardIp: "1.2.3.4",
      requireCvv: true,
    });
    await expect(svc.processCycle(cycle(), NOW)).resolves.toBe("failed");
    expect(paytr.chargeStoredCard).not.toHaveBeenCalled();
    expect(notifications.sendAutoRenewFailed.mock.calls[0][1].reason).toMatch(
      /CVV/,
    );
  });

  it("an intent-creation error is ours, not the card's: only the billing inbox hears about it", async () => {
    intents.createAutoRenewIntent.mockRejectedValue(new Error("catalog broke"));
    await expect(svc.processCycle(cycle(), NOW)).resolves.toBe("failed");
    expect(paytr.chargeStoredCard).not.toHaveBeenCalled();
    expect(
      notifications.sendAutoRenewFailed.mock.calls.map((c) => c[0]),
    ).toEqual(["contact@hummytummy.com"]);
  });

  it("run(): one tenant crashing does not stop the others", async () => {
    prisma.renewalCycle.findMany
      .mockResolvedValueOnce([]) // pending receipts
      .mockResolvedValueOnce([
        cycle({ id: "rc-a", tenantId: "t-a" }),
        cycle({ id: "rc-b" }),
      ]);
    billing.chargeableCard
      .mockRejectedValueOnce(new Error("decrypt failed"))
      .mockResolvedValueOnce({
        utoken: "UT",
        ctoken: "CT",
        cardIp: "1.2.3.4",
        requireCvv: false,
      });
    const tally = await svc.run(NOW);
    expect(tally).toMatchObject({ skipped: 1, charged: 1 });
  });

  it("run(): sends the receipt for an auto charge that settled through a later notification", async () => {
    prisma.renewalCycle.findMany
      .mockResolvedValueOnce([{ id: "rc-1", paymentRef: "CKlater" }])
      .mockResolvedValueOnce([]);
    prisma.checkoutIntent.findUnique.mockResolvedValue({
      consentSource: AUTO_RENEW_CONSENT_SOURCE,
    });
    await svc.run(NOW);
    expect(notifications.sendAutoRenewSucceeded).toHaveBeenCalled();
  });

  it("toPaytrBasket formats kuruş as major units", () => {
    expect(toPaytrBasket([{ name: "A", priceCents: 12_345, qty: 1 }])).toEqual([
      ["A", "123.45", 1],
    ]);
  });
  describe("monthly cycles", () => {
    // A monthly cycle: the 15 Jan boundary, 490 TL, the same 7-day grace.
    const monthly = (over: Record<string, unknown> = {}) =>
      cycle({
        anniversaryAt: new Date("2028-01-15T00:00:00Z"),
        graceEndsAt: new Date("2028-01-22T00:00:00Z"),
        totalCents: 49_000,
        billingInterval: "monthly",
        ...over,
      });
    const T_MINUS_1 = new Date("2028-01-14T04:00:00Z");

    it("charges the frozen monthly amount the day before, and the receipt says monthly", async () => {
      intents.createAutoRenewIntent.mockResolvedValue({
        paymentRef: "CK0193month",
        quote: { totalCents: 49_000 },
        basket: [{ name: "Lisans (aylık)", priceCents: 49_000, qty: 1 }],
        cart: {},
        providerId: "paytr",
      });
      prisma.renewalCycle.findUnique.mockResolvedValue({
        ...monthly(),
        status: "paid",
      });
      const out = await svc.processCycle(monthly(), T_MINUS_1);
      expect(out).toBe("charged");
      expect(paytr.chargeStoredCard.mock.calls[0][0]).toMatchObject({
        merchantOid: "CK0193month",
        amountCents: 49_000,
      });
      expect(notifications.sendAutoRenewSucceeded).toHaveBeenCalledWith(
        "owner@example.com",
        expect.objectContaining({
          totalCents: 49_000,
          billingInterval: "monthly",
        }),
      );
    });

    it("a declined monthly charge is retried within grace and the email says monthly", async () => {
      paytr.chargeStoredCard.mockResolvedValue({
        status: "failed",
        reason: "Yetersiz bakiye",
      });
      const out = await svc.processCycle(monthly(), T_MINUS_1);
      expect(out).toBe("failed");
      const args = notifications.sendAutoRenewFailed.mock.calls[0][1];
      expect(args).toMatchObject({
        attempt: 1,
        maxAttempts: AUTO_CHARGE_MAX_ATTEMPTS,
        billingInterval: "monthly",
      });
      expect(args.nextAttemptAt).toEqual(
        new Date(T_MINUS_1.getTime() + 86_400_000),
      );
    });

    it("never charges a monthly cycle twice: a paid intent blocks it", async () => {
      prisma.checkoutIntent.findMany.mockResolvedValue([
        {
          paymentRef: "CK1",
          status: "succeeded",
          createdAt: new Date(T_MINUS_1.getTime() - 3_600_000),
          consentSource: AUTO_RENEW_CONSENT_SOURCE,
        },
      ]);
      expect(await svc.processCycle(monthly(), T_MINUS_1)).toBe("skipped");
      expect(paytr.chargeStoredCard).not.toHaveBeenCalled();
    });
  });
});
