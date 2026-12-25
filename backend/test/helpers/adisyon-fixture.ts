import { INestApplication } from "@nestjs/common";
import request from "supertest";
import * as bcrypt from "bcryptjs";
import { randomUUID } from "node:crypto";
import { PrismaService } from "../../src/prisma/prisma.service";
import { loginAs, seedLiveTenant } from "./e2e-db";

/**
 * A small restaurant with one of everything a bill (adisyon) can contain:
 * plain, optioned, weighed, stock-tracked and combo products. Tests drive it
 * over HTTP exactly as the POS does.
 */
export class AdisyonFixture {
  tenantId!: string;
  branchId!: string;
  token!: string;
  waiterToken!: string;
  waiterId!: string;
  tables: string[] = [];
  p!: Record<
    | "corba" // 100
    | "kebap" // 300, options
    | "cay" // 20
    | "ayran" // 40, stock-tracked
    | "peynir" // 600 per kg
    | "burger" // 200
    | "patates" // 60
    | "kola" // 50
    | "menu", // combo 250: burger + patates|kola
    string
  >;
  mod!: Record<"az" | "cok" | "lavas" | "sos", string>;
  combo!: Record<"ana" | "yan", string>;

  constructor(
    readonly app: INestApplication,
    readonly prisma: PrismaService,
  ) {}

  async seed(): Promise<this> {
    const t = await seedLiveTenant(this.prisma);
    this.tenantId = t.tenantId;
    this.branchId = t.branchId;
    const waiter = await this.prisma.user.create({
      data: {
        email: `garson-${randomUUID()}@example.com`,
        password: bcrypt.hashSync("Passw0rd1", 4),
        firstName: "Gül",
        lastName: "Garson",
        role: "WAITER",
        tenantId: t.tenantId,
        primaryBranchId: t.branchId,
        emailVerified: true,
        branchAssignments: {
          create: { branchId: t.branchId, tenantId: t.tenantId } as never,
        },
      },
    });
    this.waiterId = waiter.id;
    this.token = await loginAs(this.app, t.email, t.password);
    this.waiterToken = await loginAs(this.app, waiter.email, "Passw0rd1");

    this.tables = [];
    for (const number of ["1", "2", "3"]) {
      const row = await this.prisma.table.create({
        data: {
          number,
          capacity: 4,
          tenantId: t.tenantId,
          branchId: t.branchId,
        },
      });
      this.tables.push(row.id);
    }
    const cat = await this.prisma.category.create({
      data: { name: "Menü", tenantId: t.tenantId },
    });
    const product = async (name: string, price: number, extra: object = {}) =>
      (
        await this.prisma.product.create({
          data: {
            name,
            price,
            categoryId: cat.id,
            tenantId: t.tenantId,
            ...extra,
          },
        })
      ).id;
    this.p = {
      corba: await product("Çorba", 100),
      kebap: await product("Kebap", 300),
      cay: await product("Çay", 20),
      ayran: await product("Ayran", 40, {
        stockTracked: true,
        currentStock: 10,
      }),
      peynir: await product("Peynir", 600, { soldByWeight: true }),
      burger: await product("Burger", 200),
      patates: await product("Patates", 60),
      kola: await product("Kola", 50, { taxRate: 20 }),
      menu: await product("Burger Menü", 250, { productType: "COMBO" }),
    };
    const group = async (name: string, extra: object) =>
      this.prisma.modifierGroup.create({
        data: {
          name,
          displayName: name,
          tenantId: t.tenantId,
          productMappings: { create: { productId: this.p.kebap } },
          ...extra,
        } as never,
      });
    const pisme = await group("Pişme", {
      isRequired: true,
      minSelections: 1,
      maxSelections: 1,
    });
    const ek = await group("Ekstra", { selectionType: "MULTIPLE" });
    const mod = async (name: string, groupId: string, priceAdjustment = 0) =>
      (
        await this.prisma.modifier.create({
          data: {
            name,
            displayName: name,
            groupId,
            priceAdjustment,
            tenantId: t.tenantId,
          },
        })
      ).id;
    this.mod = {
      az: await mod("Az pişmiş", pisme.id),
      cok: await mod("Çok pişmiş", pisme.id),
      lavas: await mod("Ekstra lavaş", ek.id, 15),
      sos: await mod("Acı sos", ek.id, 5),
    };
    const slot = async (name: string, items: string[], order: number) =>
      (
        await this.prisma.comboGroup.create({
          data: {
            name,
            displayOrder: order,
            comboProductId: this.p.menu,
            tenantId: t.tenantId,
            items: {
              create: items.map((componentProductId, i) => ({
                componentProductId,
                isDefault: i === 0,
                tenantId: t.tenantId,
              })),
            },
          } as never,
        })
      ).id;
    this.combo = {
      ana: await slot("Ana", [this.p.burger], 0),
      yan: await slot("Yan", [this.p.patates, this.p.kola], 1),
    };
    return this;
  }

  settings(data: object) {
    return this.prisma.posSettings.create({
      data: { tenantId: this.tenantId, branchId: null, ...data },
    });
  }

