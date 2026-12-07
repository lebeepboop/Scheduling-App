// "Boss forgot" reminder message (pure). Fixed templates in en / bm /
// manglish used when ILMU can't be reached, shared by the remind API route.

import { formatMyDate } from "./boss-side";
import { formatRange } from "./dates";
import type { RequestLanguage } from "./request-schema";

// The MYT calendar date of a UTC timestamp: "2026-12-11T17:30:00Z" is
// already 12 Dec in Malaysia, so the approval date must roll forward.
export function mytDateOfTimestamp(ts: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kuala_Lumpur",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(ts));
}

// The approval shown as a date only (no clock time), in Malaysia time.
export function formatApprovalDate(respondedAt: string): string {
  return formatMyDate(mytDateOfTimestamp(respondedAt));
}

// Label above the /r/<token> link. The request is already approved, so it
// points at the record of the approval, not a response prompt.
export function approvalLinkLabel(lang: RequestLanguage): string {
  if (lang === "bm") return "Rekod kelulusan:";
  if (lang === "manglish") return "Your approval here ya:";
  return "Your approval is here:";
}

// Fixed fallback when ILMU fails. The shift date appears exactly once and
// times are short ranges ("6pm–11pm") — seconds from Postgres are dropped.
export function fallbackMessage(
  lang: RequestLanguage,
  bossName: string,
  date: string,
  approvedAt: string,
  startTime: string,
  endTime: string,
): string {
  const d = formatMyDate(date);
  const a = formatApprovalDate(approvedAt);
  const t = formatRange(startTime, endTime);
  if (lang === "bm") {
    return `Hai ${bossName}! Baru saya perasan saya ada shift pada ${d}, ${t}, tetapi hari tersebut telah diluluskan sebagai cuti saya (diluluskan pada ${a}). Boleh semak roster ya? Terima kasih!`;
  }
  if (lang === "manglish") {
    return `Hi ${bossName}! I noticed I'm rostered on ${d}, ${t}, but that day was already approved as my off day (approved on ${a}). Can you check the roster? Thanks boss!`;
  }
  return `Hi ${bossName}! I noticed I'm rostered on ${d}, ${t}, but that day was already approved as my day off (approved on ${a}). Could you please check the roster? Thank you!`;
}
