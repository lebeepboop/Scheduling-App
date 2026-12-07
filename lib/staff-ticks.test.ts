import assert from "node:assert/strict";
import type { ParsedEvent } from "./ilmu";
import { expandRepeats } from "./expand-repeats";
import {
  applyStaffTicks,
  extractStaffNames,
  staffNameOfShift,
  visibleStaffEvents,
  type StaffDraft,
} from "./staff-ticks";

function cls(title: string): StaffDraft {
  return { kind: "class", title, date: "2026-12-03", start_time: "08:00", end_time: "10:00", _keep: true, _staff: null };
}
function shift(title: string, staff: string | null = staffNameOfShift(title)): StaffDraft {
  return { kind: "shift", title, date: "2026-12-03", start_time: "18:00", end_time: "23:00", _keep: true, _staff: staff };
}

// Every name style a roster can throw at us.
const NAMES = ["AINA 2", "CARMEN", "JOHN T.", "MEI-LING", "NUR'AIN", "RAJ A/L KUMAR", "Siti binti Ali"];

const roster: StaffDraft[] = [
  cls("TXL2063 Data Structures"),
  shift("CARMEN — Shift 6PM-11PM"),
  shift("NUR'AIN — Shift 6PM-11PM"),
  shift("MEI-LING – Shift 6PM-11PM"), // en dash
  shift("RAJ A/L KUMAR — Shift 6PM-11PM"),
  shift("Siti binti Ali — Shift 6PM-11PM"),
  shift("AINA 2 — Shift 6PM-11PM"),
  shift("JOHN T. — Shift 6PM-11PM"),
  shift("Shift @ Mid Valley", null), // no name, no dash
];

