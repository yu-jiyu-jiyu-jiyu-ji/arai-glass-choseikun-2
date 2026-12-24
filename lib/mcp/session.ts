import { cookies } from "next/headers";
import { adminSessionValid } from "./store";

export const MCP_SESSION_COOKIE = "ck_mcp_session";

export async function currentAdminSession(): Promise<string | undefined> {
  const jar = await cookies();
  return jar.get(MCP_SESSION_COOKIE)?.value;
}

export async function requireAdminSession(): Promise<boolean> {
  return adminSessionValid(await currentAdminSession());
}
