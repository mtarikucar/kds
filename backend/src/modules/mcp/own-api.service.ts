import { Injectable } from "@nestjs/common";
import { HttpAdapterHost } from "@nestjs/core";
import { AddressInfo } from "node:net";
import { UserRole } from "../../common/constants/roles.enum";
import { PrismaService } from "../../prisma/prisma.service";
import { TokenService } from "../auth/services/token.service";
import { AssistantConnectionsService } from "./assistant-connections.service";

export type LiveConnection = Awaited<
  ReturnType<AssistantConnectionsService["authenticate"]>
>;
type Query = Record<string, string | number | boolean | undefined>;

/** What the API refused, in words the assistant can pass on. */
export class ApiRefusal extends Error {}

const TIMEOUT_MS = 60_000;

/**
 * Runs a tool as an ordinary request to our own API, signed in as the person
 * who made the connection. Every rule the panel lives by (role, branch,
 * package, validation, audit log) then holds here without being written twice,
 * and an assistant can never do what that person could not.
 */
@Injectable()
export class OwnApiService {
  constructor(
    private readonly adapter: HttpAdapterHost,
    private readonly tokens: TokenService,
    private readonly prisma: PrismaService,
  ) {}

  async open(connection: LiveConnection, branchId?: string): Promise<OwnApi> {
    const { user } = connection;
    const { accessToken, primaryBranchId } =
      await this.tokens.issueInternalAccessToken(user);
    const wanted = branchId ?? primaryBranchId;
    const [branch, tenant] = await Promise.all([
      wanted
        ? this.prisma.branch.findFirst({
            where: { id: wanted, tenantId: user.tenantId, status: "active" },
            select: { id: true, name: true },
          })
        : null,
      this.prisma.tenant.findUniqueOrThrow({
        where: { id: user.tenantId },
        select: { name: true, timezone: true, currency: true },
      }),
    ]);
    if (!branch) {
      throw new ApiRefusal(
        "Şube bulunamadı. Şubeleri get_restaurant aracıyla görebilirsiniz.",
      );
    }
    return new OwnApi(
      this.baseUrl(),
      {
        authorization: `Bearer ${accessToken}`,
        "x-branch-id": branch.id,
        // The throttler's per-caller key; these calls all come from 127.0.0.1.
        "cf-connecting-ip": `assistant:${connection.id}`,
      },
      branch,
      { ...tenant, timezone: tenant.timezone || "UTC" },
      user.role === UserRole.ADMIN && user.branchAssignments.length === 0,
    );
  }

  private baseUrl() {
    const address = this.adapter.httpAdapter
      .getHttpServer()
      .address() as AddressInfo | null;
    const port = address?.port ?? process.env.PORT ?? 3000;
    return `http://127.0.0.1:${port}/api`;
  }
}

export class OwnApi {
  constructor(
    private readonly base: string,
    private readonly headers: Record<string, string>,
    readonly branch: { id: string; name: string },
    readonly restaurant: { name: string; timezone: string; currency: string },
    readonly seesAllBranches: boolean,
  ) {}

  get timezone() {
    return this.restaurant.timezone;
  }

  get(path: string, query: Query = {}) {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(query)) {
      if (v !== undefined && v !== "") q.set(k, String(v));
    }
    return this.send("GET", q.size ? `${path}?${q}` : path);
  }
  post(path: string, body: object = {}) {
    return this.send("POST", path, body);
  }
  patch(path: string, body: object = {}) {
    return this.send("PATCH", path, body);
  }

  private async send(method: string, path: string, body?: object) {
    const res = await fetch(this.base + path, {
      method,
      headers: {
        ...this.headers,
        ...(body ? { "content-type": "application/json" } : {}),
      },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const text = await res.text();
    let data: any = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      // A proxy page or plain text: only the status is of use.
    }
    if (res.ok) return data;
    throw new ApiRefusal(explain(res.status, data));
  }
}

function explain(status: number, data: any): string {
  const said = Array.isArray(data?.message)
    ? data.message.join("; ")
    : data?.message;
  if (status === 402) {
    return `${said ?? "Aktif paket yok."} (Paketler: panelde Mağaza)`;
  }
  if (status === 403 && data?.actionable?.requirement) {
    return "Restoranın paketi bu özelliği içermiyor. Paketler panelde Mağaza sayfasında.";
  }
  if (status === 429) return "Çok sık istek geldi. Birazdan yeniden deneyin.";
  if (status >= 500) return "HummyTummy şu anda yanıt veremedi.";
  return said || `İstek kabul edilmedi (${status}).`;
}
