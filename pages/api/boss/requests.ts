import type { NextApiRequest, NextApiResponse } from "next";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireUser, type AuthContext } from "@/lib/api-auth";
import { supabaseServer } from "@/lib/supabase-server";
import { requireWorkplaceOwner } from "@/lib/workplace-server";
import { applyDecision, CoverProblem, moveCoveredShift } from "@/lib/boss-side";
import { canDecideRequest } from "@/lib/workplace-rules";
import { coverValidForRequest, swapOf, type SwapShift } from "@/lib/cover";
import { formatMyDate } from "@/lib/boss-side";
import { addDaysIso, mytTodayIso } from "@/lib/dates";

// Boss ACCOUNT pages. Permission comes only from workplaces.owner_id:
// requireWorkplaceOwner checks it against the caller's own RLS client; the
// service role is used only afterwards. Never returns student emails,
// request tokens or the saved message's approval link. Boss-phone lookups
// are never used here — "who's off" counts requests with the same
// workplace_id only. Former staff (no current membership row) are hidden
// from both the list and decisions; their /r/<token> link still works.
//
// GET shows ALL pending requests dated today or later, soonest first; only
// the "Off in the next 14 days" summary is limited to the next 14 days.

const decisionBodySchema = z.object({
  request_id: z.string().regex(/^[0-9a-f-]{36}$/i, "Valid request id is required"),
  // "move" = already approved (by link), now change the roster too.
  decision: z.enum(["approved", "rejected", "move"]),
  // false = approve without changing the roster.
  move: z.boolean().default(true),
  note: z.string().trim().max(500).optional(),
});

const querySchema = z.object({
  workplace_id: z.string().regex(/^[0-9a-f-]{36}$/i, "Valid workplace id is required"),
});

// Injectable dependencies so tests can run this handler against a fake
// Supabase client instead of the real one.
export interface BossRequestsHandlerDeps {
  requireUser: (req: NextApiRequest) => Promise<AuthContext | null>;
  getDb: () => SupabaseClient;
}

