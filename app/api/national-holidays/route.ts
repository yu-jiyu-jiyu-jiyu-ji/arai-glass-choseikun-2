import { NextResponse } from "next/server";
import { connection } from "next/server";
import { listNationalHolidayKeys } from "@/lib/holidays";

export async function GET() {
  await connection();
  return NextResponse.json({ keys: listNationalHolidayKeys(new Date(), 200) });
}
