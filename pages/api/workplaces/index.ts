import { z } from "zod";
import type { NextApiRequest, NextApiResponse } from "next";
import { requireUser } from "@/lib/api-auth";
import { supabaseServer } from "@/lib/supabase-server";
import { normalizeMyPhone } from "@/lib/whatsapp";
import { appBaseUrl } from "@/lib/server-url";
import { generateJoinCode } from "@/lib/workplace-rules";

// Workplace management for signed-in users.
//   GET  /api/workplaces        — my workplace (as owner) + my memberships
//   POST /api/workplaces        — create the caller's workplace (one per boss)
//   POST /api/workplaces/join   — join by join code with a roster name
//   POST /api/workplaces/leave  — leave a workplace
//   POST /api/workplaces/rotate — make a new join link (old code stops working)
//   DELETE /api/workplaces/members — owner removes a member
// All permission checks happen here on the server with the session; the
// service role is only used after a check has passed.

const createSchema = z.object({
  name: z.string().trim().min(1, "Workplace name is required").max(80),
  boss_name: z.string().trim().min(1, "Your name is required").max(80),
  boss_phone: z.string().trim().min(9, "WhatsApp number is required").max(20),
});

const joinSchema = z.object({
  code: z.string().trim().min(10).max(100),
  staff_name: z.string().trim().min(1, "Your roster name is required").max(80),
});

const leaveSchema = z.object({
  workplace_id: z.string().regex(/^[0-9a-f-]{36}$/i, "Valid workplace id is required"),
});

