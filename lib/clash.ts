import type { Event } from "./types";

// Pure clash detection: a "class" overlapping a "shift".
// Times are "HH:MM" strings, so plain string comparison is correct.
// Touching ranges (one ends exactly when the other starts) are NOT clashes.
// Overnight events (end <= start, e.g. a 22:00–02:00 shift) are treated as
// ending at that time on the NEXT day.

export interface Clash {
  classEvent: Event;
  shiftEvent: Event;
}

function dayNumber(iso: string): number {
  // Continuous day count — YYYYMMDD-as-integer isn't monotonic-continuous
  // across month boundaries (20261130 → 20261201 jumps by 71).
  const [y, m, d] = iso.split("-").map(Number);
  return Date.UTC(y, m - 1, d) / 86_400_000;
}

// Absolute minutes since day 0, with overnight events rolling to the next day.
interface TimeRange {
  date: string;
  start_time: string;
  end_time: string;
}

function absoluteMinutes(event: TimeRange): { start: number; end: number } {
  const [sh, sm] = event.start_time.split(":").map(Number);
  const [eh, em] = event.end_time.split(":").map(Number);
  const day = dayNumber(event.date) * 1440;
  const start = day + sh * 60 + sm;
  let end = day + eh * 60 + em;
  if (end < start) end += 1440; // overnight: end the next day
  return { start, end };
}

export function overlaps(
  aStart: string,
  aEnd: string,
  bStart: string,
  bEnd: string,
): boolean {
  return aStart < bEnd && bStart < aEnd;
}

// Cross-date overlap test on absolute minutes (handles overnight rollovers).
function intervalsOverlap(a: TimeRange, b: TimeRange): boolean {
  const x = absoluteMinutes(a);
  const y = absoluteMinutes(b);
  return x.start < y.end && y.start < x.end;
}

// Public form of the overlap test for other modules (cover suggestions):
// overlapping ranges on any dates, overnight shifts roll to the next day,
// touching ranges (one ends exactly when the other starts) do NOT overlap.
export function shiftRangesOverlap(a: TimeRange, b: TimeRange): boolean {
  return intervalsOverlap(a, b);
}

export function findClashes(events: Event[]): Clash[] {
  const classes = events.filter((e) => e.kind === "class");
  const shifts = events.filter((e) => e.kind === "shift");
  const clashes: Clash[] = [];
  for (const c of classes) {
    for (const s of shifts) {
      if (intervalsOverlap(c, s)) clashes.push({ classEvent: c, shiftEvent: s });
    }
  }
  return clashes;
}
