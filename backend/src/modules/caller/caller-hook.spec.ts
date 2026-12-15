import { NotFoundException } from "@nestjs/common";
import { parseLooseCallerPayload, coerceLooseKind } from "./caller-hook.parser";
import { CallerSettingsService } from "./caller-settings.service";
import { CallerController } from "./caller.controller";
import { CallerPopupRelay } from "./caller-popup.relay";

describe("parseLooseCallerPayload", () => {
  const now = new Date("2026-12-15T12:00:30Z");

  it("reads a Turkish number from a GET query and normalises it", () => {
    const ev = parseLooseCallerPayload(
      "pbx",
      { arayan: "0532 111 22 33", uniqueid: "abc" },
      undefined,
      now,
    );
    expect(ev).toMatchObject({
      providerId: "pbx",
      callId: "abc",
      kind: "incoming",
      e164: "+905321112233",
    });
  });

  it("reads JSON bodies, event kinds and dedups a ring without an id per minute", () => {
    const a = parseLooseCallerPayload(
      "pbx",
      {},
      { caller_id_number: "+905321112233", event_type: "hangup" },
      now,
    );
    const b = parseLooseCallerPayload(
      "pbx",
      {},
      { caller_id_number: "+905321112233", event_type: "hangup" },
      new Date("2026-12-15T12:00:55Z"),
    );
    expect(a?.kind).toBe("ended");
    expect(a?.callId).toBe(b?.callId);
  });

  it("ignores payloads with no usable number", () => {
    expect(
      parseLooseCallerPayload("pbx", { caller: "anonymous" }, undefined),
    ).toBeNull();
    expect(parseLooseCallerPayload("pbx", {}, { foo: 1 })).toBeNull();
  });

  it("maps the usual event words", () => {
    expect(coerceLooseKind("RINGING")).toBe("incoming");
    expect(coerceLooseKind("answered")).toBe("answered");
    expect(coerceLooseKind("NOANSWER")).toBe("missed");
    expect(coerceLooseKind("cevapsız")).toBe("missed");
    expect(coerceLooseKind(undefined)).toBe("incoming");
  });
});

describe("CallerSettingsService", () => {
  it("a rotated token verifies; a wrong one does not", async () => {
    let stored: any = null;
    const prisma: any = {
      integrationSettings: {
        findFirst: jest.fn(async () => stored),
        create: jest.fn(async ({ data }: any) => {
          stored = { id: "i1", ...data };
          return stored;
        }),
        update: jest.fn(async ({ data }: any) => {
          stored = { ...stored, ...data };
          return stored;
        }),
      },
    };
    const svc = new CallerSettingsService(prisma);
    expect((await svc.getStatus("t1")).configured).toBe(false);
    const { token } = await svc.rotate("t1");
    expect(stored.config.token).not.toContain(token); // stored encrypted
    expect(await svc.verify("t1", token)).toBe(true);
    expect(await svc.verify("t1", token.slice(0, -1) + "x")).toBe(false);
    expect(await svc.verify("t2", token)).toBe(false); // context-bound
    expect((await svc.getStatus("t1")).configured).toBe(true);
  });
});

describe("CallerController hook + link", () => {
  function make(verify: boolean) {
    const caller = { ingest: jest.fn().mockResolvedValue({ id: "c1" }) };
    const settings = { verify: jest.fn().mockResolvedValue(verify) };
    const prisma: any = {
      order: { findFirst: jest.fn().mockResolvedValue({ id: "o1" }) },
      callerEvent: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    };
    const ctrl = new CallerController(
      caller as any,
      {} as any,
      {} as any,
      settings as any,
      prisma,
    );
    return { ctrl, caller, prisma };
  }

  it("rejects a wrong token without saying why", async () => {
    const { ctrl, caller } = make(false);
    await expect(
      ctrl.hookGet("t1", "bad", { query: { caller: "05321112233" } } as any),
    ).rejects.toThrow(NotFoundException);
    expect(caller.ingest).not.toHaveBeenCalled();
  });

  it("ingests a ring from the PBX URL", async () => {
    const { ctrl, caller } = make(true);
    const res = await ctrl.hookPost("t1", "good", {
      query: {},
      body: { from: "05321112233", status: "ringing" },
    } as any);
    expect(res).toEqual({ ingested: 1 });
    expect(caller.ingest.mock.calls[0][0]).toBe("t1");
    expect(caller.ingest.mock.calls[0][1]).toMatchObject({
      e164: "+905321112233",
      kind: "incoming",
    });
  });

  it("a test call from settings always gets its own id", async () => {
    const { ctrl, caller } = make(true);
    await ctrl.localCall({ user: { tenantId: "t1" } } as any, {
      phone: "05321112233",
      test: true,
    });
    await ctrl.localCall({ user: { tenantId: "t1" } } as any, {
      phone: "05321112233",
      test: true,
    });
    const [a, b] = caller.ingest.mock.calls.map((c) => c[1]);
    expect(a.providerId).toBe("test");
    expect(a.callId).not.toBe(b.callId);
  });

  it("links the order taken on a call, tenant-scoped", async () => {
    const { ctrl, prisma } = make(true);
    await ctrl.linkOrder({ user: { tenantId: "t1", id: "u1" } } as any, "c1", {
      orderId: "o1",
    });
    expect(prisma.callerEvent.updateMany).toHaveBeenCalledWith({
      where: { id: "c1", tenantId: "t1" },
      data: { orderId: "o1", agentUserId: "u1" },
    });
  });
});

describe("CallerPopupRelay", () => {
  it("pushes a ring with the customer and recent orders to every branch", async () => {
    const prisma: any = {
      callerEvent: {
        findFirst: jest
          .fn()
          .mockResolvedValue({ branchId: null, occurredAt: new Date() }),
      },
      branch: {
        findMany: jest.fn().mockResolvedValue([{ id: "b1" }, { id: "b2" }]),
      },
      customer: {
        findFirst: jest.fn().mockResolvedValue({
          id: "cu1",
          name: "Ayşe",
          address: "Atatürk Cd. 5",
          notes: null,
        }),
      },
      order: {
        findMany: jest
          .fn()
          .mockResolvedValue([
            {
              id: "o1",
              orderNumber: "A-1",
              finalAmount: 120,
              createdAt: new Date(),
              type: "DELIVERY",
            },
          ]),
        count: jest.fn().mockResolvedValue(7),
      },
    };
    const gateway = { emitCallerEvent: jest.fn() };
    const relay = new CallerPopupRelay(
      prisma,
      { on: jest.fn() } as any,
      gateway as any,
    );
    await relay.relay({
      id: "e1",
      type: "caller.incoming.v1",
      tenantId: "t1",
      payload: {
        callerEventId: "c1",
        providerId: "pbx",
        callId: "x",
        e164: "+905321112233",
        customerId: "cu1",
      },
      idempotencyKey: "e1",
      createdAt: new Date(),
    });
    const [tenantId, branches, payload] = gateway.emitCallerEvent.mock.calls[0];
    expect(tenantId).toBe("t1");
    expect(branches).toEqual(["b1", "b2"]);
    expect(payload).toMatchObject({
      kind: "incoming",
      phone: "+905321112233",
      orderCount: 7,
      customer: { name: "Ayşe", address: "Atatürk Cd. 5" },
    });
    expect(payload.recentOrders[0].finalAmount).toBe("120");
  });
});
