import { z } from "zod";
import type { ParsedEvent } from "./ilmu";
import { addDaysIso, mytTodayIso } from "./dates";

// Handling of ILMU's reply, kept pure and unit-tested. ILMU's JSON shape
// varies between runs, so every reasonable layout is accepted and every row
// is validated with Zod. A row needs a kind and a title. A missing or
// unreadable day or time becomes "" so the person can fill it in: a shift is
// never dropped just because the photo left something out.

/* ------------------------------------------------------------------ */
/* Errors (mapped to friendly messages in pages/api/parse.ts)          */
/* ------------------------------------------------------------------ */

export class IlmuEmptyError extends Error {
  constructor() {
    super("We couldn't find any classes or shifts in this. Try a clearer or closer photo, or paste the text.");
  }
}

export class IlmuUnusableError extends Error {
  constructor() {
    super("ILMU couldn't read this properly. Please try again.");
  }
}

export class IlmuUnavailableError extends Error {
  constructor(technical?: string) {
    super("ILMU isn't available right now. Please try again in a moment.");
    if (technical) this.cause = technical;
  }
}

export class IlmuTooLongError extends Error {
  constructor() {
    super("This schedule is too long for one upload. Please upload it in parts.");
  }
}

export class ReplyNotJsonError extends Error {
  constructor(public readonly raw: string) {
    super("ILMU reply was not valid JSON");
  }
}

/* ------------------------------------------------------------------ */
/* Row validation                                                      */
/* ------------------------------------------------------------------ */

// Accepts "9:00", "09:00" and "09:00:00" — normalised to "09:00".
const timeSchema = z
  .string()
  .regex(/^\d{1,2}:\d{2}(:\d{2})?$/, "time must be H:MM, HH:MM or HH:MM:SS")
  .transform((t) => {
    const [h, rest] = t.split(":");
    const mm = rest.slice(0, 2);
    return `${h.padStart(2, "0")}:${mm}`;
  })
  .refine((t) => {
    const [h, m] = t.split(":").map(Number);
    return h >= 0 && h <= 23 && m >= 0 && m <= 59;
  }, "time must be a real time");

const dateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "date must be YYYY-MM-DD")
  .refine((d) => {
    const t = new Date(`${d}T00:00:00Z`);
    return !isNaN(t.getTime()) && t.toISOString().startsWith(d);
  }, "date must be a real date");

const eventRowSchema = z.object({
  kind: z
    .string()
    .transform((s) => s.trim().toLowerCase())
    .pipe(z.enum(["class", "shift"])),
  title: z.string().trim().min(1).max(200),
  location: z
    .string()
    .optional()
    .nullable()
    .transform((v) => (typeof v === "string" && v.trim().length > 0 ? v.trim() : undefined)),
  date: dateSchema.catch(""),
  weekday: z.unknown().optional(),
  start_time: timeSchema.catch(""),
  end_time: timeSchema.catch(""),
  repeats_weekly: z
    .unknown()
    .optional()
    .transform((v) => v === true),
});

// "Mon", "monday", "ISN", "Isnin"… by first three letters, 0 = Sunday.
const WEEKDAYS: Record<string, number> = {
  sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6,
  ahd: 0, aha: 0, isn: 1, sel: 2, rab: 3, kha: 4, jum: 5, sab: 6,
};

/** The nearest upcoming date (today counts) on this weekday, or "". */
export function nextDateOn(weekday: unknown, today = mytTodayIso()): string {
  const day = typeof weekday === "string" ? WEEKDAYS[weekday.trim().slice(0, 3).toLowerCase()] : undefined;
  if (day === undefined) return "";
  return addDaysIso(today, (day - new Date(`${today}T00:00:00Z`).getUTCDay() + 7) % 7);
}

/** Validate one row with Zod; null when the row is bad. */
export function normalizeEventRow(row: unknown): ParsedEvent | null {
  const parsed = eventRowSchema.safeParse(row);
  if (!parsed.success) return null;
  const e = parsed.data;
  // Our code works out the date for a bare weekday: ILMU gets it wrong at times.
  const fromWeekday = e.date ? "" : nextDateOn(e.weekday);
  return {
    kind: e.kind,
    title: e.title,
    ...(e.location ? { location: e.location } : {}),
    date: e.date || fromWeekday,
    ...(fromWeekday ? { weekday_only: true } : {}),
    start_time: e.start_time,
    end_time: e.end_time,
    ...(e.repeats_weekly ? { repeats_weekly: true } : {}),
  };
}

