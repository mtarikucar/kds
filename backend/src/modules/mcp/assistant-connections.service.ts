import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { PrismaService } from "../../prisma/prisma.service";
import { UserRole } from "../../common/constants/roles.enum";
import { AssistantClientsService } from "./assistant-clients.service";
import {
  ACCESS_TTL_MS,
  ASSISTANT_ACCESS_PREFIX,
  ASSISTANT_REFRESH_PREFIX,
  AssistantAccess,
  CODE_TTL_MS,
  REFRESH_REPEAT_MS,
  REFRESH_TTL_MS,
  REQUEST_TTL_MS,
  accessFromScope,
  mcpUrl,
  publicOrigin,
  scopeFor,
} from "./mcp.constants";
import { OAuthError } from "./oauth-error";
import { describeRedirect, matchesRegistered } from "./redirect-uri";

const sha256 = (v: string) => createHash("sha256").update(v).digest("hex");
const secret = (prefix = "") => prefix + randomBytes(32).toString("base64url");
const inMs = (ms: number) => new Date(Date.now() + ms);

/** Who may connect an assistant, and keep one connected. */
export const ASSISTANT_ROLES: string[] = [UserRole.ADMIN, UserRole.MANAGER];

const USER_SELECT = {
  id: true,
  email: true,
  firstName: true,
  lastName: true,
  role: true,
  status: true,
  tenantId: true,
  tokenVersion: true,
  primaryBranchId: true,
  branchAssignments: { select: { branchId: true } },
  tenant: { select: { name: true, status: true } },
} as const;

/** A redirect the browser must follow, already carrying its answer. */
function answerUrl(
  request: { redirectUri: string; state: string | null },
  params: Record<string, string>,
): string {
  const url = new URL(request.redirectUri);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  if (request.state !== null) url.searchParams.set("state", request.state);
  // RFC 9207: the app checks that the answer came from the server it asked.
  url.searchParams.set("iss", publicOrigin());
  return url.toString();
}

