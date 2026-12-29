import {
  All,
  Controller,
  Logger,
  OnModuleDestroy,
  Req,
  Res,
} from "@nestjs/common";
import { ApiExcludeController } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import { AuthInfo, createMcpHandler } from "@modelcontextprotocol/server";
import { Request as Req_, Response as Res_ } from "express";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { MachineAuth } from "../auth/decorators/machine-auth.decorator";
import { SkipBranchScope } from "../auth/decorators/skip-branch-scope.decorator";
import { AssistantConnectionsService } from "./assistant-connections.service";
import { McpServerFactory } from "./mcp-server.factory";
import {
  SCOPE_READ,
  SCOPE_WRITE,
  mcpUrl,
  protectedResourceMetadataUrl,
  scopeFor,
} from "./mcp.constants";
import { LiveConnection } from "./own-api.service";

/**
 * The Model Context Protocol endpoint: https://hummytummy.com/api/mcp.
 * Stateless, so any of our servers can answer any request; the SDK serves
 * both the 2026-07-28 protocol and the older handshake.
 */
@ApiExcludeController()
@Controller("mcp")
export class McpController implements OnModuleDestroy {
  private readonly logger = new Logger(McpController.name);
  private readonly handler = createMcpHandler(
    ({ authInfo }) =>
      this.servers.create(authInfo.extra.connection as LiveConnection),
    { onerror: (e) => this.logger.warn(`mcp: ${e.message}`) },
  );

  constructor(
    private readonly connections: AssistantConnectionsService,
    private readonly servers: McpServerFactory,
  ) {}

  onModuleDestroy() {
    return this.handler.close();
  }

  // An assistant answering one question calls several tools at once.
  @All()
  @MachineAuth()
  @SkipBranchScope()
  @Throttle({
    short: { limit: 40, ttl: 1000 },
    medium: { limit: 100, ttl: 10_000 },
    long: { limit: 300, ttl: 60_000 },
  })
  async serve(@Req() req: Req_, @Res() res: Res_) {
    const token = /^Bearer (\S+)$/i.exec(req.headers.authorization ?? "")?.[1];
    const connection = await this.connections.authenticate(token);
    if (!connection) {
      const why = token ? 'error="invalid_token", ' : "";
      res
        .status(401)
        .setHeader(
          "WWW-Authenticate",
          `Bearer ${why}resource_metadata="${protectedResourceMetadataUrl()}", scope="${SCOPE_READ} ${SCOPE_WRITE}"`,
        )
        .json({
          error: token ? "invalid_token" : "unauthorized",
          error_description: "Connect your HummyTummy account first",
        });
      return;
    }

    const authInfo: AuthInfo = {
      token,
      clientId: connection.id,
      scopes: scopeFor(connection.access).split(" "),
      extra: { connection },
    };
    const gone = new AbortController();
    res.on("close", () => gone.abort());
    const hasBody = req.method === "POST";
    const answer = await this.handler.fetch(
      new Request(mcpUrl(), {
        method: req.method,
        headers: requestHeaders(req),
        body: hasBody ? JSON.stringify(req.body ?? null) : undefined,
        signal: gone.signal,
      }),
      { authInfo, parsedBody: hasBody ? req.body : undefined },
    );

    res.status(answer.status);
    answer.headers.forEach((value, name) => res.setHeader(name, value));
    // Nginx would hold an event stream back otherwise.
    res.setHeader("X-Accel-Buffering", "no");
    if (!answer.body) {
      res.end();
      return;
    }
    await pipeline(Readable.fromWeb(answer.body as any), res).catch(() => {
      // The assistant hung up; there is nobody left to tell.
    });
  }
}

/** All of them but the ones that describe the original body or carry secrets. */
function requestHeaders(req: Req_): Headers {
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) {
    if (
      /^(content-length|transfer-encoding|connection|cookie|authorization|expect|upgrade|host)$/.test(
        name,
      )
    ) {
      continue;
    }
    if (value !== undefined) headers.set(name, String(value));
  }
  return headers;
}
