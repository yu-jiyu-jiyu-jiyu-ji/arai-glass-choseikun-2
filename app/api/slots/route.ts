import { NextResponse } from "next/server";
import { APP_CONFIG } from "@/lib/config";
import { listWorkHourLabels, runGapSearch, toPublicResponse } from "@/lib/gap-search/engine";
import { hasDetailedAddress } from "@/lib/providers/mock";
import {
  createDriveFetcher,
  loadEventsByWorker,
  resolveCustomerLatLng,
} from "@/lib/providers/live";
import { loadSettings } from "@/lib/settings";
import {
  constraintsFromLink,
  resolveLinkSearchWindow,
  type LinkSearchConstraints,
} from "@/lib/link-window";
import { getBookingLinkByToken, loadWorkers } from "@/lib/store";
import type { SearchSlotsRequest, SearchSlotsResponse } from "@/lib/types";

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as SearchSlotsRequest;
    const address = body.address?.trim() ?? "";
    const settings = await loadSettings();
    const allWorkers = await loadWorkers();

    if (!address) {
      return NextResponse.json({ error: "ご住所は必須です" }, { status: 400 });
    }
    if (!hasDetailedAddress(address)) {
      return NextResponse.json(
        { error: "ご住所は丁目・番地・号までご入力ください（例: 東京都杉並区阿佐ヶ谷北3-43-12）" },
        { status: 400 },
      );
    }

    let poolIds = body.workerIds;
    let requireTwoWorkers: boolean | undefined =
      typeof body.requireTwoWorkers === "boolean" ? body.requireTwoWorkers : undefined;
    let constraints: LinkSearchConstraints = {};
    if (body.linkToken) {
      const link = await getBookingLinkByToken(body.linkToken);
      if (!link) {
        return NextResponse.json({ error: "ご案内URLが無効です" }, { status: 404 });
      }
      poolIds = link.workerIds;
      constraints = constraintsFromLink(link);
      if (requireTwoWorkers === undefined) {
        requireTwoWorkers = (link.assignmentMode ?? "pair") === "pair";
      }
    }

    const searchWindow = resolveLinkSearchWindow({
      maxSearchDays: settings.maxSearchDays,
      ...constraints,
    });

    let workers = (
      poolIds?.length
        ? allWorkers.filter((w) => poolIds!.includes(w.id) && w.active)
        : allWorkers.filter((w) => w.active)
    ).sort((a, b) => Number(b.surveyMain) - Number(a.surveyMain));

    // 本番プロバイダ時は OAuth 済みのみ候補に使う（未連携は空き検索できない）
    if (!APP_CONFIG.useMockProviders) {
      workers = workers.filter((w) => w.oauthLinked);
    }

    if (workers.length === 0) {
      return NextResponse.json(
        {
          error: APP_CONFIG.useMockProviders
            ? "候補となる職人がいません"
            : "OAuth 連携済みの職人がいません。管理画面でカレンダー連携してください。",
        },
        { status: 400 },
      );
    }

    const customerLatLng = await resolveCustomerLatLng(address);
    const eventsByWorker = await loadEventsByWorker(
      workers,
      searchWindow.fromDate,
      Math.max(searchWindow.searchDays, 1),
    );

    const needTwo = requireTwoWorkers ?? settings.requireTwoWorkers;
    const calendarOk = workers.filter((w) => eventsByWorker.has(w.id));
    const CALENDAR_FETCH_ERROR =
      "カレンダーの取得に失敗しました。「再検索」ボタンを押して再取得してください。";

    // 0人成功、またはペアなのに1人しか取れない → 同じ案内
    if (calendarOk.length === 0 || (needTwo && calendarOk.length < 2)) {
      return NextResponse.json({ error: CALENDAR_FETCH_ERROR }, { status: 400 });
    }

    // カレンダー取得できた職人だけ使う（失敗＝全日空きの誤判定を防ぐ）
    workers = calendarOk;

    const eventsCountByWorker: Record<string, number> = {};
    for (const w of workers) {
      eventsCountByWorker[w.id] = eventsByWorker.get(w.id)?.length ?? 0;
    }

    const { candidates, daysScanned } = await runGapSearch({
      customerLatLng,
      workers,
      eventsByWorker,
      fromDate: searchWindow.fromDate,
      settings,
      searchDays: searchWindow.searchDays,
      constraints,
      requireTwoWorkers,
      driveFetcher: createDriveFetcher(),
    });

    const result = toPublicResponse(
      candidates,
      daysScanned,
      workers.length,
      settings.recommendedCount,
      {
        fromDate: searchWindow.fromDate,
        settings,
        constraints,
        // TimeRex: 探索期間の就業日を必ず並べる（空き0の日も含む）
        calendarDays: searchWindow.searchDays,
      },
    );

    const response: SearchSlotsResponse = {
      recommended: result.recommended,
      days: result.days,
      meta: {
        mode: APP_CONFIG.useMockProviders ? "mock" : "live",
        searchedDays: result.searchedDays,
        workersConsidered: result.workersConsidered,
        eventsCountByWorker,
        workHours: listWorkHourLabels(settings),
      },
    };

    return NextResponse.json(response);
  } catch (e) {
    console.error("[api/slots]", e);
    const message = e instanceof Error ? e.message : "候補の検索に失敗しました";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
