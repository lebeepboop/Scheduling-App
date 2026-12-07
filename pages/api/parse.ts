import type { NextApiRequest, NextApiResponse } from "next";
import { parseSchedule, parseScheduleBlocks, IlmuEmptyError, IlmuTooLongError, IlmuUnavailableError, IlmuUnusableError } from "@/lib/ilmu";
import { requireUser } from "@/lib/api-auth";
import { coworkerShiftsSchema } from "@/lib/cover-schema";
import { sanitizeCoworkers } from "@/lib/cover";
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

  // Both modes require a signed-in user (checked BEFORE calling ILMU in
  // parse mode, so anonymous traffic can never trigger an expensive call).
  const auth = await requireUser(req);
  if (!auth) return res.status(401).json({ error: "Sign in to import your schedule" });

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
    // All or nothing: never drop an event without telling the student.
    if (valid.length !== confirmedEvents.length) {
      return res.status(400).json({ error: "Every event needs a title, a date and times. Fill in what's missing, or untick it." });
    }
    // Optional coworkers' shifts from a multi-staff roster (cover suggestions).
    // Validated one by one — bad rows are skipped and never block the
    // student's own events below.
    const coworkers = sanitizeCoworkers(Array.isArray(req.body?.coworkers) ? req.body.coworkers : []);
    // Save as the signed-in user (RLS-scoped client), so imported events
    // appear on their calendar. Null user_id rows would be hidden by RLS.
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
      // Skip shifts that are already there from the boss's published roster.
      const shiftDates = [...new Set(rows.filter((r) => r.kind === "shift").map((r) => r.date))];
      const fromBoss = new Set<string>();
      if (shiftDates.length > 0) {
        const { data: linked, error: linkedError } = await auth.client
          .from("events")
          .select("date, start_time, end_time")
          .eq("kind", "shift")
          .not("workplace_shift_id", "is", null)
          .in("date", shiftDates);
        if (linkedError) console.error("parse endpoint roster check:", linkedError.message);
        for (const e of linked ?? []) fromBoss.add(`${e.date}|${e.start_time.slice(0, 5)}|${e.end_time.slice(0, 5)}`);
      }
      const newRows = rows.filter(
        (r) => r.kind !== "shift" || !fromBoss.has(`${r.date}|${r.start_time}|${r.end_time}`),
      );
      const skipped = rows.length - newRows.length;
      const { data, error } =
        newRows.length > 0
          ? await auth.client.from("events").insert(newRows).select()
          : { data: [], error: null };
      if (error) return res.status(500).json({ error: `Failed to save: ${error.message}` });

      // Coworkers: insert the new rows FIRST, then delete the user's older
      // rows for those dates by created_at (all rows in one insert share the
      // same created_at). A failure here must not affect the student's own
      // events, which are already saved and reported above.
      let savedCoworkers = 0;
      if (coworkers.length > 0) {
        try {
          const coworkerRows = coworkers.map((c) => ({
            user_id: auth.user.id,
            staff_name: c.staff_name,
            date: c.date,
            start_time: c.start_time.slice(0, 5),
            end_time: c.end_time.slice(0, 5),
            location: c.location ?? null,
          }));
          const inserted = await auth.client
            .from("roster_shifts")
            .insert(coworkerRows)
            .select("id, created_at");
          if (!inserted.error && inserted.data && inserted.data.length > 0) {
            savedCoworkers = inserted.data.length;
            const insertedAt = (inserted.data as { created_at: string }[])[0].created_at;
            const dates = [...new Set(coworkerRows.map((c) => c.date))];
            const deleted = await auth.client
              .from("roster_shifts")
              .delete()
              .eq("user_id", auth.user.id)
              .in("date", dates)
              .lt("created_at", insertedAt);
            if (deleted.error) console.error("parse endpoint coworker delete:", deleted.error);
          } else if (inserted.error) {
            console.error("parse endpoint coworker insert:", inserted.error);
          }
        } catch (coworkerErr) {
          console.error("parse endpoint coworker save:", coworkerErr);
        }
      }

      return res.status(200).json({ events: data, saved: data.length, skipped, saved_coworkers: savedCoworkers });
    } catch (err: any) {
      console.error("parse endpoint save:", err);
      return res.status(500).json({ error: err.message ?? "Save failed" });
    }
  }

  // --- Parse mode --- (auth already checked above, before ILMU)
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
  } catch (err) {
    // Technical details stay in the server log; the student gets a clear
    // message with a sensible status.
    console.error("parse endpoint:", err instanceof Error ? err.message : err);
    if (err instanceof IlmuEmptyError) {
      return res.status(422).json({ error: err.message });
    }
    if (err instanceof IlmuTooLongError) {
      return res.status(422).json({ error: err.message });
    }
    if (err instanceof IlmuUnusableError) {
      return res.status(502).json({ error: err.message });
    }
    return res.status(502).json({ error: new IlmuUnavailableError().message });
  }
}
