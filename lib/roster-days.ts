import { addDaysIso } from "./dates";
import { MAX_ROSTER_DAYS } from "./workplace-roster";

const ISO = /^\d{4}-\d{2}-\d{2}$/;

// Always UTC, so the weekday is never off by one.
const format = (iso: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-MY", { ...options, timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));
const dayName = (iso: string) => format(iso, { weekday: "long" });
const dayAndDate = (iso: string) => `${dayName(iso)}, ${format(iso, { day: "numeric", month: "short" })}`;

/**
 * The days a shift can be on: one option per roster date, valued by the real
 * date. Up to a week shows just the weekday. The shift's own date is always an
 * option, so opening the list never changes it.
 */
export function rosterDayOptions(start: string, end: string, current: string): { value: string; label: string }[] {
  const days: string[] = [];
  if (ISO.test(start) && ISO.test(end)) {
    for (let d = start; d <= end && days.length < MAX_ROSTER_DAYS; d = addDaysIso(d, 1)) days.push(d);
  }
  const options = days.map((d) => ({ value: d, label: days.length <= 7 ? dayName(d) : dayAndDate(d) }));
  if (!current) return [{ value: "", label: "Choose a day" }, ...options];
  if (days.includes(current)) return options;
  return [{ value: current, label: ISO.test(current) ? `${dayAndDate(current)} (outside roster dates)` : current }, ...options];
}
