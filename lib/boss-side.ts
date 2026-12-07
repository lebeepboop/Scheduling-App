// Module 4 (boss side) pure logic: month-range math, name formatting, and
// grouping for the monthly summary. Kept out of the API routes so it is
// unit-testable like lib/requests.ts and lib/dates.ts.

import type { SupabaseClient } from "@supabase/supabase-js";
import { bossDecisionSchema } from "./request-schema";

export const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

// Generic display name when we can't resolve a student's name.
export const FALLBACK_NAME = "A student";

// "2026-12-13" -> "Sun, 13 Dec 2026" (Malaysian wall-clock date; the date
// column is already MYT, so just format it — no timezone conversion).
export function formatMyDate(iso: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const d = new Date(`${iso}T00:00:00Z`);
  return new Intl.DateTimeFormat("en-MY", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(d);
}

// "2027-01" -> "January 2027". Anything that isn't a valid YYYY-MM month is
// returned unchanged (e.g. garbage passes straight through).
export function formatMonth(month: string): string {
  const m = MONTH_RE.exec(month);
  if (!m) return month;
  return new Intl.DateTimeFormat("en-MY", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${month}-01T00:00:00Z`));
}

// Decided timestamp (ISO, UTC) -> "Sun, 13 Dec 2026, 3:10 PM" in MYT.
export function formatMyDateTime(ts: string): string {
  const d = new Date(ts);
  if (isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("en-MY", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
    timeZone: "Asia/Kuala_Lumpur",
  }).format(d);
}

// "2026-12" -> { start: "2026-12-01", endExclusive: "2027-01-01" }.
// Dates are plain wall-clock `date` columns, so string math is safe here.
// The timezone only matters when picking the *current* month (mytCurrentMonth).
export function monthRange(month: string): { start: string; endExclusive: string } {
  const m = MONTH_RE.exec(month);
  if (!m) throw new Error("month must be YYYY-MM");
  const year = Number(month.slice(0, 4));
  const mon = Number(month.slice(5, 7));
  const nextYear = mon === 12 ? year + 1 : year;
  const nextMon = mon === 12 ? 1 : mon + 1;
  return {
    start: `${month}-01`,
    endExclusive: `${nextYear}-${String(nextMon).padStart(2, "0")}-01`,
  };
}

// Current YYYY-MM as seen in Asia/Kuala_Lumpur (e.g. 1am MYT on the 1st is
// still the previous month in UTC).
export function mytCurrentMonth(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kuala_Lumpur",
    year: "numeric",
    month: "2-digit",
  }).format(new Date());
}

// "Aina binti Rahman" -> "Aina"; strips emails down sensibly too.
export function firstNameOf(name: string | null | undefined): string {
  if (!name) return FALLBACK_NAME;
  const first = name.trim().split(/\s+/)[0];
  if (first.length === 0) return FALLBACK_NAME;
  return first.charAt(0).toUpperCase() + first.slice(1);
}

// Extract a display name from an auth user (admin API result shape).
// A saved display_name ("Nur Aina", "Wei Ling") is returned IN FULL and must
// never be cut to the first word. Users without one keep the old behaviour:
// full_name/name/email are shortened to the first word.
export function nameOfAuthUser(user: { user_metadata?: Record<string, unknown>; email?: string } | null): string {
  if (!user) return FALLBACK_NAME;
  const meta = user.user_metadata ?? {};
  const display = typeof meta.display_name === "string" ? meta.display_name.trim() : "";
  if (display) return display;
  const name =
    (typeof meta.full_name === "string" && meta.full_name) ||
    (typeof meta.name === "string" && meta.name) ||
    undefined;
  if (name) return firstNameOf(name);
  if (user.email) return firstNameOf(user.email.split("@")[0]);
  return FALLBACK_NAME;
}

export interface SummaryRowLike {
  request_date: string;
  user_id: string | null;
  display_name?: string | null;
}

// Group approved rows by date, names first-name-only, sorted by date.
// `namesById` maps user_id -> display name (resolved by the caller, since
// auth admin lookups must happen in the API route). A row's display_name is
// used VERBATIM (callers who append cover text — "Aina (Carmen covering)" —
// must shorten the student's name themselves first); names from namesById
// are shortened here as before.
export function groupApprovedByDate(
  rows: SummaryRowLike[],
  namesById: Map<string, string>,
): { date: string; names: string[] }[] {
  const byDate = new Map<string, string[]>();
  for (const row of rows) {
    let name: string;
    if (row.display_name) {
      name = row.display_name;
    } else {
      const resolved = namesById.get(row.user_id ?? "") ?? FALLBACK_NAME;
      name = resolved === FALLBACK_NAME ? FALLBACK_NAME : firstNameOf(resolved);
    }
    const list = byDate.get(row.request_date) ?? [];
    list.push(name);
    byDate.set(row.request_date, list);
  }
  return Array.from(byDate.entries())
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([date, names]) => ({ date, names }));
}

// ------------------------------------------------------------------
// Shared decision logic for BOTH boss routes (/r/<token> with service
// role, and POST /api/boss/requests after the owner check): a decision is
// possible only while pending, and a lost race (another response won)
// returns no row, which callers report as an idempotent 409.
// ------------------------------------------------------------------
export async function applyDecision(
  db: SupabaseClient,
  requestId: string,
  decision: "approved" | "rejected",
  note?: string,
): Promise<{ id: string; status: string; boss_note: string | null; responded_at: string } | null> {
  const parsed = bossDecisionSchema.safeParse({ decision, note: note || undefined });
  if (!parsed.success) {
    throw new Error(parsed.error.issues[0]?.message ?? "Invalid decision");
  }
  const { data, error } = await db
    .from("requests")
    .update({
      status: parsed.data.decision,
      boss_note: parsed.data.note ?? null,
      responded_at: new Date().toISOString(),
    })
    .eq("id", requestId)
    .eq("status", "pending")
    .select("id,status,boss_note,responded_at")
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data ?? null;
}
