import type { NextApiRequest, NextApiResponse } from "next";
import { requireUser } from "@/lib/api-auth";
import { eventInputSchema } from "@/lib/event-schema";

// GET /api/events?from=YYYY-MM-DD&to=YYYY-MM-DD — the logged-in user's events
// POST /api/events — add one event manually (fallback when AI parsing fails)

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "GET" && req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const auth = await requireUser(req);
  if (!auth) return res.status(401).json({ error: "Not signed in" });

  if (req.method === "GET") {
    const { from, to } = req.query as { from?: string; to?: string };
    const iso = /^\d{4}-\d{2}-\d{2}$/;
    if (!from || !to || !iso.test(from) || !iso.test(to)) {
      return res.status(400).json({ error: "from and to (YYYY-MM-DD) are required" });
    }
    if (from > to) return res.status(400).json({ error: "from must be before to" });

    const { data, error } = await auth.client
      .from("events")
      .select("*")
      .gte("date", from)
      .lte("date", to)
      .order("date")
      .order("start_time");
    if (error) return res.status(500).json({ error: error.message });
    return res.status(200).json({ events: data });
  }

  const parsed = eventInputSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid event" });
  }
  const { data, error } = await auth.client
    .from("events")
    .insert(parsed.data)
    .select()
    .single();
  if (error) return res.status(500).json({ error: error.message });
  return res.status(201).json({ event: data });
}
