import { NextResponse } from "next/server";
import { retitleBookingSiteEvents } from "@/lib/providers/calendar-sync";
import { loadBookings } from "@/lib/store";

/** 既存の現地予定見出しを、担当全員の頭文字に揃える */
export async function POST(_req: Request, ctx: RouteContext<"/api/bookings/[id]/retitle">) {
  try {
    const { id } = await ctx.params;
    const booking = (await loadBookings()).find((b) => b.id === id);
    if (!booking) {
      return NextResponse.json({ error: "予約が見つかりません" }, { status: 404 });
    }
    if (booking.status !== "confirmed") {
      return NextResponse.json({ error: "確定済みの予約のみ更新できます" }, { status: 400 });
    }
    const updated = await retitleBookingSiteEvents(booking);
    return NextResponse.json({ ok: true, bookingId: booking.id, updated });
  } catch (e) {
    const message = e instanceof Error ? e.message : "見出しの更新に失敗しました";
    console.error("[api/bookings retitle]", e);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
