import type { NextApiRequest, NextApiResponse } from "next";
import { supabaseServer } from "@/lib/supabase-server";
import { bossDecisionSchema } from "@/lib/request-schema";
import { tokenExpired } from "@/lib/requests";
import { mytTodayIso } from "@/lib/dates";
import { nameOfAuthUser, applyDecision, CoverProblem } from "@/lib/boss-side";
import { requireUser } from "@/lib/api-auth";
import { requireWorkplaceOwner } from "@/lib/workplace-server";
import { canDecideRequest } from "@/lib/workplace-rules";
import { coverValidForRequest, swapOf, type SwapShift } from "@/lib/cover";

// Public boss endpoints — the ONLY place allowed to use supabaseServer()
// (service role). The boss has no account; they arrive from a wa.me message
// link carrying a token. Unknown/expired tokens get a generic 404, and we
// only ever return the fields the boss needs (never user_id or the
// student's email).

function generic404(res: NextApiResponse) {
  return res.status(404).json({ error: "Request not found" });
}

// The requests table has no student_name column; resolve a display name
// from the auth user (service-role admin API), first name only. Never let
// an admin lookup failure break the page — fall back to a generic name.
async function studentNameOf(db: ReturnType<typeof supabaseServer>, userId: string | null): Promise<string> {
  if (!userId) return "A student";
  try {
    const { data } = await db.auth.admin.getUserById(userId);
    return nameOfAuthUser(data?.user ?? null);
  } catch {
    return "A student";
  }
}

// "Who's off that day": same boss_phone, same request_date, approved,
// excluding this request. First names only — no user_id leaks.
async function othersOff(
  db: ReturnType<typeof supabaseServer>,
  bossPhone: string,
  requestDate: string,
  excludeId: string,
): Promise<{ count: number; names: string[] }> {
  const { data: others } = await db
    .from("requests")
    .select("id, user_id")
    .eq("boss_phone", bossPhone)
    .eq("request_date", requestDate)
    .eq("status", "approved")
    .neq("id", excludeId);
  const rows = others ?? [];
  const names: string[] = [];
  for (const row of rows) {
    const name = row.user_id ? await studentNameOf(db, row.user_id) : "A student";
    names.push(name);
  }
  return { count: rows.length, names };
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "GET" && req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const { token } = req.query as { token?: string };
  if (!token || token.length < 20 || token.length > 100) {
    return generic404(res);
  }

  const db = supabaseServer();
  const { data: request, error } = await db
    .from("requests")
    .select(
      "id, user_id, request_date, reason, boss_name, boss_phone, message, language, status, boss_note, responded_at, nudged_at, nudge_count, created_at, shift_event_id, clash_event_id, cover_id, workplace_id",
    )
    .eq("token", token)
    .maybeSingle();
  if (error || !request) return generic404(res);
  if (tokenExpired(request.created_at, request.request_date, mytTodayIso())) return generic404(res);

  // Cover info for the boss: only when the cover row belongs to the same
  // student, covers the same date, and is accepted. Name + times only —
  // never the coworker's phone number.
  let cover: { coworker_name: string; start_time: string; end_time: string; swap: SwapShift | null } | null = null;
  if (request.cover_id) {
    const { data: coverRow } = await db
      .from("cover_requests")
      .select(
        "user_id, shift_date, start_time, end_time, coworker_name, status, return_date, return_start_time, return_end_time, return_location",
      )
      .eq("id", request.cover_id)
      .maybeSingle();
    const valid =
      coverRow &&
      coverValidForRequest(
        { user_id: coverRow.user_id, shift_date: coverRow.shift_date, status: coverRow.status },
        { user_id: request.user_id, shift_event_id: request.shift_event_id, request_date: request.request_date },
      );
    if (valid && coverRow) {
      cover = {
        coworker_name: coverRow.coworker_name,
        start_time: coverRow.start_time,
        end_time: coverRow.end_time,
        swap: swapOf(coverRow),
      };
    }
  }

  if (req.method === "GET") {
    const [studentName, others] = await Promise.all([
      studentNameOf(db, request.user_id),
      othersOff(db, request.boss_phone, request.request_date, request.id),
    ]);
    // Strip user_id and boss_phone from the response — the boss page must
    // not leak either.
    const { user_id, boss_phone, cover_id, workplace_id, ...safeRequest } = request;
    return res.status(200).json({ request: { ...safeRequest, studentName }, othersOff: others, cover, boss_has_account: !!workplace_id });
  }

  // POST: the boss's decision. Shared logic with /api/boss/decision — only
  // while pending, and a lost race is an idempotent 409.
  if (!canDecideRequest(request.status)) {
    return res.status(409).json({ error: "This request has already been answered" });
  }

  const parsed = bossDecisionSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid decision" });
  }

  // A boss who is signed in on this phone also gets their roster changed.
  // Anyone else holding the link (the student can see it too) does not.
  let ownerId: string | null = null;
  if (request.workplace_id && req.headers.authorization) {
    const auth = await requireUser(req);
    const workplace = auth && (await requireWorkplaceOwner(auth.client, auth.user.id, request.workplace_id));
    ownerId = workplace ? workplace.owner_id : null;
  }

  let updated;
  try {
    updated = await applyDecision(
      db,
      request.id,
      parsed.data.decision,
      parsed.data.note,
      ownerId ? { ownerId, move: true } : undefined,
    );
  } catch (e: any) {
    if (e instanceof CoverProblem) return res.status(422).json({ error: e.message });
    return res.status(500).json({ error: e.message });
  }
  // No row updated: another response won the race — idempotent 409, not 500.
  if (!updated) return res.status(409).json({ error: "This request has already been answered" });

  return res.status(200).json({ request: updated });
}
