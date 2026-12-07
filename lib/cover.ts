// Cover feature pure logic (Module 3 extension): suggesting coworkers from
// the student's imported roster, cover-link expiry, cover/request matching,
// the coworker-save list from the review page, WhatsApp message templates
// and the boss-summary display name.

import { addDaysIso } from "./dates";
import { shiftRangesOverlap } from "./clash";
import { coworkerShiftSchema, type CoworkerShift } from "./cover-schema";import type { StaffDraft } from "./staff-ticks";
import type { RequestLanguage } from "./request-schema";

/* ------------------------------------------------------------------ */
/* Suggestions                                                         */
/* ------------------------------------------------------------------ */

export interface RosterRow {
  staff_name: string;
  date: string; // YYYY-MM-DD
  start_time: string;
  end_time: string;
}

export interface CoverSuggestion {
  name: string;
  /** Wording for the UI — never "free" or "available". */
  note: string;
}

export const NO_ROSTER_NOTE = "We don't have a roster for this day, so check with them";
export const NOT_ON_ROSTER_NOTE = "Not on the roster at that time";
const WINDOW_DAYS = 31;

// Suggest coworkers to cover a shift. Candidates are names appearing in the
// student's roster within WINDOW_DAYS either side of the shift date. Anyone
// whose own shift overlaps the one to be covered is removed (overnight
// shifts and the day before/after count; touching times don't). Order:
// people with no shift that day, then people working at another time, then
// by name. If the roster has no rows at all for that date, the note says so.
export function coverSuggestions(
  rows: RosterRow[],
  shift: { date: string; start_time: string; end_time: string },
): CoverSuggestion[] {
  const windowStart = addDaysIso(shift.date, -WINDOW_DAYS);
  const windowEnd = addDaysIso(shift.date, WINDOW_DAYS);
  const inWindow = rows.filter((r) => r.date >= windowStart && r.date <= windowEnd);

  const dayRows = inWindow.filter((r) => r.date === shift.date);
  const hasRosterThatDay = dayRows.length > 0;

  const byName = new Map<string, RosterRow[]>();
  for (const r of inWindow) {
    const list = byName.get(r.staff_name) ?? [];
    list.push(r);
    byName.set(r.staff_name, list);
  }

  const out: Array<{ name: string; note: string; worksThatDay: boolean }> = [];
  for (const [name, theirRows] of byName) {
    // Overlapping with the shift to be covered (any date, overnight aware).
    const overlaps = theirRows.some((r) => shiftRangesOverlap(r, shift));
    if (overlaps) continue;
    const worksThatDay = theirRows.some((r) => r.date === shift.date);
    out.push({
      name,
      note: hasRosterThatDay ? NOT_ON_ROSTER_NOTE : NO_ROSTER_NOTE,
      worksThatDay,
    });
  }

  return out
    .sort(
      (a, b) =>
        Number(a.worksThatDay) - Number(b.worksThatDay) || a.name.localeCompare(b.name),
    )
    .map(({ name, note }) => ({ name, note }));
}

/* ------------------------------------------------------------------ */
/* Coworker shifts saved from the review page                          */
/* ------------------------------------------------------------------ */

// Everyone except the picked student, nameless shifts, and ANY shift the
// student ticked for themselves (_keep true) — ticked rows become the
// student's own events. Other people's unticked rows are saved for
// suggestions either way.
export function coworkerShiftsToSave(events: StaffDraft[], myName: string | null): CoworkerShift[] {
  if (!myName) return [];
  return events
    .filter((e) => e.kind === "shift" && !e._keep && e._staff !== null && e._staff !== myName)
    .map((e) => ({
      staff_name: e._staff as string,
      date: e.date,
      start_time: e.start_time,
      end_time: e.end_time,
      ...(e.location ? { location: e.location } : {}),
    }));
}

// Review coworker rows one by one: skip bad ones (never throw), keep at most
// the first MAX_COWORKERS good ones. Used by the parse save mode so invalid
// coworker data can never block the student's own events.
export const MAX_COWORKERS = 1000;

