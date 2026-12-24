import { NextResponse } from "next/server";
import {
  defaultScope,
  issueAuthorizationCode,
  redirectAllowed,
  resolveClient,
  verifyAdminPassword,
} from "@/lib/mcp/oauth";
import { resolveAppOrigin } from "@/lib/mcp/origin";

function withIss(url: URL, origin: string) {
  url.searchParams.set("iss", origin);
  return url.toString();
}

export async function POST(req: Request) {
  const origin = resolveAppOrigin(req);
  try {
    const body = (await req.json()) as {
      clientId?: string;
      redirectUri?: string;
      state?: string;
      codeChallenge?: string;
      scope?: string;
      resource?: string;
      password?: string;
      decision?: "allow" | "deny";
    };
    const client = body.clientId ? await resolveClient(body.clientId) : null;
    const redirectUri = body.redirectUri ?? "";
    if (!client || !redirectUri || !redirectAllowed(client, redirectUri)) {
      return NextResponse.json({ error: "接続先が正しくありません" }, { status: 400 });
    }

    const redirect = new URL(redirectUri);
    if (body.state) redirect.searchParams.set("state", body.state);

    if (body.decision !== "allow") {
      redirect.searchParams.set("error", "access_denied");
      return NextResponse.json({ redirect: withIss(redirect, origin) });
    }

    if (!(await verifyAdminPassword(body.password ?? ""))) {
      return NextResponse.json({ error: "連携パスワードが違います" }, { status: 401 });
    }

    if (client.tokenEndpointAuthMethod === "none" && !body.codeChallenge) {
      return NextResponse.json({ error: "PKCE が必要です" }, { status: 400 });
    }

    const code = await issueAuthorizationCode({
      clientId: client.clientId,
      redirectUri,
      codeChallenge: body.codeChallenge || null,
      scope: defaultScope(body.scope ?? null),
      resource: body.resource || null,
    });
    redirect.searchParams.set("code", code);
    return NextResponse.json({ redirect: withIss(redirect, origin) });
  } catch (e) {
    console.error("[oauth/consent]", e);
    return NextResponse.json({ error: "許可処理に失敗しました" }, { status: 500 });
  }
}
