import { compose, type TownFile } from "./compose";
import type { Feature, Heights, Layers } from "./open-map";
import { far, middleOf, type Ring } from "./shapes";

const RADIUS = 200;

/** Heights of a made-up land, told by where one stands. */
const landscape = (high: (x: number, y: number) => number): Heights => {
  const [from, step, n] = [-240, 7.5, 65];
  const at = (i: number) => from + i * step;
  return {
    from,
    step,
    n,
    up: Array.from({ length: n }, (_, j) =>
      Array.from({ length: n }, (_, i) => high(at(i), at(j))),
    ),
  };
};
const flat = landscape(() => 850);

const box = (x: number, y: number, w: number, d = w): Ring => [
  [x - w / 2, y - d / 2],
  [x + w / 2, y - d / 2],
  [x + w / 2, y + d / 2],
  [x - w / 2, y + d / 2],
];
const thing = (is: Record<string, any>, more: Partial<Feature>): Feature => ({
  is,
  points: [],
  lines: [],
  shapes: [],
  ...more,
});
let ids = 0;
const house = (at: Ring, is: Record<string, any> = {}) =>
  thing({ id: `h${++ids}`, ...is }, { shapes: [[at]] });
const water = (at: Ring, is: Record<string, any> = {}) =>
  thing(is, { shapes: [[at]] });
const road = (at: Ring, is: Record<string, any> = {}) =>
  thing({ class: "residential", ...is }, { lines: [at] });

function made(layers: Layers, heights = flat): TownFile {
  const work = compose(layers, heights, RADIUS);
  for (;;) {
    const { done, value } = work.next();
    if (done) return value;
  }
}

/** Metres again, from steps of tenths of a metre. */
function unpacked(line: number[]): Ring {
  let [x, y] = [0, 0];
  const out: Ring = [];
  for (let i = 0; i < line.length; i += 2) {
    x += line[i];
    y += line[i + 1];
    out.push([x / 10, y / 10]);
  }
  return out;
}
const [KIND, HEIGHT, KNOWN, OUTLINE] = [0, 1, 2, 3];
const outlineOf = (h: (number | number[])[]) =>
  unpacked(h[OUTLINE] as number[]);

