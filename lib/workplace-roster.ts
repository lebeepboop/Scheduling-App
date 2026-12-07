import { z } from "zod";
import { shiftRangesOverlap } from "./clash";
import { addDaysIso, formatRange } from "./dates";
import { normalizeStaffName } from "./staff-name";

// Boss roster rules (pure): validation, matching names to members, and the
// problems a boss should see before publishing.

export const MAX_ROSTER_DAYS = 31;
export const MAX_ROSTER_SHIFTS = 500;

const uuid = z.string().regex(/^[0-9a-f-]{36}$/i, "Valid id is required");
const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Fill in every date")
  .refine((d) => addDaysIso(d, 0) === d, "That date doesn't exist");
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Fill in every start and end time");

export const rosterShiftSchema = z
  .object({
    member_id: uuid.nullable(),
    staff_name: z.string().trim().min(1, "Every shift needs a staff name").max(80),
    date: isoDate,
    start_time: time,
    end_time: time, // earlier than start_time = ends the next day
    location: z.string().trim().max(200).nullish().transform((v) => v || null),
  })
  .refine((s) => s.start_time !== s.end_time, { message: "End time can't equal start time" });

export type RosterShift = z.infer<typeof rosterShiftSchema>;

export const rosterSchema = z
  .object({
    workplace_id: uuid,
    start: isoDate,
    end: isoDate,
    shifts: z
      .array(rosterShiftSchema)
      .min(1, "Add at least one shift")
      .max(MAX_ROSTER_SHIFTS, "That roster is too long"),
  })
  .refine((r) => r.end >= r.start, { message: "The end date is before the start date" })
  .refine((r) => r.end <= addDaysIso(r.start, MAX_ROSTER_DAYS - 1), {
    message: `A roster can cover at most ${MAX_ROSTER_DAYS} days`,
  })
  .refine((r) => r.shifts.every((s) => s.date >= r.start && s.date <= r.end), {
    message: "Some shifts are outside the roster dates",
  });

export interface RosterMember {
  id: string;
  staff_name: string;
}

/** Whole names only, ignoring case and extra spaces: "AINA" is not "AINA SOFEA". */
export function matchMember(name: string, members: RosterMember[]): string | null {
  const wanted = normalizeStaffName(name);
  if (!wanted) return null;
  return members.find((m) => normalizeStaffName(m.staff_name) === wanted)?.id ?? null;
}

const personKey = (s: { member_id: string | null; staff_name: string }) =>
  s.member_id ?? `name:${normalizeStaffName(s.staff_name)}`;

interface TimeRange {
  date: string;
  start_time: string;
  end_time: string;
}

export const shiftKey = (s: TimeRange & { member_id: string | null; staff_name: string }) =>
  `${personKey(s)}|${s.date}|${s.start_time}|${s.end_time}`;

/** The same person at the same time twice is one shift. */
export function dedupeShifts(shifts: RosterShift[]): RosterShift[] {
  return [...new Map(shifts.map((s) => [shiftKey(s), s])).values()];
}

export interface RosterWarning {
  /** Stable id, so "Publish anyway" covers only warnings the boss has seen. */
  key: string;
  /** shiftKey of the shift it belongs to. */
  shift: string;
  text: string;
}

export function rosterWarnings(input: {
  shifts: RosterShift[];
  /** Approved days off for this workplace. */
  daysOff: { member_id: string; date: string }[];
  /** Times only: class names never get this far. */
  classes: (TimeRange & { member_id: string })[];
  /** Already published shifts just outside the roster dates. */
  neighbours: (TimeRange & { member_id: string | null; staff_name: string })[];
}): RosterWarning[] {
  const out = new Map<string, RosterWarning>();
  const add = (s: RosterShift, id: string, text: string) => {
    const key = `${shiftKey(s)}|${id}`;
    out.set(key, { key, shift: shiftKey(s), text });
  };

  input.shifts.forEach((s, i) => {
    if (s.member_id) {
      if (input.daysOff.some((d) => d.member_id === s.member_id && d.date === s.date)) {
        add(s, "off", "Has an approved day off");
      }
      for (const c of input.classes) {
        if (c.member_id === s.member_id && shiftRangesOverlap(c, s)) {
          const day = c.date === s.date ? "" : c.date > s.date ? " the next day" : " from the day before";
          add(
            s,
            `class|${c.date}|${c.start_time}|${c.end_time}`,
            `Has class ${formatRange(c.start_time, c.end_time)}${day}`,
          );
        }
      }
    }
    for (const o of [...input.shifts.filter((_, j) => j !== i), ...input.neighbours]) {
      if (personKey(o) === personKey(s) && shiftRangesOverlap(o, s)) {
        add(
          s,
          `shift|${o.date}|${o.start_time}|${o.end_time}`,
          `Overlaps another shift (${formatRange(o.start_time, o.end_time)})`,
        );
      }
    }
  });
  return [...out.values()];
}
