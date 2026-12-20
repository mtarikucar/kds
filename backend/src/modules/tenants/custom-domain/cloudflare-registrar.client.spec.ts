import axios from "axios";
import {
  CloudflareRegistrarClient,
  HUMMYTUMMY_REGISTRANT,
} from "./cloudflare-registrar.client";

jest.mock("axios");

describe("CloudflareRegistrarClient.register", () => {
  const env = { ...process.env };
  beforeEach(() => {
    process.env.CLOUDFLARE_REGISTRAR_API_TOKEN = "tok";
    process.env.CLOUDFLARE_ACCOUNT_ID = "a".repeat(32);
    delete process.env.CLOUDFLARE_REGISTRAR_CONTACT;
    (axios.request as jest.Mock).mockResolvedValue({
      status: 201,
      data: { success: true, result: { state: "succeeded", completed: true } },
    });
  });
  afterAll(() => (process.env = env));

  it("always sends HummyTummy as registrant, never the shared account default", async () => {
    await new CloudflareRegistrarClient().register("lezzet.com");
    const req = (axios.request as jest.Mock).mock.calls[0][0];
    expect(req.data.contacts).toEqual({ registrant: HUMMYTUMMY_REGISTRANT });
    expect(req.data.contacts.registrant.email).toBe("admin@hummytummy.com");
    expect(req.data.auto_renew).toBe(true);
  });

  it("lets CLOUDFLARE_REGISTRAR_CONTACT override the registrant", async () => {
    process.env.CLOUDFLARE_REGISTRAR_CONTACT = JSON.stringify({
      email: "x@hummytummy.com",
    });
    await new CloudflareRegistrarClient().register("lezzet.com");
    const req = (axios.request as jest.Mock).mock.calls.at(-1)[0];
    expect(req.data.contacts).toEqual({
      registrant: { email: "x@hummytummy.com" },
    });
  });
});