  call(
    method: "get" | "post" | "put" | "patch" | "delete",
    path: string,
    opts: { waiter?: boolean; reason?: string; pin?: string } = {},
  ) {
    let r = request(this.app.getHttpServer())
      [method](`/api${path}`)
      .set("Authorization", `Bearer ${opts.waiter ? this.waiterToken : this.token}`)
      .set("X-Branch-Id", this.branchId);
    if (opts.reason !== undefined) {
      r = r.set("x-action-reason", encodeURIComponent(opts.reason));
    }
    if (opts.pin) r = r.set("x-approval-pin", opts.pin);
    return r;
  }

  kebap(extra: object = {}) {
    return {
      productId: this.p.kebap,
      quantity: 1,
      modifiers: [{ modifierId: this.mod.az, quantity: 1 }],
      ...extra,
    };
  }

  menu(yan: "patates" | "kola" = "patates", extra: object = {}) {
    return {
      productId: this.p.menu,
      quantity: 1,
      comboSelections: [
        { groupId: this.combo.ana, componentProductId: this.p.burger },
        { groupId: this.combo.yan, componentProductId: this.p[yan] },
      ],
      ...extra,
    };
  }

  line(product: keyof AdisyonFixture["p"], quantity = 1, extra: object = {}) {
    return { productId: this.p[product], quantity, ...extra };
  }

  /** Open a bill; on table 1 unless told otherwise. */
  async open(items: object[], extra: object = {}): Promise<any> {
    const res = await this.call("post", "/orders", { reason: "test" }).send({
      type: "DINE_IN",
      tableId: this.tables[0],
      items,
      ...extra,
    });
    if (res.status !== 201) {
      throw new Error(`open failed ${res.status}: ${JSON.stringify(res.body)}`);
    }
    return res.body;
  }

  edit(id: string, body: object, opts: { waiter?: boolean; reason?: string } = {}) {
    return this.call("patch", `/orders/${id}`, { reason: "test", ...opts }).send(
      body,
    );
  }

  pay(id: string, amount: number, extra: object = {}) {
    return this.call("post", `/orders/${id}/payments`).send({
      amount,
      method: "CASH",
      ...extra,
    });
  }

  payItems(id: string, items: object[], extra: object = {}) {
    return this.call("post", `/orders/${id}/payments/items`).send({
      method: "CASH",
      items,
      ...extra,
    });
  }

  async get(id: string): Promise<any> {
    return (await this.call("get", `/orders/${id}`).expect(200)).body;
  }

  async payable(id: string): Promise<any> {
    return (
      await this.call("get", `/orders/${id}/payments/payable-items`).expect(200)
    ).body;
  }

  async status(id: string, ...statuses: string[]) {
    for (const status of statuses) {
      await this.call("patch", `/orders/${id}/status`, { reason: "test" })
        .send({ status })
        .expect(200);
    }
  }

  async tableStatus(i = 0): Promise<string> {
    return (
      await this.prisma.table.findUniqueOrThrow({
        where: { id: this.tables[i] },
      })
    ).status;
  }

  async stock(product: "ayran" | "peynir" = "ayran"): Promise<number> {
    const row = await this.prisma.product.findUniqueOrThrow({
      where: { id: this.p[product] },
    });
    return Number(row.currentStock);
  }

  /**
   * The rules every bill must satisfy at any moment, whatever was done to it:
   * lines add up to the total, the tax is inside it, never more collected
   * than owed, a closed bill is exactly settled, and no orphan combo lines.
   */
  async assertConsistent(id: string): Promise<any> {
    const o = await this.prisma.order.findUniqueOrThrow({
      where: { id },
      include: {
        orderItems: {
          include: { modifiers: true, orderItemPayments: true },
        },
        payments: { where: { status: "COMPLETED" } },
      },
    });
    const c = (v: unknown) => Math.round(Number(v) * 100);
    const items = o.orderItems.reduce((s, i) => s + c(i.subtotal), 0);
    const charges = c(o.coverCharge) + c(o.serviceCharge) + c(o.deliveryFee);
    expect(c(o.totalAmount)).toBe(items + charges);
    expect(c(o.finalAmount)).toBe(c(o.totalAmount) - c(o.discount));
    expect(c(o.discount)).toBeLessThanOrEqual(items);
    expect(c(o.finalAmount)).toBeGreaterThanOrEqual(0);
    expect(c(o.taxAmount)).toBeLessThanOrEqual(c(o.finalAmount));
    for (const i of o.orderItems) {
      expect(c(i.subtotal)).toBe(
        i.quantity * (c(i.unitPrice) + c(i.modifierTotal)),
      );
      const paid = i.orderItemPayments.reduce((s, a) => s + a.quantity, 0);
      expect(paid).toBeLessThanOrEqual(i.quantity);
      if (i.parentOrderItemId) {
        expect(o.orderItems.some((x) => x.id === i.parentOrderItemId)).toBe(
          true,
        );
      }
    }
    const paid = o.payments.reduce((s, p) => s + c(p.amount), 0);
    expect(paid).toBeLessThanOrEqual(c(o.finalAmount) + 1);
    if (o.status === "PAID") {
      expect(Math.abs(paid - c(o.finalAmount))).toBeLessThanOrEqual(1);
    }
    return o;
  }
}