const tests: [string, () => void][] = [
  ["extracts every name style, sorted, from the stored owner", () => {
    assert.deepEqual(extractStaffNames(roster), NAMES);
  }],
  ["extracts names with an en dash", () => {
    assert.deepEqual(extractStaffNames([shift("MEI-LING – Shift 6PM-11PM")]), ["MEI-LING"]);
  }],
  ["shifts without a ' — ' dash have no staff name", () => {
    assert.equal(staffNameOfShift("Shift @ Mid Valley"), null);
    assert.equal(staffNameOfShift("CARMEN - Shift 6PM-11PM"), null); // plain hyphen, no spaces
    assert.equal(staffNameOfShift("CARMEN — Shift 6PM-11PM"), "CARMEN");
    assert.equal(staffNameOfShift("CARMEN   —   Shift 6PM-11PM"), "CARMEN"); // spaces collapse
  }],
  ["picking each of the listed names ticks only that person's shifts", () => {
    for (const name of NAMES) {
      const { events } = applyStaffTicks(roster, name);
      const mine = events.filter((e) => e.kind === "shift" && e._keep);
      assert.equal(mine.length, 1, `expected exactly 1 ticked shift for ${name}`);
      assert.equal(mine[0]._staff, name, `wrong shift ticked for ${name}`);
    }
  }],
  ["picking CARMEN unticks every other shift, nameless ones included", () => {
    const { events } = applyStaffTicks(roster, "CARMEN");
    assert.equal(events[0]._keep, true); // class stays ticked
    const ticked = events.filter((e) => e.kind === "shift" && e._keep);
    assert.deepEqual(ticked.map((e) => e.title), ["CARMEN — Shift 6PM-11PM"]);
  }],
  ["nameless shifts are unticked before AND after a name is picked", () => {
    const before = applyStaffTicks(roster, null);
    assert.equal(before.events[8]._keep, false); // "Shift @ Mid Valley"
    const after = applyStaffTicks(roster, "CARMEN");
    assert.equal(after.events[8]._keep, false);
  }],
  ["with no name picked, ALL shifts are unticked and classes stay ticked", () => {
    const { events } = applyStaffTicks(roster, null);
    for (const e of events) {
      assert.equal(e._keep, e.kind === "class");
    }
  }],
  ["whole-name compare: AINA does not match AINA SOFEA or AINA 2", () => {
    const narrow: StaffDraft[] = [
      cls("Maths"),
      shift("AINA — Shift 6PM-11PM"),
      shift("AINA SOFEA — Shift 6PM-11PM"),
      shift("AINA 2 — Shift 6PM-11PM"),
    ];
    const { events } = applyStaffTicks(narrow, "AINA");
    assert.equal(events[1]._keep, true);
    assert.equal(events[2]._keep, false);
    assert.equal(events[3]._keep, false);
  }],
  ["classes are never changed by picking", () => {
    const before = roster[0]._keep;
    applyStaffTicks(roster, "CARMEN");
    assert.equal(roster[0]._keep, before);
  }],
  ["single-staff roster keeps its ticks untouched", () => {
    const single: StaffDraft[] = [cls("Maths"), shift("CARMEN — Shift 6PM-11PM")];
    const { events, staffNames } = applyStaffTicks(single, "CARMEN");
    assert.deepEqual(staffNames, []);
    assert.deepEqual(events.map((e) => e._keep), [true, true]);
  }],
  ["after picking a name with 'Show everyone' off, no hidden event is ticked", () => {
    const { events, staffNames } = applyStaffTicks(roster, "CARMEN");
    const shown = visibleStaffEvents(events, staffNames, "CARMEN", false);
    const shownIds = new Set(shown);
    for (const e of events) {
      if (!shownIds.has(e) && e.kind === "shift") {
        assert.equal(e._keep, false, `hidden shift is ticked: ${e.title}`);
      }
    }
  }],
  ["visibility filter never changes ticks", () => {
    const { events, staffNames } = applyStaffTicks(roster, "CARMEN");
    const shown = visibleStaffEvents(events, staffNames, "CARMEN", false);
    const carmen = shown.find((e) => e.kind === "shift");
    assert.equal(carmen?._keep, true);
  }],
  ["'Show everyone' shows all rows but ticks stay as picked", () => {
    const { events, staffNames } = applyStaffTicks(roster, "CARMEN");
    const all = visibleStaffEvents(events, staffNames, "CARMEN", true);
    assert.equal(all.length, roster.length);
    assert.equal(all.filter((e) => e.kind === "shift" && e._keep).length, 1);
  }],

  // --- Editing a title must not change ownership, ticks or visibility ---
  ["with CARMEN picked, retitling her shift to 'Shift 6PM-11PM' keeps it visible and ticked", () => {
    const { events, staffNames } = applyStaffTicks(roster, "CARMEN");
    const edited = events.map((e) => (e._staff === "CARMEN" ? { ...e, title: "Shift 6PM-11PM" } : e));
    const shown = visibleStaffEvents(edited, staffNames, "CARMEN", false);
    const carmen = shown.find((e) => e._staff === "CARMEN");
    assert.ok(carmen, "CARMEN's shift disappeared from view");
    assert.equal(carmen.title, "Shift 6PM-11PM");
    assert.equal(carmen._keep, true);
  }],
  ["retitling CARMEN's shift to 'AINA — Shift' does NOT change its owner", () => {
    const { events, staffNames } = applyStaffTicks(roster, "CARMEN");
    const edited = events.map((e) => (e._staff === "CARMEN" ? { ...e, title: "AINA — Shift" } : e));
    assert.equal(edited.find((e) => e.title === "AINA — Shift")?._staff, "CARMEN");
    const shown = visibleStaffEvents(edited, staffNames, "CARMEN", false);
    assert.ok(shown.some((e) => e.title === "AINA — Shift"), "edited shift vanished");
    const names = extractStaffNames(edited);
    assert.deepEqual(names, NAMES); // picker list unchanged by the edit
  }],
  ["after that edit, picking AINA unticks and hides CARMEN's shift; CARMEN again restores it", () => {
    const initial = applyStaffTicks(roster, "CARMEN");
    const edited = initial.events.map((e) => (e._staff === "CARMEN" ? { ...e, title: "AINA — Shift" } : e));

    const aina = applyStaffTicks(edited, "AINA");
    const carmenRow = aina.events.find((e) => e._staff === "CARMEN");
    assert.ok(carmenRow, "CARMEN's shift lost from the list");
    assert.equal(carmenRow._keep, false, "still ticked after switching to AINA");
    const shownAina = visibleStaffEvents(aina.events, aina.staffNames, "AINA", false);
    assert.ok(!shownAina.some((e) => e._staff === "CARMEN"), "CARMEN's shift still visible under AINA");

    const backToCarmen = applyStaffTicks(edited, "CARMEN");
    const shownCarmen = visibleStaffEvents(backToCarmen.events, backToCarmen.staffNames, "CARMEN", false);
    const row = shownCarmen.find((e) => e._staff === "CARMEN");
    assert.ok(row, "CARMEN's shift not shown again");
    assert.equal(row._keep, true, "not ticked again after switching back");
  }],
  ["editing a name out of one title leaves both names in the picker", () => {
    const two: StaffDraft[] = [
      cls("Maths"),
      shift("CARMEN — Shift 6PM-11PM"),
      shift("AINA — Shift 6PM-11PM"),
    ];
    const first = applyStaffTicks(two, "CARMEN");
    const edited = first.events.map((e) => (e._staff === "CARMEN" ? { ...e, title: "Shift 6PM-11PM" } : e));
    assert.deepEqual(extractStaffNames(edited), ["AINA", "CARMEN"]);
    assert.equal(applyStaffTicks(edited, "CARMEN").staffNames.length, 2);
  }],
  ["expandRepeats output for a draft with _staff contains no _staff (or _keep)", () => {
    const draft: StaffDraft = { ...shift("CARMEN — Shift 6PM-11PM", "CARMEN"), _keep: true };
    const out = expandRepeats([draft], 14);
    assert.equal(out.length, 1);
    assert.ok(!("_staff" in out[0]), "_staff leaked into the saved event");
    assert.ok(!("_keep" in out[0]), "_keep leaked into the saved event");
    assert.deepEqual(Object.keys(out[0]).sort(), ["date", "end_time", "kind", "start_time", "title"]);
  }],
];

// The events passed to expandRepeats must satisfy ParsedEvent; drafts are a
// superset, so this only checks the type relationship stays valid.
const _typeCheck: ParsedEvent = expandRepeats([roster[0]], 1)[0];
void _typeCheck;

for (const [name, fn] of tests) {
  try {
    fn();
    console.log(`ok - ${name}`);
  } catch (err) {
    console.error(`FAIL - ${name}`);
    throw err;
  }
}
console.log(`All ${tests.length} staff-tick tests passed`);
