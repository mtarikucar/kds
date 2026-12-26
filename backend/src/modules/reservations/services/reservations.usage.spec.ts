import { BadRequestException, NotFoundException } from "@nestjs/common";
import {
  mockPrismaClient,
  MockPrismaClient,
} from "../../../common/test/prisma-mock.service";
import { ReservationsService } from "./reservations.service";
import { freeTablesFor } from "./reservation-tables.util";
import {
  reservationInstant,
  reservationToday,
  weekdayKey,
} from "./reservation-time.util";

/** What a guest or a host runs into when they actually use reservations. */
describe("freeTablesFor", () => {
  const tables = [
    { id: "big", capacity: 8 },
    { id: "small", capacity: 2 },
    { id: "mid", capacity: 4 },
  ];
  const at = (tableId: string | null) => ({
    tableId,
    startTime: "19:00",
    endTime: "20:30",
  });
  const ids = (booked: any[], guests: number, start = 1140, end = 1230) =>
    freeTablesFor(tables, booked, guests, start, end).map((t) => t.id);

  it("offers the smallest table that seats the party first", () => {
    expect(ids([], 3)).toEqual(["mid", "big"]);
  });

  it("skips tables booked in the window but not ones that end as it starts", () => {
    expect(ids([at("mid")], 3)).toEqual(["big"]);
    expect(ids([at("mid")], 3, 1230, 1320)).toEqual(["mid", "big"]);
  });

  it("is full when bookings without a table need the ones that are left", () => {
    expect(ids([at("mid"), at(null)], 3)).toEqual([]);
  });
});

describe("restaurant clock", () => {
  it("reads a booking's time on the restaurant's clock, not the server's", () => {
    expect(
      reservationInstant(
        "2026-12-26",
        "19:00",
        "Europe/Istanbul",
      ).toISOString(),
    ).toBe("2026-12-26T16:00:00.000Z");
  });

  it("is already tomorrow in Istanbul at 22:30 UTC", () => {
    const now = new Date("2026-12-25T22:30:00Z");
    expect(reservationToday("Europe/Istanbul", now)).toBe("2026-12-26");
    expect(weekdayKey("2026-12-26")).toBe("saturday");
  });
});

