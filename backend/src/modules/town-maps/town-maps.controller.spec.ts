import { plainToInstance } from "class-transformer";
import { validate } from "class-validator";
import { TownMapQueryDto, TownMapsController } from "./town-maps.controller";
import { TownMapsService, type TownMapAnswer } from "./town-maps.service";

const AT = { lat: 41.0236, lng: 28.9772 };

describe("TownMapsController", () => {
  /** What the browser gets for an answer of the service. */
  async function get(answer: TownMapAnswer) {
    const got = {
      status: 200,
      headers: {} as Record<string, string>,
      type: "",
      body: null as Buffer | null,
    };
    const res: any = {
      status: (s: number) => ((got.status = s), res),
      type: (t: string) => ((got.type = t), res),
      set: (a: any, b?: string) => (
        Object.assign(got.headers, typeof a === "string" ? { [a]: b } : a),
        res
      ),
      send: (b: Buffer) => void (got.body = b),
      end: () => undefined,
    };
    const around = jest.fn().mockResolvedValue(answer);
    const controller = new TownMapsController({
      around,
    } as unknown as TownMapsService);
    await controller.around({ user: { tenantId: "t1" } }, AT, res);
    expect(around).toHaveBeenCalledWith("t1", AT);
    return got;
  }

  it("sends the map as it is kept, for the browser to keep as well", async () => {
    const { status, type, headers, body } = await get({
      state: "ready",
      file: new Uint8Array([31, 139]),
      tag: "1-abc",
    });
    expect([status, type]).toEqual([200, "json"]);
    expect(headers).toMatchObject({
      "Content-Encoding": "gzip",
      ETag: '"1-abc"',
    });
    expect(headers["Cache-Control"]).toMatch(/^private, max-age=/);
    expect(body).toEqual(Buffer.from([31, 139]));
  });

  it("says that one is being made, or that there is none, and nobody keeps that", async () => {
    expect(await get({ state: "making" })).toMatchObject({
      status: 202,
      body: null,
      headers: { "Cache-Control": "no-store" },
    });
    expect(await get({ state: "none" })).toMatchObject({
      status: 204,
      body: null,
      headers: { "Cache-Control": "no-store" },
    });
  });

  it("wants a place on earth", async () => {
    const wrong = async (query: object) =>
      (await validate(plainToInstance(TownMapQueryDto, query))).map(
        (e) => e.property,
      );
    expect(await wrong({ lat: "41.0236", lng: "28.9772" })).toEqual([]);
    expect(await wrong({ lat: "91", lng: "181" })).toEqual(["lat", "lng"]);
    expect(await wrong({})).toEqual(["lat", "lng"]);
  });
});
