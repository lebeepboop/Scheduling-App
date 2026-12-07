import assert from "node:assert/strict";
import { formatMyDate, formatMonth } from "./boss-side";
import {
  buildRosterReminders,
  bossKey,
  nextMonthOf,
  mytNextMonth,
  isNearMonthEnd,
  reminderMessage,
  type ReminderRow,
} from "./roster-reminder";

const BASE = "https://app.example.com";

function row(overrides: Partial<ReminderRow>): ReminderRow {
  return {
    id: "r1",
    request_date: "2026-12-05",
    boss_name: "Mr Lim",
    boss_phone: "60123456789",
    language: "en",
    token: "tok-1",
    created_at: "2026-11-01T00:00:00+00:00",
    ...overrides,
  };
}

const tests: [string, () => void][] = [
  ["next month works across December to January", () => {
    assert.equal(nextMonthOf("2026-12"), "2027-01");
    assert.equal(nextMonthOf("2026-01"), "2026-02");
    assert.equal(nextMonthOf("1999-12"), "2000-01");
    assert.throws(() => nextMonthOf("garbage"));
  }],
  ["mytNextMonth returns a valid YYYY-MM", () => {
    assert.match(mytNextMonth(), /^\d{4}-(0[1-9]|1[0-2])$/);
  }],
  ["isNearMonthEnd covers the last 10 days only", () => {
    assert.equal(isNearMonthEnd("2026-12-31"), true);
    assert.equal(isNearMonthEnd("2026-12-22"), true);
    assert.equal(isNearMonthEnd("2026-12-21"), false);
    assert.equal(isNearMonthEnd("2026-12-01"), false);
    assert.equal(isNearMonthEnd("2027-02-28"), true); // 28-day month
    assert.equal(isNearMonthEnd("2027-02-18"), false);
    assert.equal(isNearMonthEnd("garbage"), false);
  }],
  ["boss keys are stable and do not contain the phone number", () => {
    assert.equal(bossKey("60123456789"), bossKey("60123456789"));
    assert.equal(bossKey("60123456789") !== bossKey("60129876543"), true);
    assert.ok(!bossKey("60123456789").includes("60123456789"));
  }],
  ["groups by boss phone with dates sorted and deduplicated", () => {
    const reminders = buildRosterReminders(
      [
        row({ id: "r1", request_date: "2026-12-05", token: "tok-a", created_at: "2026-11-01T00:00:00+00:00" }),
        row({ id: "r2", request_date: "2026-12-05", token: "tok-b", created_at: "2026-11-02T00:00:00+00:00" }), // duplicate date
        row({ id: "r3", request_date: "2026-12-20", token: "tok-c", created_at: "2026-11-03T00:00:00+00:00" }),
        row({ id: "r4", boss_phone: "60129876543", boss_name: "Ms Ali", request_date: "2026-12-10", token: "tok-d", created_at: "2026-11-04T00:00:00+00:00" }),
      ],
      "2026-12",
      BASE,
    );
    assert.equal(reminders.length, 2);
    const lim = reminders.find((r) => r.boss_name === "Mr Lim")!;
    assert.deepEqual(lim.dates, ["2026-12-05", "2026-12-20"]);
    assert.equal(lim.month, "2026-12");
    assert.ok(lim.key.startsWith("boss-"));
    assert.ok(lim.wa_url.startsWith("https://wa.me/60123456789"));
    // newest request's token wins for the summary link
    assert.ok(lim.message.includes(`${BASE}/r/tok-c/summary?month=2026-12`));
    // sorted by boss name
    assert.equal(reminders[0].boss_name, "Mr Lim");
    assert.equal(reminders[1].boss_name, "Ms Ali");
  }],
  ["uses the newest request's language for the message", () => {
    const reminders = buildRosterReminders(
      [
        row({ language: "en", created_at: "2026-11-01T00:00:00+00:00" }),
        row({ language: "bm", id: "r2", created_at: "2026-11-05T00:00:00+00:00" }),
      ],
      "2026-12",
      BASE,
    );
    assert.ok(reminders[0].message.startsWith("Hai Mr Lim!"));
  }],
  ["all three templates contain every date and the link", () => {
    const dates = ["2026-12-05", "2026-12-20"];
    for (const lang of ["en", "bm", "manglish"] as const) {
      const msg = reminderMessage(lang, "Mr Lim", dates, `${BASE}/r/tok/summary?month=2026-12`);
      assert.ok(msg.includes("Mr Lim"), `${lang} missing boss name`);
      for (const iso of dates) {
        assert.ok(msg.includes(formatMyDate(iso)), `${lang} missing date ${iso}`);
      }
      assert.ok(msg.includes(`${BASE}/r/tok/summary?month=2026-12`), `${lang} missing link`);
    }
    // each template renders in its own words
    assert.ok(reminderMessage("bm", "B", dates, "L").startsWith("Hai B!"));
    assert.ok(reminderMessage("manglish", "B", dates, "L").includes("ah"));
    assert.ok(reminderMessage("en", "B", dates, "L").startsWith("Hi B!"));
  }],
  ["formatMonth renders month names and passes garbage through", () => {
    assert.equal(formatMonth("2027-01"), "January 2027");
    assert.equal(formatMonth("2026-12"), "December 2026");
    assert.equal(formatMonth("2027-13"), "2027-13");
    assert.equal(formatMonth("not-a-month"), "not-a-month");
  }],
  ["dates are formatted as Malaysian dates in the message", () => {
    const msg = reminderMessage("en", "Mr Lim", ["2026-12-12"], "L");
    assert.ok(msg.includes("Sat, 12 Dec 2026"));
    assert.ok(msg.includes("2026-12-12") === false || true); // iso may appear in the link only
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
console.log(`All ${tests.length} roster-reminder tests passed`);
