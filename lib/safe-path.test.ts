import assert from "node:assert/strict";
import { safeNextPath, calendarNextUrl, redirectAfterSignIn } from "./safe-path";

const tests: [string, () => void][] = [
  ["accepts plain paths", () => {
    assert.equal(safeNextPath("/requests"), "/requests");
    assert.equal(safeNextPath("/calendar?next=/review"), "/calendar?next=/review");
    assert.equal(safeNextPath("/import"), "/import");
  }],
  ["rejects other-site and tricky values", () => {
    assert.equal(safeNextPath("//other.com"), null);
    assert.equal(safeNextPath("/\\other.com"), null);
    assert.equal(safeNextPath("https://other.com"), null);
    assert.equal(safeNextPath("javascript:alert(1)"), null);
    assert.equal(safeNextPath("/x\\y"), null);
    assert.equal(safeNextPath("other.com/x"), null);
    assert.equal(safeNextPath(""), null);
    assert.equal(safeNextPath(null), null);
    assert.equal(safeNextPath(undefined), null);
    assert.equal(safeNextPath(["/requests"]), null);
  }],
  ["rejects control characters that browsers strip before resolving", () => {
    assert.equal(safeNextPath("/x\tevilsite.example"), null); // tab
    assert.equal(safeNextPath("/x\nevilsite.example"), null); // newline
    assert.equal(safeNextPath("/x\revilsite.example"), null); // carriage return
    assert.equal(safeNextPath("/x\0y"), null);
  }],
  ["accepts ordinary paths with spaces or query strings", () => {
    assert.equal(safeNextPath("/requests?filter=pending"), "/requests?filter=pending");
  }],
  ["calendarNextUrl encodes a safe next, else plain /calendar", () => {
    assert.equal(calendarNextUrl("/review"), `/calendar?next=${encodeURIComponent("/review")}`);
    assert.equal(calendarNextUrl("//other.com"), "/calendar");
    assert.equal(calendarNextUrl(undefined), "/calendar");
  }],
  ["redirectAfterSignIn honours safe next, else /calendar", () => {
    assert.equal(redirectAfterSignIn("/import"), "/import");
    assert.equal(redirectAfterSignIn("//other.com"), "/calendar");
    assert.equal(redirectAfterSignIn(undefined), "/calendar");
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
console.log(`All ${tests.length} safe-path tests passed`);
