import {
  DAILY_CAMPAIGN_LIMIT,
  nextSlotStart,
  pickQuietSlots,
  PushCampaignService,
  tenantZone,
} from "./push-campaign.service";
import { isPlatformHost } from "./push.service";

describe("quiet hours", () => {
  it("nextSlotStart lands on the weekday/hour in the zone", () => {
    // Fri 2026-12-18 10:30 UTC = 13:30 Istanbul. Next Tuesday 15:00 Istanbul = 12:00 UTC on 22 Dec.
    const at = nextSlotStart(2, 15, "Europe/Istanbul", new Date("2026-12-18T10:30:00Z"));
    expect(at.toISOString()).toBe("2026-12-22T12:00:00.000Z");
  });

  it("suggests the quietest trading hours, never closed ones", () => {
    const counts = [
      { dow: 1, hour: 12, n: 40 },
      { dow: 1, hour: 13, n: 35 },
      { dow: 1, hour: 15, n: 4 },
      { dow: 2, hour: 15, n: 3 },
      { dow: 3, hour: 16, n: 6 },
      { dow: 5, hour: 20, n: 50 },
      { dow: 6, hour: 20, n: 0 },
    ];
    const s = pickQuietSlots(counts, "Europe/Istanbul", new Date("2026-12-18T10:30:00Z"));
    expect(s.map((x) => [x.dayOfWeek, x.hour])).toEqual([
      [2, 15],
      [1, 15],
      [3, 16],
    ]);
    expect(pickQuietSlots(counts.slice(0, 3), "Europe/Istanbul")).toEqual([]);
  });

  it("UTC tenants are treated as Istanbul", () => {
    expect(tenantZone("UTC")).toBe("Europe/Istanbul");
    expect(tenantZone("Asia/Tashkent")).toBe("Asia/Tashkent");
  });

  it("platform hosts serve the menu under /qr-menu", () => {
    expect(isPlatformHost("https://hummytummy.com")).toBe(true);
    expect(isPlatformHost("https://ali.hummytummy.com")).toBe(false);
    expect(isPlatformHost("https://menu.ali.com")).toBe(false);
  });
});

describe("PushCampaignService.create", () => {
  function setup(recent = 0) {
    const prisma: any = {
      pushCampaign: {
        count: jest.fn(async () => recent),
        create: jest.fn(async ({ data }: any) => ({ id: "c1", ...data })),
        updateMany: jest.fn(async () => ({ count: 0 })),
      },
    };
    const svc = new PushCampaignService(prisma, {} as any, {} as any);
    return { svc, prisma };
  }

  it("schedules, trims and enforces the daily limit", async () => {
    const { svc, prisma } = setup();
    const when = new Date(Date.now() + 3600_000).toISOString();
    const c = await svc.create("t1", "u1", { title: "  Çay  saati ", body: "15-17 arası 2 kat damga", scheduledAt: when });
    expect(c.title).toBe("Çay saati");
    expect(prisma.pushCampaign.create).toHaveBeenCalled();

    const full = setup(DAILY_CAMPAIGN_LIMIT);
    await expect(full.svc.create("t1", "u1", { title: "a", body: "b", scheduledAt: when })).rejects.toMatchObject({
      response: expect.objectContaining({ errorCode: "PUSH_DAILY_LIMIT" }),
    });
  });

  it("rejects past and far-future times", async () => {
    const { svc } = setup();
    await expect(svc.create("t1", "u1", { title: "a", body: "b", scheduledAt: "2020-01-01T00:00:00Z" })).rejects.toThrow();
    await expect(
      svc.create("t1", "u1", { title: "a", body: "b", scheduledAt: new Date(Date.now() + 40 * 86400_000).toISOString() }),
    ).rejects.toThrow();
  });
});
