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
