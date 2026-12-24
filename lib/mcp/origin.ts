/** 公開ORIGIN。環境変数が無ければリクエストから組み立てる */
export function resolveAppOrigin(req: Request): string {
  const env = process.env.NEXT_PUBLIC_APP_ORIGIN?.trim();
  if (env) return env.replace(/\/$/, "");
  const url = new URL(req.url);
  const proto = (req.headers.get("x-forwarded-proto") || url.protocol.replace(":", "")).split(",")[0]!.trim();
  const host = (req.headers.get("x-forwarded-host") || req.headers.get("host") || url.host).split(",")[0]!.trim();
  return `${proto}://${host}`.replace(/\/$/, "");
}

export function mcpResourceUrl(origin: string): string {
  return `${origin}/mcp`;
}
