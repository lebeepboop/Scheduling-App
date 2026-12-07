import assert from "node:assert/strict";
import type { ParsedEvent } from "./ilmu";
import { expandRepeats, parseRepeatWeeks, DEFAULT_REPEAT_WEEKS, MAX_REPEAT_WEEKS } from "./expand-repeats";

function cls(repeats: boolean, date = "2026-12-01"): ParsedEvent {
  return {
    kind: "class",
    title: "TXL2063 Data Structures",
    date,
    start_time: "08:00",
    end_time: "10:00",
    ...(repeats ? { repeats_weekly: true } : {}),
  };
}

// Drafts on the review page carry helper fields the API must never see.
type Draft = ParsedEvent & { _keep: boolean };

const tests: [string, () => void][] = [
  [`DEFAULT_REPEAT_WEEKS is 14 and the cap is ${MAX_REPEAT_WEEKS}`, () => {
    assert.equal(DEFAULT_REPEAT_WEEKS, 14);
    assert.equal(MAX_REPEAT_WEEKS, 20);
  }],
  ["parseRepeatWeeks accepts whole numbers 1..20 and rejects the rest", () => {
    assert.equal(parseRepeatWeeks("14"), 14);
    assert.equal(parseRepeatWeeks(1), 1);
    assert.equal(parseRepeatWeeks(20), 20);
    assert.equal(parseRepeatWeeks("7"), 7);
    assert.equal(parseRepeatWeeks(""), null);
    assert.equal(parseRepeatWeeks("abc"), null);
    assert.equal(parseRepeatWeeks("0"), null);
    assert.equal(parseRepeatWeeks("-1"), null);
    assert.equal(parseRepeatWeeks("21"), null);
    assert.equal(parseRepeatWeeks("14.5"), null);
    assert.equal(parseRepeatWeeks(null), null);
  }],
  ["14 weeks gives 14 events with dates 7 days apart", () => {
    const out = expandRepeats([cls(true, "2026-12-01")], 14);
    assert.equal(out.length, 14);
    assert.equal(out[0].date, "2026-12-01");
    assert.equal(out[1].date, "2026-12-08");
    assert.equal(out[6].date, "2027-01-12"); // across the year end
    assert.equal(out[13].date, "2027-03-02");
  }],
  ["the year is handled correctly across a year boundary (Dec → Jan)", () => {
    const out = expandRepeats([cls(true, "2026-12-28")], 3);
    assert.deepEqual(out.map((e) => e.date), ["2026-12-28", "2027-01-04", "2027-01-11"]);
  }],
  ["a non-repeating class gives 1 event", () => {
    const out = expandRepeats([cls(false)], 14);
    assert.equal(out.length, 1);
    assert.equal(out[0].date, "2026-12-01");
  }],
  ["a shift never repeats, even with repeats_weekly true", () => {
    const shift: ParsedEvent = {
      kind: "shift",
      title: "CARMEN — Shift 6PM-11PM",
      date: "2026-12-01",
      start_time: "18:00",
      end_time: "23:00",
      repeats_weekly: true,
    };
    const out = expandRepeats([shift], 14);
    assert.equal(out.length, 1);
    assert.equal(out[0].kind, "shift");
  }],
  ["missing or non-boolean repeats_weekly counts as false", () => {
    const missing = expandRepeats([cls(undefined as unknown as boolean)], 14);
    assert.equal(missing.length, 1);
    const stringVal = expandRepeats([{ ...cls(true), repeats_weekly: "yes" as unknown as boolean }], 14);
    assert.equal(stringVal.length, 1);
  }],
  ["helper fields (_keep, repeats_weekly) are not in the output", () => {
    const draft: Draft = { ...cls(true), _keep: true };
    const out = expandRepeats([draft], 14);
    for (const e of out) {
      assert.ok(!("_keep" in e), "_keep leaked");
      assert.ok(!("repeats_weekly" in e), "repeats_weekly leaked");
    }
    assert.deepEqual(Object.keys(out[0]).sort(), ["date", "end_time", "kind", "start_time", "title"]);
  }],
  ["location is kept through expansion", () => {
    const withLoc: Draft = { ...cls(true), location: "BK5 BLOCK C", _keep: true };
    const out = expandRepeats([withLoc], 2);
    assert.equal(out[0].location, "BK5 BLOCK C");
    assert.equal(out[1].location, "BK5 BLOCK C");
  }],
  ["expansion of a mixed list counts correctly for the save button", () => {
    const drafts = [
      cls(true),
      { ...cls(false), title: "MPU3213" },
      { ...cls(true), title: "LAB", date: "2026-12-02" },
    ];
    const out = expandRepeats(drafts, 14);
    assert.equal(out.length, 29); // 14 + 1 + 14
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
console.log(`All ${tests.length} repeat-expansion tests passed`);
