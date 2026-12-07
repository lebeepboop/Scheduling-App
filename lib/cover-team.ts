// Who could cover a shift, from the boss's published roster plus the rosters
// the student imported (pure). Names and shift times only.

import { shiftRangesOverlap } from "./clash";
import { coverSuggestions, NO_ROSTER_NOTE, NOT_ON_ROSTER_NOTE, type RosterRow, type SwapShift } from "./cover";
import { normalizeStaffName } from "./staff-name";

export interface TeamRow extends RosterRow {
  location?: string | null;
}

export interface TeamSuggestion {
  name: string;
  note: string;
  /** They have joined the workplace, so an approved cover lands on their calendar. */
  on_app: boolean;
  /** Their upcoming shifts the student is free to take in return. */
  shifts: SwapShift[];
}

const MAX_SWAP_SHIFTS = 8;

export function teamSuggestions(input: {
  shift: { date: string; start_time: string; end_time: string };
  /** Coworkers' shifts from rosters the student imported. */
  imported: TeamRow[];
  /** The boss's published roster, with members under their member name. */
  published: TeamRow[];
  /** Everyone who joined, except the student. */
  members: string[];
  /** The student's own roster names, never suggested. */
  myNames: string[];
  /** The student's other classes and shifts (not the one being covered). */
  myEvents: { date: string; start_time: string; end_time: string }[];
  today: string;
}): TeamSuggestion[] {
  const mine = new Set(input.myNames.map(normalizeStaffName));
  const members = new Set(input.members.map(normalizeStaffName));

  // One spelling per person: the member's, then the boss's, then the import's.
  const spelling = new Map<string, string>();
  const names = [...input.members, ...[...input.published, ...input.imported].map((r) => r.staff_name)];
  for (const name of names) {
    const key = normalizeStaffName(name);
    if (key && !mine.has(key) && !spelling.has(key)) spelling.set(key, name.trim());
  }

  // On days the boss has published, an older imported roster doesn't count.
  const publishedDays = new Set(input.published.map((r) => r.date));
  const rows = [...input.published, ...input.imported.filter((r) => !publishedDays.has(r.date))]
    .filter((r) => spelling.has(normalizeStaffName(r.staff_name)))
    .map((r) => ({
      ...r,
      staff_name: spelling.get(normalizeStaffName(r.staff_name))!,
      start_time: r.start_time.slice(0, 5),
      end_time: r.end_time.slice(0, 5),
    }));

  const rosterThatDay = publishedDays.has(input.shift.date) || rows.some((r) => r.date === input.shift.date);
  const note = rosterThatDay ? NOT_ON_ROSTER_NOTE : NO_ROSTER_NOTE;
  const found = coverSuggestions(rows, input.shift).map((s) => ({ ...s, note }));

  // People who joined but have no shifts around then can be asked too.
  const withRows = new Set(rows.map((r) => r.staff_name));
  for (const key of members) {
    const name = spelling.get(key);
    if (name && !withRows.has(name)) found.push({ name, note });
  }

  return found.map((s) => {
    const seen = new Set<string>();
    const shifts = rows
      .filter((r) => r.staff_name === s.name && r.date >= input.today)
      .filter((r) => !input.myEvents.some((e) => shiftRangesOverlap(e, r)))
      .sort((a, b) => a.date.localeCompare(b.date) || a.start_time.localeCompare(b.start_time))
      .filter((r) => {
        const key = `${r.date}|${r.start_time}|${r.end_time}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .slice(0, MAX_SWAP_SHIFTS)
      .map((r) => ({ date: r.date, start_time: r.start_time, end_time: r.end_time, location: r.location ?? null }));
    return { ...s, on_app: members.has(normalizeStaffName(s.name)), shifts };
  });
}
