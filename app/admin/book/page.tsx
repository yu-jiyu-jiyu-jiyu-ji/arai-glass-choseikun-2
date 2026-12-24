import { redirect } from "next/navigation";

/** 旧「予約調整（社内）」は電話受付に統合済み */
export default function AdminBookPage() {
  redirect("/internal/booking");
}
