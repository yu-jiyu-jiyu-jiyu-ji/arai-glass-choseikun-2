import { createBookingLink, loadWorkers } from "@/lib/store";
import type { AssignmentMode, Worker } from "@/lib/types";
import { addRecentIssue } from "./store";

export const MCP_TOOLS = [
  {
    name: "list_workers",
    description:
      "訪問調査を担当できる職人の一覧を返します。予約URLを発行する前に、担当者名を確認するために使います。",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, destructiveHint: false },
  },
  {
    name: "issue_booking_url",
    description:
      "顧客向けの訪問調査・予約URLを発行します。担当者は名前またはIDで指定できます。省略時は有効な職人全員が候補になります。assignmentMode は single（誰か1名）か pair（2名同時）です。",
    inputSchema: {
      type: "object",
      properties: {
        workerNames: {
          type: "array",
          items: { type: "string" },
          description: "担当職人の名前。例: [\"田中\", \"佐藤\"]",
        },
        workerIds: {
          type: "array",
          items: { type: "string" },
          description: "担当職人のID。例: [\"W001\", \"W002\"]",
        },
        assignmentMode: {
          type: "string",
          enum: ["single", "pair"],
          description: "single=誰か1名、pair=2名同時。省略時は pair",
        },
        customerName: { type: "string", description: "お客様氏名" },
        customerPhone: { type: "string", description: "お客様電話番号" },
        customerEmail: { type: "string", description: "お客様メール" },
        customerAddress: { type: "string", description: "訪問先住所" },
        note: { type: "string", description: "社内メモ" },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false },
  },
] as const;

function activeWorkers(workers: Worker[]): Worker[] {
  return workers.filter((w) => w.active && !w.deleted);
}

function normalize(value: string): string {
  return value.replace(/\s+/g, "").toLowerCase();
}

function resolveWorkers(workers: Worker[], ids: string[], names: string[]): Worker[] {
  const pool = activeWorkers(workers);
  const picked = new Map<string, Worker>();

  for (const id of ids) {
    const hit = pool.find((w) => w.id === id);
    if (!hit) throw new Error(`職人ID「${id}」が見つかりません`);
    picked.set(hit.id, hit);
  }

  for (const name of names) {
    const key = normalize(name);
    const exact = pool.filter((w) => normalize(w.name) === key);
    const partial = pool.filter((w) => normalize(w.name).includes(key) || key.includes(normalize(w.name)));
    const hits = exact.length > 0 ? exact : partial;
    if (hits.length === 0) throw new Error(`職人「${name}」が見つかりません。list_workers で名前を確認してください`);
    if (hits.length > 1) {
      throw new Error(`職人「${name}」が複数見つかりました: ${hits.map((w) => w.name).join("、")}`);
    }
    picked.set(hits[0]!.id, hits[0]!);
  }

  return [...picked.values()];
}

export async function runListWorkers() {
  const workers = activeWorkers(await loadWorkers());
  return {
    workers: workers.map((w) => ({
      id: w.id,
      name: w.name,
      surveyMain: w.surveyMain,
      calendarLinked: w.oauthLinked,
    })),
  };
}

export async function runIssueBookingUrl(
  args: Record<string, unknown>,
  origin: string,
  source: string,
) {
  const workerIds = Array.isArray(args.workerIds) ? args.workerIds.map(String) : [];
  const workerNames = Array.isArray(args.workerNames) ? args.workerNames.map(String) : [];
  const assignmentMode: AssignmentMode = args.assignmentMode === "single" ? "single" : "pair";
  const workers = await loadWorkers();
  const selected =
    workerIds.length === 0 && workerNames.length === 0
      ? activeWorkers(workers)
      : resolveWorkers(workers, workerIds, workerNames);

  if (selected.length === 0) throw new Error("候補となる職人がいません");
  if (assignmentMode === "pair" && selected.length < 2) {
    throw new Error("ペア（2名同時）では担当者を2名以上指定してください");
  }

  const customerPreset = {
    name: typeof args.customerName === "string" ? args.customerName : undefined,
    phone: typeof args.customerPhone === "string" ? args.customerPhone : undefined,
    email: typeof args.customerEmail === "string" ? args.customerEmail : undefined,
    address: typeof args.customerAddress === "string" ? args.customerAddress : undefined,
  };

  const link = await createBookingLink({
    workerIds: selected.map((w) => w.id),
    assignmentMode,
    customerPreset,
    note: typeof args.note === "string" && args.note.trim() ? args.note.trim() : source,
  });

  const url = `${origin.replace(/\/$/, "")}/reserve?token=${encodeURIComponent(link.token)}`;
  await addRecentIssue({
    at: new Date().toISOString(),
    url,
    assignmentMode,
    workerNames: selected.map((w) => w.name),
    source,
  });

  return {
    url,
    token: link.token,
    assignmentMode: link.assignmentMode,
    workers: selected.map((w) => ({ id: w.id, name: w.name })),
  };
}

export async function callMcpTool(name: string, args: Record<string, unknown>, origin: string, source: string) {
  if (name === "list_workers") return runListWorkers();
  if (name === "issue_booking_url") return runIssueBookingUrl(args, origin, source);
  throw new Error(`未知のツールです: ${name}`);
}