export function createBossRequestsHandler(deps: BossRequestsHandlerDeps) {
  return async function handler(req: NextApiRequest, res: NextApiResponse) {
    if (req.method !== "GET" && req.method !== "POST") {
      return res.status(405).json({ error: "Method not allowed" });
    }
    const auth = await deps.requireUser(req);
    if (!auth) return res.status(401).json({ error: "Not signed in" });

    const db = deps.getDb();

    // ---- POST: approve / can't with an optional note
    if (req.method === "POST") {
      const parsed = decisionBodySchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid decision" });
      }
      const { data: request, error: reqError } = await db
        .from("requests")
        .select("id, user_id, workplace_id, status")
        .eq("id", parsed.data.request_id)
        .maybeSingle();
      if (reqError) return res.status(500).json({ error: reqError.message });
      if (!request || !request.workplace_id) {
        return res.status(404).json({ error: "Request not found" });
      }
      const workplace = await requireWorkplaceOwner(auth.client, auth.user.id, request.workplace_id);
      if (!workplace) return res.status(404).json({ error: "Request not found" }); // not this boss
      // Former staff: no current membership, no decision through the account.
      const { data: member, error: memberError } = await db
        .from("workplace_members")
        .select("id")
        .eq("workplace_id", request.workplace_id)
        .eq("user_id", request.user_id)
        .maybeSingle();
      if (memberError) return res.status(500).json({ error: memberError.message });
      if (!member) return res.status(404).json({ error: "Request not found" });
      const { decision, move, note } = parsed.data;
      if (decision !== "move" && !canDecideRequest(request.status)) {
        return res.status(409).json({ error: "This request has already been answered" });
      }
      let updated;
      try {
        if (decision === "move") {
          const moved = await moveCoveredShift(db, request.id, workplace.owner_id);
          return res.status(200).json({ roster_moved: moved });
        }
        updated = await applyDecision(db, request.id, decision, note, { ownerId: workplace.owner_id, move });
      } catch (e: any) {
        if (e instanceof CoverProblem) {
          return res.status(422).json({ error: e.message, can_skip_roster: e.canSkipRoster });
        }
        return res.status(500).json({ error: e.message });
      }
      if (!updated) return res.status(409).json({ error: "This request has already been answered" });
      return res.status(200).json({ request: updated });
    }

    // ---- GET: ALL pending requests from today on, soonest first, plus
    // approved days off in the next 14 days
    const parsed = querySchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid query" });
    }
    const workplace = await requireWorkplaceOwner(auth.client, auth.user.id, parsed.data.workplace_id);
    if (!workplace) return res.status(404).json({ error: "Workplace not found" });

    const today = mytTodayIso();
    const in14 = addDaysIso(today, 14);

    const { data: rows, error: rowsError } = await db
      .from("requests")
      .select("id, user_id, request_date, reason, status, boss_note, responded_at, created_at, cover_id, shift_event_id, clash_event_id")
      .eq("workplace_id", workplace.id)
      .gte("request_date", today)
      .order("request_date", { ascending: true }); // soonest first

    if (rowsError) return res.status(500).json({ error: rowsError.message });

    // Member names — the roster name, no emails.
    const { data: members, error: membersError } = await db
      .from("workplace_members")
      .select("user_id, staff_name")
      .eq("workplace_id", workplace.id);
    if (membersError) return res.status(500).json({ error: membersError.message });
    const namesById = new Map<string, string>((members ?? []).map((m: { user_id: string; staff_name: string }) => [m.user_id, m.staff_name]));

    // Former staff (no current membership) are hidden from the boss account.
    const allRows = (rows ?? []).filter((r: any) => namesById.has(r.user_id));
    // Soonest first (the query orders too; sort again so it never depends on it).
    allRows.sort((a: any, b: any) => String(a.request_date).localeCompare(String(b.request_date)));

    // Accepted cover per request (same rules as /r/<token>).
    const coverIds = [...new Set(allRows.map((r: { cover_id: string | null }) => r.cover_id).filter(Boolean))] as string[];
    const coverByRequestId = new Map<
      string,
      { coworker_name: string; start_time: string; end_time: string; swap: SwapShift | null; on_roster: boolean }
    >();
    if (coverIds.length > 0) {
      const { data: covers, error: coversError } = await db
        .from("cover_requests")
        .select(
          "id, user_id, shift_event_id, shift_date, start_time, end_time, coworker_name, status, return_date, return_start_time, return_end_time, return_location",
        )
        .in("id", coverIds);
      if (coversError) return res.status(500).json({ error: coversError.message });
      // A covered shift that is still linked to the roster hasn't moved yet.
      const eventIds = (covers ?? []).map((c: any) => c.shift_event_id).filter(Boolean) as string[];
      const onRoster = new Set<string>();
      if (eventIds.length > 0) {
        const { data: events, error: eventsError } = await db
          .from("events")
          .select("id, workplace_shift_id")
          .in("id", eventIds);
        if (eventsError) return res.status(500).json({ error: eventsError.message });
        const linked = (events ?? []).filter((e: any) => e.workplace_shift_id);
        if (linked.length > 0) {
          const { data: shifts, error: shiftsError } = await db
            .from("workplace_shifts")
            .select("id")
            .eq("workplace_id", workplace.id)
            .in("id", linked.map((e: any) => e.workplace_shift_id));
          if (shiftsError) return res.status(500).json({ error: shiftsError.message });
          const here = new Set((shifts ?? []).map((s: any) => s.id));
          for (const e of linked) if (here.has(e.workplace_shift_id)) onRoster.add(e.id);
        }
      }
      for (const row of allRows) {
        const c = (covers ?? []).find((cc: { id: string }) => cc.id === row.cover_id);
        if (!c) continue;
        if (
          coverValidForRequest(
            { user_id: c.user_id, shift_date: c.shift_date, status: c.status },
            { user_id: row.user_id, shift_event_id: row.shift_event_id, request_date: row.request_date },
          )
        ) {
          coverByRequestId.set(row.id, {
            coworker_name: c.coworker_name,
            start_time: c.start_time,
            end_time: c.end_time,
            swap: swapOf(c),
            on_roster: onRoster.has(c.shift_event_id),
          });
        }
      }
    }

    const shape = (row: any) => {
      const cover = coverByRequestId.get(row.id) ?? null;
      return {
        id: row.id,
        studentName: studentNameOfStatic(namesById, row.user_id),
        request_date: row.request_date,
        reason: row.reason,
        status: row.status,
        boss_note: row.boss_note,
        responded_at: row.responded_at,
        // "Who's off that day": approved requests with the SAME workplace_id,
        // same date, excluding this one. Same-workplace only — no phone lookup.
        othersOff: allRows
          .filter((o: any) => o.id !== row.id && o.request_date === row.request_date && o.status === "approved")
          .map((o: any) => studentNameOfStatic(namesById, o.user_id)),
        cover,
      };
    };

    const pending = allRows
      .filter((r: any) => r.status === "pending")
      .map(shape);

    // Approved by WhatsApp link, but the roster still shows the old name.
    const rosterToUpdate = allRows
      .filter((r: any) => r.status === "approved" && coverByRequestId.get(r.id)?.on_roster)
      .map(shape);

    // Approved days off in the next 14 days, grouped by date.
    const byDate = new Map<string, string[]>();
    for (const row of allRows) {
      if (row.status !== "approved") continue;
      if (row.request_date < today || row.request_date > in14) continue;
      const list = byDate.get(row.request_date) ?? [];
      list.push(studentNameOfStatic(namesById, row.user_id));
      byDate.set(row.request_date, list);
    }
    const offNext14 = [...byDate.entries()]
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([date, names]) => ({ date, label: formatMyDate(date), names }));

    return res.status(200).json({
      workplace: { id: workplace.id, name: workplace.name, boss_name: workplace.boss_name },
      pending,
      rosterToUpdate,
      offNext14,
      today,
    });
  };
}

export default createBossRequestsHandler({ requireUser, getDb: supabaseServer });

function studentNameOfStatic(namesById: Map<string, string>, userId: string | null): string {
  if (!userId) return "A student";
  return namesById.get(userId) ?? "A student";
}
