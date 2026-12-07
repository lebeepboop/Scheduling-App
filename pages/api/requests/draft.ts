import type { NextApiRequest, NextApiResponse } from "next";
import { requireUser } from "@/lib/api-auth";
import { askIlmu } from "@/lib/ilmu";
import { requestDraftSchema, type RequestDraftInput } from "@/lib/request-schema";

// POST /api/requests/draft — ask ILMU to write a polite WhatsApp message to
// the boss. Returns the draft text only; nothing is saved. Module 3 must go
// through askIlmu() — never call the LLM API directly.

const LANG_LABEL: Record<string, string> = {
  en: "English",
  bm: "Bahasa Melayu",
  manglish: "Manglish (casual Malaysian English, the way people actually WhatsApp)",
};

function buildPrompt(input: RequestDraftInput): string {
  const lines: string[] = [
    "Write a short, polite WhatsApp message from a working student to their boss asking to be excused from the shift below (or for the day off).",
    `Date requested: ${input.request_date}.`,
    `Reason: ${input.reason}.`,
    `Boss's name: ${input.boss_name}.`,
    `Language: ${LANG_LABEL[input.language] ?? "English"}.`,
    "Keep it under 120 words. Greet the boss by name. Do NOT invent details that are not given. Do not include any links or signatures.",
  ];
  if (input.shift_description) {
    lines.push(`The shift in question: ${input.shift_description}.`);
  }
  if (input.clash_description) {
    lines.push(`It clashes with this class — mention it: ${input.clash_description}.`);
  }
  if (input.cover_description) {
    lines.push(`A coworker has agreed to cover this shift — mention that: ${input.cover_description}.`);
  }
  return lines.join("\n");
}

const SYSTEM = `You are ILMU, helping Malaysian working students communicate with their part-time job bosses over WhatsApp. Write natural, respectful, concise messages.`;

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }
  const auth = await requireUser(req);
  if (!auth) return res.status(401).json({ error: "Not signed in" });

  const parsed = requestDraftSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid request" });
  }

  try {
    const draft = await askIlmu(
      SYSTEM,
      [{ type: "text", text: buildPrompt(parsed.data) }],
      { maxTokens: 500 },
    );
    return res.status(200).json({ draft: draft.trim() });
  } catch (e: any) {
    return res.status(502).json({ error: e.message ?? "ILMU draft failed" });
  }
}
