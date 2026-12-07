import type { NextApiRequest, NextApiResponse } from "next";
import { requireUser } from "@/lib/api-auth";
import { checkRoster, type CheckRequest, type CheckShift } from "@/lib/roster-check";
import { mytTodayIso } from "@/lib/dates";

// GET /api/requests/roster-check — "Your boss forgot" check. Cross-references
// the signed-in student's approved requests with ALL their rostered shifts
// (every week, not just the one on screen). Uses the requireUser client, so
// row-level security keeps this to the student's own rows.

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "GET") return res.status(405).json({ error: "Method not allowed" });

  const auth = await requireUser(req);
  if (!auth) return res.status(401).json({ error: "Not signed in" });

  const [requestsRes, shiftsRes] = await Promise.all([
    auth.client
      .from("requests")
      .select("id, status, request_date, shift_event_id, responded_at, roster_moved_at, boss_name")
      .in("status", ["approved", "pending", "rejected"]),
    auth.client
      .from("events")
      .select("id, date, start_time, end_time, created_at")
      .eq("kind", "shift"),
  ]);
  if (requestsRes.error) return res.status(500).json({ error: requestsRes.error.message });
  if (shiftsRes.error) return res.status(500).json({ error: shiftsRes.error.message });

  const result = checkRoster(
    (requestsRes.data ?? []) as CheckRequest[],
    (shiftsRes.data ?? []) as CheckShift[],
    mytTodayIso(),
  );
  return res.status(200).json(result);
}
