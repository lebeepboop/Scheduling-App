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
  updateResult?: any | null;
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
    if (call.table === "requests" && call.op === "update") {
      const id = call.filters.find(([c]) => c === "id")?.[2];
      const row = (o.requests ?? ROWS).find((r) => r.id === id);
      return {
        data: o.updateResult === undefined && row ? { id: row.id, status: call.values.status, boss_note: call.values.boss_note, responded_at: call.values.responded_at } : o.updateResult ?? null,
        error: null,
      };
    }
    return { data: null, error: null };
  };
  const authResolve = (call: FakeCall) => {
    // RLS: only the owner's client can see the workplaces row.
    if (call.table === "workplaces") {
      return { data: o.workplaceVisible ? WP : null, error: null };
    }
    return { data: null, error: null };
  };
  return {
    requireUser: async (req: any) => {
      if (o.viewerId == null) return null;
      const ctx: AuthContext = { user: { id: o.viewerId } as any, client: new FakeSupabase(authResolve) as any };
      return ctx;
    },
    getDb: () => new FakeSupabase(dbResolve) as any,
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
