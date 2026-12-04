import type { NextApiRequest, NextApiResponse } from "next";
import { supabaseServer } from "@/lib/supabase-server";
import { bossDecisionSchema } from "@/lib/request-schema";
import { tokenExpired } from "@/lib/requests";
import { mytTodayIso } from "@/lib/dates";

// Public boss endpoints — the ONLY place allowed to use supabaseServer()
// (service role). The boss has no account; they arrive from a wa.me message
// link carrying a token. Unknown/expired tokens get a generic 404, and we
// only ever return the fields the boss needs (never user_id or the
// student's email).

function generic404(res: NextApiResponse) {
  return res.status(404).json({ error: "Request not found" });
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
      "id, request_date, reason, boss_name, message, language, status, boss_note, responded_at, nudged_at, nudge_count, created_at, shift_event_id, clash_event_id",
    )
    .eq("token", token)
    .maybeSingle();
  if (error || !request) return generic404(res);
  if (tokenExpired(request.created_at, mytTodayIso())) return generic404(res);

  if (req.method === "GET") {
    return res.status(200).json({ request });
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
    .single();
  if (updateError) return res.status(500).json({ error: updateError.message });
  if (!updated) return res.status(409).json({ error: "This request has already been answered" });

  return res.status(200).json({ request: updated });
}
