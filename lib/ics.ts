import { createEvents, type EventAttributes } from "ics";

// ICS export helpers. Stored times are Asia/Kuala_Lumpur wall-clock (UTC+8,
// no DST). The ics package treats array input as server-local time and prints
// it in UTC, so on a UTC server (Vercel) a 14:00 class would export as 22:00
// MYT. We convert MYT→UTC ourselves and mark the input/output as UTC.

const MYT_OFFSET_MINUTES = 8 * 60;

// "YYYY-MM-DD" + "HH:MM" in MYT → [y, m, d, h, min] in UTC.
export function mytToUtcParts(date: string, time: string): [number, number, number, number, number] {
  const [y, m, d] = date.split("-").map(Number);
  const [h, min] = time.split(":").map(Number);
  const utcMs = Date.UTC(y, m - 1, d, h, min) - MYT_OFFSET_MINUTES * 60_000;
  const t = new Date(utcMs);
  return [t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate(), t.getUTCHours(), t.getUTCMinutes()];
}

// "YYYY-MM-DD" shifted by n days (pure ISO arithmetic, timezone-free).
function addDaysIso(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d) + days * 86_400_000)
    .toISOString()
    .slice(0, 10);
}

export interface IcsEventRow {
  id: string;
  kind: string;
  title: string;
  location?: string | null;
  date: string;
  start_time: string;
  end_time: string;
}

export function buildIcs(rows: IcsEventRow[]): {
  value: string | undefined;
  skipped: number;
  error?: Error;
} {
  const icsEvents: EventAttributes[] = [];
  let skipped = 0;
  for (const e of rows) {
    // Postgres/Supabase returns time columns as HH:MM:SS — accept both and
    // normalise to HH:MM before comparing.
    const startMatch = /^(\d{2}:\d{2})(:\d{2})?$/.exec(e.start_time);
    const endMatch = /^(\d{2}:\d{2})(:\d{2})?$/.exec(e.end_time);
    if (!startMatch || !endMatch) {
      skipped++;
      continue;
    }
    const startTime = startMatch[1];
    const endTime = endMatch[1];
    // Overnight event (e.g. 22:00–02:00): the end rolls into the next day.
    // end == start is zero-length, not overnight — skip it.
    const endDate = endTime < startTime ? addDaysIso(e.date, 1) : e.date;
    const start = mytToUtcParts(e.date, startTime);
    const end = mytToUtcParts(endDate, endTime);
    if (
      !e.id ||
      !/^\d{4}-\d{2}-\d{2}$/.test(e.date) ||
      e.end_time === e.start_time
    ) {
      skipped++;
      continue;
    }
    icsEvents.push({
      uid: e.id,
      title: `${e.kind === "class" ? "Class" : "Shift"}: ${e.title}`,
      location: e.location ?? undefined,
      start,
      end,
      startInputType: "utc",
      startOutputType: "utc",
      description: "Created by the student scheduling app",
    });
  }

  const result = createEvents(icsEvents);
  return { value: result.value ?? undefined, skipped, error: result.error ?? undefined };
}
