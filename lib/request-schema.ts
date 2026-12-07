import { z } from "zod";

// Shared validation for Module 3 off-day requests — used by the request API
// routes and mirrored by the compose form, in the style of event-schema.ts.

export const REQUEST_LANGUAGES = ["en", "bm", "manglish"] as const;
export type RequestLanguage = (typeof REQUEST_LANGUAGES)[number];

export const requestDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD");

// Input for POST /api/requests/draft — what ILMU needs to write the message.
export const requestDraftSchema = z.object({
  request_date: requestDateSchema,
  reason: z.string().trim().min(1, "Reason is required").max(500),
  boss_name: z.string().trim().min(1, "Boss name is required").max(100),
  language: z.enum(REQUEST_LANGUAGES).default("en"),
  // Optional context for the draft: the shift being asked about, and the
  // class it clashes with (titles/times, plain strings — no ids needed).
  shift_description: z.string().trim().max(300).optional(),
  clash_description: z.string().trim().max(300).optional(),
  // Optional: a coworker has agreed to cover — ILMU should mention it.
  cover_description: z.string().trim().max(300).optional(),
});

export type RequestDraftInput = z.infer<typeof requestDraftSchema>;

// Input for POST /api/requests — saving the final request.
export const requestCreateSchema = z.object({
  shift_event_id: z
    .string()
    .regex(/^[0-9a-f-]{36}$/i, "Valid event id is required")
    .optional()
    .nullable(),
  clash_event_id: z
    .string()
    .regex(/^[0-9a-f-]{36}$/i, "Valid event id is required")
    .optional()
    .nullable(),
  // Optional link to an accepted cover ask (validated server-side).
  cover_id: z
    .string()
    .regex(/^[0-9a-f-]{36}$/i, "Valid cover id is required")
    .optional()
    .nullable(),
  request_date: requestDateSchema,
  reason: z.string().trim().min(1, "Reason is required").max(500),
  boss_name: z.string().trim().min(1, "Boss name is required").max(100),
  boss_phone: z
    .string()
    .trim()
    .min(9, "Boss WhatsApp number is required")
    .max(20, "Boss WhatsApp number looks too long"),
  message: z.string().trim().min(1, "Message is required").max(2000),
  language: z.enum(REQUEST_LANGUAGES).default("en"),
});

export type RequestCreateInput = z.infer<typeof requestCreateSchema>;

// Input for POST /api/requests/by-token/[token] — the boss's decision.
export const bossDecisionSchema = z.object({
  decision: z.enum(["approved", "rejected"]),
  note: z.string().trim().max(500).optional(),
});

export type BossDecisionInput = z.infer<typeof bossDecisionSchema>;
