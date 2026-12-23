import { PbfWriter } from "pbf";
import sharp from "sharp";
import { heightsAround, mapAround, readTile, type Layers } from "./open-map";

const PLACE = { lat: 41.0236, lng: 28.9772 };
const signal = new AbortController().signal;

/** Position of a place on the map of the world, in tiles. */
function tileOf({ lat, lng }: typeof PLACE, zoom: number) {
  const north = Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI;
  const n = 2 ** zoom;
  return [((lng + 180) / 360) * n, ((1 - north) / 2) * n];
}
const [U, V] = tileOf(PLACE, 14);
const TILE: [number, number, number] = [14, Math.floor(U), Math.floor(V)];
/** The place itself, in the 4096 steps of its tile. */
const HERE = [(U % 1) * 4096, (V % 1) * 4096].map(Math.round);
/** A step is as many metres. */
const STEP =
  (40075016.7 * Math.cos((PLACE.lat * Math.PI) / 180)) / 2 ** 14 / 4096;

interface Drawn {
  type: 1 | 2 | 3;
  is: Record<string, string | number | boolean>;
  /** In steps from the place. */
  rings: [number, number][][];
}

/** A tile of the open map as it comes over the line. */
function tile(layers: Record<string, Drawn[]>): ArrayBuffer {
  const pbf = new PbfWriter();
  const zig = (v: number) => (v << 1) ^ (v >> 31);
  for (const [name, features] of Object.entries(layers))
    pbf.writeMessage(
      3,
      (_, layer) => {
        layer.writeVarintField(15, 2);
        layer.writeStringField(1, name);
        const keys: string[] = [];
        const values: Drawn["is"][string][] = [];
        const at = <T>(list: T[], v: T) =>
          list.includes(v) ? list.indexOf(v) : list.push(v) - 1;
        for (const { type, is, rings } of features) {
          const tags = Object.entries(is).flatMap(([k, v]) => [
            at(keys, k),
            at(values, v),
          ]);
          let [x, y] = [0, 0];
          const step = ([a, b]: [number, number]) => {
            const [u, v] = [a + HERE[0], b + HERE[1]];
            const out = [zig(u - x), zig(v - y)];
            [x, y] = [u, v];
            return out;
          };
          const geometry = rings.flatMap(([first, ...rest]) => [
            9,
            ...step(first),
            ...(rest.length ? [(rest.length << 3) | 2] : []),
            ...rest.flatMap(step),
            ...(type === 3 ? [15] : []),
          ]);
          layer.writeMessage(
            2,
            (_f, f) => {
              f.writePackedVarint(2, tags);
              f.writeVarintField(3, type);
              f.writePackedVarint(4, geometry);
            },
            null,
          );
        }
        for (const k of keys) layer.writeStringField(3, k);
        for (const v of values)
          layer.writeMessage(
            4,
            (_v, value) => {
              if (typeof v === "string") value.writeStringField(1, v);
              else if (typeof v === "number") value.writeDoubleField(3, v);
              else value.writeBooleanField(7, v);
            },
            null,
          );
        layer.writeVarintField(5, 4096);
      },
      null,
    );
  return new Uint8Array(pbf.finish()).buffer;
}

const HOUSE: Drawn = {
  type: 3,
  is: { id: "a", class: "mosque", height: 21.5, is_underground: false },
  rings: [
    [
      [-10, -10],
      [10, -10],
      [10, 10],
      [-10, 10],
    ],
  ],
};

const zxy = jest.fn();
const opened: string[] = [];
jest.mock("pmtiles", () => ({
  PMTiles: class {
    constructor(private readonly source: { getKey: () => string }) {
      opened.push(source.getKey());
    }
    getHeader = async () => ({ maxZoom: 14 });
    getZxy = (...at: number[]) => zxy(this.source.getKey(), ...at);
  },
}));

