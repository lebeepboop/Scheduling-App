import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/router";
import type { Session } from "@supabase/supabase-js";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { findClashes, type Clash } from "@/lib/clash";
import { eventInputSchema } from "@/lib/event-schema";
import { isDismissed, dismiss } from "@/lib/dismissed";
import type { ForgottenShift } from "@/lib/roster-check";
import { ForgottenShifts, forgottenKey } from "@/components/ForgottenShifts";
import { MessageReady } from "@/components/MessageReady";
import { redirectAfterSignIn, calendarNextUrl } from "@/lib/safe-path";
import { formatRange, mytTodayIso } from "@/lib/dates";
import { formatMonth, formatMyDate } from "@/lib/boss-side";
import { formatDayLong, monthOf } from "@/lib/month-grid";
import { useMonthEvents } from "@/lib/use-month-events";
import { DayPicker } from "@/components/DayPicker";
import { MonthCalendar } from "@/components/MonthCalendar";
import type { Event } from "@/lib/types";
import {
  Alert,
  AppShell,
  Button,
  Card,
  EmptyState,
  ErrorState,
  EventItem,
  IconButton,
  Loading,
  Mascot,
  PageHeader,
  Segmented,
  Skeleton,
  TextInput,
  ui,
} from "@/components/ui";
import styles from "./calendar.module.css";

const EMPTY_FORM = { kind: "class", title: "", date: "", start_time: "", end_time: "", location: "" };

