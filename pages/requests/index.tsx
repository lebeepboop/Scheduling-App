import { useEffect, useState } from "react";
import { useRouter } from "next/router";
import type { Session } from "@supabase/supabase-js";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { formatMonth, formatMyDate } from "@/lib/boss-side";
import { formatRange, mytTodayIso } from "@/lib/dates";
import { coverConfirmedMessage, swapOf, type ReturnColumns } from "@/lib/cover";
import { buildWaUrl } from "@/lib/whatsapp";
import { isDismissed, dismiss } from "@/lib/dismissed";
import type { RosterReminder } from "@/lib/roster-reminder";
import { MessageReady } from "@/components/MessageReady";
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
  boss_phone: string;
  message: string;
  status: "pending" | "approved" | "rejected";
  boss_note: string | null;
  nudge_count: number;
  overdue: boolean;
  cover_id: string | null;
}

interface Membership {
  workplace_id: string;
  staff_name: string;
  name: string;
  boss_name: string;
  boss_phone: string;
  joined_at?: string;
}

interface CoverRow extends ReturnColumns {
  id: string;
  shift_event_id: string | null;
  clash_event_id: string | null;
  shift_date: string;
  start_time: string;
  end_time: string;
  coworker_name: string;
  coworker_phone: string;
  language: "en" | "bm" | "manglish";
  status: "pending" | "accepted" | "declined";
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
  const [reminderError, setReminderError] = useState<string | null>(null);
  // Cover asks (optional fetch; a failure hides the section only).
  const [covers, setCovers] = useState<CoverRow[] | null>(null);
  // "Message ready" screen after a nudge is prepared.
  const [nudgeReady, setNudgeReady] = useState<{ waUrl: string } | null>(null);
  // "Tell <name> it's confirmed" disappears straight after tapping.
  const [coverTold, setCoverTold] = useState<string[]>([]);
  // Student's workplaces: visible and leavable here.
  const [memberships, setMemberships] = useState<Membership[] | null>(null);
  const [leavingId, setLeavingId] = useState<string | null>(null);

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

