import { addDaysIso } from "./dates";
import type { ParsedEvent } from "./ilmu";

// Weekly-timetable expansion (Module 1 review → save). A repeating class
// becomes one normal event per week, 7 days apart, counting the first week.
// Non-repeating events (and shifts, which never repeat) pass through as one.
// Helper fields such as _keep and repeats_weekly never reach the output.

export const DEFAULT_REPEAT_WEEKS = 14;
export const MAX_REPEAT_WEEKS = 20;

// Parse the "Number of weeks" input. Returns null when it is not a whole
// number between 1 and MAX_REPEAT_WEEKS, so callers can block saving.
export function parseRepeatWeeks(input: string | number | null | undefined): number | null {
  const n = typeof input === "number" ? input : Number(String(input ?? "").trim());
  if (!Number.isInteger(n) || n < 1 || n > MAX_REPEAT_WEEKS) return null;
  return n;
}

// Expand the ticked events for saving. `weeks` only applies to events where
// kind === "class" && repeats_weekly === true (non-boolean = false).
export function expandRepeats<T extends ParsedEvent>(events: T[], weeks: number): ParsedEvent[] {
  const out: ParsedEvent[] = [];
  for (const e of events) {
    const repeats = e.kind === "class" && e.repeats_weekly === true;
    const count = repeats ? Math.max(1, Math.min(Math.trunc(weeks), MAX_REPEAT_WEEKS)) : 1;
    for (let i = 0; i < count; i++) {
      out.push({
        kind: e.kind,
        title: e.title,
        ...(e.location ? { location: e.location } : {}),
        date: addDaysIso(e.date, i * 7),
        start_time: e.start_time,
        end_time: e.end_time,
      });
    }
  }
  return out;
}
