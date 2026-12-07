import assert from "node:assert/strict";
import { createRosterHandler } from "@/pages/api/boss/roster";
import { FakeSupabase, fakeReq, fakeRes, type FakeCall } from "./fake-supabase";
import { matchMember } from "./workplace-roster";

// Runs the real /api/boss/roster handler against a fake Supabase client.

const WP = { id: "11111111-1111-4111-8111-111111111111", owner_id: "boss", name: "Tealive", boss_name: "Mr Lim", boss_phone: "60123456789", join_code: "c" };
const AINA = "22222222-2222-4222-8222-222222222222";
const OUTSIDER = "33333333-3333-4333-8333-333333333333";
const MEMBERS = [{ id: AINA, user_id: "student-1", staff_name: "Aina" }];

const shift = (o: object = {}) => ({ member_id: AINA, staff_name: "AINA", date: "2027-01-12", start_time: "18:00", end_time: "23:00", ...o });
const roster = (o: object = {}) => ({ action: "check", workplace_id: WP.id, start: "2027-01-11", end: "2027-01-17", shifts: [shift()], ...o });

interface World {
  viewer?: string | null;
  off?: any[];
  classes?: any[];
  published?: any[];
  rpcError?: string;
  queryError?: string; // table that fails
}

async function call(w: World, body: any, method = "POST", query: any = {}) {
  const calls: FakeCall[] = [];
  const rpcs: any[] = [];
  const viewer = w.viewer === undefined ? "boss" : w.viewer;
  const db = new FakeSupabase(
    (c) => {
      calls.push(c);
      if (w.queryError === c.table) return { data: null, error: { message: "secret db detail" } };
      if (c.table === "workplace_members") return { data: MEMBERS, error: null };
      if (c.table === "requests") return { data: w.off ?? [], error: null };
      if (c.table === "events") return { data: w.classes ?? [], error: null };
      return { data: w.published ?? [], error: null };
    },
    (name, args) => {
      rpcs.push({ name, args });
      return w.rpcError ? { data: null, error: { message: w.rpcError } } : { data: args.p_shifts.length, error: null };
    },
  );
  // RLS: only the owner's own client can see the workplace row.
  const client = new FakeSupabase(() => ({ data: viewer === "boss" ? WP : null, error: null }));
  const handler = createRosterHandler({
    requireUser: async () => (viewer ? ({ user: { id: viewer }, client } as any) : null),
    getDb: () => db as any,
  });
  const res = fakeRes();
  await handler(fakeReq({ method, body, query }), res);
  return { status: res.statusCode, body: res.body, calls, rpcs };
}

const texts = (r: any) => r.body.warnings.map((w: any) => w.text);

