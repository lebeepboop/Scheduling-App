import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/router";
import { formatMyDate } from "@/lib/boss-side";
import { formatRange } from "@/lib/dates";
import type { SwapShift } from "@/lib/cover";
import { Alert, AppShell, Button, Card, EmptyState, ErrorState, Icon, PageHeader, Skeleton, ui } from "@/components/ui";
import { useAccountHome } from "@/lib/use-account-home";
import { PublicBrand } from "@/components/PublicBrand";
import styles from "../r/boss.module.css";

// Coworker page — public, no login. They open /c/<token> from the student's
// WhatsApp message and answer "I can cover" or "Can't". Calls only
// /api/cover/by-token/[token]; all token checking happens server-side.

interface CoverInfo {
  id: string;
  shift_date: string;
  start_time: string;
  end_time: string;
  location: string | null;
  status: "pending" | "accepted" | "declined";
  responded_at: string | null;
  studentName: string;
  linked_request_status: "pending" | "approved" | "rejected" | null;
  swap: SwapShift | null;
}

type LoadState = "loading" | "ready" | "notfound" | "answered" | "error";

export default function CoverResponsePage() {
  const router = useRouter();
  const token = typeof router.query.token === "string" ? router.query.token : null;

  const [cover, setCover] = useState<CoverInfo | null>(null);
  // Set once the boss approved and this person isn't on the team yet.
  const [join, setJoin] = useState<{ url: string; workplace: string } | null>(null);
  const [state, setState] = useState<LoadState>("loading");
  const [justAnswered, setJustAnswered] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (signalCancelled: () => boolean) => {
      if (!token) return;
      setState("loading");
      try {
        const res = await fetch(`/api/cover/by-token/${encodeURIComponent(token)}`);
        const data = await res.json();
        if (signalCancelled()) return;
        if (res.status === 404) {
          setState("notfound");
          return;
        }
        if (!res.ok) throw new Error(data.error ?? "Failed to load this request");
        setCover(data.cover);
        setJoin(data.join ?? null);
        setJustAnswered(false);
        setState(data.cover.status !== "pending" ? "answered" : "ready");
      } catch {
        if (!signalCancelled()) setState("error");
      }
    },
    [token],
  );

  useEffect(() => {
    if (!token) return; // wait for router hydration
    let cancelled = false;
    void load(() => cancelled);
    return () => {
      cancelled = true;
    };
  }, [token, load]);

  async function decide(decision: "accepted" | "declined") {
    if (!token || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/cover/by-token/${encodeURIComponent(token)}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ decision }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (res.status === 409) {
          // Already answered (double tap or answered elsewhere) — re-fetch
          // and AWAIT it so the real saved answer shows.
          await load(() => false);
          return;
        }
        throw new Error(data.error ?? "Failed to send your answer");
      }
      setCover((c) =>
        c
          ? { ...c, status: decision, responded_at: data.cover?.responded_at ?? new Date().toISOString() }
          : c,
      );
      setJustAnswered(true);
      setState("answered");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Network error");
    } finally {
      setBusy(false);
    }
  }

  const home = useAccountHome({ href: "/calendar", label: "My calendar" });
  const status = cover?.status;
  const confirmed = status === "accepted" && cover?.linked_request_status === "approved";
  const swap = cover?.swap ?? null;
  const rejected = cover?.linked_request_status === "rejected";

  return (
    <AppShell nav={false}>
      <PublicBrand home={home} />

      {state === "loading" && <Skeleton height={160} count={2} />}

      {state === "notfound" && (
        <EmptyState
          icon="x"
          title="This link doesn't work"
          body="It may be wrong or the shift has passed. Ask your coworker to send a new one."
        />
      )}

      {state === "error" && (
        <ErrorState
          message="We couldn't load this request. Please try again in a moment."
          onRetry={() => void load(() => false)}
        />
      )}

      {cover && (state === "ready" || state === "answered") && (
        <>
          <PageHeader
            title={swap ? <>Swap <em>request</em></> : <>Cover <em>request</em></>}
            subtitle={`${cover.studentName} is asking you to ${swap ? "swap shifts" : "cover a shift"}`}
          />

          <Card title={swap ? "You'd work" : undefined}>
            <p className={styles.label}>Date</p>
            <p className={styles.date}>{formatMyDate(cover.shift_date)}</p>
            <p className={styles.label}>Time</p>
            <p className={styles.value}>{formatRange(cover.start_time, cover.end_time)}</p>
            {cover.location && (
              <>
                <p className={styles.label}>Location</p>
                <p className={styles.value}>{cover.location}</p>
              </>
            )}
          </Card>

          {swap && (
            <Card title={`${cover.studentName} would work your shift`}>
              <p className={styles.date}>{formatMyDate(swap.date)}</p>
              <p className={styles.value}>
                {formatRange(swap.start_time, swap.end_time)}
                {swap.location && ` at ${swap.location}`}
              </p>
            </Card>
          )}

          {state === "answered" && (
            <Alert
              tone={status === "accepted" ? "success" : "warning"}
              title={
                swap
                  ? `You said ${status === "accepted" ? "yes" : "no"} to the swap`
                  : status === "accepted"
                    ? "You said you can cover"
                    : "You said you can't cover"
              }
            >
              {confirmed ? (
                swap ? (
                  <>
                    Confirmed. You work {formatMyDate(cover.shift_date)}, and {cover.studentName} works your shift on{" "}
                    {formatMyDate(swap.date)}.
                  </>
                ) : (
                  <>Confirmed, you&apos;re covering this shift.</>
                )
              ) : rejected ? (
                <>The boss didn&apos;t approve this, {swap ? "so your shifts stay as they were." : "so you don't need to cover."}</>
              ) : status === "accepted" ? (
                <>
                  Thanks! This isn&apos;t final until the boss approves.
                  {!justAnswered && cover.responded_at && (
                    <p className={ui.muted}>Answered on record.</p>
                  )}
                </>
              ) : (
                <>Your answer has been saved. Thank you!</>
              )}
            </Alert>
          )}

          {state === "answered" && home && !home.boss && (
            <Button icon="calendar" href={`/calendar?day=${cover.shift_date}`} style={{ marginBottom: 12 }}>
              See that day on my calendar
            </Button>
          )}

          {confirmed && token && (
            <a
              className={styles.calendarLink}
              href={`/api/cover/by-token/${encodeURIComponent(token)}?format=ics`}
              download="cover-shift.ics"
            >
              <Icon name="calendar" size={18} />
              Add to my phone calendar
            </a>
          )}
          {confirmed && join && (
            <Card title="Want your shifts in one place?">
              <p className={ui.muted} style={{ margin: "0 0 12px" }}>
                Join {join.workplace} on BolehOff and your upcoming shifts show up by themselves. You don&apos;t have to:
                this link keeps working until the shift.
              </p>
              <Button variant="ghost" href={join.url}>
                Join {join.workplace}
              </Button>
            </Card>
          )}

          {status === "pending" && (
            <Card>
              <div className={ui.stack}>
                <Button variant="brand" icon="check" onClick={() => decide("accepted")} loading={busy}>
                  {swap ? "Yes, let's swap" : "I can cover"}
                </Button>
                <Button variant="danger" icon="x" disabled={busy} onClick={() => decide("declined")}>
                  Can&apos;t
                </Button>
              </div>
              {error && <Alert tone="error">{error}</Alert>}
            </Card>
          )}
        </>
      )}
    </AppShell>
  );
}
