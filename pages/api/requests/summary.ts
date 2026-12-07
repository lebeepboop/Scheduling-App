import type { NextApiRequest, NextApiResponse } from "next";
import { supabaseServer } from "@/lib/supabase-server";
import { tokenExpired } from "@/lib/requests";
import { mytTodayIso } from "@/lib/dates";
import { MONTH_RE, monthRange, mytCurrentMonth, groupApprovedByDate, nameOfAuthUser } from "@/lib/boss-side";
import { summaryNameOf, coverValidForRequest } from "@/lib/cover";

// GET /api/requests/summary?token=...&month=YYYY-MM
// Public boss endpoint (token is the only key). Returns approved off days
// for THIS boss (resolved from the token) in the given month, grouped by
// date, first names only. No list-all path: a valid token is required and
// it only ever exposes its own boss's rows.

function generic404(res: NextApiResponse) {
  return res.status(404).json({ error: "Request not found" });
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "GET") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const { token, month } = req.query as { token?: string; month?: string };
  if (!token || token.length < 20 || token.length > 100) {
    return generic404(res);
  }
  // An explicitly-supplied but malformed month is a client error (400).
  // Omitted month defaults to the current Asia/Kuala_Lumpur month.
  if (month !== undefined && !MONTH_RE.test(month)) {
    return res.status(400).json({ error: "Invalid month, expected YYYY-MM" });
  }
  const chosenMonth = month ?? mytCurrentMonth();
  let range: { start: string; endExclusive: string };
  try {
    range = monthRange(chosenMonth);
  } catch {
    return res.status(400).json({ error: "Invalid month, expected YYYY-MM" });
  }

  const db = supabaseServer();

  // Resolve this token's boss. Expired/unknown token -> generic 404,
  // same rule as the approval page.
  const { data: request, error } = await db
    .from("requests")
    .select("boss_phone, request_date, created_at")
    .eq("token", token)
    .maybeSingle();
  if (error || !request) return generic404(res);
  if (tokenExpired(request.created_at, request.request_date, mytTodayIso())) return generic404(res);

  // One query: this boss's approved requests in the month range
  // (wall-clock date columns, so the range is [first, next-first)).
  const { data: rows, error: rowsError } = await db
    .from("requests")
    .select("id, request_date, user_id, cover_id")
    .eq("boss_phone", request.boss_phone)
    .eq("status", "approved")
    .gte("request_date", range.start)
    .lt("request_date", range.endExclusive);
  if (rowsError) return res.status(500).json({ error: rowsError.message });

  // Resolve display names via the auth admin API (no student_name column).
  // Never let one failed admin lookup 500 the whole summary — fall back.
  const namesById = new Map<string, string>();
  for (const row of rows ?? []) {
    if (!row.user_id || namesById.has(row.user_id)) continue;
    let name = "A student";
    try {
      const { data: user } = await db.auth.admin.getUserById(row.user_id);
      name = nameOfAuthUser(user?.user ?? null);
    } catch {
      name = "A student";
    }
    namesById.set(row.user_id, name);
  }

  // Approved requests with a valid cover show "Aina (Carmen covering)".
  // The cover row must belong to the same student, cover the same date, and
  // be accepted — never trust cover_id alone.
  const coverIds = [...new Set((rows ?? []).map((r: { cover_id: string | null }) => r.cover_id).filter(Boolean))] as string[];
  const coverByRequestId = new Map<string, string>();
  if (coverIds.length > 0) {
    const { data: covers } = await db
      .from("cover_requests")
      .select("id, user_id, shift_date, coworker_name, status")
      .in("id", coverIds);
    for (const row of rows ?? []) {
      const c = (covers ?? []).find((cc: { id: string }) => cc.id === row.cover_id);
      if (!c) continue;
      const valid = coverValidForRequest(
        { user_id: c.user_id, shift_date: c.shift_date, status: c.status },
        { user_id: row.user_id, shift_event_id: null, request_date: row.request_date },
      );
      if (valid) coverByRequestId.set(row.id, c.coworker_name);
    }
  }

  const enriched = (rows ?? []).map((row: { id: string; request_date: string; user_id: string | null }) => {
    const coverName = coverByRequestId.get(row.id) ?? null;
    // namesById holds the full display_name when saved (never cut), or an
    // already-shortened email name otherwise. display_name is passed
    // verbatim to groupApprovedByDate, so display names are never cut.
    const base = (row.user_id && namesById.get(row.user_id)) || "A student";
    return {
      request_date: row.request_date,
      user_id: row.user_id,
      display_name: summaryNameOf(base, coverName),
    };
  });

  const days = groupApprovedByDate(enriched, namesById);
  return res.status(200).json({
    month: chosenMonth,
    total: days.reduce((n, d) => n + d.names.length, 0),
    days,
  });
}
