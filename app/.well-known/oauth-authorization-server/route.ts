import { NextResponse } from "next/server";
import { authorizationServerMetadata } from "@/lib/mcp/oauth";
import { resolveAppOrigin } from "@/lib/mcp/origin";

export async function GET(req: Request) {
  return NextResponse.json(authorizationServerMetadata(resolveAppOrigin(req)), {
    headers: { "Cache-Control": "no-store", "Access-Control-Allow-Origin": "*" },
  });
}
