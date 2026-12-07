import type { NextApiRequest, NextApiResponse } from "next";
import { requireUser } from "@/lib/api-auth";
import { askIlmu } from "@/lib/ilmu";
import { buildWaUrl } from "@/lib/whatsapp";
import { tokenExpired } from "@/lib/requests";
import { mytTodayIso } from "@/lib/dates";
import { formatMyDate } from "@/lib/boss-side";
import { nudgeFallbackMessage } from "@/lib/manual-templates";
import { appBaseUrl } from "@/lib/server-url";

// POST /api/requests/[id]/nudge — draft a short, friendly follow-up via ILMU
// and open a fresh wa.me link. Only allowed while the request is still
// pending and the approval link is still valid. Overdue-ness is computed at
// read time; nudging just records nudged_at / nudge_count.

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }
  const auth = await requireUser(req);
  if (!auth) return res.status(401).json({ error: "Not signed in" });

  const { id } = req.query as { id?: string };
  if (!id || !/^[0-9a-f-]{36}$/i.test(id)) {
    return res.status(400).json({ error: "Valid request id is required" });
  }

  const { data: request, error: fetchError } = await auth.client
    .from("requests")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  if (fetchError) return res.status(500).json({ error: fetchError.message });
  if (!request) return res.status(404).json({ error: "Request not found" });
  if (request.status !== "pending") {
    return res.status(409).json({ error: "Only pending requests can be nudged" });
  }
  if (tokenExpired(request.created_at, request.request_date, mytTodayIso())) {
    return res.status(409).json({
      error: "The approval link for this request has expired. Please send a new request to your boss.",
    });
  }

  const SYSTEM = `You are ILMU, helping Malaysian working students communicate with their part-time job bosses over WhatsApp. Write natural, respectful, concise messages. Do not include links.`;
  const langLabel =
    request.language === "bm"
      ? "Bahasa Melayu"
      : request.language === "manglish"
        ? "casual Manglish (Malaysian English)"
        : "English";
  const prompt = [
    "Write a very short, friendly WhatsApp follow-up to the boss, politely reminding them about a request they have not replied to yet.",
    `Boss's name: ${request.boss_name}.`,
    `Date requested off / shift change: ${formatMyDate(request.request_date)}.`,
    `Reason: ${request.reason}.`,
    `Write the message in this language: ${langLabel}.`,
    "Under 40 words. Greet the boss by name. No passive aggression.",
  ].join("\n");

  let followUp: string;
  try {
    followUp = (
      await askIlmu(SYSTEM, [{ type: "text", text: prompt }], { maxTokens: 300 })
    ).trim();
  } catch {
    // ILMU down: use a short fixed template in the request's saved language
    // so nudges always work.
    followUp = nudgeFallbackMessage(
      request.language,
      request.boss_name,
      formatMyDate(request.request_date),
      request.reason,
    );
  }

  // ILMU writes only the message text (no links); the approval link is
  // appended here so the boss can respond directly from the follow-up.
  const followUpWithLink = `${followUp}\n\nPlease respond here: ${appBaseUrl()}/r/${request.token}`;
  const waUrl = buildWaUrl(request.boss_phone, followUpWithLink);

  const { data: updated, error: updateError } = await auth.client
    .from("requests")
    .update({
      nudged_at: new Date().toISOString(),
      nudge_count: (request.nudge_count ?? 0) + 1,
    })
    .eq("id", id)
    .select()
    .single();
  if (updateError) return res.status(500).json({ error: updateError.message });

  return res.status(200).json({ request: updated, wa_url: waUrl });
}
