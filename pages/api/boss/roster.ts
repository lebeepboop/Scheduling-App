import type { NextApiRequest, NextApiResponse } from "next";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireUser, type AuthContext } from "@/lib/api-auth";
import { supabaseServer } from "@/lib/supabase-server";
import { requireWorkplaceOwner } from "@/lib/workplace-server";
import { addDaysIso } from "@/lib/dates";
import { dedupeShifts, rosterSchema, rosterWarnings, type RosterShift } from "@/lib/workplace-roster";

// The boss's published roster. Permission comes only from
// workplaces.owner_id; the service role is used after that check.
//   GET  ?workplace_id&from&to             published shifts + members
//   POST { action: "check", ... }          problems to look at first
//   POST { action: "publish", accepted }   replace the roster for those dates
// Students' class names, emails and request tokens are never selected here.

export interface RosterHandlerDeps {
  requireUser: (req: NextApiRequest) => Promise<AuthContext | null>;
  getDb: () => SupabaseClient;
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f-]{36}$/i;
const PAGE = 1000; // Supabase returns at most 1000 rows per query
const hhmm = (t: string) => t.slice(0, 5);

async function allRows(query: (from: number, to: number) => PromiseLike<{ data: any; error: any }>): Promise<any[]> {
  const rows: any[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await query(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    rows.push(...(data ?? []));
    if ((data ?? []).length < PAGE) return rows;
  }
}

async function publishedBetween(db: SupabaseClient, workplaceId: string, from: string, to: string) {
  const rows = await allRows((a, b) =>
    db
      .from("workplace_shifts")
      .select("id, member_id, staff_name, date, start_time, end_time, location")
      .eq("workplace_id", workplaceId)
      .gte("date", from)
      .lte("date", to)
      .order("date")
      .order("start_time")
      .order("id")
      .range(a, b),
  );
  return rows.map((r) => ({ ...r, start_time: hhmm(r.start_time), end_time: hhmm(r.end_time) }));
}

async function findWarnings(
  db: SupabaseClient,
  workplaceId: string,
  userOf: Map<string, string>,
  shifts: RosterShift[],
  start: string,
  end: string,
) {
  const memberIds = [...new Set(shifts.map((s) => s.member_id).filter((id): id is string => !!id))];
  const memberOf = new Map(memberIds.map((id) => [userOf.get(id)!, id]));
  const userIds = [...memberOf.keys()];
  // One day either side, for shifts and classes that cross midnight.
  const before = addDaysIso(start, -1);
  const after = addDaysIso(end, 1);
  const [off, classes, nearby] = await Promise.all([
    userIds.length === 0
      ? []
      : allRows((a, b) =>
          db
            .from("requests")
            .select("user_id, request_date")
            .eq("workplace_id", workplaceId)
            .eq("status", "approved")
            .in("user_id", userIds)
            .gte("request_date", start)
            .lte("request_date", end)
            .order("id")
            .range(a, b),
        ),
    userIds.length === 0
      ? []
      : allRows((a, b) =>
          db
            .from("events")
            .select("user_id, date, start_time, end_time")
            .eq("kind", "class")
            .in("user_id", userIds)
            .gte("date", before)
            .lte("date", after)
            .order("id")
            .range(a, b),
        ),
    publishedBetween(db, workplaceId, before, after),
  ]);
  return rosterWarnings({
    shifts,
    daysOff: off.map((r) => ({ member_id: memberOf.get(r.user_id)!, date: r.request_date })),
    classes: classes.map((c) => ({
      member_id: memberOf.get(c.user_id)!,
      date: c.date,
      start_time: hhmm(c.start_time),
      end_time: hhmm(c.end_time),
    })),
    // Shifts inside the dates are about to be replaced, so they don't count.
    neighbours: nearby.filter((s) => s.date < start || s.date > end),
  });
}

export function createRosterHandler(deps: RosterHandlerDeps) {
  return async function handler(req: NextApiRequest, res: NextApiResponse) {
    if (req.method !== "GET" && req.method !== "POST") {
      return res.status(405).json({ error: "Method not allowed" });
    }
    const auth = await deps.requireUser(req);
    if (!auth) return res.status(401).json({ error: "Not signed in" });

    const source = req.method === "GET" ? req.query : (req.body ?? {});
    const workplaceId = typeof source.workplace_id === "string" ? source.workplace_id : "";
    if (!UUID.test(workplaceId)) return res.status(400).json({ error: "Valid workplace id is required" });
    const workplace = await requireWorkplaceOwner(auth.client, auth.user.id, workplaceId);
    if (!workplace) return res.status(404).json({ error: "Workplace not found" });

    const db = deps.getDb();
    try {
      const members = await allRows((a, b) =>
        db
          .from("workplace_members")
          .select("id, user_id, staff_name")
          .eq("workplace_id", workplace.id)
          .order("staff_name")
          .order("id")
          .range(a, b),
      );

      if (req.method === "GET") {
        const { from, to } = req.query as { from?: string; to?: string };
        if (!from || !to || !ISO.test(from) || !ISO.test(to) || from > to) {
          return res.status(400).json({ error: "from and to (YYYY-MM-DD) are required" });
        }
        return res.status(200).json({
          members: members.map((m) => ({ id: m.id, staff_name: m.staff_name })),
          shifts: await publishedBetween(db, workplace.id, from, to),
        });
      }

      const action = req.body.action;
      if (action !== "check" && action !== "publish") return res.status(400).json({ error: "Unknown action" });
      const parsed = rosterSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid roster" });
      }
      const { start, end } = parsed.data;
      const shifts = dedupeShifts(parsed.data.shifts);

      const userOf = new Map<string, string>(members.map((m) => [m.id, m.user_id]));
      if (shifts.some((s) => s.member_id && !userOf.has(s.member_id))) {
        return res.status(400).json({ error: "Someone on this roster has left your team. Reload and try again." });
      }

      const warnings = await findWarnings(db, workplace.id, userOf, shifts, start, end);
      if (action === "check") return res.status(200).json({ warnings });

      const accepted = new Set<unknown>(Array.isArray(req.body.accepted) ? req.body.accepted : []);
      if (warnings.some((w) => !accepted.has(w.key))) {
        return res.status(409).json({ error: "Please check these before publishing.", warnings });
      }

      const { data, error } = await db.rpc("publish_workplace_roster", {
        p_workplace_id: workplace.id,
        p_start: start,
        p_end: end,
        p_shifts: shifts,
      });
      if (error) throw new Error(error.message);
      return res.status(200).json({ published: data });
    } catch (e) {
      console.error("boss roster:", e instanceof Error ? e.message : e);
      return res.status(500).json({
        error:
          req.method === "POST"
            ? "Something went wrong, so nothing was published. Please try again."
            : "We couldn't load the roster. Please try again.",
      });
    }
  };
}

export default createRosterHandler({ requireUser, getDb: supabaseServer });
