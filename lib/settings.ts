import { promises as fs } from "fs";
import path from "path";
import { APP_CONFIG } from "./config";
import { assertDb, getDb } from "./firebase";
import {
  DEFAULT_SETTINGS,
  mergeSettings,
  type AppSettings,
} from "./settings-shared";
import { dropPastHolidayKeys, normalizeHolidayKeys } from "./holidays";

export type { AppSettings, WorkdayKey, InviteFreeStatus, ImageSendMode } from "./settings-shared";
export {
  DEFAULT_SETTINGS,
  WORKDAY_LABELS,
  INVITE_STATUS_OPTIONS,
  officeFullAddress,
  workdayKeyFromDate,
  mergeSettings,
} from "./settings-shared";

const SETTINGS_PATH = path.join(process.cwd(), "data", "settings.json");
const FS_DOC = "settings/app";

async function loadFromJsonFile(): Promise<Partial<AppSettings> | null> {
  try {
    const raw = await fs.readFile(SETTINGS_PATH, "utf-8");
    return JSON.parse(raw) as Partial<AppSettings>;
  } catch {
    return null;
  }
}

async function loadFromFirestore(): Promise<Partial<AppSettings> | null> {
  const db = getDb();
  if (!db) return null;
  const doc = await db.doc(FS_DOC).get();
  if (!doc.exists) return null;
  return (doc.data() ?? {}) as Partial<AppSettings>;
}

function withNormalizedHolidays(settings: AppSettings): AppSettings {
  return { ...settings, individualHolidays: normalizeHolidayKeys(settings.individualHolidays) };
}

function withCurrentHolidays(settings: AppSettings): AppSettings {
  return { ...settings, individualHolidays: dropPastHolidayKeys(settings.individualHolidays) };
}

async function persistSettings(settings: AppSettings): Promise<void> {
  if (APP_CONFIG.dataBackend === "firestore") {
    await assertDb().doc(FS_DOC).set(settings, { merge: true });
    return;
  }
  await fs.mkdir(path.dirname(SETTINGS_PATH), { recursive: true });
  await fs.writeFile(SETTINGS_PATH, JSON.stringify(settings, null, 2), "utf-8");
}

async function prunePastHolidays(settings: AppSettings): Promise<AppSettings> {
  const next = withCurrentHolidays(settings);
  if (next.individualHolidays.join(",") === settings.individualHolidays.join(",")) return settings;
  try {
    await persistSettings(next);
  } catch (e) {
    console.warn("[settings] past holiday prune failed", e);
  }
  return next;
}

export async function loadSettings(): Promise<AppSettings> {
  try {
    if (APP_CONFIG.dataBackend === "firestore") {
      const fromFs = await loadFromFirestore();
      if (fromFs) return prunePastHolidays(withNormalizedHolidays(mergeSettings(fromFs)));
      // 初回: ローカル JSON があれば移行シード
      const fromFile = await loadFromJsonFile();
      const seeded = withCurrentHolidays(withNormalizedHolidays(mergeSettings(fromFile ?? {})));
      try {
        await persistSettings(seeded);
      } catch (e) {
        console.warn("[settings] firestore seed failed, using merged defaults", e);
      }
      return seeded;
    }
    const fromFile = await loadFromJsonFile();
    return prunePastHolidays(withNormalizedHolidays(mergeSettings(fromFile ?? {})));
  } catch (e) {
    console.error("[settings] load failed", e);
    return { ...DEFAULT_SETTINGS };
  }
}

export async function saveSettings(partial: Partial<AppSettings>): Promise<AppSettings> {
  const current = await loadSettings();
  const next = withCurrentHolidays(withNormalizedHolidays(mergeSettings({ ...current, ...partial })));
  await persistSettings(next);
  return next;
}
