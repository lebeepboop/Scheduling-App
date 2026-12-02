import type { NextApiRequest, NextApiResponse } from "next";
import { requireUser } from "@/lib/api-auth";
import { eventInputSchema } from "@/lib/event-schema";

// PATCH /api/events/[id] — edit the user's event
// DELETE /api/events/[id] — remove it
// RLS guarantees users can only touch their own rows; we also filter by id.

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "PATCH" && req.method !== "DELETE") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const auth = await requireUser(req);
  if (!auth) return res.status(401).json({ error: "Not signed in" });

  const { id } = req.query as { id?: string };
  if (!id || !/^[0-9a-f-]{36}$/i.test(id)) {
    return res.status(400).json({ error: "Valid event id is required" });
  }

  if (req.method === "DELETE") {
    const { data, error } = await auth.client.from("events").delete().eq("id", id).select();
    if (error) return res.status(500).json({ error: error.message });
    if (!data || data.length === 0) return res.status(404).json({ error: "Event not found" });
    return res.status(200).json({ ok: true });
  }

  const parsed = eventInputSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid event" });
  }
  const { data, error } = await auth.client
    .from("events")
    .update(parsed.data)
    .eq("id", id)
    .select()
    .maybeSingle();
  if (error) return res.status(500).json({ error: error.message });
  if (!data) return res.status(404).json({ error: "Event not found" });
  return res.status(200).json({ event: data });
}