const tests: [string, () => Promise<void> | void][] = [
  ["signed out, students and other bosses are refused", async () => {
    assert.equal((await call({ viewer: null }, roster())).status, 401);
    for (const viewer of ["student-1", "other-boss"]) {
      const r = await call({ viewer }, roster({ action: "publish" }));
      assert.equal(r.status, 404);
      assert.equal(r.calls.length + r.rpcs.length, 0);
    }
  }],
  ["names match whole names only, ignoring case and spaces", () => {
    const members = [{ id: "a", staff_name: "Aina  Sofea" }, { id: "b", staff_name: "AINA" }];
    assert.equal(matchMember(" aina sofea ", members), "a");
    assert.equal(matchMember("Aina", members), "b");
    assert.equal(matchMember("Sofea", members), null);
    assert.equal(matchMember("", members), null);
  }],
  ["a clean roster has no warnings and publishes", async () => {
    assert.deepEqual((await call({}, roster())).body.warnings, []);
    const r = await call({}, roster({ action: "publish", shifts: [shift(), shift()] }));
    assert.equal(r.status, 200);
    assert.equal(r.rpcs.length, 1);
    assert.equal(r.rpcs[0].args.p_shifts.length, 1); // exact duplicate dropped
  }],
  ["warns about approved days off, for this workplace only", async () => {
    const r = await call({ off: [{ user_id: "student-1", request_date: "2027-01-12" }] }, roster());
    assert.deepEqual(texts(r), ["Has an approved day off"]);
    const q = r.calls.find((c) => c.table === "requests")!;
    assert.ok(q.filters.some(([c, , v]) => c === "workplace_id" && v === WP.id));
    assert.ok(q.filters.some(([c, , v]) => c === "status" && v === "approved"));
  }],
  ["warns about classes with the time only, never the name", async () => {
    const r = await call(
      { classes: [{ user_id: "student-1", title: "SECRET CLASS", location: "DK1", date: "2027-01-12", start_time: "17:00:00", end_time: "19:00:00" }] },
      roster(),
    );
    assert.deepEqual(texts(r), ["Has class 5pm–7pm"]);
    assert.doesNotMatch(JSON.stringify(r.body), /SECRET|DK1|student-1/);
    assert.doesNotMatch(r.calls.find((c) => c.table === "events")!.columns, /title|location|\*/);
  }],
  ["touching times are fine; overnight shifts reach the next morning's class", async () => {
    const touching = { user_id: "student-1", date: "2027-01-12", start_time: "16:00:00", end_time: "18:00:00" };
    const morning = { user_id: "student-1", date: "2027-01-13", start_time: "01:00:00", end_time: "03:00:00" };
    assert.deepEqual(texts(await call({ classes: [touching] }, roster())), []);
    const night = roster({ shifts: [shift({ start_time: "22:00", end_time: "02:00" })] });
    assert.deepEqual(texts(await call({ classes: [morning] }, night)), ["Has class 1am–3am the next day"]);
  }],
  ["warns about overlapping shifts, also for staff who haven't joined and next to the roster", async () => {
    const ben = { member_id: null, staff_name: "Ben" };
    const two = roster({ shifts: [shift(ben), shift({ ...ben, staff_name: "BEN", start_time: "22:00", end_time: "23:30" })] });
    assert.equal(texts(await call({}, two)).length, 2);
    assert.equal(texts(await call({}, roster({ shifts: [shift(), shift(ben)] }))).length, 0);
    const before = { id: "x", ...shift({ date: "2027-01-10", start_time: "22:00:00", end_time: "06:00:00" }) };
    const first = roster({ shifts: [shift({ date: "2027-01-11", start_time: "05:00", end_time: "09:00" })] });
    assert.equal(texts(await call({ published: [before] }, first)).length, 1);
    const replaced = { id: "y", ...shift({ start_time: "17:00:00" }) };
    assert.equal(texts(await call({ published: [replaced] }, roster())).length, 0);
  }],
  ["publishing needs every current warning to be accepted", async () => {
    const off = [{ user_id: "student-1", request_date: "2027-01-12" }];
    const seen = (await call({ off }, roster())).body.warnings.map((w: any) => w.key);
    assert.equal((await call({ off }, roster({ action: "publish", accepted: seen }))).status, 200);
    const classes = [{ user_id: "student-1", date: "2027-01-12", start_time: "17:00:00", end_time: "19:00:00" }];
    const r = await call({ off, classes }, roster({ action: "publish", accepted: seen }));
    assert.equal(r.status, 409);
    assert.equal(r.body.warnings.length, 2);
    assert.equal(r.rpcs.length, 0);
  }],
  ["bad rosters are refused", async () => {
    const bad = [
      { shifts: [] },
      { shifts: [shift({ date: "2027-01-18" })] },
      { end: "2027-02-11" },
      { end: "2027-01-01" },
      { shifts: [shift({ staff_name: " " })] },
      { shifts: [shift({ end_time: "18:00" })] },
      { shifts: [shift({ start_time: "25:00" })] },
      { start: "2027-02-01", end: "2027-02-28", shifts: [shift({ date: "2027-02-30" })] },
      { shifts: [shift({ member_id: OUTSIDER })] },
      { action: "other" },
    ];
    for (const b of bad) {
      const r = await call({}, roster({ action: "publish", ...b }));
      assert.equal(r.status, 400, JSON.stringify(b));
      assert.equal(r.rpcs.length, 0);
    }
  }],
  ["a failed check or publish is an error, never a silent success", async () => {
    for (const w of [{ queryError: "events" }, { queryError: "requests" }, { rpcError: "secret db detail" }]) {
      const r = await call(w, roster({ action: "publish" }));
      assert.equal(r.status, 500);
      assert.doesNotMatch(r.body.error, /secret/);
    }
  }],
  ["GET returns the roster without student account ids", async () => {
    const published = [{ id: "x", ...shift({ start_time: "18:00:00" }) }];
    const r = await call({ published }, {}, "GET", { workplace_id: WP.id, from: "2027-01-11", to: "2027-01-17" });
    assert.equal(r.status, 200);
    assert.equal(r.body.shifts[0].start_time, "18:00");
    assert.deepEqual(r.body.members, [{ id: AINA, staff_name: "Aina" }]);
  }],
];

(async () => {
  for (const [name, fn] of tests) {
    await fn();
    console.log(`ok - ${name}`);
  }
  console.log(`${tests.length} api-boss-roster tests passed`);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
