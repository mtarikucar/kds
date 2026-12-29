import { Injectable, Logger } from "@nestjs/common";
import { AssistantClient } from "@prisma/client";
import axios from "axios";
import { randomUUID } from "node:crypto";
import { PrismaService } from "../../prisma/prisma.service";
import { assertPublicHttpUrl } from "../../common/net/url-safety";
import { pinnedAgent } from "../menu/services/menu-source-fetcher.service";
import { UNUSED_CLIENT_TTL_MS } from "./mcp.constants";
import { OAuthError } from "./oauth-error";
import { isAllowedRedirectUri } from "./redirect-uri";

const MAX_REDIRECT_URIS = 10;
const METADATA_MAX_BYTES = 20 * 1024;
const METADATA_TIMEOUT_MS = 5000;

/**
 * Who is asking for access. An assistant either registers itself (RFC 7591)
 * or uses the https address of its own metadata document as its client id,
 * which is what Claude does. Both are public clients: PKCE, no secret.
 */
@Injectable()
export class AssistantClientsService {
  private readonly logger = new Logger(AssistantClientsService.name);

  constructor(private readonly prisma: PrismaService) {}

  /** RFC 7591. Anyone may call this; it grants nothing. */
  async register(body: any) {
    const { name, redirectUris } = readMetadata(
      body,
      "invalid_client_metadata",
    );
    await this.forgetUnused();
    const client = await this.prisma.assistantClient.create({
      data: { clientId: `ht_${randomUUID()}`, name, redirectUris },
    });
    return {
      client_id: client.clientId,
      client_id_issued_at: Math.floor(client.createdAt.getTime() / 1000),
      client_name: client.name,
      redirect_uris: client.redirectUris,
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    };
  }

  /** The app behind an authorization request, with its metadata read afresh. */
  async resolve(clientId: unknown): Promise<AssistantClient> {
    if (typeof clientId !== "string" || !clientId || clientId.length > 2048) {
      throw new OAuthError("invalid_client", "client_id is missing", 401);
    }
    if (!clientId.startsWith("https://")) return this.known(clientId);

    const { name, redirectUris } = await this.fetchMetadata(clientId);
    return this.prisma.assistantClient.upsert({
      where: { clientId },
      create: { clientId, name, redirectUris },
      update: { name, redirectUris },
    });
  }

  /** An app we already met; the token endpoint never fetches anything. */
  async known(clientId: unknown): Promise<AssistantClient> {
    const client =
      typeof clientId === "string" && clientId
        ? await this.prisma.assistantClient.findUnique({ where: { clientId } })
        : null;
    if (!client) throw new OAuthError("invalid_client", "Unknown client", 401);
    return client;
  }

  /**
   * The address comes from a stranger, so: public https only, the connection
   * pinned to the address that was checked, no redirects, small and quick.
   */
  private async fetchMetadata(clientId: string) {
    const url = new URL(clientId);
    if (url.pathname === "/" || url.hash || url.username || url.password) {
      throw new OAuthError("invalid_client", "client_id is not usable", 401);
    }
    let data: any;
    try {
      const { resolvedIp } = await assertPublicHttpUrl(clientId);
      const res = await axios.get(clientId, {
        timeout: METADATA_TIMEOUT_MS,
        signal: AbortSignal.timeout(METADATA_TIMEOUT_MS),
        maxRedirects: 0,
        maxContentLength: METADATA_MAX_BYTES,
        proxy: false,
        responseType: "json",
        httpsAgent: pinnedAgent("https:", resolvedIp),
        headers: {
          "user-agent": "HummyTummy/1.0 (+https://hummytummy.com)",
          accept: "application/json",
        },
      });
      data = res.data;
    } catch (e: any) {
      this.logger.warn(`client metadata ${url.host}: ${e?.message}`);
      throw new OAuthError("invalid_client", "Could not read client_id", 401);
    }
    if (!data || data.client_id !== clientId) {
      throw new OAuthError("invalid_client", "client_id does not match", 401);
    }
    return readMetadata(data, "invalid_client");
  }

  private async forgetUnused() {
    await this.prisma.assistantClient.deleteMany({
      where: {
        createdAt: { lt: new Date(Date.now() - UNUSED_CLIENT_TTL_MS) },
        connections: { none: {} },
      },
    });
  }
}

function readMetadata(
  body: any,
  code: "invalid_client" | "invalid_client_metadata",
): { name: string; redirectUris: string[] } {
  const uris = body?.redirect_uris;
  if (
    !Array.isArray(uris) ||
    uris.length === 0 ||
    uris.length > MAX_REDIRECT_URIS
  ) {
    throw new OAuthError(code, "redirect_uris is required");
  }
  if (!uris.every(isAllowedRedirectUri)) {
    throw new OAuthError(
      code === "invalid_client" ? code : "invalid_redirect_uri",
      "redirect_uris must be https, a loopback address or an app scheme",
    );
  }
  const name =
    typeof body.client_name === "string"
      ? // Control and direction-changing characters could disguise the name.
        body.client_name
          .replace(/[\p{Cc}\p{Cf}]/gu, "")
          .trim()
          .slice(0, 100)
      : "";
  return { name: name || new URL(uris[0]).host || "?", redirectUris: uris };
}
