import { createClient, type SupabaseClient } from "@supabase/supabase-js";

// Server-side Supabase client. Login/app shell setup is Module 2's job;
// this exists so the parse endpoint can already save confirmed events.

let cached: SupabaseClient | null = null;

export function supabaseServer(): SupabaseClient {
  if (!cached) {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) throw new Error("Supabase env vars are not set");
    cached = createClient(url, key, { auth: { persistSession: false } });
  }
  return cached;
}
