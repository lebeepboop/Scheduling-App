import type { Event } from "./types";
import { mytTodayIso } from "./dates";

// Shared ILMU helper — set up on Day 1 so Module 3 (draft messages) can reuse it.
// Any module that needs the LLM goes through askIlmu() instead of calling the API directly.
// Uses the ILMU API (Anthropic-compatible protocol): set ILMU_API_KEY + ILMU_BASE_URL
// in .env.local, or it falls back to ANTHROPIC_API_KEY if you use Anthropic directly.

const MODEL = process.env.ILMU_MODEL || "ilmu-glm-5.3-flash";

interface IlmuBlock {
  type: "text" | "image" | "document";
  text?: string;
  source?: {
    type: "base64";
    media_type: string;
    data: string;
  };
}

export async function askIlmu(
  systemPrompt: string,
  blocks: IlmuBlock[],
  { maxTokens = 4000 }: { maxTokens?: number } = {},
): Promise<string> {
  const apiKey = process.env.ILMU_API_KEY ?? process.env.ANTHROPIC_API_KEY;
  // Dedicated name — do NOT use ILMU_BASE_URL, the ILMU CLI sets that var globally
  // (https://ilmu.invalid) and it would override .env.local.
  const baseUrl = (
    process.env.ILMU_API_BASE_URL ??
    "https://api.ilmu.ai/anthropic"
  ).replace(/\/$/, "");
  if (!apiKey) throw new Error("ILMU_API_KEY is not set in .env.local");

  const res = await fetch(`${baseUrl}/v1/messages`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: MODEL,
      max_tokens: maxTokens,
      system: systemPrompt,
      messages: [{ role: "user", content: blocks }],
    }),
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`ILMU request failed (${res.status}): ${body.slice(0, 500)}`);
  }

  const data = await res.json();
  const text = data.content
    ?.filter((b: { type: string }) => b.type === "text")
    .map((b: { text: string }) => b.text)
    .join("");
  if (!text) throw new Error("ILMU returned no text content");
  return text;
}

