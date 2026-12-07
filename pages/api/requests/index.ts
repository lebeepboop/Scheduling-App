import type { NextApiRequest, NextApiResponse } from "next";
import { randomBytes } from "crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireUser, type AuthContext } from "@/lib/api-auth";
import { supabaseServer } from "@/lib/supabase-server";
import { requestCreateSchema } from "@/lib/request-schema";
import { buildWaUrl, normalizeMyPhone } from "@/lib/whatsapp";
import { isOverdue } from "@/lib/requests";
import { mytTodayIso } from "@/lib/dates";
import { appBaseUrl } from "@/lib/server-url";

// GET  /api/requests — the signed-in user's requests, newest first, with an
//                      overdue flag computed at read time (no cron job).
// POST /api/requests — save a request as pending and return the wa.me URL
//                      that opens WhatsApp with the message (incl. the boss
//                      approval link) prefilled.
//
// When workplace_id is set, the server checks the student's own membership
// (403 otherwise) and takes boss_name / boss_phone from the workplace row —
// never from the browser. Without a workplace the request works as before.

// Injectable dependencies so tests can run this handler against a fake
// Supabase client instead of the real one.
export interface RequestsHandlerDeps {
  requireUser: (req: NextApiRequest) => Promise<AuthContext | null>;
  getDb: () => SupabaseClient;
}

export function createRequestsHandler(deps: RequestsHandlerDeps) {
  return async function handler(req: NextApiRequest, res: NextApiResponse) {
    if (req.method !== "GET" && req.method !== "POST") {
      return res.status(405).json({ error: "Method not allowed" });
    }
    const auth = await deps.requireUser(req);
    if (!auth) return res.status(401).json({ error: "Not signed in" });

    if (req.method === "GET") {
      const { data, error } = await auth.client
        .from("requests")
        .select("*")
        .order("created_at", { ascending: false });
      if (error) return res.status(500).json({ error: error.message });
      const today = mytTodayIso();
      const requests = (data ?? []).map((r: any) => ({
        ...r,
        overdue: isOverdue(r, today),
      }));
      return res.status(200).json({ requests });
    }

    const parsed = requestCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid request" });
    }
    const input = parsed.data;

    const db = deps.getDb();

    // Optional workplace: membership is checked on the server (never trust
    // the browser), and boss name/number come from the workplace row.
    let bossName: string | undefined;
    let bossPhone: string | undefined;
    let savedWorkplaceId: string | undefined;
    if (input.workplace_id) {
      const { data: workplace, error: wpError } = await db
        .from("workplaces")
        .select("id, name, boss_name, boss_phone")
        .eq("id", input.workplace_id)
        .maybeSingle();
      if (wpError) return res.status(500).json({ error: wpError.message });
      if (!workplace) return res.status(404).json({ error: "Workplace not found" });
      const { data: member, error: memberError } = await db
        .from("workplace_members")
        .select("id")
        .eq("workplace_id", workplace.id)
        .eq("user_id", auth.user.id)
        .maybeSingle();
      if (memberError) return res.status(500).json({ error: memberError.message });
      if (!member) {
        return res.status(403).json({ error: "You are not a member of this workplace" });
      }
      bossName = workplace.boss_name;
      bossPhone = workplace.boss_phone;
      savedWorkplaceId = workplace.id;
    } else {
      if (!input.boss_name) {
        return res.status(400).json({ error: "Boss name is required" });
      }
      bossName = input.boss_name;
      if (!input.boss_phone) {
        return res.status(400).json({ error: "Boss WhatsApp number is required" });
      }
      try {
        bossPhone = normalizeMyPhone(input.boss_phone);
      } catch (e: any) {
        return res.status(400).json({ error: e.message });
      }
    }

    // Optional cover link: must belong to this student (RLS covers that), be
    // accepted, and match the shift and date. Never trust cover_id alone.
    let coverId: string | null = null;
    if (input.cover_id) {
      const { data: cover, error: coverError } = await auth.client
        .from("cover_requests")
        .select("id, user_id, shift_date, shift_event_id, status")
        .eq("id", input.cover_id)
        .maybeSingle();
      if (coverError) return res.status(500).json({ error: coverError.message });
      if (!cover) return res.status(404).json({ error: "Cover request not found" });
      if (cover.status !== "accepted") {
        return res.status(409).json({ error: "That cover has not been accepted yet" });
      }
      if (cover.shift_date !== input.request_date) {
        return res.status(409).json({ error: "That cover is for a different date" });
      }
      if (input.shift_event_id && cover.shift_event_id && cover.shift_event_id !== input.shift_event_id) {
        return res.status(409).json({ error: "That cover is for a different shift" });
      }
      coverId = cover.id;
    }

    const token = randomBytes(24).toString("base64url");
    const approvalUrl = `${appBaseUrl()}/r/${token}`;
    const messageWithLink = `${input.message}\n\nPlease respond here: ${approvalUrl}`;

    const { data, error } = await auth.client
      .from("requests")
      .insert({
        user_id: auth.user.id,
        shift_event_id: input.shift_event_id ?? null,
        clash_event_id: input.clash_event_id ?? null,
        cover_id: coverId,
        // workplace_id is set only when a workplace was picked; ordinary
        // requests insert without the column at all.
        ...(savedWorkplaceId ? { workplace_id: savedWorkplaceId } : {}),
        request_date: input.request_date,
        reason: input.reason,
        boss_name: bossName!,
        boss_phone: bossPhone!,
        message: messageWithLink,
        language: input.language,
        token,
      })
      .select()
      .single();
    if (error) return res.status(500).json({ error: error.message });

    return res.status(201).json({
      request: data,
      wa_url: buildWaUrl(bossPhone!, messageWithLink),
    });
  };
}

export default createRequestsHandler({ requireUser, getDb: supabaseServer });