export default function CalendarPage() {
  const router = useRouter();
  const [session, setSession] = useState<Session | null>(null);
  const [authBusy, setAuthBusy] = useState(true);
  const [authMode, setAuthMode] = useState<"signin" | "signup">("signin");
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [authRole, setAuthRole] = useState<"student" | "boss">("student");
  const [authError, setAuthError] = useState<string | null>(null);

  const [selected, setSelected] = useState(mytTodayIso);
  const [month, setMonth] = useState(() => monthOf(mytTodayIso()));
  const [reload, setReload] = useState(0);
  const {
    events,
    setEvents,
    state,
    error: loadError,
    from,
    to,
  } = useMonthEvents(session?.access_token ?? null, month, reload);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  // "Your boss forgot" check. Optional: if it fails, the page still works.
  const [forgotten, setForgotten] = useState<ForgottenShift[]>([]);
  const [approvedOffIds, setApprovedOffIds] = useState<string[]>([]);
  const [remindingKey, setRemindingKey] = useState<string | null>(null);
  const [remindError, setRemindError] = useState<string | null>(null);
  const [remindReady, setRemindReady] = useState<{ waUrl: string } | null>(null);

  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const sb = supabaseBrowser();
    sb.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setAuthBusy(false);
    });
    const { data: sub } = sb.auth.onAuthStateChange((_event, s) => setSession(s));
    return () => sub.subscription.unsubscribe();
  }, []);

  // Redirect after sign-in: bosses go to /boss, students to the safe "next"
  // or /calendar. Role comes from user_metadata; missing role = student.
  useEffect(() => {
    if (!session) return;
    const role = (session.user.user_metadata ?? {}).role;
    let target = redirectAfterSignIn(router.query.next);
    if (role === "boss" && (target === "/calendar" || target === "/")) target = "/boss";
    if (target !== "/calendar") router.replace(target);
  }, [session, router]);

  // The open day is in the address, so coming back lands on the same day.
  const linkedDay = router.query.day;
  useEffect(() => {
    if (typeof linkedDay !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(linkedDay) || Number.isNaN(Date.parse(linkedDay))) return;
    setSelected(linkedDay);
    setMonth(monthOf(linkedDay));
  }, [linkedDay]);

  function selectDay(iso: string) {
    setSelected(iso);
    void router.replace(`/calendar?day=${iso}`, undefined, { shallow: true, scroll: false });
  }

  function goToDay(iso: string) {
    selectDay(iso);
    setMonth(monthOf(iso));
  }

  // The form starts on the day being looked at.
  function openForm() {
    setForm((f) => ({ ...f, date: selected }));
    setShowForm(true);
  }

  // Optional "boss forgot" check — all weeks. If it fails, the calendar still works.
  useEffect(() => {
    if (!session) return;
    let cancelled = false;
    fetch("/api/requests/roster-check", {
      headers: { Authorization: `Bearer ${session.access_token}` },
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled || !data) return;
        setApprovedOffIds(data.approvedOffShiftIds ?? []);
        setForgotten(
          ((data.forgotten ?? []) as ForgottenShift[]).filter((f) => !isDismissed(forgottenKey(f))),
        );
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [session, reload]);

  // Re-run the check silently (no skeleton) after events change.
  async function refreshRosterCheck() {
    if (!session) return;
    try {
      const res = await fetch("/api/requests/roster-check", {
        headers: { Authorization: `Bearer ${session.access_token}` },
      });
      if (!res.ok) return;
      const data = await res.json();
      setApprovedOffIds(data.approvedOffShiftIds ?? []);
      setForgotten(
        ((data.forgotten ?? []) as ForgottenShift[]).filter((f) => !isDismissed(forgottenKey(f))),
      );
    } catch {
      // keep the previous warnings
    }
  }

  const approvedOff = useMemo(() => new Set(approvedOffIds), [approvedOffIds]);
  const clashes = useMemo<Clash[]>(
    () => findClashes(events.filter((e) => !approvedOff.has(e.id!))),
    [events, approvedOff],
  );
  const clashedIds = useMemo(() => {
    const ids = new Set<string>();
    for (const c of clashes) {
      if (c.classEvent.id) ids.add(c.classEvent.id);
      if (c.shiftEvent.id) ids.add(c.shiftEvent.id);
    }
    return ids;
  }, [clashes]);

  async function signIn(mode: "signin" | "signup") {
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
    if (mode === "signup" && password.length < 6) {
      setAuthError("Password must be at least 6 characters");
      return;
    }
    // "What does your boss call you?" — saved as display_name so messages
    // and coworker links use a real name instead of the email.
    // The role is stored in metadata ONLY to decide which home page opens
    // (existing users without a choice are students).
    let display_name: string | undefined;
    let role: string | undefined;
    if (mode === "signup") {
      display_name = displayName.trim();
      if (!display_name || display_name.length > 40) {
        setAuthError("Enter your name (1 to 40 characters)");
        return;
      }
      role = authRole === "boss" ? "boss" : "student";
    }
    setAuthSubmitting(true);
    const sb = supabaseBrowser();
    // After confirming by email, land back on /calendar (honouring ?next=).
    const emailRedirectTo =
      typeof window !== "undefined"
        ? `${window.location.origin}${calendarNextUrl(router.query.next)}`
        : undefined;
    const { error } = mode === "signup"
      ? await sb.auth.signUp({
          email: trimmedEmail,
          password,
          options: { data: { display_name, role }, emailRedirectTo },
        })
      : await sb.auth.signInWithPassword({ email: trimmedEmail, password });
    if (error) {
      setAuthError(error.message);
    } else if (mode === "signup") {
      const { data } = await sb.auth.getSession();
      if (!data.session) {
        setAuthError("Check your email to confirm your account");
      }
    }
    setAuthSubmitting(false);
  }

  function handleAuthSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    void signIn(authMode);
  }

  async function addEvent() {
    setFormError(null);
    const parsed = eventInputSchema.safeParse(form);
    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? "Invalid event");
      return;
    }
    if (!session) return;
    setSaving(true);
    try {
      const res = await fetch("/api/events", {
        method: "POST",
        headers: { "content-type": "application/json", Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify(parsed.data),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Save failed");
      const created = data.event as Event;
      if (created.date >= from && created.date <= to) setEvents((prev) => [...prev, created]);
      setShowForm(false);
      setForm(EMPTY_FORM);
      goToDay(created.date);
      void refreshRosterCheck();
    } catch (e: any) {
      setFormError(e.message);
    } finally {
      setSaving(false);
    }
  }

  async function deleteEvent(id: string) {
    if (!session) return;
    if (!window.confirm("Delete this event?")) return;
    setDeleteError(null);
    try {
      const res = await fetch(`/api/events/${id}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${session.access_token}` },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Delete failed");
      setEvents((prev) => prev.filter((e) => e.id !== id));
      // A deleted shift can't be forgotten — drop its warning straight away,
      // then re-check for anything else that changed.
      setForgotten((prev) => prev.filter((f) => f.event_id !== id));
      void refreshRosterCheck();
    } catch (e: any) {
      setDeleteError(e.message ?? "Delete failed");
    }
  }

  async function remindBoss(f: ForgottenShift) {
    if (!session) return;
    setRemindingKey(forgottenKey(f));
    setRemindError(null);
    try {
      const res = await fetch(`/api/requests/${f.request_id}/remind`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ event_id: f.event_id }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Could not prepare the reminder");
      // Show the "message ready" screen; WhatsApp opens in a new tab from there.
      setRemindReady({ waUrl: data.wa_url });
    } catch (e: any) {
      setRemindError(e.message ?? "Could not prepare the reminder");
    } finally {
      setRemindingKey(null);
    }
  }

  function notThisJob(f: ForgottenShift) {
    dismiss(forgottenKey(f));
    setForgotten((prev) => prev.filter((item) => forgottenKey(item) !== forgottenKey(f)));
  }

  if (authBusy) {
    return (
      <AppShell nav={false}>
        <Loading />
      </AppShell>
    );
  }

  if (!session) {
    const signUp = authMode === "signup";
    const isNotice = authError === "Check your email to confirm your account";
    return (
      <AppShell nav={false}>
        <Button size="sm" variant="ghost" icon="chevronLeft" href="/">
          About BolehOff
        </Button>
        <div className={styles.authArt}>
          <Mascot size={84} />
        </div>
        <PageHeader
          title={signUp ? <>Create your <em>account</em></> : <>Welcome <em>back</em></>}
          subtitle={
            signUp
              ? "Keep your classes and shifts in one place."
              : "Sign in to see your classes and shifts."
          }
        />
        <Card>
          <form onSubmit={handleAuthSubmit} noValidate>
            <TextInput
              label="Email"
              type="email"
              placeholder="you@example.com"
              value={email}
              autoComplete="email"
              required
              onChange={(e) => setEmail(e.target.value)}
            />
            {signUp && (
              <>
                <TextInput
                  label={authRole === "boss" ? "Your name" : "What does your boss call you?"}
                  placeholder="e.g. Nur Aina"
                  value={displayName}
                  maxLength={40}
                  required
                  onChange={(e) => setDisplayName(e.target.value)}
                />
                <p className={styles.meta} style={{ margin: "4px 0 4px" }}>I am signing up as</p>
                <Segmented<string>
                  label="Account type"
                  value={authRole}
                  onChange={(v) => setAuthRole(v === "boss" ? "boss" : "student")}
                  options={[
                    { value: "student", label: "I'm a student" },
                    { value: "boss", label: "I'm a boss" },
                  ]}
                />
              </>
            )}
            <TextInput
              label="Password"
              type="password"
              placeholder={signUp ? "At least 6 characters" : "Your password"}
              value={password}
              autoComplete={signUp ? "new-password" : "current-password"}
              required
              onChange={(e) => setPassword(e.target.value)}
            />
            {authError && <Alert tone={isNotice ? "info" : "error"}>{authError}</Alert>}
            <Button type="submit" loading={authSubmitting}>
              {authSubmitting
                ? signUp ? "Creating account…" : "Signing in…"
                : signUp ? "Create account" : "Sign in"}
            </Button>
            <Button
              variant="link"
              size="sm"
              block
              onClick={() => {
                setAuthMode(signUp ? "signin" : "signup");
                setAuthRole("student");
                setAuthError(null);
              }}
            >
              {signUp ? "Already have an account? Sign in" : "New here? Create an account"}
            </Button>
            {!signUp && (
              <Button
                variant="link"
                size="sm"
                block
                onClick={() => {
                  setAuthMode("signup");
                  setAuthRole("boss");
                  setAuthError(null);
                }}
              >
                Are you a boss? Create a boss account
              </Button>
            )}
          </form>
        </Card>
      </AppShell>
    );
  }

  async function exportIcs() {
    if (!session) return;
    setExportError(null);
    try {
      const res = await fetch("/api/events/export", {
        headers: { Authorization: `Bearer ${session.access_token}` },
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error ?? "Export failed");
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "my-schedule.ics";
      document.body.appendChild(a);
      a.click();
      a.remove();
      // Give the browser time to start the download before freeing the blob.
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e: any) {
      setExportError(e.message ?? "Export failed");
    }
  }

  const today = mytTodayIso();
  // Only clashes still ahead need sorting out.
  const toSort = clashes.filter((c) => c.shiftEvent.date >= today);
  const clashDays = [...new Set(toSort.map((c) => c.shiftEvent.date))].sort();
  const clashDates = new Set(clashes.flatMap((c) => [c.classEvent.date, c.shiftEvent.date]));
  const dayEvents = events
    .filter((e) => e.date === selected)
    .sort((a, b) => a.start_time.localeCompare(b.start_time));
  const dayClashes = clashes.filter((c) => c.classEvent.date === selected || c.shiftEvent.date === selected);

  return (
    <AppShell>
      <PageHeader
        title={<>My <em>calendar</em></>}
        subtitle="All times in Malaysia time (MYT)."
        action={
          <div className={ui.row}>
            <IconButton icon="plus" label="Add a class or shift" onClick={openForm} />
            <IconButton icon="logout" label="Sign out" plain onClick={() => supabaseBrowser().auth.signOut()} />
          </div>
        }
      />

      {remindError && <Alert tone="error">{remindError}</Alert>}
      {remindReady && (
        <MessageReady
          title="Reminder ready"
          intro="Open WhatsApp to remind your boss about the approved day off."
          waUrl={remindReady.waUrl}
          onBack={() => setRemindReady(null)}
        />
      )}
      {!remindReady && (
        <ForgottenShifts
          items={forgotten}
          onRemind={remindBoss}
          onDismiss={notThisJob}
          remindingId={remindingKey}
        />
      )}

      {clashDays.length > 0 && (
        <Alert tone="error" title={`${toSort.length} ${toSort.length === 1 ? "clash" : "clashes"} to sort out`}>
          Tap a day to see it:
          <div className={styles.clashDays}>
            {clashDays.map((d) => (
              <Button key={d} size="sm" variant="ghost" onClick={() => goToDay(d)}>
                {formatMyDate(d).replace(/ \d{4}$/, "")}
              </Button>
            ))}
          </div>
        </Alert>
      )}

      {deleteError && <Alert tone="error">{deleteError}</Alert>}
      {Number(router.query.skipped) > 0 && (
        <Alert tone="info">
          We skipped {Number(router.query.skipped)} shift{Number(router.query.skipped) === 1 ? "" : "s"} already on your
          calendar from your boss.
        </Alert>
      )}

      {showForm && (
        <Card title="Add a class or shift">
          <Segmented<"class" | "shift">
            label="Type"
            value={form.kind === "shift" ? "shift" : "class"}
            onChange={(kind) => setForm({ ...form, kind })}
            options={[
              { value: "class", label: "Class", icon: "book" },
              { value: "shift", label: "Shift", icon: "briefcase" },
            ]}
          />
          <TextInput
            label="Title"
            placeholder={form.kind === "shift" ? "e.g. Shift @ Mid Valley" : "e.g. TXL2063 Data Structures"}
            value={form.title}
            onChange={(e) => setForm({ ...form, title: e.target.value })}
          />
          <DayPicker
            label="Date"
            token={session.access_token}
            value={form.date}
            onChange={(date) => setForm({ ...form, date })}
          />
          <div className={styles.timeRow}>
            <TextInput
              label="Starts"
              type="time"
              value={form.start_time}
              onChange={(e) => setForm({ ...form, start_time: e.target.value })}
            />
            <TextInput
              label="Ends"
              type="time"
              value={form.end_time}
              onChange={(e) => setForm({ ...form, end_time: e.target.value })}
            />
          </div>
          <TextInput
            label="Location"
            hint="Optional"
            value={form.location}
            onChange={(e) => setForm({ ...form, location: e.target.value })}
          />
          {formError && <Alert tone="error">{formError}</Alert>}
          <Button onClick={addEvent} loading={saving}>
            {saving ? "Saving…" : "Save"}
          </Button>
          <Button variant="link" size="sm" block onClick={() => setShowForm(false)}>
            Cancel
          </Button>
        </Card>
      )}

      <MonthCalendar
        month={month}
        onMonthChange={setMonth}
        selected={selected}
        onSelect={selectDay}
        events={events}
        clashDates={clashDates}
        busy={state === "loading"}
      />
      {(month !== monthOf(today) || selected !== today) && (
        <Button variant="link" size="sm" block onClick={() => goToDay(today)}>
          Back to today
        </Button>
      )}

      {state === "error" && (
        <ErrorState message={loadError ?? "Failed to load events"} onRetry={() => setReload((r) => r + 1)} />
      )}
      {state === "loading" && events.length === 0 && <Skeleton height={70} count={2} />}

      {state === "ready" && !events.some((e) => monthOf(e.date) === month) && (
        <EmptyState
          title={`Nothing in ${formatMonth(month)}`}
          body="Import your timetable or roster, or add a class or shift by hand."
          action={
            <div className={ui.row}>
              <Button href="/import" size="sm" icon="upload">
                Import
              </Button>
              <Button variant="ghost" size="sm" icon="plus" onClick={openForm}>
                Add by hand
              </Button>
            </div>
          }
        />
      )}

      {monthOf(selected) === month && (dayEvents.length > 0 || state === "ready") && (
        <section className={styles.day} aria-live="polite">
          <h2 className={styles.dayTitle}>
            {formatDayLong(selected)}
            {selected === today && <span className={styles.todayTag}>Today</span>}
          </h2>
          {dayClashes.map((c) => (
            <Alert key={`${c.classEvent.id}-${c.shiftEvent.id}`} tone="error" title="Clash">
              Your class {c.classEvent.title} ({formatRange(c.classEvent.start_time, c.classEvent.end_time)}) overlaps
              your shift ({formatRange(c.shiftEvent.start_time, c.shiftEvent.end_time)}).
            </Alert>
          ))}
          {dayEvents.length === 0 ? (
            <p className={styles.freeDay}>Free</p>
          ) : (
            <Card tight>
              {dayEvents.map((e) => {
                const clash = dayClashes.find((c) => c.shiftEvent.id === e.id);
                const query = `eventId=${e.id}${clash ? `&clashWith=${clash.classEvent.id}` : ""}&from=${encodeURIComponent(`/calendar?day=${selected}`)}`;
                const canAsk = e.kind === "shift" && e.date >= today && !approvedOff.has(e.id!);
                return (
                  <div key={e.id} className={styles.event}>
                    <EventItem
                      kind={e.kind}
                      title={e.title}
                      start={e.start_time}
                      end={e.end_time}
                      location={e.location}
                      clash={clashedIds.has(e.id!)}
                      meta={
                        <>
                          {e.workplace_shift_id && <span>From your boss</span>}
                          {approvedOff.has(e.id!) && <span>Approved off</span>}
                        </>
                      }
                      trailing={
                        !e.workplace_shift_id && (
                          <IconButton icon="trash" label={`Delete ${e.title}`} plain onClick={() => deleteEvent(e.id!)} />
                        )
                      }
                    />
                    {canAsk && (
                      <div className={styles.actions}>
                        <Button size="sm" variant={clash ? "accent" : "ghost"} href={`/requests/new?${query}`}>
                          Ask for time off
                        </Button>
                        <Button size="sm" variant="ghost" href={`/cover/new?${query}`}>
                          Cover or swap
                        </Button>
                      </div>
                    )}
                  </div>
                );
              })}
            </Card>
          )}
          <Button variant="link" size="sm" block icon="plus" onClick={openForm}>
            Add to this day
          </Button>
        </section>
      )}

      <Button
        variant="ghost"
        icon="download"
        onClick={exportIcs}
      >
        Export to my calendar (.ics)
      </Button>
      {exportError && <Alert tone="error">{exportError}</Alert>}
    </AppShell>
  );
}
