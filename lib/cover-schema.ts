import { z } from "zod";
import { addDaysIso } from "./dates";
import { requestDateSchema, REQUEST_LANGUAGES } from "./request-schema";

// Shared validation for the cover feature (Module 3 extension).

const uuid = z.string().regex(/^[0-9a-f-]{36}$/i, "Valid id is required");
const time = z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/, "Time must be HH:MM");

// Input for POST /api/cover — the student asking a coworker to cover.
export const coverCreateSchema = z.object({
  shift_event_id: uuid,
  // Optional clashing class, loaded and validated server-side.
  clash_event_id: uuid.optional().nullable(),
  coworker_name: z.string().trim().min(1, "Name is required").max(100),
  coworker_phone: z
    .string()
    .trim()
    .min(9, "WhatsApp number is required")
    .max(20, "WhatsApp number looks too long"),
  message: z.string().trim().min(1, "Message is required").max(2000),
  language: z.enum(REQUEST_LANGUAGES).default("en"),
  // Optional swap: the coworker's shift the student takes in return.
  swap: z
    .object({
      date: requestDateSchema.refine((d) => addDaysIso(d, 0) === d, "That date doesn't exist"),
      start_time: time,
      end_time: time, // earlier than start_time = ends the next day
      location: z.string().trim().max(200).nullish(),
    })
    .refine((s) => s.start_time.slice(0, 5) !== s.end_time.slice(0, 5), "End time can't equal start time")
    .nullish(),
});

export type CoverCreateInput = z.infer<typeof coverCreateSchema>;

// The coworker's answer on /c/<token>.
export const coverDecisionSchema = z.object({
  decision: z.enum(["accepted", "declined"]),
});

export type CoverDecisionInput = z.infer<typeof coverDecisionSchema>;

// Coworkers' shifts sent along with a roster save (pages/review.tsx →
// /api/parse save mode). Only names and times — used to suggest who can cover.
export const coworkerShiftSchema = z.object({
  staff_name: z.string().trim().min(1).max(100),
  date: requestDateSchema,
  start_time: time,
  end_time: time,
  location: z.string().trim().max(200).optional(),
});

export const coworkerShiftsSchema = z.array(coworkerShiftSchema).max(500);

export type CoworkerShift = z.infer<typeof coworkerShiftSchema>;
