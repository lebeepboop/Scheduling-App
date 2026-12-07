import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/router";
import {
  Alert,
  AppShell,
  Button,
  Card,
  EmptyState,
  ErrorState,
  PageHeader,
  Skeleton,
  TextArea,
  ui,
} from "@/components/ui";
import { formatMyDate, formatMyDateTime } from "@/lib/boss-side";
import { formatRange } from "@/lib/dates";
import type { SwapShift } from "@/lib/cover";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { stripResponseLine } from "@/lib/message-text";
import { useAccountHome } from "@/lib/use-account-home";
import { PublicBrand } from "@/components/PublicBrand";
import styles from "./boss.module.css";

// Boss response page — public, no login. The boss opens /r/[token] from the
// WhatsApp message on a phone. Calls only /api/requests/by-token/[token];
// all token checking happens server-side.

interface BossRequest {
  id: string;
  request_date: string;
  reason: string;
  boss_name: string;
  status: "pending" | "approved" | "rejected";
  boss_note: string | null;
  responded_at: string | null;
  message: string;
  studentName: string;
}

interface OthersOff {
  count: number;
  names: string[];
}

interface CoverInfo {
  coworker_name: string;
  start_time: string;
  end_time: string;
  swap: SwapShift | null;
}

type LoadState = "loading" | "ready" | "notfound" | "answered" | "done" | "error";

