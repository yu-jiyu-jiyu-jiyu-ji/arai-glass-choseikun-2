import { NextResponse } from "next/server";
import { mcpResourceUrl, resolveAppOrigin } from "@/lib/mcp/origin";
import { authorizeMcpRequest, handleMcpPayload } from "@/lib/mcp/protocol";

function unauthorized(origin: string) {
  return new NextResponse(JSON.stringify({ error: "unauthorized" }), {
    status: 401,
    headers: {
      "Content-Type": "application/json",
      "WWW-Authenticate": `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource", scope="workers:read links:issue"`,
    },
  });
}

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers": "Authorization, Content-Type, Accept, Mcp-Session-Id",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    },
  });
}

export async function GET(req: Request) {
  const origin = resolveAppOrigin(req);
  if (!(await authorizeMcpRequest(req))) return unauthorized(origin);
  return NextResponse.json({
    name: "choseikun",
    transport: "streamable-http",
    endpoint: mcpResourceUrl(origin),
  });
}

export async function POST(req: Request) {
  const origin = resolveAppOrigin(req);
  if (!(await authorizeMcpRequest(req))) return unauthorized(origin);

  let payload: unknown;
  try {
    payload = await req.json();
  } catch {
    return NextResponse.json({ jsonrpc: "2.0", error: { code: -32700, message: "Parse error" } }, { status: 400 });
  }

  const result = await handleMcpPayload(payload, origin);
  const sessionId = req.headers.get("mcp-session-id") || crypto.randomUUID();
  if (result === null) {
    return new NextResponse(null, {
      status: 202,
      headers: { "Mcp-Session-Id": sessionId },
    });
  }
  return NextResponse.json(result, {
    headers: {
      "Mcp-Session-Id": sessionId,
      "Cache-Control": "no-store",
    },
  });
}
