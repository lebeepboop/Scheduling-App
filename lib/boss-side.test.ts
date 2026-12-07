import assert from "node:assert/strict";
import {
  monthRange,
  mytCurrentMonth,
  firstNameOf,
  nameOfAuthUser,
  groupApprovedByDate,
  MONTH_RE,
  formatMyDate,
  formatMyDateTime,
} from "./boss-side";

const tests: [string, () => void][] = [
  ["formatMyDate renders Malaysian weekday + date", () => {
    assert.equal(formatMyDate("2026-12-13"), "Sun, 13 Dec 2026");
    assert.equal(formatMyDate("2026-12-01"), "Tue, 1 Dec 2026");
  }],
  ["formatMyDate passes garbage through untouched", () => {
    assert.equal(formatMyDate("not-a-date"), "not-a-date");
  }],
  ["formatMyDateTime renders MYT wall clock from a UTC timestamp", () => {
    // 07:00 UTC = 15:00 MYT on the same day.
    assert.equal(
      formatMyDateTime("2026-12-13T07:00:00+00:00").includes("3:00 pm"),
      true,
    );
    // 17:00 UTC on Dec 13 = 1am MYT on Dec 14 — must roll to the next day.
    assert.equal(
      formatMyDateTime("2026-12-13T17:00:00+00:00").startsWith("Mon, 14 Dec 2026"),
      true,
    );
  }],
  ["monthRange returns the first day and the next month's first", () => {
    assert.deepEqual(monthRange("2026-12"), { start: "2026-12-01", endExclusive: "2027-01-01" });
  }],
  ["monthRange rolls over from any month correctly", () => {
    assert.deepEqual(monthRange("2026-01"), { start: "2026-01-01", endExclusive: "2026-02-01" });
    assert.deepEqual(monthRange("2026-11"), { start: "2026-11-01", endExclusive: "2026-12-01" });
  }],
  ["monthRange rejects garbage months", () => {
    assert.throws(() => monthRange("2026-13"));
    assert.throws(() => monthRange("2026-00"));
    assert.throws(() => monthRange("december"));
    assert.throws(() => monthRange("2026-1"));
  }],
  ["MONTH_RE accepts real months only", () => {
    assert.equal(MONTH_RE.test("2026-12"), true);
    assert.equal(MONTH_RE.test("2026-08"), true);
    assert.equal(MONTH_RE.test("2026-00"), false);
    assert.equal(MONTH_RE.test("2026-13"), false);
    assert.equal(MONTH_RE.test("2026-1"), false);
    assert.equal(MONTH_RE.test("2026-123"), false);
  }],
  ["mytCurrentMonth returns a valid YYYY-MM", () => {
    assert.match(mytCurrentMonth(), MONTH_RE);
  }],
  ["firstNameOf keeps only the first word", () => {
    assert.equal(firstNameOf("Aina binti Rahman"), "Aina");
    assert.equal(firstNameOf("Mei Ling"), "Mei");
    assert.equal(firstNameOf("  Farid  "), "Farid");
    assert.equal(firstNameOf(""), "A student");
    assert.equal(firstNameOf(null), "A student");
    assert.equal(firstNameOf(undefined), "A student");
  }],
  ["nameOfAuthUser prefers full_name, then name, then email, then fallback", () => {
    assert.equal(nameOfAuthUser({ user_metadata: { full_name: "Aina binti Rahman" } }), "Aina");
    assert.equal(nameOfAuthUser({ user_metadata: { name: "Mei Ling" } }), "Mei");
    assert.equal(nameOfAuthUser({ email: "aina@student.edu.my" }), "Aina");
    assert.equal(nameOfAuthUser(null), "A student");
    assert.equal(nameOfAuthUser({}), "A student");
  }],
  ["groupApprovedByDate groups by date and sorts dates ascending", () => {
    const names = new Map([["u1", "Aina"], ["u2", "Mei Ling"], ["u3", "Farid"]]);
    const rows = [
      { request_date: "2026-12-13", user_id: "u1" },
      { request_date: "2026-12-01", user_id: "u2" },
      { request_date: "2026-12-13", user_id: "u3" },
    ];
    assert.deepEqual(groupApprovedByDate(rows, names), [
      { date: "2026-12-01", names: ["Mei"] },
      { date: "2026-12-13", names: ["Aina", "Farid"] },
    ]);
  }],
  ["groupApprovedByDate falls back to a generic name for unknown users", () => {
    const rows = [{ request_date: "2026-12-13", user_id: "ghost" }];
    assert.deepEqual(groupApprovedByDate(rows, new Map()), [
      { date: "2026-12-13", names: ["A student"] },
    ]);
  }],
  ["groupApprovedByDate is empty for an empty month", () => {
    assert.deepEqual(groupApprovedByDate([], new Map()), []);
  }],
  ["nameOfAuthUser returns a saved display_name IN FULL", () => {
    assert.equal(nameOfAuthUser({ user_metadata: { display_name: "Nur Aina" } }), "Nur Aina");
    assert.equal(nameOfAuthUser({ user_metadata: { display_name: "Wei Ling" }, email: "wl@x.com" }), "Wei Ling");
  }],
  ["nameOfAuthUser keeps the old behaviour without display_name", () => {
    assert.equal(nameOfAuthUser({ user_metadata: { full_name: "Aina binti Rahman" } }), "Aina");
    assert.equal(nameOfAuthUser({ user_metadata: {}, email: "aina.rs@x.com" }), "Aina.rs");
    assert.equal(nameOfAuthUser(null), "A student");
  }],
  ["groupApprovedByDate: full display name with and without cover", () => {
    const rows = [
      // display_name rows are used verbatim (summary passes cover text too)
      { request_date: "2026-12-13", user_id: "u1", display_name: "Nur Aina" },
      { request_date: "2026-12-13", user_id: "u2", display_name: "Wei Ling (Carmen covering)" },
      // No display_name: old first-name behaviour from the names map.
      { request_date: "2026-12-14", user_id: "u3" },
    ];
    const names = new Map([["u3", "Farid bin Abu"]]);
    assert.deepEqual(groupApprovedByDate(rows, names), [
      { date: "2026-12-13", names: ["Nur Aina", "Wei Ling (Carmen covering)"] },
      { date: "2026-12-14", names: ["Farid"] },
    ]);
  }],
];

let failed = 0;
for (const [label, fn] of tests) {
  try {
    fn();
    console.log(`ok - ${label}`);
  } catch (e) {
    failed++;
    console.error(`FAIL - ${label}`);
    console.error(e);
  }
}
if (failed > 0) {
  console.error(`${failed} test(s) failed`);
  process.exit(1);
}
console.log(`${tests.length} boss-side tests passed`);
