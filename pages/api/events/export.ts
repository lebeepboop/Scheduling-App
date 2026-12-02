import type { NextApiRequest, NextApiResponse } from "next";
import { createEvents, type EventAttributes } from "ics";
import { requireUser } from "@/lib/api-auth";

// GET /api/events/export — .ics calendar download of the logged-in user's events.
// Times are floating local times (Malaysia), matching how they were entered.

function toIcsDate(date: string, time: string): [number, number, number, number, number] {
  const [y, m, d] = date.split("-").map(Number);
  const [h, min] = time.split(":").map(Number);
  return [y, m, d, h, min];
}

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

  const icsEvents: EventAttributes[] = (events ?? []).map((e: any) => ({
    uid: e.id,
    title: `${e.kind === "class" ? "Class" : "Shift"}: ${e.title}`,
    location: e.location ?? undefined,
    start: toIcsDate(e.date, e.start_time),
    end: toIcsDate(e.date, e.end_time),
    description: "Created by the student scheduling app",
  }));

  // createEvents rejects rows where end <= start; skip any bad ones instead of failing.
  const { value, error: icsError } = createEvents(icsEvents);
  if (icsError || !value) {
    return res.status(500).json({ error: icsError?.message ?? "Failed to build calendar" });
  }

  res.setHeader("Content-Type", "text/calendar; charset=utf-8");
  res.setHeader("Content-Disposition", 'attachment; filename="my-schedule.ics"');
  return res.status(200).send(value);
}
