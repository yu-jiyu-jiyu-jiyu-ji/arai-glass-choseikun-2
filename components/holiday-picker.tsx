"use client";

import { useMemo, useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import type { WorkdayKey } from "@/lib/settings-shared";

const WEEK_KEYS: WorkdayKey[] = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const WEEKDAY_LABELS = ["日", "月", "火", "水", "木", "金", "土"];

function pad2(n: number) {
  return String(n).padStart(2, "0");
}

function dateKey(year: number, month: number, day: number) {
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

function daysInMonth(year: number, month: number) {
  return new Date(year, month, 0).getDate();
}

function weekdayOf(year: number, month: number, day: number) {
  return new Date(`${year}-${pad2(month)}-${pad2(day)}T12:00:00+09:00`).getDay();
}

function parseKey(key: string) {
  const [year, month, day] = key.split("-").map(Number);
  return { year, month, day, weekday: weekdayOf(year, month, day) };
}

export function HolidayPicker({
  value,
  workdays,
  excludeNationalHolidays,
  nationalHolidayKeys,
  onChange,
}: {
  value: string[];
  workdays: Record<WorkdayKey, boolean>;
  excludeNationalHolidays: boolean;
  nationalHolidayKeys: string[];
  onChange: (next: string[]) => void;
}) {
  const today = useMemo(() => {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Tokyo",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
    const [year, month] = parts.split("-").map(Number);
    return { year, month, key: parts };
  }, []);

  const [cursor, setCursor] = useState({ year: today.year, month: today.month });
  const [listOpen, setListOpen] = useState(false);
  const selected = useMemo(() => new Set(value), [value]);
  const nationals = useMemo(() => new Set(nationalHolidayKeys), [nationalHolidayKeys]);
  const checkedDays = useMemo(
    () =>
      [...value]
        .filter((key) => key >= today.key)
        .sort()
        .map(parseKey),
    [value, today.key],
  );

  const firstWeekday = weekdayOf(cursor.year, cursor.month, 1);
  const lastDay = daysInMonth(cursor.year, cursor.month);
  const cells: Array<number | null> = [
    ...Array.from({ length: firstWeekday }, () => null),
    ...Array.from({ length: lastDay }, (_, i) => i + 1),
  ];

  const toggle = (key: string) => {
    const next = new Set(selected);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    onChange([...next].sort());
  };

  const shiftMonth = (delta: number) => {
    const date = new Date(cursor.year, cursor.month - 1 + delta, 1);
    setCursor({ year: date.getFullYear(), month: date.getMonth() + 1 });
  };

  return (
    <div className="space-y-3">
      <div>
        <p className="text-sm font-bold">個別休日</p>
        <p className="mt-1 text-xs leading-relaxed text-slate-600">
          休みにする日にチェックを入れて、下の「設定を保存」を押してください。定休曜日と祝日は、チェックしなくても休みです。
        </p>
      </div>

      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => shiftMonth(-1)}
          className="inline-flex min-h-11 items-center gap-1 rounded-lg px-2 text-sm font-bold text-blue-900 hover:bg-blue-50"
        >
          <ChevronLeft className="h-5 w-5" aria-hidden />
          前月
        </button>
        <p className="text-sm font-bold text-slate-800">
          {cursor.year}年{cursor.month}月
        </p>
        <button
          type="button"
          onClick={() => shiftMonth(1)}
          className="inline-flex min-h-11 items-center gap-1 rounded-lg px-2 text-sm font-bold text-blue-900 hover:bg-blue-50"
        >
          翌月
          <ChevronRight className="h-5 w-5" aria-hidden />
        </button>
      </div>

      <div className="grid grid-cols-7 gap-1 text-center text-xs font-bold text-slate-500">
        {WEEKDAY_LABELS.map((label) => (
          <div key={label} className="py-1">
            {label}
          </div>
        ))}
      </div>

      <div className="grid grid-cols-7 gap-1">
        {cells.map((day, idx) => {
          if (!day) return <div key={`empty-${idx}`} />;
          const key = dateKey(cursor.year, cursor.month, day);
          const weekday = WEEK_KEYS[weekdayOf(cursor.year, cursor.month, day)]!;
          const weeklyOff = !workdays[weekday];
          const national = excludeNationalHolidays && nationals.has(key);
          const checked = selected.has(key);
          const locked = weeklyOff || national;
          const past = key < today.key;
          return (
            <label
              key={key}
              className={`flex min-h-16 flex-col items-center justify-center rounded-xl border px-1 py-1 text-xs font-bold ${
                checked
                  ? "border-orange-400 bg-orange-50 text-orange-900"
                  : locked
                    ? "border-slate-200 bg-slate-100 text-slate-400"
                    : "border-slate-200 bg-white text-slate-800"
              } ${past ? "opacity-60" : ""}`}
            >
              <span>{day}</span>
              {locked ? (
                <span className="mt-1 text-[10px] font-bold">{weeklyOff ? "定休" : "祝日"}</span>
              ) : (
                <input
                  type="checkbox"
                  className="mt-1 h-4 w-4 accent-orange-500"
                  checked={checked}
                  onChange={() => toggle(key)}
                  aria-label={`${key} を休日にする`}
                />
              )}
            </label>
          );
        })}
      </div>

      <div className="rounded-2xl border border-slate-200 bg-slate-50">
        <button
          type="button"
          onClick={() => setListOpen((open) => !open)}
          className="flex w-full items-center justify-between gap-3 px-3 py-3 text-left"
          aria-expanded={listOpen}
        >
          <span className="text-sm font-bold text-slate-800">
            チェックした日
            <span className="ml-2 text-xs font-bold text-slate-500">{checkedDays.length}件</span>
          </span>
          <ChevronDown className={`h-5 w-5 shrink-0 text-slate-500 transition ${listOpen ? "rotate-180" : ""}`} />
        </button>
        {listOpen && (
          <div className="border-t border-slate-200 px-3 py-3">
            <p className="text-xs leading-relaxed text-slate-600">
              カレンダーでチェックした個別休日だけを出します。過ぎた日付は保存時に自動で外れます。抜けがないか、ここで確認してください。
            </p>
            {checkedDays.length > 0 ? (
              <ul className="mt-3 max-h-64 space-y-1 overflow-y-auto pr-1">
                {checkedDays.map((row) => {
                  const key = dateKey(row.year, row.month, row.day);
                  return (
                    <li
                      key={key}
                      className="flex items-center justify-between gap-2 rounded-xl bg-white px-3 py-2 text-xs font-bold text-slate-800"
                    >
                      <span>
                        {row.year}/{row.month}/{row.day}（{WEEKDAY_LABELS[row.weekday]}）
                      </span>
                      <button
                        type="button"
                        onClick={() => toggle(key)}
                        className="rounded-full bg-orange-100 px-2 py-1 text-[11px] font-bold text-orange-900"
                      >
                        外す
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="mt-2 text-xs text-slate-500">チェックした日はまだありません。</p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
