import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/router";
import type { Session } from "@supabase/supabase-js";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { formatMyDate } from "@/lib/boss-side";
import { Alert, AppShell, Button, Card, EmptyState, ErrorState, Loading, PageHeader, Skeleton, ui } from "@/components/ui";
import { BossShell } from "@/components/BossShell";

// Boss: team members, the join link (Copy + Share on WhatsApp in a new tab),
// "Make a new link" (old code stops working) and removing members.

interface Member {
  user_id: string;
  staff_name: string;
  joined_at: string;
}

export default function BossTeamPage() {
  const router = useRouter();
  const [session, setSession] = useState<Session | null>(null);
  const [authChecked, setAuthChecked] = useState(false);

  function signOut() {
    // Back to the public landing page, not the boss shell.
    supabaseBrowser().auth.signOut().then(() => router.push("/"));
  }

  const [workplace, setWorkplace] = useState<{ id: string; name: string; join_url: string } | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [loadError, setLoadError] = useState<string | null>(null);

  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    supabaseBrowser().auth.getSession().then(({ data }) => {
      if (!data.session) {
        router.replace(`/calendar?next=${encodeURIComponent("/boss/team")}`);
        return;
      }
      setSession(data.session);
      setAuthChecked(true);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const load = useCallback(async () => {
    if (!session) return;
    setState("loading");
    setLoadError(null);
    try {
      const res = await fetch("/api/workplaces", {
        headers: { Authorization: `Bearer ${session.access_token}` },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Failed to load");
      setWorkplace(data.workplace);
      if (data.workplace) {
        const res2 = await fetch(`/api/boss/members?workplace_id=${encodeURIComponent(data.workplace.id)}`, {
          headers: { Authorization: `Bearer ${session.access_token}` },
        });
        const data2 = await res2.json();
        if (!res2.ok) throw new Error(data2.error ?? "Failed to load team");
        setMembers(data2.members ?? []);
      }
      setState("ready");
    } catch (e: any) {
      setLoadError(e.message ?? "Something went wrong");
      setState("error");
    }
  }, [session]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <BossShell>
      <PageHeader
        back="/boss"
        title={<>My <em>team</em></>}
        subtitle={workplace?.name}
        action={
          <Button size="sm" variant="ghost" icon="logout" onClick={signOut}>
            Sign out
          </Button>
        }
      />
      {state === "loading" && <Skeleton height={72} count={3} />}
      {state === "error" && <ErrorState message={loadError ?? "Please try again later."} onRetry={() => void load()} />}
      {state === "ready" && !workplace && (
        <EmptyState icon="briefcase" title="No workplace yet" body="Set up your workplace on the Home page first." action={<Button size="sm" href="/boss">Go to Home</Button>} />
      )}
      {state === "ready" && workplace && session && (
        <TeamContent
          session={session}
          workplaceId={workplace.id}
          joinUrl={workplace.join_url}
          members={members}
          onChanged={() => void load()}
        />
      )}
    </BossShell>
  );
}

function TeamContent({
  session,
  workplaceId,
  joinUrl,
  members,
  onChanged,
}: {
  session: Session;
  workplaceId: string;
  joinUrl: string;
  members: Member[];
  onChanged: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function rotate() {
    if (busy) return;
    setBusy("rotate");
    setError(null);
    try {
      const res = await fetch("/api/workplaces", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ action: "rotate", workplace_id: workplaceId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Failed to make a new link");
      setCopied(false);
      onChanged(); // parent re-fetches the new join link and members
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(null);
    }
  }

  async function removeMember(userId: string, name: string) {
    if (busy) return;
    if (!window.confirm(`Remove ${name} from the team?`)) return;
    setBusy(userId);
    setError(null);
    try {
      const res = await fetch("/api/workplaces", {
        method: "DELETE",
        headers: {
          "content-type": "application/json",
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ workplace_id: workplaceId, user_id: userId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Failed to remove");
      onChanged(); // parent re-fetches
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(null);
    }
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(joinUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Copying failed — long-press the link to copy it.");
    }
  }

  const shareUrl = `https://wa.me/?text=${encodeURIComponent(
    "Join our workplace on BolehOff so I can see your time-off requests:\n" + joinUrl,
  )}`;

  return (
    <>
      <Card title="Join link">
        <p className={ui.muted} style={{ margin: "0 0 8px" }}>
          Staff open this link, sign in, and enter the name they have on your roster.
        </p>
        <p style={{ overflowWrap: "anywhere", fontWeight: 600, margin: "0 0 10px" }}>{joinUrl}</p>
        <div className={ui.row} style={{ flexWrap: "wrap" }}>
          <Button size="sm" icon={copied ? "check" : "download"} onClick={copyLink}>
            {copied ? "Copied" : "Copy"}
          </Button>
          <Button size="sm" variant="accent" icon="whatsapp" external href={shareUrl}>
            Share on WhatsApp
          </Button>
        </div>
        <div style={{ marginTop: 10 }}>
          <Button size="sm" variant="ghost" icon="refresh" loading={busy === "rotate"} onClick={rotate}>
            Make a new link
          </Button>
          <p className={ui.muted} style={{ margin: "4px 0 0", fontSize: "0.8rem" }}>
            The old link stops working.
          </p>
        </div>
        {error && <Alert tone="error">{error}</Alert>}
      </Card>

      <Card title={`Members (${members.length})`}>
        {members.length === 0 && (
          <p className={ui.muted} style={{ margin: 0 }}>No members yet. Share the join link with your staff.</p>
        )}
        {members.map((m) => (
            <div
              key={m.user_id}
              style={{ display: "flex", alignItems: "center", gap: 8, padding: "10px 0", borderBottom: "1px solid var(--border)" }}
            >
              <div style={{ flex: 1, minWidth: 0 }}>
                <strong>{m.staff_name}</strong>
                <p className={ui.muted} style={{ margin: 0, fontSize: "0.8rem" }}>
                  Joined {formatMyDate(m.joined_at.slice(0, 10))}
                </p>
              </div>
              <Button
                size="sm"
                variant="danger"
                icon="x"
                loading={busy === m.user_id}
                onClick={() => removeMember(m.user_id, m.staff_name)}
              >
                Remove
              </Button>
            </div>
          ))}
      </Card>
    </>
  );
}
