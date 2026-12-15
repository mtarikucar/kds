import * as path from "path";
import { NotificationService } from "./notification.service";

/**
 * Auto-renew emails + the renewal reminder, rendered through the REAL
 * templates in backend/templates/emails (the service resolves them from
 * process.cwd(), which is backend/ under jest).
 */
describe("NotificationService — renewal / auto-renew emails", () => {
  const originalCwd = process.cwd();
  let svc: NotificationService;
  let sent: Array<{
    to: string;
    subject: string;
    template: string;
    context: any;
  }>;

  beforeAll(() => {
    // Run from backend/ regardless of where jest was launched.
    process.chdir(path.resolve(__dirname, "../../../.."));
  });
  afterAll(() => process.chdir(originalCwd));

  beforeEach(() => {
    svc = new NotificationService({
      get: jest.fn((key: string, fallback?: any) =>
        key === "APP_URL"
          ? "https://hummytummy.com"
          : key.startsWith("EMAIL_")
            ? undefined
            : fallback,
      ),
    } as any);
    sent = [];
    jest.spyOn(svc, "sendEmail").mockImplementation(async (o) => {
      sent.push(o as any);
      return true;
    });
  });

  const render = (template: string, context: any): Promise<string> =>
    (svc as any).renderTemplate(template, context);

  it("the reminder template renders (the `eq` helper is registered) instead of the fallback", async () => {
    const html = await render("licence-renewal-reminder", {
      tenantName: "Kadıköy",
      daysLeft: 1,
      totalFormatted: "₺6.950,00",
      anniversaryAt: "2027-12-15",
    });
    expect(html).toContain("Yenileme tarihiniz YARIN");
    expect(html).not.toContain("Notification from HummyTummy");
  });

  it("reminder with auto-renew on: says the stored card will be charged and how to turn it off", async () => {
    await svc.sendRenewalReminder("o@x.com", {
      tenantName: "Kadıköy",
      anniversaryAt: new Date("2027-12-15T00:00:00Z"),
      daysLeft: 7,
      totalCents: 695_000,
      currency: "TRY",
      renewalCycleId: "rc-1",
      autoRenew: true,
      cardLast4: "4242",
    });
    expect(sent[0].subject).toContain("kayıtlı kartınızdan");
    expect(sent[0].subject).toContain("otomatik çekilecek");
    const html = await render(sent[0].template, sent[0].context);
    expect(html).toContain("Otomatik yenileme açık");
    expect(html).toContain("4242");
    expect(html).toContain("/admin/license#auto-renew");
  });

  it("reminder with auto-renew off keeps the manual copy", async () => {
    await svc.sendRenewalReminder("o@x.com", {
      tenantName: "Kadıköy",
      anniversaryAt: new Date("2027-12-15T00:00:00Z"),
      daysLeft: 7,
      totalCents: 695_000,
      currency: "TRY",
      renewalCycleId: "rc-1",
    });
    expect(sent[0].subject).toContain("7 gün kaldı");
    const html = await render(sent[0].template, sent[0].context);
    expect(html).not.toContain("Otomatik yenileme açık");
  });

  it("failed (retry): names the next attempt date", async () => {
    await svc.sendAutoRenewFailed("o@x.com", {
      tenantName: "Kadıköy",
      anniversaryAt: new Date("2027-12-15T00:00:00Z"),
      graceEndsAt: new Date("2027-12-22T00:00:00Z"),
      totalCents: 695_000,
      currency: "TRY",
      renewalCycleId: "rc-1",
      attempt: 1,
      maxAttempts: 4,
      nextAttemptAt: new Date("2027-12-15T04:00:00Z"),
      reason: "Yetersiz bakiye",
      cardLast4: "4242",
    });
    expect(sent[0].subject).toContain("tekrar denenecek");
    const html = await render(sent[0].template, sent[0].context);
    expect(html).toContain("tekrar deneyeceğiz");
    expect(html).toContain("Deneme 1 / 4");
    expect(html).toContain("Yetersiz bakiye");
    expect(html).toContain("/admin/license/renewal/rc-1");
  });

  it("failed (final): tells them to pay manually", async () => {
    await svc.sendAutoRenewFailed("o@x.com", {
      tenantName: "Kadıköy",
      anniversaryAt: new Date("2027-12-15T00:00:00Z"),
      graceEndsAt: new Date("2027-12-22T00:00:00Z"),
      totalCents: 695_000,
      currency: "TRY",
      renewalCycleId: "rc-1",
      attempt: 4,
      maxAttempts: 4,
      nextAttemptAt: null,
    });
    expect(sent[0].subject).toContain("elle ödeyin");
    const html = await render(sent[0].template, sent[0].context);
    expect(html).toContain("Bu son otomatik denemeydi");
  });

  it("succeeded: 'otomatik yenileme ile tahsil edildi'", async () => {
    await svc.sendAutoRenewSucceeded("o@x.com", {
      tenantName: "Kadıköy",
      anniversaryAt: new Date("2027-12-15T00:00:00Z"),
      totalCents: 695_000,
      currency: "TRY",
      cardLast4: "4242",
    });
    expect(sent[0].subject).toContain("otomatik yenileme ile tahsil edildi");
    const html = await render(sent[0].template, sent[0].context);
    expect(html).toContain("otomatik yenileme ile tahsil edildi");
    expect(html).toContain("4242");
  });
});
