import { NotFoundException } from "@nestjs/common";
import { TownMap } from "@prisma/client";
import * as Sentry from "@sentry/node";
import { gunzipSync } from "zlib";
import { PrismaService } from "../../prisma/prisma.service";
import * as openMap from "./open-map";
import { TownMapsService } from "./town-maps.service";

jest.mock("@sentry/node", () => ({ captureMessage: jest.fn() }));
jest.mock("./open-map");
const mapAround = jest.mocked(openMap.mapAround);
const heightsAround = jest.mocked(openMap.heightsAround);

const HERE = { lat: 41.0236, lng: 28.9772 };
const KEY = "41.02360,28.97720";
const MINUTE = 60_000;

/** A quarter of so many houses, all in a row. */
function quarter(houses: number) {
  return {
    release: "2026-12-16.0",
    layers: {
      building: Array.from({ length: houses }, (_, i) => {
        const x = i * 15 - 300;
        return {
          is: { id: `h${i}` },
          points: [],
          lines: [],
          shapes: [
            [
              [
                [x, 0],
                [x + 10, 0],
                [x + 10, 10],
                [x, 10],
              ],
            ],
          ],
        };
      }),
    },
  } as unknown as Awaited<ReturnType<typeof openMap.mapAround>>;
}
const plain = {
  from: -640,
  step: 40,
  n: 33,
  up: Array.from({ length: 33 }, () => Array<number>(33).fill(12)),
};

/** The table, in memory. */
class Table {
  rows = new Map<string, TownMap>();
  findUnique = jest.fn(
    async ({ where }: any) => this.rows.get(where.place) ?? null,
  );
  findMany = jest.fn(async () => [...this.rows.values()]);
  upsert = jest.fn(async ({ where, create, update }: any) => {
    const fresh = {
      file: null,
      houses: 0,
      release: null,
      madeBy: 0,
      madeAt: null,
      tries: 0,
      nextTry: null,
      createdAt: new Date(),
      ...create,
    };
    const row = this.rows.get(where.place);
    this.rows.set(where.place, row ? { ...row, ...update } : fresh);
  });
  deleteMany = jest.fn(async ({ where }: any) => {
    for (const p of where.place.in) this.rows.delete(p);
  });
}

