import assert from "node:assert/strict";
import { createBossRequestsHandler } from "@/pages/api/boss/requests";
import { FakeSupabase, fakeReq, fakeRes, type FakeCall } from "./fake-supabase";
import type { AuthContext } from "@/lib/api-auth";
import { addDaysIso, mytTodayIso } from "@/lib/dates";

// Tests GET and POST /api/boss/requests (the real handler) with a fake
// Supabase client: long-dated pending requests appear, decisions work once,
// and only the current owner over current members can see or decide.

const BOSS = "boss-user-1";
const WP = { id: "11111111-1111-4111-8111-111111111111", owner_id: BOSS, name: "Tealive", boss_name: "Mr Lim", boss_phone: "60123456789", join_code: "code" };
const MEMBER_ID = "member-row-1";
const STAFF = [{ user_id: "student-1", staff_name: "AINA" }];

const today = mytTodayIso();
const in60 = addDaysIso(today, 60);

const ROWS = [
  { id: "22222222-2222-4222-8222-222222222201", user_id: "student-1", request_date: in60, workplace_id: WP.id, reason: "Trip", status: "pending", boss_note: null, responded_at: null, created_at: "2026-12-01", cover_id: null, shift_event_id: null, clash_event_id: null },
  { id: "22222222-2222-4222-8222-222222222202", user_id: "student-1", request_date: today, workplace_id: WP.id, reason: "Exam", status: "pending", boss_note: null, responded_at: null, created_at: "2026-12-02", cover_id: null, shift_event_id: null, clash_event_id: null },
  { id: "22222222-2222-4222-8222-222222222203", user_id: "ghost", request_date: in60, workplace_id: WP.id, reason: "Left the job", status: "pending", boss_note: null, responded_at: null, created_at: "2026-12-01", cover_id: null, shift_event_id: null, clash_event_id: null },
];

interface Opts {
  viewerId?: string | null; // null = signed out
  workplaceVisible?: boolean; // RLS: does the viewer's client see the workplace?
  requests?: any[];
  members?: any[];
  requestsError?: string;
  memberRowForDecision?: any | null; // workplace_members row for the request's user (POST)
  covers?: any[];
  events?: any[];
  shifts?: any[];
  rpcError?: string;
  rpcCalls?: [string, any][];
}

function makeDeps(o: Opts) {
  const dbResolve = (call: FakeCall) => {
    if (call.table === "requests" && call.op === "select" && call.single) {
      // POST: find the request by id
      const id = call.filters.find(([c]) => c === "id")?.[2];
      const row = (o.requests ?? ROWS).find((r) => r.id === id);
      return { data: row ?? null, error: null };
    }
    if (call.table === "requests" && call.op === "select") {
      if (o.requestsError) return { data: null, error: { message: o.requestsError } };
      return { data: o.requests ?? ROWS, error: null };
    }
    if (call.table === "workplace_members" && call.single) {
      return { data: o.memberRowForDecision === undefined ? { id: MEMBER_ID } : o.memberRowForDecision, error: null };
    }
    if (call.table === "workplace_members") {
      return { data: o.members ?? STAFF, error: null };
    }
    if (call.table === "cover_requests") return { data: o.covers ?? [], error: null };
    if (call.table === "events") return { data: o.events ?? [], error: null };
    if (call.table === "workplace_shifts") return { data: o.shifts ?? [], error: null };
    return { data: null, error: null };
  };
  const authResolve = (call: FakeCall) => {
    // RLS: only the owner's client can see the workplaces row.
    if (call.table === "workplaces") {
      return { data: o.workplaceVisible ? WP : null, error: null };
    }
    return { data: null, error: null };
  };
  const onRpc = (name: string, args: any) => {
    o.rpcCalls?.push([name, args]);
    if (o.rpcError) return { data: null, error: { message: o.rpcError } };
    if (name === "apply_request_cover") return { data: true, error: null };
    return { data: { id: args.p_request_id, status: args.p_decision, boss_note: args.p_note, responded_at: "x", roster_moved: args.p_move }, error: null };
  };
  return {
    requireUser: async (req: any) => {
      if (o.viewerId == null) return null;
      const ctx: AuthContext = { user: { id: o.viewerId } as any, client: new FakeSupabase(authResolve) as any };
      return ctx;
    },
    getDb: () => new FakeSupabase(dbResolve, onRpc) as any,
  };
}