/* ------------------------------------------------------------------ */
/* Day-grouped rosters                                                 */
/* ------------------------------------------------------------------ */

// Parse one side of a roster time range into "HH:MM".
// Handles "1130AM", "730PM", "11:30AM", "7.30pm", "6PM", "1930", "9",
// and compact 3-4 digit forms like "1130", "730", "1930" (no separator).
// When a side has no AM/PM of its own but the other side does, the range's
// am/pm is inherited ("6-11PM" = 6PM–11PM) — but only when inheriting makes
// the range go forwards; "11-7PM" keeps the 24-hour start (11:00–19:00).
// With no am/pm at all, it is 24-hour.
function parseRosterSide(
  token: string,
  otherHasAmpm: boolean,
  otherAmpm: "AM" | "PM" | undefined,
): { time: string; hasAmpm: boolean; ampm: "AM" | "PM" | undefined } | null {
  const m = /^(\d{1,4})(?:[:.](\d{2}))?\s*(AM|PM)?$/i.exec(token.trim());
  if (!m) return null;
  const digits = m[1];
  let hh: number;
  let mm: string;
  if (m[2]) {
    // Separated form: "11:30", "7.30".
    hh = parseInt(digits, 10);
    mm = String(parseInt(m[2], 10)).padStart(2, "0");
  } else if (digits.length >= 3) {
    // Compact shorthand: "1130" = 11:30, "730" = 7:30, "1930" = 19:30.
    hh = parseInt(digits.slice(0, digits.length - 2), 10);
    mm = String(parseInt(digits.slice(-2), 10)).padStart(2, "0");
  } else {
    hh = parseInt(digits, 10);
    mm = "00";
  }
  const hasAmpm = !!m[3];
  const ampm = (m[3]?.toUpperCase() ?? (otherHasAmpm ? otherAmpm : undefined)) as "AM" | "PM" | undefined;
  if (isNaN(hh) || hh < 0 || hh > 23 || isNaN(parseInt(mm, 10)) || parseInt(mm, 10) > 59) return null;
  if (ampm === "PM" && hh < 12) hh += 12;
  if (ampm === "AM" && hh === 12) hh = 0;
  if (hh > 23) return null;
  return { time: String(hh).padStart(2, "0") + ":" + mm, hasAmpm, ampm };
}

const NOT_WORKING = /^\W*(OFF( DAY)?|REST( DAY)?|RD|AL|MC|LEAVE|CUTI|N\/A|NIL|X)?\W*$/;

export function flattenDayGroups(days: unknown[]): (ParsedEvent & { weekday?: unknown })[] {
  const out: (ParsedEvent & { weekday?: unknown })[] = [];
  for (const day of days as any[]) {
    const date = day?.date;
    if (!Array.isArray(day?.shifts)) continue;
    for (const s of day.shifts) {
      if (!s?.staff || !s?.time) continue; // null time = OFF cell
      const t = String(s.time).toUpperCase().replace(/\s+/g, " ");
      if (NOT_WORKING.test(t)) continue;
      const parts = t.split(/\s*[-–]\s*/);
      // Parse each side; if one side lacks AM/PM, inherit from the other.
      let start = parseRosterSide(parts[0], false, undefined);
      const end = parts.length === 2 ? parseRosterSide(parts[1], start?.hasAmpm ?? false, start?.ampm) : null;
      // Start inherited the range's am/pm only when that keeps the range
      // going forwards ("6-11PM" = 18:00, but "11-7PM" stays 11:00).
      if (start && end && !start.hasAmpm && end.hasAmpm) {
        const inherited = parseRosterSide(parts[0], true, end.ampm);
        if (inherited && inherited.time < end.time) start = inherited;
      }
      const staff = String(s.staff).toUpperCase();
      const notes = s.note ? ` (${s.note})` : "";
      out.push({
        kind: "shift",
        title: `${staff} — Shift${notes}`,
        ...(s.location ? { location: String(s.location) } : {}),
        date: date ? String(date) : "",
        ...(day.weekday ? { weekday: day.weekday } : {}),
        // Not readable = blank, for the person to fill in.
        start_time: start?.time ?? "",
        end_time: end?.time ?? "",
      });
    }
  }
  return out;
}

function looksLikeDayGroups(rows: unknown[]): boolean {
  return rows.length > 0 && rows.every((r: any) => r && typeof r === "object" && "date" in r && "shifts" in r);
}

