import { useEffect, useState } from "react";
import { useRouter } from "next/router";
import type { Session } from "@supabase/supabase-js";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { formatMonth, formatMyDate } from "@/lib/boss-side";
import type { RosterReminder } from "@/lib/roster-reminder";
import {
  Alert,
  AppShell,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Loading,
  PageHeader,
  Segmented,
  Skeleton,
  StatusPill,
} from "@/components/ui";
import styles from "./requests.module.css";

// My Requests: the student's off-day requests filtered by status, with a
// "Nudge boss" button when a pending request is overdue (computed at read
// time by the API — no cron job).

interface RequestRow {
  id: string;
  request_date: string;
  reason: string;
  boss_name: string;
  status: "pending" | "approved" | "rejected";
  boss_note: string | null;
  nudge_count: number;
  overdue: boolean;
}

type StatusFilter = "pending" | "approved" | "rejected";

const STATUS_LABEL: Record<StatusFilter, string> = {
  pending: "Pending",
  approved: "Approved",
  rejected: "Declined",
};

export default function MyRequestsPage() {
  const router = useRouter();
  const [session, setSession] = useState<Session | null>(null);
  const [requests, setRequests] = useState<RequestRow[]>([]);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<StatusFilter>("pending");
  const [nudgingId, setNudgingId] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  // Roster reminders for next month. Optional: a failure hides the cards only.
  const [reminders, setReminders] = useState<RosterReminder[] | null>(null);
  const [sendingReminder, setSendingReminder] = useState<string | null>(null);
  const [reminderError, setReminderError] = useState<string | null>(null);

  useEffect(() => {
    supabaseBrowser().auth.getSession().then(({ data }) => {
      if (!data.session) {
        router.replace(`/calendar?next=${encodeURIComponent("/requests")}`);
        return;
      }
      setSession(data.session);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!session) return;
    let cancelled = false;
    setState("loading");
    setError(null);
    fetch("/api/requests", {
      headers: { Authorization: `Bearer ${session.access_token}` },
    })
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? "Failed to load requests");
        if (!cancelled) {
          setRequests(data.requests);
          setState("ready");
        }
      })
      .catch((e) => {
        if (!cancelled) {
          setError(e.message);
          setState("error");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [session, reload]);

  // Approved days off for NEXT month, grouped by boss. Optional fetch.
  useEffect(() => {
    if (!session) return;
    let cancelled = false;
    fetch("/api/requests/roster-reminder", {
      headers: { Authorization: `Bearer ${session.access_token}` },
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data) setReminders(data.reminders ?? []);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [session, reload]);

  async function nudge(req: RequestRow) {
    if (!session) return;
    setNudgingId(req.id);
    setError(null);
    try {
      const res = await fetch(`/api/requests/${req.id}/nudge`, {
        method: "POST",
        headers: { Authorization: `Bearer ${session.access_token}` },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Nudge failed");
      window.location.href = data.wa_url;
      setReload((r) => r + 1);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setNudgingId(null);
    }
  }

  if (!session) {
    return (
      <AppShell>
        <Loading />
      </AppShell>
    );
  }

  const visible = requests.filter((r) => r.status === filter);

  async function sendReminder(reminder: RosterReminder) {
    if (!session) return;
    setSendingReminder(reminder.key);
    setReminderError(null);
    try {
      // wa_url is built server-side from the saved phone + template.
      window.location.href = reminder.wa_url;
    } finally {
      setSendingReminder(null);
    }
  }

  return (
    <AppShell>
      <PageHeader
        title={<>My <em>requests</em></>}
        subtitle="Time off you asked your boss for, and what they said."
        action={
          <Button size="sm" icon="plus" href="/requests/new">
            New request
          </Button>
        }
      />

      <Segmented<StatusFilter>
        label="Filter by status"
        value={filter}
        onChange={setFilter}
        options={(Object.keys(STATUS_LABEL) as StatusFilter[]).map((s) => ({
          value: s,
          label: STATUS_LABEL[s],
          count: state === "ready" ? requests.filter((r) => r.status === s).length : undefined,
        }))}
      />

      {reminderError && <ErrorState message={reminderError} />}
      {reminders && reminders.length > 0 && (
        <>
          {reminders.map((r) => (
            <Card key={r.key}>
              <p className={styles.cardTop} style={{ margin: 0 }}>
                <span className={styles.date}>
                  Days off in {formatMonth(r.month)}, approved by {r.boss_name}
                </span>
              </p>
              <p className={styles.reason}>{r.dates.map(formatMyDate).join(", ")}</p>
              <p className={styles.meta}>
                Send these days to {r.boss_name} before they make next month&apos;s roster.
              </p>
              <Button
                variant="accent"
                icon="whatsapp"
                loading={sendingReminder === r.key}
                onClick={() => sendReminder(r)}
              >
                Send reminder on WhatsApp
              </Button>
            </Card>
          ))}
        </>
      )}

      {state === "loading" && <Skeleton height={110} count={2} />}
      {state === "error" && (
        <ErrorState message={error ?? "Failed to load requests"} onRetry={() => setReload((r) => r + 1)} />
      )}
      {state === "ready" && error && <Alert tone="error">{error}</Alert>}

      {state === "ready" && visible.length === 0 && (
        <EmptyState
          icon="inbox"
          title={`No ${STATUS_LABEL[filter].toLowerCase()} requests`}
          body={
            filter === "pending"
              ? "When a class clashes with a shift, ask your boss from here and track the answer."
              : "Requests show up here once your boss answers."
          }
          action={
            filter === "pending" && (
              <Button size="sm" icon="send" href="/requests/new">
                Ask for time off
              </Button>
            )
          }
        />
      )}

      {state === "ready" &&
        visible.map((r) => (
          <Card key={r.id}>
            <div className={styles.cardTop}>
              <span className={styles.date}>{formatDate(r.request_date)}</span>
              <StatusPill status={r.status} />
            </div>
            <p className={styles.reason}>{r.reason}</p>
            <p className={styles.meta}>
              To {r.boss_name}
              {r.nudge_count > 0 ? ` · nudged ${r.nudge_count}×` : ""}
            </p>
            {r.boss_note && <blockquote className={styles.note}>“{r.boss_note}”</blockquote>}
            {r.status === "pending" && r.overdue && (
              <>
                <Alert tone="warning">No answer for a few days. A friendly nudge usually helps.</Alert>
                <Button variant="accent" icon="whatsapp" onClick={() => nudge(r)} loading={nudgingId === r.id}>
                  {nudgingId === r.id ? "Preparing…" : "Nudge boss"}
                </Button>
              </>
            )}
          </Card>
        ))}
    </AppShell>
  );
}

function formatDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  if (!y || !m || !d) return iso;
  return new Intl.DateTimeFormat("en-MY", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(y, m - 1, d)));
}
