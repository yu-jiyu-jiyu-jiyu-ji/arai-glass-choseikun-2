import { WORKDAY_LABELS, type WorkdayKey } from "./settings-shared";
import { jstDateKey, jstWallTimeToDate, startOfJstDay } from "./time/jst";
import type { BookingLink } from "./types";

/** URLごとの探索上限（日）。長すぎる期間指定で検索が膨らまないようにする */
export const MAX_LINK_SEARCH_DAYS = 90;

export type LinkWorkdays = Record<WorkdayKey, boolean>;

export type LinkSearchConstraints = {
  displayFrom?: string;
  displayTo?: string;
  workdays?: LinkWorkdays;
  allowSaturday?: boolean;
};

const WORKDAY_KEYS = WORKDAY_LABELS.map((item) => item.key);

const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;

export function normalizeDateKey(value: unknown): string | undefined {
  const key = String(value ?? "").trim();
  return DATE_KEY.test(key) ? key : undefined;
}

export function normalizeWorkdays(value: unknown): LinkWorkdays | undefined {
  if (!value || typeof value !== "object") return undefined;
  const src = value as Record<string, unknown>;
  const out = {} as LinkWorkdays;
  for (const key of WORKDAY_KEYS) out[key] = src[key] === true;
  return out;
}

export function hasAnyWorkday(workdays: LinkWorkdays): boolean {
  return WORKDAY_KEYS.some((key) => workdays[key]);
}

export function constraintsFromLink(
  link:
    | Pick<BookingLink, "displayFrom" | "displayTo" | "workdays" | "allowSaturday">
    | Record<string, unknown>
    | null
    | undefined,
): LinkSearchConstraints {
  if (!link) return {};
  const displayFrom = normalizeDateKey(link.displayFrom);
  const displayTo = normalizeDateKey(link.displayTo);
  const workdays = normalizeWorkdays(link.workdays);
  return {
    ...(displayFrom ? { displayFrom } : {}),
    ...(displayTo ? { displayTo } : {}),
    ...(workdays ? { workdays } : {}),
    ...(link.allowSaturday === true ? { allowSaturday: true } : {}),
  };
}

export function linkConstraintFields(
  input:
    | Pick<BookingLink, "displayFrom" | "displayTo" | "workdays" | "allowSaturday">
    | Record<string, unknown>
    | null
    | undefined,
): LinkSearchConstraints {
  return constraintsFromLink(input);
}

/** 発行時の期間・曜日条件を検証して保存用に揃える */
export function compactLinkIssueOptions(input: LinkSearchConstraints): LinkSearchConstraints {
  const displayFrom = input.displayFrom ? normalizeDateKey(input.displayFrom) : undefined;
  const displayTo = input.displayTo ? normalizeDateKey(input.displayTo) : undefined;
  if (input.displayFrom && !displayFrom) {
    throw new Error("開始日は YYYY-MM-DD で指定してください");
  }
  if (input.displayTo && !displayTo) {
    throw new Error("終了日は YYYY-MM-DD で指定してください");
  }
  if (displayFrom && displayTo && displayFrom > displayTo) {
    throw new Error("開始日は終了日以前にしてください");
  }
  const todayKey = jstDateKey(new Date());
  if (displayTo && displayTo < todayKey) {
    throw new Error("終了日は今日以降にしてください");
  }
  const workdays = input.workdays ? normalizeWorkdays(input.workdays) : undefined;
  if (workdays && !hasAnyWorkday(workdays)) {
    throw new Error("対象の曜日を1つ以上選んでください");
  }
  return {
    ...(displayFrom ? { displayFrom } : {}),
    ...(displayTo ? { displayTo } : {}),
    ...(workdays ? { workdays } : {}),
  };
}

export function isDateInLinkRange(
  dateKey: string,
  constraints: LinkSearchConstraints | null | undefined,
): boolean {
  if (constraints?.displayFrom && dateKey < constraints.displayFrom) return false;
  if (constraints?.displayTo && dateKey > constraints.displayTo) return false;
  return true;
}

function parseDateKey(key: string): { year: number; month: number; day: number } {
  const [year, month, day] = key.split("-").map(Number);
  return { year, month, day };
}

function dateFromKey(key: string): Date {
  const p = parseDateKey(key);
  return jstWallTimeToDate(p.year, p.month, p.day, 0, 0, 0);
}

function daysBetweenInclusive(fromKey: string, toKey: string): number {
  const from = dateFromKey(fromKey);
  const to = dateFromKey(toKey);
  return Math.round((to.getTime() - from.getTime()) / 86_400_000) + 1;
}

/**
 * 枠検索の開始日と日数。
 * 開始・終了が空なら従来どおり当日から maxSearchDays。
 * 開始だけ指定ならその日から maxSearchDays。
 * 終了があるときはその日まで（上限 MAX_LINK_SEARCH_DAYS）。
 */
export function resolveLinkSearchWindow(input: {
  now?: Date;
  maxSearchDays: number;
  displayFrom?: string;
  displayTo?: string;
}): { fromDate: Date; searchDays: number } {
  const now = input.now ?? new Date();
  const todayKey = jstDateKey(now);
  const fromKey = normalizeDateKey(input.displayFrom);
  const toKey = normalizeDateKey(input.displayTo);
  const startKey = fromKey && fromKey > todayKey ? fromKey : todayKey;
  const fromDate = fromKey && fromKey > todayKey ? dateFromKey(startKey) : startOfJstDay(now);

  let searchDays: number;
  if (toKey) {
    searchDays = toKey < startKey ? 0 : daysBetweenInclusive(startKey, toKey);
  } else {
    searchDays = Math.max(1, input.maxSearchDays);
  }

  return {
    fromDate,
    searchDays: Math.min(Math.max(searchDays, 0), MAX_LINK_SEARCH_DAYS),
  };
}

export function formatLinkConstraints(link: LinkSearchConstraints): string | null {
  const parts: string[] = [];
  if (link.displayFrom || link.displayTo) {
    parts.push(`期間: ${link.displayFrom ?? "指定なし"}〜${link.displayTo ?? "指定なし"}`);
  }
  if (link.workdays) {
    const labels = WORKDAY_LABELS.filter((item) => link.workdays?.[item.key]).map((item) => item.label);
    if (labels.length > 0) parts.push(`曜日: ${labels.join("")}`);
  } else if (link.allowSaturday) {
    parts.push("土曜可");
  }
  return parts.length > 0 ? parts.join(" / ") : null;
}
