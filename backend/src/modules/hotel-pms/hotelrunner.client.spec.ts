import { HotelRunnerClient, HotelRunnerError } from "./hotelrunner.client";

function res(status: number, body: unknown) {
  return { ok: status < 400, status, json: async () => body } as any;
}

describe("HotelRunnerClient", () => {
  const creds = {
    baseUrl: "https://app.hotelrunner.com/",
    token: "tk&1",
    hrId: "678",
  };

  it("lists in-house guests with token and hr_id on the query", async () => {
    const f = jest.fn().mockResolvedValue(
      res(200, {
        status: "success",
        data: [
          {
            room_id: 18347,
            room_identifier: "101",
            reservation_id_customer_id: "36129:55430289",
            customer_name: "Eric Martin",
          },
        ],
      }),
    );
    const out = await new HotelRunnerClient(creds, f).inHouse();
    expect(f.mock.calls[0][0]).toBe(
      "https://app.hotelrunner.com/api/v1/apps/line_items/in_house?token=tk%261&hr_id=678",
    );
    expect(out).toEqual([
      {
        roomId: 18347,
        roomNumber: "101",
        reservationRef: "36129:55430289",
        guestName: "Eric Martin",
      },
    ]);
  });

  it("maps departments to their api_code", async () => {
    const f = jest.fn().mockResolvedValue(
      res(200, {
        status: "success",
        data: [
          {
            id: 37,
            name: "F&B",
            type_code: "f-b",
            api_code: "HR:37",
            type: "expense",
          },
        ],
      }),
    );
    expect(await new HotelRunnerClient(creds, f).departments()).toEqual([
      { id: "HR:37", name: "F&B", type: "expense", typeCode: "f-b" },
    ]);
  });

  it("posts and cancels with JSON bodies", async () => {
    const f = jest.fn().mockResolvedValue(res(200, { status: "success" }));
    const c = new HotelRunnerClient(creds, f);
    await c.post({
      transaction_id: "t1",
      invoice_number: "42",
      pos_id: "9",
      reservation_id_customer_id: "1:2",
      posts: [],
    });
    await c.cancel("9", "t1");
    expect(f.mock.calls[0][0]).toContain("/api/v1/apps/pos/postings?");
    expect(f.mock.calls[0][1].method).toBe("POST");
    expect(JSON.parse(f.mock.calls[0][1].body).transaction_id).toBe("t1");
    expect(f.mock.calls[1][0]).toContain("/api/v1/apps/pos/postings/cancel?");
    expect(JSON.parse(f.mock.calls[1][1].body)).toEqual({
      pos_id: "9",
      transaction_id: "t1",
    });
  });

  it("throws on a non-success answer", async () => {
    const f = jest
      .fn()
      .mockResolvedValue(
        res(401, { status: "error", message: "Invalid token" }),
      );
    await expect(new HotelRunnerClient(creds, f).inHouse()).rejects.toThrow(
      /Invalid token/,
    );
  });

  it("throws a HotelRunnerError when the network fails", async () => {
    const f = jest.fn().mockRejectedValue(new Error("ECONNRESET"));
    await expect(
      new HotelRunnerClient(creds, f).inHouse(),
    ).rejects.toBeInstanceOf(HotelRunnerError);
  });

  it("never repeats the API token from HotelRunner's error text", async () => {
    const f = jest.fn().mockResolvedValue(
      res(401, {
        status: "error",
        message: "Invalid API key (tk&1) specified.",
      }),
    );
    const err = await new HotelRunnerClient(creds, f)
      .inHouse()
      .catch((e: Error) => e);
    expect(err).toBeInstanceOf(HotelRunnerError);
    expect((err as Error).message).toBe(
      "HotelRunner: Invalid API key (***) specified.",
    );
  });
});
