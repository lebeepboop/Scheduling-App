import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/router";
import type { Session } from "@supabase/supabase-js";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { normalizeMyPhone } from "@/lib/whatsapp";
import { formatMyDate } from "@/lib/boss-side";
import { formatRange } from "@/lib/dates";
import type { SwapShift } from "@/lib/cover";
import { Alert, Button, Card, EmptyState, ErrorState, Loading, PageHeader, Skeleton, TextArea, TextInput, ui } from "@/components/ui";
import { BossShell } from "@/components/BossShell";

// Boss account home. Permission for any request comes from
// workplaces.owner_id (checked server-side); this page only shows what the
// API returns. No workplace yet -> a short setup form.

interface BossRequest {
  id: string;
  studentName: string;
  request_date: string;
  reason: string;
  status: string;
  boss_note: string | null;
  responded_at: string | null;
  othersOff: string[];
  cover: {
    coworker_name: string;
    start_time: string;
    end_time: string;
    swap: SwapShift | null;
    /** Still under the student's name on the published roster. */
    on_roster: boolean;
  } | null;
}

function swapText(r: BossRequest): string | null {
  const swap = r.cover?.swap;
  if (!swap) return null;
  return `It's a swap: ${r.studentName} works ${r.cover!.coworker_name}'s shift on ${formatMyDate(swap.date)}, ${formatRange(swap.start_time, swap.end_time)}.`;
}

interface OffDay {
  date: string;
  label: string;
  names: string[];
}

interface Workplace {
  id: string;
  name: string;
  boss_name: string;
  boss_phone: string;
  join_url: string;
}

