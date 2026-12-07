import assert from "node:assert/strict";
import { gapsLabel, moveToWeek, weekOptions } from "./event-gaps";

const e = { date: "2026-12-14", start_time: "18:00", end_time: "23:00" };
assert.equal(gapsLabel(e), null);
assert.equal(gapsLabel({ ...e, end_time: "" }), "Needs an end time");
assert.equal(gapsLabel({ ...e, start_time: "" }), "Needs a start time");
assert.equal(gapsLabel({ ...e, start_time: "", end_time: "" }), "Needs a time");
assert.equal(gapsLabel({ date: "", start_time: "", end_time: "" }), "Needs a day and a time");

// Monday to Sunday keep their weekday, across a year end too
assert.equal(moveToWeek("2026-12-07", "2026-12-14"), "2026-12-14");
assert.equal(moveToWeek("2026-12-13", "2026-12-14"), "2026-12-20");
assert.equal(moveToWeek("2026-12-09", "2026-12-28"), "2026-12-30");
assert.equal(moveToWeek("2026-12-11", "2026-12-28"), "2027-01-01");
// "Nearest upcoming" read on a Wednesday splits a roster over two weeks; picking a week joins it again
assert.deepEqual(["2026-12-14", "2026-12-09"].map((d) => moveToWeek(d, "2026-12-07")), ["2026-12-07", "2026-12-09"]);
assert.equal(moveToWeek("", "2026-12-14"), "");

const weeks = weekOptions("2026-12-07");
assert.deepEqual(weeks.map((w) => w.value), ["2026-12-07", "2026-12-14", "2026-12-21", "2026-12-28", "2027-01-04"]);
assert.match(weeks[0].label, /^This week: 7 Dec/);
assert.match(weeks[1].label, /^Next week: 14 Dec/);

console.log("event-gaps tests passed");
