import { NextResponse } from "next/server";
import { exchangeToken } from "@/lib/mcp/oauth";
import { resolveAppOrigin } from "@/lib/mcp/origin";

export async function POST(req: Request) {
  const contentType = req.headers.get("content-type") || "";
  let body: URLSearchParams;
  if (contentType.includes("application/json")) {
    const json = (await req.json()) as Record<string, string>;
    body = new URLSearchParams(json);
  } else {
    body = new URLSearchParams(await req.text());
  }
  const result = await exchangeToken(req, body, resolveAppOrigin(req));
  return NextResponse.json(result.body, {
    status: result.status,
    headers: { "Cache-Control": "no-store" },
  });
}
