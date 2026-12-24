import { APP_CONFIG } from "../config";
import {
  CHOSEIKUN_SITE_MARK,
  CHOSEIKUN_TRAVEL_MARK,
  deleteCalendarEvent,
  insertCalendarEvent,
  listManagedCalendarEvents,
  patchCalendarEvent,
  type ManagedCalendarEvent,
} from "../google/calendar";
import { fetchDriveMinutes, geocodeAddress, mapsConfigured } from "../google/maps";
import { oauthConfigured } from "../google/oauth";
import { loadSettings } from "../settings";
import { loadWorkers } from "../store";
import { addJstDays, jstWallOnSameDay, startOfJstDay } from "../time/jst";
import type { Booking, LatLng, Parking } from "../types";
import { assignedTitleInitials, buildSiteEventTitle, normalizeInquiryRoute } from "../calendar-title";
import { getWorkerRefreshToken } from "./oauth-tokens";

const PARKING_LABEL: Record<Parking, string> = {
  onsite: "敷地内あり",
  coin: "近隣コインパーキングあり",
  front: "家の前・私道に駐車可",
  none: "なし",
};

function toIso(d: Date) {
  return d.toISOString();
}

function siteEvents(events: ManagedCalendarEvent[]) {
  return events.filter((e) => e.kind === "site" && e.location);
}

function mapsDirUrl(origin: string, destination: string) {
  return (
    `https://www.google.com/maps/dir/?api=1` +
    `&origin=${encodeURIComponent(origin)}` +
    `&destination=${encodeURIComponent(destination)}` +
    `&travelmode=driving`
  );
}

/**
 * 担当職人カレンダーへ「移動（車）」＋「現地調査」を登録。
 * - 現地 = 調査 + 調査後バッファ
 * - 移動 = Maps 分のみ（移動バッファは空き判定用でカレンダーには足さない）
 * - ナビURLは移動予定に付与
 * - 他予定と被る移動は作らない（次予定前で打ち切り／長さ0なら省略）
 */
