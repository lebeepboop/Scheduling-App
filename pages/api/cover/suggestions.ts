import type { NextApiRequest, NextApiResponse } from "next";
import { requireUser } from "@/lib/api-auth";
import { coverSuggestions, type RosterRow } from "@/lib/cover";
import { addDaysIso, mytTodayIso } from "@/lib/dates";

// GET /api/cover/suggestions?eventId=<shift event id> — coworkers who could
// cover the given shift, based on the student's own imported roster rows.
// The shift is loaded with the student's own client (RLS); it must be one of
// their shifts dated today or later.

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "GET") return res.status(405).json({ error: "Method not allowed" });

  const auth = await requireUser(req);
  if (!auth) return res.status(401).json({ error: "Not signed in" });

  const eventId = typeof req.query.eventId === "string" ? req.query.eventId : "";
  if (!/^[0-9a-f-]{36}$/i.test(eventId)) {
    return res.status(400).json({ error: "Valid event id is required" });
  }

  const { data: shift, error: shiftError } = await auth.client
    .from("events")
    .select("id, kind, date, start_time, end_time, location")
    .eq("id", eventId)
    .maybeSingle();
  if (shiftError) return res.status(500).json({ error: shiftError.message });
  if (!shift || shift.kind !== "shift") {
    return res.status(404).json({ error: "Shift not found" });
  }
  if (shift.date < mytTodayIso()) {
    return res.status(400).json({ error: "This shift has already passed" });
  }

  // Only the 31-day suggestion window — Supabase returns at most 1000 rows,
  // so loading everything can miss people far outside the window anyway.
  // A roster failure must not block the page: the student can still type a
  // name by hand, so we return the shift with no suggestions.
  let rosterRows: RosterRow[] = [];
  const { data: roster, error: rosterError } = await auth.client
    .from("roster_shifts")
    .select("staff_name, date, start_time, end_time")
    .gte("date", addDaysIso(shift.date, -31))
    .lte("date", addDaysIso(shift.date, 31));
  if (rosterError) {
    console.error("cover suggestions roster query:", rosterError);
  } else {
    rosterRows = (roster ?? []) as RosterRow[];
  }

  const suggestions = coverSuggestions(rosterRows, {
    date: shift.date,
    start_time: shift.start_time,
    end_time: shift.end_time,
  });
  return res.status(200).json({
    shift: {
      id: shift.id,
      date: shift.date,
      start_time: shift.start_time,
      end_time: shift.end_time,
      location: shift.location ?? null,
    },
    suggestions,
  });
}
