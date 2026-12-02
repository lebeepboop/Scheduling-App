// Week/date helpers for the calendar page. Events store plain local times
// (Malaysia), so no timezone conversion is needed for display.

export const MYT_LABEL = "Asia/Kuala_Lumpur";

const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export function toIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

// Monday that starts the week containing `date`.
export function startOfWeek(date: Date): Date {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const shift = (d.getDay() + 6) % 7; // Mon=0 … Sun=6
  d.setDate(d.getDate() - shift);
  return d;
}

export function addDays(date: Date, days: number): Date {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d;
}

export function weekDays(weekStart: Date): { iso: string; dayName: string }[] {
  return Array.from({ length: 7 }, (_, i) => {
    const d = addDays(weekStart, i);
    return { iso: toIsoDate(d), dayName: DAY_NAMES[d.getDay()] };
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

export function formatWeekLabel(weekStart: Date): string {
  const end = addDays(weekStart, 6);
  const fmt = (d: Date) => d.toLocaleDateString("en-MY", { day: "numeric", month: "short" });
  return `${fmt(weekStart)} – ${fmt(end)}`;
}
