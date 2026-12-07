import type { NextApiRequest, NextApiResponse } from "next";
import { supabaseServer } from "@/lib/supabase-server";
import { tokenExpired } from "@/lib/requests";
import { mytTodayIso } from "@/lib/dates";
import { MONTH_RE, monthRange, mytCurrentMonth, groupApprovedByDate, nameOfAuthUser, firstNameOf } from "@/lib/boss-side";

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
    .select("request_date, user_id")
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
    namesById.set(row.user_id, firstNameOf(name));
  }

  const days = groupApprovedByDate(rows ?? [], namesById);
  return res.status(200).json({
    month: chosenMonth,
    total: days.reduce((n, d) => n + d.names.length, 0),
    days,
  });
}