export function sanitizeCoworkers(rows: unknown[]): CoworkerShift[] {
  const out: CoworkerShift[] = [];
  for (const row of rows) {
    if (out.length >= MAX_COWORKERS) break;
    const parsed = coworkerShiftSchema.safeParse(row);
    if (parsed.success) out.push(parsed.data);
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Linked request selection                                            */
/* ------------------------------------------------------------------ */

// When several off-day requests link to the same cover, pick the one whose
// status decides what the coworker sees: approved wins, then pending, then
// rejected. Returns null when there are no linked requests.
export function pickLinkedRequestStatus(statuses: (string | null | undefined)[]): "approved" | "pending" | "rejected" | null {
  const set = new Set(statuses.filter((s): s is string => !!s));
  if (set.has("approved")) return "approved";
  if (set.has("pending")) return "pending";
  if (set.has("rejected")) return "rejected";
  return null;
}

/* ------------------------------------------------------------------ */
/* Link expiry + cover/request matching                                */
/* ------------------------------------------------------------------ */

// A cover link expires once the shift date has passed.
export function coverLinkExpired(shift_date: string, todayIso: string): boolean {
  return shift_date < todayIso;
}

export interface CoverLike {
  user_id: string;
  shift_date: string;
  status: string;
}

export interface RequestLikeForCover {
  user_id: string | null;
  shift_event_id: string | null;
  request_date: string;
}

// A cover is valid for a request only when the same student owns both rows,
// the dates match, the cover is accepted, and (when provided) the request
// points at the same shift event. Never trust cover_id alone.
export function coverValidForRequest(
  cover: CoverLike,
  request: RequestLikeForCover,
): boolean {
  return (
    cover.status === "accepted" &&
    cover.user_id === request.user_id &&
    cover.shift_date === request.request_date
  );
}

/** The return_* columns of cover_requests, set only for a swap. */
export interface ReturnColumns {
  return_date?: string | null;
  return_start_time?: string | null;
  return_end_time?: string | null;
  return_location?: string | null;
}

export interface SwapShift {
  date: string;
  start_time: string;
  end_time: string;
  location: string | null;
}

/** The coworker's shift the student takes in return, or null (cover only). */
export function swapOf(c: ReturnColumns): SwapShift | null {
  if (!c.return_date || !c.return_start_time || !c.return_end_time) return null;
  return {
    date: c.return_date,
    start_time: c.return_start_time,
    end_time: c.return_end_time,
    location: c.return_location ?? null,
  };
}

/* ------------------------------------------------------------------ */
/* Message templates                                                   */
/* ------------------------------------------------------------------ */

// Student → coworker: ask them to cover. Dates/times are plain wall-clock
// strings already formatted by the caller (via formatMyDate / formatRange).
export function coverMessage(
  lang: RequestLanguage,
  coworkerName: string,
  dateFormatted: string,
  timeRange: string,
  location: string | null | undefined,
  /** The coworker's shift the student offers to take, already formatted. */
  swap?: { dateFormatted: string; timeRange: string } | null,
): string {
  const at = location ? ` at ${location}` : "";
  if (swap) {
    const theirs = `${swap.dateFormatted}, ${swap.timeRange}`;
    if (lang === "bm") {
      return `Hai ${coworkerName}! Boleh tukar shift? Awak ambil shift saya pada ${dateFormatted}, ${timeRange}${at}, dan saya ambil shift awak pada ${theirs}. Sila buka pautan di bawah untuk bagitahu saya ya. Terima kasih!`;
    }
    if (lang === "manglish") {
      return `Hi ${coworkerName}! Can swap shift? You take mine on ${dateFormatted}, ${timeRange}${at}, I take yours on ${theirs}. Tap the link below to let me know ya. Thanks!`;
    }
    return `Hi ${coworkerName}! Could we swap shifts? You'd take mine on ${dateFormatted}, ${timeRange}${at}, and I'd take yours on ${theirs}. Tap the link below to let me know. Thanks so much!`;
  }
  if (lang === "bm") {
    return `Hai ${coworkerName}! Boleh cover shift saya pada ${dateFormatted}, ${timeRange}${at}? Saya tak boleh hadir hari tu. Sila buka pautan di bawah untuk bagitahu saya ya. Terima kasih!`;
  }
  if (lang === "manglish") {
    return `Hi ${coworkerName}! Can you cover my shift on ${dateFormatted}, ${timeRange}${at}? I can't make it that day. Tap the link below to let me know ya. Thanks!`;
  }
  return `Hi ${coworkerName}! Could you cover my shift on ${dateFormatted}, ${timeRange}${at}? I can't make it that day. Tap the link below to let me know. Thanks so much!`;
}

// Student → coworker after the boss approves the off-day request.
export function coverConfirmedMessage(
  lang: RequestLanguage,
  coworkerName: string,
  dateFormatted: string,
  timeRange: string,
  swap?: { dateFormatted: string; timeRange: string } | null,
): string {
  if (swap) {
    const theirs = `${swap.dateFormatted}, ${swap.timeRange}`;
    if (lang === "bm") {
      return `Hai ${coworkerName}! Boss dah luluskan pertukaran shift kita: awak kerja ${dateFormatted}, ${timeRange}, dan saya kerja ${theirs}. Terima kasih banyak!`;
    }
    if (lang === "manglish") {
      return `Hi ${coworkerName}! Boss approved our swap: you work ${dateFormatted}, ${timeRange}, I work ${theirs}. Thanks a lot!`;
    }
    return `Hi ${coworkerName}! The boss approved our swap: you work ${dateFormatted}, ${timeRange}, and I work ${theirs}. Thanks so much!`;
  }
  if (lang === "bm") {
    return `Hai ${coworkerName}! Boss dah luluskan — anda diluluskan untuk cover shift saya pada ${dateFormatted}, ${timeRange}. Terima kasih banyak!`;
  }
  if (lang === "manglish") {
    return `Hi ${coworkerName}! Boss approved it — confirmed you're covering my shift on ${dateFormatted}, ${timeRange}. Thanks a lot!`;
  }
  return `Hi ${coworkerName}! The boss approved it — you're confirmed to cover my shift on ${dateFormatted}, ${timeRange}. Thanks so much!`;
}

/* ------------------------------------------------------------------ */
/* Boss summary display name                                           */
/* ------------------------------------------------------------------ */

// "Aina (Carmen covering)" — only when there actually is a valid cover name.
export function summaryNameOf(displayName: string, coverName: string | null | undefined): string {
  return coverName ? `${displayName} (${coverName} covering)` : displayName;
}
