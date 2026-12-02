import type { NextApiRequest, NextApiResponse } from "next";
import { parseSchedule, parseScheduleBlocks } from "@/lib/ilmu";
import { requireUser } from "@/lib/api-auth";
import type { Event } from "@/lib/types";

export const config = {
  api: { bodyParser: { sizeLimit: "10mb" } }, // roster screenshots can be big
};

// POST /api/parse
// Two modes:
// 1. { text?, file? }            → parse with ILMU, return events for review (no save)
// 2. { save: true, events: [...] } → save already-confirmed events to Supabase
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

  const { text, file, save, events: confirmedEvents } = req.body as {
    text?: string;
    file?: { base64: string; mediaType: string };
    save?: boolean;
    events?: Event[];
  };

  // --- Save mode: the review page sends confirmed events; no ILMU call needed ---
  if (save) {
    if (!Array.isArray(confirmedEvents) || confirmedEvents.length === 0) {
      return res.status(400).json({ error: "No events to save" });
    }
    // Server-side sanity check — never trust client rows blindly
    const valid = confirmedEvents.filter(
      (e) =>
        (e.kind === "class" || e.kind === "shift") &&
        !!e.title &&
        /^\d{4}-\d{2}-\d{2}$/.test(e.date ?? "") &&
        /^\d{2}:\d{2}$/.test(e.start_time ?? "") &&
        /^\d{2}:\d{2}$/.test(e.end_time ?? ""),
    );
    if (valid.length === 0) {
      return res.status(400).json({ error: "Events failed validation (bad date/time format)" });
    }
    // Save as the signed-in user (RLS-scoped client), so imported events
    // appear on their calendar. Null user_id rows would be hidden by RLS.
    const auth = await requireUser(req);
    if (!auth) return res.status(401).json({ error: "Sign in to save events" });
    try {
      const rows = valid.map((e) => ({
        kind: e.kind,
        title: e.title,
        location: e.location ?? null,
        date: e.date,
        start_time: e.start_time,
        end_time: e.end_time,
        raw_source: (text ?? "").slice(0, 2000) || null,
        user_id: auth.user.id,
      }));
      const { data, error } = await auth.client.from("events").insert(rows).select();
      if (error) return res.status(500).json({ error: `Failed to save: ${error.message}` });
      return res.status(200).json({ events: data, saved: data.length });
    } catch (err: any) {
      console.error("parse endpoint save:", err);
      return res.status(500).json({ error: err.message ?? "Save failed" });
    }
  }

  // --- Parse mode ---
  if (!text && !file) {
    return res.status(400).json({ error: "Provide text or a file to parse" });
  }
  const isPdf = file?.mediaType === "application/pdf";
  const isImage = !!file?.mediaType?.startsWith("image/");
  if (file && !isPdf && !isImage) {
    return res.status(400).json({ error: `Unsupported file type: ${file.mediaType}. Upload a PDF or image.` });
  }

  try {
    const parsed = await parseSchedule(parseScheduleBlocks(text, file));

    return res.status(200).json({ events: parsed });
  } catch (err: any) {
    console.error("parse endpoint:", err);
    res.status(500).json({ error: err.message ?? "Parsing failed" });
  }
}
