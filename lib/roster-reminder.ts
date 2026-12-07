// Roster reminder the student sends to the boss (pure). Groups approved
// requests dated in NEXT calendar month (Malaysia time) by boss and builds
// fixed-template WhatsApp messages — no ILMU, so dates are never wrong.

import { buildWaUrl } from "./whatsapp";
import { formatMyDate, mytCurrentMonth, monthRange } from "./boss-side";
import type { RequestLanguage } from "./request-schema";

export function nextMonthOf(month: string): string {
  const range = monthRange(month); // validates the format
  return range.endExclusive.slice(0, 7);
}

// Next calendar month as seen in Asia/Kuala_Lumpur.
export function mytNextMonth(): string {
  return nextMonthOf(mytCurrentMonth());
}

// True on the last 10 days of the month (the window when the boss is about
// to make next month's roster). "2026-12-31" and "2026-12-22" are in,
// "2026-12-21" is not.
export function isNearMonthEnd(todayIso: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(todayIso);
  if (!m) return false;
  const [, y, mon] = m;
  const daysInMonth = new Date(Date.UTC(Number(y), Number(mon), 0)).getUTCDate();
  return Number(m[3]) > daysInMonth - 10;
}

export interface ReminderRow {
  id: string;
  request_date: string;
  boss_name: string;
  boss_phone: string;
  language: RequestLanguage;
  token: string;
  created_at: string; // ISO; newest request wins for language + token
}

export interface RosterReminder {
  boss_name: string;
  month: string; // YYYY-MM
  dates: string[]; // sorted, unique, in the next month
  /** Stable across reloads; NOT the phone number. */
  key: string;
  message: string;
  wa_url: string;
}

// Stable short key derived from the phone via djb2, so it never leaks the
// number itself but stays the same across reloads for dismissal tracking.
export function bossKey(bossPhone: string): string {
  let h = 5381;
  for (let i = 0; i < bossPhone.length; i++) {
    h = ((h << 5) + h + bossPhone.charCodeAt(i)) >>> 0;
  }
  return `boss-${h.toString(36)}`;
}

function dateList(dates: string[]): string {
  return dates.map(formatMyDate).join(", ");
}

// Fixed templates — one per language. Every date and the summary link appear
// verbatim in all three.
export function reminderMessage(
  lang: RequestLanguage,
  bossName: string,
  dates: string[],
  summaryUrl: string,
): string {
  const list = dateList(dates);
  if (lang === "bm") {
    return (
      `Hai ${bossName}! Sebelum anda buat roster bulan depan, ini hari-hari cuti saya yang telah diluluskan: ${list}. ` +
      `Terima kasih! Harap boleh semak bila susun roster ya.\n\n` +
      `Hari cuti yang diluluskan: ${summaryUrl}`
    );
  }
  if (lang === "manglish") {
    return (
      `Hi ${bossName}! Before you do next month's roster ah, these are my approved off days: ${list}. ` +
      `Thanks boss! Please check when you plan the roster leh.\n\n` +
      `Everyone's approved days off: ${summaryUrl}`
    );
  }
  return (
    `Hi ${bossName}! Before you make next month's roster, these are my approved days off: ${list}. ` +
    `Thanks so much — please keep them in mind when planning.\n\n` +
    `All approved days off: ${summaryUrl}`
  );
}

// Group the student's approved next-month requests by boss and build one
// reminder per boss. `baseUrl` is the app origin (see lib/server-url).
export function buildRosterReminders(
  rows: ReminderRow[],
  month: string,
  baseUrl: string,
): RosterReminder[] {
  const byPhone = new Map<string, ReminderRow[]>();
  for (const row of rows) {
    const list = byPhone.get(row.boss_phone) ?? [];
    list.push(row);
    byPhone.set(row.boss_phone, list);
  }

  const out: RosterReminder[] = [];
  for (const [phone, list] of byPhone) {
    const sorted = [...list].sort((a, b) => a.created_at.localeCompare(b.created_at));
    const newest = sorted[sorted.length - 1];
    const dates = [...new Set(sorted.map((r) => r.request_date))].sort();
    const summaryUrl = `${baseUrl}/r/${encodeURIComponent(newest.token)}/summary?month=${month}`;
    const message = reminderMessage(newest.language, newest.boss_name, dates, summaryUrl);
    out.push({
      boss_name: newest.boss_name,
      month,
      dates,
      key: bossKey(phone),
      message,
      wa_url: buildWaUrl(phone, message),
    });
  }
  return out.sort((a, b) => a.boss_name.localeCompare(b.boss_name));
}
