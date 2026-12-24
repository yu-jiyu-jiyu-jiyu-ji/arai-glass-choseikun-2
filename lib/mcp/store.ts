import { promises as fs } from "fs";
import path from "path";
import { connection } from "next/server";
import { APP_CONFIG } from "@/lib/config";
import { getDb } from "@/lib/firebase";
import { hashPassword, randomToken, sha256 } from "./crypto";

const FILE_PATH = path.join(process.cwd(), "data", "mcp-oauth.json");
const FS_DOC = "settings/mcp";

export const GEMINI_REDIRECT_URI = "https://vertexaisearch.cloud.google.com/oauth-redirect";
export const CHATGPT_STABLE_REDIRECT = "https://chatgpt.com/connector_platform_oauth_redirect";
export const MCP_SCOPES = ["workers:read", "links:issue", "offline_access"] as const;

export type OAuthClient = {
  clientId: string;
  clientSecretHash: string | null;
  clientName: string;
  redirectUris: string[];
  tokenEndpointAuthMethod: "none" | "client_secret_basic" | "client_secret_post";
  createdAt: string;
};

export type AuthCode = {
  codeHash: string;
  clientId: string;
  redirectUri: string;
  codeChallenge: string | null;
  scope: string;
  resource: string | null;
  expiresAt: number;
};

export type TokenRecord = {
  accessHash: string;
  refreshHash: string | null;
  clientId: string;
  scope: string;
  resource: string | null;
  expiresAt: number;
};

export type SessionRecord = {
  hash: string;
  expiresAt: number;
};

export type RecentIssue = {
  at: string;
  url: string;
  assignmentMode: string;
  workerNames: string[];
  source: string;
};

export type McpStoreData = {
  passwordSalt: string | null;
  passwordHash: string | null;
  geminiClientId: string;
  geminiClientSecret: string;
  clients: OAuthClient[];
  codes: AuthCode[];
  tokens: TokenRecord[];
  sessions: SessionRecord[];
  recentIssues: RecentIssue[];
};

function emptyStore(): McpStoreData {
  return {
    passwordSalt: null,
    passwordHash: null,
    geminiClientId: "",
    geminiClientSecret: "",
    clients: [],
    codes: [],
    tokens: [],
    sessions: [],
    recentIssues: [],
  };
}

function prune(data: McpStoreData): McpStoreData {
  const now = Date.now();
  return {
    ...data,
    codes: data.codes.filter((c) => c.expiresAt > now),
    tokens: data.tokens.filter((t) => t.expiresAt > now || Boolean(t.refreshHash)),
    sessions: data.sessions.filter((s) => s.expiresAt > now),
    recentIssues: data.recentIssues.slice(0, 20),
  };
}

async function readFileStore(): Promise<McpStoreData> {
  try {
    const raw = await fs.readFile(FILE_PATH, "utf-8");
    return { ...emptyStore(), ...(JSON.parse(raw) as Partial<McpStoreData>) };
  } catch {
    return emptyStore();
  }
}

async function writeFileStore(data: McpStoreData): Promise<void> {
  await fs.mkdir(path.dirname(FILE_PATH), { recursive: true });
  await fs.writeFile(FILE_PATH, JSON.stringify(data, null, 2), "utf-8");
}

async function readStore(): Promise<McpStoreData> {
  await connection();
  if (APP_CONFIG.dataBackend === "firestore") {
    const db = getDb();
    if (db) {
      const doc = await db.doc(FS_DOC).get();
      if (doc.exists) return prune({ ...emptyStore(), ...(doc.data() as Partial<McpStoreData>) });
    }
  }
  return prune(await readFileStore());
}

async function writeStore(data: McpStoreData): Promise<void> {
  const next = prune(data);
  if (APP_CONFIG.dataBackend === "firestore") {
    const db = getDb();
    if (db) {
      await db.doc(FS_DOC).set(next);
      return;
    }
  }
  await writeFileStore(next);
}

async function mutate(fn: (data: McpStoreData) => McpStoreData | Promise<McpStoreData>): Promise<McpStoreData> {
  const current = await readStore();
  const next = await fn(current);
  await writeStore(next);
  return next;
}

