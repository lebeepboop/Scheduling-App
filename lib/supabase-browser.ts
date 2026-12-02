import { createClient, type SupabaseClient } from "@supabase/supabase-js";

let cached: SupabaseClient | null = null;

// Browser-side client for login and calling the events API with the
// user's own JWT. Uses the anon key so RLS applies to everything.
export function supabaseBrowser(): SupabaseClient {
  if (!cached) {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !key) throw new Error("Supabase env vars are not set");
    cached = createClient(url, key);
  }
  return cached;
}
