import type { NextApiRequest, NextApiResponse } from "next";
import { requireUser } from "@/lib/api-auth";
import { askIlmu } from "@/lib/ilmu";
import { buildWaUrl } from "@/lib/whatsapp";
import { appBaseUrl } from "@/lib/server-url";
import { checkRoster, type CheckRequest, type CheckShift } from "@/lib/roster-check";
import { formatRange, mytTodayIso } from "@/lib/dates";
import { formatMyDate } from "@/lib/boss-side";
import {
  approvalLinkLabel,
  fallbackMessage,
  formatApprovalDate,
} from "@/lib/remind-message";
import type { RequestLanguage } from "@/lib/request-schema";

// POST /api/requests/[id]/remind — "Your boss forgot" follow-up. Body:
// { event_id }. The server re-checks that this request/shift pair really is
// a forgotten shift (re-rostered after an approval); otherwise 409. ILMU
// drafts a short polite message in the request's language; the /r/<token>
// link is appended in code, never written by ILMU. If ILMU fails, a fixed
// template in the same language is used so the student can still send.

const SYSTEM = `You are ILMU, helping Malaysian working students communicate with their part-time job bosses over WhatsApp. Write natural, respectful, concise messages. Do not include links. Never sound accusing.`;

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

  const auth = await requireUser(req);
  if (!auth) return res.status(401).json({ error: "Not signed in" });

  const { id } = req.query as { id?: string };
  if (!id || !/^[0-9a-f-]{36}$/i.test(id)) {
    return res.status(400).json({ error: "Valid request id is required" });
  }
  const event_id = typeof req.body?.event_id === "string" ? req.body.event_id : "";
  if (!/^[0-9a-f-]{36}$/i.test(event_id)) {
    return res.status(400).json({ error: "Valid event_id is required" });
  }

  const { data: request, error: fetchError } = await auth.client
    .from("requests")
    .select("id, request_date, shift_event_id, responded_at, boss_name, boss_phone, language, token, status")
    .eq("id", id)
    .maybeSingle();
  if (fetchError) return res.status(500).json({ error: fetchError.message });
  if (!request) return res.status(404).json({ error: "Request not found" });

  // Re-check server-side that this pair is really a forgotten shift.
  const [shiftsRes] = await Promise.all([
    auth.client
      .from("events")
      .select("id, date, start_time, end_time, created_at")
      .eq("kind", "shift"),
  ]);
  if (shiftsRes.error) return res.status(500).json({ error: shiftsRes.error.message });

  const check = checkRoster(
    [request as unknown as CheckRequest],
    (shiftsRes.data ?? []) as CheckShift[],
    mytTodayIso(),
  );
  const forgotten = check.forgotten.find(
    (f) => f.request_id === request.id && f.event_id === event_id,
  );
  if (!forgotten) {
    return res.status(409).json({
      error: "This day off is not currently forgotten — the shift may have changed. Refresh and try again.",
    });
  }

  const lang = (request.language ?? "en") as RequestLanguage;
  const shiftDate = formatMyDate(request.request_date);
  const shiftTimes = formatRange(forgotten.start_time, forgotten.end_time);
  const approvedOn = formatApprovalDate(request.responded_at ?? "");
  const prompt = [
    "Write a very short, polite, non-accusing WhatsApp message to the boss.",
    `Boss's name: ${request.boss_name}.`,
    `The student is rostered on a new shift: ${shiftDate}, ${shiftTimes}.`,
    `But the boss already approved that day off — approved on ${approvedOn}.`,
    "Politely remind the boss and ask them to check the roster. Under 45 words.",
    `Write the message in this language: ${lang === "bm" ? "Bahasa Melayu" : lang === "manglish" ? "casual Manglish (Malaysian English)" : "English"}.`,
  ].join("\n");

  let message: string;
  try {
    const text = await askIlmu(SYSTEM, [{ type: "text", text: prompt }], { maxTokens: 300 });
    message =
      text.trim() ||
      fallbackMessage(lang, request.boss_name, request.request_date, request.responded_at ?? "", forgotten.start_time, forgotten.end_time);
  } catch {
    message = fallbackMessage(lang, request.boss_name, request.request_date, request.responded_at ?? "", forgotten.start_time, forgotten.end_time);
  }

  const followUpWithLink = `${message}\n\n${approvalLinkLabel(lang)} ${appBaseUrl()}/r/${request.token}`;
  return res.status(200).json({ wa_url: buildWaUrl(request.boss_phone, followUpWithLink) });
}
