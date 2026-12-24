import { pkceS256, randomToken, sha256, verifyPassword } from "./crypto";
import { mcpResourceUrl, resolveAppOrigin } from "./origin";
import {
  CHATGPT_STABLE_REDIRECT,
  consumeAuthCode,
  consumeRefreshToken,
  findClient,
  GEMINI_REDIRECT_URI,
  loadMcpStore,
  MCP_SCOPES,
  saveAuthCode,
  saveToken,
  upsertClient,
  type OAuthClient,
} from "./store";

const ACCESS_TTL_MS = 60 * 60 * 1000;
const CODE_TTL_MS = 10 * 60 * 1000;

export function issuerFromOrigin(origin: string): string {
  return origin;
}

export function authorizationServerMetadata(origin: string) {
  return {
    issuer: issuerFromOrigin(origin),
    authorization_response_iss_parameter_supported: true,
    authorization_endpoint: `${origin}/oauth/authorize`,
    token_endpoint: `${origin}/oauth/token`,
    registration_endpoint: `${origin}/oauth/register`,
    scopes_supported: [...MCP_SCOPES],
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none", "client_secret_basic", "client_secret_post"],
    client_id_metadata_document_supported: true,
  };
}

export function protectedResourceMetadata(origin: string) {
  return {
    resource: mcpResourceUrl(origin),
    authorization_servers: [issuerFromOrigin(origin)],
    scopes_supported: [...MCP_SCOPES],
    bearer_methods_supported: ["header"],
    resource_documentation: `${origin}/admin/integrations`,
  };
}

function isChatGptRedirect(uri: string): boolean {
  return uri === CHATGPT_STABLE_REDIRECT || /^https:\/\/chatgpt\.com\/connector\/oauth\/[A-Za-z0-9._-]+$/.test(uri);
}

function isLocalRedirect(uri: string): boolean {
  try {
    const u = new URL(uri);
    return (u.hostname === "localhost" || u.hostname === "127.0.0.1") && (u.protocol === "http:" || u.protocol === "https:");
  } catch {
    return false;
  }
}

async function loadCimdClient(clientId: string): Promise<OAuthClient | null> {
  if (!clientId.startsWith("https://chatgpt.com/oauth/") || !clientId.endsWith("client.json")) {
    return null;
  }
  try {
    const res = await fetch(clientId, { headers: { Accept: "application/json" } });
    if (!res.ok) return null;
    const doc = (await res.json()) as {
      client_id?: string;
      client_name?: string;
      redirect_uris?: string[];
      token_endpoint_auth_method?: string;
    };
    const redirectUris = Array.isArray(doc.redirect_uris) ? doc.redirect_uris.filter((u) => typeof u === "string") : [];
    if (redirectUris.length === 0) return null;
    const method = doc.token_endpoint_auth_method === "private_key_jwt" ? "none" : "none";
    const client: OAuthClient = {
      clientId,
      clientSecretHash: null,
      clientName: doc.client_name || "ChatGPT",
      redirectUris,
      tokenEndpointAuthMethod: method,
      createdAt: new Date().toISOString(),
    };
    await upsertClient(client);
    return client;
  } catch (e) {
    console.error("[mcp] CIMD fetch failed", e);
    return null;
  }
}

export async function resolveClient(clientId: string): Promise<OAuthClient | null> {
  const existing = await findClient(clientId);
  if (existing) return existing;
  if (clientId.startsWith("https://")) return loadCimdClient(clientId);
  return null;
}

export function redirectAllowed(client: OAuthClient, redirectUri: string): boolean {
  if (client.redirectUris.includes(redirectUri)) return true;
  if (client.clientName === "ChatGPT" || client.clientId.startsWith("https://chatgpt.com/")) {
    return isChatGptRedirect(redirectUri);
  }
  if (client.redirectUris.includes(GEMINI_REDIRECT_URI)) {
    return redirectUri === GEMINI_REDIRECT_URI;
  }
  return isLocalRedirect(redirectUri) && client.redirectUris.some(isLocalRedirect);
}

export async function verifyAdminPassword(password: string): Promise<boolean> {
  const data = await loadMcpStore();
  if (!data.passwordSalt || !data.passwordHash) return false;
  return verifyPassword(password, data.passwordSalt, data.passwordHash);
}

