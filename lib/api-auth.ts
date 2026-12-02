import type { NextApiRequest } from "next";
import { createClient, type SupabaseClient, type User } from "@supabase/supabase-js";

// Per-request Supabase auth for Module 2 API routes. Verifies the user's
// Bearer JWT, then returns a client that talks to Supabase AS that user
// (anon key + their token), so row-level security decides what they can touch.

function url(): string {
  const u = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!u) throw new Error("NEXT_PUBLIC_SUPABASE_URL is not set");
  return u;
}

function anonKey(): string {
  const k = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!k) throw new Error("NEXT_PUBLIC_SUPABASE_ANON_KEY is not set");
  return k;
}

function serviceKey(): string {
  const k = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!k) throw new Error("SUPABASE_SERVICE_ROLE_KEY is not set");
  return k;
}

export interface AuthContext {
  user: User;
  client: SupabaseClient; // RLS-scoped to the calling user
}

export async function requireUser(req: NextApiRequest): Promise<AuthContext | null> {
  const header = req.headers.authorization;
  const token = header?.startsWith("Bearer ") ? header.slice(7) : null;
  if (!token) return null;

  const verifier = createClient(url(), serviceKey(), { auth: { persistSession: false } });
  const { data, error } = await verifier.auth.getUser(token);
  if (error || !data.user) return null;

  const client = createClient(url(), anonKey(), {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false },
  });
  return { user: data.user, client };
}