function ensureGeminiClient(data: McpStoreData): McpStoreData {
  let next = data;
  if (!next.geminiClientId || !next.geminiClientSecret) {
    next = {
      ...next,
      geminiClientId: next.geminiClientId || `gemini_${randomToken(12)}`,
      geminiClientSecret: next.geminiClientSecret || randomToken(24),
    };
  }
  const existing = next.clients.find((c) => c.clientId === next.geminiClientId);
  const geminiClient: OAuthClient = {
    clientId: next.geminiClientId,
    clientSecretHash: sha256(next.geminiClientSecret),
    clientName: "Gemini",
    redirectUris: [GEMINI_REDIRECT_URI],
    tokenEndpointAuthMethod: "client_secret_basic",
    createdAt: existing?.createdAt ?? new Date().toISOString(),
  };
  return {
    ...next,
    clients: [...next.clients.filter((c) => c.clientId !== next.geminiClientId), geminiClient],
  };
}

export async function loadMcpStore(): Promise<McpStoreData> {
  const data = await readStore();
  if (data.geminiClientId && data.geminiClientSecret && data.clients.some((c) => c.clientId === data.geminiClientId)) {
    return data;
  }
  return mutate((cur) => ensureGeminiClient(cur));
}

export async function mcpPasswordConfigured(): Promise<boolean> {
  const data = await loadMcpStore();
  return Boolean(data.passwordHash && data.passwordSalt);
}

export async function setMcpPassword(password: string): Promise<void> {
  const { salt, hash } = hashPassword(password);
  await mutate((cur) => ({ ...ensureGeminiClient(cur), passwordSalt: salt, passwordHash: hash, sessions: [] }));
}

export async function rotateGeminiSecret(): Promise<{ clientId: string; clientSecret: string }> {
  const secret = randomToken(24);
  const data = await mutate((cur) =>
    ensureGeminiClient({
      ...cur,
      geminiClientSecret: secret,
      tokens: cur.tokens.filter((t) => t.clientId !== cur.geminiClientId),
    }),
  );
  return { clientId: data.geminiClientId, clientSecret: data.geminiClientSecret };
}

export async function createAdminSession(): Promise<string> {
  const token = randomToken(24);
  await mutate((cur) => ({
    ...cur,
    sessions: [...cur.sessions, { hash: sha256(token), expiresAt: Date.now() + 12 * 60 * 60 * 1000 }],
  }));
  return token;
}

export async function adminSessionValid(token: string | undefined): Promise<boolean> {
  if (!token) return false;
  const data = await loadMcpStore();
  const hash = sha256(token);
  return data.sessions.some((s) => s.hash === hash && s.expiresAt > Date.now());
}

export async function clearAdminSession(token: string | undefined): Promise<void> {
  if (!token) return;
  const hash = sha256(token);
  await mutate((cur) => ({ ...cur, sessions: cur.sessions.filter((s) => s.hash !== hash) }));
}

export async function findClient(clientId: string): Promise<OAuthClient | null> {
  const data = await loadMcpStore();
  return data.clients.find((c) => c.clientId === clientId) ?? null;
}

export async function upsertClient(client: OAuthClient): Promise<void> {
  await mutate((cur) => ({
    ...cur,
    clients: [...cur.clients.filter((c) => c.clientId !== client.clientId), client],
  }));
}

export async function saveAuthCode(code: AuthCode): Promise<void> {
  await mutate((cur) => ({ ...cur, codes: [...cur.codes, code] }));
}

export async function consumeAuthCode(code: string): Promise<AuthCode | null> {
  const hash = sha256(code);
  let found: AuthCode | null = null;
  await mutate((cur) => {
    found = cur.codes.find((c) => c.codeHash === hash && c.expiresAt > Date.now()) ?? null;
    return { ...cur, codes: cur.codes.filter((c) => c.codeHash !== hash) };
  });
  return found;
}

export async function saveToken(token: TokenRecord): Promise<void> {
  await mutate((cur) => ({ ...cur, tokens: [...cur.tokens, token] }));
}

export async function findAccessToken(accessToken: string): Promise<TokenRecord | null> {
  const data = await loadMcpStore();
  const hash = sha256(accessToken);
  return data.tokens.find((t) => t.accessHash === hash && t.expiresAt > Date.now()) ?? null;
}

export async function consumeRefreshToken(refreshToken: string): Promise<TokenRecord | null> {
  const hash = sha256(refreshToken);
  let found: TokenRecord | null = null;
  await mutate((cur) => {
    found = cur.tokens.find((t) => t.refreshHash === hash) ?? null;
    return { ...cur, tokens: cur.tokens.filter((t) => t.refreshHash !== hash) };
  });
  return found;
}

export async function addRecentIssue(issue: RecentIssue): Promise<void> {
  await mutate((cur) => ({ ...cur, recentIssues: [issue, ...cur.recentIssues].slice(0, 20) }));
}
