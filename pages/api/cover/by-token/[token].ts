import type { NextApiRequest, NextApiResponse } from "next";
import { supabaseServer } from "@/lib/supabase-server";
import { coverDecisionSchema } from "@/lib/cover-schema";
import { mytTodayIso } from "@/lib/dates";
import { nameOfAuthUser } from "@/lib/boss-side";
import { coverValidForRequest, pickLinkedRequestStatus } from "@/lib/cover";

// Public coworker endpoints — /c/<token>. Built like the boss page's API:
// service role on the server only, generic 404 for unknown/expired tokens,
// safe against double answers. The coworker sees only the student's first
// name, the date, times and location — never the reason, boss details,
// phone numbers, emails or user ids.

function generic404(res: NextApiResponse) {
  return res.status(404).json({ error: "Link not found" });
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
  const { data: cover, error } = await db
    .from("cover_requests")
    .select("id, user_id, shift_date, start_time, end_time, location, status, responded_at, token, created_at")
    .eq("token", token)
    .maybeSingle();
  if (error || !cover) return generic404(res);
  // The link expires once the shift date has passed.
  if (cover.shift_date < mytTodayIso()) return generic404(res);

  // The student's first name only, via the admin API. A failed lookup must
  // not break the page.
  let studentName = "A student";
  try {
    const { data } = await db.auth.admin.getUserById(cover.user_id);
    studentName = nameOfAuthUser(data?.user ?? null);
  } catch {
    studentName = "A student";
  }

  // Is there an off-day request linked to this cover, and what did the boss say?
  // It must belong to the same student and cover the same date; when several
  // match, approved wins, then pending, then rejected (lib/cover.ts).
  const { data: linkedRows } = await db
    .from("requests")
    .select("status")
    .eq("cover_id", cover.id)
    .eq("user_id", cover.user_id)
    .eq("request_date", cover.shift_date);
  const linkedStatus = pickLinkedRequestStatus((linkedRows ?? []).map((r: { status: string }) => r.status));

  if (req.method === "GET") {
    return res.status(200).json({
      cover: {
        id: cover.id,
        shift_date: cover.shift_date,
        start_time: cover.start_time,
        end_time: cover.end_time,
        location: cover.location ?? null,
        status: cover.status,
        responded_at: cover.responded_at,
        studentName,
        linked_request_status: linkedStatus,
      },
    });
  }

  // POST: the coworker's answer. Only while pending (race-safe guard).
  if (cover.status !== "pending") {
    return res.status(409).json({ error: "This request has already been answered" });
  }

  const parsed = coverDecisionSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid decision" });
  }

  const { data: updated, error: updateError } = await db
    .from("cover_requests")
    .update({
      status: parsed.data.decision,
      responded_at: new Date().toISOString(),
    })
    .eq("id", cover.id)
    .eq("status", "pending") // guard against double answers racing
    .select("id, status, responded_at")
    .maybeSingle();
  if (updateError) return res.status(500).json({ error: updateError.message });
  if (!updated) {
    // Another tab won the race — report it as an idempotent 409.
    return res.status(409).json({ error: "This request has already been answered" });
  }

  return res.status(200).json({ cover: updated });
}
