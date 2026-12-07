import { addDaysIso, formatWeekLabel, mytWeekStartIso } from "./dates";

// ILMU leaves a day or time blank ("") when the photo or message doesn't give
// it. These helpers say what is missing and place weekday-only shifts in the
// week the person picks.

/** What still has to be filled in, e.g. "Needs a day and an end time". Null when complete. */
export function gapsLabel(e: { date: string; start_time: string; end_time: string }): string | null {
  const gaps: string[] = [];
  if (!e.date) gaps.push("a day");
  if (!e.start_time && !e.end_time) gaps.push("a time");
  else if (!e.start_time) gaps.push("a start time");
  else if (!e.end_time) gaps.push("an end time");
  return gaps.length > 0 ? `Needs ${gaps.join(" and ")}` : null;
}

/** The same weekday in the week starting on this Monday. A blank date stays blank. */
export function moveToWeek(date: string, monday: string): string {
  if (!date) return "";
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay(); // 0=Sun
  return addDaysIso(monday, (weekday + 6) % 7);
}

/** Choices for "Which week is this for?": this week and the next four, valued by their Monday. */
export function weekOptions(thisMonday = mytWeekStartIso()): { value: string; label: string }[] {
  return [0, 1, 2, 3, 4].map((n) => {
    const monday = addDaysIso(thisMonday, n * 7);
    const name = n === 0 ? "This week: " : n === 1 ? "Next week: " : "";
    return { value: monday, label: name + formatWeekLabel(monday) };
  });
}
