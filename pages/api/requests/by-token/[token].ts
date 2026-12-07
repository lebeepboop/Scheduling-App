import type { NextApiRequest, NextApiResponse } from "next";
import { supabaseServer } from "@/lib/supabase-server";
import { bossDecisionSchema } from "@/lib/request-schema";
import { tokenExpired } from "@/lib/requests";
import { mytTodayIso } from "@/lib/dates";
import { nameOfAuthUser } from "@/lib/boss-side";
import { coverValidForRequest, pickLinkedRequestStatus } from "@/lib/cover";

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
      "id, user_id, request_date, reason, boss_name, boss_phone, message, language, status, boss_note, responded_at, nudged_at, nudge_count, created_at, shift_event_id, clash_event_id, cover_id",
    )
    .eq("token", token)
    .maybeSingle();
  if (error || !request) return generic404(res);
  if (tokenExpired(request.created_at, request.request_date, mytTodayIso())) return generic404(res);

  // Cover info for the boss: only when the cover row belongs to the same
  // student, covers the same date, and is accepted. Name + times only —
  // never the coworker's phone number.
  let cover: { coworker_name: string; start_time: string; end_time: string } | null = null;
  if (request.cover_id) {
    const { data: coverRow } = await db
      .from("cover_requests")
      .select("user_id, shift_date, start_time, end_time, coworker_name, status")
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
    const { user_id, boss_phone, cover_id, ...safeRequest } = request;
    return res.status(200).json({ request: { ...safeRequest, studentName }, othersOff: others, cover });
  }

  // POST: the boss's decision. Only while pending.
  if (request.status !== "pending") {
    return res.status(409).json({ error: "This request has already been answered" });
  }

  const parsed = bossDecisionSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid decision" });
  }

  const { data: updated, error: updateError } = await db
    .from("requests")
    .update({
      status: parsed.data.decision,
      boss_note: parsed.data.note ?? null,
      responded_at: new Date().toISOString(),
    })
    .eq("id", request.id)
    .eq("status", "pending") // guard against double responses racing
    .select("id, status, boss_note, responded_at")
    .maybeSingle();
  // maybeSingle: 0 updated rows (another response won the race) is NOT an
  // error — report it as an idempotent 409, not a 500.
  if (updateError) return res.status(500).json({ error: updateError.message });
  if (!updated) return res.status(409).json({ error: "This request has already been answered" });

  return res.status(200).json({ request: updated });
}
