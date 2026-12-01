import type { NextApiRequest, NextApiResponse } from "next";
import { parseSchedule, parseScheduleBlocks } from "@/lib/ilmu";
import { supabaseServer } from "@/lib/supabase-server";
import type { Event } from "@/lib/types";

export const config = {
  api: { bodyParser: { sizeLimit: "10mb" } }, // roster screenshots can be big
};

// POST /api/parse
// Body: { text?: string, file?: { base64, mediaType }, save?: boolean, user_id?: string }
// file.mediaType can be "application/pdf" or an image type (roster screenshot).
// Returns the parsed events for the student to review. If save=true, also writes
// them to the events table (the "confirm" step from the Review page).
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

  const { text, file, save, user_id } = req.body as {
    text?: string;
    file?: { base64: string; mediaType: string };
    save?: boolean;
    user_id?: string;
  };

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

    if (!save) {
      return res.status(200).json({ events: parsed });
    }

    // Save confirmed events. Module 2 owns the events table + Supabase auth;
    // until that lands we accept user_id from the client.
    const rows: Event[] = parsed.map((e) => ({
      ...e,
      user_id: user_id ?? null,
      raw_source: (text ?? "").slice(0, 2000) || undefined,
    }));
    const { data, error } = await supabaseServer().from("events").insert(rows).select();
    if (error) return res.status(500).json({ error: `Failed to save: ${error.message}` });

    return res.status(200).json({ events: data, saved: data.length });
  } catch (err: any) {
    console.error("parse endpoint:", err);
    res.status(500).json({ error: err.message ?? "Parsing failed" });
  }
}