export async function pushBookingToCalendars(
  booking: Booking,
): Promise<Record<string, string[]>> {
  const ids: Record<string, string[]> = {};
  if (APP_CONFIG.useMockProviders || !oauthConfigured()) return ids;

  const settings = await loadSettings();
  const workers = await loadWorkers({ includeDeleted: true });
  const office = settings.officeLatLng;
  const officeLabel = [settings.officeAddress, settings.officeBuilding].filter(Boolean).join(" ");
  const postBuffer = settings.bufferMinutes ?? 0;
  const siteInitials = assignedTitleInitials(booking.workerIds, workers);

  let customerLatLng: LatLng;
  try {
    customerLatLng = mapsConfigured() ? await geocodeAddress(booking.address) : office;
  } catch (e) {
    console.error("[calendar-sync] geocode customer failed", e);
    customerLatLng = office;
  }

  const bookingStart = new Date(booking.start);
  const bookingEnd = new Date(booking.end);
  const siteEnd = new Date(bookingEnd.getTime() + postBuffer * 60_000);
  const dayStart = startOfJstDay(bookingStart);
  const dayEnd = addJstDays(dayStart, 1);
  const workdayStart = jstWallOnSameDay(bookingStart, settings.workdayStartHour, 0);

  await Promise.all(
    booking.workerIds.map(async (workerId) => {
      const refresh = await getWorkerRefreshToken(workerId);
      if (!refresh) {
        console.warn(`[calendar-sync] no refresh_token for ${workerId}, skip write`);
        return;
      }

      const created: string[] = [];
      try {
        const existing = await listManagedCalendarEvents({
          refreshToken: refresh,
          timeMin: dayStart,
          timeMax: dayEnd,
        });

        const sites = siteEvents(existing).filter(
          (e) => !(e.start < siteEnd && bookingStart < e.end),
        );
        const prevSite = [...sites]
          .filter((e) => e.end <= bookingStart)
          .sort((a, b) => b.end.getTime() - a.end.getTime())[0];
        const nextSite = [...sites]
          .filter((e) => e.start >= siteEnd)
          .sort((a, b) => a.start.getTime() - b.start.getTime())[0];

        const nextBusy = existing
          .filter(
            (e) =>
              e.start >= siteEnd &&
              !(e.choseikunManaged && e.choseikunKind === "travel"),
          )
          .sort((a, b) => a.start.getTime() - b.start.getTime())[0];

        const prevBusy = existing
          .filter(
            (e) =>
              e.end <= bookingStart &&
              e.end.getTime() >= workdayStart.getTime() &&
              !(e.choseikunManaged && e.choseikunKind === "travel") &&
              e.kind !== "site",
          )
          .sort((a, b) => b.end.getTime() - a.end.getTime())[0];

        const anchorA = {
          at: prevSite?.end ?? (prevBusy?.end && prevBusy.end > workdayStart ? prevBusy.end : workdayStart),
          latLng: prevSite ? await geocodeSafe(prevSite.location!, office) : office,
          label: prevSite?.location ?? officeLabel,
          fromSite: Boolean(prevSite),
        };
        const dayEndWall = jstWallOnSameDay(bookingEnd, settings.workdayEndHour, 0);
        const anchorB = {
          at: nextSite?.start ?? dayEndWall,
          latLng: nextSite ? await geocodeSafe(nextSite.location!, office) : office,
          label: nextSite?.location ?? officeLabel,
          isOffice: !nextSite,
        };

        // 付け替え: 近傍の旧・調整くん移動を削除
        const gapStart = prevSite?.end ?? prevBusy?.end ?? dayStart;
        const gapEnd = nextSite?.start ?? nextBusy?.start ?? siteEnd;
        for (const ev of existing) {
          if (!(ev.choseikunManaged && ev.choseikunKind === "travel")) continue;
          if (!(ev.start < gapEnd && gapStart < ev.end)) continue;
          try {
            await deleteCalendarEvent(refresh, ev.id);
          } catch (e) {
            console.warn(`[calendar-sync] delete old travel ${ev.id}`, e);
          }
        }

        const travelInMin = await driveMinutesSafe(anchorA.latLng, customerLatLng);
        const travelOutMin = await driveMinutesSafe(customerLatLng, anchorB.latLng);

        // 作業前移動（カレンダーは Maps 分のみ）
        const travelInEnd = bookingStart;
        let travelInStart = new Date(travelInEnd.getTime() - travelInMin * 60_000);
        if (travelInStart < anchorA.at) travelInStart = new Date(anchorA.at);
        if (travelInStart < workdayStart) travelInStart = new Date(workdayStart);

        if (travelInEnd > travelInStart) {
          const id = await insertCalendarEvent(refresh, {
            summary: "移動（車）",
            location: "",
            description: [
              `${anchorA.label} → ${booking.address}`,
              "【ナビ（車）】",
              mapsDirUrl(anchorA.label, booking.address),
              `予約ID: ${booking.id}`,
              "",
              CHOSEIKUN_TRAVEL_MARK,
            ].join("\n"),
            startIso: toIso(travelInStart),
            endIso: toIso(travelInEnd),
            kind: "travel",
            bookingId: booking.id,
          });
          created.push(id);
        }

        // 現地（調査＋調査後バッファ）。ナビは移動側。見出しは担当全員の頭文字
        const siteId = await insertCalendarEvent(refresh, {
          summary: buildSiteEventTitle({
            initial: siteInitials,
            route: normalizeInquiryRoute(booking.inquiryRoute),
            customerName: booking.name,
          }),
          location: booking.address,
          description: [
            `お客様: ${booking.name}`,
            `電話: ${booking.phone}`,
            `メール: ${booking.email || "（未登録）"}`,
            `住所: ${booking.address}`,
            `駐車場: ${PARKING_LABEL[booking.parking] ?? booking.parking}`,
            `予約ID: ${booking.id}`,
            `現地枠: 調査${settings.surveyMinutes}分 + 調査後バッファ${postBuffer}分`,
            "",
            CHOSEIKUN_SITE_MARK,
          ].join("\n"),
          startIso: toIso(bookingStart),
          endIso: toIso(siteEnd),
          kind: "site",
          bookingId: booking.id,
        });
        created.push(siteId);

        // 作業後移動（現地ブロック終了から。Maps 分のみ。次予定より前で打ち切り）
        const travelOutStart = siteEnd;
        let travelOutEnd = new Date(travelOutStart.getTime() + travelOutMin * 60_000);
        const hardCap =
          nextBusy && (!nextSite || nextBusy.start <= nextSite.start)
            ? nextBusy.start
            : nextSite
              ? nextSite.start
              : null;
        if (hardCap && travelOutEnd > hardCap) travelOutEnd = new Date(hardCap);

        if (travelOutEnd > travelOutStart) {
          const id = await insertCalendarEvent(refresh, {
            summary: "移動（車）",
            location: "",
            description: [
              `${booking.address} → ${anchorB.label}`,
              anchorB.isOffice ? "（帰社）" : "",
              "【ナビ（車）】",
              mapsDirUrl(booking.address, anchorB.label),
              `予約ID: ${booking.id}`,
              "",
              CHOSEIKUN_TRAVEL_MARK,
            ]
              .filter(Boolean)
              .join("\n"),
            startIso: toIso(travelOutStart),
            endIso: toIso(travelOutEnd),
            kind: "travel",
            bookingId: booking.id,
          });
          created.push(id);
        }

        ids[workerId] = created;
      } catch (e) {
        console.error(`[calendar-sync] sync failed for ${workerId}`, e);
        if (created.length) ids[workerId] = created;
      }
    }),
  );

  return ids;
}

