# ShiftKelas — Project Context

> Context file for AI coding assistants (ILMUCode) working in this repo.
> Read this before writing any code. If this file and the existing code disagree, **the existing code wins**: follow what is already built and point out the mismatch.

---

## 1. What we are building

**ShiftKelas** is a mobile-first web app (PWA) for **Malaysian university students who work part-time**. It puts their class timetable and work shifts in one place, catches clashes, and turns off-day / shift-change requests to their boss into **records the boss can't forget**.

Built for the **ILMU Code Hackathon** (theme: help locals). We must use **ILMUCode** to build and the **ILMU chatbot/API** inside the product.

### The problem (in one story)

- Aina is a Year 2 student who works at a bubble tea shop.
- Her schedule lives in 3 messy places: a **timetable PDF** from the uni portal, a **roster photo** the boss posts in the staff WhatsApp group, and **random WhatsApp messages** (e.g. a lecturer posts a replacement class).
- A replacement class lands on her shift. Nothing tells her until it's too late.
- In October she asked her boss on WhatsApp for a day off in December. He said "ok noted 👍". By December the message is buried, he forgets, puts her on the roster, and the shop ends up **short of staff**.

**Core line:** "Schedules are messy. WhatsApp forgets."
**Pitch line:** "Your calendar can show you a clash. It can't fix it with your boss. ShiftKelas does."

### Why not just use iPhone / Google Calendar?

A calendar shows your week and overlapping events. It can't:

- read a whole timetable PDF or roster photo in one go,
- tell classes apart from work shifts,
- draft a polite request to your boss,
- let the boss approve with one tap and save it as a record,
- remind the boss of approved off days before he makes the next roster.

**The product is the loop between the student and the boss, not the calendar.** The calendar view should be simple and reliable, not fancy. We also offer **.ics export** so students can keep using their own calendar app.

---

## 2. Users

| User                    | Uses                                     | Notes                                                            |
| ----------------------- | ---------------------------------------- | ---------------------------------------------------------------- |
| **Student** (main user) | The PWA                                  | Logs in, uploads schedules, sees clashes, sends requests         |
| **Boss / manager**      | **No app, no login.** A link in WhatsApp | Opens `/r/[token]`, taps Approve / Can't. Gets a roster reminder |

---

## 3. End-to-end flow

1. **Import (Module 1)** — Student uploads timetable PDF / roster photo, or pastes a message. ILMU extracts events. Student reviews and confirms.
2. **Calendar (Module 2)** — All classes and shifts on one week view.
3. **Change** — Student pastes a lecturer message (e.g. "Replacement class Thu 2–4pm"). It's added as a class event.
4. **Clash (Module 2)** — App detects the class overlaps a shift and shows an alert with "Ask boss to change my shift".
5. **Request (Module 3)** — ILMU drafts a polite message to the boss in **BM / English / Manglish**. Student edits, taps "Send on WhatsApp" → opens `wa.me` with the message + a unique link.
6. **Boss approves (Module 4)** — Boss opens `/r/[token]`, sees the request and whether other staff are already off that day, taps **Approve** or **Can't**. No login.
7. **Record (Module 3)** — Request saved with status `pending | approved | rejected`. Nudge the student if still pending after a few days.
8. **Roster reminder (Module 4)** — Before the boss makes next month's roster, he gets a reminder listing all approved off days.

---

## 4. Modules and ownership

Each teammate owns one module: **its frontend pages AND its backend routes**. Don't edit another module's files without saying so; shared code goes in `lib/`.

| #   | Module                              | Pages                                      | Backend                                                                                           | Status         |
| --- | ----------------------------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------- | -------------- |
| 1   | **Schedule Import (AI)**            | Upload, Review                             | `api/parse` — ILMU reads PDF/image/text → events; save confirmed events                           | ✅ Done        |
| 2   | **Calendar & Clashes**              | Calendar (week view), clash alert          | `api/events` (list/add/edit/delete), clash detection, `.ics` export, notifications (nice-to-have) | 🚧 In progress |
| 3   | **Off-day Requests (student side)** | Compose request, My Requests               | ILMU draft-message endpoint, requests table, `wa.me` link + token, follow-up nudge                | ⏳ To do       |
| 4   | **Boss side**                       | Approval page `/r/[token]`, Roster summary | Approve/reject by token, "who's off that day" query, monthly reminder (cron)                      | ⏳ To do       |

### Handoffs between modules

- Module 1 → 2: Module 1 writes confirmed rows into the **events** table. Module 2 only reads/edits that table.
- Module 2 → 3: the clash alert's button links to **`/requests/new?eventId=<shift event id>&clashWith=<class event id>`**. Module 3 builds that page.
- Module 3 → 4: Module 3 creates a **request** row with a unique `token`. The boss link is **`/r/<token>`**, built by Module 4.

---

## 5. Data shapes (reference — check the real schema first)

