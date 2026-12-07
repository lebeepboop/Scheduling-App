import assert from "node:assert/strict";
import { rosterDayOptions } from "./roster-days";

const labels = (...a: Parameters<typeof rosterDayOptions>) => rosterDayOptions(...a).map((o) => o.label);

// Monday to Sunday: weekday names, valued by the real date
const week = rosterDayOptions("2026-12-07", "2026-12-13", "2026-12-07");
assert.deepEqual(week.map((o) => o.label), ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]);
assert.equal(week[2].value, "2026-12-09");

// Starting midweek
assert.deepEqual(labels("2026-12-10", "2026-12-12", "2026-12-10"), ["Thursday", "Friday", "Saturday"]);

// Over 7 days: the date is added, across a month and year end
const long = rosterDayOptions("2026-12-28", "2027-01-06", "2027-01-01");
assert.equal(long.length, 10);
assert.match(long[0].label, /^Monday, 28 Dec/);
assert.deepEqual([long[4].value, long[4].label], ["2027-01-01", "Friday, 1 Jan"]);

// Outside the roster dates: kept, and says so
const outside = rosterDayOptions("2026-12-07", "2026-12-13", "2026-12-21");
assert.deepEqual(outside[0], { value: "2026-12-21", label: "Monday, 21 Dec (outside roster dates)" });
assert.equal(outside.length, 8);

// Nothing chosen, missing dates, backwards dates, very long ranges
assert.equal(labels("2026-12-07", "2026-12-13", "")[0], "Choose a day");
assert.deepEqual(labels("", "2026-12-13", ""), ["Choose a day"]);
assert.equal(labels("2026-12-13", "2026-12-07", "2026-12-10").length, 1);
assert.equal(labels("2026-12-07", "2036-12-07", "2026-12-07").length, 31);

console.log("roster-days tests passed");
