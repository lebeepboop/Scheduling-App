import assert from "node:assert/strict";
import {
  normalizeStaffName,
  generateJoinCode,
  isWorkplaceOwner,
  canDecideRequest,
  canSaveRequestToWorkplace,
  canJoinAsStaff,
} from "./workplace-rules";

const tests: [string, () => void][] = [
  ["staff names normalise case and extra spaces", () => {
    assert.equal(normalizeStaffName("  Nur   Aina "), "nur aina");
    assert.equal(normalizeStaffName("NUR AINA"), "nur aina");
    assert.equal(normalizeStaffName("Nur Aina") === normalizeStaffName("NUR   AINA"), true);
    assert.notEqual(normalizeStaffName("Aina"), normalizeStaffName("Aina S"));
  }],
  ["join codes are long, unique-looking and URL-safe", () => {
    const a = generateJoinCode();
    const b = generateJoinCode();
    assert.ok(a.length >= 24, `code too short: ${a}`);
    assert.match(a, /^[A-Za-z0-9_-]+$/);
    assert.notEqual(a, b);
  }],
  ["boss permission comes only from owner_id", () => {
    const wp = { owner_id: "boss-1" };
    assert.equal(isWorkplaceOwner(wp, "boss-1"), true);
    assert.equal(isWorkplaceOwner(wp, "other-boss"), false); // another boss
    assert.equal(isWorkplaceOwner(wp, "student-1"), false); // a student
    assert.equal(isWorkplaceOwner(null, "boss-1"), false); // missing row
  }],
  ["a decision is possible only while pending", () => {
    assert.equal(canDecideRequest("pending"), true);
    assert.equal(canDecideRequest("approved"), false);
    assert.equal(canDecideRequest("rejected"), false);
  }],
  ["requests may carry a workplace only when the student is a member", () => {
    assert.equal(canSaveRequestToWorkplace(null, false), true); // no workplace
    assert.equal(canSaveRequestToWorkplace("wp1", true), true);
    assert.equal(canSaveRequestToWorkplace("wp1", false), false); // not a member
  }],
  ["a boss cannot join their own workplace as staff", () => {
    const wp = { owner_id: "boss-1" };
    assert.equal(canJoinAsStaff(wp, "boss-1"), false);
    assert.equal(canJoinAsStaff(wp, "student-1"), true);
    assert.equal(canJoinAsStaff(null, "student-1"), false);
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
console.log(`All ${tests.length} workplace-rule tests passed`);
