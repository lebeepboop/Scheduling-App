import type { Event } from "./types";
import { mytTodayIso } from "./dates";
import {
  flattenDayGroups,
  parseReplyWithRetry,
  IlmuUnavailableError,
  IlmuTooLongError,
  IlmuEmptyError,
  IlmuUnusableError,
  ReplyNotJsonError,
} from "./parse-reply";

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

// Ask ILMU for a reply, also exposing the API's stop_reason (the caller
// decides what a truncated reply means).
export async function askIlmuWithMeta(
  systemPrompt: string,
  blocks: IlmuBlock[],
  opts?: { maxTokens?: number },
): Promise<{ text: string; stopReason: string | null }> {
  const apiKey = process.env.ILMU_API_KEY ?? process.env.ANTHROPIC_API_KEY;
  // Dedicated name — do NOT use ILMU_BASE_URL, the ILMU CLI sets that var globally
  // (https://ilmu.invalid) and it would override .env.local.
  const baseUrl = (
    process.env.ILMU_API_BASE_URL ??
    "https://api.ilmu.ai/anthropic"
  ).replace(/\/$/, "");
  if (!apiKey) throw new IlmuUnavailableError("ILMU_API_KEY is not set in .env.local");

  const res = await fetch(`${baseUrl}/v1/messages`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: MODEL,
      max_tokens: opts?.maxTokens ?? 4000,
      system: systemPrompt,
      messages: [{ role: "user", content: blocks }],
    }),
  });

  if (!res.ok) {
    const body = await res.text();
    throw new IlmuUnavailableError(`ILMU request failed (${res.status}): ${body.slice(0, 500)}`);
  }

  const data = await res.json();
  const text = data.content
    ?.filter((b: { type: string }) => b.type === "text")
    .map((b: { text: string }) => b.text)
    .join("");
  if (!text) throw new IlmuUnavailableError("ILMU returned no text content");
  return { text, stopReason: typeof data.stop_reason === "string" ? data.stop_reason : null };
}

export async function askIlmu(
  systemPrompt: string,
  blocks: IlmuBlock[],
  { maxTokens = 4000 }: { maxTokens?: number } = {},
): Promise<string> {
  return (await askIlmuWithMeta(systemPrompt, blocks, { maxTokens })).text;
}

// Ask ILMU for JSON and parse it. LLMs occasionally wrap JSON in ```json fences
// or add prose, so strip those before parsing. Not-valid-JSON is signalled
// with ReplyNotJsonError so the caller can retry.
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
  return parseJsonReply<T>(text);
}

