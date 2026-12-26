import { INestApplication } from "@nestjs/common";
import { ThrottlerStorage } from "@nestjs/throttler";
import { randomUUID } from "node:crypto";
import { PrismaService } from "../src/prisma/prisma.service";
import { ReservationSchedulerService } from "../src/modules/reservations/services/reservation-scheduler.service";
import { bootHttpApp, resetDb } from "./helpers/e2e-db";
import {
  grantLicence,
  ownProduct,
  project,
  upsertProduct,
} from "./helpers/e2e-entitlements";
import { AdisyonFixture } from "./helpers/adisyon-fixture";

/**
 * Reservations, tables and bills have to tell one story, whichever screen the
 * step was taken on. Driven over real HTTP and a real database.
 */
describe("Rezervasyon ve kasa uyumu (HTTP, real DB)", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let cron: ReservationSchedulerService;
  let f: AdisyonFixture;

  beforeAll(async () => {
    ({ app, prisma } = await bootHttpApp((b) =>
      b.overrideProvider(ThrottlerStorage).useValue({
        increment: async () => ({
          totalHits: 1,
          timeToExpire: 60,
          isBlocked: false,
          timeToBlockExpire: 0,
        }),
      }),
    ));
    cron = app.get(ReservationSchedulerService);
  });
  afterAll(async () => {
    await app.close();
  });
  beforeEach(async () => {
    await resetDb(prisma);
    f = await new AdisyonFixture(app, prisma).seed();
    await grantLicence(prisma, f.tenantId);
    const module = await upsertProduct(prisma, {
      code: "module_reservation",
      kind: "software_module",
      grants: { "feature.reservationSystem": true },
    });
    await ownProduct(prisma, f.tenantId, module.id);
    await project(app, f.tenantId);
  });

  /** The wall clock `minutes` from now, as a reservation stores it. */
  const at = (minutes: number) => {
    const t = new Date(Date.now() + minutes * 60_000);
    const two = (n: number) => String(n).padStart(2, "0");
    return {
      date: new Date(
        `${t.getFullYear()}-${two(t.getMonth() + 1)}-${two(t.getDate())}T00:00:00.000Z`,
      ),
      startTime: `${two(t.getHours())}:${two(t.getMinutes())}`,
    };
  };

  /** A booking at a table, starting `minutes` from now. */
  const book = async (table: number | null, minutes: number, extra = {}) =>
    (
      await prisma.reservation.create({
        data: {
          reservationNumber: `R-${randomUUID().slice(0, 8)}`,
          ...at(minutes),
          endTime: "23:59",
          guestCount: 2,
          customerName: "Ayşe",
          status: "CONFIRMED",
          tenantId: f.tenantId,
          branchId: f.branchId,
          tableId: table === null ? null : f.tables[table],
          ...extra,
        } as never,
      })
    ).id;

  const act = (id: string, step: string, body: object = {}) =>
    f.call("patch", `/reservations/${id}/${step}`).send(body);
  const reservation = (id: string) =>
    prisma.reservation.findUniqueOrThrow({ where: { id } });
  const table = (i: number) =>
    prisma.table.findUniqueOrThrow({ where: { id: f.tables[i] } });
  const cancel = (orderId: string) => f.status(orderId, "CANCELLED");

  describe("misafir masadayken", () => {
    it("hesap açıkken rezervasyon tamamlansa ya da iptal edilse de masa dolu kalır", async () => {
      for (const [i, step] of ["complete", "cancel"].entries()) {
        const id = await book(i, 5);
        await act(id, "seat").expect(200);
        const o = await f.open([f.line("corba")], { tableId: f.tables[i] });
        await act(id, step).expect(200);
        expect(await f.tableStatus(i)).toBe("OCCUPIED");
        await f.pay(o.id, 100).expect(201);
        expect(await f.tableStatus(i)).toBe("AVAILABLE");
      }
    });

    it("hesap açılmadan tamamlanınca masa boşalır", async () => {
      const id = await book(0, 5);
      await act(id, "seat").expect(200);
      expect(await f.tableStatus()).toBe("OCCUPIED");
      await act(id, "complete").expect(200);
      expect(await f.tableStatus()).toBe("AVAILABLE");
    });

    it("yanlış açılan adisyon iptal edilince masa dolu kalır, ödeme ise rezervasyonu bitirir", async () => {
      const id = await book(0, 5);
      await act(id, "seat").expect(200);
      const wrong = await f.open([f.line("cay")]);
      await cancel(wrong.id);
      expect(await f.tableStatus()).toBe("OCCUPIED");
      expect((await reservation(id)).status).toBe("SEATED");

      const o = await f.open([f.line("corba")]);
      await f.pay(o.id, 100).expect(201);
      expect(await f.tableStatus()).toBe("AVAILABLE");
      expect((await reservation(id)).status).toBe("COMPLETED");
    });

    it("adisyon başka masaya taşınınca rezervasyon da taşınır", async () => {
      const id = await book(0, 5);
      await act(id, "seat").expect(200);
      const o = await f.open([f.line("corba")]);
      await f
        .call("post", "/orders/transfer-table")
        .send({ sourceTableId: f.tables[0], targetTableId: f.tables[1] })
        .expect((r) => expect([200, 201]).toContain(r.status));
      expect(await f.tableStatus(0)).toBe("AVAILABLE");
      expect((await reservation(id)).tableId).toBe(f.tables[1]);
      await f.pay(o.id, 100).expect(201);
      expect(await f.tableStatus(1)).toBe("AVAILABLE");
      expect((await reservation(id)).status).toBe("COMPLETED");
    });

    it("rezervasyondan masa değişince eski masa boşalır, yenisi dolar", async () => {
      const id = await book(0, 5);
      await act(id, "seat").expect(200);
      await f
        .call("patch", `/reservations/${id}`)
        .send({ tableId: f.tables[1] })
        .expect(200);
      expect(await f.tableStatus(0)).toBe("AVAILABLE");
      expect(await f.tableStatus(1)).toBe("OCCUPIED");

      // Hesabı açık masa kasadan taşınır.
      await f.open([f.line("corba")], { tableId: f.tables[1] });
      await f
        .call("patch", `/reservations/${id}`)
        .send({ tableId: f.tables[2] })
        .expect(400);
      expect(await f.tableStatus(2)).toBe("AVAILABLE");
      expect((await reservation(id)).tableId).toBe(f.tables[1]);
    });

    it("masa elle boşaltılınca rezervasyon tamamlanır", async () => {
      const id = await book(0, 5);
      await act(id, "seat").expect(200);
      await f
        .call("patch", `/tables/${f.tables[0]}/status`)
        .send({ status: "AVAILABLE" })
        .expect(200);
      expect((await reservation(id)).status).toBe("COMPLETED");
    });

    it("rezervasyon silinince masa boşalır", async () => {
      const id = await book(0, 5);
      await act(id, "seat").expect(200);
      await f.call("delete", `/reservations/${id}`).expect((r) =>
        expect([200, 204]).toContain(r.status),
      );
      expect(await f.tableStatus()).toBe("AVAILABLE");
    });
  });

  describe("masada başkası otururken", () => {
    it("rezervasyon dolu masaya oturtulmaz, o masanın ödemesi de rezervasyonu bitirmez", async () => {
      const o = await f.open([f.line("corba")]);
      const id = await book(0, 5);
      const res = await act(id, "seat").expect(400);
      expect(res.body.message).toMatch(/not free right now/);
      expect((await reservation(id)).status).toBe("CONFIRMED");

      await f.pay(o.id, 100).expect(201);
      expect((await reservation(id)).status).toBe("CONFIRMED");
      // Rezervasyon yaklaşıyor: masa doğrudan ona ayrılır.
      expect(await table(0)).toMatchObject({
        status: "RESERVED",
        reservationHoldId: id,
      });
    });

    it("misafir hesabı açılmış masasında oturuyorsa orada geldi denebilir", async () => {
      const o = await f.open([f.line("corba")]);
      const id = await book(0, 5);
      await act(id, "seat", { tableId: f.tables[0] }).expect(200);
      await f.pay(o.id, 100).expect(201);
      expect((await reservation(id)).status).toBe("COMPLETED");
      expect(await f.tableStatus()).toBe("AVAILABLE");
    });

    it("ama başka rezervasyonun misafiri oturuyorsa denemez", async () => {
      await act(await book(0, 5), "seat").expect(200);
      const id = await book(0, 10);
      await act(id, "seat", { tableId: f.tables[0] }).expect(400);
    });

    it("oturan misafire, rezervasyon yaklaşırken de yeni sipariş açılır", async () => {
      await f.open([f.line("corba")]);
      await book(0, 10);
      await f.open([f.line("cay")]);
    });

    it("iki rezervasyon aynı anda aynı masaya oturtulamaz", async () => {
      const ids = [await book(null, 5), await book(null, 6)];
      const res = await Promise.all(
        ids.map((id) => act(id, "seat", { tableId: f.tables[0] })),
      );
      expect(res.map((r) => r.status).sort()).toEqual([200, 400]);
    });
  });

  describe("rezervasyona ayrılan masa", () => {
    it("başkasına adisyon açtırmaz, oturtunca açılır ve ayrılma izi kalmaz", async () => {
      const id = await book(0, 10);
      await cron.autoHoldUpcoming();
      expect(await f.tableStatus()).toBe("RESERVED");
      await expect(f.open([f.line("cay")])).rejects.toThrow(/rezervasyon var/);
      await act(id, "seat").expect(200);
      await f.open([f.line("cay")]);
      expect((await table(0)).reservationHoldId).toBeNull();
    });

    it("kasa ve plan restoranın ayarladığı süreyi kullanır", async () => {
      await prisma.reservationSettings.create({
        data: { tenantId: f.tenantId, holdOffsetMinutes: 60 },
      });
      await book(0, 45);
      await book(1, 75);
      await cron.autoHoldUpcoming();
      expect(await f.tableStatus(0)).toBe("RESERVED");
      expect(await f.tableStatus(1)).toBe("AVAILABLE");
      await expect(f.open([f.line("cay")])).rejects.toThrow(/rezervasyon var/);
      await f.open([f.line("cay")], { tableId: f.tables[1] });
    });

    it("restoranın saatini kullanır, sunucunun saatini değil", async () => {
      // Kiritimati is UTC+14: a different day than here for most of ours.
      await prisma.tenant.update({
        where: { id: f.tenantId },
        data: { timezone: "Pacific/Kiritimati" },
      });
      const there = new Date(Date.now() + 10 * 60_000 + 14 * 3_600_000);
      const id = await book(0, 0, {
        date: new Date(`${there.toISOString().slice(0, 10)}T00:00:00.000Z`),
        startTime: there.toISOString().slice(11, 16),
      });
      const plan = (await f.call("get", "/tables").expect(200)).body;
      const row = plan.find((t: any) => t.id === f.tables[0]);
      expect(row.upcomingReservation?.id).toBe(id);
      await expect(f.open([f.line("cay")])).rejects.toThrow(/rezervasyon var/);
    });

    it("rezervasyon ileri alınınca hemen boşalır, öne alınınca hemen ayrılır", async () => {
      const id = await book(0, 10);
      await cron.autoHoldUpcoming();
      const later = new Date(Date.now() + 5 * 86_400_000)
        .toISOString()
        .slice(0, 10);
      const { date } = await reservation(id);
      await f
        .call("patch", `/reservations/${id}`)
        .send({ date: later })
        .expect(200);
      expect(await table(0)).toMatchObject({
        status: "AVAILABLE",
        reservationHoldId: null,
      });
      await f
        .call("patch", `/reservations/${id}`)
        .send({ date: date.toISOString().slice(0, 10) })
        .expect(200);
      expect(await f.tableStatus()).toBe("RESERVED");
    });

    it("rezervasyon silinince ya da iptal edilince boşalır", async () => {
      const ids = [await book(0, 10), await book(1, 10)];
      await cron.autoHoldUpcoming();
      await f.call("delete", `/reservations/${ids[0]}`);
      await act(ids[1], "cancel").expect(200);
      expect(await f.tableStatus(0)).toBe("AVAILABLE");
      expect(await f.tableStatus(1)).toBe("AVAILABLE");
    });

    it("gelmeyen misafirin masası boşalır, elle ayrılan masaya dokunulmaz", async () => {
      const id = await book(0, 10);
      await cron.autoHoldUpcoming();
      await prisma.reservation.update({ where: { id }, data: at(-45) });
      await f
        .call("patch", `/tables/${f.tables[1]}/status`)
        .send({ status: "RESERVED" })
        .expect(200);
      await cron.releaseExpiredHolds();
      expect((await reservation(id)).status).toBe("NO_SHOW");
      expect(await f.tableStatus(0)).toBe("AVAILABLE");
      expect(await f.tableStatus(1)).toBe("RESERVED");
    });

    it("dolu masada unutulmuş ayırma izi temizlenir", async () => {
      const id = await book(0, 600);
      await prisma.table.update({
        where: { id: f.tables[0] },
        data: { status: "OCCUPIED", reservationHoldId: id },
      });
      await cron.releaseExpiredHolds();
      expect(await table(0)).toMatchObject({
        status: "OCCUPIED",
        reservationHoldId: null,
      });
    });
  });

  it("yarım günden eski oturan rezervasyon kapanır; hesabı açık olan kapanmaz", async () => {
    const old = new Date(Date.now() - 13 * 3_600_000);
    const seated = { status: "SEATED", seatedAt: old };
    const ids = [await book(0, -800, seated), await book(1, -800, seated)];
    await f.open([f.line("cay")], { tableId: f.tables[1] });
    await prisma.table.update({
      where: { id: f.tables[0] },
      data: { status: "OCCUPIED" },
    });
    await cron.releaseExpiredHolds();
    expect((await reservation(ids[0])).status).toBe("COMPLETED");
    expect(await f.tableStatus(0)).toBe("AVAILABLE");
    expect((await reservation(ids[1])).status).toBe("SEATED");
    expect(await f.tableStatus(1)).toBe("OCCUPIED");
  });

  describe("adisyonlar", () => {
    it("masanın iki hesabı aynı anda ödenince masa boşalır", async () => {
      for (let round = 0; round < 5; round++) {
        const bills = [
          await f.open([f.line("corba")]),
          await f.open([f.line("corba")]),
        ];
        const paid = await Promise.all(bills.map((o) => f.pay(o.id, 100)));
        expect(paid.map((r) => r.status)).toEqual([201, 201]);
        expect(await f.tableStatus()).toBe("AVAILABLE");
      }
    });

    it("ödeme, tamamlama ve masa taşıma aynı anda gelince kilitlenmez", async () => {
      for (let round = 0; round < 5; round++) {
        const id = await book(0, 5);
        await act(id, "seat").expect(200);
        const o = await f.open([f.line("corba")]);
        const [paid, completed, moved] = await Promise.all([
          f.pay(o.id, 100),
          act(id, "complete"),
          f.call("post", "/orders/transfer-table").send({
            sourceTableId: f.tables[0],
            targetTableId: f.tables[1],
          }),
        ]);
        expect(paid.status).toBe(201);
        expect([200, 400, 409]).toContain(completed.status);
        expect(moved.status).toBeLessThan(500);
        expect((await reservation(id)).status).toBe("COMPLETED");
        expect(await f.tableStatus(0)).toBe("AVAILABLE");
        expect(await f.tableStatus(1)).toBe("AVAILABLE");
      }
    });

    it("onay bekleyen QR siparişi reddedilebilir ve masayı dolu tutmaz", async () => {
      const paid = await f.open([f.line("corba")]);
      const guest = await f.open([f.line("cay")]);
      await prisma.order.update({
        where: { id: guest.id },
        data: { status: "PENDING_APPROVAL", requiresApproval: true },
      });
      await f.pay(paid.id, 100).expect(201);
      expect(await f.tableStatus()).toBe("OCCUPIED");
      await f
        .call("patch", `/orders/${guest.id}/status`)
        .send({ status: "PREPARING" })
        .expect(400);
      await f
        .call("patch", `/orders/${guest.id}/status`, { waiter: true })
        .send({ status: "CANCELLED" })
        .expect(200);
      expect(await f.tableStatus()).toBe("AVAILABLE");
    });

    it("hesabı açık masa elle ne boş ne rezerve yapılabilir", async () => {
      await f.open([f.line("cay")]);
      for (const status of ["AVAILABLE", "RESERVED"]) {
        await f
          .call("patch", `/tables/${f.tables[0]}/status`)
          .send({ status })
          .expect(409);
      }
    });
  });
});
