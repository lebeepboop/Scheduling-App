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