export async function issueAuthorizationCode(input: {
  clientId: string;
  redirectUri: string;
  codeChallenge: string | null;
  scope: string;
  resource: string | null;
}): Promise<string> {
  const code = randomToken(24);
  await saveAuthCode({
    codeHash: sha256(code),
    clientId: input.clientId,
    redirectUri: input.redirectUri,
    codeChallenge: input.codeChallenge,
    scope: input.scope,
    resource: input.resource,
    expiresAt: Date.now() + CODE_TTL_MS,
  });
  return code;
}

function parseBasicAuth(header: string | null): { id: string; secret: string } | null {
  if (!header?.startsWith("Basic ")) return null;
  try {
    const decoded = Buffer.from(header.slice(6), "base64").toString("utf8");
    const idx = decoded.indexOf(":");
    if (idx < 0) return null;
    return { id: decodeURIComponent(decoded.slice(0, idx)), secret: decodeURIComponent(decoded.slice(idx + 1)) };
  } catch {
    return null;
  }
}

async function authenticateClient(
  req: Request,
  body: URLSearchParams,
): Promise<OAuthClient | null> {
  const basic = parseBasicAuth(req.headers.get("authorization"));
  const clientId = basic?.id || body.get("client_id") || "";
  const client = await resolveClient(clientId);
  if (!client) return null;
  if (client.tokenEndpointAuthMethod === "none" || !client.clientSecretHash) return client;
  const secret = basic?.secret || body.get("client_secret") || "";
  if (!secret || sha256(secret) !== client.clientSecretHash) return null;
  return client;
}

export async function exchangeToken(req: Request, body: URLSearchParams, origin: string) {
  const grant = body.get("grant_type");
  const client = await authenticateClient(req, body);
  if (!client) {
    return { status: 401, body: { error: "invalid_client" } };
  }

  if (grant === "authorization_code") {
    const code = body.get("code") || "";
    const redirectUri = body.get("redirect_uri") || "";
    const verifier = body.get("code_verifier") || "";
    const saved = await consumeAuthCode(code);
    if (!saved || saved.clientId !== client.clientId || saved.redirectUri !== redirectUri) {
      return { status: 400, body: { error: "invalid_grant" } };
    }
    if (saved.codeChallenge) {
      if (!verifier || pkceS256(verifier) !== saved.codeChallenge) {
        return { status: 400, body: { error: "invalid_grant", error_description: "PKCE verification failed" } };
      }
    } else if (client.tokenEndpointAuthMethod === "none") {
      return { status: 400, body: { error: "invalid_grant", error_description: "PKCE required" } };
    }

    const access = randomToken(32);
    const refresh = randomToken(32);
    await saveToken({
      accessHash: sha256(access),
      refreshHash: sha256(refresh),
      clientId: client.clientId,
      scope: saved.scope,
      resource: saved.resource || mcpResourceUrl(origin),
      expiresAt: Date.now() + ACCESS_TTL_MS,
    });
    return {
      status: 200,
      body: {
        access_token: access,
        token_type: "Bearer",
        expires_in: Math.floor(ACCESS_TTL_MS / 1000),
        refresh_token: refresh,
        scope: saved.scope,
      },
    };
  }

  if (grant === "refresh_token") {
    const refresh = body.get("refresh_token") || "";
    const saved = await consumeRefreshToken(refresh);
    if (!saved || saved.clientId !== client.clientId) {
      return { status: 400, body: { error: "invalid_grant" } };
    }
    const access = randomToken(32);
    const nextRefresh = randomToken(32);
    await saveToken({
      accessHash: sha256(access),
      refreshHash: sha256(nextRefresh),
      clientId: client.clientId,
      scope: saved.scope,
      resource: saved.resource,
      expiresAt: Date.now() + ACCESS_TTL_MS,
    });
    return {
      status: 200,
      body: {
        access_token: access,
        token_type: "Bearer",
        expires_in: Math.floor(ACCESS_TTL_MS / 1000),
        refresh_token: nextRefresh,
        scope: saved.scope,
      },
    };
  }

  return { status: 400, body: { error: "unsupported_grant_type" } };
}

export function defaultScope(raw: string | null): string {
  const wanted = (raw ?? "")
    .split(/\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const allowed = new Set<string>(MCP_SCOPES);
  const picked = wanted.filter((s) => allowed.has(s));
  return (picked.length > 0 ? picked : [...MCP_SCOPES]).join(" ");
}

export { resolveAppOrigin };
