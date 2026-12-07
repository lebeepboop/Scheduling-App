import { useEffect, useState } from "react";
import { useRouter } from "next/router";
import type { Session } from "@supabase/supabase-js";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { Alert, AppShell, Button, Card, EmptyState, Loading, PageHeader, TextInput, ui } from "@/components/ui";
import { useAccountHome } from "@/lib/use-account-home";
import { PublicBrand } from "@/components/PublicBrand";

// /join/<code> — public. Shows the workplace name; a signed-out student signs
// in or signs up (returning here, also after the confirmation email), then
// enters the name on the roster to join.

const NOTICE =
  "Your boss will see your name, your requests, and the times you have class when they plan a roster. They won't see your class names.";

export default function JoinPage() {
  const router = useRouter();
  const code = typeof router.query.code === "string" ? router.query.code : null;

  const [ready, setReady] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const home = useAccountHome({ href: "/", label: "Home" });
  const [workplaceName, setWorkplaceName] = useState<string | null>(null);
  const [badLink, setBadLink] = useState(false);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [signingUp, setSigningUp] = useState(false);

  const [staffName, setStaffName] = useState("");
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [joined, setJoined] = useState<{ name: string; shifts: number } | null>(null);

  // Look up the workplace name once the router has the code.
  useEffect(() => {
    if (!router.isReady) return;
    supabaseBrowser().auth.getSession().then(({ data }) => setSession(data.session));
    // A coworker invited from a cover link already has a name on the roster.
    if (typeof router.query.name === "string") setStaffName(router.query.name.slice(0, 80));
    if (!code) {
      setBadLink(true);
      setReady(true);
      return;
    }
    fetch(`/api/workplaces/by-code/${encodeURIComponent(code)}`)
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? "Join link not found");
        setWorkplaceName(data.name);
      })
      .catch(() => setBadLink(true))
      .finally(() => setReady(true));
  }, [router.isReady, router.query.name, code]);

  async function submitAuth(signUp: boolean) {
    setAuthError(null);
    const trimmedEmail = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setAuthError("Enter a valid email address");
      return;
    }
    if (!password) {
      setAuthError("Enter your password");
      return;
    }
    if (signUp && password.length < 6) {
      setAuthError("Password must be at least 6 characters");
      return;
    }
    // The name is required at sign-up — never fall back to the email.
    const trimmedName = displayName.trim();
    if (signUp && (!trimmedName || trimmedName.length > 40)) {
      setAuthError("Enter your name (1 to 40 characters)");
      return;
    }
    setAuthBusy(true);
    const sb = supabaseBrowser();
    const options = signUp
      ? {
          data: { display_name: trimmedName, role: "student" },
          // Come back to THIS join link after the confirmation email.
          emailRedirectTo:
            typeof window !== "undefined" && code
              ? `${window.location.origin}${router.asPath}`
              : undefined,
        }
      : undefined;
    const { error } = signUp
      ? await sb.auth.signUp({ email: trimmedEmail, password, options })
      : await sb.auth.signInWithPassword({ email: trimmedEmail, password });
    if (error) {
      setAuthError(error.message);
    } else if (signUp) {
      const { data } = await sb.auth.getSession();
      if (!data.session) {
        setAuthError("Check your email to confirm your account — then you'll come straight back here.");
      }
    }
    setAuthBusy(false);
  }

  // Signed-in state loads via onAuthStateChange so confirm-email returns work.
  useEffect(() => {
    const sb = supabaseBrowser();
    const { data: sub } = sb.auth.onAuthStateChange((_event, s) => {
      if (s) setSession(s);
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  async function join() {
    if (!session || !code) return;
    const name = staffName.trim();
    if (!name || name.length > 80) {
      setJoinError("Enter the name you have on the roster (1 to 80 characters)");
      return;
    }
    setJoining(true);
    setJoinError(null);
    try {
      const res = await fetch("/api/workplaces", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ action: "join", code, staff_name: name }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Join failed");
      setJoined({ name: data.workplace?.name ?? workplaceName ?? "the workplace", shifts: data.shifts_added ?? 0 });
    } catch (e: any) {
      setJoinError(e.message);
    } finally {
      setJoining(false);
    }
  }

  // After joining, the student continues to their shifts, or My Requests.
  const nextPage = joined && joined.shifts > 0 ? "/calendar" : "/requests";
  useEffect(() => {
    if (joined) {
      const t = window.setTimeout(() => router.replace(nextPage), 2500);
      return () => window.clearTimeout(t);
    }
  }, [joined, nextPage, router]);

  if (!ready) {
    return (
      <AppShell nav={false}>
        <PublicBrand home={home} />
        <Loading />
      </AppShell>
    );
  }

  if (badLink) {
    return (
      <AppShell nav={false}>
        <PublicBrand home={home} />
        <PageHeader title={<>Join a <em>workplace</em></>} />
        <EmptyState
          icon="x"
          title="This join link doesn't work"
          body="Ask your boss for a fresh link."
          action={<Button size="sm" href="/calendar">Go to the app</Button>}
        />
      </AppShell>
    );
  }

  return (
    <AppShell nav={false}>
      <PublicBrand home={home} />
      <PageHeader
        title={<>Join <em>{workplaceName ?? "workplace"}</em></>}
        subtitle="So your boss sees your time-off requests in one place."
      />

      {joined ? (
        <Alert tone="success" title={`You joined ${joined.name}`}>
          {joined.shifts > 0
            ? `We added your ${joined.shifts} upcoming shift${joined.shifts === 1 ? "" : "s"} to your calendar. Taking you there…`
            : "You can now ask for time off and it goes straight to your boss. Taking you to your requests…"}
          <div style={{ marginTop: 8 }}>
            <Button size="sm" href={nextPage}>
              Go now
            </Button>
          </div>
        </Alert>
      ) : (
        <>
          {!session ? (
            <Card title="Sign in first">
              <TextInput label="Email" type="email" placeholder="you@example.com" value={email} autoComplete="email" onChange={(e) => setEmail(e.target.value)} />
              <TextInput
                label="Password"
                type="password"
                placeholder={signingUp ? "At least 6 characters" : "Your password"}
                value={password}
                autoComplete={signingUp ? "new-password" : "current-password"}
                onChange={(e) => setPassword(e.target.value)}
              />
              {signingUp && (
                <TextInput
                  label="What does your boss call you?"
                  placeholder="e.g. Nur Aina"
                  value={displayName}
                  maxLength={40}
                  onChange={(e) => setDisplayName(e.target.value)}
                />
              )}
              {authError && <Alert tone="error">{authError}</Alert>}
              <Button
                variant="brand"
                icon="check"
                loading={authBusy}
                onClick={() => void submitAuth(signingUp)}
              >
                {signingUp ? "Create account" : "Sign in"}
              </Button>
              {!signingUp && (
                <Button
                  variant="ghost"
                  onClick={() => {
                    // Switch to the sign-up form only — do not submit yet.
                    setSigningUp(true);
                    setAuthError(null);
                  }}
                  disabled={authBusy}
                >
                  New here? Create an account
                </Button>
              )}
              {signingUp && (
                <Button
                  variant="ghost"
                  onClick={() => {
                    setSigningUp(false);
                    setAuthError(null);
                  }}
                  disabled={authBusy}
                >
                  I already have an account
                </Button>
              )}
            </Card>
          ) : (
            <Card title="Your name on the roster">
              <Alert tone="info">{NOTICE}</Alert>
              <TextInput
                label="Name on the roster"
                placeholder="e.g. NUR AINA"
                hint="Type it the way your boss writes it, so your shifts find you."
                value={staffName}
                maxLength={80}
                onChange={(e) => setStaffName(e.target.value)}
              />
              {joinError && <Alert tone="error">{joinError}</Alert>}
              <Button variant="brand" icon="check" loading={joining} onClick={join}>
                Join workplace
              </Button>
            </Card>
          )}
          <p className={ui.muted} style={{ fontSize: "0.8rem" }}>
            You can leave any time from My Requests.
          </p>
        </>
      )}
    </AppShell>
  );
}
