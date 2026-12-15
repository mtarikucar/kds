import { BadRequestException } from "@nestjs/common";
import { TenantBillingProfileService } from "./tenant-billing-profile.service";
import {
  decryptString,
  encryptString,
} from "../../common/helpers/encryption.helper";
import {
  PAYTR_CTOKEN_CTX,
  PAYTR_UTOKEN_CTX,
} from "../payments/adapters/paytr-direct.util";
import { BillingProfileController } from "./billing-profile.controller";

const card = (ctoken: string, last4 = "4242") => ({
  ctoken,
  last4,
  requireCvv: false,
  month: "12",
  year: "29",
  bank: "Garanti",
  name: "Bonus",
  brand: "bonus",
  type: "credit",
  businessCard: false,
  schema: "VISA",
});

describe("TenantBillingProfileService", () => {
  let prisma: any;
  let paytr: { listCards: jest.Mock; deleteCard: jest.Mock };
  let sessions: { findByOid: jest.Mock };
  let svc: TenantBillingProfileService;

  beforeEach(() => {
    prisma = {
      checkoutIntent: {
        findUnique: jest.fn().mockResolvedValue({ tenantId: "t-1" }),
      },
      tenantBillingProfile: {
        findUnique: jest.fn().mockResolvedValue(null),
        upsert: jest.fn().mockResolvedValue({}),
        update: jest.fn().mockResolvedValue({}),
      },
      renewalCycle: { findFirst: jest.fn().mockResolvedValue(null) },
      tenant: { findUnique: jest.fn().mockResolvedValue(null) },
    };
    paytr = {
      listCards: jest.fn().mockResolvedValue([card("CT-NEW")]),
      deleteCard: jest.fn().mockResolvedValue({ status: "success" }),
    };
    sessions = {
      findByOid: jest.fn().mockResolvedValue({
        offerStoreCard: true,
        storeCardChosen: true,
        clientIp: "85.105.1.2",
      }),
    };
    svc = new TenantBillingProfileService(
      prisma,
      paytr as any,
      sessions as any,
    );
  });

  describe("saveCardFromNotification", () => {
    it("first card: stores encrypted tokens + card metadata + IP, turns auto-renew on", async () => {
      const out = await svc.saveCardFromNotification({
        merchantOid: "CK1",
        utoken: "UT",
      });
      expect(out).toBe("saved");
      expect(paytr.listCards).toHaveBeenCalledWith("UT");
      const { create, where } =
        prisma.tenantBillingProfile.upsert.mock.calls[0][0];
      expect(where).toEqual({ tenantId: "t-1" });
      expect(create).toMatchObject({
        tenantId: "t-1",
        cardLast4: "4242",
        cardBank: "Garanti",
        cardExpMonth: "12",
        cardExpYear: "29",
        cardIp: "85.105.1.2",
        cardSourceOid: "CK1",
        autoRenew: true,
      });
      expect(create.consentAt).toBeInstanceOf(Date);
      // Encrypted at rest, not plaintext.
      expect(create.utokenEnc).not.toBe("UT");
      expect(decryptString(create.utokenEnc, PAYTR_UTOKEN_CTX)).toBe("UT");
      expect(decryptString(create.ctokenEnc, PAYTR_CTOKEN_CTX)).toBe("CT-NEW");
      expect(paytr.deleteCard).not.toHaveBeenCalled();
    });

    it("card change: picks the card that was not known and deletes the old one at PayTR", async () => {
      prisma.tenantBillingProfile.findUnique.mockResolvedValue({
        tenantId: "t-1",
        utokenEnc: encryptString("UT", PAYTR_UTOKEN_CTX),
        ctokenEnc: encryptString("CT-OLD", PAYTR_CTOKEN_CTX),
        cardSourceOid: "CK0",
        cardIp: "1.1.1.1",
      });
      paytr.listCards.mockResolvedValue([
        card("CT-OLD", "1111"),
        card("CT-NEW", "2222"),
      ]);
      await svc.saveCardFromNotification({ merchantOid: "CK1", utoken: "UT" });
      const { update } = prisma.tenantBillingProfile.upsert.mock.calls[0][0];
      expect(decryptString(update.ctokenEnc, PAYTR_CTOKEN_CTX)).toBe("CT-NEW");
      expect(update.cardLast4).toBe("2222");
      expect(paytr.deleteCard).toHaveBeenCalledWith("UT", "CT-OLD");
    });

    it("idempotent across notification retries", async () => {
      prisma.tenantBillingProfile.findUnique.mockResolvedValue({
        tenantId: "t-1",
        cardSourceOid: "CK1",
      });
      await expect(
        svc.saveCardFromNotification({ merchantOid: "CK1", utoken: "UT" }),
      ).resolves.toBe("duplicate");
      expect(prisma.tenantBillingProfile.upsert).not.toHaveBeenCalled();
      expect(paytr.deleteCard).not.toHaveBeenCalled();
    });

    it("buyer unticked auto-renew → card saved, auto-renew untouched", async () => {
      sessions.findByOid.mockResolvedValue({
        offerStoreCard: true,
        storeCardChosen: false,
        clientIp: "1.2.3.4",
      });
      await svc.saveCardFromNotification({ merchantOid: "CK1", utoken: "UT" });
      const { create } = prisma.tenantBillingProfile.upsert.mock.calls[0][0];
      expect(create).not.toHaveProperty("autoRenew");
      expect(create).not.toHaveProperty("consentAt");
    });

    it("unknown choice but a utoken came → auto-renew on", async () => {
      sessions.findByOid.mockResolvedValue(null);
      await svc.saveCardFromNotification({ merchantOid: "CK1", utoken: "UT" });
      expect(
        prisma.tenantBillingProfile.upsert.mock.calls[0][0].create.autoRenew,
      ).toBe(true);
    });

    it("prefers PayTR's ctoken hint; falls back to it when capi/list is down", async () => {
      paytr.listCards.mockRejectedValue(new Error("down"));
      await svc.saveCardFromNotification({
        merchantOid: "CK1",
        utoken: "UT",
        ctoken: "CT-HINT",
      });
      const { create } = prisma.tenantBillingProfile.upsert.mock.calls[0][0];
      expect(decryptString(create.ctokenEnc, PAYTR_CTOKEN_CTX)).toBe("CT-HINT");
      expect(create.cardLast4).toBeNull();
    });

    it("page that never offered storage → not stored", async () => {
      sessions.findByOid.mockResolvedValue({ offerStoreCard: false });
      await expect(
        svc.saveCardFromNotification({ merchantOid: "CK1", utoken: "UT" }),
      ).resolves.toBe("skipped");
      expect(prisma.tenantBillingProfile.upsert).not.toHaveBeenCalled();
    });

    it("never throws", async () => {
      prisma.checkoutIntent.findUnique.mockRejectedValue(new Error("db down"));
      await expect(
        svc.saveCardFromNotification({ merchantOid: "CK1", utoken: "UT" }),
      ).resolves.toBe("skipped");
    });
  });

  describe("panel operations", () => {
    const stored = () => ({
      tenantId: "t-1",
      autoRenew: true,
      billingInterval: "annual",
      utokenEnc: encryptString("UT", PAYTR_UTOKEN_CTX),
      ctokenEnc: encryptString("CT", PAYTR_CTOKEN_CTX),
      cardLast4: "4242",
      cardBrand: "bonus",
      cardBank: "Garanti",
      cardExpMonth: "12",
      cardExpYear: "29",
      cardRequireCvv: false,
      cardSavedAt: new Date("2026-12-15T10:00:00Z"),
    });

    it("summary: card + next charge (one day before the anniversary)", async () => {
      prisma.tenantBillingProfile.findUnique.mockResolvedValue(stored());
      prisma.renewalCycle.findFirst.mockResolvedValue({
        id: "rc-1",
        anniversaryAt: new Date("2027-12-15T00:00:00Z"),
        totalCents: 695_000,
        currency: "TRY",
      });
      const out = await svc.summary("t-1");
      expect(out.autoRenew).toBe(true);
      expect(out.card).toMatchObject({ last4: "4242", bank: "Garanti" });
      expect(out.nextCharge).toEqual({
        renewalCycleId: "rc-1",
        chargeAt: "2027-12-14T00:00:00.000Z",
        anniversaryAt: "2027-12-15T00:00:00.000Z",
        amountCents: 695_000,
        currency: "TRY",
        billingInterval: "annual",
      });
      expect(JSON.stringify(out)).not.toContain("UT");
    });

    it("summary: interval, pending switch and the next monthly boundary", async () => {
      prisma.tenantBillingProfile.findUnique.mockResolvedValue({
        ...stored(),
        billingInterval: "monthly",
        pendingBillingInterval: "annual",
      });
      prisma.tenant.findUnique.mockResolvedValue({
        licenseAnchorAt: new Date("2026-01-31T00:00:00Z"),
        timezone: "UTC",
      });
      jest.useFakeTimers().setSystemTime(new Date("2026-02-10T09:00:00Z"));
      try {
        const out = await svc.summary("t-1");
        expect(out.billingInterval).toBe("monthly");
        expect(out.pendingBillingInterval).toBe("annual");
        // The running monthly period ends on 28 Feb (31st clamped); the next
        // period is bought yearly.
        expect(out.nextRenewal).toEqual({
          at: "2026-02-28T00:00:00.000Z",
          interval: "annual",
        });
      } finally {
        jest.useRealTimers();
      }
    });

    it("turning auto-renew on requires a stored card", async () => {
      await expect(svc.setAutoRenew("t-1", true)).rejects.toThrow(
        BadRequestException,
      );
      prisma.tenantBillingProfile.findUnique.mockResolvedValue(stored());
      await svc.setAutoRenew("t-1", true);
      expect(prisma.tenantBillingProfile.update).toHaveBeenCalledWith({
        where: { tenantId: "t-1" },
        data: { autoRenew: true, consentAt: expect.any(Date) },
      });
    });

    it("turning auto-renew off", async () => {
      prisma.tenantBillingProfile.findUnique.mockResolvedValue(stored());
      await svc.setAutoRenew("t-1", false);
      expect(prisma.tenantBillingProfile.update).toHaveBeenCalledWith({
        where: { tenantId: "t-1" },
        data: { autoRenew: false },
      });
    });

    it("removeCard: deletes at PayTR, clears the card, auto-renew off", async () => {
      prisma.tenantBillingProfile.findUnique.mockResolvedValue(stored());
      await svc.removeCard("t-1");
      expect(paytr.deleteCard).toHaveBeenCalledWith("UT", "CT");
      const data = prisma.tenantBillingProfile.update.mock.calls[0][0].data;
      expect(data).toMatchObject({
        autoRenew: false,
        ctokenEnc: null,
        cardLast4: null,
      });
    });

    it("removeCard still clears locally when PayTR delete fails", async () => {
      prisma.tenantBillingProfile.findUnique.mockResolvedValue(stored());
      paytr.deleteCard.mockResolvedValue({ status: "failed", reason: "x" });
      await svc.removeCard("t-1");
      expect(prisma.tenantBillingProfile.update).toHaveBeenCalled();
    });

    it("chargeableCard decrypts tokens; null without a ctoken", async () => {
      prisma.tenantBillingProfile.findUnique.mockResolvedValue({
        ...stored(),
        cardIp: "1.2.3.4",
      });
      await expect(svc.chargeableCard("t-1")).resolves.toEqual({
        utoken: "UT",
        ctoken: "CT",
        cardIp: "1.2.3.4",
        requireCvv: false,
      });
      prisma.tenantBillingProfile.findUnique.mockResolvedValue({
        ...stored(),
        ctokenEnc: null,
      });
      await expect(svc.chargeableCard("t-1")).resolves.toBeNull();
    });
  });
});

