import { INestApplication } from "@nestjs/common";
import { ThrottlerStorage } from "@nestjs/throttler";
import { randomUUID } from "node:crypto";
import { PrismaService } from "../src/prisma/prisma.service";
import { KdsGateway } from "../src/modules/kds/kds.gateway";
import { MerchantGatewayService } from "../src/modules/merchant-gateway/merchant-gateway.service";
import { SelfPayWebhookService } from "../src/modules/customer-orders/services/self-pay-webhook.service";
import { MEAL_VOUCHER_METHODS } from "../src/common/constants/order-status.enum";
import { bootHttpApp, resetDb } from "./helpers/e2e-db";
import { AdisyonFixture } from "./helpers/adisyon-fixture";

/**
 * The bill (adisyon) end to end over real HTTP and a real database: open,
 * edit, discount, comp, void, cancel, move, split, pay, refund. After every
 * scenario `assertConsistent` re-checks the money rules on the stored rows.
 */
describe("Adisyon (HTTP, real DB)", () => {
  let app: INestApplication;
  let prisma: PrismaService;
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
    // The partial unique index lives only in a raw migration
    // (20260603100000), so `prisma db push` test databases miss it.
    await prisma.$executeRawUnsafe(`
      CREATE UNIQUE INDEX IF NOT EXISTS "orders_tenantId_branchId_idempotencyKey_unique"
      ON "orders" ("tenantId", "branchId", "idempotencyKey")
      WHERE "idempotencyKey" IS NOT NULL
    `);
  });
  afterAll(async () => {
    await app.close();
  });
  beforeEach(async () => {
    await resetDb(prisma);
    f = await new AdisyonFixture(app, prisma).seed();
  });

  const lineOf = (o: any, product: keyof AdisyonFixture["p"]) =>
    o.orderItems.filter(
      (i: any) => i.productId === f.p[product] && !i.parentOrderItemId,
    );

  describe("açma", () => {
    it("aynı ürünü farklı seçenek, ikram ve tartıyla ayrı satırlar olarak alır", async () => {
      const o = await f.open([
        f.kebap(),
        f.kebap({
          quantity: 2,
          modifiers: [
            { modifierId: f.mod.cok, quantity: 1 },
            { modifierId: f.mod.lavas, quantity: 2 },
          ],
        }),
        f.line("cay", 3),
        f.line("cay", 1, { complimentary: true }),
        f.line("peynir", 1, { weightGrams: 450 }),
        f.line("peynir", 1, { weightGrams: 333 }),
        f.menu("patates"),
        f.menu("kola"),
      ]);
      // 300 + 2x330 + 60 + 0 + 270 + 199.80 + 250 + 250
      expect(Number(o.finalAmount)).toBe(1989.8);
      await f.assertConsistent(o.id);
      expect(await f.tableStatus()).toBe("OCCUPIED");
    });

    it("aynı anda gelen çift dokunuş tek adisyon açar", async () => {
      const body = {
        type: "DINE_IN",
        tableId: f.tables[0],
        items: [f.line("corba")],
        idempotencyKey: randomUUID(),
      };
      const res = await Promise.all(
        [0, 1, 2].map(() => f.call("post", "/orders").send(body)),
      );
      expect(res.map((r) => r.status)).toEqual([201, 201, 201]);
      expect(new Set(res.map((r) => r.body.id)).size).toBe(1);
      expect(await prisma.order.count()).toBe(1);
    });

    it("kesirli adet, eksi indirim ve toplamı aşan indirim reddedilir", async () => {
      const send = (body: object) =>
        f.call("post", "/orders").send({
          type: "DINE_IN",
          tableId: f.tables[0],
          items: [f.line("corba")],
          ...body,
        });
      await send({ items: [f.line("corba", 1.5)] }).expect(400);
      await send({ discount: -5 }).expect(400);
      await send({ discount: 101 }).expect(400);
      await send({ items: [f.line("kebap")] }).expect(400); // pişme zorunlu
      expect(await prisma.order.count()).toBe(0);
    });

    it("rezervasyonu masaya oturtulan misafire adisyon açılır", async () => {
      const now = new Date();
      const hhmm = (d: Date) => d.toTimeString().slice(0, 5);
      await prisma.reservation.create({
        data: {
          reservationNumber: "R1",
          date: new Date(
            Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()),
          ),
          startTime: hhmm(new Date(now.getTime() - 5 * 60_000)),
          endTime: "23:59",
          guestCount: 2,
          status: "SEATED",
          customerName: "Ayşe",
          tableId: f.tables[0],
          tenantId: f.tenantId,
          branchId: f.branchId,
        },
      });
      await f.open([f.line("corba")]);
    });
  });

  describe("düzenleme", () => {
    it("eklenen ürün eski satırlara dokunmaz: kimlik, mutfak durumu ve fiyat kalır", async () => {
      const o = await f.open([f.kebap(), f.line("corba")]);
      await f.status(o.id, "PREPARING");
      const [kebap] = lineOf(o, "kebap");
      await prisma.orderItem.update({
        where: { id: kebap.id },
        data: { status: "READY" },
      });
      // Menü fiyatı masa otururken değişti.
      await prisma.product.update({
        where: { id: f.p.kebap },
        data: { price: 400 },
      });
      const res = await f
        .edit(o.id, { items: [f.kebap(), f.line("corba"), f.line("cay", 2)] })
        .expect(200);
      const after = await f.assertConsistent(o.id);
      const kept = after.orderItems.find((i: any) => i.id === kebap.id);
      expect(kept.status).toBe("READY");
      expect(Number(kept.unitPrice)).toBe(300);
      expect(Number(after.finalAmount)).toBe(440);
      // Yanıt, sepetin eksiksiz kurulması için seçenekleri de taşır.
      expect(lineOf(res.body, "kebap")[0].modifiers).toHaveLength(1);
      expect(res.body.payments).toEqual([]);
    });

    it("adet artınca fark yeni fiyattan ayrı satır, azalınca hazırlanmamış olandan düşer", async () => {
      const o = await f.open([f.line("corba", 2)]);
      await prisma.product.update({
        where: { id: f.p.corba },
        data: { price: 120 },
      });
      await f.edit(o.id, { items: [f.line("corba", 3)] }).expect(200);
      let row = await f.assertConsistent(o.id);
      expect(Number(row.finalAmount)).toBe(320);
      await f.edit(o.id, { items: [f.line("corba", 2)] }).expect(200);
      row = await f.assertConsistent(o.id);
      expect(Number(row.finalAmount)).toBe(200);
      expect(row.orderItems).toHaveLength(1);
      await f.edit(o.id, { items: [f.line("corba", 1)] }).expect(200);
      row = await f.assertConsistent(o.id);
      expect(Number(row.finalAmount)).toBe(100);
    });

    it("tükenen ürün eski satırda sorun çıkarmaz, yenisi eklenemez", async () => {
      const o = await f.open([f.kebap(), f.line("corba")]);
      await prisma.product.update({
        where: { id: f.p.corba },
        data: { isAvailable: false },
      });
      await prisma.modifier.update({
        where: { id: f.mod.az },
        data: { isAvailable: false },
      });
      await f
        .edit(o.id, { items: [f.kebap(), f.line("corba"), f.line("cay")] })
        .expect(200);
      await f
        .edit(o.id, { items: [f.kebap(), f.line("corba", 2), f.line("cay")] })
        .expect(400);
      const row = await f.assertConsistent(o.id);
      expect(Number(row.finalAmount)).toBe(420);
    });

    it("not, bekletme ve servis sırası satırı yeniden yaratmadan değişir", async () => {
      const o = await f.open([f.kebap(), f.line("corba")]);
      const id = lineOf(o, "kebap")[0].id;
      await f
        .edit(o.id, {
          items: [
            f.kebap({ notes: "soğansız", held: true, course: 2 }),
            f.line("corba"),
          ],
        })
        .expect(200);
      const row = await f.assertConsistent(o.id);
      expect(row.orderItems).toHaveLength(2);
      expect(row.orderItems.find((i: any) => i.id === id)).toMatchObject({
        notes: "soğansız",
        held: true,
        course: 2,
      });
    });

    it("kombo eklenir, adedi değişir ve silinir; parçaları hep tutar", async () => {
      const o = await f.open([
        f.menu("patates", { quantity: 2 }),
        f.menu("kola"),
      ]);
      expect(Number(o.finalAmount)).toBe(750);
      const edit = async (items: object[], total: number, rows: number) => {
        await f.edit(o.id, { items }).expect(200);
        const row = await f.assertConsistent(o.id);
        expect(Number(row.finalAmount)).toBe(total);
        expect(row.orderItems).toHaveLength(rows);
      };
      await edit(
        [f.menu("patates", { quantity: 2 }), f.menu("kola"), f.line("cay")],
        770,
        9,
      );
      await edit(
        [f.menu("patates", { quantity: 1 }), f.menu("kola"), f.line("cay")],
        520,
        7,
      );
      await edit([f.menu("kola"), f.line("cay")], 270, 4);
      await edit([f.menu("kola", { quantity: 3 })], 750, 8);
    });

    it("kasanın yeniden açtığı kombo (yuva kimliği boş) aynı satırla eşleşir", async () => {
      const o = await f.open([f.menu("kola", { quantity: 2 })]);
      const parent = lineOf(o, "menu")[0].id;
      const kids = o.orderItems.filter((i: any) => i.parentOrderItemId);
      await f
        .edit(o.id, {
          items: [
            {
              productId: f.p.menu,
              quantity: 2,
              comboSelections: kids.map((k: any) => ({
                groupId: "",
                componentProductId: k.productId,
              })),
            },
            f.line("cay"),
          ],
        })
        .expect(200);
      const row = await f.assertConsistent(o.id);
      expect(Number(row.finalAmount)).toBe(520);
      expect(row.orderItems.some((i: any) => i.id === parent)).toBe(true);
    });

    it("tartılı satır tartıldığı fiyatla kalır", async () => {
      const o = await f.open([f.line("peynir", 1, { weightGrams: 450 })]);
      await prisma.product.update({
        where: { id: f.p.peynir },
        data: { price: 700 },
      });
      await f
        .edit(o.id, {
          items: [
            f.line("peynir", 1, { weightGrams: 450, notes: "0,450 kg" }),
            f.line("peynir", 1, { weightGrams: 100 }),
          ],
        })
        .expect(200);
      const row = await f.assertConsistent(o.id);
      expect(Number(row.finalAmount)).toBe(340);
    });

    it("iki garson aynı adisyona eklerse ikisinin ürünü de kalır", async () => {
      const o = await f.open([f.line("corba")]);
      const base = [{ id: o.orderItems[0].id, quantity: 1 }];
      await f
        .edit(o.id, {
          items: [f.line("corba"), f.line("cay")],
          baseItems: base,
        })
        .expect(200);
      await f
        .edit(o.id, {
          items: [f.line("corba"), f.line("ayran")],
          baseItems: base,
        })
        .expect(200);
      const row = await f.assertConsistent(o.id);
      expect(Number(row.finalAmount)).toBe(160);
      // Görülen satır bu arada değiştiyse sessizce ezilmez.
      await prisma.orderItem.delete({ where: { id: o.orderItems[0].id } });
      await f
        .edit(o.id, { items: [f.line("corba", 2)], baseItems: base })
        .expect(409);
    });

    it("hazır adisyona ekleme onu mutfağa geri gönderir ve yalnız eklenen basılır", async () => {
      const gateway = app.get(KdsGateway);
      const fired = jest.spyOn(gateway, "emitItemsFired");
      const o = await f.open([f.kebap()]);
      await f.status(o.id, "PREPARING", "READY", "SERVED");
      await f.edit(o.id, { items: [f.kebap(), f.line("cay", 2)] }).expect(200);
      expect((await f.get(o.id)).status).toBe("PREPARING");
      expect(fired).toHaveBeenCalledTimes(1);
      const ticket: any = fired.mock.calls[0][2].kitchenTicketSnapshot;
      expect(ticket.items.map((i: any) => [i.name, i.quantity])).toEqual([
        ["Çay", 2],
      ]);
      fired.mockRestore();
    });

    it("not ve kişi sayısı temizlenebilir", async () => {
      await f.settings({ coverChargePerGuest: 25 });
      const o = await f.open([f.line("corba")], {
        guestCount: 4,
        notes: "acele",
      });
      expect(Number(o.finalAmount)).toBe(200);
      await f
        .edit(o.id, { items: [f.line("corba")], guestCount: 0, notes: "" })
        .expect(200);
      const row = await f.assertConsistent(o.id);
      expect(Number(row.finalAmount)).toBe(100);
      expect(row.notes ?? "").toBe("");
    });

    it("kuver ve servis her düzenlemede yeniden hesaplanır", async () => {
      await f.settings({ coverChargePerGuest: 25, serviceChargePercent: 10 });
      const o = await f.open([f.line("corba", 2)], {
        guestCount: 2,
        discount: 50,
      });
      // 200 + 50 kuver + 15 servis - 50
      expect(Number(o.finalAmount)).toBe(215);
      await f
        .edit(o.id, { items: [f.line("corba", 4)], discount: 0, guestCount: 3 })
        .expect(200);
      let row = await f.assertConsistent(o.id);
      expect(Number(row.finalAmount)).toBe(515);
      await f.edit(o.id, { discount: 100 }).expect(200);
      row = await f.assertConsistent(o.id);
      expect(Number(row.finalAmount)).toBe(405);
    });
  });

  describe("yetki ve iz", () => {
    it("garson silme, ikram ve indirim için onaya takılır; satır yerinde kalır", async () => {
      const o = await f.open([f.line("corba"), f.line("cay")]);
      const tries = [
        { items: [f.line("corba")] },
        { items: [f.line("corba"), f.line("cay", 1, { complimentary: true })] },
        { items: [f.line("corba"), f.line("cay")], discount: 10 },
      ];
      for (const body of tries) {
        const r = await f.edit(o.id, body, { waiter: true });
        expect(r.status).toBe(403);
        // Kasa ekranı neden / PIN penceresini bu alanlarla açar.
        expect(r.body.errorCode).toBe("ORDER_CONTROL_REQUIRED");
        expect(r.body.actionable.control.needApproval).toBe(true);
      }
      expect(Number((await f.assertConsistent(o.id)).finalAmount)).toBe(120);
      // Aynı ürünleri yollamak ya da eklemek onay istemez.
      await f
        .edit(
          o.id,
          { items: [f.line("corba"), f.line("cay", 2)] },
          { waiter: true, reason: undefined },
        )
        .expect(200);
    });

    it("ikram edilen satır sıfırlanır, geri alınca eski fiyatına döner", async () => {
      const o = await f.open([f.line("corba"), f.line("cay", 2)]);
      await f
        .edit(o.id, {
          items: [f.line("corba"), f.line("cay", 2, { complimentary: true })],
        })
        .expect(200);
      expect(Number((await f.assertConsistent(o.id)).finalAmount)).toBe(100);
      const events = await prisma.orderAuditEvent.findMany();
      expect(events.map((e) => [e.type, Number(e.amount)])).toEqual([
        ["COMP", 40],
      ]);
      await f
        .edit(o.id, { items: [f.line("corba"), f.line("cay", 2)] })
        .expect(200);
      expect(Number((await f.assertConsistent(o.id)).finalAmount)).toBe(140);
    });

    it("aynı üründen sonradan eklenen ikram, gönderilmiş olanın fiyatına dokunmaz", async () => {
      const o = await f.open([f.line("cay", 2)]);
      await f
        .edit(o.id, {
          items: [f.line("cay", 2), f.line("cay", 1, { complimentary: true })],
        })
        .expect(200);
      const saved = await f.assertConsistent(o.id);
      expect(Number(saved.finalAmount)).toBe(40);
      const events = await prisma.orderAuditEvent.findMany();
      expect(events.map((e) => [e.type, Number(e.amount)])).toEqual([
        ["COMP", 20],
      ]);
    });
  });

  describe("stok", () => {
    it("ekleme düşer, silme ve iptal geri koyar", async () => {
      const o = await f.open([f.line("ayran", 2), f.line("corba")]);
      expect(await f.stock()).toBe(8);
      await f
        .edit(o.id, { items: [f.line("ayran", 5), f.line("corba")] })
        .expect(200);
      expect(await f.stock()).toBe(5);
      await f
        .edit(o.id, { items: [f.line("ayran", 1), f.line("corba")] })
        .expect(200);
      expect(await f.stock()).toBe(9);
      const row = await f.get(o.id);
      await f
        .call("delete", `/orders/${o.id}/items/${lineOf(row, "ayran")[0].id}`, {
          reason: "yanlış",
        })
        .expect(200);
      expect(await f.stock()).toBe(10);
      await f
        .edit(o.id, { items: [f.line("ayran", 3), f.line("corba")] })
        .expect(200);
      await f.status(o.id, "CANCELLED");
      expect(await f.stock()).toBe(10);
      expect(await f.tableStatus()).toBe("AVAILABLE");
    });

    it("reçete malzemesi eklemede düşer, silmede geri gelir, peşin satışta unutulmaz", async () => {
      const item = await prisma.stockItem.create({
        data: {
          name: "Mercimek",
          unit: "G",
          currentStock: 1000,
          tenantId: f.tenantId,
          branchId: f.branchId,
        },
      });
      await prisma.recipe.create({
        data: {
          productId: f.p.corba,
          tenantId: f.tenantId,
          branchId: f.branchId,
          ingredients: { create: { stockItemId: item.id, quantity: 50 } },
        },
      });
      const left = async () =>
        Number(
          (await prisma.stockItem.findUniqueOrThrow({ where: { id: item.id } }))
            .currentStock,
        );
      const o = await f.open([f.line("corba", 2)]);
      await f.status(o.id, "PREPARING");
      expect(await left()).toBe(900);
      await f.edit(o.id, { items: [f.line("corba", 3)] }).expect(200);
      expect(await left()).toBe(850);
      await f.edit(o.id, { items: [f.line("corba", 1)] }).expect(200);
      expect(await left()).toBe(950);
      await f.status(o.id, "CANCELLED");
      expect(await left()).toBe(1000);
      const quick = await f.open([f.line("corba")]);
      await f.pay(quick.id, 100).expect(201);
      expect(await left()).toBe(950);
    });

    it("silinen adisyon stoğu geri koyar ve masayı boşaltır", async () => {
      const o = await f.open([f.line("ayran", 4)]);
      await f.call("delete", `/orders/${o.id}`).expect(200);
      expect(await f.stock()).toBe(10);
      expect(await f.tableStatus()).toBe("AVAILABLE");
    });
  });

  describe("ödeme", () => {
    it("parça parça öder, fazlasını almaz, bitince masa boşalır", async () => {
      const o = await f.open([f.line("corba", 3)]);
      await f.pay(o.id, 100).expect(201);
      await f.pay(o.id, 250).expect(400);
      await f.assertConsistent(o.id);
      await f.pay(o.id, 200, { method: "CARD" }).expect(201);
      expect((await f.assertConsistent(o.id)).status).toBe("PAID");
      expect(await f.tableStatus()).toBe("AVAILABLE");
      await f.pay(o.id, 1).expect(400);
    });

    it("aynı anda iki kez basılan ödeme bir kez alınır", async () => {
      const o = await f.open([f.line("corba")]);
      const key = randomUUID();
      const res = await Promise.all(
        [0, 1, 2].map(() => f.pay(o.id, 100, { idempotencyKey: key })),
      );
      expect(res.map((r) => r.status)).toEqual([201, 201, 201]);
      expect(await prisma.payment.count()).toBe(1);
      await f.assertConsistent(o.id);
    });

    it("kısmi ödemeden sonra ürün eklenir; toplam alınanın altına inemez", async () => {
      const o = await f.open([f.line("corba", 3)]);
      await f.pay(o.id, 150).expect(201);
      await f
        .edit(o.id, { items: [f.line("corba", 3), f.line("cay")] })
        .expect(200);
      await f.edit(o.id, { items: [f.line("corba")] }).expect(409);
      const row = await f.get(o.id);
      await f.edit(o.id, { discount: 200 }).expect(409);
      await f
        .call("delete", `/orders/${o.id}/items/${lineOf(row, "corba")[0].id}`, {
          reason: "x",
        })
        .expect(409);
      expect(Number((await f.assertConsistent(o.id)).finalAmount)).toBe(320);
    });

    it("ödemesi alınmış adisyon iptal edilemez ve silinemez", async () => {
      const o = await f.open([f.line("corba", 2)]);
      await f.pay(o.id, 100).expect(201);
      const cancel = (path: string, body?: object) =>
        f.call("patch", path, { reason: "x" }).send(body);
      await cancel(`/orders/${o.id}/status`, { status: "CANCELLED" }).expect(
        409,
      );
      await cancel(`/kds/orders/${o.id}/cancel`).expect(409);
      await cancel(`/kds/orders/${o.id}/status`, {
        status: "CANCELLED",
      }).expect(409);
      await f.call("delete", `/orders/${o.id}`).expect(409);
      await f.pay(o.id, 100).expect(201);
      await cancel(`/orders/${o.id}/status`, { status: "CANCELLED" }).expect(
        409,
      );
      expect((await f.assertConsistent(o.id)).status).toBe("PAID");
    });

    it("ödeme almadan 'ödendi' yapılamaz", async () => {
      const o = await f.open([f.line("corba")]);
      await f.status(o.id, "PREPARING", "READY", "SERVED");
      for (const path of ["orders", "kds/orders"]) {
        await f
          .call("patch", `/${path}/${o.id}/status`)
          .send({ status: "PAID" })
          .expect(400);
      }
      expect((await f.get(o.id)).status).toBe("SERVED");
    });

    it("mutfak iptali masayı boşaltır", async () => {
      const o = await f.open([f.line("ayran", 2)]);
      await f
        .call("patch", `/kds/orders/${o.id}/cancel`, { reason: "bitti" })
        .expect(200);
      expect(await f.tableStatus()).toBe("AVAILABLE");
      expect(await f.stock()).toBe(10);
    });

    it("tamamı ikram ya da %100 indirimli adisyon ödemesiz kapanır", async () => {
      const free = await f.open([f.line("cay", 2, { complimentary: true })]);
      const disc = await f.open([f.line("corba")], {
        tableId: f.tables[1],
        discount: 100,
      });
      const open = await f.open([f.line("corba")], { tableId: f.tables[2] });
      const close = (id: string) =>
        f.call("post", `/orders/${id}/payments/close`);
      await close(free.id).expect(201);
      await close(disc.id).expect(201);
      await close(open.id).expect(400);
      expect((await f.assertConsistent(free.id)).status).toBe("PAID");
      expect((await f.assertConsistent(disc.id)).status).toBe("PAID");
      expect(await f.tableStatus(0)).toBe("AVAILABLE");
      expect(await f.tableStatus(2)).toBe("OCCUPIED");
    });

    it("servis şartı açıkken hazır ve servis edilmiş sipariş ödenir, bekleyen ödenmez", async () => {
      await f.settings({ requireServedForDineInPayment: true });
      const o = await f.open([f.line("corba", 2)]);
      await f.pay(o.id, 200).expect(400);
      await f
        .payItems(o.id, [{ orderItemId: o.orderItems[0].id, quantity: 1 }])
        .expect(400);
      await f
        .call("post", `/orders/${o.id}/payments/split`)
        .send({
          splitType: "CUSTOM",
          payments: [
            { amount: 100, method: "CASH" },
            { amount: 100, method: "CARD" },
          ],
        })
        .expect(400);
      await f.status(o.id, "PREPARING", "READY");
      await f.pay(o.id, 200).expect(201);
    });

    it("masa ikinci adisyonu kapanana kadar dolu kalır", async () => {
      const a = await f.open([f.line("corba")]);
      const b = await f.open([f.line("cay")]);
      await f.pay(a.id, 100).expect(201);
      expect(await f.tableStatus()).toBe("OCCUPIED");
      await f.pay(b.id, 20).expect(201);
      expect(await f.tableStatus()).toBe("AVAILABLE");
    });
  });

  describe("bölüşme", () => {
    const split = (id: string, amounts: number[], extra: object = {}) =>
      f.call("post", `/orders/${id}/payments/split`).send({
        splitType: "EQUAL",
        numberOfParts: amounts.length,
        payments: amounts.map((amount) => ({ amount, method: "CASH" })),
        ...extra,
      });

    it("eşit bölünür, kuruşu kuruşuna tutar, tekrar basılınca iki kez almaz", async () => {
      const o = await f.open([f.line("corba")]);
      const idempotencyKey = randomUUID();
      await split(o.id, [33.33, 33.33, 33.33], { idempotencyKey }).expect(201);
      // fark 1 kuruş: kabul edilir ve kapanır
      const again = await split(o.id, [33.33, 33.33, 33.33], {
        idempotencyKey,
      }).expect(201);
      expect(again.body.payments).toHaveLength(3);
      expect(again.body.orderFullyPaid).toBe(true);
      expect(await prisma.payment.count()).toBe(3);
      expect((await f.assertConsistent(o.id)).status).toBe("PAID");
    });

    it("kısmi ödemeden sonra yalnız kalan bölünür", async () => {
      const o = await f.open([f.line("corba", 3)]);
      await f.pay(o.id, 100).expect(201);
      await split(o.id, [150, 150]).expect(400);
      await split(o.id, [100, 100]).expect(201);
      expect((await f.assertConsistent(o.id)).status).toBe("PAID");
    });

    const settle = async (id: string) => {
      // Herkes sırayla kendi yediğini öder.
      for (let guard = 0; guard < 30; guard++) {
        const view = await f.payable(id);
        const next = view.items.find((i: any) => i.remainingQuantity > 0);
        if (!next) break;
        const r = await f.payItems(id, [
          { orderItemId: next.orderItemId, quantity: 1 },
        ]);
        expect(r.status).toBe(201);
        await f.assertConsistent(id);
      }
      const row = await f.assertConsistent(id);
      expect(row.status).toBe("PAID");
      return row;
    };

    it.each([
      ["düz", {}, {}],
      ["indirimli", {}, { discount: 77.77 }],
      [
        "kuver ve servisli",
        { coverChargePerGuest: 35, serviceChargePercent: 12.5 },
        { guestCount: 3 },
      ],
      [
        "kuver, servis ve indirimli",
        { coverChargePerGuest: 35, serviceChargePercent: 12.5 },
        { guestCount: 3, discount: 123.45 },
      ],
    ])("alman usulü tam kapanır: %s", async (_n, settings, extra) => {
      if (Object.keys(settings).length) await f.settings(settings);
      const o = await f.open(
        [
          f.kebap({
            quantity: 2,
            modifiers: [
              { modifierId: f.mod.az, quantity: 1 },
              { modifierId: f.mod.sos, quantity: 3 },
            ],
          }),
          f.line("corba", 3),
          f.line("cay", 1, { complimentary: true }),
          f.line("peynir", 1, { weightGrams: 333 }),
          f.menu("patates", { quantity: 2 }),
          f.menu("kola"),
        ],
        extra,
      );
      await settle(o.id);
      expect(await f.tableStatus()).toBe("AVAILABLE");
    });

    it("kuver ve servis ilk ödeyenden itibaren paylaşılır, son kişiye yıkılmaz", async () => {
      await f.settings({ coverChargePerGuest: 50, serviceChargePercent: 10 });
      const o = await f.open([f.line("corba", 2)], { guestCount: 2 });
      expect(Number(o.finalAmount)).toBe(320);
      const id = o.orderItems[0].id;
      const a = await f
        .payItems(o.id, [{ orderItemId: id, quantity: 1 }])
        .expect(201);
      expect(Number(a.body.payment.amount)).toBe(160);
      expect(a.body.orderFullyPaid).toBe(false);
      const b = await f
        .payItems(o.id, [{ orderItemId: id, quantity: 1 }])
        .expect(201);
      expect(Number(b.body.payment.amount)).toBe(160);
      expect(b.body.orderFullyPaid).toBe(true);
    });

    it("biri payını ödedikten sonra masa sipariş vermeye devam eder", async () => {
      const o = await f.open([f.kebap(), f.line("corba", 2)]);
      const corba = lineOf(o, "corba")[0].id;
      await f.payItems(o.id, [{ orderItemId: corba, quantity: 1 }]).expect(201);
      await f
        .edit(o.id, {
          items: [f.kebap(), f.line("corba", 2), f.line("cay", 2)],
        })
        .expect(200);
      // Ödenmiş çorba silinemez, ödenmemiş olan silinir.
      await f.edit(o.id, { items: [f.kebap(), f.line("cay", 2)] }).expect(409);
      await f
        .edit(o.id, { items: [f.kebap(), f.line("corba"), f.line("cay", 2)] })
        .expect(200);
      const row = await settle(o.id);
      expect(Number(row.finalAmount)).toBe(440);
    });

    it("önce nakit kısmi, sonra ürün bazlı ödeme fazlaya kaçmaz", async () => {
      const o = await f.open([f.line("corba", 3)]);
      await f.pay(o.id, 250).expect(201);
      const id = o.orderItems[0].id;
      const r = await f
        .payItems(o.id, [{ orderItemId: id, quantity: 1 }])
        .expect(201);
      // Alınan 250, kalan ürünlerin payını düşürür: 3 çorba birlikte 50.
      expect(Number(r.body.payment.amount)).toBe(16.67);
      expect(r.body.orderFullyPaid).toBe(false);
      const rest = await f
        .payItems(o.id, [{ orderItemId: id, quantity: 2 }])
        .expect(201);
      expect(Number(rest.body.payment.amount)).toBe(33.33);
      expect(rest.body.orderFullyPaid).toBe(true);
      expect((await f.assertConsistent(o.id)).status).toBe("PAID");
    });
  });

  describe("yemek kartı", () => {
    const invoices = (orderId: string) =>
      prisma.salesInvoice.findMany({
        where: { orderId },
        include: { items: true },
      });
    const autoInvoice = () =>
      prisma.accountingSettings.create({
        data: { tenantId: f.tenantId, autoGenerateInvoice: true },
      });

    it("her kart kendi adıyla kaydedilir ve adisyonu kapatır", async () => {
      for (const method of MEAL_VOUCHER_METHODS) {
        const o = await f.open([f.line("corba")]);
        await f.pay(o.id, 100, { method, transactionId: "SLIP-1" }).expect(201);
        const row = await f.assertConsistent(o.id);
        expect(row.status).toBe("PAID");
        expect(row.payments.map((p: any) => p.method)).toEqual([method]);
      }
      await f
        .pay((await f.open([f.line("corba")])).id, 100, { method: "YOKKART" })
        .expect(400);
    });

    it("kart bakiyesi yetmezse kalan başka yöntemle alınır, fazlası çekilemez", async () => {
      const o = await f.open([f.kebap(), f.line("corba")]);
      await f.pay(o.id, 250.5, { method: "SETCARD" }).expect(201);
      let row = await f.assertConsistent(o.id);
      expect(row.status).not.toBe("PAID");
      await f.pay(o.id, 150, { method: "MULTINET" }).expect(400);
      await f.pay(o.id, 100, { method: "MULTINET" }).expect(201);
      await f.pay(o.id, 49.5).expect(201);
      row = await f.assertConsistent(o.id);
      expect(row.status).toBe("PAID");
      expect(row.payments).toHaveLength(3);
    });

    it("bölüşmede ve ürün bazında da geçer", async () => {
      const a = await f.open([f.line("corba", 2)]);
      await f
        .call("post", `/orders/${a.id}/payments/split`)
        .send({
          splitType: "EQUAL",
          numberOfParts: 2,
          payments: [
            { amount: 100, method: "EDENRED" },
            { amount: 100, method: "CARD" },
          ],
        })
        .expect(201);
      expect((await f.assertConsistent(a.id)).status).toBe("PAID");
      const b = await f.open([f.line("corba", 2)]);
      const item = b.orderItems[0].id;
      for (const method of ["METROPOL", "SODEXO"]) {
        await f
          .payItems(b.id, [{ orderItemId: item, quantity: 1 }], { method })
          .expect(201);
      }
      expect((await f.assertConsistent(b.id)).status).toBe("PAID");
    });

    it("misafire yalnız yemek kartı dışında ödenen kısım faturalanır", async () => {
      await autoInvoice();
      const all = await f.open([f.line("corba")]);
      await f.pay(all.id, 100, { method: "MULTINET" }).expect(201);
      expect(await invoices(all.id)).toHaveLength(0);
      const manual = await f
        .call("post", `/sales-invoices/from-order/${all.id}`)
        .send({});
      expect(manual.status).toBe(400);
      expect(manual.body.message).toContain("kart firmasına");

      const mixed = await f.open([f.kebap(), f.line("kola", 2)]);
      await f.pay(mixed.id, 100, { method: "SETCARD" }).expect(201);
      await f.pay(mixed.id, 300).expect(201);
      const [inv, ...rest] = await invoices(mixed.id);
      expect(rest).toHaveLength(0);
      expect(Number(inv.totalAmount)).toBe(300);
      expect(inv.paymentMethod).toBe("CASH");
      expect(
        inv.items.reduce((s, i) => s + Math.round(Number(i.total) * 100), 0),
      ).toBe(30000);
    });

    it("ürün ürün ödenince kartla ödenen ürün faturada yer almaz", async () => {
      await autoInvoice();
      const o = await f.open([f.line("corba"), f.line("kola", 2)]);
      const id = (p: keyof AdisyonFixture["p"]) => lineOf(o, p)[0].id;
      await f
        .payItems(o.id, [{ orderItemId: id("corba"), quantity: 1 }], {
          method: "MULTINET",
        })
        .expect(201);
      expect(await invoices(o.id)).toHaveLength(0);
      await f.pay(o.id, 100).expect(201);
      const [inv, ...rest] = await invoices(o.id);
      expect(rest).toHaveLength(0);
      expect(Number(inv.totalAmount)).toBe(100);
      expect(inv.items.map((i) => i.description)).toEqual(["Kola"]);
    });

    it("kart ödemesi iade edilip nakit alınınca tamamı faturalanır", async () => {
      await autoInvoice();
      const o = await f.open([f.line("corba")]);
      const pay = await f.pay(o.id, 100, { method: "MULTINET" }).expect(201);
      await f
        .call("post", `/orders/${o.id}/payments/${pay.body.id}/refund`)
        .send({ reopen: true })
        .expect(201);
      await f.pay(o.id, 100).expect(201);
      const list = await invoices(o.id);
      expect(list).toHaveLength(1);
      expect(Number(list[0].totalAmount)).toBe(100);
    });

    it("Z raporunda kart kart ayrılır, nakde karışmaz", async () => {
      const o = await f.open([f.kebap(), f.line("corba")]);
      await f.pay(o.id, 150, { method: "SETCARD" }).expect(201);
      await f.pay(o.id, 50, { method: "MULTINET" }).expect(201);
      await f.pay(o.id, 200).expect(201);
      const res = await f
        .call("post", "/z-reports")
        .send({
          reportDate: new Date().toISOString().slice(0, 10),
          cashDrawerOpening: 0,
          cashDrawerClosing: 200,
        })
        .expect(201);
      expect(Number(res.body.cashPayments)).toBe(200);
      expect(Number(res.body.expectedCash)).toBe(200);
      expect(Number(res.body.mealCardPayments)).toBe(200);
      expect(res.body.mealCardBreakdown).toEqual([
        { method: "MULTINET", amount: 50, count: 1 },
        { method: "SETCARD", amount: 150, count: 1 },
      ]);
    });

    it("işletme kabul ettiği kartları seçer", async () => {
      await prisma.featureEntitlement.create({
        data: {
          tenantId: f.tenantId,
          scope: "tenant",
          key: "feature.posAccess",
          value: true,
          source: "test",
          validUntil: new Date(Date.now() + 600_000),
        },
      });
      const first = await f.call("get", "/pos-settings").expect(200);
      expect(first.body.mealCards).toEqual([
        "MULTINET",
        "SODEXO",
        "EDENRED",
        "SETCARD",
        "METROPOL",
      ]);
      const save = (mealCards: unknown) =>
        f.call("patch", "/pos-settings").send({ mealCards });
      expect(
        (await save(["SETCARD", "PAYE"]).expect(200)).body.mealCards,
      ).toEqual(["SETCARD", "PAYE"]);
      expect((await save([]).expect(200)).body.mealCards).toEqual([]);
      await save(["CASH"]).expect(400);
      await save(["PAYE", "PAYE"]).expect(400);
    });
  });

  describe("QR ödemesi sürerken", () => {
    const intent = (orderId: string, items: object[]) =>
      prisma.pendingSelfPayment.create({
        data: {
          merchantOid: `SP${randomUUID()}`,
          sessionId: "s",
          tenantId: f.tenantId,
          branchId: f.branchId,
          itemsByOrder: [{ orderId, items }] as never,
          amount: 1,
          expiresAt: new Date(Date.now() + 600_000),
        },
      });

    it("başka masanın bekleyen ödemesi varken de çift tahsilat engellenir", async () => {
      const a = await f.open([f.line("corba")]);
      const b = await f.open([f.line("corba")], { tableId: f.tables[1] });
      await intent(a.id, [{ orderItemId: a.orderItems[0].id, quantity: 1 }]);
      await intent(b.id, [{ orderItemId: b.orderItems[0].id, quantity: 1 }]);
      await f.pay(a.id, 100).expect(409);
      await f.pay(b.id, 100).expect(409);
    });

    it("misafirin ödediği ürün silinemez ama masaya ürün eklenebilir", async () => {
      const o = await f.open([f.line("corba"), f.line("cay")]);
      const corba = lineOf(o, "corba")[0].id;
      await intent(o.id, [{ orderItemId: corba, quantity: 1 }]);
      await f
        .edit(o.id, { items: [f.line("corba"), f.line("cay", 2)] })
        .expect(200);
      await f.edit(o.id, { items: [f.line("cay", 2)] }).expect(409);
      await f
        .edit(o.id, {
          items: [f.line("corba"), f.line("cay", 2)],
          discount: 10,
        })
        .expect(409);
    });
  });

  describe("misafir telefondan öder", () => {
    /** One diner at table `i`, with the restaurant's bank POS connected. */
    const diner = async (i = 0) => {
      const sessionId = randomUUID();
      await prisma.customerSession.create({
        data: {
          sessionId,
          tenantId: f.tenantId,
          tableId: f.tables[i],
          expiresAt: new Date(Date.now() + 3_600_000),
        },
      });
      const base = `/customer-orders/sessions/${sessionId}`;
      return {
        list: async () =>
          (await f.call("get", `${base}/payable-items`).expect(200)).body,
        intent: (items: object[]) =>
          f.call("post", `${base}/pay-intent`).send({ items }),
      };
    };
    const bankConfirms = (oid: string) =>
      app
        .get(SelfPayWebhookService, { strict: false })
        .handleWebhookSuccess(oid, "card");
    beforeEach(() => {
      jest
        .spyOn(app.get(MerchantGatewayService, { strict: false }), "load")
        .mockResolvedValue({ provider: "bank" } as never);
    });
    afterEach(() => jest.restoreAllMocks());

    it("menüyü tek tek, indirimli ve servisli hesapta kuruşu kuruşuna", async () => {
      await f.settings({
        enableCustomerSelfPay: true,
        coverChargePerGuest: 35,
        serviceChargePercent: 12.5,
      });
      const o = await f.open(
        [f.menu("kola", { quantity: 3 }), f.kebap({ quantity: 2 })],
        { guestCount: 3, discount: 99.99 },
      );
      const guest = await diner();
      for (let guard = 0; guard < 10; guard++) {
        const view = await guest.list();
        const items = view.orders.flatMap((x: any) => x.items);
        const next = items.find((x: any) => x.remainingQuantity > 0);
        if (!next) break;
        const r = await guest
          .intent([{ orderItemId: next.orderItemId, quantity: 1 }])
          .expect(201);
        // Banka onaylayana kadar kasa aynı ürünü ikinci kez tahsil edemez.
        await bankConfirms(r.body.merchantOid);
        const booked = await prisma.payment.findFirstOrThrow({
          where: { transactionId: r.body.merchantOid },
        });
        expect(Number(booked.amount)).toBe(Number(r.body.amount));
        await f.assertConsistent(o.id);
      }
      expect((await f.assertConsistent(o.id)).status).toBe("PAID");
      expect(await prisma.payment.count()).toBe(5);
    });

    it("banka onayı iki kez gelse de tek ödeme yazılır; onaysız sipariş ödenemez", async () => {
      await f.settings({ enableCustomerSelfPay: true });
      const o = await f.open([f.line("corba", 2)]);
      const guest = await diner();
      const r = await guest
        .intent([{ orderItemId: o.orderItems[0].id, quantity: 2 }])
        .expect(201);
      await bankConfirms(r.body.merchantOid);
      await bankConfirms(r.body.merchantOid);
      expect(await prisma.payment.count()).toBe(1);
      expect((await f.assertConsistent(o.id)).status).toBe("PAID");

      const waiting = await f.open([f.line("corba")]);
      await prisma.order.update({
        where: { id: waiting.id },
        data: { status: "PENDING_APPROVAL", requiresApproval: true },
      });
      await guest
        .intent([{ orderItemId: waiting.orderItems[0].id, quantity: 1 }])
        .expect(400);
    });
  });

  describe("iade", () => {
    const refund = (o: string, p: string, body: object = {}, waiter = false) =>
      f
        .call("post", `/orders/${o}/payments/${p}/refund`, { waiter })
        .send({ reason: "yanlış ödeme türü", ...body });

    it("yanlış alınan ödeme geri alınır, adisyon yeniden açılır ve doğru kapanır", async () => {
      const o = await f.open([f.line("ayran", 2)]);
      const p = await f.pay(o.id, 80, { method: "CARD" }).expect(201);
      await refund(o.id, p.body.id, {}, true).expect(403);
      await refund(o.id, p.body.id, { reopen: true }).expect(201);
      let row = await f.assertConsistent(o.id);
      expect(row.status).toBe("SERVED");
      expect(await f.tableStatus()).toBe("OCCUPIED");
      expect(await f.stock()).toBe(8);
      await refund(o.id, p.body.id).expect(400);
      await f.pay(o.id, 80).expect(201);
      row = await f.assertConsistent(o.id);
      expect(row.status).toBe("PAID");
      expect(await f.stock()).toBe(8);
    });

    it("tam iade adisyonu iptal eder, stoğu geri koyar", async () => {
      const o = await f.open([f.line("ayran", 2)]);
      const p = await f.pay(o.id, 80).expect(201);
      await refund(o.id, p.body.id).expect(201);
      expect((await f.assertConsistent(o.id)).status).toBe("CANCELLED");
      expect(await f.stock()).toBe(10);
    });

    it("bölüşülen adisyonda bir kişinin iadesi yalnız onun ürünlerini açar", async () => {
      const o = await f.open([f.kebap(), f.line("corba")]);
      const pays: string[] = [];
      for (const i of o.orderItems) {
        const r = await f
          .payItems(o.id, [{ orderItemId: i.id, quantity: 1 }])
          .expect(201);
        pays.push(r.body.payment.id);
      }
      await refund(o.id, pays[0]).expect(201);
      expect((await f.assertConsistent(o.id)).status).toBe("SERVED");
      const view = await f.payable(o.id);
      expect(
        view.items.filter((i: any) => i.remainingQuantity > 0),
      ).toHaveLength(1);
      await f.pay(o.id, Number(view.remainingAmount)).expect(201);
      expect((await f.assertConsistent(o.id)).status).toBe("PAID");
    });

    it("zarar yazma geri alınıp yeniden yapılabilir", async () => {
      const o = await f.open([f.line("corba")]);
      const w = () =>
        f
          .call("post", `/orders/${o.id}/payments/write-off`)
          .send({ reason: "kaçtı" })
          .expect(201);
      const first = await w();
      await refund(o.id, first.body.payment.id, { reopen: true }).expect(201);
      const second = await w();
      expect(second.body.payment.id).not.toBe(first.body.payment.id);
      expect((await f.assertConsistent(o.id)).status).toBe("PAID");
    });
  });

  describe("masa taşıma", () => {
    const move = (from: number, to: number) =>
      f.call("post", "/orders/transfer-table").send({
        sourceTableId: f.tables[from],
        targetTableId: f.tables[to],
      });

    it("bütün adisyonlar ve kısmi ödemeler yeni masaya gider", async () => {
      const a = await f.open([f.line("corba", 2)]);
      const b = await f.open([f.line("cay")]);
      await prisma.order.update({
        where: { id: b.id },
        data: { status: "PENDING_APPROVAL", requiresApproval: true },
      });
      await f.pay(a.id, 100).expect(201);
      await move(0, 1).expect(201);
      expect((await f.get(a.id)).table.number).toBe("2");
      expect((await f.get(b.id)).table.number).toBe("2");
      expect(await f.tableStatus(0)).toBe("AVAILABLE");
      expect(await f.tableStatus(1)).toBe("OCCUPIED");
      await f.pay(a.id, 100).expect(201);
      expect((await f.assertConsistent(a.id)).status).toBe("PAID");
    });
  });

  // Tekrarlanabilir rastgelelik. Daha geniş tarama: ADISYON_SEEDS="4,5,6".
  const seeds = (process.env.ADISYON_SEEDS ?? "20261222,7,42")
    .split(",")
    .map(Number);
  it.each(seeds)(
    "rastgele 60 işlemde bile adisyon hep tutar (%i)",
    async (start) => {
      await f.settings({
        coverChargePerGuest: 12.5,
        serviceChargePercent: 7.5,
      });
      await prisma.product.update({
        where: { id: f.p.ayran },
        data: { currentStock: 1000 },
      });
      let seed = start;
      const rnd = (n: number) => {
        seed = (seed * 1103515245 + 12345) % 2147483648;
        return Math.floor((seed / 2147483648) * n);
      };
      const pool = () => [
        f.kebap({ quantity: 1 + rnd(3) }),
        f.kebap({
          modifiers: [
            { modifierId: f.mod.cok, quantity: 1 },
            { modifierId: f.mod.sos, quantity: 1 + rnd(3) },
          ],
        }),
        f.line("cay", 1 + rnd(4)),
        f.line("cay", 1, { complimentary: true }),
        f.line("ayran", 1 + rnd(2)),
        f.line("peynir", 1, { weightGrams: 111 + rnd(700) }),
        f.menu(rnd(2) ? "kola" : "patates", { quantity: 1 + rnd(2) }),
        f.line("corba", 1, { notes: "tuzsuz" }),
        f.line("corba", 1 + rnd(2), { held: true, course: 2 }),
      ];
      const first = () => [f.line("corba", 2)];
      let items: any[] = first();
      let o = await f.open(items, { guestCount: 2 });
      const all = [o.id];
      let table = 0;
      let ok = 0;
      const log: string[] = [];
      for (let step = 0; step < 60; step++) {
        const action = rnd(10);
        let res: any;
        if (action <= 3) {
          let next = items
            .filter(() => rnd(6) > 0)
            .map((i) =>
              rnd(4) === 0 && !i.weightGrams
                ? { ...i, quantity: Math.max(1, i.quantity + rnd(3) - 1) }
                : i,
            );
          if (rnd(3) > 0 || next.length === 0) next = [...next, pool()[rnd(9)]];
          res = await f.edit(o.id, {
            items: next,
            guestCount: rnd(5),
            ...(rnd(4) === 0 ? { discount: rnd(4000) / 100 } : {}),
          });
          if (res.status === 200) items = next;
        } else if (action === 4) {
          res = await f.pay(o.id, 1 + rnd(9000) / 100);
        } else if (action === 5) {
          const due = Math.round(
            Number((await f.payable(o.id)).remainingAmount) * 100,
          );
          const part = Math.floor(due / 3);
          res = await f.call("post", `/orders/${o.id}/payments/split`).send({
            splitType: "EQUAL",
            numberOfParts: 3,
            payments: [part, part, due - 2 * part].map((c) => ({
              amount: c / 100,
              method: "CASH",
            })),
          });
        } else if (action === 6) {
          const pays = await prisma.payment.findMany({
            where: { orderId: o.id, status: "COMPLETED" },
            orderBy: { createdAt: "asc" },
          });
          if (pays.length === 0) continue;
          res = await f
            .call(
              "post",
              `/orders/${o.id}/payments/${pays[rnd(pays.length)].id}/refund`,
            )
            .send({ reason: "deneme", reopen: true });
        } else if (action === 7) {
          const to = (table + 1) % 3;
          res = await f.call("post", "/orders/transfer-table").send({
            sourceTableId: f.tables[table],
            targetTableId: f.tables[to],
          });
          if (res.status < 300) table = to;
        } else {
          const view = await f.payable(o.id);
          const open = view.items.filter((i: any) => i.remainingQuantity > 0);
          if (open.length === 0) continue;
          const it = open[rnd(open.length)];
          res = await f.payItems(o.id, [
            {
              orderItemId: it.orderItemId,
              quantity: 1 + rnd(it.remainingQuantity),
            },
          ]);
        }
        log.push(
          `${step}:${action}:${res.status}:${res.status >= 300 ? res.body?.message : ""}`,
        );
        if (![200, 201, 400, 409].includes(res.status)) {
          throw new Error(log.slice(-5).join("\n"));
        }
        if (res.status < 300) ok++;
        const row = await f.assertConsistent(o.id);

        // Stok: iptal edilmeyen adisyonlardaki ayran kadar düşmüş olmalı.
        const sold = await prisma.orderItem.aggregate({
          _sum: { quantity: true },
          where: {
            productId: f.p.ayran,
            order: { id: { in: all }, status: { not: "CANCELLED" } },
          },
        });
        expect(await f.stock()).toBe(1000 - (sold._sum.quantity ?? 0));

        // Kapanan adisyonun üçte ikisi kapalı kalır, kalanı iade ile açılabilir.
        if (row.status === "PAID" && rnd(3) > 0) {
          expect(await f.tableStatus(table)).toBe("AVAILABLE");
          items = first();
          o = await f.open(items, { guestCount: 2, tableId: f.tables[table] });
          all.push(o.id);
        }
      }
      if (process.env.ADISYON_SEEDS)
        process.stdout.write(log.join("\n") + "\n");
      expect(ok).toBeGreaterThan(20);
    },
    60_000,
  );
});
