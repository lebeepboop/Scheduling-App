// Month calendar dates (pure). Months are "YYYY-MM", days "YYYY-MM-DD", weeks
// start on Monday. Everything is worked out in UTC, so the device's timezone
// never moves a day.

import { addDaysIso } from "./dates";

export const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export const monthOf = (iso: string) => iso.slice(0, 7);

export function addMonths(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
}

/** 0 = Monday … 6 = Sunday. */
export function weekdayIndex(iso: string): number {
  return (new Date(`${iso}T00:00:00Z`).getUTCDay() + 6) % 7;
}

/** Whole weeks covering the month, including days of the months next to it. */
export function monthWeeks(month: string): string[][] {
  const first = `${month}-01`;
  const last = addDaysIso(`${addMonths(month, 1)}-01`, -1);
  const weeks: string[][] = [];
  for (let day = addDaysIso(first, -weekdayIndex(first)); day <= last; day = addDaysIso(day, 7)) {
    weeks.push(WEEKDAYS.map((_, i) => addDaysIso(day, i)));
  }
  return weeks;
}

/** "Tuesday, 8 December" */
export function formatDayLong(iso: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  }).format(new Date(`${iso}T00:00:00Z`));
}

const KEY_STEPS: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };

/** The day an arrow key moves to, or null for any other key. */
export function dayForKey(iso: string, key: string): string | null {
  return key in KEY_STEPS ? addDaysIso(iso, KEY_STEPS[key]) : null;
}
