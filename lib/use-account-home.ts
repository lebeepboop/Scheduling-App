import { useEffect, useState } from "react";
import { supabaseBrowser } from "./supabase-browser";

export interface AccountHome {
  boss: boolean;
  href: string;
  label: string;
}

/**
 * Where "home" is for whoever is signed in on this phone, for the public link
 * pages. null = not signed in. The role only picks the link, never permissions.
 */
export function useAccountHome(student = { href: "/requests", label: "My requests" }): AccountHome | null {
  const [role, setRole] = useState<"boss" | "student" | null>(null);
  useEffect(() => {
    const { data: sub } = supabaseBrowser().auth.onAuthStateChange((_event, session) =>
      setRole(!session ? null : (session.user.user_metadata ?? {}).role === "boss" ? "boss" : "student"),
    );
    return () => sub.subscription.unsubscribe();
  }, []);
  if (!role) return null;
  return role === "boss" ? { boss: true, href: "/boss", label: "Boss home" } : { boss: false, ...student };
}
