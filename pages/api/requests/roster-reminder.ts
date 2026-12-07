import type { NextApiRequest, NextApiResponse } from "next";
import { requireUser } from "@/lib/api-auth";
import {
  buildRosterReminders,
  mytNextMonth,
  type ReminderRow,
} from "@/lib/roster-reminder";
import { appBaseUrl } from "@/lib/server-url";

// GET /api/requests/roster-reminder — the student's approved requests dated
// in NEXT calendar month (MYT), grouped by boss, with a fixed-template
// WhatsApp message per boss linking to the team summary for that month.
// Uses the requireUser client, so row-level security applies.

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "GET") return res.status(405).json({ error: "Method not allowed" });

  const auth = await requireUser(req);
  if (!auth) return res.status(401).json({ error: "Not signed in" });

  const month = mytNextMonth();
  const rangeStart = `${month}-01`;
  const { data: rows, error } = await auth.client
    .from("requests")
    .select("id, request_date, boss_name, boss_phone, language, token, created_at")
    .eq("status", "approved")
    .gte("request_date", rangeStart)
    .lt("request_date", nextMonthStart(month));
  if (error) return res.status(500).json({ error: error.message });

  const reminders = buildRosterReminders((rows ?? []) as ReminderRow[], month, appBaseUrl());
  return res.status(200).json({ month, reminders });
}

// "2026-12" -> "2027-01-01" (exclusive end, same math as lib/roster-reminder).
function nextMonthStart(month: string): string {
  const [y, m] = month.split("-").map(Number);
  const nextY = m === 12 ? y + 1 : y;
  const nextM = m === 12 ? 1 : m + 1;
  return `${nextY}-${String(nextM).padStart(2, "0")}-01`;
}
