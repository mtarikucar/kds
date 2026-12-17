import { createHmac } from "crypto";
import axios from "axios";
import { buildIyzicoAuthHeaders, IyzicoClient } from "./iyzico.client";

jest.mock("axios");

describe("iyzico IYZWSv2 auth", () => {
  it("signs randomKey + uriPath + body with HMAC-SHA256 (hex) and base64s the auth string", () => {
    const h = buildIyzicoAuthHeaders(
      { apiKey: "api", secretKey: "secret" },
      "/payment/bin/check",
      '{"binNumber":"554960"}',
      "123456789",
    );
    const sig = createHmac("sha256", "secret")
      .update('123456789/payment/bin/check{"binNumber":"554960"}')
      .digest("hex");
    const decoded = Buffer.from(
      h.Authorization.replace(/^IYZWSv2 /, ""),
      "base64",
    ).toString("utf8");
    expect(decoded).toBe(`apiKey:api&randomKey:123456789&signature:${sig}`);
    expect(h["x-iyzi-rnd"]).toBe("123456789");
  });
});

describe("IyzicoClient.retrieveCheckout", () => {
  const cfg = {
    provider: "iyzico" as const,
    apiKey: "a",
    secretKey: "s",
    sandbox: true,
  };
  const post = axios.post as jest.Mock;

  it("posts to the sandbox host and maps SUCCESS + fraud ok → success", async () => {
    post.mockResolvedValue({
      data: {
        status: "success",
        paymentStatus: "SUCCESS",
        fraudStatus: 1,
        basketId: "SP1",
        paidPrice: 25,
      },
    });
    const r = await new IyzicoClient().retrieveCheckout(cfg, "tok", "SP1");
    expect(post.mock.calls[0][0]).toBe(
      "https://sandbox-api.iyzipay.com/payment/iyzipos/checkoutform/auth/ecom/detail",
    );
    expect(r).toMatchObject({
      status: "success",
      basketId: "SP1",
      paidPrice: "25",
    });
  });

  it("treats fraud review as pending and FAILURE as failed", async () => {
    post.mockResolvedValueOnce({
      data: { status: "success", paymentStatus: "SUCCESS", fraudStatus: 0 },
    });
    expect((await new IyzicoClient().retrieveCheckout(cfg, "t")).status).toBe(
      "pending",
    );
    post.mockResolvedValueOnce({
      data: { status: "success", paymentStatus: "FAILURE" },
    });
    expect((await new IyzicoClient().retrieveCheckout(cfg, "t")).status).toBe(
      "failed",
    );
  });
});
