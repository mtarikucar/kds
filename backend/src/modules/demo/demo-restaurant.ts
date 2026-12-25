import { Prisma } from "@prisma/client";
import { includedTax } from "../orders/services/order-charges.calculator";
import { randomUUID } from "crypto";
import {
  OrderStatus,
  OrderType,
  PaymentMethod,
  PaymentStatus,
  TableStatus,
} from "../../common/constants/order-status.enum";
import {
  getTenantDateKey,
  getTenantMidnight,
} from "../../common/helpers/timezone.helper";
import { ReservationStatus } from "../reservations/constants/reservation-status.enum";
import { FloorElementType } from "../tables/dto/floor-element.dto";
import {
  FloorMaterial,
  FloorThemeDto,
  FloorZoneKind,
  FurnitureStyle,
} from "../tables/dto/floor-zone.dto";
import { TableShape } from "../tables/dto/table-spatial.dto";

/**
 * The demo restaurant as data: two branches in Istanbul, drawn to scale and
 * caught in the middle of a busy service. `restoreDemoRestaurant` puts all of
 * it back the way it stands here, whatever visitors did to it.
 *
 * Everything is in metres; one unit of a stored plan is a centimetre.
 */
const UNITS_PER_METER = 100;
const TIMEZONE = "Europe/Istanbul";

/** A table's guests: what they ordered, and what they are waiting for. */
interface Party {
  status: OrderStatus;
  guests: number;
  minutes: number;
  call?: "WAITER" | PaymentMethod.CASH | PaymentMethod.CARD;
}

export interface DemoTable {
  seats: number;
  shape: TableShape;
  /** Centre of the table. */
  x: number;
  y: number;
  width: number;
  depth: number;
  reserved?: boolean;
  party?: Party;
}

export interface DemoElement {
  type: FloorElementType;
  x: number;
  y: number;
  width: number;
  depth: number;
  /** Only for walls lower than the room. */
  height?: number;
}

export interface DemoZone {
  name: string;
  kind: FloorZoneKind;
  level: number;
  /** Where it starts in the building, from the left. */
  originX: number;
  width: number;
  depth: number;
  theme: FloorThemeDto;
  elements: DemoElement[];
  tables: DemoTable[];
}

export interface DemoBranch {
  code: string;
  name: string;
  latitude: number;
  longitude: number;
  zones: DemoZone[];
}

const { WALL, DOOR, WINDOW, STAIRS, BAR, KITCHEN, PLANT, DECOR } =
  FloorElementType;
const { PENDING_APPROVAL, PENDING, PREPARING, READY, SERVED } = OrderStatus;

const THICK = 0.15;
const HEDGE = 0.9;

const put = (
  type: FloorElementType,
  x: number,
  y: number,
  width: number,
  depth: number,
): DemoElement => ({ type, x, y, width, depth });

type Side = "back" | "right" | "front" | "left";

/** Walls along the given sides of a zone; hedges when they are low. */
const walls = (
  width: number,
  depth: number,
  sides: Side[],
  height?: number,
): DemoElement[] => {
  const all: Record<Side, DemoElement> = {
    back: put(WALL, 0, 0, width, THICK),
    right: put(WALL, width - THICK, 0, THICK, depth),
    front: put(WALL, 0, depth - THICK, width, THICK),
    left: put(WALL, 0, 0, THICK, depth),
  };
  return sides.map((s) => ({ ...all[s], height }));
};
const ROOM: Side[] = ["back", "right", "front", "left"];

/** Openings of the same size in one wall, given where each of them starts. */
const alongX = (
  type: FloorElementType,
  y: number,
  size: number,
  at: number[],
) => at.map((x) => put(type, x, y, size, THICK));
const alongY = (
  type: FloorElementType,
  x: number,
  size: number,
  at: number[],
) => at.map((y) => put(type, x, y, THICK, size));

const table = (
  shape: TableShape,
  seats: number,
  x: number,
  y: number,
  width: number,
  depth: number,
  now: Partial<DemoTable>,
): DemoTable => ({ shape, seats, x, y, width, depth, ...now });
const round = (seats: number, x: number, y: number, now = {}) => {
  const size = seats > 2 ? 0.9 : 0.7;
  return table(TableShape.ROUND, seats, x, y, size, size, now);
};
const square = (seats: number, x: number, y: number, now = {}) => {
  const size = seats > 2 ? 0.85 : 0.7;
  return table(TableShape.SQUARE, seats, x, y, size, size, now);
};
const long = (seats: number, x: number, y: number, now = {}) =>
  table(TableShape.RECT, seats, x, y, 0.4 + 0.25 * seats, 0.9, now);