// Ask ILMU for JSON and parse it. LLMs occasionally wrap JSON in ```json fences
// or add prose, so strip those before parsing.
export async function askIlmuJson<T>(
  systemPrompt: string,
  blocks: IlmuBlock[],
  opts?: { maxTokens?: number },
): Promise<T> {
  const text = await askIlmu(
    `${systemPrompt}\n\nRespond with ONLY valid JSON, no markdown fences, no explanation.`,
    blocks,
    opts,
  );
  const cleaned = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  const start = cleaned.search(/[[{]/);
  if (start === -1) throw new Error(`ILMU returned non-JSON output: ${cleaned.slice(0, 200)}`);
  const end = Math.max(cleaned.lastIndexOf("]"), cleaned.lastIndexOf("}"));
  return JSON.parse(cleaned.slice(start, end + 1)) as T;
}

export interface ParsedEvent {
  kind: "class" | "shift";
  title: string;
  location?: string;
  date: string;
  start_time: string;
  end_time: string;
  // True ONLY for classes in a regular weekly timetable that gives weekdays
  // without specific dates ("Mon 8-10"). False for shifts, one-off or
  // replacement classes, and anything with a specific date. Missing or
  // non-boolean values are treated as false (see expandRepeats).
  repeats_weekly?: boolean;
}

// Flatten the day-grouped roster shape:
// [{ date, shifts: [{ staff, time: "1130AM - 730PM", note?, location? }] }]
function flattenDayGroups(days: any[]): ParsedEvent[] {
  const out: ParsedEvent[] = [];
  for (const day of days) {
    const date = day?.date;
    if (!date || !Array.isArray(day.shifts)) continue;
    for (const s of day.shifts) {
      if (!s?.staff || !s?.time) continue; // null time = OFF cell
      const t = String(s.time).toUpperCase().replace(/\s+/g, " ");
      const range = t.match(/(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?\s*[-–]\s*(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?/);
      if (!range) continue;
      const to24 = (h: string, min: string | undefined, ampm?: string): string => {
        let hh = parseInt(h, 10);
        const mm = min ? String(parseInt(min, 10)).padStart(2, "0") : "00";
        let ap = ampm?.toUpperCase();
        // Roster shorthand "1130AM - 730PM": the range's AM/PM applies to both ends contextually.
        if (!ap) ap = hh >= 8 ? "AM" : "PM"; // 11 => 11AM; 6 => 6PM (work hours)
        if (ap === "PM" && hh < 12) hh += 12;
        if (ap === "AM" && hh === 12) hh = 0;
        return String(hh).padStart(2, "0") + ":" + mm;
      };
      const start = to24(range[1], range[2], range[3]);
      const end = to24(range[4], range[5], range[6]);
      const staff = String(s.staff).toUpperCase();
      const notes = s.note ? ` (${s.note})` : "";
      out.push({
        kind: "shift",
        title: `${staff} — Shift${notes}`,
        location: s.location ?? undefined,
        date,
        start_time: start,
        end_time: end,
      });
    }
  }
  return out;
}

const PARSE_SYSTEM = `You are ILMU, a scheduling assistant for Malaysian working students.
Extract every scheduled event from the user's input. Input may be a university timetable (classes)
or a work roster (shifts), as text, PDF, or a screenshot.

Rules:
- kind: "class" for timetable entries, "shift" for work roster entries.
- repeats_weekly: true ONLY for classes in a regular weekly timetable that gives
  weekdays without specific dates (e.g. "Mon 8-10" for the semester). It is false
  (or omitted) for work shifts, one-off or replacement classes, and anything
  with a specific date ("17 Dec", "esok", "next Monday"). Only classes can repeat.
- date: ISO format YYYY-MM-DD. Resolve relative dates ("next Monday", "esok") using today's date given below.
- start_time / end_time: 24-hour HH:MM.
- Times may be written like "8-10am", "2.30pm", "1130AM – 730PM", "1830-2230" — convert them.
  "1130AM" means 11:30. A time like "10/11PM" (close) means 22:00 unless a specific end time is given.
- location: classroom / branch / outlet if present, otherwise omit.
- WORK ROSTER TABLES: rosters often list several staff names as columns or rows.
  Extract a shift entry for EVERY staff member and day that has a shift — not just one person.
  Put the staff name at the start of the title, e.g. "CARMEN — Shift 6:30PM-11PM".
  Skip cells that are "-", "OFF", or empty. Keep special notes in the title when present
  (e.g. "Event 6PM", "Full day") and put outlet/place names in location if identifiable.
- Skip cancelled or holiday entries.
- If a date is ambiguous (e.g. timetable says only "Mon" with no week), still return the nearest
  upcoming date matching that weekday.
- Return [] only if the input truly contains no schedule at all.`;

export interface UploadFile {
  base64: string;
  mediaType: string; // "application/pdf" or "image/*"
}

export function parseScheduleBlocks(
  text?: string,
  file?: UploadFile,
  today: string = mytTodayIso(),
): IlmuBlock[] {
  const blocks: IlmuBlock[] = [];
  if (file) {
    // PDFs go as document blocks, images as image blocks
    const blockType = file.mediaType === "application/pdf" ? "document" : "image";
    blocks.push({
      type: blockType,
      source: { type: "base64", media_type: file.mediaType, data: file.base64 },
    });
  }
  blocks.push({
    type: "text",
    text: `Today's date is ${today}. Extract all scheduled events from:\n\n${text ?? "(see attachment)"}`,
  });
  return blocks;
}

export async function parseSchedule(
  blocks: IlmuBlock[],
): Promise<ParsedEvent[]> {
  const parsed = await askIlmuJson<unknown>(
    PARSE_SYSTEM,
    blocks,
    { maxTokens: 8000 },
  );
  // Models vary in output shape between runs. Accept the flat event array, and also
  // normalize two common nested shapes:
  //   {"events": [...]} / {"schedule": [...]}
  //   [{"date": "...", "shifts": [{"staff": "CARMEN", "time": "6PM-11PM", ...}]}]
  let events: ParsedEvent[] = [];
  if (Array.isArray(parsed)) {
    events = parsed as ParsedEvent[];
  } else if (Array.isArray((parsed as any)?.events)) {
    events = (parsed as any).events;
  } else if (Array.isArray((parsed as any)?.schedule)) {
    events = (parsed as any).schedule;
  } else if (Array.isArray(parsed) === false && typeof parsed === "object") {
    // day-grouped shape: flatten each date's shifts into events
    const days = (parsed as any).days ?? (parsed as any).roster ?? (parsed as any).schedule_days;
    if (Array.isArray(days)) events = flattenDayGroups(days);
  }
  // Also handle the day-grouped shape returned AS an array of day objects
  if (events.length === 0 && Array.isArray(parsed) && parsed.length && (parsed[0] as any)?.shifts) {
    events = flattenDayGroups(parsed);
  }
  if (events.length === 0 && !Array.isArray(parsed)) {
    const days = (parsed as any)?.days;
    if (Array.isArray(days)) events = flattenDayGroups(days);
  }
  if (events.length === 0) throw new Error("ILMU returned a non-array result");
  // Sanity-check each event so bad rows never reach the review page
  const rows = events as ParsedEvent[];
  return rows.filter(
    (e: ParsedEvent) =>
      /^\d{4}-\d{2}-\d{2}$/.test(e.date ?? "") &&
      /^\d{2}:\d{2}$/.test(e.start_time ?? "") &&
      /^\d{2}:\d{2}$/.test(e.end_time ?? "") &&
      (e.kind === "class" || e.kind === "shift") &&
      !!e.title,
  );
}

export type { Event };
