import assert from "node:assert/strict";
import { createRequestsHandler } from "@/pages/api/requests";
import { FakeSupabase, fakeReq, fakeRes, type FakeCall } from "./fake-supabase";
import type { AuthContext } from "@/lib/api-auth";

// Tests POST /api/requests (the real handler) with a fake Supabase client:
// workplace requests take boss_name/phone from the workplace row after a
// server-side membership check; ordinary requests still work.

const STUDENT = "user-student-1";
const WP = { id: "11111111-1111-4111-8111-111111111111", name: "Tealive", boss_name: "Mr Lim", boss_phone: "60123456789" };

function authCtx(client: any): AuthContext {
  return { user: { id: STUDENT } as any, client };
}

function makeDeps(resolve: (call: FakeCall) => { data: any; error: any }, signedIn = true) {
  return {
    requireUser: async () => (signedIn ? authCtx(new FakeSupabase(resolve) as any) : null),
    getDb: () => new FakeSupabase(resolve) as any,
  };
}

const BODY = {
  workplace_id: WP.id,
  request_date: "2027-02-05",
  reason: "Replacement class",
  message: "Boss, may I take the day off?",
  language: "en",
};

const tests: [string, () => Promise<void>][] = [
  ["a member's request is saved with workplace_id and the workplace's phone", async () => {
    let inserted: any = null;
    const resolve = (call: FakeCall) => {
      if (call.table === "workplaces") return { data: WP, error: null };
      if (call.table === "workplace_members") return { data: { id: "m1" }, error: null };
      if (call.table === "requests" && call.op === "insert") {
        inserted = call.values;
        return { data: { id: "req-1", ...call.values }, error: null };
      }
      return { data: null, error: null };
    };
    const handler = createRequestsHandler(makeDeps(resolve));
    const res = fakeRes();
    await handler(fakeReq({ method: "POST", body: BODY }), res);
    assert.equal(res.statusCode, 201);
    assert.equal(inserted.workplace_id, WP.id);
    assert.equal(inserted.boss_name, "Mr Lim"); // from the workplace row
    assert.equal(inserted.boss_phone, "60123456789");
    assert.equal(inserted.user_id, STUDENT);
    assert.ok(res.body.wa_url.startsWith("https://wa.me/60123456789"));
  }],

  ["a non-member gets 403", async () => {
    const resolve = (call: FakeCall) => {
      if (call.table === "workplaces") return { data: WP, error: null };
      if (call.table === "workplace_members") return { data: null, error: null }; // not a member
      return { data: null, error: null };
    };
    const handler = createRequestsHandler(makeDeps(resolve));
    const res = fakeRes();
    await handler(fakeReq({ method: "POST", body: BODY }), res);
    assert.equal(res.statusCode, 403);
  }],

  ["a request without a workplace still works and inserts without workplace_id", async () => {
    let inserted: any = null;
    const resolve = (call: FakeCall) => {
      if (call.table === "requests" && call.op === "insert") {
        inserted = call.values;
        return { data: { id: "req-2", ...call.values }, error: null };
      }
      return { data: null, error: null };
    };
    const handler = createRequestsHandler(makeDeps(resolve));
    const res = fakeRes();
    await handler(
      fakeReq({
        method: "POST",
        body: {
          request_date: "2027-02-05",
          reason: "Family thing",
          boss_name: "Puan Aminah",
          boss_phone: "012-345 6789",
          message: "Please",
          language: "en",
        },
      }),
      res,
    );
    assert.equal(res.statusCode, 201);
    assert.ok(!("workplace_id" in inserted)); // column not set at all
    assert.equal(inserted.boss_phone, "60123456789"); // normalized
    assert.equal(inserted.boss_name, "Puan Aminah");
  }],

  ["a signed-out user gets 401", async () => {
    const handler = createRequestsHandler(makeDeps(() => ({ data: null, error: null }), false));
    const res = fakeRes();
    await handler(fakeReq({ method: "POST", body: BODY }), res);
    assert.equal(res.statusCode, 401);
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
  console.log(`${tests.length} api-requests tests passed`);
})();
