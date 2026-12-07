import assert from "node:assert/strict";
import { teamSuggestions, type TeamRow } from "./cover-team";
import { coverConfirmedMessage, coverMessage, swapOf } from "./cover";
import { coverCreateSchema } from "./cover-schema";
import { manualRequestMessage } from "./manual-templates";
import { checkRoster } from "./roster-check";

const row = (staff_name: string, date: string, start_time: string, end_time: string): TeamRow => ({ staff_name, date, start_time, end_time });
const shift = { date: "2026-12-15", start_time: "18:00:00", end_time: "23:00:00" };
const base = { shift, imported: [], published: [], members: [], myNames: ["Carmen"], myEvents: [], today: "2026-12-08" };
const names = (s: { name: string }[]) => s.map((x) => x.name);

const tests: [string, () => void][] = [
  ["people from the boss's roster are suggested, never the student", () => {
    const s = teamSuggestions({
      ...base,
      published: [row("CARMEN", "2026-12-15", "18:00", "23:00"), row("BEN", "2026-12-16", "12:00", "18:00"), row("Ali", "2026-12-15", "20:00", "23:30")],
    });
    assert.deepEqual(names(s), ["BEN"]); // Ali works at that time
    assert.equal(s[0].on_app, false);
    assert.equal(s[0].note, "Not on the roster at that time");
  }],
  ["one person with two spellings is one suggestion, using the member's name", () => {
    const s = teamSuggestions({
      ...base,
      members: ["Ben"],
      published: [row("BEN ", "2026-12-16", "12:00", "18:00")],
      imported: [row("ben", "2026-12-20", "12:00", "18:00")],
    });
    assert.deepEqual(names(s), ["Ben"]);
    assert.equal(s[0].on_app, true);
    assert.equal(s[0].shifts.length, 2);
  }],
  ["the boss's roster wins over an older import for the same day", () => {
    const s = teamSuggestions({
      ...base,
      published: [row("CARMEN", "2026-12-15", "18:00", "23:00")],
      imported: [row("Ben", "2026-12-15", "18:00", "23:00")],
      members: ["Ben"],
    });
    assert.deepEqual(names(s), ["Ben"]);
  }],
  ["swap shifts: upcoming only, and only when the student is free", () => {
    const s = teamSuggestions({
      ...base,
      published: [
        row("Ben", "2026-12-07", "12:00", "18:00"), // past
        row("Ben", "2026-12-16", "12:00", "18:00"), // the student has class
        row("Ben", "2026-12-17", "12:00", "18:00"),
      ],
      myEvents: [{ date: "2026-12-16", start_time: "17:00:00", end_time: "19:00:00" }],
    });
    assert.deepEqual(s[0].shifts, [{ date: "2026-12-17", start_time: "12:00", end_time: "18:00", location: null }]);
  }],
  ["swapOf needs a whole shift", () => {
    assert.equal(swapOf({}), null);
    assert.equal(swapOf({ return_date: "2026-12-17", return_start_time: null }), null);
    assert.equal(swapOf({ return_date: "2026-12-17", return_start_time: "12:00", return_end_time: "18:00" })?.date, "2026-12-17");
  }],
  ["swap messages name both shifts in every language", () => {
    const swap = { dateFormatted: "THEIRS", timeRange: "12pm–6pm" };
    for (const lang of ["en", "bm", "manglish"] as const) {
      for (const m of [coverMessage(lang, "Ben", "MINE", "6pm–11pm", null, swap), coverConfirmedMessage(lang, "Ben", "MINE", "6pm–11pm", swap)]) {
        assert.ok(m.includes("MINE") && m.includes("THEIRS") && m.includes("12pm–6pm"), m);
      }
      const boss = manualRequestMessage(lang, { dateFormatted: "MINE", reason: "class", bossName: "Chin", coverName: "Ben", swapText: "THEIRS" });
      assert.ok(boss.includes("THEIRS"));
    }
    assert.ok(!coverMessage("en", "Ben", "MINE", "6pm–11pm", null).includes("swap"));
  }],
  ["a swap needs a real date and two different times", () => {
    const ask = (swap: unknown) =>
      coverCreateSchema.safeParse({ shift_event_id: "11111111-1111-4111-8111-111111111111", coworker_name: "Ben", coworker_phone: "0123456789", message: "m", swap }).success;
    assert.ok(ask(undefined) && ask(null));
    assert.ok(ask({ date: "2026-12-17", start_time: "22:00", end_time: "02:00" }));
    assert.ok(!ask({ date: "2026-12-17", start_time: "12:00", end_time: "12:00:00" }));
    assert.ok(!ask({ date: "2026-02-30", start_time: "12:00", end_time: "18:00" }));
    assert.ok(!ask({ date: "2026-12-17", start_time: "12:00" }));
  }],
  ["after the shift moved, a same-day swap shift is neither off nor forgotten", () => {
    const request = { id: "r", status: "approved", request_date: "2026-12-15", shift_event_id: null, responded_at: "2026-12-08T01:00:00Z", boss_name: "Chin" };
    const swapped = { id: "s", date: "2026-12-15", start_time: "09:00", end_time: "12:00", created_at: "2026-12-08T02:00:00Z" };
    const moved = { ...request, roster_moved_at: "2026-12-08T02:00:00Z" };
    assert.deepEqual(checkRoster([moved], [swapped], "2026-12-08"), { approvedOffShiftIds: [], forgotten: [] });
    // Put back on the roster later: the boss did forget.
    const later = { ...swapped, created_at: "2026-12-09T02:00:00Z" };
    assert.equal(checkRoster([moved], [later], "2026-12-08").forgotten.length, 1);
  }],
];

for (const [name, fn] of tests) {
  fn();
  console.log(`ok - ${name}`);
}
console.log(`${tests.length} cover-team tests passed`);
