// Week/date helpers for the calendar page. Events store plain Malaysia
// wall-clock times, so "today" and the current week are computed in
// Asia/Kuala_Lumpur (UTC+8, no DST) via Intl, never the device timezone.

export const MYT_LABEL = "Asia/Kuala_Lumpur";

const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export function toIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function isoFromUtcMs(ms: number): string {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
}

function parseIso(iso: string): { y: number; m: number; d: number } {
  const [y, m, d] = iso.split("-").map(Number);
  return { y, m, d };
}

// Today's date (YYYY-MM-DD) as seen in Asia/Kuala_Lumpur.
export function mytTodayIso(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kuala_Lumpur",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

// Monday of the current week (YYYY-MM-DD) in Asia/Kuala_Lumpur.
export function mytWeekStartIso(): string {
  const { y, m, d } = parseIso(mytTodayIso());
  const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0=Sun
  const shift = (weekday + 6) % 7; // Mon=0 … Sun=6
  return addDaysIso(mytTodayIso(), -shift);
}

export function addDaysIso(iso: string, days: number): string {
  const { y, m, d } = parseIso(iso);
  return isoFromUtcMs(Date.UTC(y, m - 1, d) + days * 86_400_000);
}

export function weekDays(weekStartIso: string): { iso: string; dayName: string }[] {
  return Array.from({ length: 7 }, (_, i) => {
    const iso = addDaysIso(weekStartIso, i);
    const { y, m, d } = parseIso(iso);
    return { iso, dayName: DAY_NAMES[new Date(Date.UTC(y, m - 1, d)).getUTCDay()] };
  });
}

// "14:00" -> "2:00pm"; keeps the banner readable.
export function formatTime12h(hhmm: string): string {
  const [h, m] = hhmm.split(":").map(Number);
  const suffix = h >= 12 ? "pm" : "am";
  const hour = h % 12 === 0 ? 12 : h % 12;
  return m === 0 ? `${hour}${suffix}` : `${hour}:${String(m).padStart(2, "0")}${suffix}`;
}

export function formatRange(start: string, end: string): string {
  return `${formatTime12h(start)}–${formatTime12h(end)}`;
}

export function formatWeekLabel(weekStartIso: string): string {
  const endIso = addDaysIso(weekStartIso, 6);
  const fmt = (iso: string) => {
    const { y, m, d } = parseIso(iso);
    return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-MY", {
      day: "numeric",
      month: "short",
      timeZone: "Asia/Kuala_Lumpur",
    });
  };
  return `${fmt(weekStartIso)} – ${fmt(endIso)}`;
}
