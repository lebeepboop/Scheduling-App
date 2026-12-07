import type { NextApiRequest, NextApiResponse } from "next";
import { supabaseServer } from "@/lib/supabase-server";
import { coverDecisionSchema } from "@/lib/cover-schema";
import { mytTodayIso } from "@/lib/dates";
import { nameOfAuthUser } from "@/lib/boss-side";
import { pickLinkedRequestStatus, swapOf } from "@/lib/cover";
import { buildIcs } from "@/lib/ics";
import { appBaseUrl } from "@/lib/server-url";
import { normalizeStaffName } from "@/lib/staff-name";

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
    .select(
      "id, user_id, shift_date, start_time, end_time, location, coworker_name, status, responded_at, return_date, return_start_time, return_end_time, return_location",
    )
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
    .select("status, workplace_id")
    .eq("cover_id", cover.id)
    .eq("user_id", cover.user_id)
    .eq("request_date", cover.shift_date);
  const linkedStatus = pickLinkedRequestStatus((linkedRows ?? []).map((r: { status: string }) => r.status));

  const confirmed = cover.status === "accepted" && linkedStatus === "approved";

  // GET ?format=ics: the confirmed shift as a calendar file, no account needed.
  if (req.method === "GET" && req.query.format === "ics") {
    if (!confirmed) return generic404(res);
    const { value } = buildIcs([
      { ...cover, kind: "shift", title: `Covering for ${studentName}`, date: cover.shift_date },
    ]);
    if (!value) return res.status(500).json({ error: "We couldn't make the calendar file" });
    res.setHeader("Content-Type", "text/calendar; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="cover-shift.ics"');
    return res.status(200).send(value);
  }

  if (req.method === "GET") {
    // Once the boss approved, a coworker who isn't on the team yet is invited
    // to join under the name the shift is waiting for.
    let join: { url: string; workplace: string } | null = null;
    const workplaceId = (linkedRows ?? []).find((r: any) => r.status === "approved")?.workplace_id;
    if (confirmed && workplaceId) {
      const { data: member } = await db
        .from("workplace_members")
        .select("id")
        .eq("workplace_id", workplaceId)
        .eq("staff_name_norm", normalizeStaffName(cover.coworker_name))
        .maybeSingle();
      if (!member) {
        const { data: wp } = await db.from("workplaces").select("name, join_code").eq("id", workplaceId).maybeSingle();
        if (wp) {
          const name = encodeURIComponent(cover.coworker_name);
          join = { url: `${appBaseUrl()}/join/${encodeURIComponent(wp.join_code)}?name=${name}`, workplace: wp.name };
        }
      }
    }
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
        swap: swapOf(cover),
      },
      join,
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