const reserved: Partial<DemoTable> = { reserved: true };
const party = (
  status: OrderStatus,
  guests: number,
  minutes: number,
  call?: Party["call"],
): Partial<DemoTable> => ({ party: { status, guests, minutes, call } });

export const DEMO_BRANCHES: DemoBranch[] = [
  {
    code: "MAIN",
    name: "Karaköy",
    latitude: 41.0236,
    longitude: 28.9772,
    zones: [
      {
        name: "Salon",
        kind: FloorZoneKind.INDOOR,
        level: 0,
        originX: 0,
        width: 14,
        depth: 9,
        theme: {
          floor: FloorMaterial.WOOD,
          wall: "#f4f0ea",
          furniture: FurnitureStyle.WARM,
        },
        elements: [
          ...walls(14, 9, ROOM),
          ...alongX(DOOR, 8.85, 1.4, [6.3]),
          ...alongX(WINDOW, 8.85, 1.6, [0.6, 2.5, 4.4, 8, 9.9, 11.8]),
          ...alongY(WINDOW, 0, 1.4, [1, 6.9]),
          // Out into the garden.
          ...alongY(DOOR, 13.85, 1.4, [5.2]),
          ...alongY(WINDOW, 13.85, 1.4, [3, 7.1]),
          put(BAR, 2.2, 1.75, 5.2, 0.7),
          put(KITCHEN, 8.6, THICK, 5.25, 2.35),
          put(STAIRS, THICK, 3, 1.1, 3.2),
          put(DECOR, 5, 4.35, 4, 2.6),
          put(PLANT, 7.8, 1.85, 0.5, 0.5),
          put(PLANT, 0.3, 8.3, 0.45, 0.45),
          put(PLANT, 13.25, 8.3, 0.45, 0.45),
        ],
        tables: [
          round(2, 2.4, 4, party(SERVED, 2, 48)),
          round(4, 4.35, 4.1, party(PREPARING, 3, 14)),
          round(4, 9.75, 4.1, party(SERVED, 4, 63, PaymentMethod.CARD)),
          square(4, 12.2, 4.1, reserved),
          long(8, 7, 5.65, party(READY, 7, 27)),
          square(2, 2.6, 5.9),
          square(4, 4.3, 7.4, party(PENDING, 4, 4)),
          round(2, 2.1, 7.6),
          long(6, 10.1, 7.35, party(PREPARING, 5, 17)),
          round(4, 12.6, 7.35, party(PENDING_APPROVAL, 3, 2)),
        ],
      },
      {
        name: "Bahçe",
        kind: FloorZoneKind.OUTDOOR,
        level: 0,
        originX: 14,
        width: 8,
        depth: 9,
        theme: {
          floor: FloorMaterial.STONE,
          wall: "#f4f0ea",
          furniture: FurnitureStyle.WARM,
        },
        elements: [
          ...walls(8, 9, ["back", "right", "front"], HEDGE),
          ...alongX(DOOR, 8.85, 1.4, [3.3]),
          put(PLANT, 0.3, 0.35, 0.6, 0.6),
          put(PLANT, 7.05, 0.35, 0.6, 0.6),
          put(PLANT, 7.05, 8.05, 0.6, 0.6),
        ],
        tables: [
          round(4, 2.4, 2, party(SERVED, 4, 55)),
          round(4, 5.7, 1.9, party(PREPARING, 3, 11)),
          square(4, 2.5, 4.3),
          long(6, 5.6, 4.6, party(READY, 6, 26)),
          round(2, 2.2, 7.3, reserved),
          round(4, 5.6, 7.2, party(SERVED, 4, 39, "WAITER")),
        ],
      },
      {
        name: "Üst kat",
        kind: FloorZoneKind.INDOOR,
        level: 1,
        originX: 0,
        width: 9,
        depth: 9,
        theme: {
          floor: FloorMaterial.WOOD,
          wall: "#f4f0ea",
          furniture: FurnitureStyle.DARK,
        },
        elements: [
          ...walls(9, 9, ROOM),
          ...alongX(WINDOW, 8.85, 1.6, [0.7, 2.7, 4.7, 6.7]),
          ...alongY(WINDOW, 0, 1.4, [1, 6.9]),
          // Out onto the roof terrace.
          ...alongY(DOOR, 8.85, 1.6, [3.9]),
          ...alongY(WINDOW, 8.85, 1.4, [1.1, 6.6]),
          put(BAR, 2.9, 1.7, 3.6, 0.65),
          put(STAIRS, THICK, 3, 1.1, 3.2),
          put(DECOR, 2.6, 3.45, 4.7, 2.5),
          put(PLANT, 0.35, 0.35, 0.5, 0.5),
          put(PLANT, 8.1, 0.35, 0.5, 0.5),
          put(PLANT, 8.1, 8.15, 0.5, 0.5),
        ],
        tables: [
          long(10, 4.95, 4.7, reserved),
          round(4, 2.5, 7.3, party(PREPARING, 4, 19)),
          round(4, 5, 7.3, party(SERVED, 3, 44)),
          square(2, 7.4, 7.3),
          square(2, 7.6, 2.4, party(SERVED, 2, 31)),
        ],
      },
      {
        name: "Teras",
        kind: FloorZoneKind.OUTDOOR,
        level: 1,
        originX: 9,
        width: 5,
        depth: 9,
        theme: {
          floor: FloorMaterial.WOOD,
          wall: "#f4f0ea",
          furniture: FurnitureStyle.WARM,
        },
        elements: [
          ...walls(5, 9, ["back", "right", "front"], HEDGE),
          put(PLANT, 4.1, 0.35, 0.55, 0.55),
          put(PLANT, 4.1, 8.1, 0.55, 0.55),
        ],
        tables: [
          round(4, 2.4, 2, party(READY, 4, 24)),
          round(2, 3.4, 4.6, party(PENDING, 2, 6)),
          round(4, 2.4, 7.2),
        ],
      },
    ],
  },
  {
    code: "KADIKOY",
    name: "Kadıköy",
    latitude: 40.9866,
    longitude: 29.0254,
    zones: [
      {
        name: "Salon",
        kind: FloorZoneKind.INDOOR,
        level: 0,
        originX: 0,
        width: 10,
        depth: 8,
        theme: {
          floor: FloorMaterial.TILE,
          wall: "#f4f0ea",
          furniture: FurnitureStyle.LIGHT,
        },
        elements: [
          ...walls(10, 8, ROOM),
          ...alongX(DOOR, 7.85, 1.4, [4.3]),
          ...alongX(WINDOW, 7.85, 1.6, [0.5, 2.4, 6, 7.9]),
          ...alongY(WINDOW, 0, 1.4, [3.2, 5.6]),
          ...alongY(DOOR, 9.85, 1.4, [4.2]),
          put(BAR, 0.7, 1.7, 4.4, 0.7),
          put(KITCHEN, 6, THICK, 3.85, 2.1),
          put(PLANT, 5.3, 1.8, 0.45, 0.45),
          put(PLANT, 0.3, 7.3, 0.45, 0.45),
          put(PLANT, 9.25, 7.3, 0.45, 0.45),
        ],
        tables: [
          round(2, 1.4, 4, party(SERVED, 2, 36, PaymentMethod.CASH)),
          round(4, 3.6, 4, party(PREPARING, 4, 13)),
          square(4, 6.1, 4, party(SERVED, 3, 41)),
          square(2, 8.2, 3.9),
          round(4, 2, 6.2, reserved),
          long(6, 7.3, 6.2, party(READY, 6, 25)),
        ],
      },
      {
        name: "Kaldırım",
        kind: FloorZoneKind.OUTDOOR,
        level: 0,
        originX: 10,
        width: 4.5,
        depth: 8,
        theme: {
          floor: FloorMaterial.STONE,
          wall: "#f4f0ea",
          furniture: FurnitureStyle.LIGHT,
        },
        elements: [
          ...walls(4.5, 8, ["back", "right"], HEDGE),
          put(PLANT, 3.6, 0.35, 0.6, 0.6),
          put(PLANT, 0.3, 7.15, 0.6, 0.6),
          put(PLANT, 3.7, 7.15, 0.6, 0.6),
        ],
        tables: [
          round(2, 2.3, 1.9, party(PENDING, 2, 5)),
          round(4, 2.6, 4.2),
          round(2, 2.2, 6.4, party(SERVED, 2, 28)),
        ],
      },
    ],
  },
];

