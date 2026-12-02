import assert from "node:assert/strict";
import { findClashes, overlaps } from "./clash";
import type { Event } from "./types";

function ev(kind: "class" | "shift", date: string, start: string, end: string, title?: string): Event {
  return { id: `${kind}-${start}-${end}-${date}`, kind, title: title ?? kind, date, start_time: start, end_time: end };
}

const tests: [string, () => void][] = [
  ["overlapping class/shift on same day is a clash", () => {
    const clashes = findClashes([ev("class", "2026-12-03", "14:00", "16:00"), ev("shift", "2026-12-03", "13:00", "18:00")]);
    assert.equal(clashes.length, 1);
    assert.equal(clashes[0].classEvent.start_time, "14:00");
    assert.equal(clashes[0].shiftEvent.start_time, "13:00");
  }],
  ["touching ranges are NOT a clash (class ends exactly when shift starts)", () => {
    const clashes = findClashes([ev("class", "2026-12-03", "14:00", "16:00"), ev("shift", "2026-12-03", "16:00", "20:00")]);
    assert.equal(clashes.length, 0);
  }],
  ["same times on different dates are NOT a clash", () => {
    const clashes = findClashes([ev("class", "2026-12-03", "14:00", "16:00"), ev("shift", "2026-12-04", "15:00", "17:00")]);
    assert.equal(clashes.length, 0);
  }],
  ["class/class overlap is NOT a clash", () => {
    const clashes = findClashes([ev("class", "2026-12-03", "08:00", "10:00"), ev("class", "2026-12-03", "09:00", "11:00")]);
    assert.equal(clashes.length, 0);
  }],
  ["shift inside class, and multiple pairs, are all reported", () => {
    const clashes = findClashes([
      ev("class", "2026-12-03", "14:00", "16:00", "A"),
      ev("shift", "2026-12-03", "14:30", "15:30", "B"),
      ev("class", "2026-12-04", "09:00", "11:00", "C"),
      ev("shift", "2026-12-04", "10:59", "12:00", "D"),
    ]);
    assert.equal(clashes.length, 2);
  }],
  ["empty input returns empty", () => {
    assert.deepEqual(findClashes([]), []);
  }],
  ["overlaps helper boundary cases", () => {
    assert.equal(overlaps("14:00", "16:00", "15:00", "17:00"), true);
    assert.equal(overlaps("14:00", "16:00", "16:00", "17:00"), false);
    assert.equal(overlaps("14:00", "16:00", "13:00", "14:00"), false);
    assert.equal(overlaps("14:00", "16:00", "00:00", "23:59"), true);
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
console.log(`All ${tests.length} clash tests passed`);
