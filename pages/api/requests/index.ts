import type { NextApiRequest, NextApiResponse } from "next";
import { randomBytes } from "crypto";
import { requireUser } from "@/lib/api-auth";
import { requestCreateSchema } from "@/lib/request-schema";
import { buildWaUrl, normalizeMyPhone } from "@/lib/whatsapp";
import { isOverdue } from "@/lib/requests";
import { mytTodayIso } from "@/lib/dates";

// GET  /api/requests — the signed-in user's requests, newest first, with an
//                      overdue flag computed at read time (no cron job).
// POST /api/requests — save a request as pending and return the wa.me URL
//                      that opens WhatsApp with the message (incl. the boss
//                      approval link) prefilled.

function appBaseUrl(): string {
  return (
    process.env.APP_BASE_URL ??
    (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : "http://localhost:3000")
  ).replace(/\/$/, "");
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "GET" && req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }
  const auth = await requireUser(req);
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

  let bossPhone: string;
  try {
    bossPhone = normalizeMyPhone(input.boss_phone);
  } catch (e: any) {
    return res.status(400).json({ error: e.message });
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
      request_date: input.request_date,
      reason: input.reason,
      boss_name: input.boss_name,
      boss_phone: bossPhone,
      message: messageWithLink,
      language: input.language,
      token,
      status: "pending",
    })
    .select()
    .single();
  if (error) return res.status(500).json({ error: error.message });

  return res.status(201).json({
    request: data,
    wa_url: buildWaUrl(bossPhone, messageWithLink),
  });
}
