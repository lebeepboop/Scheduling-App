// Shared event shape — Module 2's calendar and clash detection build on this.
// Keep fields primitive (strings/numbers) so it maps cleanly to a Supabase row.
export type EventKind = "class" | "shift";

export interface Event {
  id?: string;
  user_id?: string | null;
  kind: EventKind; // "class" = from timetable, "shift" = from work roster
  title: string; // e.g. "TXL2063 Data Structures" or "Shift @ Mid Valley"
  location?: string;
  date: string; // ISO YYYY-MM-DD
  start_time: string; // HH:MM (24h)
  end_time: string; // HH:MM (24h)
  raw_source?: string; // the original text/screenshot the AI read, for the review page
  created_at?: string;
  workplace_shift_id?: string | null; // set = on the boss's published roster, so read-only
}
