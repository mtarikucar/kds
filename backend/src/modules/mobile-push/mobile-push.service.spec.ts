import { generateKeyPairSync, verify } from "node:crypto";
import { createServer, Http2Server } from "node:http2";
import { AddressInfo } from "node:net";
import { MobilePushService } from "./mobile-push.service";
import { ApnsSender, decodeSecret } from "./push-senders";
import { pushLocale, pushText } from "./mobile-push.texts";

const { privateKey, publicKey } = generateKeyPairSync("ec", {
  namedCurve: "P-256",
});
const p8 = privateKey.export({ type: "pkcs8", format: "pem" }).toString();

const config = (values: Record<string, string>) =>
  ({ get: (k: string) => values[k] }) as any;
const flush = () => new Promise((r) => setImmediate(r));

function make(devices: any[], sender?: any) {
  const prisma = {
    mobileDevice: {
      findMany: jest.fn().mockResolvedValue(devices),
      deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
    },
  };
  const service = new MobilePushService(prisma as any, config({}));
  if (sender) (service as any).senders.ios = sender;
  return { service, prisma };
}

const device = (token: string, user: object, locale = "tr") => ({
  token,
  platform: "ios",
  locale,
  user: { primaryBranchId: null, branchAssignments: [], ...user },
});

describe("MobilePushService", () => {
  it("does nothing, not even a query, without Apple or Google keys", async () => {
    const { service, prisma } = make([]);
    service.notifyBranch("waiterCall", { tenantId: "t", branchId: "b1" });
    await flush();
    expect(prisma.mobileDevice.findMany).not.toHaveBeenCalled();
    expect(service.available()).toEqual({ ios: false, android: false });
  });

  it("starts even when a key is badly pasted", () => {
    const service = new MobilePushService(
      {} as any,
      config({ FCM_SERVICE_ACCOUNT_JSON: "not json" }),
    );
    expect(service.available().android).toBe(false);
  });

  it("only reaches people who may see that branch, each in their language", async () => {
    const send = jest.fn(async (b: any[]) =>
      b.map(() => ({ outcome: "sent" })),
    );
    const { service } = make(
      [
        device("owner", { role: "ADMIN" }, "en"),
        device("waiter-here", { role: "WAITER", primaryBranchId: "b1" }),
        device("waiter-there", { role: "WAITER", primaryBranchId: "b2" }),
        device("manager-there", {
          role: "MANAGER",
          branchAssignments: [{ branchId: "b2" }],
        }),
      ],
      { send },
    );
    service.notifyBranch(
      "waiterCall",
      { tenantId: "t", branchId: "b1" },
      { table: "5" },
    );
    await flush();
    await flush();
    const batch = send.mock.calls[0][0];
    expect(batch.map((b: any) => b.token)).toEqual(["owner", "waiter-here"]);
    expect(batch[0].message.body).toBe("Table 5");
    expect(batch[1].message).toMatchObject({
      title: "Garson çağrılıyor",
      body: "Masa 5",
      channel: "call",
    });
  });

  it("forgets phones the app was removed from", async () => {
    const { service, prisma } = make(
      [device("old", { role: "ADMIN" }), device("new", { role: "ADMIN" })],
      { send: async () => [{ outcome: "gone" }, { outcome: "sent" }] },
    );
    service.notifyBranch("billRequest", { tenantId: "t", branchId: "b1" });
    await flush();
    await flush();
    expect(prisma.mobileDevice.deleteMany).toHaveBeenCalledWith({
      where: { token: { in: ["old"] } },
    });
  });

  it("never throws at the caller when sending fails", async () => {
    const { service } = make([device("x", { role: "ADMIN" })], {
      send: async () => {
        throw new Error("down");
      },
    });
    expect(() =>
      service.notifyBranch("billRequest", { tenantId: "t", branchId: "b" }),
    ).not.toThrow();
    await flush();
  });
});

describe("ApnsSender", () => {
  let server: Http2Server;
  const seen: { headers: any; body: any }[] = [];

  beforeAll((done) => {
    server = createServer();
    server.on("stream", (stream, headers) => {
      let body = "";
      stream.on("data", (c) => (body += c));
      stream.on("end", () => {
        seen.push({ headers, body: JSON.parse(body) });
        const token = String(headers[":path"]).split("/").pop();
        if (token === "removed") {
          stream.respond({ ":status": 410 });
          stream.end('{"reason":"Unregistered"}');
        } else if (token === "refused") {
          stream.respond({ ":status": 403 });
          stream.end('{"reason":"InvalidProviderToken"}');
        } else {
          stream.respond({ ":status": 200 });
          stream.end();
        }
      });
    });
    server.listen(0, "127.0.0.1", done);
  });
  afterAll((done) => {
    server.close(done);
  });

  const sender = (host: string) =>
    new ApnsSender({
      key: decodeSecret(Buffer.from(p8).toString("base64")),
      keyId: "KEY1234567",
      teamId: "TEAM123456",
      topic: "com.hummytummy.app",
      host,
    });
  const message = { title: "T", body: "B", path: "/pos", channel: "call" };

  it("signs as Apple expects and reads each answer", async () => {
    const port = (server.address() as AddressInfo).port;
    const results = await sender(`http://127.0.0.1:${port}`).send(
      ["good", "removed", "refused"].map((token) => ({ token, message })),
    );
    expect(results.map((r) => r.outcome)).toEqual(["sent", "gone", "failed"]);
    expect(results[2].reason).toContain("InvalidProviderToken");

    const { headers, body } = seen[0];
    expect(headers["apns-topic"]).toBe("com.hummytummy.app");
    expect(body).toMatchObject({
      aps: { alert: { title: "T", body: "B" }, sound: "default" },
      path: "/pos",
    });
    const [h, p, s] = String(headers.authorization).slice(7).split(".");
    expect(JSON.parse(Buffer.from(h, "base64url").toString())).toEqual({
      alg: "ES256",
      kid: "KEY1234567",
    });
    expect(
      verify(
        "SHA256",
        Buffer.from(`${h}.${p}`),
        { key: publicKey, dsaEncoding: "ieee-p1363" },
        Buffer.from(s, "base64url"),
      ),
    ).toBe(true);
  });

  it("reports a failure when Apple cannot be reached", async () => {
    const [r] = await sender("http://127.0.0.1:1").send([
      { token: "good", message },
    ]);
    expect(r.outcome).toBe("failed");
  });
});

describe("texts", () => {
  it("falls back to Turkish and to a plain line when nothing is known", () => {
    expect(pushLocale("de-DE")).toBe("tr");
    expect(pushLocale("en-US")).toBe("en");
    expect(pushText("orderToApprove", "tr", {})).toEqual({
      title: "Yeni sipariş onay bekliyor",
      body: "Görmek için dokunun",
    });
    expect(
      pushText("platformOrder", "tr", {
        platform: "Getir",
        items: 3,
        orderNumber: "A-12",
      }),
    ).toEqual({ title: "Yeni Getir siparişi", body: "3 ürün · Sipariş A-12" });
  });
});
