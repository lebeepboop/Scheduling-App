import type { ParsedEvent } from "./ilmu";

// Multi-staff roster tick logic (Module 1 review page), kept pure so the
// tricky naming rules are unit-tested. A staff name is ALL the text before
// the first " — " (dash with whitespace on both sides) in a shift title,
// e.g. "CARMEN — Shift 6:30PM-11PM" or "NUR'AIN – Shift 6PM-11PM". Names can
// contain anything ("MEI-LING", "RAJ A/L KUMAR", "AINA 2", "JOHN T." stay
// whole); normal hyphens never split a name. Names are compared as WHOLE
// names, so picking "AINA" must not tick "AINA SOFEA" or "AINA 2" shifts.
//
// The owner is resolved ONCE from ILMU's original title and stored on the
// draft as _staff, so editing a title later can never change who a shift
// belongs to, its tick, or its visibility. _staff is review-page-only and
// is stripped before saving (expandRepeats outputs real event fields only).

/** A review-page draft: tick + the owner resolved from the original title. */
export interface StaffDraft extends ParsedEvent {
  _keep: boolean;
  _staff: string | null; // classes and nameless shifts are null
}

// The staff name a shift belongs to (text before the first " — "/" – ",
// trimmed, spaces collapsed), or null when there is no such dash or the
// name part is empty. Used once, at load, to set _staff.
export function staffNameOfShift(title: string): string | null {
  const m = /^(.+?)\s+[—–]\s+/.exec(title);
  if (!m) return null;
  const name = m[1].trim().replace(/\s+/g, " ");
  return name.length > 0 ? name : null;
}

// Staff names found in the drafts' stored _staff values, sorted. Callers
// show a picker only when this has more than one name.
export function extractStaffNames(events: StaffDraft[]): string[] {
  const names = new Set<string>();
  for (const e of events) {
    if (e.kind !== "shift") continue;
    if (e._staff !== null) names.add(e._staff);
  }
  return [...names].sort();
}

// Result of applying the tick rules to a draft list.
export interface TickResult<Event extends StaffDraft> {
  events: Event[]; // with updated _keep values
  staffNames: string[]; // empty when the roster isn't multi-staff
}

// Tick rules:
// - Multi-staff roster: classes keep their tick; ALL shifts start unticked
//   until a name is picked — including shifts with no owner (_staff null).
// - Picking a name ticks that person's shifts and unticks every other shift
//   (ownerless ones too); classes are never changed.
// - Single-staff / no-staff rosters: keep the input as-is.
export function applyStaffTicks<Event extends StaffDraft>(
  events: Event[],
  picked: string | null,
): TickResult<Event> {
  const staffNames = extractStaffNames(events);
  if (staffNames.length <= 1) return { events, staffNames: [] };
  return {
    events: events.map((e) => {
      if (e.kind !== "shift") return e;
      return { ...e, _keep: e._staff !== null && e._staff === picked };
    }),
    staffNames,
  };
}

// Visibility filter: on a multi-staff roster with a picked name, hide other
// staff's shifts (but show classes). "Show everyone" bypasses the filter;
// ticks are never touched here.
export function visibleStaffEvents<Event extends StaffDraft>(
  events: Event[],
  staffNames: string[],
  picked: string | null,
  showAll: boolean,
): Event[] {
  if (staffNames.length <= 1 || picked === null || showAll) return events;
  return events.filter((e) => e._staff === picked || e.kind !== "shift");
}
