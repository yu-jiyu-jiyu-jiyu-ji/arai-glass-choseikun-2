import holiday_jp from "@holiday-jp/holiday_jp";
import type { AppSettings } from "./settings-shared";
import { workdayKeyFromDate } from "./settings-shared";
import { isDateInLinkRange, type LinkSearchConstraints } from "./link-window";
import { addJstDays, jstDateKey, jstParts, jstWallTimeToDate, startOfJstDay } from "./time/jst";

/** YYYY-MM-DD（Asia/Tokyo） */
export function toDateKey(d: Date): string {
  return jstDateKey(d);
}

/**
 * 個別休日を YYYY-MM-DD の配列に揃える。
 * 画面の「1行に1つ」に加え、カンマ区切りの1行入力も受け付ける。
 */
export function normalizeHolidayKeys(values: unknown): string[] {
  const raw = Array.isArray(values) ? values : typeof values === "string" ? [values] : [];
  const out = new Set<string>();
  for (const item of raw) {
    for (const part of String(item ?? "").split(/[,、\s]+/)) {
      const key = part.trim();
      if (/^\d{4}-\d{2}-\d{2}$/.test(key)) out.add(key);
    }
  }
  return [...out].sort();
}

/** 日本時間で昨日以前の個別休日を外す。当日は残す */
export function dropPastHolidayKeys(values: unknown, todayKey = toDateKey(new Date())): string[] {
  return normalizeHolidayKeys(values).filter((key) => key >= todayKey);
}

/** 指定期間の国民の祝日（YYYY-MM-DD, JST） */
export function listNationalHolidayKeys(from: Date, days: number): string[] {
  try {
    const start = startOfJstDay(from);
    const end = addJstDays(start, Math.max(days, 1));
    const sp = jstParts(start);
    const ep = jstParts(end);
    return holiday_jp
      .between(
        jstWallTimeToDate(sp.year, sp.month, sp.day, 12, 0, 0),
        jstWallTimeToDate(ep.year, ep.month, ep.day, 12, 0, 0),
      )
      .map((h) => jstDateKey(h.date instanceof Date ? h.date : new Date(h.date)))
      .filter((key, i, all) => all.indexOf(key) === i)
      .sort();
  } catch {
    return [];
  }
}

export function isNationalHoliday(d: Date): boolean {
  try {
    // holiday_jp はローカル日付成分を見るため、JST の年月日で正午を渡す
    const p = jstParts(d);
    return holiday_jp.isHoliday(jstWallTimeToDate(p.year, p.month, p.day, 12, 0, 0));
  } catch {
    return false;
  }
}

/**
 * 候補検索の対象日か。
 * 定休曜日・個別休日・（設定時）祝日を除外する。
 * URL条件で対象曜日・表示期間があるときはそれも見る。
 */
export function isSearchableDay(
  d: Date,
  settings: AppSettings,
  constraints?: LinkSearchConstraints,
): boolean {
  const weekday = workdayKeyFromDate(d);
  const workdays = constraints?.workdays ?? settings.workdays;
  const saturdayAllowed =
    !constraints?.workdays && weekday === "sat" && constraints?.allowSaturday === true;
  if (!saturdayAllowed && !workdays[weekday]) return false;
  const key = toDateKey(d);
  if (!isDateInLinkRange(key, constraints)) return false;
  if (normalizeHolidayKeys(settings.individualHolidays).includes(key)) return false;
  if (settings.excludeNationalHolidays && isNationalHoliday(d)) return false;
  return true;
}
