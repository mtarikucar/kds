import { INestApplication } from "@nestjs/common";
import { ThrottlerStorage } from "@nestjs/throttler";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import * as bcrypt from "bcryptjs";
import request from "supertest";
import { PrismaService } from "../src/prisma/prisma.service";
import {
  bootHttpApp,
  loginAs,
  resetDb,
  seedLiveTenant,
} from "./helpers/e2e-db";

const CALLBACK = "https://assistant.test/callback";
const RESOURCE = "https://hummytummy.com/api/mcp";

/** A restaurant's own AI assistant, from asking for access to using it. */
describe("AI assistant connection (MCP over OAuth)", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let clientId: string;

  beforeAll(async () => {
    delete process.env.FRONTEND_URL;
    ({ app, prisma } = await bootHttpApp((b) =>
      b.overrideProvider(ThrottlerStorage).useValue({
        increment: async () => ({
          totalHits: 1,
          timeToExpire: 60,
          isBlocked: false,
          timeToBlockExpire: 0,
        }),
      }),
    ));
    // The tools call our own API over the network, so really listen.
    await app.listen(0, "127.0.0.1");
  });
  afterAll(() => app.close());
  beforeEach(async () => {
    await resetDb(prisma);
    clientId = (await register()).body.client_id;
  });

  const http = () => request(app.getHttpServer());
  const register = (uris = [CALLBACK]) =>
    http()
      .post("/api/oauth/register")
      .send({ client_name: "Test Asistanı", redirect_uris: uris });

  async function ask(over: Record<string, string> = {}) {
    const verifier = randomBytes(32).toString("base64url");
    const res = await http()
      .get("/api/oauth/authorize")
      .query({
        response_type: "code",
        client_id: clientId,
        redirect_uri: CALLBACK,
        code_challenge: createHash("sha256")
          .update(verifier)
          .digest("base64url"),
        code_challenge_method: "S256",
        state: "abc",
        resource: RESOURCE,
        ...over,
      })
      .expect(302);
    const to = new URL(res.headers.location);
    return { verifier, to, id: to.searchParams.get("request") };
  }

  const answer = (id: string, jwt: string, access = "write") =>
    http()
      .post(`/api/v1/assistants/requests/${id}/approve`)
      .set("Authorization", `Bearer ${jwt}`)
      .send({ access });

  const token = (form: Record<string, string>) =>
    http()
      .post("/api/oauth/token")
      .type("form")
      .send({ client_id: clientId, ...form });

  async function connect(jwt: string, access = "write") {
    const { verifier, id } = await ask();
    const { body } = await answer(id, jwt, access).expect(201);
    const code = new URL(body.redirect).searchParams.get("code");
    const form = {
      grant_type: "authorization_code",
      code,
      code_verifier: verifier,
      redirect_uri: CALLBACK,
    };
    const res = await token(form).expect(200);
    return { ...res.body, form } as {
      access_token: string;
      refresh_token: string;
      scope: string;
      form: Record<string, string>;
    };
  }

  const rpc = (accessToken: string, method: string, params: object = {}) =>
    http()
      .post("/api/mcp")
      .set("Authorization", `Bearer ${accessToken}`)
      .set("Accept", "application/json, text/event-stream")
      .set("MCP-Protocol-Version", "2025-11-25")
      .send({ jsonrpc: "2.0", id: 1, method, params });
  const parse = (res: request.Response) =>
    res.body?.jsonrpc
      ? res.body
      : JSON.parse(/^data: (.+)$/m.exec(res.text)?.[1] ?? "null");
  async function call(accessToken: string, name: string, args: object = {}) {
    const res = await rpc(accessToken, "tools/call", {
      name,
      arguments: args,
    }).expect(200);
    const { result, error } = parse(res);
    const text = result?.content?.[0]?.text ?? error?.message;
    return {
      failed: !!error || !!result?.isError,
      text,
      data: text?.startsWith("{") ? JSON.parse(text) : null,
    };
  }

  async function restaurant(opts: { role?: string; lapsed?: boolean } = {}) {
    const t = await seedLiveTenant(prisma, opts);
    const jwt = await loginAs(app, t.email, t.password);
    const category = await prisma.category.create({
      data: { name: "Çorbalar", tenantId: t.tenantId },
    });
    const product = await prisma.product.create({
      data: {
        name: `Mercimek ${randomUUID().slice(0, 4)}`,
        price: 90,
        tenantId: t.tenantId,
        categoryId: category.id,
      },
    });
    return { ...t, jwt, category, product };
  }

  it("tells an unknown caller where to ask for access", async () => {
    const res = await http().post("/api/mcp").send({}).expect(401);
    expect(res.headers["www-authenticate"]).toBe(
      'Bearer resource_metadata="https://hummytummy.com/.well-known/oauth-protected-resource/api/mcp", scope="hummytummy:read hummytummy:write"',
    );
    const bad = await rpc("hta_nope", "tools/list").expect(401);
    expect(bad.headers["www-authenticate"]).toContain('error="invalid_token"');
  });

  it("does not take a panel login as an assistant's key, nor the reverse", async () => {
    const t = await restaurant();
    await rpc(t.jwt, "tools/list").expect(401);
    const c = await connect(t.jwt);
    await http()
      .get("/api/menu/products")
      .set("Authorization", `Bearer ${c.access_token}`)
      .set("X-Branch-Id", t.branchId)
      .expect(401);
  });

  it("connects, reads and changes the menu of its own restaurant only", async () => {
    const mine = await restaurant();
    const other = await restaurant();
    const c = await connect(mine.jwt);
    expect(c.scope).toBe("hummytummy:read hummytummy:write");

    const menu = await call(c.access_token, "list_products");
    expect(menu.data.items.map((p: any) => p.id)).toEqual([mine.product.id]);

    const changed = await call(c.access_token, "update_product", {
      product_id: mine.product.id,
      price: 110,
    });
    expect(changed.failed).toBe(false);
    const row = await prisma.product.findUnique({
      where: { id: mine.product.id },
    });
    expect(Number(row.price)).toBe(110);

    // Knowing another restaurant's ids gets an assistant nowhere.
    expect(
      (
        await call(c.access_token, "update_product", {
          product_id: other.product.id,
          price: 1,
        })
      ).failed,
    ).toBe(true);
    expect(
      (
        await call(c.access_token, "list_products", {
          branch_id: other.branchId,
        })
      ).failed,
    ).toBe(true);
    const untouched = await prisma.product.findUnique({
      where: { id: other.product.id },
    });
    expect(Number(untouched.price)).toBe(90);
  });

  it("cannot reach outside a tool's own address through an id", async () => {
    const t = await restaurant();
    const c = await connect(t.jwt);
    const res = await call(c.access_token, "get_order", {
      order_id: "../users/me/profile",
    });
    expect(res.failed).toBe(true);
  });

  it("gives a read-only connection no way to change anything", async () => {
    const t = await restaurant();
    const c = await connect(t.jwt, "read");
    expect(c.scope).toBe("hummytummy:read");
    const { result } = parse(await rpc(c.access_token, "tools/list"));
    const names = result.tools.map((x: any) => x.name);
    expect(names).toContain("list_products");
    expect(
      result.tools.every((x: any) => x.annotations.readOnlyHint === true),
    ).toBe(true);
    const res = await call(c.access_token, "update_product", {
      product_id: t.product.id,
      price: 1,
    });
    expect(res.failed).toBe(true);
    const row = await prisma.product.findUnique({
      where: { id: t.product.id },
    });
    expect(Number(row.price)).toBe(90);
  });

  it("never gives more than the assistant asked for", async () => {
    const t = await restaurant();
    const { id, verifier } = await ask({ scope: "hummytummy:read" });
    const { body } = await answer(id, t.jwt, "write").expect(201);
    const code = new URL(body.redirect).searchParams.get("code");
    const res = await token({
      grant_type: "authorization_code",
      code,
      code_verifier: verifier,
    }).expect(200);
    expect(res.body.scope).toBe("hummytummy:read");
  });

  it("keeps customers' phone and e-mail to itself", async () => {
    const t = await restaurant();
    await prisma.customer.create({
      data: {
        name: "Ayşe Yılmaz",
        phone: "+905551112233",
        email: "ayse@example.com",
        tenantId: t.tenantId,
        totalOrders: 3,
      },
    });
    const c = await connect(t.jwt);
    const res = await call(c.access_token, "list_customers");
    expect(res.data.items[0]).toMatchObject({
      name: "Ayşe Yılmaz",
      orderCount: 3,
    });
    expect(res.text).not.toMatch(/5551112233|ayse@example/);
  });

  it("answers in words when the package does not include a report", async () => {
    const t = await restaurant();
    const c = await connect(t.jwt);
    const res = await call(c.access_token, "sales_summary");
    expect(res.failed).toBe(true);
    expect(res.text).toContain("paket");
  });

  it("lets a lapsed restaurant look and disconnect, but not change", async () => {
    const t = await restaurant({ lapsed: true });
    const c = await connect(t.jwt);
    expect((await call(c.access_token, "list_products")).failed).toBe(false);
    const res = await call(c.access_token, "create_category", { name: "Yeni" });
    expect(res.failed).toBe(true);
    const list = await http()
      .get("/api/v1/assistants")
      .set("Authorization", `Bearer ${t.jwt}`)
      .expect(200);
    await http()
      .delete(`/api/v1/assistants/${list.body.connections[0].id}`)
      .set("Authorization", `Bearer ${t.jwt}`)
      .expect(200);
    await rpc(c.access_token, "tools/list").expect(401);
  });

  it("records an expense for the person who connected it", async () => {
    const t = await restaurant();
    const c = await connect(t.jwt);
    const res = await call(c.access_token, "record_expense", {
      category: "SUPPLIES",
      description: "Peçete",
      amount: 250,
      date: "2026-12-01",
      payment_method: "CARD",
    });
    expect(res.data).toMatchObject({
      date: "2026-12-01",
      category: "SUPPLIES",
    });
    expect(
      await prisma.expense.count({ where: { tenantId: t.tenantId } }),
    ).toBe(1);
  });

  it("shows waiters neither the consent page nor the connections", async () => {
    const t = await restaurant();
    const waiter = await prisma.user.create({
      data: {
        email: `g-${randomUUID()}@example.com`,
        password: bcrypt.hashSync("Passw0rd1", 4),
        firstName: "Gül",
        lastName: "Garson",
        role: "WAITER",
        tenantId: t.tenantId,
        primaryBranchId: t.branchId,
        emailVerified: true,
      },
    });
    const jwt = await loginAs(app, waiter.email, "Passw0rd1");
    const { id } = await ask();
    await answer(id, jwt).expect(403);
    await http()
      .get("/api/v1/assistants")
      .set("Authorization", `Bearer ${jwt}`)
      .expect(403);
  });

  it("shows a manager only their own connections, the admin all", async () => {
    const t = await restaurant();
    await connect(t.jwt);
    const manager = await prisma.user.create({
      data: {
        email: `m-${randomUUID()}@example.com`,
        password: bcrypt.hashSync("Passw0rd1", 4),
        firstName: "Mert",
        lastName: "Müdür",
        role: "MANAGER",
        tenantId: t.tenantId,
        primaryBranchId: t.branchId,
        emailVerified: true,
        branchAssignments: {
          create: { branchId: t.branchId, tenantId: t.tenantId } as never,
        },
      },
    });
    const jwt = await loginAs(app, manager.email, "Passw0rd1");
    const c = await connect(jwt);
    const seen = async (who: string) =>
      (
        await http()
          .get("/api/v1/assistants")
          .set("Authorization", `Bearer ${who}`)
          .expect(200)
      ).body.connections;
    const own = await seen(jwt);
    expect(own).toHaveLength(1);
    const all = await seen(t.jwt);
    expect(all).toHaveLength(2);
    const admins = all.find((x: any) => x.own);
    await http()
      .delete(`/api/v1/assistants/${admins.id}`)
      .set("Authorization", `Bearer ${jwt}`)
      .expect(404);

    // Losing the role ends the connection at once.
    await prisma.user.update({
      where: { id: manager.id },
      data: { role: "WAITER" },
    });
    await rpc(c.access_token, "tools/list").expect(401);
  });

  it.each([
    ["the password changed", { tokenVersion: { increment: 1 } }],
    ["the person left", { status: "INACTIVE" }],
  ])("ends the connection when %s", async (_why, data) => {
    const t = await restaurant();
    const c = await connect(t.jwt);
    await rpc(c.access_token, "tools/list").expect(200);
    await prisma.user.update({ where: { id: t.userId }, data });
    await rpc(c.access_token, "tools/list").expect(401);
    const again = await token({
      grant_type: "refresh_token",
      refresh_token: c.refresh_token,
    }).expect(400);
    expect(again.body.error).toBe("invalid_grant");
  });

  it("refuses the demo restaurant's shared session", async () => {
    const demo = await http().post("/api/auth/demo-session/public").send({});
    const { id } = await ask();
    await answer(id, demo.body.accessToken).expect(403);
  });

  describe("codes and keys", () => {
    it("takes a code once; a replay closes what it opened", async () => {
      const t = await restaurant();
      const c = await connect(t.jwt);
      const replay = await token(c.form).expect(400);
      expect(replay.body.error).toBe("invalid_grant");
      await rpc(c.access_token, "tools/list").expect(401);
    });

    it("needs the verifier, the same app and a fresh code", async () => {
      const t = await restaurant();
      const { id, verifier } = await ask();
      const { body } = await answer(id, t.jwt).expect(201);
      const code = new URL(body.redirect).searchParams.get("code");
      const form = { grant_type: "authorization_code", code };
      await token({ ...form, code_verifier: "x".repeat(43) }).expect(400);
      const other = (await register()).body.client_id;
      await token({
        ...form,
        code_verifier: verifier,
        client_id: other,
      }).expect(400);
      await prisma.assistantAccessRequest.updateMany({
        data: { codeExpiresAt: new Date(0) },
      });
      await token({ ...form, code_verifier: verifier }).expect(400);
      expect(await prisma.assistantConnection.count()).toBe(0);
    });

    it("answers one request once", async () => {
      const t = await restaurant();
      const { id } = await ask();
      await answer(id, t.jwt).expect(201);
      await answer(id, t.jwt).expect(404);
    });

    it("renews keys, forgives a quick repeat, and closes on a late one", async () => {
      const t = await restaurant();
      const c = await connect(t.jwt);
      const form = {
        grant_type: "refresh_token",
        refresh_token: c.refresh_token,
      };
      const next = await token(form).expect(200);
      expect(next.body.refresh_token).not.toBe(c.refresh_token);
      await rpc(next.body.access_token, "tools/list").expect(200);
      await token(form).expect(200);

      await prisma.assistantToken.updateMany({
        where: { usedAt: { not: null } },
        data: { usedAt: new Date(Date.now() - 10 * 60_000) },
      });
      await token(form).expect(400);
      await rpc(next.body.access_token, "tools/list").expect(401);
    });

    it("stores no key in the clear", async () => {
      const t = await restaurant();
      const c = await connect(t.jwt);
      const rows = JSON.stringify([
        await prisma.assistantToken.findMany(),
        await prisma.assistantAccessRequest.findMany(),
      ]);
      for (const s of [c.access_token, c.refresh_token, c.form.code]) {
        expect(rows).not.toContain(s);
      }
    });

    it("lets the assistant hang up", async () => {
      const t = await restaurant();
      const c = await connect(t.jwt);
      await http()
        .post("/api/oauth/revoke")
        .type("form")
        .send({ token: c.refresh_token })
        .expect(200);
      await rpc(c.access_token, "tools/list").expect(401);
    });
  });

  describe("asking for access", () => {
    it("never redirects to an address the app did not register", async () => {
      const { to } = await ask({ redirect_uri: "https://evil.test/callback" });
      expect(to.origin).toBe("https://hummytummy.com");
      expect(to.searchParams.get("error")).toBe("invalid_redirect_uri");
      const unknown = await ask({ client_id: "ht_unknown" });
      expect(unknown.to.origin).toBe("https://hummytummy.com");
    });

    it.each([
      [{ code_challenge_method: "plain" }, "invalid_request"],
      [{ response_type: "token" }, "unsupported_response_type"],
      [{ resource: "https://other.test/mcp" }, "invalid_target"],
    ])("sends the app's own mistake %j back to it", async (over, error) => {
      const { to } = await ask(over as any);
      expect(to.origin + to.pathname).toBe(CALLBACK);
      expect(to.searchParams.get("error")).toBe(error);
      expect(to.searchParams.get("state")).toBe("abc");
      expect(to.searchParams.get("iss")).toBe("https://hummytummy.com");
    });

    it("refuses to register an address a browser would run", async () => {
      const res = await register(["javascript:alert(1)"]).expect(400);
      expect(res.body.error).toBe("invalid_redirect_uri");
    });

    it("does not fetch a client address inside our own network", async () => {
      const { to } = await ask({ client_id: "https://127.0.0.1/client.json" });
      expect(to.searchParams.get("error")).toBe("invalid_client");
    });

    it("tells the assistant when the user says no", async () => {
      const t = await restaurant();
      const { id } = await ask();
      const res = await http()
        .post(`/api/v1/assistants/requests/${id}/deny`)
        .set("Authorization", `Bearer ${t.jwt}`)
        .expect(201);
      const to = new URL(res.body.redirect);
      expect(to.searchParams.get("error")).toBe("access_denied");
    });
  });
});
