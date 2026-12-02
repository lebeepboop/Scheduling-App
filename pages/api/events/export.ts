import type { NextApiRequest, NextApiResponse } from "next";
import { requireUser } from "@/lib/api-auth";
import { buildIcs } from "@/lib/ics";

// GET /api/events/export — .ics calendar download of the logged-in user's events.
// Stored times are Asia/Kuala_Lumpur wall-clock; lib/ics.ts converts to UTC.
// Invalid rows are skipped, not fatal.

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "GET") return res.status(405).json({ error: "Method not allowed" });

  const auth = await requireUser(req);
  if (!auth) return res.status(401).json({ error: "Not signed in" });

  const { data: events, error } = await auth.client
    .from("events")
    .select("*")
    .order("date")
    .order("start_time");
  if (error) return res.status(500).json({ error: error.message });

  const { value, error: icsError } = buildIcs(events ?? []);
  if (icsError || !value) {
    return res.status(500).json({ error: icsError?.message ?? "Failed to build calendar" });
  }

  res.setHeader("Content-Type", "text/calendar; charset=utf-8");
  res.setHeader("Content-Disposition", 'attachment; filename="my-schedule.ics"');
  return res.status(200).send(value);
}
