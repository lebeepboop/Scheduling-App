// "Your boss forgot" check (pure). Cross-references the student's APPROVED
// off-day requests against their rostered shifts and classifies each shift:
//
//   APPROVED OFF — the request was about exactly this shift, or (when the
//     request had no linked shift) the shift is the only one that day that
//     already existed when the boss approved.
//   FORGOTTEN — not approved off, rostered AFTER the approval (the boss
//     forgot), and the date is today or later.
//
// Timestamps are compared as real times (Date.parse), never as strings.
// A shift gets at most one warning: the latest responded_at request wins,
// and an approved-off shift is never also forgotten.

export interface CheckRequest {
  id: string;
  status: "pending" | "approved" | "rejected" | string;
  request_date: string;
  shift_event_id: string | null;
  responded_at: string | null; // ISO timestamp
  /** Set once a coworker took this shift on the boss's roster. */
  roster_moved_at?: string | null;
  boss_name: string;
}

export interface CheckShift {
  id: string;
  date: string; // YYYY-MM-DD
  start_time: string;
  end_time: string;
  created_at: string; // ISO timestamp
}

export interface ForgottenShift {
  request_id: string;
  event_id: string;
  date: string;
  start_time: string;
  end_time: string;
  boss_name: string;
  responded_at: string;
}

export interface RosterCheckResult {
  approvedOffShiftIds: string[];
  forgotten: ForgottenShift[];
}

function timeOf(ts: string | null | undefined): number {
  if (!ts) return NaN;
  return Date.parse(ts);
}

export function checkRoster(
  requests: CheckRequest[],
  shifts: CheckShift[],
  todayIso: string,
): RosterCheckResult {
  const approvedOff = new Set<string>();
  // Latest "forgotten" classification per shift id (latest responded_at wins).
  const forgottenBy = new Map<string, { request: CheckRequest; shift: CheckShift }>();

  const byRequest = [...requests].sort(
    (a, b) => timeOf(a.responded_at) - timeOf(b.responded_at),
  );

  for (const R of byRequest) {
    if (R.status !== "approved") continue;
    // Once the shift moved to a coworker, whatever is left that day (like a
    // same-day swap) is a real shift: not off, and not forgotten either.
    const respTime = timeOf(R.roster_moved_at ?? R.responded_at);
    if (isNaN(respTime)) continue;
    const dayShifts = shifts.filter((s) => s.date === R.request_date);
    // Shifts that already existed when the boss approved (approved-off
    // fallback when the request had no linked shift).
    const older = dayShifts.filter((s) => timeOf(s.created_at) <= respTime);

    for (const S of dayShifts) {
      const isApprovedOff =
        S.id === R.shift_event_id ||
        (R.shift_event_id === null && !R.roster_moved_at && older.length === 1 && older[0].id === S.id);
      if (isApprovedOff) {
        approvedOff.add(S.id);
        continue;
      }
      const isForgotten =
        timeOf(S.created_at) > respTime && S.date >= todayIso;
      if (isForgotten) {
        // Sorting by responded_at means later approvals overwrite earlier ones.
        forgottenBy.set(S.id, { request: R, shift: S });
      }
    }
  }

  return {
    approvedOffShiftIds: [...approvedOff],
    forgotten: [...forgottenBy.values()]
      .filter(({ shift }) => !approvedOff.has(shift.id))
      .map(({ request, shift }) => ({
        request_id: request.id,
        event_id: shift.id,
        date: shift.date,
        start_time: shift.start_time,
        end_time: shift.end_time,
        boss_name: request.boss_name,
        responded_at: request.responded_at ?? "",
      })),
  };
}