// Strip ```json fences / prose, then parse. Throws ReplyNotJsonError.
export function parseJsonReply<T>(text: string): T {
  const cleaned = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  const start = cleaned.search(/[[{]/);
  if (start === -1) throw new ReplyNotJsonError(cleaned.slice(0, 200));
  const end = Math.max(cleaned.lastIndexOf("]"), cleaned.lastIndexOf("}"));
  try {
    return JSON.parse(cleaned.slice(start, end + 1)) as T;
  } catch {
    throw new ReplyNotJsonError(cleaned.slice(start, start + 200));
  }
}

export interface ParsedEvent {
  kind: "class" | "shift";
  title: string;
  location?: string;
  // "" = the source didn't say. The person fills it in before saving.
  date: string;
  start_time: string;
  end_time: string;
  // The source gave a weekday but no date ("Mon"), so the week is not known.
  // date is then the nearest upcoming one (set in parse-reply.ts, not by ILMU).
  weekday_only?: boolean;
  // True ONLY for classes in a regular weekly timetable that gives weekdays
  // without specific dates ("Mon 8-10"). False for shifts, one-off or
  // replacement classes, and anything with a specific date. Missing or
  // non-boolean values are treated as false (see expandRepeats).
  repeats_weekly?: boolean;
}

// Flatten the day-grouped roster shape:
// [{ date, shifts: [{ staff, time: "1130AM - 730PM", note?, location? }] }]
// Moved to lib/parse-reply.ts (parseReplyWithRetry's tests use it there);
// re-exported below for compatibility.

const PARSE_SYSTEM = `You are ILMU, a scheduling assistant for Malaysian working students.
Extract every scheduled event from the user's input. Input may be a university timetable (classes)
or a work roster (shifts), as text, PDF, or a screenshot.

OUTPUT FORMAT — respond with EXACTLY this JSON object, nothing else:
{"events":[{"kind":"class","title":"TXL2063 Data Structures","location":"BK5 BLOCK C","date":null,"weekday":"Monday","start_time":"08:00","end_time":"10:00","repeats_weekly":true},{"kind":"shift","title":"CARMEN — Shift 6:30PM-11PM","location":"Mid Valley","date":"2026-12-15","start_time":"18:30","end_time":"23:00","repeats_weekly":false},{"kind":"shift","title":"BEN — Shift","date":null,"weekday":"Wednesday","start_time":"18:00","end_time":null}]}
If there is no schedule in the input at all, respond with exactly: {"events":[]}

NEVER GUESS. A wrong time is worse than a missing one, and the user fills in what is missing:
- If an entry has no start time or no end time written for it, use null for that field.
  "AINA 6pm" is start_time "18:00", end_time null. Never work out an end time from a usual shift
  or class length, and never copy a time or day from another person or row.
- A name listed under a day with no time is still a shift: return it with start_time null and end_time null.
- If neither a date nor a weekday is given for an entry, date and weekday are both null. Do not use today's date.
- Still return every entry that has something missing. Never leave it out.
- Do not put a time in the title unless it is written in the input.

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
- WEEKDAY WITHOUT A DATE: if an entry has only a weekday ("Mon", "ISN") and nothing in the input says which
  week it is, set date to null and weekday to the English day name. Never work out a date for it yourself.
  If the input does give dates (e.g. a heading "14-20 Dec", or "17 Dec", "esok"), set date and leave weekday out.
- Malay days: ISN/Isnin = Monday, SEL/Selasa = Tuesday, RAB/Rabu = Wednesday, KHA/Khamis = Thursday,
  JUM/Jumaat = Friday, SAB/Sabtu = Saturday, AHD/Ahad = Sunday.
- A weekday is never a staff name. If a shift has no staff name, the title is just "Shift".
- Return {"events":[]} only if the input truly contains no schedule at all.`;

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

// Run one parse ask through the reply handler with one retry. Network/API
// failures inside ask are wrapped as IlmuUnavailableError.
async function askReplyOnce(blocks: IlmuBlock[]): Promise<unknown> {
  try {
    const { text, stopReason } = await askIlmuWithMeta(PARSE_SYSTEM, blocks, {
      maxTokens: 8000,
    });
    // A truncated reply cannot be fixed by retrying with the same input.
    if (stopReason === "max_tokens") throw new IlmuTooLongError();
    return parseJsonReply<unknown>(text);
  } catch (e) {
    if (
      e instanceof IlmuTooLongError ||
      e instanceof ReplyNotJsonError
    ) {
      throw e;
    }
    throw new IlmuUnavailableError(e instanceof Error ? e.message : String(e));
  }
}

export async function parseSchedule(
  blocks: IlmuBlock[],
): Promise<ParsedEvent[]> {
  try {
    return await parseReplyWithRetry(() => askReplyOnce(blocks));
  } catch (e) {
    // IlmuEmptyError / IlmuUnusableError / IlmuTooLongError keep their
    // friendly messages; anything else is an ILMU availability problem.
    if (e instanceof IlmuEmptyError || e instanceof IlmuUnusableError || e instanceof IlmuTooLongError) {
      throw e;
    }
    console.error("[ilmu] parse failed:", e instanceof Error ? e.message : e);
    throw new IlmuUnavailableError();
  }
}

export {
  IlmuEmptyError,
  IlmuUnusableError,
  IlmuUnavailableError,
  IlmuTooLongError,
  parseIlmuReply,
  parseReplyWithRetry,
  flattenDayGroups,
} from "./parse-reply";

export type { Event };
