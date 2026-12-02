import { z } from "zod";

// Shared validation for manual event entry — used by the POST/PATCH API
// routes and mirrored by the calendar's add-event form.

export const eventInputSchema = z
  .object({
    kind: z.enum(["class", "shift"]),
    title: z.string().trim().min(1, "Title is required").max(200),
    location: z.string().trim().max(200).optional(),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD"),
    start_time: z.string().regex(/^\d{2}:\d{2}$/, "Start time must be HH:MM"),
    // end_time may be earlier than start_time — that means an overnight
    // event (e.g. a 22:00–02:00 shift) ending on the next day.
    end_time: z.string().regex(/^\d{2}:\d{2}$/, "End time must be HH:MM"),
  })
  .refine((e) => e.end_time !== e.start_time, {
    message: "End time can't equal start time",
    path: ["end_time"],
  });

export type EventInput = z.infer<typeof eventInputSchema>;
