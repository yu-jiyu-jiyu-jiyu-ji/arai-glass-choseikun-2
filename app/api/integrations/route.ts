import { NextResponse } from "next/server";
import { resolveAppOrigin } from "@/lib/mcp/origin";
import { runIssueBookingUrl, runListWorkers } from "@/lib/mcp/tools";
import {
  adminSessionValid,
  clearAdminSession,
  createAdminSession,
  GEMINI_REDIRECT_URI,
  loadMcpStore,
  MCP_SCOPES,
  mcpPasswordConfigured,
  rotateGeminiSecret,
  setMcpPassword,
} from "@/lib/mcp/store";
import { MCP_SESSION_COOKIE, currentAdminSession } from "@/lib/mcp/session";

function cookieHeader(token: string | null) {
  if (!token) {
    return `${MCP_SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
  }
  return `${MCP_SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${12 * 60 * 60}`;
}

async function requireSession() {
  return adminSessionValid(await currentAdminSession());
}

export async function GET(req: Request) {
  const origin = resolveAppOrigin(req);
  const sessionOk = await requireSession();
  const configured = await mcpPasswordConfigured();
  const loggedIn = configured && sessionOk;
  if (!loggedIn) {
    return NextResponse.json({ configured, loggedIn: false });
  }
  const store = await loadMcpStore();
  return NextResponse.json({
    configured: true,
    loggedIn: true,
    origin,
    mcpUrl: `${origin}/mcp`,
    authorizationUrl: `${origin}/oauth/authorize`,
    tokenUrl: `${origin}/oauth/token`,
    scopes: MCP_SCOPES.join(" "),
    gemini: {
      redirectUri: GEMINI_REDIRECT_URI,
      clientId: store.geminiClientId,
      clientSecret: store.geminiClientSecret,
      pkce: true,
      httpBasic: true,
      authorizationUrlParams: "",
    },
    chatgpt: {
      mcpUrl: `${origin}/mcp`,
      auth: "OAuth",
    },
    recentIssues: store.recentIssues,
  });
}

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as {
      action?: string;
      password?: string;
      currentPassword?: string;
      workerNames?: string[];
      assignmentMode?: "single" | "pair";
      customerName?: string;
      customerAddress?: string;
    };
    const origin = resolveAppOrigin(req);

    if (body.action === "setup") {
      if (await mcpPasswordConfigured()) {
        return NextResponse.json({ error: "連携パスワードは設定済みです" }, { status: 400 });
      }
      if (!body.password || body.password.length < 8) {
        return NextResponse.json({ error: "連携パスワードは8文字以上にしてください" }, { status: 400 });
      }
      await setMcpPassword(body.password);
      const token = await createAdminSession();
      return NextResponse.json({ ok: true }, { headers: { "Set-Cookie": cookieHeader(token) } });
    }

    if (body.action === "login") {
      const store = await loadMcpStore();
      const { verifyPassword } = await import("@/lib/mcp/crypto");
      if (!store.passwordSalt || !store.passwordHash || !verifyPassword(body.password ?? "", store.passwordSalt, store.passwordHash)) {
        return NextResponse.json({ error: "連携パスワードが違います" }, { status: 401 });
      }
      const token = await createAdminSession();
      return NextResponse.json({ ok: true }, { headers: { "Set-Cookie": cookieHeader(token) } });
    }

    if (body.action === "logout") {
      await clearAdminSession(await currentAdminSession());
      return NextResponse.json({ ok: true }, { headers: { "Set-Cookie": cookieHeader(null) } });
    }

    if (!(await requireSession())) {
      return NextResponse.json({ error: "ログインが必要です" }, { status: 401 });
    }

    if (body.action === "rotateSecret") {
      const rotated = await rotateGeminiSecret();
      return NextResponse.json({ ok: true, ...rotated });
    }

    if (body.action === "changePassword") {
      const store = await loadMcpStore();
      const { verifyPassword } = await import("@/lib/mcp/crypto");
      if (!store.passwordSalt || !store.passwordHash || !verifyPassword(body.currentPassword ?? "", store.passwordSalt, store.passwordHash)) {
        return NextResponse.json({ error: "現在の連携パスワードが違います" }, { status: 401 });
      }
      if (!body.password || body.password.length < 8) {
        return NextResponse.json({ error: "新しい連携パスワードは8文字以上にしてください" }, { status: 400 });
      }
      await setMcpPassword(body.password);
      const token = await createAdminSession();
      return NextResponse.json({ ok: true }, { headers: { "Set-Cookie": cookieHeader(token) } });
    }

    if (body.action === "listWorkers") {
      return NextResponse.json(await runListWorkers());
    }

    if (body.action === "testIssue") {
      const result = await runIssueBookingUrl(
        {
          workerNames: body.workerNames,
          assignmentMode: body.assignmentMode,
          customerName: body.customerName,
          customerAddress: body.customerAddress,
          note: "admin/integrations",
        },
        origin,
        "admin/integrations",
      );
      return NextResponse.json(result);
    }

    return NextResponse.json({ error: "不明な操作です" }, { status: 400 });
  } catch (e) {
    const message = e instanceof Error ? e.message : "処理に失敗しました";
    console.error("[api/integrations]", e);
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