const membersSchema = z.object({
  workplace_id: z.string().regex(/^[0-9a-f-]{36}$/i, "Valid workplace id is required"),
  user_id: z.string().regex(/^[0-9a-f-]{36}$/i, "Valid member id is required"),
});

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "GET" && req.method !== "POST" && req.method !== "DELETE") {
    return res.status(405).json({ error: "Method not allowed" });
  }
  const auth = await requireUser(req);
  if (!auth) return res.status(401).json({ error: "Not signed in" });
  const userId = auth.user.id;
  const db = supabaseServer();

  // ---- DELETE: owner removes a member (confirmation happens in the UI)
  if (req.method === "DELETE") {
    const parsed = membersSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid request" });
    }
    // Owner check via the RLS-scoped client: only the owner can see the row.
    const { data: wp } = await auth.client
      .from("workplaces")
      .select("id")
      .eq("id", parsed.data.workplace_id)
      .maybeSingle();
    if (!wp) return res.status(404).json({ error: "Workplace not found" });
    // Also clears their upcoming roster shifts, in one transaction.
    const { error } = await db.rpc("remove_workplace_member", {
      p_workplace_id: parsed.data.workplace_id,
      p_user_id: parsed.data.user_id,
    });
    if (error) return res.status(500).json({ error: error.message });
    return res.status(200).json({ ok: true });
  }


  // ---- GET: owner workplace + memberships (with join link built server-side)
  if (req.method === "GET") {
    const { data: workplace } = await auth.client
      .from("workplaces")
      .select("id, name, boss_name, boss_phone, join_code")
      .maybeSingle();
    const { data: memberships } = await auth.client
      .from("workplace_members")
      .select("workplace_id, staff_name, joined_at")
      .eq("user_id", userId);
    // Membership details (name/phone) under RLS the student can't read the
    // workplaces row — fetch with service role, keyed on their own rows only.
    const joined = [] as Array<{ workplace_id: string; staff_name: string; name: string; boss_name: string; boss_phone: string; joined_at: string }>;
    for (const m of memberships ?? []) {
      const { data: wp } = await db
        .from("workplaces")
        .select("id, name, boss_name, boss_phone")
        .eq("id", m.workplace_id)
        .maybeSingle();
      if (wp) {
        joined.push({
          workplace_id: wp.id,
          staff_name: m.staff_name,
          name: wp.name,
          boss_name: wp.boss_name,
          boss_phone: wp.boss_phone,
          joined_at: m.joined_at,
        });
      }
    }
    return res.status(200).json({
      workplace: workplace
        ? {
            ...workplace,
            join_url: `${appBaseUrl()}/join/${encodeURIComponent(workplace.join_code)}`,
          }
        : null,
      memberships: joined,
    });
  }

  // ---- POST with an action
  const body = (req.body ?? {}) as Record<string, unknown>;
  const action = typeof body.action === "string" ? body.action : null;

  // Create workplace (one per boss — workplaces.owner_id is unique).
  if (!action) {
    const parsed = createSchema.safeParse(body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid workplace" });
    }
    let phone: string;
    try {
      phone = normalizeMyPhone(parsed.data.boss_phone);
    } catch (e: any) {
      return res.status(400).json({ error: e.message });
    }
    // Already an owner?
    const { data: existing } = await auth.client.from("workplaces").select("id").maybeSingle();
    if (existing) {
      return res.status(409).json({ error: "You already have a workplace" });
    }
    const { data: created, error } = await db
      .from("workplaces")
      .insert({
        owner_id: userId,
        name: parsed.data.name,
        boss_name: parsed.data.boss_name,
        boss_phone: phone,
        join_code: generateJoinCode(),
      })
      .select("id, name, boss_name, boss_phone, join_code")
      .single();
    if (error) return res.status(500).json({ error: error.message });
    return res.status(201).json({
      workplace: { ...created, join_url: `${appBaseUrl()}/join/${encodeURIComponent(created.join_code)}` },
    });
  }

  // Join by code with a roster name. A boss cannot join their own workplace.
  if (action === "join") {
    const parsed = joinSchema.safeParse(body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid join request" });
    }
    const { data: workplace } = await db
      .from("workplaces")
      .select("id, owner_id, name, join_code")
      .eq("join_code", parsed.data.code)
      .maybeSingle();
    if (!workplace) return res.status(404).json({ error: "This join link doesn't work" });
    if (workplace.owner_id === userId) {
      return res.status(403).json({ error: "You can't join your own workplace as staff" });
    }
    const { data: existingMember } = await db
      .from("workplace_members")
      .select("id")
      .eq("workplace_id", workplace.id)
      .eq("user_id", userId)
      .maybeSingle();
    if (existingMember) {
      return res.status(409).json({ error: "You are already in this workplace" });
    }
    const staffName = parsed.data.staff_name.trim();
    // Also collects the upcoming shifts already published under this name.
    const { data: shiftsAdded, error: insertError } = await db.rpc("join_workplace", {
      p_workplace_id: workplace.id,
      p_user_id: userId,
      p_staff_name: staffName,
    });
    if (insertError) {
      // unique (workplace_id, staff_name_norm): someone already uses that name
      if (insertError.code === "23505") {
        return res.status(409).json({ error: "That name is already used in this workplace. Use the name your boss knows, or ask them about it." });
      }
      return res.status(500).json({ error: insertError.message });
    }
    return res.status(201).json({
      ok: true,
      workplace: { id: workplace.id, name: workplace.name },
      shifts_added: shiftsAdded ?? 0,
    });
  }

  // Leave a workplace (students do this themselves).
  if (action === "leave") {
    const parsed = leaveSchema.safeParse(body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid request" });
    }
    const { error } = await db.rpc("remove_workplace_member", {
      p_workplace_id: parsed.data.workplace_id,
      p_user_id: userId,
    });
    if (error) return res.status(500).json({ error: error.message });
    return res.status(200).json({ ok: true });
  }

  // Owner makes a new join link — the old code stops working.
  if (action === "rotate") {
    const parsed = leaveSchema.safeParse(body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid request" });
    }
    const { data: wp } = await auth.client
      .from("workplaces")
      .select("id")
      .eq("id", parsed.data.workplace_id)
      .maybeSingle();
    if (!wp) return res.status(404).json({ error: "Workplace not found" }); // not the owner
    const code = generateJoinCode();
    const { error } = await db
      .from("workplaces")
      .update({ join_code: code })
      .eq("id", parsed.data.workplace_id)
      .eq("owner_id", userId);
    if (error) return res.status(500).json({ error: error.message });
    return res.status(200).json({ join_url: `${appBaseUrl()}/join/${encodeURIComponent(code)}` });
  }

  return res.status(400).json({ error: "Unknown action" });
}