describe("the neighbourhood of a venue", () => {
  describe("houses", () => {
    it("come nearest first, and the venue is in the one around the place", () => {
      const town = made({
        building: [
          house(box(90, 0, 20)),
          house(box(0, 0, 12)),
          house(box(0, 40, 14)),
        ],
      });
      expect(town.houses.map((h) => middleOf(outlineOf(h)))).toEqual([
        [0, 0],
        [0, 40],
        [90, 0],
      ]);
      expect(town.own).toBe(0);
    });

    it("have the venue next door when the place lies in the street", () => {
      const near = {
        building: [house(box(15, 0, 12)), house(box(-40, 0, 12))],
      };
      expect(made(near).own).toBe(0);
      expect(made({ building: [house(box(80, 0, 12))] }).own).toBe(-1);
      expect(made({}).own).toBe(-1);
    });

    it("are as high as somebody measured, or as their floors are, or as is likely", () => {
      const { houses } = made({
        building: [
          house(box(0, 0, 12), { height: 21.4, num_floors: 3 }),
          house(box(40, 0, 12), { num_floors: 5 }),
          house(box(80, 0, 12)),
        ],
      });
      expect(houses.map((h) => h[HEIGHT]).slice(0, 2)).toEqual([214, 164]);
      expect(houses.map((h) => h[KNOWN])).toEqual([1, 1, 0]);
      expect(houses[2][HEIGHT]).toBeGreaterThanOrEqual(40);
      expect(houses[2][HEIGHT]).toBeLessThanOrEqual(164);
    });

    it("are guessed the same way every time", () => {
      const layers = {
        building: [-60, 0, 60].map((x) => house(box(x, 0, 15))),
      };
      expect(made(layers)).toEqual(made(layers));
    });

    it("are what they are used for", () => {
      const kinds = [
        ["mosque", 14],
        ["church", 14],
        ["warehouse", 30],
        ["garage", 8],
        ["apartments", 14],
        ["school", 24],
      ].map(
        ([name, size]) =>
          made({ building: [house(box(0, 0, +size), { class: name })] })
            .houses[0][KIND],
      );
      expect(kinds).toEqual([1, 2, 4, 6, 0, 3]);
    });

    it("tells an old tower from a round office block", () => {
      const round = (r: number): Ring =>
        Array.from({ length: 24 }, (_, i) => {
          const a = (i / 24) * 2 * Math.PI;
          return [Math.cos(a) * r, Math.sin(a) * r];
        });
      const kindOf = (r: number, is: Record<string, any>) =>
        made({ building: [house(round(r), is)] }).houses[0][KIND];
      expect(kindOf(8, { height: 62 })).toBe(5);
      expect(kindOf(8, { class: "tower" })).toBe(5);
      expect(kindOf(25, { height: 120 })).toBe(3);
    });

    it("are whole again where the edge of a map tile cut them", () => {
      const { houses } = made({
        building: [
          thing({ id: "one" }, { shapes: [[box(-5, 0, 10, 12)]] }),
          thing({ id: "one" }, { shapes: [[box(5, 0, 10, 12)]] }),
        ],
      });
      expect(houses).toHaveLength(1);
      expect(outlineOf(houses[0])).toHaveLength(4);
    });

    it("count once when two sources drew the same one, and not at all below the ground", () => {
      const { houses } = made({
        building: [
          house(box(0, 0, 14)),
          house(box(1, 0, 12)),
          house(box(60, 0, 14), { is_underground: true }),
          house(box(90, 0, 14), { level: -1 }),
        ],
      });
      expect(houses).toHaveLength(1);
    });

    it("end at the rim", () => {
      const { houses } = made({
        building: [house(box(200, 0, 40)), house(box(260, 0, 40))],
      });
      expect(houses).toHaveLength(1);
      expect(Math.max(...outlineOf(houses[0]).map((p) => far(p)))).toBeLessThan(
        200.3,
      );
    });
  });

  describe("water", () => {
    /** Everything south of a line. */
    const south = (from: number): Ring => [
      [-400, from],
      [400, from],
      [400, 400],
      [-400, 400],
    ];
    const covers = (town: TownFile, kind: number) =>
      town.covers.filter(([k]) => k === kind);

    it("is a surface of its own where it is the sea, with a quay around", () => {
      const town = made(
        { water: [water(south(50))] },
        landscape((_, y) => (y > 50 ? 0 : 0.4)),
      );
      expect(town.water).toHaveLength(1);
      expect(town.land).toHaveLength(1);
      // The place stands on the quay: 1.6 metres above the water.
      expect(town.sea).toBe(-16);
      expect(Math.min(...town.ground.up)).toBeCloseTo(0);
      expect(covers(town, 8)).toHaveLength(0);
    });

    it("is found at its own height, high up in the mountains as well", () => {
      const town = made(
        { water: [water(south(50))] },
        landscape((_, y) => (y > 45 ? 1100 : 1112)),
      );
      expect(Math.abs(town.sea! + 120)).toBeLessThan(4);
    });

    it("belongs to the ground where it runs down a slope", () => {
      const stream = box(0, 0, 40, 390);
      const town = made(
        { water: [water(stream)] },
        landscape((_, y) => 700 - y * 0.2),
      );
      expect(town.sea).toBeNull();
      expect(town.water).toHaveLength(0);
      expect(covers(town, 8)).toHaveLength(1);
    });

    it("belongs to the ground in a pond above the town", () => {
      const town = made(
        { water: [water(box(0, 0, 80))] },
        landscape((x, y) => (Math.hypot(x, y) < 90 ? 40 : 0)),
      );
      expect(town.sea).toBeNull();
      expect(covers(town, 8)).toHaveLength(1);
    });

    it("belongs to the ground in a pool by the sea", () => {
      const town = made(
        {
          water: [
            water(south(50)),
            water(box(0, -100, 12, 25), { class: "swimming_pool" }),
          ],
        },
        landscape((_, y) => (y > 50 ? 0 : 5)),
      );
      expect(Math.abs(town.sea! + 50)).toBeLessThan(4);
      expect(town.water).toHaveLength(1);
      expect(covers(town, 8)).toHaveLength(1);
    });

    it("may be all there is", () => {
      const town = made(
        { water: [water(box(0, 0, 900))] },
        landscape(() => 0),
      );
      expect(town.land).toHaveLength(0);
      expect(town.sea).toBe(-16);
      expect(town.ground.up.every(Number.isFinite)).toBe(true);
    });
  });

  describe("streets", () => {
    const rules = (...list: object[]) => JSON.stringify(list);

    it("are as wide as somebody wrote down, or as usual", () => {
      const { roads } = made({
        segment: [
          road([
            [-50, 0],
            [50, 0],
          ]),
          road(
            [
              [-50, 20],
              [50, 20],
            ],
            { width_rules: rules({ value: 9.5 }) },
          ),
        ],
      });
      expect(roads.map(([, width]) => width)).toEqual([60, 95]);
    });

    it("leave out what nobody sees from above", () => {
      const line: Ring = [
        [-50, 0],
        [50, 0],
      ];
      const { roads } = made({
        segment: [
          road(line, { road_flags: rules({ values: ["is_tunnel"] }) }),
          road(line, { level_rules: rules({ value: -1 }) }),
          road(line, { subtype: "rail", class: "subway" }),
          road(line, { class: "footway", subclass: "sidewalk" }),
        ],
      });
      expect(roads).toHaveLength(0);
    });

    it("know which way the traffic runs", () => {
      const line: Ring = [
        [-50, 0],
        [50, 0],
      ];
      const oneWay = (heading: string) =>
        made({
          segment: [
            road(line, {
              access_restrictions: rules({
                access_type: "denied",
                when: { heading },
              }),
            }),
          ],
        }).roads[0];
      const [, , flags, along] = oneWay("backward");
      expect(flags & 2).toBe(2);
      expect(unpacked(along)[0]).toEqual([-50, 0]);
      expect(unpacked(oneWay("forward")[3])[0]).toEqual([50, 0]);
    });

    it("go over the water on a bridge", () => {
      const town = made(
        {
          water: [water(box(0, 60, 900, 40))],
          segment: [
            road(
              [
                [0, 0],
                [0, 130],
              ],
              { road_flags: rules({ values: ["is_bridge"] }) },
            ),
          ],
        },
        landscape((_, y) => (Math.abs(y - 60) < 20 ? 0 : 6)),
      );
      expect(town.bridges).toHaveLength(1);
      expect(town.roads[0][2] & 1).toBe(1);
    });

    it("have their zebra crossings across them", () => {
      const { crossings } = made({
        segment: [
          road([
            [0, -80],
            [0, 80],
          ]),
        ],
        infrastructure: [
          thing({ class: "crossing" }, { points: [[1, 20]] }),
          // The neighbouring map tile has it as well.
          thing({ class: "crossing" }, { points: [[1.2, 20]] }),
          thing({ class: "crossing" }, { points: [[70, 20]] }),
        ],
      });
      expect(crossings).toEqual([[10, 200, 90, 60]]);
    });
  });
});
