import type { NextApiRequest, NextApiResponse } from "next";
import { randomBytes } from "crypto";
import { requireUser } from "@/lib/api-auth";
import { coverCreateSchema } from "@/lib/cover-schema";
import { normalizeMyPhone, buildWaUrl } from "@/lib/whatsapp";
import { appBaseUrl } from "@/lib/server-url";
import { mytTodayIso } from "@/lib/dates";

// GET  /api/cover — the signed-in student's cover asks, newest first.
// POST /api/cover — save a cover ask for one of the student's own shifts and
//                   return the wa.me URL with the /c/<token> link appended.
// The student's own client is used, so row-level security applies throughout.

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "GET" && req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }
  const auth = await requireUser(req);
  if (!auth) return res.status(401).json({ error: "Not signed in" });

  if (req.method === "GET") {
    const { data, error } = await auth.client
      .from("cover_requests")
      .select("*")
      .order("created_at", { ascending: false });
    if (error) return res.status(500).json({ error: error.message });
    return res.status(200).json({ covers: data ?? [] });
  }

  const parsed = coverCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid cover request" });
  }
  const input = parsed.data;

  let phone: string;
  try {
    phone = normalizeMyPhone(input.coworker_phone);
  } catch (e: any) {
    return res.status(400).json({ error: e.message });
  }

  // Load the shift with the student's own client and copy its details here —
  // never trust the client's copy of date/times/location.
  const { data: shift, error: shiftError } = await auth.client
    .from("events")
    .select("id, kind, date, start_time, end_time, location")
    .eq("id", input.shift_event_id)
    .maybeSingle();
  if (shiftError) return res.status(500).json({ error: shiftError.message });
  if (!shift || shift.kind !== "shift") {
    return res.status(404).json({ error: "Shift not found" });
  }
  if (shift.date < mytTodayIso()) {
    return res.status(400).json({ error: "This shift has already passed" });
  }

  if (input.swap && input.swap.date < mytTodayIso()) {
    return res.status(400).json({ error: "The shift you'd take in return has already passed" });
  }

  // Optional clash context: save it only if it is one of the student's own
  // classes. A bad id must never block the request.
  let clashEventId: string | null = null;
  if (input.clash_event_id) {
    try {
      const { data: clash } = await auth.client
        .from("events")
        .select("id, kind")
        .eq("id", input.clash_event_id)
        .maybeSingle();
      if (clash && clash.kind === "class") clashEventId = clash.id;
    } catch {
      clashEventId = null;
    }
  }

  const token = randomBytes(24).toString("base64url");
  const { data: cover, error: insertError } = await auth.client
    .from("cover_requests")
    .insert({
      user_id: auth.user.id,
      shift_event_id: shift.id,
      clash_event_id: clashEventId,
      shift_date: shift.date,
      start_time: shift.start_time,
      end_time: shift.end_time,
      location: shift.location ?? null,
      coworker_name: input.coworker_name,
      coworker_phone: phone,
      message: input.message,
      language: input.language,
      token,
      ...(input.swap
        ? {
            return_date: input.swap.date,
            return_start_time: input.swap.start_time,
            return_end_time: input.swap.end_time,
            return_location: input.swap.location || null,
          }
        : {}),
    })
    .select()
    .single();
  if (insertError) return res.status(500).json({ error: insertError.message });

  const coverUrl = `${appBaseUrl()}/c/${token}`;
  return res.status(201).json({
    cover,
    wa_url: buildWaUrl(phone, `${input.message}\n\n${coverUrl}`),
  });
}