describe("ReservationsService in use", () => {
  let prisma: MockPrismaClient;
  let notify: jest.Mock;
  let settings: any;

  const scope = { tenantId: "t-1", branchId: "b-1", userId: "u-1" } as any;
  const booking = (over: any = {}) => ({
    id: "r-1",
    tenantId: "t-1",
    branchId: "b-1",
    tableId: null,
    status: "CONFIRMED",
    date: new Date("2999-01-01"),
    startTime: "19:00",
    endTime: "20:30",
    guestCount: 2,
    customerName: "Jane",
    customerEmail: "jane@example.com",
    customerPhone: null,
    adminNotes: "difficult guest",
    reservationNumber: "R-29990101-0001",
    ...over,
  });

  const build = () =>
    new ReservationsService(
      prisma as any,
      { notifyAdmins: jest.fn().mockResolvedValue(undefined) } as any,
      { getOrCreate: jest.fn().mockResolvedValue(settings) } as any,
      { notify } as any,
      { resolvePublicBranchId: jest.fn().mockResolvedValue("b-1") } as any,
    );

  beforeEach(() => {
    prisma = mockPrismaClient();
    notify = jest.fn().mockResolvedValue(undefined);
    settings = {
      isEnabled: true,
      maxGuestsPerReservation: 20,
      defaultDuration: 90,
      requireApproval: false,
      allowCancellation: true,
      cancellationDeadline: 60,
    };
    (prisma.tenant.findUnique as any).mockResolvedValue({
      id: "t-1",
      status: "ACTIVE",
      timezone: "Europe/Istanbul",
    });
    (prisma as any).$transaction = jest.fn(async (cb: any) => cb(prisma));
    (prisma.reservation.findFirst as any).mockResolvedValue(null);
    (prisma.reservation.findMany as any).mockResolvedValue([]);
    (prisma.reservation.updateMany as any).mockResolvedValue({ count: 1 });
    (prisma.table.updateMany as any).mockResolvedValue({ count: 1 });
    (prisma.table.aggregate as any).mockResolvedValue({ _max: { capacity: 8 } });
    (prisma.table.findMany as any).mockResolvedValue([
      { id: "big", capacity: 8 },
      { id: "small", capacity: 2 },
    ]);
    (prisma.reservation.create as any).mockImplementation(({ data }: any) =>
      Promise.resolve(booking({ ...data, id: "r-1" })),
    );
  });

  const publicDto: any = {
    date: "2999-01-01",
    startTime: "19:00",
    endTime: "20:30",
    guestCount: 2,
    customerName: "Jane",
    customerEmail: "jane@example.com",
  };

  it("gives a booking without a table the smallest free one", async () => {
    await build().createPublicReservation("t-1", publicDto);
    expect(
      (prisma.reservation.create as any).mock.calls[0][0].data.tableId,
    ).toBe("small");
  });

  it("tells an auto-approved guest it is confirmed, not that it waits", async () => {
    await build().createPublicReservation("t-1", publicDto);
    expect(notify.mock.calls[0][1]).toBe("confirmed");
  });

  it("does not hand the staff's notes to the guest", async () => {
    const res = await build().createPublicReservation("t-1", publicDto);
    expect(res).not.toHaveProperty("adminNotes");
  });

  it("treats a cap of 0 as no cap in a branch without tables", async () => {
    settings.maxReservationsPerSlot = 0;
    (prisma.table.findMany as any).mockResolvedValue([]);
    (prisma.table.aggregate as any).mockResolvedValue({
      _max: { capacity: null },
    });
    (prisma.reservation.count as any).mockResolvedValue(1);
    await expect(
      build().createPublicReservation("t-1", publicDto),
    ).resolves.toMatchObject({ id: "r-1" });
  });

  it("finds a booking by email, and says whether it can still be cancelled", async () => {
    (prisma.reservation.findFirst as any).mockResolvedValue(booking());
    const res = await build().lookupReservation(
      "t-1",
      "Jane@Example.com",
      "R-29990101-0001",
    );
    const where = (prisma.reservation.findFirst as any).mock.calls[0][0].where;
    expect(where.customerEmail).toEqual({
      equals: "Jane@Example.com",
      mode: "insensitive",
    });
    expect(res.cancellable).toBe(true);
    expect(res).not.toHaveProperty("adminNotes");
  });

  it("matches nobody when no contact is given", async () => {
    await expect(
      build().cancelPublic("t-1", "r-1", { reservationNumber: "R-1" }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.reservation.findFirst).not.toHaveBeenCalled();
  });

  it("seats a party at the table the host picks", async () => {
    (prisma.reservation.findFirst as any).mockResolvedValue(booking());
    (prisma.reservation.findFirstOrThrow as any).mockResolvedValue(
      booking({ status: "SEATED", tableId: "big" }),
    );
    (prisma.table.findFirst as any).mockResolvedValue({
      id: "big",
      status: "AVAILABLE",
    });
    (prisma.table.findMany as any).mockResolvedValue([]);
    await build().seat(scope, "r-1", "big");
    expect(
      (prisma.reservation.updateMany as any).mock.calls[0][0].data.tableId,
    ).toBe("big");
    expect((prisma.table.updateMany as any).mock.calls[0][0]).toMatchObject({
      where: { id: "big" },
      data: { status: "OCCUPIED" },
    });
  });

  it("refuses to seat a party at a table someone is sitting at", async () => {
    (prisma.reservation.findFirst as any).mockResolvedValue(booking());
    (prisma.table.findFirst as any).mockResolvedValue({
      id: "big",
      status: "OCCUPIED",
    });
    await expect(build().seat(scope, "r-1", "big")).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(prisma.reservation.updateMany).not.toHaveBeenCalled();
  });

  it("still seats a guest who comes after the automatic no-show, today only", async () => {
    const today = new Date(
      `${reservationToday("Europe/Istanbul")}T00:00:00.000Z`,
    );
    (prisma.reservation.findFirst as any).mockResolvedValue(
      booking({ status: "NO_SHOW", date: today, tableId: "small" }),
    );
    (prisma.reservation.findFirstOrThrow as any).mockResolvedValue(
      booking({ status: "SEATED" }),
    );
    (prisma.table.findFirst as any).mockResolvedValue({
      id: "small",
      status: "AVAILABLE",
    });
    (prisma.table.findMany as any).mockResolvedValue([]);
    await build().seat(scope, "r-1");
    const calls = (prisma.reservation.updateMany as any).mock.calls;
    expect(calls[0][0].where.status).toBe("NO_SHOW");
    expect(calls[1][0].data.depositStatus).toBe("HELD");

    (prisma.reservation.findFirst as any).mockResolvedValue(
      booking({ status: "NO_SHOW", date: new Date("2026-01-01") }),
    );
    await expect(build().seat(scope, "r-1")).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it("refuses an edit that ends before it starts or outgrows its table", async () => {
    (prisma.reservation.findFirst as any).mockResolvedValue(
      booking({ tableId: "small" }),
    );
    (prisma.table.findFirst as any).mockResolvedValue({
      id: "small",
      capacity: 2,
    });
    await expect(
      build().update(scope, "r-1", { endTime: "18:00" }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      build().update(scope, "r-1", { guestCount: 5 }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it("picks a table again when the edit clears it", async () => {
    (prisma.reservation.findFirst as any).mockResolvedValue(
      booking({ tableId: "small" }),
    );
    (prisma.reservation.update as any).mockResolvedValue(
      booking({ tableId: "big" }),
    );
    await build().update(scope, "r-1", { tableId: null, guestCount: 5 });
    expect(
      (prisma.reservation.update as any).mock.calls[0][0].data.tableId,
    ).toBe("big");
  });
});