const QUERY = { workplace_id: WP.id };

const tests: [string, () => Promise<void>][] = [
  ["a request 60 days ahead appears for the boss, soonest first", async () => {
    const handler = createBossRequestsHandler(makeDeps({ viewerId: BOSS, workplaceVisible: true }));
    const res = fakeRes();
    await handler(fakeReq({ method: "GET", query: QUERY }), res);
    assert.equal(res.statusCode, 200);
    const pending = res.body.pending;
    assert.equal(pending.length, 2); // former member's request is hidden
    assert.equal(pending[0].id, "22222222-2222-4222-8222-222222222202");
    assert.equal(pending[1].id, "22222222-2222-4222-8222-222222222201");
    assert.equal(pending[1].request_date, in60);
    assert.equal(pending[1].studentName, "AINA");
  }],

  ["the boss can approve a pending request", async () => {
    const handler = createBossRequestsHandler(makeDeps({ viewerId: BOSS, workplaceVisible: true }));
    const res = fakeRes();
    await handler(fakeReq({ method: "POST", body: { request_id: "22222222-2222-4222-8222-222222222202", decision: "approved" } }), res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.request.status, "approved");
  }],

  ["the decision carries the owner, so the database may move the shift", async () => {
    const rpcCalls: [string, any][] = [];
    const handler = createBossRequestsHandler(makeDeps({ viewerId: BOSS, workplaceVisible: true, rpcCalls }));
    const id = "22222222-2222-4222-8222-222222222202";
    await handler(fakeReq({ method: "POST", body: { request_id: id, decision: "approved" } }), fakeRes());
    await handler(fakeReq({ method: "POST", body: { request_id: id, decision: "approved", move: false } }), fakeRes());
    assert.deepEqual(rpcCalls.map(([n, a]) => [n, a.p_owner, a.p_move]), [["decide_request", BOSS, true], ["decide_request", BOSS, false]]);
  }],

  ["a cover that breaks the roster is explained, not a server error", async () => {
    const handler = createBossRequestsHandler(makeDeps({ viewerId: BOSS, workplaceVisible: true, rpcError: "cover:coworker_busy" }));
    const res = fakeRes();
    await handler(fakeReq({ method: "POST", body: { request_id: "22222222-2222-4222-8222-222222222202", decision: "approved" } }), res);
    assert.equal(res.statusCode, 422);
    assert.equal(res.body.can_skip_roster, true);
    assert.match(res.body.error, /already on your roster/);
  }],

  ["approved by link but still on the roster: the boss is asked to update it", async () => {
    const cover = { id: "c1", user_id: "student-1", shift_event_id: "e1", shift_date: in60, start_time: "18:00", end_time: "23:00", coworker_name: "Ben", status: "accepted", coworker_phone: "60199999999" };
    const requests = [{ ...ROWS[0], status: "approved", cover_id: "c1" }];
    const get = async (events: any[], shifts: any[]) => {
      const res = fakeRes();
      await createBossRequestsHandler(makeDeps({ viewerId: BOSS, workplaceVisible: true, requests, covers: [cover], events, shifts }))(fakeReq({ method: "GET", query: QUERY }), res);
      return res.body;
    };
    const body = await get([{ id: "e1", workplace_shift_id: "s1" }], [{ id: "s1" }]);
    assert.equal(body.rosterToUpdate.length, 1);
    assert.ok(!JSON.stringify(body).includes("60199999999"));
    assert.equal((await get([], [])).rosterToUpdate.length, 0); // moved already
    const res = fakeRes();
    await createBossRequestsHandler(makeDeps({ viewerId: BOSS, workplaceVisible: true, requests }))(fakeReq({ method: "POST", body: { request_id: requests[0].id, decision: "move" } }), res);
    assert.deepEqual([res.statusCode, res.body], [200, { roster_moved: true }]);
    const other = fakeRes();
    await createBossRequestsHandler(makeDeps({ viewerId: "student-1", workplaceVisible: false, requests }))(fakeReq({ method: "POST", body: { request_id: requests[0].id, decision: "move" } }), other);
    assert.equal(other.statusCode, 404);
  }],

  ["a second answer gets 409", async () => {
    // The re-read shows the request already answered.
    const answered = ROWS.map((r) => (r.id === "22222222-2222-4222-8222-222222222202" ? { ...r, status: "approved" } : r));
    const handler = createBossRequestsHandler(makeDeps({ viewerId: BOSS, workplaceVisible: true, requests: answered }));
    const res = fakeRes();
    await handler(fakeReq({ method: "POST", body: { request_id: "22222222-2222-4222-8222-222222222202", decision: "approved" } }), res);
    assert.equal(res.statusCode, 409);
  }],

  ["another boss is refused (workplace invisible through RLS)", async () => {
    const handler = createBossRequestsHandler(makeDeps({ viewerId: "other-boss", workplaceVisible: false }));
    const res = fakeRes();
    await handler(fakeReq({ method: "POST", body: { request_id: "22222222-2222-4222-8222-222222222202", decision: "approved" } }), res);
    assert.equal(res.statusCode, 404);
    const res2 = fakeRes();
    await handler(fakeReq({ method: "GET", query: QUERY }), res2);
    assert.equal(res2.statusCode, 404);
  }],

  ["a student is refused", async () => {
    const handler = createBossRequestsHandler(makeDeps({ viewerId: "student-1", workplaceVisible: false }));
    const res = fakeRes();
    await handler(fakeReq({ method: "POST", body: { request_id: "22222222-2222-4222-8222-222222222202", decision: "approved" } }), res);
    assert.equal(res.statusCode, 404);
  }],

  ["a signed-out user is refused", async () => {
    const handler = createBossRequestsHandler(makeDeps({ viewerId: null, workplaceVisible: false }));
    const res = fakeRes();
    await handler(fakeReq({ method: "POST", body: { request_id: "22222222-2222-4222-8222-222222222202", decision: "approved" } }), res);
    assert.equal(res.statusCode, 401);
    const res2 = fakeRes();
    await handler(fakeReq({ method: "GET", query: QUERY }), res2);
    assert.equal(res2.statusCode, 401);
  }],

  ["a former member's request is hidden and can't be decided", async () => {
    // GET already checked hiding; here the decision path with no membership row.
    const handler = createBossRequestsHandler(
      makeDeps({ viewerId: BOSS, workplaceVisible: true, memberRowForDecision: null }),
    );
    const res = fakeRes();
    await handler(fakeReq({ method: "POST", body: { request_id: "22222222-2222-4222-8222-222222222203", decision: "approved" } }), res);
    assert.equal(res.statusCode, 404);
  }],

  ["a database query failure returns an error, not an empty list", async () => {
    const handler = createBossRequestsHandler(makeDeps({ viewerId: BOSS, workplaceVisible: true, requestsError: "db down" }));
    const res = fakeRes();
    await handler(fakeReq({ method: "GET", query: QUERY }), res);
    assert.equal(res.statusCode, 500);
    assert.ok(res.body.error.includes("db down"));
  }],
];

let failed = 0;
void (async () => {
  for (const [name, fn] of tests) {
    try {
      await fn();
      console.log(`ok - ${name}`);
    } catch (e) {
      failed++;
      console.error(`FAIL - ${name}`);
      console.error(e);
    }
  }
  if (failed > 0) {
    console.error(`${failed} test(s) failed`);
    process.exit(1);
  }
  console.log(`${tests.length} api-boss-requests tests passed`);
})();
