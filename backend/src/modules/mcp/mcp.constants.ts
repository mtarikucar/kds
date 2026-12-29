/**
 * AI assistant connections: a restaurant's admin or manager connects their own
 * assistant (Claude, ChatGPT, ...) to HummyTummy over the Model Context
 * Protocol. We are both the protected resource (/api/mcp) and its OAuth 2.1
 * authorization server.
 */

/** Access tokens start with this, so the throttler can tell them apart. */
export const ASSISTANT_ACCESS_PREFIX = "hta_";
export const ASSISTANT_REFRESH_PREFIX = "htr_";

export const SCOPE_READ = "hummytummy:read";
export const SCOPE_WRITE = "hummytummy:write";
export const SCOPE_OFFLINE = "offline_access";

export type AssistantAccess = "read" | "write";

export const scopeFor = (access: AssistantAccess) =>
  access === "write" ? `${SCOPE_READ} ${SCOPE_WRITE}` : SCOPE_READ;

/** The most an app asked for. No scope, or only unknown ones: offer both. */
export function accessFromScope(scope: unknown): AssistantAccess {
  const asked = typeof scope === "string" ? scope.split(/\s+/) : [];
  if (asked.includes(SCOPE_WRITE)) return "write";
  return asked.includes(SCOPE_READ) ? "read" : "write";
}

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
/** Time to sign in (2FA included) and decide on the consent page. */
export const REQUEST_TTL_MS = 30 * MINUTE;
export const CODE_TTL_MS = MINUTE;
export const ACCESS_TTL_MS = 60 * MINUTE;
/** A connection nobody used for this long has to be approved again. */
export const REFRESH_TTL_MS = 90 * DAY;
/** A used refresh token still answers this long: the app may have missed ours. */
export const REFRESH_REPEAT_MS = 2 * MINUTE;
/** Registered but never approved apps are forgotten after this. */
export const UNUSED_CLIENT_TTL_MS = 30 * DAY;

/** Public address of this installation, without a trailing slash. */
export const publicOrigin = () =>
  (process.env.FRONTEND_URL || "https://hummytummy.com").replace(/\/+$/, "");

/** The address people paste into their assistant. */
export const mcpUrl = () => `${publicOrigin()}/api/mcp`;

export const protectedResourceMetadataUrl = () =>
  `${publicOrigin()}/.well-known/oauth-protected-resource/api/mcp`;

/** Consent page in the panel (frontend/src/features/assistants). */
export const consentUrl = (params: Record<string, string>) =>
  `${publicOrigin()}/connect-assistant?${new URLSearchParams(params)}`;

/**
 * RFC 9728 and RFC 8414 documents. The public copies under /.well-known/ are
 * served by frontend/nginx.conf, because that is where the site's root goes;
 * mcp-metadata.spec.ts keeps the two in step.
 */
export const protectedResourceMetadata = (origin = publicOrigin()) => ({
  resource: `${origin}/api/mcp`,
  authorization_servers: [origin],
  scopes_supported: [SCOPE_READ, SCOPE_WRITE],
  bearer_methods_supported: ["header"],
  resource_name: "HummyTummy",
});

export const authorizationServerMetadata = (origin = publicOrigin()) => ({
  issuer: origin,
  authorization_endpoint: `${origin}/api/oauth/authorize`,
  token_endpoint: `${origin}/api/oauth/token`,
  registration_endpoint: `${origin}/api/oauth/register`,
  revocation_endpoint: `${origin}/api/oauth/revoke`,
  response_types_supported: ["code"],
  response_modes_supported: ["query"],
  grant_types_supported: ["authorization_code", "refresh_token"],
  token_endpoint_auth_methods_supported: ["none"],
  revocation_endpoint_auth_methods_supported: ["none"],
  code_challenge_methods_supported: ["S256"],
  scopes_supported: [SCOPE_READ, SCOPE_WRITE, SCOPE_OFFLINE],
  client_id_metadata_document_supported: true,
  authorization_response_iss_parameter_supported: true,
});