/* ------------------------------------------------------------------ */
/* Reply shape handling                                                */
/* ------------------------------------------------------------------ */

// Keys that always hold an event list — even when empty, so {"events":[]}
// is a clear "no schedule" answer. Any OTHER top-level array also counts as
// an event list when at least one row is a valid event.
const KNOWN_LIST_KEYS = new Set(["events", "schedule", "shifts", "classes", "timetable", "data"]);
export type ReplyStatus =
  | "ok" // at least one valid row
  | "empty" // clearly an empty list — do NOT retry
  | "no-valid-rows" // rows exist but none valid — retry once
  | "unknown"; // layout we don't handle — retry once

export interface ReplyResult {
  status: ReplyStatus;
  events: ParsedEvent[];
  /** Raw row count before validation (for server-side logging). */
  rowCount: number;
}

// Pure: turn any ILMU reply into validated events + a status for the retry rule.
export function parseIlmuReply(reply: unknown): ReplyResult {
  // 1. Plain array — of events, or of day-grouped roster objects.
  if (Array.isArray(reply)) {
    return finishRows(looksLikeDayGroups(reply) ? flattenDayGroups(reply) : reply);
  }

  // 2. A single event object on its own.
  if (reply && typeof reply === "object" && normalizeEventRow(reply) !== null) {
    const ev = normalizeEventRow(reply) as ParsedEvent;
    return { status: "ok", events: [ev], rowCount: 1 };
  }

  if (reply && typeof reply === "object") {
    const obj = reply as Record<string, unknown>;

    // Event lists: any top-level array where at least one row is a valid
    // event (unknown keys like "roster" count too). Unrelated lists
    // ("notes": ["…"]) have no valid rows and are ignored — but the KNOWN
    // keys count as event lists even when empty, so {"events":[]} is a
    // clear empty answer. Several lists are joined.
    const rows: unknown[] = [];
    let sawEventList = false;
    for (const [key, v] of Object.entries(obj)) {
      if (!Array.isArray(v)) continue;
      if (looksLikeDayGroups(v)) {
        sawEventList = true;
        rows.push(...flattenDayGroups(v));
        continue;
      }
      const isEventList = KNOWN_LIST_KEYS.has(key) || v.some((r) => normalizeEventRow(r) !== null);
      if (isEventList) {
        sawEventList = true;
        rows.push(...v);
      }
    }

    if (sawEventList) return finishRows(rows);
  }

  return { status: "unknown", events: [], rowCount: 0 };
}

function finishRows(rows: unknown[]): ReplyResult {
  const events: ParsedEvent[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    const ev = normalizeEventRow(row);
    if (!ev) continue;
    // Several lists may repeat the same event — join without duplicates.
    const key = JSON.stringify(ev);
    if (seen.has(key)) continue;
    seen.add(key);
    events.push(ev);
  }
  if (rows.length === 0) return { status: "empty", events: [], rowCount: 0 };
  if (events.length === 0) return { status: "no-valid-rows", events: [], rowCount: rows.length };
  return { status: "ok", events, rowCount: rows.length };
}

/* ------------------------------------------------------------------ */
/* Retry rule                                                          */
/* ------------------------------------------------------------------ */

// Ask up to TWICE: retry once when the reply is not valid JSON, has an
// unknown layout, or has rows but none are valid. An empty list is a final
// answer — asked only once. A truncated reply (max_tokens) never retries.
export async function parseReplyWithRetry(
  ask: () => Promise<unknown>,
): Promise<ParsedEvent[]> {
  let lastStatus: ReplyStatus | null = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    let reply: unknown;
    try {
      reply = await ask();
    } catch (e) {
      if (e instanceof ReplyNotJsonError) {
        // Not valid JSON — retry once, then give up.
        continue;
      }
      // IlmuTooLongError and transport failures propagate untouched.
      throw e;
    }
    const result = parseIlmuReply(reply);
    // Server-side logging: shapes and counts only — never names or the schedule.
    console.log(
      `[ilmu] reply status=${result.status} rows=${result.rowCount} valid=${result.events.length}`,
    );
    if (result.status === "ok") return result.events;
    if (result.status === "empty") throw new IlmuEmptyError();
    lastStatus = result.status;
  }
  if (lastStatus === "no-valid-rows" || lastStatus === "unknown") {
    throw new IlmuUnusableError();
  }
  throw new IlmuUnusableError();
}