describe("the open map", () => {
  describe("a tile", () => {
    const read = (layers: Record<string, Drawn[]>, metres = 600) => {
      const out: Layers = {};
      readTile(tile(layers), TILE, PLACE, metres, out);
      return out;
    };

    it("says what is there, and where it is in metres from the place", () => {
      const { building } = read({ building: [HOUSE] });
      expect(building).toHaveLength(1);
      expect(building[0].is).toEqual(HOUSE.is);
      const [[outline]] = building[0].shapes;
      expect(outline).toHaveLength(4);
      // East is +x, south is +y.
      const [x, y] = outline[2];
      expect(x).toBeCloseTo(10 * STEP, 0);
      expect(y).toBeCloseTo(10 * STEP, 0);
    });

    it("tells holes from outlines, lines from points", () => {
      const { water, segment, infrastructure } = read({
        water: [
          {
            type: 3,
            is: {},
            rings: [
              [
                [-90, -90],
                [90, -90],
                [90, 90],
                [-90, 90],
              ],
              [
                [-20, -20],
                [-20, 20],
                [20, 20],
                [20, -20],
              ],
            ],
          },
        ],
        segment: [
          {
            type: 2,
            is: { class: "residential" },
            rings: [
              [
                [0, 0],
                [50, 0],
                [50, 50],
              ],
            ],
          },
        ],
        infrastructure: [
          { type: 1, is: { class: "crossing" }, rings: [[[5, 5]]] },
        ],
      });
      expect(water[0].shapes).toHaveLength(1);
      expect(water[0].shapes[0]).toHaveLength(2);
      expect(segment[0].lines[0]).toHaveLength(3);
      expect(segment[0].shapes).toEqual([]);
      expect(infrastructure[0].points).toHaveLength(1);
    });

    it("keeps only what is near, and only layers that are drawn", () => {
      const away: Drawn = {
        ...HOUSE,
        rings: HOUSE.rings.map((r) => r.map(([x, y]) => [x + 400, y])),
      };
      const out = read({ building: [HOUSE, away], bathymetry: [HOUSE] }, 100);
      expect(out.building).toHaveLength(1);
      expect(out.bathymetry).toBeUndefined();
    });
  });

  describe("on the net", () => {
    const ask = jest.fn();
    const releases = (...names: string[]) =>
      `<ListBucketResult>${names
        .map(
          (n) =>
            `<CommonPrefixes><Prefix>tiles/${n}/</Prefix></CommonPrefixes>`,
        )
        .join("")}</ListBucketResult>`;

    beforeEach(() => {
      opened.length = 0;
      zxy.mockReset().mockResolvedValue({ data: tile({ building: [HOUSE] }) });
      ask.mockReset();
      jest.spyOn(global, "fetch").mockImplementation(ask);
    });
    afterEach(() => jest.restoreAllMocks());

    it("is read from the newest release", async () => {
      ask.mockResolvedValue(
        new Response(
          releases("2026-11-18.0", "2026-12-16.0", "2026-12-16.1", "test"),
        ),
      );
      const { release, layers } = await mapAround(PLACE, 100, signal);
      expect(release).toBe("2026-12-16.1");
      expect(opened.map((url) => url.split("/").pop()).sort()).toEqual([
        "base.pmtiles",
        "buildings.pmtiles",
        "transportation.pmtiles",
      ]);
      expect(layers.building.length).toBeGreaterThan(0);
    });

    it("is read from the release before while the newest is still being put there", async () => {
      ask.mockResolvedValue(
        new Response(releases("2026-11-18.0", "2026-12-16.0")),
      );
      zxy.mockImplementation(async (url: string) => {
        if (url.includes("2026-12-16.0")) throw new Error("404");
        return { data: tile({ building: [HOUSE] }) };
      });
      const { release } = await mapAround(PLACE, 100, signal);
      expect(release).toBe("2026-11-18.0");
    });

    it("fails where nobody has put anything", async () => {
      ask.mockResolvedValue(new Response(releases()));
      await expect(mapAround(PLACE, 100, signal)).rejects.toThrow("no release");
      ask.mockResolvedValue(new Response("", { status: 503 }));
      await expect(mapAround(PLACE, 100, signal)).rejects.toThrow("503");
    });

    it("has the heights of the land in the colours of a picture", async () => {
      // 32768 + 57.5 metres.
      const png = await sharp({
        create: {
          width: 256,
          height: 256,
          channels: 3,
          background: { r: 128, g: 57, b: 128 },
        },
      })
        .png()
        .toBuffer();
      ask.mockImplementation(async () => new Response(new Uint8Array(png)));
      const { from, step, n, up } = await heightsAround(PLACE, 60, signal);
      expect([from, step, n]).toEqual([-60, 7.5, 17]);
      expect(up).toHaveLength(17);
      expect(up.flat().every((v) => Math.abs(v - 57.5) < 0.01)).toBe(true);
    });
  });
});