  // Cover asks + workplaces. Optional fetches; a failure hides the sections.
  useEffect(() => {
    if (!session) return;
    let cancelled = false;
    fetch("/api/cover", {
      headers: { Authorization: `Bearer ${session.access_token}` },
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data) setCovers(data.covers ?? []);
      })
      .catch(() => {});
    fetch("/api/workplaces", {
      headers: { Authorization: `Bearer ${session.access_token}` },
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data) setMemberships(data.memberships ?? []);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [session, reload]);

  async function leaveWorkplace(workplaceId: string, name: string) {
    if (!session) return;
    if (!window.confirm(`Leave ${name}? Your boss won't see your requests any more.`)) return;
    setLeavingId(workplaceId);
    try {
      const res = await fetch("/api/workplaces", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ action: "leave", workplace_id: workplaceId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Leave failed");
      setMemberships((prev) => (prev ?? []).filter((m) => m.workplace_id !== workplaceId));
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLeavingId(null);
    }
  }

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
      // Show the "message ready" screen; the student opens WhatsApp in a new tab.
      setNudgeReady({ waUrl: data.wa_url });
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

  if (nudgeReady) {
    return (
      <AppShell>
        <PageHeader back={() => setNudgeReady(null)} title={<>Nudge <em>ready</em></>} />
        <MessageReady
          title="Nudge ready"
          intro="Open WhatsApp to send the friendly follow-up to your boss."
          waUrl={nudgeReady.waUrl}
          onBack={() => setNudgeReady(null)}
        />
      </AppShell>
    );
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

      {covers && covers.length > 0 && (
        <Card title="Cover and swaps">
          {covers.map((c) => {
            const usedBy = requests.find((r) => r.cover_id === c.id);
            const swap = swapOf(c);
            const shiftPassed = c.shift_date < mytTodayIso();
            // Hide "Ask boss" once a pending/approved request uses this cover
            // or the shift date has passed; show what happened instead.
            const usage =
              usedBy?.status === "approved"
                ? "Boss approved"
                : usedBy?.status === "pending"
                  ? "Boss asked"
                  : usedBy?.status === "rejected"
                    ? "Boss said no"
                    : null;
            return (
              <div key={c.id} style={{ borderBottom: "1px solid var(--border)", padding: "10px 0" }}>
                <span className={styles.date} style={{ display: "block" }}>
                  {formatMyDate(c.shift_date)} · {formatRange(c.start_time, c.end_time)} — {c.coworker_name}
                  {swap && (
                    <span className={styles.meta} style={{ display: "block" }}>
                      Swap: you take {formatMyDate(swap.date)}, {formatRange(swap.start_time, swap.end_time)}
                    </span>
                  )}
                </span>
                <span className={styles.meta}>
                  {usage ??
                    (c.status === "accepted"
                      ? swap
                        ? "Said yes"
                        : "Can cover"
                      : c.status === "declined"
                        ? swap
                          ? "Said no"
                          : "Can't cover"
                        : "Waiting for an answer")}
                </span>
                {c.status === "accepted" && c.shift_event_id && !usage && !shiftPassed && (
                  <div style={{ marginTop: 8 }}>
                    <Button
                      size="sm"
                      icon="send"
                      href={`/requests/new?eventId=${c.shift_event_id}&coverId=${c.id}${c.clash_event_id ? `&clashWith=${c.clash_event_id}` : ""}`}
                    >
                      Ask boss
                    </Button>
                  </div>
                )}
              </div>
            );
          })}
        </Card>
      )}

      {memberships && memberships.length > 0 && (
        <Card title="My workplaces">
          {memberships.map((m) => (
            <div
              key={m.workplace_id}
              style={{ display: "flex", alignItems: "center", gap: 8, padding: "10px 0", borderBottom: "1px solid var(--border)" }}
            >
              <div style={{ flex: 1, minWidth: 0 }}>
                <strong>{m.name}</strong>
                <p className={styles.meta} style={{ margin: 0 }}>
                  On the roster as {m.staff_name} · boss {m.boss_name}
                </p>
              </div>
              <Button
                size="sm"
                variant="ghost"
                icon="logout"
                loading={leavingId === m.workplace_id}
                onClick={() => leaveWorkplace(m.workplace_id, m.name)}
              >
                Leave
              </Button>
            </div>
          ))}
        </Card>
      )}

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
                external
                href={r.wa_url}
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
            {r.status === "pending" && (
              <Button
                variant="ghost"
                size="sm"
                icon="whatsapp"
                external
                href={buildWaUrl(r.boss_phone, r.message)}
              >
                Open WhatsApp again
              </Button>
            )}
            <Button variant="link" size="sm" icon="calendar" href={`/calendar?day=${r.request_date}`}>
              See on calendar
            </Button>
            {r.status === "pending" && r.overdue && (
              <>
                <Alert tone="warning">No answer for a few days. A friendly nudge usually helps.</Alert>
                <Button variant="accent" icon="whatsapp" onClick={() => nudge(r)} loading={nudgingId === r.id}>
                  {nudgingId === r.id ? "Preparing…" : "Nudge boss"}
                </Button>
              </>
            )}
            {r.status === "approved" &&
              r.cover_id &&
              (() => {
                const cover = (covers ?? []).find((c) => c.id === r.cover_id);
                if (!cover) return null;
                if (isDismissed(`cover-told:${r.id}`) || coverTold.includes(r.id)) return null;
                const swap = swapOf(cover);
                const message = coverConfirmedMessage(
                  cover.language,
                  cover.coworker_name,
                  formatMyDate(cover.shift_date),
                  formatRange(cover.start_time, cover.end_time),
                  swap && { dateFormatted: formatMyDate(swap.date), timeRange: formatRange(swap.start_time, swap.end_time) },
                );
                return (
                  <Button
                    variant="accent"
                    icon="whatsapp"
                    external
                    href={buildWaUrl(cover.coworker_phone, message)}
                    onClick={() => {
                      dismiss(`cover-told:${r.id}`);
                      setCoverTold((prev) => [...prev, r.id]);
                    }}
                  >
                    Tell {cover.coworker_name} it&apos;s confirmed
                  </Button>
                );
              })()}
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
