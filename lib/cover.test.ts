import assert from "node:assert/strict";
import { groupApprovedByDate } from "./boss-side";
import {
  coverSuggestions,
  coworkerShiftsToSave,
  coverLinkExpired,
  coverValidForRequest,
  coverMessage,
  coverConfirmedMessage,
  summaryNameOf,
  sanitizeCoworkers,
  pickLinkedRequestStatus,
  NO_ROSTER_NOTE,
  type RosterRow,
} from "./cover";
import type { StaffDraft } from "./staff-ticks";

function row(name: string, date: string, start: string, end: string): RosterRow {
  return { staff_name: name, date, start_time: start, end_time: end };
}

const TARGET = { date: "2026-12-12", start_time: "18:00", end_time: "23:00" };

function draft(kind: "class" | "shift", title: string, staff: string | null): StaffDraft {
  return {
    kind,
    title,
    date: "2026-12-12",
    start_time: "18:00",
    end_time: "23:00",
    _keep: staff === null ? true : staff === "AINA",
    _staff: staff,
  };
}

const tests: [string, () => void][] = [
  ["suggests coworkers with no shift that day first, then by name", () => {
    const suggestions = coverSuggestions(
      [
        row("CARMEN", "2026-12-12", "09:00", "12:00"), // works earlier that day
        row("DINA", "2026-12-05", "18:00", "23:00"), // other week only
        row("BELLA", "2026-12-20", "10:00", "14:00"),
      ],
      TARGET,
    );
    assert.deepEqual(suggestions.map((s) => s.name), ["BELLA", "DINA", "CARMEN"]);
    assert.equal(suggestions[0].note, "Not on the roster at that time");
    assert.equal(suggestions[2].note, "Not on the roster at that time");
  }],
  ["removes anyone whose shift overlaps the one to be covered", () => {
    const suggestions = coverSuggestions(
      [
        row("CARMEN", "2026-12-12", "18:00", "23:00"), // exact match
        row("DINA", "2026-12-12", "19:00", "22:00"), // inside
      ],
      TARGET,
    );
    assert.deepEqual(suggestions.map((s) => s.name), []);
  }],
  ["touching times do NOT exclude a coworker", () => {
    const suggestions = coverSuggestions(
      [
        row("CARMEN", "2026-12-12", "09:00", "18:00"), // ends exactly when it starts
        row("DINA", "2026-12-12", "23:00", "02:00"), // starts exactly when it ends (overnight)
      ],
      TARGET,
    );
    assert.deepEqual(suggestions.map((s) => s.name), ["CARMEN", "DINA"]);
  }],
  ["overnight shifts from the day before that spill over are excluded", () => {
    // Target: an early-morning shift on the 12th, 1am–5am.
    const target = { date: "2026-12-12", start_time: "01:00", end_time: "05:00" };
    const suggestions = coverSuggestions(
      [
        // Started 10pm on the 11th, ends 2am on the 12th — overlaps.
        row("CARMEN", "2026-12-11", "22:00", "02:00"),
        // Late evening on the 12th, after the target ends — touching? No:
        // 22:00 starts well after 5am, so DINA is free.
        row("DINA", "2026-12-12", "22:00", "02:00"),
        // Next day's early morning, one day after the target — no overlap.
        row("SARA", "2026-12-13", "01:00", "05:00"),
      ],
      target,
    );
    assert.deepEqual(suggestions.map((s) => s.name), ["SARA", "DINA"]); // both work that day → name order
  }],
  ["no roster rows for that date gives the no-roster note", () => {
    const suggestions = coverSuggestions(
      [row("CARMEN", "2026-12-05", "09:00", "12:00"), row("DINA", "2026-12-19", "09:00", "12:00")],
      TARGET,
    );
    assert.deepEqual(suggestions.map((s) => s.name), ["CARMEN", "DINA"]);
    for (const s of suggestions) assert.equal(s.note, NO_ROSTER_NOTE);
    assert.ok(!/free|available/i.test(NO_ROSTER_NOTE));
  }],
  ["names outside the 31-day window are not suggested", () => {
    const suggestions = coverSuggestions(
      [
        row("OLD", "2026-10-20", "09:00", "12:00"), // 53 days before
        row("EDGE", "2026-11-11", "09:00", "12:00"), // exactly 31 days before: in
        row("FUTURE", "2027-01-30", "09:00", "12:00"), // 49 days after: out
      ],
      TARGET,
    );
    assert.deepEqual(suggestions.map((s) => s.name), ["EDGE"]);
  }],
  ["empty roster gives no suggestions", () => {
    assert.deepEqual(coverSuggestions([], TARGET), []);
  }],

  ["coworkerShiftsToSave keeps everyone except the picked student and nameless shifts", () => {
    const events: StaffDraft[] = [
      draft("class", "Maths", null),
      draft("shift", "AINA — Shift", "AINA"), // the student's own
      draft("shift", "CARMEN — Shift", "CARMEN"),
      draft("shift", "No name shift", null), // nameless
      draft("shift", "DINA — Shift", "DINA"),
    ];
    assert.deepEqual(coworkerShiftsToSave(events, "AINA"), [
      { staff_name: "CARMEN", date: "2026-12-12", start_time: "18:00", end_time: "23:00" },
      { staff_name: "DINA", date: "2026-12-12", start_time: "18:00", end_time: "23:00" },
    ]);
    assert.deepEqual(coworkerShiftsToSave(events, null), []);
  }],
  ["a shift the student ticked for themselves is left out of the coworker list", () => {
    const events: StaffDraft[] = [
      draft("class", "Maths", null),
      draft("shift", "AINA — Shift", "AINA"),
      draft("shift", "CARMEN — Shift", "CARMEN"),
      draft("shift", "DINA — Shift", "DINA"),
    ];
    // The student hand-ticked DINA's shift to keep it for themselves.
    events[3]._keep = true;
    assert.deepEqual(coworkerShiftsToSave(events, "AINA"), [
      { staff_name: "CARMEN", date: "2026-12-12", start_time: "18:00", end_time: "23:00" },
    ]);
  }],
  ["sanitizeCoworkers skips bad rows, keeps good ones, caps at 1000", () => {
    const good = { staff_name: "CARMEN", date: "2026-12-12", start_time: "18:00", end_time: "23:00" };
    const out = sanitizeCoworkers([
      good,
      { staff_name: "", date: "2026-12-12", start_time: "18:00", end_time: "23:00" }, // empty name
      { staff_name: "DINA", date: "12/12", start_time: "18:00", end_time: "23:00" }, // bad date
      { staff_name: "SARA", date: "2026-12-12", start_time: "6pm", end_time: "23:00" }, // bad time
      "garbage",
      null,
    ]);
    assert.deepEqual(out, [good]);
    // At most the first 1000 good rows are kept.
    const many = Array.from({ length: 1200 }, () => ({ ...good }));
    assert.equal(sanitizeCoworkers(many).length, 1000);
    assert.deepEqual(sanitizeCoworkers([]), []);
  }],

  ["groupApprovedByDate keeps the full covering name (not just the first word)", () => {
    const names = new Map([["u1", "Aina binti Rahman"]]);
    const rows = [
      // No cover: same as before — first name only.
      { request_date: "2026-12-13", user_id: "u1" },
      // With cover: shortened student name + cover text, kept verbatim.
      { request_date: "2026-12-14", user_id: "u1", display_name: summaryNameOf("Aina", "Carmen") },
    ];
    assert.deepEqual(groupApprovedByDate(rows, names), [
      { date: "2026-12-13", names: ["Aina"] },
      { date: "2026-12-14", names: ["Aina (Carmen covering)"] },
    ]);
  }],
  ["pickLinkedRequestStatus: approved wins, then pending, then rejected", () => {
    assert.equal(pickLinkedRequestStatus(["rejected", "pending", "approved"]), "approved");
    assert.equal(pickLinkedRequestStatus(["rejected", "pending"]), "pending");
    assert.equal(pickLinkedRequestStatus(["rejected"]), "rejected");
    assert.equal(pickLinkedRequestStatus([]), null);
    assert.equal(pickLinkedRequestStatus([null, undefined]), null);
  }],

  ["cover link expires once the shift date has passed", () => {
    assert.equal(coverLinkExpired("2026-12-12", "2026-12-12"), false);
    assert.equal(coverLinkExpired("2026-12-12", "2026-12-13"), true);
  }],
  ["cover is valid for a request only under the full rule", () => {
    const cover = { user_id: "u1", shift_date: "2026-12-12", status: "accepted" };
    const request = { user_id: "u1", shift_event_id: "e1", request_date: "2026-12-12" };
    assert.equal(coverValidForRequest(cover, request), true);
    assert.equal(coverValidForRequest({ ...cover, status: "pending" }, request), false);
    assert.equal(coverValidForRequest({ ...cover, user_id: "u2" }, request), false);
    assert.equal(coverValidForRequest({ ...cover, shift_date: "2026-12-13" }, request), false);
  }],
  ["summaryNameOf appends the cover name", () => {
    assert.equal(summaryNameOf("Aina", "Carmen"), "Aina (Carmen covering)");
    assert.equal(summaryNameOf("Aina", null), "Aina");
    assert.equal(summaryNameOf("Aina", undefined), "Aina");
  }],

  ["cover request templates mention the coworker, date, times and link ask", () => {
    for (const lang of ["en", "bm", "manglish"] as const) {
      const msg = coverMessage(lang, "Carmen", "Sat, 12 Dec 2026", "6pm–11pm", "Mid Valley");
      assert.ok(msg.includes("Carmen"));
      assert.ok(msg.includes("Sat, 12 Dec 2026"));
      assert.ok(msg.includes("6pm–11pm"));
      assert.ok(msg.includes("Mid Valley"));
    }
    assert.ok(coverMessage("bm", "C", "D", "T", null).startsWith("Hai C!"));
    assert.ok(coverMessage("manglish", "C", "D", "T", null).includes("ya"));
    assert.ok(coverMessage("en", "C", "D", "T", null).startsWith("Hi C!"));
  }],
  ["confirmed templates work in all three languages", () => {
    for (const lang of ["en", "bm", "manglish"] as const) {
      const msg = coverConfirmedMessage(lang, "Carmen", "Sat, 12 Dec 2026", "6pm–11pm");
      assert.ok(msg.includes("Carmen") && msg.includes("Sat, 12 Dec 2026") && msg.includes("6pm–11pm"));
    }
    assert.ok(coverConfirmedMessage("bm", "C", "D", "T").startsWith("Hai C!"));
  }],
];

for (const [name, fn] of tests) {
  try {
    fn();
    console.log(`ok - ${name}`);
  } catch (err) {
    console.error(`FAIL - ${name}`);
    throw err;
  }
}
console.log(`All ${tests.length} cover tests passed`);
