import { FloorElementType } from "../tables/dto/floor-element.dto";
import { FloorZoneKind } from "../tables/dto/floor-zone.dto";
import {
  mockPrismaClient,
  MockPrismaClient,
} from "../../common/test/prisma-mock.service";
import {
  DEMO_BRANCHES,
  DemoZone,
  openedToday,
  restoreDemoRestaurant,
} from "./demo-restaurant";

interface Box {
  name: string;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

const { WALL, DOOR, WINDOW, STAIRS, BAR, KITCHEN, PLANT } = FloorElementType;
/** Room for somebody sitting at the edge of a table. */
const SEAT = 0.45;

const boxOf = (
  name: string,
  x: number,
  y: number,
  width: number,
  depth: number,
): Box => ({ name, x0: x, y0: y, x1: x + width, y1: y + depth });
const overlap = (a: Box, b: Box) =>
  a.x0 < b.x1 - 1e-6 &&
  b.x0 < a.x1 - 1e-6 &&
  a.y0 < b.y1 - 1e-6 &&
  b.y0 < a.y1 - 1e-6;
const inside = (a: Box, b: Box) =>
  a.x0 >= b.x0 - 1e-6 &&
  a.y0 >= b.y0 - 1e-6 &&
  a.x1 <= b.x1 + 1e-6 &&
  a.y1 <= b.y1 + 1e-6;

const tablesOf = (z: DemoZone) =>
  z.tables.map((t, i) =>
    boxOf(
      `table ${i + 1}`,
      t.x - t.width / 2 - SEAT,
      t.y - t.depth / 2 - SEAT,
      t.width + 2 * SEAT,
      t.depth + 2 * SEAT,
    ),
  );
const elementsOf = (z: DemoZone, ...types: FloorElementType[]) =>
  z.elements
    .filter((e) => types.includes(e.type))
    .map((e) => boxOf(e.type, e.x, e.y, e.width, e.depth));

const zones = DEMO_BRANCHES.flatMap((b) =>
  b.zones.map((zone): [string, DemoZone] => [`${b.name} ${zone.name}`, zone]),
);

describe("the demo restaurant's plan", () => {
  it.each(zones)("%s: everything stands inside the zone", (_, z) => {
    const room = boxOf("zone", 0, 0, z.width, z.depth);
    const all = elementsOf(z, ...Object.values(FloorElementType));
    for (const b of [...tablesOf(z), ...all]) {
      expect({ [b.name]: inside(b, room) }).toEqual({ [b.name]: true });
    }
  });

  it.each(zones)("%s: guests can sit down at every table", (_, z) => {
    const tables = tablesOf(z);
    const solid = elementsOf(z, WALL, STAIRS, BAR, KITCHEN, PLANT);
    tables.forEach((t, i) => {
      const hit = [...tables.slice(i + 1), ...solid].filter((o) =>
        overlap(t, o),
      );
      expect({ [t.name]: hit.map((h) => h.name) }).toEqual({ [t.name]: [] });
    });
  });

  it.each(zones)("%s: doors and windows sit in a wall, apart", (_, z) => {
    const walls = elementsOf(z, WALL);
    const openings = elementsOf(z, DOOR, WINDOW);
    openings.forEach((o, i) => {
      expect(walls.some((w) => inside(o, w))).toBe(true);
      expect(openings.slice(i + 1).some((other) => overlap(o, other))).toBe(
        false,
      );
    });
  });

  it("stands on the map, each branch at its own place", () => {
    const places = DEMO_BRANCHES.map((b) => `${b.latitude},${b.longitude}`);
    expect(new Set(places).size).toBe(DEMO_BRANCHES.length);
    // Istanbul.
    for (const b of DEMO_BRANCHES) {
      expect(b.latitude).toBeCloseTo(41, 0);
      expect(b.longitude).toBeCloseTo(29, 0);
    }
  });

  it("puts zones of a storey side by side and storeys on top of each other", () => {
    for (const b of DEMO_BRANCHES) {
      const placed = b.zones.map((z) => ({
        z,
        box: boxOf(z.name, z.originX, 0, z.width, z.depth),
      }));
      placed.forEach((p, i) => {
        for (const o of placed.slice(i + 1)) {
          if (o.z.level === p.z.level) {
            expect(overlap(p.box, o.box)).toBe(false);
          }
        }
        // Nothing upstairs hangs over the street.
        if (p.z.level > 0) {
          const under = placed.filter(
            (o) =>
              o.z.level === p.z.level - 1 && o.z.kind === FloorZoneKind.INDOOR,
          );
          const roof = boxOf(
            "roof",
            Math.min(...under.map((u) => u.box.x0)),
            0,
            Math.max(...under.map((u) => u.box.x1)),
            Math.max(...under.map((u) => u.box.y1)),
          );
          expect(inside(p.box, roof)).toBe(true);
        }
      });
    }
  });

  it("shows every state of a table, and every call", () => {
    const [main] = DEMO_BRANCHES;
    const tables = main.zones.flatMap((z) => z.tables);
    expect(tables.some((t) => t.reserved)).toBe(true);
    expect(tables.some((t) => !t.reserved && !t.party)).toBe(true);
    expect(tables.every((t) => !(t.reserved && t.party))).toBe(true);
    const parties = tables.flatMap((t) => (t.party ? [t.party] : []));
    expect(new Set(parties.map((p) => p.status)).size).toBe(5);
    expect(parties.some((p) => p.call === "WAITER")).toBe(true);
    expect(parties.some((p) => p.call && p.call !== "WAITER")).toBe(true);
    for (const t of tables) {
      expect(t.party?.guests ?? 0).toBeLessThanOrEqual(t.seats);
    }
  });
});

describe("openedToday", () => {
  // Istanbul is three hours ahead of UTC, all year.
  const istanbul = (time: string) => new Date(`2026-12-22T${time}:00+03:00`);

  it("spreads the bills from the opening hour until now", () => {
    const now = istanbul("18:00");
    const at = openedToday(now, 24);
    expect(at[0]).toEqual(istanbul("09:00"));
    expect(at).toHaveLength(26);
    expect(at.every((d) => d.getTime() < now.getTime())).toBe(true);
  });

  it("has more of them the more tables there are", () => {
    const now = istanbul("18:00");
    expect(openedToday(now, 9).length).toBeLessThan(
      openedToday(now, 24).length,
    );
  });

  it.each(["00:01", "00:20", "03:00", "08:55", "09:01", "23:59"])(
    "never leaves today at %s",
    (time) => {
      const now = istanbul(time);
      for (const at of openedToday(now, 24)) {
        expect(at.getTime()).toBeGreaterThanOrEqual(
          istanbul("00:00").getTime(),
        );
        expect(at.getTime()).toBeLessThanOrEqual(now.getTime());
      }
    },
  );
});

describe("restoreDemoRestaurant", () => {
  const now = new Date("2026-12-22T18:00:00+03:00");
  let tx: MockPrismaClient;
  let done: string[];

  const rows = (model: { createMany: unknown }) =>
    (model.createMany as jest.Mock).mock.calls.flatMap((c) => c[0].data);

  beforeEach(async () => {
    tx = mockPrismaClient();
    done = [];
    const note = (name: string, result?: (args: any) => unknown) =>
      jest.fn((args: any) => {
        done.push(name);
        return Promise.resolve(result?.(args) ?? { count: 0 });
      });
    let id = 0;
    const next = (kind: string) => () => ({ id: `${kind}-${++id}` });
    (tx.product.findMany as jest.Mock).mockResolvedValue(
      [245, 210, 65, 120, 35].map((price, i) => ({ id: `p-${i}`, price })),
    );
    (tx.branch.upsert as jest.Mock).mockImplementation(
      note("branch.upsert", (a) => ({
        id: a.where.tenantId_code.code,
      })),
    );
    (tx.floorZone.create as jest.Mock).mockImplementation(
      note("floorZone.create", next("zone")),
    );
    (tx.table.upsert as jest.Mock).mockImplementation(
      note("table.upsert", next("table")),
    );
    (tx.order.deleteMany as jest.Mock).mockImplementation(note("order.wipe"));
    (tx.payment.deleteMany as jest.Mock).mockImplementation(
      note("payment.wipe"),
    );
    (tx.orderItem.deleteMany as jest.Mock).mockImplementation(
      note("orderItem.wipe"),
    );
    (tx.orderItemPayment.deleteMany as jest.Mock).mockImplementation(
      note("orderItemPayment.wipe"),
    );
    (tx.reservation.deleteMany as jest.Mock).mockImplementation(
      note("reservation.wipe"),
    );
    (tx.table.deleteMany as jest.Mock).mockImplementation(note("table.wipe"));
    await restoreDemoRestaurant(tx, "tenant", "admin", now);
  });

  it("draws both branches in centimetres", () => {
    expect(tx.floorZone.create).toHaveBeenCalledTimes(zones.length);
    const first = (tx.floorZone.create as jest.Mock).mock.calls[0][0].data;
    expect(first).toMatchObject({
      name: "Salon",
      branchId: "MAIN",
      canvasWidth: 1400,
      canvasHeight: 900,
      unitsPerMeter: 100,
    });
    expect(rows(tx.floorElement)).toHaveLength(
      zones.reduce((n, [, z]) => n + z.elements.length, 0),
    );
    expect(tx.table.upsert).toHaveBeenCalledTimes(
      zones.reduce((n, [, z]) => n + z.tables.length, 0),
    );
  });

  it("clears what points at an order or a table before the thing itself", () => {
    const before = (a: string, b: string) =>
      expect(done.indexOf(a)).toBeLessThan(done.indexOf(b));
    // An item paid on its own keeps its order item, and that its order.
    before("orderItemPayment.wipe", "orderItem.wipe");
    before("orderItemPayment.wipe", "payment.wipe");
    before("orderItem.wipe", "order.wipe");
    // Deleting a table would take the branch off the orders and reservations
    // that still point at it.
    before("order.wipe", "table.wipe");
    before("reservation.wipe", "table.wipe");
  });

  it("only removes tables that are not the demo's own", () => {
    const where = (tx.table.deleteMany as jest.Mock).mock.calls.map(
      (c) => c[0].where,
    );
    expect(where).toHaveLength(DEMO_BRANCHES.length);
    where.forEach((w, i) => {
      const own = DEMO_BRANCHES[i].zones.flatMap((z) => z.tables);
      expect(w).toMatchObject({
        tenantId: "tenant",
        branchId: DEMO_BRANCHES[i].code,
      });
      expect(w.number.notIn).toEqual(own.map((_, n) => String(n + 1)));
    });
  });

  it("gives an occupied table its order, and no other table one", () => {
    const tables = (tx.table.upsert as jest.Mock).mock.calls.map(
      (c) => c[0].create.status,
    );
    const open = rows(tx.order).filter((o) => o.status !== "PAID");
    expect(open).toHaveLength(tables.filter((s) => s === "OCCUPIED").length);
    expect(new Set(open.map((o) => o.tableId)).size).toBe(open.length);
    for (const o of open) {
      expect(o.createdAt.getTime()).toBeLessThan(now.getTime());
    }
  });

  it("adds every bill up", () => {
    const items = rows(tx.orderItem);
    const orders = rows(tx.order);
    for (const o of orders) {
      const own = items.filter((i) => i.orderId === o.id);
      expect(own.length).toBeGreaterThan(0);
      expect(own.reduce((sum, i) => sum + i.subtotal, 0)).toBe(o.finalAmount);
    }
    const paid = orders.filter((o) => o.status === "PAID");
    const payments = rows(tx.payment);
    expect(payments).toHaveLength(paid.length);
    for (const p of payments) {
      expect(p.amount).toBe(paid.find((o) => o.id === p.orderId).finalAmount);
      expect(p.paidAt.getTime()).toBeLessThanOrEqual(now.getTime());
    }
    expect(new Set(orders.map((o) => o.orderNumber)).size).toBe(orders.length);
  });

  it("sold a little less yesterday, and less in the smaller branch", () => {
    const paid = rows(tx.order).filter((o) => o.status === "PAID");
    const midnight = new Date("2026-12-22T00:00:00+03:00").getTime();
    const sales = (branchId: string, today: boolean) =>
      paid
        .filter(
          (o) =>
            o.branchId === branchId &&
            o.createdAt.getTime() >= midnight === today,
        )
        .reduce((sum, o) => sum + o.finalAmount, 0);
    for (const { code } of DEMO_BRANCHES) {
      expect(sales(code, false)).toBeGreaterThan(0);
      expect(sales(code, true)).toBeGreaterThan(sales(code, false));
    }
    expect(sales("KADIKOY", true)).toBeLessThan(sales("MAIN", true));
  });

  it("has bookings for today and the coming days, one party to a table", () => {
    const booked = rows(tx.reservation);
    expect(booked.length).toBeGreaterThan(zones.length);
    expect(new Set(booked.map((r: any) => r.reservationNumber)).size).toBe(
      booked.length,
    );
    const seats = booked.map(
      (r: any) => `${r.branchId} ${r.date.toISOString()} ${r.tableId}`,
    );
    expect(new Set(seats).size).toBe(booked.length);
    for (const r of booked) {
      expect(r.tableId).toBeTruthy();
      // Approving one must not text a stranger.
      expect(r.customerPhone ?? r.customerEmail).toBeUndefined();
    }
  });

  it("restores the plan even when a visitor emptied the menu", async () => {
    const empty = mockPrismaClient();
    (empty.product.findMany as jest.Mock).mockResolvedValue([]);
    (empty.branch.upsert as jest.Mock).mockResolvedValue({ id: "b" });
    (empty.floorZone.create as jest.Mock).mockResolvedValue({ id: "z" });
    (empty.table.upsert as jest.Mock).mockResolvedValue({ id: "t" });
    await restoreDemoRestaurant(empty, "tenant", "admin", now);
    expect(empty.floorZone.create).toHaveBeenCalledTimes(zones.length);
    expect(rows(empty.order)).toEqual([]);
  });
});
