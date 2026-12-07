import assert from "node:assert/strict";
import { addMonths, dayForKey, formatDayLong, monthWeeks, weekdayIndex } from "./month-grid";

const tests: [string, () => void][] = [
  ["December 2026 starts on a Tuesday and shows whole weeks", () => {
    const w = monthWeeks("2026-12");
    assert.equal(w.length, 5);
    assert.deepEqual(w[0], ["2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06"]);
    assert.equal(w[4][6], "2027-01-03");
  }],
  ["months that need 4 and 6 weeks", () => {
    assert.equal(monthWeeks("2027-02").length, 4); // Mon 1 to Sun 28 Feb
    assert.equal(monthWeeks("2026-08").length, 6); // starts on a Saturday
  }],
  ["every day of every month appears once, under its weekday", () => {
    for (let m = "2026-01"; m < "2029-01"; m = addMonths(m, 1)) {
      const days = monthWeeks(m).flat();
      assert.equal(new Set(days).size, days.length);
      const own = days.filter((d) => d.startsWith(m)).length;
      const [y, mo] = m.split("-").map(Number);
      assert.equal(own, new Date(Date.UTC(y, mo, 0)).getUTCDate());
      days.forEach((d, i) => assert.equal(weekdayIndex(d), i % 7));
    }
  }],
  ["changing month crosses the year both ways", () => {
    assert.equal(addMonths("2026-12", 1), "2027-01");
    assert.equal(addMonths("2027-01", -1), "2026-12");
  }],
  ["arrow keys move by day and week, across months", () => {
    assert.equal(dayForKey("2026-12-31", "ArrowRight"), "2027-01-01");
    assert.equal(dayForKey("2026-12-03", "ArrowUp"), "2026-11-26");
    assert.equal(dayForKey("2026-12-03", "Enter"), null);
  }],
  ["day names", () => assert.match(formatDayLong("2026-12-08"), /^Tuesday,? 8 December$/)],
];

for (const [name, fn] of tests) {
  fn();
  console.log(`ok - ${name}`);
}
console.log(`${tests.length} month-grid tests passed`);
