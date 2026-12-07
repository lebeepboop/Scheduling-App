# Scheduling App — Module 1: Schedule Import (AI)

Upload a timetable or work roster, ILMU reads it into calendar events, the student
reviews and confirms them.

## What's in this module

- **Upload page** (`pages/index.tsx`) — paste a lecturer's message, or upload a timetable PDF / roster screenshot
- **Review page** (`pages/review.tsx`) — check/fix what ILMU read, then save
- **Parse endpoint** (`pages/api/parse.ts`) — input → parsed events → optionally saves to Supabase
- **Shared ILMU helper** (`lib/ilmu.ts`) — `askIlmu()` / `askIlmuJson()`. **Module 3 must reuse this** for drafting off-day request messages rather than calling the LLM API directly
- **Events table** (`supabase/migrations/001_events.sql`) — Module 2's clash detection queries this

## Event shape (`lib/types.ts`)

`kind` ("class" | "shift"), `title`, `location?`, `date` (YYYY-MM-DD), `start_time`/`end_time` (HH:MM).

## Setup

```bash
npm install
cp .env.example .env.local   # fill in ILMU + Supabase keys (see .env.example for guidance)
npm run dev
```

Run `supabase/migrations/001_events.sql` in the Supabase SQL editor — skip this if your team
shares one Supabase project and someone has already run it.

## Known integration points

- **Login/user_id**: until Module 2 wires up Supabase auth, the save path accepts a client-supplied `user_id`. Once auth exists, take `user_id` from the session instead.
- **Save flow**: review page currently redirects to `/`; switch to Module 2's calendar when it exists.
- **PWA config**: Module 2 owns `next.config.mjs` changes.

## Module 3: Off-day Requests

The student asks their boss for an off day (or a shift change), usually because
a class clashes with a shift, over WhatsApp. The boss has no account — they
approve/reject via a unique public link in the message.

### Files

- `supabase/migrations/003_requests.sql` — `requests` table + RLS (own-rows only) + `(user_id, status)` index
- `lib/request-schema.ts` — shared zod schemas (draft input, create input, boss decision)
- `lib/whatsapp.ts` — Malaysian phone normalization → wa.me format, `buildWaUrl()`
- `lib/requests.ts` — read-time overdue (`NUDGE_AFTER_DAYS = 2`) and boss-link expiry (`LINK_VALID_DAYS = 30`, counted from the later of the created date and the requested date) helpers
- `lib/whatsapp.test.ts`, `lib/requests.test.ts` — tsx + node:assert tests (run via `npm test`)
- `pages/api/requests/draft.ts` — POST, drafts the WhatsApp message with ILMU (nothing saved)
- `pages/api/requests/index.ts` — POST saves the request (pending) + returns the wa.me URL; GET lists the user's requests with an `overdue` flag
- `pages/api/requests/[id]/nudge.ts` — POST, follow-up draft + new wa.me URL (pending only)
- `pages/api/requests/by-token/[token].ts` — public GET/POST for the boss; the only route using `supabaseServer()`; generic 404 for unknown/expired tokens
- `pages/requests/new.tsx` — compose page (prefills from `?eventId=&clashWith=`, language picker EN/BM/Manglish, editable draft)
- `pages/requests/index.tsx` — My Requests (pending/approved/rejected tabs, Nudge button when overdue)
- `pages/r/[token].tsx` — mobile-first boss page with Approve/Reject + optional note
- `pages/calendar.tsx` — added the "My requests" nav link only

### Setup

Run the migrations in order — `001_events.sql`, `002_events_user_required.sql`,
`003_requests.sql`, `004_boss_side.sql`, `005_lock_request_decisions.sql`
(column-level grants that stop students from setting `status` directly), then
`006_cover.sql` (cover feature tables; run it after 005 and before deploying
the cover code — if 005 is run again, run 006 again too). Only 005 and 006
are safe to run twice; 001–004 are one-time migrations. Add
`APP_BASE_URL` (public URL of the app) to `.env.local` — it is used to build
the boss approval link embedded in the WhatsApp message.

### Flow

1. Calendar clash banner → "Ask boss to change my shift" → `/requests/new?eventId=<shiftId>&clashWith=<classId>` (or open `/requests/new` directly).
2. Student fills in the date, reason, boss name and WhatsApp number; the shift and clashing class are prefilled when linked from a clash.
3. "Draft with ILMU" writes a polite message in English, Bahasa Melayu or Manglish; the student can regenerate or edit it.
4. "Send via WhatsApp" saves the request as pending and opens `wa.me` with the message plus the boss approval link (`/r/<token>`, links stay valid for 30 days from the later of the created date and the requested date).
5. The boss opens the link on their phone and Approves/Rejects with an optional note; the student sees the status on My Requests.
6. If a request is still pending after 2 days (read-time check on `created_at`, no cron), My Requests shows "Nudge boss" — ILMU drafts a short follow-up and a new wa.me link opens with the approval link appended; `nudged_at`/`nudge_count` are recorded. Nudging is refused (409) once the approval link has expired — send a new request instead.
