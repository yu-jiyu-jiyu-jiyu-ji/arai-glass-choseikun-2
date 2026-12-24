import { findAccessToken } from "./store";
import { callMcpTool, MCP_TOOLS } from "./tools";

type JsonRpc = {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
};

function rpcResult(id: JsonRpc["id"], result: unknown) {
  return { jsonrpc: "2.0", id: id ?? null, result };
}

function rpcError(id: JsonRpc["id"], code: number, message: string) {
  return { jsonrpc: "2.0", id: id ?? null, error: { code, message } };
}

export async function authorizeMcpRequest(req: Request): Promise<boolean> {
  const header = req.headers.get("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!token) return false;
  return Boolean(await findAccessToken(token));
}

export async function handleMcpPayload(payload: unknown, origin: string): Promise<unknown | null> {
  const messages = Array.isArray(payload) ? payload : [payload];
  const replies: unknown[] = [];

  for (const raw of messages) {
    const msg = (raw ?? {}) as JsonRpc;
    if (!msg.method) {
      replies.push(rpcError(msg.id, -32600, "Invalid Request"));
      continue;
    }
    if (msg.method.startsWith("notifications/")) {
      continue;
    }
    if (msg.method === "initialize") {
      replies.push(
        rpcResult(msg.id, {
          protocolVersion: "2025-03-26",
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: "choseikun", version: "1.0.0" },
          instructions:
            "荒井硝子の訪問調査予約URLを発行するサーバーです。先に list_workers で職人を確認し、issue_booking_url で顧客用URLを発行してください。",
        }),
      );
      continue;
    }
    if (msg.method === "ping") {
      replies.push(rpcResult(msg.id, {}));
      continue;
    }
    if (msg.method === "tools/list") {
      replies.push(rpcResult(msg.id, { tools: MCP_TOOLS }));
      continue;
    }
    if (msg.method === "tools/call") {
      const name = String(msg.params?.name ?? "");
      const args = (msg.params?.arguments ?? {}) as Record<string, unknown>;
      try {
        const result = await callMcpTool(name, args, origin, "mcp");
        replies.push(
          rpcResult(msg.id, {
            content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
            structuredContent: result,
          }),
        );
      } catch (e) {
        const message = e instanceof Error ? e.message : "ツールの実行に失敗しました";
        replies.push(
          rpcResult(msg.id, {
            isError: true,
            content: [{ type: "text", text: message }],
          }),
        );
      }
      continue;
    }
    replies.push(rpcError(msg.id, -32601, `Method not found: ${msg.method}`));
  }

  if (replies.length === 0) return null;
  return Array.isArray(payload) ? replies : replies[0];
}
