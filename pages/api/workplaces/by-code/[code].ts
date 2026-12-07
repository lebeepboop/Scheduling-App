import type { NextApiRequest, NextApiResponse } from "next";
import { supabaseServer } from "@/lib/supabase-server";

// GET /api/workplaces/by-code/[code] — public. Only the workplace NAME comes
// back (the code is long and random; that is its only capability). No auth,
// no phone numbers, no member lists.

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "GET") return res.status(405).json({ error: "Method not allowed" });

  const { code } = req.query as { code?: string };
  if (!code || code.length < 10 || code.length > 100) {
    return res.status(404).json({ error: "Join link not found" });
  }

  const db = supabaseServer();
  const { data: workplace } = await db
    .from("workplaces")
    .select("name")
    .eq("join_code", code)
    .maybeSingle();
  if (!workplace) return res.status(404).json({ error: "Join link not found" });

  return res.status(200).json({ name: workplace.name });
}
