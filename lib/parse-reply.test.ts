import assert from "node:assert/strict";
import {
  flattenDayGroups,
  parseIlmuReply,
  nextDateOn,
  normalizeEventRow,
  parseReplyWithRetry,
  IlmuEmptyError,
  IlmuUnusableError,
  ReplyNotJsonError,
} from "./parse-reply";

const GOOD = {
  kind: "class",
  title: "TXL2063 Data Structures",
  location: "BK5 BLOCK C",
  date: "2026-12-14",
  start_time: "08:00",
  end_time: "10:00",
  repeats_weekly: true,
};
const SHIFT = {
  kind: "shift",
  title: "CARMEN — Shift 6PM-11PM",
  date: "2026-12-15",
  start_time: "18:00",
  end_time: "23:00",
};

const tests: [string, () => void][] = [
  ["plain array of events", () => {
    const r = parseIlmuReply([GOOD, SHIFT]);
    assert.equal(r.status, "ok");
    assert.equal(r.events.length, 2);
    assert.equal(r.events[0].kind, "class");
  }],
  ["a single event object on its own", () => {
    const r = parseIlmuReply(SHIFT);
    assert.equal(r.status, "ok");
    assert.equal(r.events.length, 1);
    assert.equal(r.events[0].title, "CARMEN — Shift 6PM-11PM");
  }],
  ["{events: [...]}", () => {
    const r = parseIlmuReply({ events: [GOOD] });
    assert.equal(r.status, "ok");
    assert.equal(r.events.length, 1);
  }],
  ["lists under other keys: schedule, shifts, classes, timetable, data", () => {
    for (const key of ["schedule", "shifts", "classes", "timetable", "data"]) {
      const r = parseIlmuReply({ [key]: [SHIFT] });
      assert.equal(r.status, "ok", `key ${key} should work`);
      assert.equal(r.events.length, 1);
    }
  }],
  ["several keys with event lists are joined", () => {
    const r = parseIlmuReply({ events: [GOOD], shifts: [SHIFT] });
    assert.equal(r.status, "ok");
    assert.equal(r.events.length, 2);
  }],
  ["day-grouped object: {days: [...]}", () => {
    const r = parseIlmuReply({
      days: [{ date: "2026-12-15", shifts: [{ staff: "CARMEN", time: "6PM - 11PM" }] }],
    });
    assert.equal(r.status, "ok");
    assert.equal(r.events.length, 1);
    assert.equal(r.events[0].start_time, "18:00");
  }],
  ["day-grouped object under an unknown key: {roster: [...]} and as a plain array", () => {
    const days = [{ date: "2026-12-15", shifts: [{ staff: "DINA", time: "9AM - 1PM" }] }];
    assert.equal(parseIlmuReply({ roster: days }).status, "ok");
    const asArray = parseIlmuReply(days);
    assert.equal(asArray.status, "ok");
    assert.equal(asArray.events[0].title.startsWith("DINA —"), true);
  }],
  ["an empty array is clearly empty (not retried)", () => {
    const r = parseIlmuReply([]);
    assert.equal(r.status, "empty");
    const r2 = parseIlmuReply({ events: [] });
    assert.equal(r2.status, "empty");
  }],
  ["a list under ANY key with at least one valid event works (roster)", () => {
    const r = parseIlmuReply({ roster: [SHIFT] });
    assert.equal(r.status, "ok");
    assert.equal(r.events.length, 1);
  }],
  ["unrelated lists are ignored (unknown layout)", () => {
    assert.equal(parseIlmuReply({ notes: ["buy marker", "call boss"] }).status, "unknown");
    assert.equal(parseIlmuReply({ notes: ["x"], events: [] }).status, "empty");
  }],
  ["several event lists are joined WITHOUT duplicates", () => {
    const r = parseIlmuReply({ events: [GOOD, SHIFT], schedule: [GOOD, SHIFT] });
    assert.equal(r.status, "ok");
    assert.equal(r.events.length, 2);
  }],
  ["an unknown layout is marked for retry", () => {
    assert.equal(parseIlmuReply({ foo: "bar" }).status, "unknown");
    assert.equal(parseIlmuReply("just a string").status, "unknown");
    assert.equal(parseIlmuReply(null).status, "unknown");
  }],
  ["unreadable days and times become blank; rows with no kind are dropped", () => {
    const r = parseIlmuReply([
      GOOD,
      { kind: "class", title: "Broken", date: "12/12", start_time: "8:00", end_time: "10:00" },
      { kind: "shift", title: "Bad time", date: "2026-12-15", start_time: "18:00", end_time: "25:00" },
      { title: "No kind", date: "2026-12-15", start_time: "08:00", end_time: "09:00" },
    ]);
    assert.equal(r.status, "ok");
    assert.deepEqual(r.events.map((e) => [e.date, e.start_time, e.end_time]), [
      ["2026-12-14", "08:00", "10:00"],
      ["", "08:00", "10:00"],
      ["2026-12-15", "18:00", ""],
    ]);
    assert.equal(r.rowCount, 4);
  }],
  ["missing day and times are kept as blanks, not dropped", () => {
    const r = parseIlmuReply({ events: [{ kind: "shift", title: "AINA — Shift", date: null, start_time: null }] });
    assert.equal(r.status, "ok");
    assert.deepEqual(r.events, [{ kind: "shift", title: "AINA — Shift", date: "", start_time: "", end_time: "" }]);
    assert.equal(normalizeEventRow({ ...SHIFT, date: "2026-02-31" })?.date, "");
  }],
  ["a weekday without a date becomes the next such day, in English or Malay", () => {
    const monday = "2026-12-07";
    assert.equal(nextDateOn("Monday", monday), "2026-12-07");
    assert.equal(nextDateOn("ISN", monday), "2026-12-07");
    assert.equal(nextDateOn("Selasa", monday), "2026-12-08");
    assert.equal(nextDateOn("sun", monday), "2026-12-13");
    assert.equal(nextDateOn("Tuesday", "2026-12-30"), "2027-01-05");
    assert.equal(nextDateOn("someday", monday), "");
    assert.equal(nextDateOn(null, monday), "");
    const r = normalizeEventRow({ ...SHIFT, date: null, weekday: "Wed" });
    assert.equal(r?.weekday_only, true);
    assert.equal(new Date(`${r?.date}T00:00:00Z`).getUTCDay(), 3);
  }],
  ["a real date wins over a weekday", () => {
    const r = normalizeEventRow({ ...SHIFT, weekday: "Wed" });
    assert.equal(r?.date, SHIFT.date);
    assert.equal(r?.weekday_only, undefined);
  }],
  ["day groups: a lone start time is kept, OFF and - are skipped", () => {
    const out = flattenDayGroups([
      { date: "2026-12-15", shifts: ["6PM", "OFF", "-", "MC", "Full day"].map((time) => ({ staff: "AINA", time })) },
    ]);
    assert.deepEqual(out.map((e) => [e.start_time, e.end_time]), [["18:00", ""], ["", ""]]);
  }],
  ["time formats: 9:00, 09:00:00, and a null location", () => {
    const r = parseIlmuReply([
      { ...GOOD, start_time: "9:00", end_time: "09:00:00", location: null },
      { ...SHIFT, start_time: "9:00", end_time: "10:00:00" },
    ]);
    assert.equal(r.status, "ok");
    assert.equal(r.events[0].start_time, "09:00");
    assert.equal(r.events[0].end_time, "09:00");
    assert.equal(r.events[0].location, undefined); // null location = missing
    assert.equal(r.events[1].end_time, "10:00");
  }],
  ["normalizeEventRow: garbage kind, uppercase kind, non-boolean repeats_weekly", () => {
    assert.equal(normalizeEventRow({ ...GOOD, kind: "tutorial" }), null);
    assert.equal(normalizeEventRow({ ...GOOD, kind: "CLASS" })?.kind, "class");
    assert.equal(normalizeEventRow({ ...GOOD, repeats_weekly: "yes" })?.repeats_weekly, undefined);
    assert.equal(normalizeEventRow({ ...GOOD, repeats_weekly: true })?.repeats_weekly, true);
  }],
  ["flattenDayGroups skips OFF cells and notes stay in the title", () => {
    const out = flattenDayGroups([
      { date: "2026-12-15", shifts: [{ staff: "CARMEN", time: null }, { staff: "DINA", time: "9AM-1PM", note: "Event" }] },
    ]);
    assert.equal(out.length, 1);
    assert.ok(out[0].title.includes("Event"));
  }],
  ["roster time shorthand 1130AM - 730PM gives 11:30 and 19:30", () => {
    const out = flattenDayGroups([{ date: "2026-12-15", shifts: [{ staff: "AINA", time: "1130AM - 730PM" }] }]);
    assert.equal(out[0].start_time, "11:30");
    assert.equal(out[0].end_time, "19:30");
  }],
  ["11:30AM - 7:30PM gives 11:30 and 19:30", () => {
    const out = flattenDayGroups([{ date: "2026-12-15", shifts: [{ staff: "AINA", time: "11:30AM - 7:30PM" }] }]);
    assert.equal(out[0].start_time, "11:30");
    assert.equal(out[0].end_time, "19:30");
  }],
  ["6PM - 11PM gives 18:00 and 23:00", () => {
    const out = flattenDayGroups([{ date: "2026-12-15", shifts: [{ staff: "AINA", time: "6PM - 11PM" }] }]);
    assert.equal(out[0].start_time, "18:00");
    assert.equal(out[0].end_time, "23:00");
  }],
  ["1130-1930 gives 11:30 and 19:30 (24-hour)", () => {
    const out = flattenDayGroups([{ date: "2026-12-15", shifts: [{ staff: "AINA", time: "1130-1930" }] }]);
    assert.equal(out[0].start_time, "11:30");
    assert.equal(out[0].end_time, "19:30");
  }],
  ["11.30am - 7.30pm gives 11:30 and 19:30", () => {
    const out = flattenDayGroups([{ date: "2026-12-15", shifts: [{ staff: "AINA", time: "11.30am - 7.30pm" }] }]);
    assert.equal(out[0].start_time, "11:30");
    assert.equal(out[0].end_time, "19:30");
  }],
  ["6-11PM inherits the range's PM", () => {
    const out = flattenDayGroups([{ date: "2026-12-15", shifts: [{ staff: "AINA", time: "6-11PM" }] }]);
    assert.equal(out[0].start_time, "18:00");
    assert.equal(out[0].end_time, "23:00");
  }],
  ["11-7PM keeps the 24-hour start (11:00-19:00)", () => {
    const out = flattenDayGroups([{ date: "2026-12-15", shifts: [{ staff: "AINA", time: "11-7PM" }] }]);
    assert.equal(out[0].start_time, "11:00");
    assert.equal(out[0].end_time, "19:00");
  }],
  ["1175AM is left blank (impossible minutes)", () => {
    const out = flattenDayGroups([{ date: "2026-12-15", shifts: [{ staff: "AINA", time: "1175AM - 730PM" }] }]);
    assert.deepEqual([out[0].start_time, out[0].end_time], ["", "19:30"]);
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
console.log(`All ${tests.length} parse-reply tests passed`);

/* ------------------------------------------------------------------ */
/* Retry rule with a fake ask                                          */
/* ------------------------------------------------------------------ */

const retryTests: [string, () => Promise<void>][] = [
  ["bad then good works, and ILMU was asked twice", async () => {
    let calls = 0;
    const events = await parseReplyWithRetry(async () => {
      calls++;
      return calls === 1 ? { oops: true } : { events: [SHIFT] };
    });
    assert.equal(events.length, 1);
    assert.equal(calls, 2);
  }],
  ["not-JSON then good works", async () => {
    let calls = 0;
    const events = await parseReplyWithRetry(async () => {
      calls++;
      if (calls === 1) throw new ReplyNotJsonError("prose");
      return { events: [SHIFT] };
    });
    assert.equal(events.length, 1);
    assert.equal(calls, 2);
  }],
  ["bad twice fails with IlmuUnusableError", async () => {
    let calls = 0;
    await assert.rejects(
      () =>
        parseReplyWithRetry(async () => {
          calls++;
          return { oops: true };
        }),
      IlmuUnusableError,
    );
    assert.equal(calls, 2);
  }],
  ["rows but none valid retries once, then fails", async () => {
    let calls = 0;
    await assert.rejects(
      () =>
        parseReplyWithRetry(async () => {
          calls++;
          return [{ title: "No kind", date: "2026-12-14", start_time: "08:00", end_time: "09:00" }];
        }),
      IlmuUnusableError,
    );
    assert.equal(calls, 2);
  }],
  ["an empty list is asked only once and never retried", async () => {
    let calls = 0;
    await assert.rejects(
      () =>
        parseReplyWithRetry(async () => {
          calls++;
          return { events: [] };
        }),
      IlmuEmptyError,
    );
    assert.equal(calls, 1);
  }],
  ["a truncated reply (max_tokens) is never retried", async () => {
    let calls = 0;
    await assert.rejects(
      () =>
        parseReplyWithRetry(async () => {
          calls++;
          throw new Error("stop_reason max_tokens — should not be retried by this layer");
        }),
      (e: unknown) => e instanceof Error && e.message.includes("max_tokens"),
    );
    assert.equal(calls, 1);
  }],
];

void (async () => {
for (const [name, fn] of retryTests) {
  try {
    await fn();
    console.log(`ok - ${name}`);
  } catch (err) {
    console.error(`FAIL - ${name}`);
    throw err;
  }
}
console.log(`All ${retryTests.length} retry-rule tests passed`);
})();
