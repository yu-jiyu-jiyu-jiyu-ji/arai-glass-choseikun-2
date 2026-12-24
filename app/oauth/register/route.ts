import { NextResponse } from "next/server";
import { randomToken, sha256 } from "@/lib/mcp/crypto";
import { upsertClient } from "@/lib/mcp/store";

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as {
      client_name?: string;
      redirect_uris?: string[];
      token_endpoint_auth_method?: string;
    };
    const redirectUris = Array.isArray(body.redirect_uris) ? body.redirect_uris.filter((u) => typeof u === "string") : [];
    if (redirectUris.length === 0) {
      return NextResponse.json({ error: "invalid_client_metadata" }, { status: 400 });
    }
    const method =
      body.token_endpoint_auth_method === "client_secret_basic" ||
      body.token_endpoint_auth_method === "client_secret_post"
        ? body.token_endpoint_auth_method
        : "none";
    const clientId = `dcr_${randomToken(12)}`;
    const clientSecret = method === "none" ? null : randomToken(24);
    await upsertClient({
      clientId,
      clientSecretHash: clientSecret ? sha256(clientSecret) : null,
      clientName: body.client_name?.trim() || "ChatGPT",
      redirectUris,
      tokenEndpointAuthMethod: method,
      createdAt: new Date().toISOString(),
    });
    return NextResponse.json(
      {
        client_id: clientId,
        client_secret: clientSecret,
        client_name: body.client_name?.trim() || "ChatGPT",
        redirect_uris: redirectUris,
        token_endpoint_auth_method: method,
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
      },
      { status: 201 },
    );
  } catch (e) {
    console.error("[oauth/register]", e);
    return NextResponse.json({ error: "invalid_client_metadata" }, { status: 400 });
  }
}