describe("TownMapsService", () => {
  let table: Table;
  let branches: { latitude: number | null; longitude: number | null }[];
  let tenant: { latitude: number | null; longitude: number | null } | null;
  let service: TownMapsService;
  /** Until everything that was ordered is made. */
  const settled = () => (service as any).last as Promise<void>;

  beforeEach(() => {
    table = new Table();
    branches = [{ latitude: HERE.lat, longitude: HERE.lng }];
    tenant = { latitude: null, longitude: null };
    const prisma = {
      townMap: table,
      branch: { findMany: jest.fn(async () => branches) },
      tenant: {
        findUnique: jest.fn(async () => tenant),
        findMany: jest.fn(async () => (tenant?.latitude ? [tenant] : [])),
      },
      $transaction: jest.fn(async (run: any) =>
        run({ $queryRawUnsafe: async () => [{ locked: true }] }),
      ),
    };
    service = new TownMapsService(prisma as unknown as PrismaService);
    mapAround.mockReset().mockResolvedValue(quarter(30));
    heightsAround.mockReset().mockResolvedValue(plain);
    for (const say of ["log", "warn", "error"] as const)
      jest.spyOn((service as any).logger, say).mockImplementation();
  });
  afterEach(() => jest.useRealTimers());

  it("makes a map the first time somebody asks, and has it from then on", async () => {
    expect(await service.around("t1", HERE)).toEqual({ state: "making" });
    expect(await service.around("t1", HERE)).toEqual({ state: "making" });
    await settled();
    const map = await service.around("t1", HERE);
    if (map.state !== "ready") throw new Error(map.state);
    const town = JSON.parse(gunzipSync(map.file).toString());
    expect(town).toMatchObject({ v: 1, radius: 600, sea: null });
    expect(town.houses).toHaveLength(30);
    expect(mapAround).toHaveBeenCalledTimes(1);
    expect(table.rows.get(KEY)).toMatchObject({
      houses: 30,
      tries: 0,
      release: "2026-12-16.0",
    });
  });

  it("makes none where the restaurant has no venue", async () => {
    await expect(
      service.around("t1", { lat: 48.8584, lng: 2.2945 }),
    ).rejects.toThrow(NotFoundException);
    // Not even next door.
    await expect(
      service.around("t1", { ...HERE, lat: HERE.lat + 0.0001 }),
    ).rejects.toThrow(NotFoundException);
    expect(mapAround).not.toHaveBeenCalled();
  });

  it("takes the place of the restaurant itself as well", async () => {
    branches = [{ latitude: null, longitude: null }];
    tenant = { latitude: 36.8969, longitude: 30.7133 };
    expect(await service.around("t1", { lat: 36.8969, lng: 30.7133 })).toEqual({
      state: "making",
    });
    await settled();
  });

  it("says so where hardly a house stands, and does not look again", async () => {
    mapAround.mockResolvedValue(quarter(4));
    await service.around("t1", HERE);
    await settled();
    expect(await service.around("t1", HERE)).toEqual({ state: "none" });
    expect(table.rows.get(KEY)).toMatchObject({ file: null, houses: 4 });
    expect(mapAround).toHaveBeenCalledTimes(1);
  });

  it("tries again later when the open map does not answer, each time a little later", async () => {
    jest.useFakeTimers({ doNotFake: ["setImmediate", "nextTick"] });
    mapAround.mockRejectedValue(new Error("503"));
    await service.around("t1", HERE);
    await settled();
    expect(await service.around("t1", HERE)).toEqual({ state: "none" });
    expect(mapAround).toHaveBeenCalledTimes(1);
    expect(Sentry.captureMessage).not.toHaveBeenCalled();

    jest.setSystemTime(Date.now() + MINUTE + 1);
    expect(await service.around("t1", HERE)).toEqual({ state: "making" });
    await settled();
    expect(table.rows.get(KEY)).toMatchObject({ tries: 2 });
    expect(Sentry.captureMessage).toHaveBeenCalledTimes(1);
    jest.setSystemTime(Date.now() + 4 * MINUTE);
    expect(await service.around("t1", HERE)).toEqual({ state: "none" });

    jest.setSystemTime(Date.now() + 2 * MINUTE);
    mapAround.mockResolvedValue(quarter(30));
    await service.around("t1", HERE);
    await settled();
    expect(await service.around("t1", HERE)).toMatchObject({ state: "ready" });
    expect(table.rows.get(KEY)).toMatchObject({ tries: 0, nextTry: null });
  });

  it("keeps showing the old map while a newer one is made, or cannot be", async () => {
    await service.around("t1", HERE);
    await settled();
    const row = table.rows.get(KEY)!;
    row.madeBy = 0;
    mapAround.mockRejectedValue(new Error("503"));
    expect(await service.around("t1", HERE)).toMatchObject({ state: "ready" });
    await settled();
    expect(await service.around("t1", HERE)).toMatchObject({ state: "ready" });
    expect(table.rows.get(KEY)).toMatchObject({ houses: 30, tries: 1 });
  });

  it("survives a database that is away for a moment", async () => {
    table.upsert
      .mockRejectedValueOnce(new Error("gone"))
      .mockRejectedValueOnce(new Error("gone"));
    await service.around("t1", HERE);
    await settled();
    expect(await service.around("t1", HERE)).toEqual({ state: "making" });
    await settled();
    expect(await service.around("t1", HERE)).toMatchObject({ state: "ready" });
  });

  it("makes one map at a time, and lets only so many wait", async () => {
    branches = Array.from({ length: 25 }, (_, i) => ({
      latitude: 40 + i,
      longitude: 30,
    }));
    let [now, most] = [0, 0];
    mapAround.mockImplementation(async () => {
      most = Math.max(most, ++now);
      await new Promise((next) => setImmediate(next));
      now--;
      return quarter(30);
    });
    const answers = await Promise.all(
      branches.map(({ latitude }) =>
        service.around("t1", { lat: latitude!, lng: 30 }),
      ),
    );
    expect(answers.filter(({ state }) => state === "making")).toHaveLength(20);
    expect(answers.filter(({ state }) => state === "none")).toHaveLength(5);
    await settled();
    expect(most).toBe(1);
    expect(table.rows.size).toBe(20);
  });

  describe("once an hour", () => {
    it("makes what is missing or out of date, and nothing else", async () => {
      branches = [40, 41, 42].map((latitude) => ({ latitude, longitude: 30 }));
      tenant = { latitude: 40, longitude: 30 };
      await service.prepare();
      expect(mapAround.mock.calls.map(([{ lat }]) => lat)).toEqual([
        40, 41, 42,
      ]);
      await service.prepare();
      expect(mapAround).toHaveBeenCalledTimes(3);

      const half = 190 * 24 * 60 * MINUTE;
      const row = table.rows.get("41.00000,30.00000")!;
      row.madeAt = new Date(Date.now() - half);
      await service.prepare();
      expect(mapAround).toHaveBeenCalledTimes(4);
    });

    it("forgets places nobody has a venue at any more, after a while", async () => {
      await service.prepare();
      branches = [];
      await service.prepare();
      expect(table.rows.has(KEY)).toBe(true);
      table.rows.get(KEY)!.createdAt = new Date(
        Date.now() - 40 * 24 * 60 * MINUTE,
      );
      await service.prepare();
      expect(table.rows.has(KEY)).toBe(false);
    });
  });
});
