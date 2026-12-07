import type { NextApiRequest, NextApiResponse } from "next";
import { requireUser, type AuthContext } from "@/lib/api-auth";
import { teamSuggestions, type TeamRow } from "@/lib/cover-team";
import { addDaysIso, mytTodayIso } from "@/lib/dates";
import { supabaseServer } from "@/lib/supabase-server";
import { allRows } from "@/lib/workplace-server";

// GET /api/cover/suggestions?eventId=<shift event id> — coworkers who could
// cover the given shift, from the student's own imported rosters and, when
// they have joined a workplace, the boss's published roster. The shift is
// loaded with the student's own client (RLS); it must be one of their shifts
// dated today or later. Only names and shift times come back.

const WINDOW_DAYS = 31;

interface Team {
  published: TeamRow[];
  members: string[];
  myNames: string[];
}
const NO_TEAM: Team = { published: [], members: [], myNames: [] };

// The boss's roster for this shift's workplace. The student's own membership
// (read through RLS) decides whether they may use it.
async function workplaceTeam(auth: AuthContext, rosterShiftId: string | null, from: string, to: string): Promise<Team> {
  const { data: mine, error } = await auth.client
    .from("workplace_members")
    .select("id, workplace_id")
    .eq("user_id", auth.user.id);
  if (error) throw new Error(error.message);
  if (!mine || mine.length === 0) return NO_TEAM;

  const db = supabaseServer();
  let workplaceId: string | null = null;
  if (rosterShiftId) {
    const { data } = await db.from("workplace_shifts").select("workplace_id").eq("id", rosterShiftId).maybeSingle();
    workplaceId = data?.workplace_id ?? null;
  } else if (mine.length === 1) {
    workplaceId = mine[0].workplace_id;
  }
  const me = mine.find((m) => m.workplace_id === workplaceId);
  if (!me) return NO_TEAM;

  const [members, rows] = await Promise.all([
    allRows((a, b) =>
      db.from("workplace_members").select("id, staff_name").eq("workplace_id", workplaceId).order("id").range(a, b),
    ),
    allRows((a, b) =>
      db
        .from("workplace_shifts")
        .select("member_id, staff_name, date, start_time, end_time, location")
        .eq("workplace_id", workplaceId)
        .gte("date", from)
        .lte("date", to)
        .order("date")
        .order("id")
        .range(a, b),
    ),
  ]);
  const nameOf = new Map<string, string>(members.map((m) => [m.id, m.staff_name]));
  return {
    published: rows.map((r) => ({ ...r, staff_name: nameOf.get(r.member_id) ?? r.staff_name })),
    members: members.filter((m) => m.id !== me.id).map((m) => m.staff_name),
    myNames: [nameOf.get(me.id) ?? ""],
  };
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "GET") return res.status(405).json({ error: "Method not allowed" });

  const auth = await requireUser(req);
  if (!auth) return res.status(401).json({ error: "Not signed in" });

  const eventId = typeof req.query.eventId === "string" ? req.query.eventId : "";
  if (!/^[0-9a-f-]{36}$/i.test(eventId)) {
    return res.status(400).json({ error: "Valid event id is required" });
  }

  const { data: shift, error: shiftError } = await auth.client
    .from("events")
    .select("id, kind, date, start_time, end_time, location, workplace_shift_id")
    .eq("id", eventId)
    .maybeSingle();
  if (shiftError) return res.status(500).json({ error: shiftError.message });
  if (!shift || shift.kind !== "shift") {
    return res.status(404).json({ error: "Shift not found" });
  }
  const today = mytTodayIso();
  if (shift.date < today) {
    return res.status(400).json({ error: "This shift has already passed" });
  }

  const from = addDaysIso(shift.date, -WINDOW_DAYS);
  const to = addDaysIso(shift.date, WINDOW_DAYS);

  // A roster failure must not block the page: the student can still type a
  // name by hand, so each part falls back to nothing.
  const orElse = <T>(empty: T) => (e: unknown) => {
    console.error("cover suggestions:", e instanceof Error ? e.message : e);
    return empty;
  };

  const [imported, team, myEvents] = await Promise.all([
    allRows((a, b) =>
      auth.client
        .from("roster_shifts")
        .select("staff_name, date, start_time, end_time, location")
        .gte("date", from)
        .lte("date", to)
        .order("date")
        .order("id")
        .range(a, b),
    ).catch(orElse<any[]>([])),
    workplaceTeam(auth, shift.workplace_shift_id, from, to).catch(orElse(NO_TEAM)),
    // null = we couldn't check, so no shift is offered as free to take.
    allRows((a, b) =>
      auth.client
        .from("events")
        .select("id, date, start_time, end_time")
        .gte("date", addDaysIso(from, -1))
        .lte("date", addDaysIso(to, 1))
        .order("date")
        .order("id")
        .range(a, b),
    ).catch(orElse<any[] | null>(null)),
  ]);

  const suggestions = teamSuggestions({
    shift,
    imported,
    ...team,
    myEvents: (myEvents ?? []).filter((e) => e.id !== shift.id),
    today,
  }).map((s) => (myEvents ? s : { ...s, shifts: [] }));

  return res.status(200).json({
    shift: {
      id: shift.id,
      date: shift.date,
      start_time: shift.start_time,
      end_time: shift.end_time,
      location: shift.location ?? null,
    },
    suggestions,
  });
}
