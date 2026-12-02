import type { Event } from "./types";

// Pure clash detection: a "class" overlapping a "shift" on the same date.
// Times are "HH:MM" strings, so plain string comparison is correct.
// Touching ranges (one ends exactly when the other starts) are NOT clashes.

export interface Clash {
  classEvent: Event;
  shiftEvent: Event;
}

export function overlaps(
  aStart: string,
  aEnd: string,
  bStart: string,
  bEnd: string,
): boolean {
  return aStart < bEnd && bStart < aEnd;
}

export function findClashes(events: Event[]): Clash[] {
  const classes = events.filter((e) => e.kind === "class");
  const shifts = events.filter((e) => e.kind === "shift");
  const clashes: Clash[] = [];
  for (const c of classes) {
    for (const s of shifts) {
      if (
        c.date === s.date &&
        overlaps(c.start_time, c.end_time, s.start_time, s.end_time)
      ) {
        clashes.push({ classEvent: c, shiftEvent: s });
      }
    }
  }
  return clashes;
}