export interface DemoProduct {
  id: string;
  price: number;
}

interface Bill {
  items: { productId: string; quantity: number; unitPrice: number }[];
  total: number;
}

/** A main course and a drink each, and something to share. */
function billFor(guests: number, seed: number, products: DemoProduct[]): Bill {
  const byPrice = [...products].sort((a, b) => b.price - a.price);
  const mains = byPrice.slice(0, Math.max(1, Math.ceil(products.length * 0.4)));
  const rest = byPrice.slice(Math.min(mains.length, products.length - 1));
  const items = new Map<string, Bill["items"][number]>();
  const add = (p: DemoProduct) => {
    const line = items.get(p.id) ?? {
      productId: p.id,
      quantity: 0,
      unitPrice: p.price,
    };
    line.quantity += 1;
    items.set(p.id, line);
  };
  for (let i = 0; i < guests; i++) {
    add(mains[(seed + i * 2) % mains.length]);
    add(rest[(seed * 3 + i) % rest.length]);
  }
  add(rest[(seed + 4) % rest.length]);
  const lines = [...items.values()];
  return {
    items: lines,
    total: lines.reduce((sum, l) => sum + l.quantity * l.unitPrice, 0),
  };
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const OPENS_AT = 9 * HOUR;
/** A table seats its next party after about this long. */
const TURNOVER = 8 * HOUR;

/**
 * When today's bills so far were opened: evenly from the opening hour on, and
 * more of them the more tables a branch has.
 */
export function openedToday(now: Date, tables: number): Date[] {
  const midnight = getTenantMidnight(now, TIMEZONE).getTime();
  const until = now.getTime() - 5 * MINUTE;
  const opening = midnight + OPENS_AT;
  // Someone may look in before the doors open: then it is a late night.
  const from = until > opening + HOUR ? opening : (midnight + until) / 2;
  const bills = ((until - from) * tables) / TURNOVER;
  const count = Math.floor(Math.min(40, Math.max(3, bills)));
  return Array.from(
    { length: count },
    (_, i) => new Date(from + ((until - from) * i) / count),
  ).filter((at) => at.getTime() >= midnight);
}

/** Who has booked: days from today, time, party, name, note, still to approve. */
const DEMO_BOOKINGS: [number, string, number, string, string?, boolean?][] = [
  [0, "12:30", 2, "Burak Şahin"],
  [0, "13:00", 4, "Selin Aydın", "Mama sandalyesi"],
  [0, "19:00", 2, "Mehmet Demir", "Cam kenarı"],
  [0, "19:30", 4, "Zeynep Kaya", "Doğum günü, pasta getirecekler"],
  [0, "20:30", 4, "Ali Öztürk", undefined, true],
  [1, "13:00", 2, "Elif Çelik"],
  [1, "20:00", 4, "Hakan Koç", "İş yemeği", true],
  [2, "19:30", 4, "Merve Acar"],
  [4, "20:00", 2, "Can Yıldız"],
];

/**
 * Today's and the coming days' bookings. They carry no phone or email: a
 * visitor who approves one must not text a stranger.
 */
export function demoReservations(
  now: Date,
  tables: { id: string; seats: number }[],
): Omit<
  Prisma.ReservationCreateManyInput,
  "tenantId" | "branchId" | "reservationNumber"
>[] {
  const midnight = getTenantMidnight(now, TIMEZONE).getTime();
  const taken = new Set<string>();
  return DEMO_BOOKINGS.map(
    ([days, startTime, guestCount, customerName, notes, asks]) => {
      const date = new Date(`${getTenantDateKey(now, TIMEZONE)}T00:00:00.000Z`);
      date.setUTCDate(date.getUTCDate() + days);
      const [hour, minute] = startTime.split(":").map(Number);
      const end = hour * 60 + minute + 90;
      const table = tables.find(
        (t) => t.seats >= guestCount && !taken.has(`${days} ${t.id}`),
      );
      if (table) taken.add(`${days} ${table.id}`);
      const over = midnight + days * DAY + end * MINUTE < now.getTime();
      return {
        date,
        startTime,
        endTime: `${Math.floor(end / 60)}:${String(end % 60).padStart(2, "0")}`,
        guestCount,
        customerName,
        notes,
        source: "PHONE",
        status: over
          ? ReservationStatus.COMPLETED
          : asks
            ? ReservationStatus.PENDING
            : ReservationStatus.CONFIRMED,
        tableId: table?.id,
      };
    },
  );
}

/**
 * Put the demo restaurant back: branches, plans, tables, the orders on them,
 * the bookings, and the bills already paid today and yesterday. Runs in the caller's
 * transaction, so nobody ever walks into a half-built restaurant.
 */
export async function restoreDemoRestaurant(
  tx: Prisma.TransactionClient,
  tenantId: string,
  userId: string,
  now = new Date(),
): Promise<void> {
  const products = (
    await tx.product.findMany({
      where: { tenantId },
      select: { id: true, price: true },
      orderBy: { createdAt: "asc" },
    })
  ).map((p) => ({ id: p.id, price: Number(p.price) }));

  const ofTenant = { where: { tenantId } };
  await tx.waiterRequest.deleteMany(ofTenant);
  await tx.billRequest.deleteMany(ofTenant);
  await tx.orderItemPayment.deleteMany({
    where: { orderItem: { order: { tenantId } } },
  });
  await tx.orderItemModifier.deleteMany({
    where: { orderItem: { order: { tenantId } } },
  });
  await tx.orderItem.deleteMany({ where: { order: { tenantId } } });
  await tx.payment.deleteMany(ofTenant);
  await tx.order.deleteMany(ofTenant);
  // Before the tables: a reservation would hold on to its table.
  await tx.reservation.deleteMany(ofTenant);
  await tx.floorZone.deleteMany(ofTenant);
  await tx.tenant.update({
    where: { id: tenantId },
    data: { timezone: TIMEZONE },
  });

  const orders: Prisma.OrderCreateManyInput[] = [];
  const items: Prisma.OrderItemCreateManyInput[] = [];
  const payments: Prisma.PaymentCreateManyInput[] = [];
  const bills: Prisma.BillRequestCreateManyInput[] = [];
  const waiters: Prisma.WaiterRequestCreateManyInput[] = [];
  const reservations: Prisma.ReservationCreateManyInput[] = [];

  for (const b of DEMO_BRANCHES) {
    const place = {
      name: b.name,
      latitude: b.latitude,
      longitude: b.longitude,
      timezone: TIMEZONE,
      status: "active",
    };
    const { id: branchId } = await tx.branch.upsert({
      where: { tenantId_code: { tenantId, code: b.code } },
      update: place,
      create: { tenantId, code: b.code, ...place },
      select: { id: true },
    });
    const scope = { tenantId, branchId };
    const all = b.zones.flatMap((z) => z.tables);
    // Tables visitors added.
    const extra = {
      ...scope,
      number: { notIn: all.map((_, i) => String(i + 1)) },
    };
    await tx.table.deleteMany({ where: extra });

    const order = (
      bill: Bill,
      data: Pick<Prisma.OrderCreateManyInput, "status"> &
        Partial<Prisma.OrderCreateManyInput>,
      itemStatus: OrderStatus,
    ) => {
      const id = randomUUID();
      orders.push({
        id,
        ...scope,
        orderNumber: `DEMO-${String(orders.length + 1).padStart(4, "0")}`,
        type: OrderType.DINE_IN,
        userId,
        totalAmount: bill.total,
        finalAmount: bill.total,
        // Every demo dish is on the 10% rate.
        taxAmount: includedTax(bill.total, 10),
        ...data,
      });
      items.push(
        ...bill.items.map((i) => ({
          ...i,
          orderId: id,
          subtotal: i.quantity * i.unitPrice,
          taxRate: 10,
          taxAmount: includedTax(i.quantity * i.unitPrice, 10),
          status: itemStatus,
          createdAt: data.createdAt,
        })),
      );
      return id;
    };

    let number = 0;
    const tableIds: string[] = [];
    for (const [sortOrder, z] of b.zones.entries()) {
      const zone = await tx.floorZone.create({
        data: {
          ...scope,
          name: z.name,
          sortOrder,
          kind: z.kind,
          level: z.level,
          originX: z.originX,
          originY: 0,
          canvasWidth: z.width * UNITS_PER_METER,
          canvasHeight: z.depth * UNITS_PER_METER,
          unitsPerMeter: UNITS_PER_METER,
          scaleVerifiedAt: now,
          theme: { ...z.theme },
        },
        select: { id: true },
      });
      await tx.floorElement.createMany({
        data: z.elements.map((e) => ({
          ...scope,
          zoneId: zone.id,
          type: e.type,
          x: e.x * UNITS_PER_METER,
          y: e.y * UNITS_PER_METER,
          width: e.width * UNITS_PER_METER,
          height: e.depth * UNITS_PER_METER,
          zIndex: e.type === DOOR || e.type === WINDOW ? 1 : 0,
          style: e.height ? { height: e.height } : undefined,
        })),
      });

      for (const t of z.tables) {
        number += 1;
        const state = {
          capacity: t.seats,
          status: t.party
            ? TableStatus.OCCUPIED
            : t.reserved
              ? TableStatus.RESERVED
              : TableStatus.AVAILABLE,
          reservationHoldId: null,
          groupId: null,
          zoneId: zone.id,
          posX: (t.x - t.width / 2) * UNITS_PER_METER,
          posY: (t.y - t.depth / 2) * UNITS_PER_METER,
          width: t.width * UNITS_PER_METER,
          height: t.depth * UNITS_PER_METER,
          rotation: 0,
          shape: t.shape,
        };
        const { id: tableId } = await tx.table.upsert({
          where: {
            tenantId_branchId_number: { ...scope, number: String(number) },
          },
          update: state,
          create: { ...scope, number: String(number), ...state },
          select: { id: true },
        });
        tableIds.push(tableId);
        if (!t.party || products.length === 0) continue;

        const { status, guests, minutes, call } = t.party;
        const ago = (m: number) => new Date(now.getTime() - m * MINUTE);
        const cooked = [READY, SERVED].includes(status);
        const waiting = status === PENDING_APPROVAL;
        order(
          billFor(guests, number, products),
          {
            status,
            tableId,
            guestCount: guests,
            createdAt: ago(minutes),
            preparingAt:
              cooked || status === PREPARING ? ago(minutes - 1) : null,
            readyAt: cooked ? ago(minutes / 2) : null,
            // Sent from the guest's own phone: a waiter has to accept it.
            ...(waiting
              ? {
                  userId: null,
                  requiresApproval: true,
                  sessionId: randomUUID(),
                }
              : {}),
          },
          cooked ? READY : status === PREPARING ? PREPARING : PENDING,
        );
        const request = {
          ...scope,
          tableId,
          sessionId: randomUUID(),
          createdAt: ago(3),
        };
        if (call === "WAITER") waiters.push(request);
        else if (call) bills.push({ ...request, paymentMethod: call });
      }
    }

    // Free ones first: a guest due soon should not wait for a full table.
    const seating = all
      .map((t, i) => ({ id: tableIds[i], seats: t.seats, busy: !!t.party }))
      .sort((x, y) => Number(x.busy) - Number(y.busy));
    for (const r of demoReservations(now, seating)) {
      reservations.push({
        ...scope,
        ...r,
        reservationNumber: `DEMO-${String(reservations.length + 1).padStart(4, "0")}`,
      });
    }

    if (products.length === 0) continue;
    const today = openedToday(now, all.length);
    // Yesterday was a little quieter, so today's sales are on their way up.
    const yesterday = today
      .slice(Math.ceil(today.length / 8))
      .map((at) => new Date(at.getTime() - DAY));
    for (const [i, createdAt] of [...yesterday, ...today].entries()) {
      const guests = 1 + ((i * 3 + number) % 4);
      const bill = billFor(guests, i + number, products);
      const paidAt = new Date(
        Math.min(now.getTime(), createdAt.getTime() + 45 * MINUTE),
      );
      const orderId = order(
        bill,
        {
          status: OrderStatus.PAID,
          tableId: tableIds[(i * 5) % tableIds.length],
          guestCount: guests,
          createdAt,
          preparingAt: createdAt,
          readyAt: new Date((createdAt.getTime() + paidAt.getTime()) / 2),
          paidAt,
        },
        READY,
      );
      payments.push({
        ...scope,
        orderId,
        amount: bill.total,
        method: i % 3 === 0 ? PaymentMethod.CASH : PaymentMethod.CARD,
        status: PaymentStatus.COMPLETED,
        createdAt: paidAt,
        paidAt,
      });
    }
  }

  await tx.reservation.createMany({ data: reservations });
  await tx.order.createMany({ data: orders });
  await tx.orderItem.createMany({ data: items });
  await tx.payment.createMany({ data: payments });
  await tx.waiterRequest.createMany({ data: waiters });
  await tx.billRequest.createMany({ data: bills });
}