export default function BossHomePage() {
  const router = useRouter();
  const [session, setSession] = useState<Session | null>(null);
  const [authChecked, setAuthChecked] = useState(false);

  const [workplace, setWorkplace] = useState<Workplace | null>(null);
  const [pending, setPending] = useState<BossRequest[]>([]);
  const [rosterToUpdate, setRosterToUpdate] = useState<BossRequest[]>([]);
  const [offNext14, setOffNext14] = useState<OffDay[]>([]);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [loadError, setLoadError] = useState<string | null>(null);

  const [setup, setSetup] = useState({ name: "", boss_name: "", boss_phone: "" });
  const [savingSetup, setSavingSetup] = useState(false);
  const [setupError, setSetupError] = useState<string | null>(null);

  const [decidingId, setDecidingId] = useState<string | null>(null);
  const [noteFor, setNoteFor] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [decisionError, setDecisionError] = useState<string | null>(null);
  // Approving would break the roster: say why, on that request's card.
  const [problem, setProblem] = useState<{ id: string; message: string; canSkip: boolean } | null>(null);

  // What was just answered, with a way to that week's roster.
  const [answered, setAnswered] = useState<{ text: string; date: string } | null>(null);

  useEffect(() => {
    supabaseBrowser().auth.getSession().then(({ data }) => {
      if (!data.session) {
        router.replace(`/calendar?next=${encodeURIComponent("/boss")}`);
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
        const res2 = await fetch(`/api/boss/requests?workplace_id=${encodeURIComponent(data.workplace.id)}`, {
          headers: { Authorization: `Bearer ${session.access_token}` },
        });
        const data2 = await res2.json();
        if (!res2.ok) throw new Error(data2.error ?? "Failed to load requests");
        setPending(data2.pending ?? []);
        setRosterToUpdate(data2.rosterToUpdate ?? []);
        setOffNext14(data2.offNext14 ?? []);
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

  async function createWorkplace() {
    if (!session) return;
    setSetupError(null);
    const name = setup.name.trim();
    const bossName = setup.boss_name.trim();
    if (!name || !bossName) {
      setSetupError("Fill in the workplace name and your name");
      return;
    }
    try {
      normalizeMyPhone(setup.boss_phone);
    } catch (e: any) {
      setSetupError(e.message);
      return;
    }
    setSavingSetup(true);
    try {
      const res = await fetch("/api/workplaces", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ name, boss_name: bossName, boss_phone: setup.boss_phone }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Save failed");
      await load();
    } catch (e: any) {
      setSetupError(e.message);
    } finally {
      setSavingSetup(false);
    }
  }

  async function decide(requestId: string, decision: "approved" | "rejected" | "move", withNote?: string, move = true) {
    if (!session || decidingId) return;
    setDecidingId(requestId);
    setDecisionError(null);
    setProblem(null);
    setAnswered(null);
    const r = [...pending, ...rosterToUpdate].find((x) => x.id === requestId);
    try {
      const res = await fetch("/api/boss/requests", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ request_id: requestId, decision, move, note: withNote || undefined }),
      });
      const data = await res.json();
      if (res.status === 409) {
        // Someone already answered (another tab, or the WhatsApp link).
        // Reload the list and say so — not a scary error.
        await load();
        setDecisionError("This request was already answered.");
        return;
      }
      if (res.status === 422) {
        setProblem({ id: requestId, message: data.error, canSkip: !!data.can_skip_roster });
        return;
      }
      if (!res.ok) throw new Error(data.error ?? "Decision failed");
      if (r) {
        const day = formatMyDate(r.request_date);
        setAnswered({
          date: r.request_date,
          text:
            decision === "approved"
              ? `You approved ${r.studentName}'s day off on ${day}.`
              : decision === "rejected"
                ? `You said no to ${r.studentName} for ${day}.`
                : `Your roster for ${day} is updated.`,
        });
      }
      await load();
    } catch (e: any) {
      setDecisionError(e.message ?? "Decision failed");
    } finally {
      setDecidingId(null);
      setNoteFor(null);
      setNote("");
    }
  }

  if (!authChecked) {
    return (
      <BossShell>
        <Loading />
      </BossShell>
    );
  }

  return (
    <BossShell>
      <PageHeader
        title={<>Boss <em>home</em></>}
        subtitle={workplace ? workplace.name : "See your staff's time-off requests in one place."}
        action={
          <Button
            size="sm"
            variant="ghost"
            icon="logout"
            onClick={() => {
              // Back to the public landing page, not the boss shell.
              supabaseBrowser().auth.signOut().then(() => router.push("/"));
            }}
          >
            Sign out
          </Button>
        }
      />

      {state === "loading" && <Skeleton height={110} count={2} />}

      {state === "error" && (
        <ErrorState message={loadError ?? "Please try again later."} onRetry={() => void load()} />
      )}

      {state === "ready" && !workplace && (
        <Card>
          <p className={ui.muted} style={{ margin: "0 0 12px" }}>
            Set up your workplace once. Staff join with a link, then their time-off requests appear here.
          </p>
          <TextInput label="Workplace name" placeholder="e.g. Tealive Mid Valley" value={setup.name} maxLength={80} onChange={(e) => setSetup({ ...setup, name: e.target.value })} />
          <TextInput label="Your name" placeholder="e.g. Mr Lim" value={setup.boss_name} maxLength={80} onChange={(e) => setSetup({ ...setup, boss_name: e.target.value })} />
          <TextInput label="Your WhatsApp number" type="tel" inputMode="tel" placeholder="012-345 6789" value={setup.boss_phone} onChange={(e) => setSetup({ ...setup, boss_phone: e.target.value })} />
          {setupError && <Alert tone="error">{setupError}</Alert>}
          <Button variant="brand" icon="check" loading={savingSetup} onClick={createWorkplace}>
            Set up workplace
          </Button>
        </Card>
      )}

      {state === "ready" && workplace && (
        <>
          {decisionError && <Alert tone="error">{decisionError}</Alert>}
          {answered && (
            <Alert
              tone="success"
              title="Saved"
              action={
                <Button size="sm" variant="ghost" icon="calendar" href={`/boss/roster?week=${answered.date}`}>
                  See that week&apos;s roster
                </Button>
              }
            >
              {answered.text}
            </Alert>
          )}

          {rosterToUpdate.map((r) => (
            <Card key={r.id} title="Update your roster?">
              <p style={{ margin: "0 0 10px" }}>
                This is approved, but your roster still has {r.studentName} on {formatMyDate(r.request_date)},{" "}
                {formatRange(r.cover!.start_time, r.cover!.end_time)}. {r.cover!.coworker_name} is covering. {swapText(r)}
              </p>
              {problem?.id === r.id && (
                <Alert
                  tone="warning"
                  action={
                    <Button size="sm" variant="ghost" icon="calendar" href={`/boss/roster?week=${r.request_date}`}>
                      Open that week&apos;s roster
                    </Button>
                  }
                >
                  {problem.message} Change it on the Roster page instead.
                </Alert>
              )}
              <Button variant="brand" icon="check" loading={decidingId === r.id} onClick={() => decide(r.id, "move")}>
                Update roster
              </Button>
            </Card>
          ))}

          {pending.length === 0 ? (
            <EmptyState
              icon="inbox"
              title="No pending requests"
              body="When staff ask for time off, the requests show up here."
            />
          ) : (
            pending.map((r) => (
              <Card key={r.id}>
                <p className={ui.muted} style={{ margin: "0 0 4px" }}>
                  {r.studentName} · {formatMyDate(r.request_date)}
                </p>
                <p style={{ margin: "0 0 6px", fontWeight: 600 }}>{r.reason}</p>
                {r.othersOff.length > 0 && (
                  <p className={ui.muted} style={{ margin: "0 0 6px" }}>
                    Already off that day: {r.othersOff.join(", ")}
                  </p>
                )}
                {r.cover && (
                  <Alert tone="info">
                    {r.cover.coworker_name} can cover this shift ({formatRange(r.cover.start_time, r.cover.end_time)}).{" "}
                    {swapText(r)} {r.cover.on_roster && "Approving updates your roster."}
                  </Alert>
                )}
                {problem?.id === r.id && (
                  <Alert tone="warning" title="Your roster needs a look">
                    {problem.message} Nothing has been saved yet.
                    <div style={{ marginTop: 8 }}>
                      <Button size="sm" variant="ghost" icon="calendar" href={`/boss/roster?week=${r.request_date}`}>
                        Open that week&apos;s roster
                      </Button>
                    </div>
                    {problem.canSkip && (
                      <div style={{ marginTop: 8 }}>
                        <Button size="sm" variant="ghost" loading={decidingId === r.id} onClick={() => decide(r.id, "approved", undefined, false)}>
                          Approve without changing it
                        </Button>
                      </div>
                    )}
                  </Alert>
                )}
                {noteFor === r.id ? (
                  <div className={ui.stack}>
                    <TextArea label="Reason (optional)" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
                    <Button variant="danger" icon="x" loading={decidingId === r.id} onClick={() => decide(r.id, "rejected", note)}>
                      Confirm can&apos;t approve
                    </Button>
                    <Button variant="ghost" onClick={() => { setNoteFor(null); setNote(""); }}>
                      Back
                    </Button>
                  </div>
                ) : (
                  <div className={ui.stack}>
                    <Button variant="brand" icon="check" loading={decidingId === r.id} onClick={() => decide(r.id, "approved")}>
                      Approve
                    </Button>
                    <Button variant="danger" icon="x" disabled={!!decidingId} onClick={() => setNoteFor(r.id)}>
                      Can&apos;t
                    </Button>
                  </div>
                )}
              </Card>
            ))
          )}

          <h2 style={{ fontSize: "1.05rem", margin: "18px 0 8px" }}>Off in the next 14 days</h2>
          {offNext14.length === 0 ? (
            <p className={ui.muted}>No approved days off in the next two weeks.</p>
          ) : (
            <Card tight>
              {offNext14.map((d) => (
                <div key={d.date} style={{ padding: "8px 0", borderBottom: "1px solid var(--border)" }}>
                  <strong>{d.label}</strong>
                  <span className={ui.muted}> — {d.names.join(", ")}</span>
                </div>
              ))}
            </Card>
          )}

          <div style={{ marginTop: 12 }}>
            <Button size="sm" variant="ghost" icon="user" href="/boss/team">
              Manage team
            </Button>
          </div>
        </>
      )}
    </BossShell>
  );
}