export default function BossResponsePage() {
  const router = useRouter();
  const token = typeof router.query.token === "string" ? router.query.token : null;

  const [request, setRequest] = useState<BossRequest | null>(null);
  const [others, setOthers] = useState<OthersOff | null>(null);
  const [cover, setCover] = useState<CoverInfo | null>(null);
  const [hasAccount, setHasAccount] = useState(false);
  const [rosterMoved, setRosterMoved] = useState(false);
  const [state, setState] = useState<LoadState>("loading");
  // True when the boss answered on THIS page load ("just now"), false when
  // the request was already answered before they opened the link.
  const [justAnswered, setJustAnswered] = useState(false);
  const [showReject, setShowReject] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (signalCancelled: () => boolean) => {
      if (!token) return;
      setState("loading");
      try {
        const res = await fetch(`/api/requests/by-token/${encodeURIComponent(token)}`);
        const data = await res.json();
        if (signalCancelled()) return;
        if (res.status === 404) {
          setState("notfound");
          return;
        }
        if (!res.ok) throw new Error(data.error ?? "Failed to load request");
        setRequest(data.request);
        setOthers(data.othersOff ?? { count: 0, names: [] });
        setCover(data.cover ?? null);
        setHasAccount(!!data.boss_has_account);
        setJustAnswered(false);
        setState(data.request.status !== "pending" ? "answered" : "ready");
      } catch {
        if (!signalCancelled()) setState("error");
      }
    },
    [token],
  );

  useEffect(() => {
    if (!token) return; // wait for router hydration
    let cancelled = false;
    const cancelledNow = () => cancelled;
    void load(cancelledNow);
    return () => {
      cancelled = true;
    };
  }, [token, load]);

  async function decide(decision: "approved" | "rejected", withNote?: string) {
    if (!token || busy) return;
    setBusy(true);
    setError(null);
    try {
      // Signed in as the boss on this phone? Then the roster changes too.
      const signedIn = await supabaseBrowser()
        .auth.getSession()
        .then(({ data }) => data.session?.access_token)
        .catch(() => undefined);
      const res = await fetch(`/api/requests/by-token/${encodeURIComponent(token)}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(signedIn ? { Authorization: `Bearer ${signedIn}` } : {}),
        },
        body: JSON.stringify({ decision, note: withNote || undefined }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (res.status === 409) {
          // Already decided (double tap or answered elsewhere). The local
          // state may still say "pending" — re-fetch and AWAIT it so the
          // real saved answer (status, note, time) is rendered, never
          // "responded: pending".
          await load(() => false);
          return;
        }
        throw new Error(data.error ?? "Failed to send response");
      }
      setRequest((r) =>
        r
          ? {
              ...r,
              status: decision,
              boss_note: withNote || null,
              responded_at: data.request?.responded_at ?? new Date().toISOString(),
            }
          : r,
      );
      setRosterMoved(!!data.request?.roster_moved);
      setJustAnswered(true);
      setState("done");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Network error");
    } finally {
      setBusy(false);
    }
  }

  const home = useAccountHome();
  const buttonsDisabled = busy || state !== "ready";

  return (
    <AppShell nav={false}>
      <PublicBrand home={home} />

      {state === "loading" && <Skeleton height={180} count={2} />}

      {state === "notfound" && (
        <EmptyState
          icon="x"
          title="This link doesn't work"
          body="It may be wrong or expired. Ask your staff member to send a new one."
        />
      )}

      {state === "error" && (
        <ErrorState
          message="We couldn't load this request. Please try again in a moment."
          onRetry={() => void load(() => false)}
        />
      )}

      {request && (state === "ready" || state === "answered" || state === "done") && (
        <>
          <PageHeader
            title={<>Time off <em>request</em></>}
            subtitle={`Hi ${request.boss_name}, ${request.studentName} is asking for a day off`}
          />

          <Card>
            <p className={styles.label}>Date</p>
            <p className={styles.date}>{formatMyDate(request.request_date)}</p>
            <p className={styles.label}>Reason</p>
            <p className={styles.value}>{request.reason}</p>
            <blockquote className={styles.message}>{stripResponseLine(request.message)}</blockquote>
          </Card>

          {others && others.count > 0 ? (
            <Alert
              tone="warning"
              title={`${others.count} other${others.count === 1 ? " person is" : " people are"} already off that day`}
            >
              {others.names.length > 0 && <>Already off: {others.names.join(", ")}</>}
            </Alert>
          ) : (
            others && <Alert tone="info">No one else is off that day.</Alert>
          )}

          {state === "ready" && new Date(`${request.request_date}T23:59:59+08:00`) < new Date() && (
            <Alert tone="warning">This date has already passed.</Alert>
          )}

          {cover && state === "ready" && (
            <Alert tone="info">
              {cover.coworker_name} can cover this shift ({formatRange(cover.start_time, cover.end_time)}).
              {cover.swap && (
                <>
                  {" "}
                  It&apos;s a swap: {request.studentName} works {cover.coworker_name}&apos;s shift on{" "}
                  {formatMyDate(cover.swap.date)}, {formatRange(cover.swap.start_time, cover.swap.end_time)}.
                </>
              )}
            </Alert>
          )}

          {(state === "answered" || state === "done") && (
            <Alert
              tone={request.status === "approved" ? "success" : "warning"}
              title={
                state === "done"
                  ? request.status === "approved"
                    ? "You approved this request"
                    : "You said you can't approve this"
                  : request.status === "approved"
                    ? "This request was approved"
                    : "You said you can't approve this"
              }
            >
              {request.boss_note ? <>Your note: “{request.boss_note}”</> : <>Your answer has been saved. Thank you!</>}
              {request.status === "approved" && cover && rosterMoved && <p>Your roster is updated.</p>}
              {request.status === "approved" && cover && hasAccount && !rosterMoved && (
                <p>
                  If this shift is on your BolehOff roster, open <a href="/boss">your boss page</a> to check it and update
                  the names.
                </p>
              )}
              {!justAnswered && request.responded_at && (
                <p className={ui.muted}>Answered {formatMyDateTime(request.responded_at)}</p>
              )}
            </Alert>
          )}
          {(state === "answered" || state === "done") && (
            <div className={ui.stack}>
              {home ? (
                <Button icon={home.boss ? "home" : "inbox"} href={home.href}>
                  {home.boss ? "Back to boss home" : "Back to my requests"}
                </Button>
              ) : (
                hasAccount && (
                  <Button icon="home" href="/boss">
                    Open my boss account
                  </Button>
                )
              )}
              {home?.boss && (
                <Button variant="ghost" icon="calendar" href={`/boss/roster?week=${request.request_date}`}>
                  See that week&apos;s roster
                </Button>
              )}
              <Button variant="ghost" href={`/r/${encodeURIComponent(token ?? "")}/summary`}>
                Approved off days this month
              </Button>
            </div>
          )}

          {state === "ready" && (
            <Card>
              {!showReject && (
                <div className={ui.stack}>
                  <Button variant="brand" icon="check" onClick={() => decide("approved")} loading={busy}>
                    Approve
                  </Button>
                  <Button variant="danger" icon="x" onClick={() => setShowReject(true)} disabled={busy}>
                    Can't
                  </Button>
                </div>
              )}
              {showReject && (
                <div className={ui.stack}>
                  <TextArea
                    label="Reason (optional)"
                    hint="e.g. “Too short-staffed that day”"
                    rows={3}
                    maxLength={500}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                  />
                  <Button
                    variant="danger"
                    icon="x"
                    disabled={buttonsDisabled}
                    loading={busy}
                    onClick={() => decide("rejected", note)}
                  >
                    Confirm can&apos;t approve
                  </Button>
                  <Button variant="ghost" disabled={busy} onClick={() => setShowReject(false)}>
                    Back
                  </Button>
                </div>
              )}
              {error && <Alert tone="error">{error}</Alert>}
            </Card>
          )}
        </>
      )}
    </AppShell>
  );
}
