// Pure read-time logic for Module 3 requests: nudge overdue-ness and boss
// link expiry. Kept out of the API routes so it can be unit-tested and so
// "overdue" is always computed consistently from created_at (no cron job).

import { addDaysIso } from "./dates";

// A pending request becomes nudgeable after this many days.
export const NUDGE_AFTER_DAYS = 2;

// Boss approval links stop working this many days after the later of the
// request's created date and its request_date — a December off day requested
// in October must still be approvable in December.
export const LINK_VALID_DAYS = 30;

interface RequestLike {
  status: string;
  created_at: string; // ISO timestamptz from Postgres
}

// True when a pending request is old enough to nudge. Computed against
// "today" in Asia/Kuala_Lumpur (via mytTodayIso semantics), never UTC.
export function isOverdue(req: RequestLike, todayIso: string): boolean {
  if (req.status !== "pending") return false;
  // created_at is a UTC timestamp; take its MYT calendar date.
  const createdDate = mytDateOf(req.created_at);
  return addDaysIso(createdDate, NUDGE_AFTER_DAYS) <= todayIso;
}

// True when a boss link has expired: more than LINK_VALID_DAYS after the
// LATER of the MYT creation date and the request_date itself.
export function tokenExpired(
  created_at: string,
  request_date: string | null | undefined,
  todayIso: string,
): boolean {
  const createdDate = mytDateOf(created_at);
  const startDate =
    request_date && /^\d{4}-\d{2}-\d{2}$/.test(request_date) && request_date > createdDate
      ? request_date
      : createdDate;
  return addDaysIso(startDate, LINK_VALID_DAYS) <= todayIso;
}

// "2026-12-04T01:00:00+00:00" (9am MYT on Dec 4) -> "2026-12-04".
// Uses Intl so the wall-clock date is Asia/Kuala_Lumpur, not the host tz.
function mytDateOf(ts: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kuala_Lumpur",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(ts));
}
