import assert from "node:assert/strict";
import { isOverdue, tokenExpired, NUDGE_AFTER_DAYS, LINK_VALID_DAYS } from "./requests";

// A request created 9am MYT on 2026-12-03 (= 01:00 UTC).
const createdDec3 = "2026-12-03T01:00:00+00:00";

const tests: [string, () => void][] = [
  [`NUDGE_AFTER_DAYS defaults to 2`, () => {
    assert.equal(NUDGE_AFTER_DAYS, 2);
  }],
  [`LINK_VALID_DAYS defaults to 30`, () => {
    assert.equal(LINK_VALID_DAYS, 30);
  }],
  ["fresh pending request is not overdue", () => {
    assert.equal(isOverdue({ status: "pending", created_at: createdDec3 }, "2026-12-04"), false);
  }],
  [`pending request ${NUDGE_AFTER_DAYS} days later IS overdue`, () => {
    assert.equal(isOverdue({ status: "pending", created_at: createdDec3 }, "2026-12-05"), true);
  }],
  ["pending request the day before the threshold is not overdue", () => {
    assert.equal(isOverdue({ status: "pending", created_at: createdDec3 }, "2026-12-04"), false);
  }],
  ["approved request is never overdue even when old", () => {
    assert.equal(isOverdue({ status: "approved", created_at: "2026-01-01T00:00:00+00:00" }, "2026-12-04"), false);
  }],
  ["rejected request is never overdue", () => {
    assert.equal(isOverdue({ status: "rejected", created_at: "2026-01-01T00:00:00+00:00" }, "2026-12-04"), false);
  }],
  // created 23:00 MYT Dec 3 = 15:00 UTC Dec 3; MYT date is Dec 3.
  ["created late MYT evening still counts that MYT day", () => {
    assert.equal(isOverdue({ status: "pending", created_at: "2026-12-03T15:00:00+00:00" }, "2026-12-05"), true);
    assert.equal(isOverdue({ status: "pending", created_at: "2026-12-03T15:00:00+00:00" }, "2026-12-04"), false);
  }],
  // created 00:30 MYT Dec 4 = 16:30 UTC Dec 3; MYT date rolls to Dec 4.
  ["created just after MYT midnight rolls to the next MYT day", () => {
    assert.equal(isOverdue({ status: "pending", created_at: "2026-12-03T16:30:00+00:00" }, "2026-12-06"), true);
    assert.equal(isOverdue({ status: "pending", created_at: "2026-12-03T16:30:00+00:00" }, "2026-12-05"), false);
  }],
  [`token expires ${LINK_VALID_DAYS} days after creation`, () => {
    assert.equal(tokenExpired(createdDec3, null, "2027-01-02"), true);
  }],
  ["token the day before expiry is still valid", () => {
    assert.equal(tokenExpired(createdDec3, null, "2027-01-01"), false);
  }],
  ["token expiry ignores status", () => {
    assert.equal(tokenExpired("2026-01-01T00:00:00+00:00", null, "2026-12-04"), true);
  }],
  ["request_date two months after creation is still valid on that date", () => {
    // Created Oct 1 for Dec 1: expiry runs from Dec 1, so Dec 1 itself works.
    assert.equal(
      tokenExpired("2026-10-01T01:00:00+00:00", "2026-12-01", "2026-12-01"),
      false,
    );
  }],
  ["request_date before creation counts from creation", () => {
    assert.equal(
      tokenExpired("2026-12-03T01:00:00+00:00", "2026-11-20", "2027-01-02"),
      true,
    );
    assert.equal(
      tokenExpired("2026-12-03T01:00:00+00:00", "2026-11-20", "2027-01-01"),
      false,
    );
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
console.log(`All ${tests.length} request-logic tests passed`);
