import type { NextApiRequest, NextApiResponse } from "next";
import { requireUser } from "@/lib/api-auth";
import { requireWorkplaceOwner } from "@/lib/workplace-server";

// GET /api/boss/members?workplace_id=… — the owner's staff list: staff_name
// and joined_at only. Owner permission via RLS + requireWorkplaceOwner;
// service role is never needed since owners can read their members.

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "GET") return res.status(405).json({ error: "Method not allowed" });
  const auth = await requireUser(req);
  if (!auth) return res.status(401).json({ error: "Not signed in" });

  const workplaceId = typeof req.query.workplace_id === "string" ? req.query.workplace_id : "";
  if (!/^[0-9a-f-]{36}$/i.test(workplaceId)) {
    return res.status(400).json({ error: "Valid workplace id is required" });
  }

  const workplace = await requireWorkplaceOwner(auth.client, auth.user.id, workplaceId);
  if (!workplace) return res.status(404).json({ error: "Workplace not found" });

  const { data: members, error } = await auth.client
    .from("workplace_members")
    .select("user_id, staff_name, joined_at")
    .eq("workplace_id", workplaceId)
    .order("joined_at");
  if (error) return res.status(500).json({ error: error.message });

  return res.status(200).json({ members: members ?? [] });
}
