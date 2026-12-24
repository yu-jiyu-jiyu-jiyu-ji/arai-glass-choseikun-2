import type { InquiryRoute, Worker } from "./types";

export const INQUIRY_ROUTES: { value: InquiryRoute; label: string; mark: string }[] = [
  { value: "direct", label: "直接問い合わせ", mark: "直" },
  { value: "referral", label: "紹介", mark: "紹介" },
  { value: "btob", label: "既存toB顧客", mark: "既存" },
];

export function normalizeInquiryRoute(value: unknown): InquiryRoute {
  if (value === "referral" || value === "btob" || value === "direct") return value;
  return "direct";
}

export function inquiryRouteMark(route: InquiryRoute): string {
  return INQUIRY_ROUTES.find((r) => r.value === route)?.mark ?? "直";
}

/** カレンダー見出し用の頭文字。未設定なら氏名の先頭1文字 */
export function workerTitleInitial(worker: Pick<Worker, "name" | "titleInitial">): string {
  const set = (worker.titleInitial ?? "").trim();
  if (set) return set.slice(0, 1);
  const name = worker.name.replace(/\s+/g, "");
  return name.slice(0, 1) || "担";
}

/** 担当職人全員の頭文字を、予約の担当順でつなげる。例: 優魚 */
export function assignedTitleInitials(
  workerIds: string[],
  workers: Array<Pick<Worker, "id" | "name" | "titleInitial">>,
): string {
  const initials = workerIds.map((id) => {
    const worker = workers.find((w) => w.id === id);
    return workerTitleInitial(worker ?? { name: id });
  });
  return initials.join("") || "担";
}

function customerHonorific(name: string): string {
  const trimmed = name.trim() || "お客様";
  if (trimmed.endsWith("様邸")) return trimmed;
  if (trimmed.endsWith("様")) return `${trimmed}邸`;
  return `${trimmed}様邸`;
}

/** 例: 優魚【直】現調 テスト様邸 */
export function buildSiteEventTitle(opts: {
  initial: string;
  route: InquiryRoute;
  customerName: string;
}): string {
  return `${opts.initial}【${inquiryRouteMark(opts.route)}】現調 ${customerHonorific(opts.customerName)}`;
}