```ts
type EventType = "class" | "shift";

type Event = {
  id: string;
  user_id: string;
  type: EventType;
  title: string; // "Data Structures", "Bubble tea shop"
  location?: string | null;
  starts_at: string; // timestamptz, ISO
  ends_at: string; // timestamptz, ISO
  source: "pdf" | "image" | "text" | "manual";
  created_at: string;
};

type RequestStatus = "pending" | "approved" | "rejected";

type ShiftRequest = {
  id: string;
  user_id: string;
  event_id: string; // the shift being changed / taken off
  kind: "off_day" | "late_start" | "early_leave" | "swap";
  reason: string; // "Replacement class 2–4pm"
  message: string; // final text sent to boss
  language: "bm" | "en" | "manglish";
  status: RequestStatus;
  token: string; // long random string for /r/[token]
  boss_name?: string | null;
  boss_phone?: string | null; // for wa.me, format 60XXXXXXXXX
  decided_at?: string | null;
  created_at: string;
};
```

> Module 1 is already built. **Use its actual table and column names** (check `lib/types.ts` and `supabase/migrations/`). If they differ from the above, follow the code.

---

## 6. Tech stack and rules

- **Next.js (App Router) + TypeScript**, deployed on **Vercel**
- **Tailwind + shadcn/ui**, **mobile-first** (design for ~390px width first)
- **Supabase**: Postgres, auth, storage (uploaded files). Use Row Level Security so students only see their own data.
- **ILMU API**: call **server-side only** (API routes / server actions). Never expose the key. Shared client in `lib/ilmu.ts`. Ask for JSON output and validate with **Zod**; retry once on bad JSON.
- **PDF**: extract text with `unpdf`, then send text to ILMU.
- **WhatsApp**: `https://wa.me/<phone>?text=<encoded message>` links. No WhatsApp API for student → boss messages.
- **Boss reminder**: Vercel Cron → WhatsApp Cloud API test number, or email (Resend) as fallback.
- **Calendar export**: `ics` npm package.
- **Dates**: store as `timestamptz`; **always display in `Asia/Kuala_Lumpur`** using `date-fns` / `date-fns-tz`. Vercel servers run in UTC — never format times on the server without the timezone.
- **Boss page security**: no login. Look up the request by long random `token` on the server using the Supabase service role key. Never send the service key to the browser.

### Folder layout

```
app/
  import/  review/            → Module 1  + app/api/parse
  calendar/                   → Module 2  + app/api/events, app/api/events/export
  requests/  requests/new/    → Module 3  + app/api/requests
  r/[token]/  boss/summary/   → Module 4  + app/api/decision, app/api/cron/reminder
lib/  ilmu.ts  supabase.ts  types.ts  clash.ts  dates.ts
supabase/migrations/
```

---

## 7. Judging criteria (this decides priorities)

| Criteria                  | Weight | What it means for us                                                                                                                                          |
| ------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Working product**       | 40%    | Everything shown must work end to end on a **live Vercel URL**. Fewer features that work > many half-done. Always have a manual fallback if AI parsing fails. |
| **Real-world usefulness** | 30%    | **Real users must actually use it**: 3–5 working students + at least one real boss approving a real request. Deploy early so they can.                        |
| **Creativity**            | 20%    | The student ↔ boss loop, the no-app boss link, Manglish drafting. Not "AI calendar".                                                                          |
| **Demo & presentation**   | 10%    | Clear demo video; live demo for finalists.                                                                                                                    |

**Priorities:** (1) request → approval loop works, (2) real users + one real boss, (3) AI import, (4) calendar polish last.

---

## 8. Scope

**Must have**

- Upload/paste → events (Module 1, done)
- Calendar week view with class/shift clearly labelled (not colour alone)
- Clash detection + alert
- ILMU-drafted request in BM / English / Manglish, sent via `wa.me`
- Boss approval page via link
- Request list with status
- Boss roster reminder
- `.ics` export

**Cut for now**

- Native app (PWA only)
- Boss accounts / full staff dashboard
- Google Calendar two-way sync
- Auto-reading WhatsApp groups
- Fancy calendar UI (drag and drop, month view)

---

## 9. Instructions for the AI assistant

1. Before writing code, **read the existing code** for Module 1, `lib/`, and the Supabase migrations. Reuse existing helpers, types and UI components.
2. Stay inside the module you are asked to work on. If a change is needed in shared code (`lib/`, migrations), say so and keep it minimal.
3. Mobile-first, simple, readable UI. Use shadcn/ui components already in the repo.
4. Every page needs **loading, empty and error states**.
5. All times shown in **Malaysia time** (`Asia/Kuala_Lumpur`).
6. Keep ILMU calls server-side; validate AI output with Zod.
7. Put pure logic (e.g. clash detection) in `lib/` as plain functions so it can be tested.
8. After finishing, list: files changed, any new env vars, any migration to run, and how to test it manually.