@Injectable()
export class AssistantConnectionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clients: AssistantClientsService,
  ) {}

  /* ── Authorization endpoint ─────────────────────────────────────────── */

  /**
   * Checks an authorization request. Returns the id for the consent page, or
   * the address to send the app's own mistake back to. Throws when the app or
   * its address is not known: then nothing may be redirected anywhere.
   */
  async begin(
    q: Record<string, unknown>,
  ): Promise<{ requestId: string } | { redirect: string }> {
    const client = await this.clients.resolve(q.client_id);
    const asked =
      q.redirect_uri === undefined && client.redirectUris.length === 1
        ? client.redirectUris[0]
        : q.redirect_uri;
    if (
      typeof asked !== "string" ||
      !matchesRegistered(asked, client.redirectUris)
    ) {
      throw new OAuthError("invalid_redirect_uri", "Unknown redirect_uri");
    }
    const back = {
      redirectUri: asked,
      state: typeof q.state === "string" ? q.state.slice(0, 4096) : null,
    };
    const refuse = (e: OAuthError) => ({
      redirect: answerUrl(back, {
        error: e.code,
        error_description: e.message,
      }),
    });
    if (q.response_type !== "code") {
      return refuse(
        new OAuthError("unsupported_response_type", "Use response_type=code"),
      );
    }
    if (
      q.code_challenge_method !== "S256" ||
      typeof q.code_challenge !== "string" ||
      !/^[A-Za-z0-9_-]{43}$/.test(q.code_challenge)
    ) {
      return refuse(
        new OAuthError("invalid_request", "PKCE with S256 is required"),
      );
    }
    if (!isOurResource(q.resource)) {
      return refuse(new OAuthError("invalid_target", "Unknown resource"));
    }
    await this.prisma.assistantAccessRequest.deleteMany({
      where: { expiresAt: { lt: inMs(-24 * 60 * 60_000) } },
    });
    const request = await this.prisma.assistantAccessRequest.create({
      data: {
        id: secret(),
        clientRef: client.id,
        redirectUri: back.redirectUri,
        state: back.state,
        codeChallenge: q.code_challenge,
        access: accessFromScope(q.scope),
        expiresAt: inMs(REQUEST_TTL_MS),
      },
      select: { id: true },
    });
    return { requestId: request.id };
  }

  /* ── Consent page ───────────────────────────────────────────────────── */

  async describeRequest(id: string) {
    const request = await this.openRequest(id);
    const registered = request.client.clientId.startsWith("https://");
    return {
      clientName: request.client.name,
      // Only a metadata address proves whose app this is.
      clientHost: registered ? new URL(request.client.clientId).host : null,
      ...describeRedirect(request.redirectUri),
      access: request.access as AssistantAccess,
      expiresAt: request.expiresAt,
    };
  }

  async approve(
    id: string,
    user: { id: string; role: string; demo?: boolean },
    access: AssistantAccess,
  ): Promise<{ redirect: string }> {
    if (user.demo) {
      throw new ForbiddenException(
        "Deneme restoranına asistan bağlanamaz. Kendi hesabınızla giriş yapın.",
      );
    }
    if (!ASSISTANT_ROLES.includes(user.role)) {
      throw new ForbiddenException(
        "Asistanı yalnızca yönetici veya müdür bağlayabilir.",
      );
    }
    const request = await this.openRequest(id);
    const code = secret();
    await this.decide(id, {
      userId: user.id,
      // Never more than the app asked for.
      access: request.access === "read" ? "read" : access,
      codeHash: sha256(code),
      codeExpiresAt: inMs(CODE_TTL_MS),
    });
    return { redirect: answerUrl(request, { code }) };
  }

  async deny(id: string): Promise<{ redirect: string }> {
    const request = await this.openRequest(id);
    await this.decide(id, {});
    return {
      redirect: answerUrl(request, {
        error: "access_denied",
        error_description: "The user did not allow access",
      }),
    };
  }

  private async openRequest(id: string) {
    const request = await this.prisma.assistantAccessRequest.findUnique({
      where: { id },
      include: { client: true },
    });
    if (!request || request.decidedAt || request.expiresAt <= new Date()) {
      throw new NotFoundException(
        "Bağlantı isteğinin süresi doldu. Asistanınızdan yeniden başlatın.",
      );
    }
    return request;
  }

  /** One answer per request, also when the button is pressed twice. */
  private async decide(id: string, data: Record<string, unknown>) {
    const { count } = await this.prisma.assistantAccessRequest.updateMany({
      where: { id, decidedAt: null },
      data: { ...data, decidedAt: new Date() },
    });
    if (count === 0) {
      throw new NotFoundException("Bu istek zaten yanıtlandı.");
    }
  }

  /* ── Token endpoint ─────────────────────────────────────────────────── */

  async exchangeCode(b: Record<string, unknown>) {
    const client = await this.clients.known(b.client_id);
    const bad = () =>
      new OAuthError("invalid_grant", "The code is not valid any more");
    if (typeof b.code !== "string" || !b.code) throw bad();
    const request = await this.prisma.assistantAccessRequest.findUnique({
      where: { codeHash: sha256(b.code) },
    });
    if (!request || request.clientRef !== client.id) throw bad();
    if (request.codeUsedAt) {
      // Somebody replays a code that already worked: close what it opened.
      if (request.connectionId) await this.close(request.connectionId);
      throw bad();
    }
    if (request.codeExpiresAt <= new Date()) throw bad();
    if (
      b.redirect_uri !== undefined &&
      b.redirect_uri !== request.redirectUri
    ) {
      throw bad();
    }
    if (!pkceMatches(b.code_verifier, request.codeChallenge)) throw bad();
    if (!isOurResource(b.resource)) {
      throw new OAuthError("invalid_target", "Unknown resource");
    }

    const user = await this.prisma.user.findUnique({
      where: { id: request.userId },
      select: USER_SELECT,
    });
    if (!mayConnect(user)) throw bad();

    const connectionId = await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.assistantAccessRequest.updateMany({
        where: { id: request.id, codeUsedAt: null },
        data: { codeUsedAt: new Date() },
      });
      if (count === 0) throw bad();
      const connection = await tx.assistantConnection.create({
        data: {
          tenantId: user.tenantId,
          userId: user.id,
          clientRef: client.id,
          access: request.access,
          tokenVersion: user.tokenVersion,
          expiresAt: inMs(REFRESH_TTL_MS),
        },
        select: { id: true },
      });
      await tx.assistantAccessRequest.update({
        where: { id: request.id },
        data: { connectionId: connection.id },
      });
      return connection.id;
    });
    return this.issue(connectionId, request.access as AssistantAccess);
  }

  async refresh(b: Record<string, unknown>) {
    const client = await this.clients.known(b.client_id);
    const bad = () =>
      new OAuthError(
        "invalid_grant",
        "The connection has to be approved again",
      );
    if (typeof b.refresh_token !== "string" || !b.refresh_token) throw bad();
    const token = await this.prisma.assistantToken.findUnique({
      where: { tokenHash: sha256(b.refresh_token) },
      include: { connection: { include: { user: { select: USER_SELECT } } } },
    });
    if (
      !token ||
      token.kind !== "refresh" ||
      token.expiresAt <= new Date() ||
      token.connection.clientRef !== client.id ||
      !isAlive(token.connection)
    ) {
      throw bad();
    }
    if (!isOurResource(b.resource)) {
      throw new OAuthError("invalid_target", "Unknown resource");
    }
    const { count } = await this.prisma.assistantToken.updateMany({
      where: { id: token.id, usedAt: null },
      data: { usedAt: new Date() },
    });
    if (count === 0) {
      // Used before. Seconds ago it is the same app asking twice (our answer
      // got lost, or two of its requests met); later it is a stolen copy.
      const { usedAt } = await this.prisma.assistantToken.findUniqueOrThrow({
        where: { id: token.id },
        select: { usedAt: true },
      });
      if (Date.now() - usedAt.getTime() > REFRESH_REPEAT_MS) {
        await this.close(token.connectionId);
        throw bad();
      }
    }
    await this.prisma.assistantConnection.update({
      where: { id: token.connectionId },
      data: { expiresAt: inMs(REFRESH_TTL_MS) },
    });
    return this.issue(
      token.connectionId,
      token.connection.access as AssistantAccess,
    );
  }

  private async issue(connectionId: string, access: AssistantAccess) {
    const accessToken = secret(ASSISTANT_ACCESS_PREFIX);
    const refreshToken = secret(ASSISTANT_REFRESH_PREFIX);
    await this.prisma.assistantToken.deleteMany({
      where: { connectionId, expiresAt: { lt: new Date() } },
    });
    await this.prisma.assistantToken.createMany({
      data: [
        {
          connectionId,
          kind: "access",
          tokenHash: sha256(accessToken),
          expiresAt: inMs(ACCESS_TTL_MS),
        },
        {
          connectionId,
          kind: "refresh",
          tokenHash: sha256(refreshToken),
          expiresAt: inMs(REFRESH_TTL_MS),
        },
      ],
    });
    return {
      access_token: accessToken,
      token_type: "Bearer",
      expires_in: ACCESS_TTL_MS / 1000,
      refresh_token: refreshToken,
      scope: scopeFor(access),
    };
  }

  /** RFC 7009: an unknown token is not an error. */
  async revokeToken(token: unknown): Promise<void> {
    if (typeof token !== "string" || !token) return;
    const row = await this.prisma.assistantToken.findUnique({
      where: { tokenHash: sha256(token) },
      select: { connectionId: true },
    });
    if (row) await this.close(row.connectionId);
  }

  /* ── Using a connection ─────────────────────────────────────────────── */

  /** The live connection behind an access token, or null. */
  async authenticate(accessToken: string | undefined) {
    if (!accessToken?.startsWith(ASSISTANT_ACCESS_PREFIX)) return null;
    const token = await this.prisma.assistantToken.findUnique({
      where: { tokenHash: sha256(accessToken) },
      include: { connection: { include: { user: { select: USER_SELECT } } } },
    });
    if (
      !token ||
      token.kind !== "access" ||
      token.expiresAt <= new Date() ||
      !isAlive(token.connection)
    ) {
      return null;
    }
    const { connection } = token;
    if (
      !connection.lastUsedAt ||
      Date.now() - connection.lastUsedAt.getTime() > 60_000
    ) {
      await this.prisma.assistantConnection.updateMany({
        where: { id: connection.id },
        data: { lastUsedAt: new Date() },
      });
    }
    return {
      id: connection.id,
      access: connection.access as AssistantAccess,
      user: connection.user,
    };
  }

  /* ── Panel ──────────────────────────────────────────────────────────── */

  /** An admin sees every connection of the restaurant, a manager their own. */
  async list(user: { id: string; tenantId: string; role: string }) {
    const rows = await this.prisma.assistantConnection.findMany({
      where: {
        ...this.reachOf(user),
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      include: {
        client: { select: { name: true } },
        user: { select: USER_SELECT },
      },
      orderBy: { createdAt: "desc" },
      take: 200,
    });
    return rows.filter(isAlive).map((c) => ({
      id: c.id,
      clientName: c.client.name,
      access: c.access as AssistantAccess,
      userName: [c.user.firstName, c.user.lastName].filter(Boolean).join(" "),
      own: c.userId === user.id,
      createdAt: c.createdAt,
      lastUsedAt: c.lastUsedAt,
    }));
  }

  async revoke(
    user: { id: string; tenantId: string; role: string },
    id: string,
  ): Promise<{ id: string }> {
    const found = await this.prisma.assistantConnection.findFirst({
      where: { id, ...this.reachOf(user) },
      select: { id: true },
    });
    if (!found) throw new NotFoundException("Bağlantı bulunamadı.");
    await this.close(id);
    return { id };
  }

  private reachOf(user: { id: string; tenantId: string; role: string }) {
    return user.role === UserRole.ADMIN
      ? { tenantId: user.tenantId }
      : { tenantId: user.tenantId, userId: user.id };
  }

  private async close(connectionId: string) {
    await this.prisma.$transaction([
      this.prisma.assistantConnection.updateMany({
        where: { id: connectionId, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
      this.prisma.assistantToken.deleteMany({ where: { connectionId } }),
    ]);
  }
}

type ConnectingUser = {
  role: string;
  status: string;
  tokenVersion: number;
  tenant: { status: string } | null;
};

const mayConnect = (user: ConnectingUser | null) =>
  !!user &&
  user.status === "ACTIVE" &&
  user.tenant?.status === "ACTIVE" &&
  ASSISTANT_ROLES.includes(user.role);

/**
 * Asked on every call, so leaving the job, losing the role, a changed password
 * or a closed restaurant ends the connection at once.
 */
const isAlive = (c: {
  revokedAt: Date | null;
  expiresAt: Date;
  tenantId: string;
  tokenVersion: number;
  user: ConnectingUser & { tenantId: string };
}) =>
  !c.revokedAt &&
  c.expiresAt > new Date() &&
  mayConnect(c.user) &&
  c.user.tenantId === c.tenantId &&
  c.user.tokenVersion === c.tokenVersion;

/** RFC 8707. Older apps leave it out; naming another server is refused. */
function isOurResource(resource: unknown): boolean {
  if (resource === undefined || resource === "") return true;
  return (
    typeof resource === "string" && resource.replace(/\/+$/, "") === mcpUrl()
  );
}

function pkceMatches(verifier: unknown, challenge: string): boolean {
  if (typeof verifier !== "string" || !/^[\w.~-]{43,128}$/.test(verifier)) {
    return false;
  }
  const got = Buffer.from(
    createHash("sha256").update(verifier).digest("base64url"),
  );
  const want = Buffer.from(challenge);
  return got.length === want.length && timingSafeEqual(got, want);
}