describe("BillingProfileController", () => {
  it("routes to the service with the caller's tenant", async () => {
    const billing = {
      summary: jest.fn().mockResolvedValue({ autoRenew: false }),
      setAutoRenew: jest.fn().mockResolvedValue({ autoRenew: true }),
      removeCard: jest.fn().mockResolvedValue({ autoRenew: false }),
    };
    const ctrl = new BillingProfileController(billing as any);
    const req = { user: { tenantId: "t-9" } };
    await ctrl.get(req);
    await ctrl.set(req, { autoRenew: true });
    await ctrl.removeCard(req);
    expect(billing.summary).toHaveBeenCalledWith("t-9");
    expect(billing.setAutoRenew).toHaveBeenCalledWith("t-9", true);
    expect(billing.removeCard).toHaveBeenCalledWith("t-9");
  });

  it("is ADMIN-only", () => {
    const roles = Reflect.getMetadata(
      "roles",
      BillingProfileController.prototype.set,
    );
    expect(roles).toEqual(["ADMIN"]);
    expect(
      Reflect.getMetadata(
        "roles",
        BillingProfileController.prototype.removeCard,
      ),
    ).toEqual(["ADMIN"]);
    expect(
      Reflect.getMetadata("roles", BillingProfileController.prototype.get),
    ).toEqual(["ADMIN"]);
  });
});