async function geocodeSafe(address: string, fallback: LatLng): Promise<LatLng> {
  if (!mapsConfigured() || !address.trim()) return fallback;
  try {
    return await geocodeAddress(address);
  } catch {
    return fallback;
  }
}

async function driveMinutesSafe(from: LatLng, to: LatLng): Promise<number> {
  if (!mapsConfigured()) {
    const { estimateDriveMinutes } = await import("../gap-search/travel");
    return estimateDriveMinutes(from, to);
  }
  try {
    return await fetchDriveMinutes(from, to);
  } catch {
    const { estimateDriveMinutes } = await import("../gap-search/travel");
    return estimateDriveMinutes(from, to);
  }
}

/** 既存の現地予定の見出しを、担当全員の頭文字に揃える */
export async function retitleBookingSiteEvents(booking: Booking): Promise<number> {
  if (APP_CONFIG.useMockProviders || !oauthConfigured()) return 0;
  const workers = await loadWorkers({ includeDeleted: true });
  const title = buildSiteEventTitle({
    initial: assignedTitleInitials(booking.workerIds, workers),
    route: normalizeInquiryRoute(booking.inquiryRoute),
    customerName: booking.name,
  });
  let updated = 0;
  const map = booking.calendarEventIds ?? {};
  await Promise.all(
    Object.entries(map).map(async ([workerId, raw]) => {
      const eventIds = normalizeEventIds(raw);
      const refresh = await getWorkerRefreshToken(workerId);
      if (!refresh) return;
      const dayStart = startOfJstDay(new Date(booking.start));
      const dayEnd = addJstDays(dayStart, 1);
      const managed = await listManagedCalendarEvents({
        refreshToken: refresh,
        timeMin: dayStart,
        timeMax: dayEnd,
      });
      for (const eventId of eventIds) {
        const hit = managed.find((m) => m.id === eventId);
        if (!hit || hit.choseikunKind === "travel" || hit.summary.includes("移動")) continue;
        if (hit.summary === title) continue;
        await patchCalendarEvent(refresh, eventId, { summary: title });
        updated += 1;
      }
    }),
  );
  return updated;
}

/**
 * キャンセル時:
 * - 現地: 【キャンセル】付与
 * - 移動: 削除
 */
export async function removeBookingFromCalendars(booking: Booking): Promise<void> {
  if (APP_CONFIG.useMockProviders || !oauthConfigured()) return;
  const map = booking.calendarEventIds ?? {};
  await Promise.all(
    Object.entries(map).map(async ([workerId, raw]) => {
      const eventIds = normalizeEventIds(raw);
      const refresh = await getWorkerRefreshToken(workerId);
      if (!refresh) {
        console.warn(`[calendar-sync] no refresh_token for ${workerId}, skip cancel clean`);
        return;
      }

      const dayStart = startOfJstDay(new Date(booking.start));
      const dayEnd = addJstDays(dayStart, 1);
      let managed: ManagedCalendarEvent[] = [];
      try {
        managed = await listManagedCalendarEvents({
          refreshToken: refresh,
          timeMin: dayStart,
          timeMax: dayEnd,
        });
      } catch (e) {
        console.warn(`[calendar-sync] list for cancel failed ${workerId}`, e);
      }

      for (const eventId of eventIds) {
        const hit = managed.find((m) => m.id === eventId);
        const isTravel =
          hit?.choseikunKind === "travel" || hit?.summary?.includes("移動") || false;
        try {
          if (isTravel) {
            await deleteCalendarEvent(refresh, eventId);
          } else {
            const title = hit?.summary || `現調 ${booking.name}様邸`;
            const nextTitle = title.startsWith("【キャンセル】")
              ? title
              : `【キャンセル】${title}`;
            await patchCalendarEvent(refresh, eventId, { summary: nextTitle });
          }
        } catch (e) {
          console.error(`[calendar-sync] cancel clean failed ${workerId}/${eventId}`, e);
        }
      }

      for (const ev of managed) {
        if (ev.choseikunKind !== "travel") continue;
        if (!ev.description.includes(booking.id)) continue;
        if (eventIds.includes(ev.id)) continue;
        try {
          await deleteCalendarEvent(refresh, ev.id);
        } catch (e) {
          console.warn(`[calendar-sync] orphan travel delete ${ev.id}`, e);
        }
      }
    }),
  );
}

export function normalizeEventIds(raw: string | string[] | undefined): string[] {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw.filter(Boolean);
  return raw ? [raw] : [];
}
