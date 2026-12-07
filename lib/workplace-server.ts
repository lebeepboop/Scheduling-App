import type { SupabaseClient } from "@supabase/supabase-js";
import { isWorkplaceOwner } from "./workplace-rules";

// Boss permission for the /boss account pages: comes ONLY from
// workplaces.owner_id, checked against the caller's own RLS-scoped client
// (owners may read their workplace row; nobody else can). Never trust
// user_metadata, a role, or a workplace id sent by the browser alone.
// The service role is used only AFTER this check passes.

export interface Workplace {
  id: string;
  owner_id: string;
  name: string;
  boss_name: string;
  boss_phone: string;
  join_code: string;
}

const PAGE = 1000; // Supabase returns at most 1000 rows per query

export async function allRows(query: (from: number, to: number) => PromiseLike<{ data: any; error: any }>): Promise<any[]> {
  const rows: any[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await query(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    rows.push(...(data ?? []));
    if ((data ?? []).length < PAGE) return rows;
  }
}

/**
 * Returns the workplace when the signed-in user owns it; null otherwise
 * (another boss, a student, a signed-out caller with no client at all).
 */
export async function requireWorkplaceOwner(
  auth: SupabaseClient | null,
  userId: string | null | undefined,
  workplaceId: string,
): Promise<Workplace | null> {
  if (!auth || !userId) return null;
  const { data, error } = await auth
    .from("workplaces")
    .select("id, owner_id, name, boss_name, boss_phone, join_code")
    .eq("id", workplaceId)
    .maybeSingle();
  if (error || !data) return null;
  if (!isWorkplaceOwner(data, userId)) return null;
  return data as Workplace;
}
