import assert from "node:assert/strict";
import { fallbackMessage, formatApprovalDate, approvalLinkLabel } from "./remind-message";

// "18:00:00" / "23:00:00" straight from a Postgres time column.
const START = "18:00:00";
const END = "23:00:00";
// Approved 17:30 UTC Dec 11 = 01:30 MYT Dec 12: the approval date must be
// Dec 12 in Malaysia, not the UTC date.
const APPROVED = "2026-12-11T17:30:00+00:00";

const tests: [string, () => void][] = [
  ["the fallback message contains the shift date exactly once (en)", () => {
    const msg = fallbackMessage("en", "Mr Lim", "2027-01-09", APPROVED, START, END);
    const count = msg.split("Sat, 9 Jan 2027").length - 1;
    assert.equal(count, 1);
    assert.ok(msg.includes("Mr Lim"));
  }],
  ["the fallback message contains the shift date exactly once (bm)", () => {
    const msg = fallbackMessage("bm", "Puan Aida", "2027-01-09", APPROVED, START, END);
    assert.equal(msg.split("Sat, 9 Jan 2027").length - 1, 1);
    assert.ok(msg.startsWith("Hai Puan Aida!"));
  }],
  ["the fallback message contains the shift date exactly once (manglish)", () => {
    const msg = fallbackMessage("manglish", "Boss Tan", "2027-01-09", APPROVED, START, END);
    assert.equal(msg.split("Sat, 9 Jan 2027").length - 1, 1);
    assert.ok(msg.includes("Thanks boss!"));
  }],
  ["times render as 6pm–11pm with no seconds, in all languages", () => {
    for (const lang of ["en", "bm", "manglish"] as const) {
      const msg = fallbackMessage(lang, "B", "2027-01-09", APPROVED, START, END);
      assert.ok(msg.includes("6pm–11pm"), `${lang} missing 6pm–11pm`);
      assert.ok(!msg.includes(":00"), `${lang} still has seconds`);
      assert.ok(!msg.includes("18:00"), `${lang} still has 24h time`);
    }
  }],
  ["the approval date rolls to the next day in Malaysia time, without a clock time", () => {
    const msg = fallbackMessage("en", "Mr Lim", "2027-01-09", APPROVED, START, END);
    assert.ok(msg.includes("approved on Sat, 12 Dec 2026"), msg);
    assert.ok(!msg.includes("17:30") && !msg.includes("1:30"), "approval shows a clock time");
    // Same request approved before 4pm UTC stays on the same MYT day.
    const msg2 = fallbackMessage("en", "Mr Lim", "2027-01-09", "2026-12-11T09:00:00+00:00", START, END);
    assert.ok(msg2.includes("approved on Fri, 11 Dec 2026"));
  }],
  ["the approval link label matches each language", () => {
    assert.equal(approvalLinkLabel("en"), "Your approval is here:");
    assert.equal(approvalLinkLabel("bm"), "Rekod kelulusan:");
    assert.equal(approvalLinkLabel("manglish"), "Your approval here ya:");
  }],
  ["formatApprovalDate formats a MYT-rolled date", () => {
    assert.equal(formatApprovalDate(APPROVED), "Sat, 12 Dec 2026");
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
console.log(`All ${tests.length} remind-message tests passed`);
