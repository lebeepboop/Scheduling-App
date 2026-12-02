// Runs with TZ=UTC to simulate a Vercel server: a 14:00 MYT class must export
// as DTSTART:...T060000Z (UTC), not 22:00.
import assert from "node:assert/strict";
import { buildIcs, mytToUtcParts } from "./ics";

process.env.TZ = "UTC";

const tests: [string, () => void][] = [
  ["14:00 MYT converts to 06:00 UTC (same day)", () => {
    assert.deepEqual(mytToUtcParts("2026-12-03", "14:00"), [2026, 12, 3, 6, 0]);
  }],
  ["00:30 MYT rolls back to the previous UTC day", () => {
    assert.deepEqual(mytToUtcParts("2026-12-03", "00:30"), [2026, 12, 2, 16, 30]);
  }],
  ["08:00 MYT is exactly midnight UTC", () => {
    assert.deepEqual(mytToUtcParts("2026-12-03", "08:00"), [2026, 12, 3, 0, 0]);
  }],
  ["ICS output for a 14:00 MYT class is DTSTART:...T060000Z under TZ=UTC", () => {
    const { value } = buildIcs([
      { id: "e1", kind: "class", title: "Data Structures", location: null, date: "2026-12-03", start_time: "14:00", end_time: "16:00" },
    ]);
    assert.ok(value, "ics value missing");
    assert.match(value, /DTSTART:20261203T060000Z/);
    assert.match(value, /DTEND:20261203T080000Z/);
  }],
  ["overnight shift 22:00–02:00 exports DTEND on the next day (18:00 UTC)", () => {
    const { value, skipped } = buildIcs([
      { id: "e2", kind: "shift", title: "Night shift", location: null, date: "2026-12-03", start_time: "22:00", end_time: "02:00" },
    ]);
    assert.ok(value, "ics value missing");
    assert.equal(skipped, 0);
    assert.match(value, /DTSTART:20261203T140000Z/);
    assert.match(value, /DTEND:20261203T180000Z/); // 02:00 MYT on Dec 4 = 18:00 UTC Dec 3
  }],
  ["an invalid row is skipped without failing the whole export", () => {
    const { value, skipped } = buildIcs([
      { id: "bad", kind: "class", title: "Broken", location: null, date: "not-a-date", start_time: "14:00", end_time: "16:00" },
      { id: "good", kind: "class", title: "Fine", location: null, date: "2026-12-03", start_time: "14:00", end_time: "16:00" },
    ]);
    assert.equal(skipped, 1);
    assert.ok(value, "ics value missing");
    assert.match(value, /Fine/);
    assert.doesNotMatch(value, /Broken/);
  }],
  ["a zero-length event (end == start) is skipped", () => {
    const { value, skipped } = buildIcs([
      { id: "zero", kind: "shift", title: "Zero", location: null, date: "2026-12-03", start_time: "10:00", end_time: "10:00" },
    ]);
    assert.equal(skipped, 1);
    assert.ok(value, "ics value missing");
    assert.doesNotMatch(value, /BEGIN:VEVENT/);
  }],
  ["Postgres HH:MM:SS times are accepted and normalised", () => {
    const { value, skipped } = buildIcs([
      { id: "e3", kind: "class", title: "Data Structures", location: null, date: "2026-12-03", start_time: "14:00:00", end_time: "16:00:00" },
    ]);
    assert.equal(skipped, 0);
    assert.ok(value, "ics value missing");
    assert.match(value, /DTSTART:20261203T060000Z/);
    assert.match(value, /DTEND:20261203T080000Z/);
  }],
  ["overnight shift with HH:MM:SS times exports DTEND on the next day", () => {
    const { value, skipped } = buildIcs([
      { id: "e4", kind: "shift", title: "Night shift", location: null, date: "2026-12-03", start_time: "22:00:00", end_time: "02:00:00" },
    ]);
    assert.equal(skipped, 0);
    assert.ok(value, "ics value missing");
    assert.match(value, /DTSTART:20261203T140000Z/);
    assert.match(value, /DTEND:20261203T180000Z/); // 02:00 MYT on Dec 4 = 18:00 UTC Dec 3
  }],
  ["a zero-length event with HH:MM:SS times is skipped", () => {
    const { skipped } = buildIcs([
      { id: "zero2", kind: "shift", title: "Zero", location: null, date: "2026-12-03", start_time: "10:00:00", end_time: "10:00:00" },
    ]);
    assert.equal(skipped, 1);
  }],
  ["an HH:MM:SS end exactly at midnight MYT rolls into the next UTC day", () => {
    const { value } = buildIcs([
      { id: "e5", kind: "shift", title: "Midnight close", location: null, date: "2026-12-03", start_time: "17:00:00", end_time: "00:00:00" },
    ]);
    assert.ok(value, "ics value missing");
    assert.match(value, /DTSTART:20261203T090000Z/);
    assert.match(value, /DTEND:20261203T160000Z/); // 00:00 MYT Dec 4 = 16:00 UTC Dec 3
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
console.log(`All ${tests.length} ics export tests passed`);
