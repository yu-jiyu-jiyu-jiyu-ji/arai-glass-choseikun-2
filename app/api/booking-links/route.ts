import { NextResponse } from "next/server";
import { createBookingLink, loadBookingLinks } from "@/lib/store";

export async function GET() {
  try {
    const links = await loadBookingLinks();
    return NextResponse.json({ links });
  } catch (e) {
    console.error("[api/booking-links GET]", e);
    return NextResponse.json({ error: "URL一覧の取得に失敗しました" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as {
      workerIds?: string[];
      note?: string;
      assignmentMode?: "single" | "pair";
      inquiryRoute?: "direct" | "referral" | "btob";
      customerPreset?: {
        name?: string;
        phone?: string;
        email?: string;
        address?: string;
      };
      displayFrom?: string;
      displayTo?: string;
      workdays?: Record<string, boolean>;
    };
    const link = await createBookingLink({
      workerIds: Array.isArray(body.workerIds) ? body.workerIds : [],
      note: body.note,
      assignmentMode: body.assignmentMode,
      inquiryRoute: body.inquiryRoute,
      customerPreset: body.customerPreset,
      displayFrom: body.displayFrom,
      displayTo: body.displayTo,
      workdays: body.workdays,
    });
    return NextResponse.json({ link }, { status: 201 });
  } catch (e) {
    const message = e instanceof Error ? e.message : "URLの発行に失敗しました";
    console.error("[api/booking-links POST]", e);
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
