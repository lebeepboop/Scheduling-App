import type { Event } from "./types";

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
  // ILMU_API_BASE_URL (from .env.local) wins; ignore a stale ILMU_BASE_URL from the shell.
  const baseUrl = (
    process.env.ILMU_API_BASE_URL ??
    process.env.ILMU_BASE_URL ??
    "https://api.ilmu.ai"
  )
    .replace(/\/$/, "")
    .replace(/ilmu\.invalid$/, "api.ilmu.ai");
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
}

const PARSE_SYSTEM = `You are ILMU, a scheduling assistant for Malaysian working students.
Extract every scheduled event from the user's input. Input may be a university timetable (classes)
or a work roster (shifts), as text, PDF, or a screenshot.

Rules:
- kind: "class" for timetable entries, "shift" for work roster entries.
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
  today = new Date().toISOString().slice(0, 10),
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
  // Models sometimes wrap the array in an object like {"events": [...]} — unwrap it.
  const events = Array.isArray(parsed)
    ? parsed
    : Array.isArray((parsed as any)?.events)
      ? (parsed as any).events
      : Array.isArray((parsed as any)?.schedule)
        ? (parsed as any).schedule
        : null;
  if (!events) throw new Error("ILMU returned a non-array result");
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
