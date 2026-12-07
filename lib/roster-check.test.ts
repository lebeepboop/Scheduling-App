import assert from "node:assert/strict";
import { checkRoster, type CheckRequest, type CheckShift } from "./roster-check";

const TODAY = "2026-12-12";

function req(overrides: Partial<CheckRequest>): CheckRequest {
  return {
    id: "r1",
    status: "approved",
    request_date: "2026-12-12",
    shift_event_id: null,
    responded_at: "2026-10-03T06:00:00+00:00",
    boss_name: "Mr Lim",
    ...overrides,
  };
}

function shift(overrides: Partial<CheckShift>): CheckShift {
  return {
    id: "s1",
    date: "2026-12-12",
    start_time: "18:00",
    end_time: "23:00",
    created_at: "2026-12-10T02:00:00+00:00", // roster posted after approval
    ...overrides,
  };
}

const tests: [string, () => void][] = [
  ["the original shift the request was about is approved off, never forgotten", () => {
    const R = req({ shift_event_id: "s1" });
    const result = checkRoster([R], [shift({ id: "s1" })], TODAY);
    assert.deepEqual(result.approvedOffShiftIds, ["s1"]);
    assert.deepEqual(result.forgotten, []);
  }],
  ["a shift rostered after approval is forgotten", () => {
    const result = checkRoster([req({})], [shift({})], TODAY);
    assert.deepEqual(result.approvedOffShiftIds, []);
    assert.equal(result.forgotten.length, 1);
    assert.equal(result.forgotten[0].request_id, "r1");
    assert.equal(result.forgotten[0].event_id, "s1");
    assert.equal(result.forgotten[0].date, "2026-12-12");
    assert.equal(result.forgotten[0].start_time, "18:00");
    assert.equal(result.forgotten[0].end_time, "23:00");
    assert.equal(result.forgotten[0].boss_name, "Mr Lim");
    assert.equal(result.forgotten[0].responded_at, "2026-10-03T06:00:00+00:00");
  }],
  ["a shift rostered before approval is not forgotten (no linked shift, single shift => approved off)", () => {
    const result = checkRoster(
      [req({})],
      [shift({ created_at: "2026-09-01T00:00:00+00:00" })],
      TODAY,
    );
    assert.deepEqual(result.forgotten, []);
    assert.deepEqual(result.approvedOffShiftIds, ["s1"]);
  }],
  ["a forgotten shift on a past date is not reported", () => {
    const result = checkRoster(
      [req({ request_date: "2026-12-01" })],
      [shift({ id: "s1", date: "2026-12-01" })],
      TODAY,
    );
    assert.deepEqual(result.forgotten, []);
    assert.deepEqual(result.approvedOffShiftIds, []);
  }],
  ["a forgotten shift dated today IS reported", () => {
    const result = checkRoster(
      [req({ request_date: TODAY })],
      [shift({ date: TODAY, created_at: "2026-12-12T00:00:00+00:00" })],
      TODAY,
    );
    assert.equal(result.forgotten.length, 1);
  }],
  ["pending requests do nothing", () => {
    const result = checkRoster([req({ status: "pending" })], [shift({})], TODAY);
    assert.deepEqual(result.approvedOffShiftIds, []);
    assert.deepEqual(result.forgotten, []);
  }],
  ["rejected requests do nothing", () => {
    const result = checkRoster([req({ status: "rejected" })], [shift({})], TODAY);
    assert.deepEqual(result.approvedOffShiftIds, []);
    assert.deepEqual(result.forgotten, []);
  }],
  ["with a linked shift, a second job's older shift that day is neither", () => {
    const R = req({ shift_event_id: "s1" });
    const result = checkRoster(
      [R],
      [
        shift({ id: "s1" }),
        shift({ id: "s2", created_at: "2026-09-01T00:00:00+00:00" }), // other job, older
      ],
      TODAY,
    );
    assert.deepEqual(result.approvedOffShiftIds, ["s1"]);
    assert.deepEqual(result.forgotten, []);
  }],
  ["with no linked shift, one older shift is approved off", () => {
    const result = checkRoster(
      [req({})],
      [shift({ created_at: "2026-09-01T00:00:00+00:00" })],
      TODAY,
    );
    assert.deepEqual(result.approvedOffShiftIds, ["s1"]);
    assert.deepEqual(result.forgotten, []);
  }],
  ["with no linked shift, two older shifts are neither", () => {
    const result = checkRoster(
      [req({})],
      [
        shift({ id: "s1", created_at: "2026-09-01T00:00:00+00:00" }),
        shift({ id: "s2", created_at: "2026-09-02T00:00:00+00:00" }),
      ],
      TODAY,
    );
    assert.deepEqual(result.approvedOffShiftIds, []);
    assert.deepEqual(result.forgotten, []);
  }],
  ["at most one warning per shift: the latest responded_at request wins", () => {
    const result = checkRoster(
      [
        req({ id: "r-old", responded_at: "2026-10-03T06:00:00+00:00", boss_name: "Mr Lim" }),
        req({ id: "r-new", responded_at: "2026-11-01T06:00:00+00:00", boss_name: "Mr Tan" }),
      ],
      [shift({ created_at: "2026-11-15T00:00:00+00:00" })],
      TODAY,
    );
    assert.equal(result.forgotten.length, 1);
    assert.equal(result.forgotten[0].request_id, "r-new");
    assert.equal(result.forgotten[0].boss_name, "Mr Tan");
  }],
  ["an approved-off shift is never also forgotten by another request", () => {
    const result = checkRoster(
      [
        req({ id: "r1", shift_event_id: "s1" }),
        req({ id: "r2", shift_event_id: null, responded_at: "2026-11-01T06:00:00+00:00", request_date: "2026-12-12" }),
      ],
      [shift({ id: "s1", created_at: "2026-11-20T00:00:00+00:00" })],
      TODAY,
    );
    assert.deepEqual(result.approvedOffShiftIds, ["s1"]);
    assert.deepEqual(result.forgotten, []);
  }],
  ["timestamp comparison is by time, not string: same instant in different timezones", () => {
    // responded 10:00 MYT = 02:00Z; shift created at the same instant but
    // written with an explicit +08:00 offset.
    const result = checkRoster(
      [req({ responded_at: "2026-10-03T02:00:00+00:00" })],
      [shift({ created_at: "2026-10-03T10:00:00+08:00" })],
      TODAY,
    );
    assert.deepEqual(result.forgotten, []);
    assert.deepEqual(result.approvedOffShiftIds, ["s1"]);
  }],
  ["requests for other days are ignored", () => {
    const result = checkRoster(
      [req({ request_date: "2026-12-20" })],
      [shift({ date: "2026-12-12" })],
      TODAY,
    );
    assert.deepEqual(result.approvedOffShiftIds, []);
    assert.deepEqual(result.forgotten, []);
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
console.log(`All ${tests.length} roster-check tests passed`);
