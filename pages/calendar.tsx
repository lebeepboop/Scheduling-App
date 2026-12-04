import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/router";
import type { Session } from "@supabase/supabase-js";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { findClashes, type Clash } from "@/lib/clash";
import { eventInputSchema } from "@/lib/event-schema";
import {
  addDaysIso,
  formatRange,
  formatWeekLabel,
  mytWeekStartIso,
  MYT_LABEL,
  weekDays,
} from "@/lib/dates";
import type { Event } from "@/lib/types";
import styles from "./calendar.module.css";

type LoadState = "loading" | "ready" | "error";

export default function CalendarPage() {
  const router = useRouter();
  const [session, setSession] = useState<Session | null>(null);
  const [authBusy, setAuthBusy] = useState(true);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [authError, setAuthError] = useState<string | null>(null);

  const [weekOffset, setWeekOffset] = useState(0);
  const [state, setState] = useState<LoadState>("loading");
  const [loadError, setLoadError] = useState<string | null>(null);
  const [events, setEvents] = useState<Event[]>([]);
  const [reload, setReload] = useState(0);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({ kind: "class", title: "", date: "", start_time: "", end_time: "", location: "" });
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

  // Redirect back to ?next= after sign-in, but only to a local path.
  useEffect(() => {
    if (!session) return;
    const next = router.query.next;
    if (typeof next === "string" && next.startsWith("/") && !next.startsWith("//")) {
      router.replace(next);
    }
  }, [session, router]);

  const weekStartIso = useMemo(
    () => addDaysIso(mytWeekStartIso(), weekOffset * 7),
    [weekOffset],
  );
  const days = useMemo(() => weekDays(weekStartIso), [weekStartIso]);
  const from = days[0].iso;
  const to = days[6].iso;

  useEffect(() => {
    if (!session) return;
    let cancelled = false;
    setState("loading");
    setLoadError(null);
    fetch(`/api/events?from=${from}&to=${to}`, {
      headers: { Authorization: `Bearer ${session.access_token}` },
    })
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? "Failed to load events");
        if (!cancelled) {
          setEvents(data.events);
          setState("ready");
        }
      })
      .catch((e) => {
        if (!cancelled) {
          setLoadError(e.message);
          setState("error");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [session, from, to, reload]);

  const clashes = useMemo<Clash[]>(() => findClashes(events), [events]);
  const clashedIds = useMemo(() => {
    const ids = new Set<string>();
    for (const c of clashes) {
      if (c.classEvent.id) ids.add(c.classEvent.id);
      if (c.shiftEvent.id) ids.add(c.shiftEvent.id);
    }
    return ids;
  }, [clashes]);

  async function signIn(signUp: boolean) {
    setAuthError(null);
    setAuthBusy(true);
    const sb = supabaseBrowser();
    const { error } = signUp
      ? await sb.auth.signUp({ email, password })
      : await sb.auth.signInWithPassword({ email, password });
    if (error) {
      setAuthError(error.message);
    } else if (signUp) {
      const { data } = await sb.auth.getSession();
      if (!data.session) {
        setAuthError("Check your email to confirm your account");
      }
    }
    setAuthBusy(false);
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
      setForm({ kind: "class", title: "", date: "", start_time: "", end_time: "", location: "" });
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
    } catch (e: any) {
      setDeleteError(e.message ?? "Delete failed");
    }
  }

  if (authBusy) return <div className="container"><p>Loading…</p></div>;

  if (!session) {
    return (
      <div className="container">
        <h1>My calendar</h1>
        <p className="subtitle">Sign in to see your classes and shifts.</p>
        <div className="card">
          <input
            type="email"
            placeholder="you@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            style={{ width: "100%", marginBottom: 8, padding: 10, borderRadius: 8, border: "1px solid #e2e2e6" }}
          />
          <input
            type="password"
            placeholder="Password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            style={{ width: "100%", marginBottom: 8, padding: 10, borderRadius: 8, border: "1px solid #e2e2e6" }}
          />
          {authError && <div className="error">{authError}</div>}
          <button className="btn" onClick={() => signIn(false)} disabled={authBusy}>Sign in</button>
          <button
            className={styles.linkBtn}
            onClick={() => signIn(true)}
            disabled={authBusy}
          >
            New here? Create an account
          </button>
        </div>
      </div>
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

  return (
    <div className="container">
      <div className={styles.headerRow}>
        <h1>My calendar</h1>
        <button
          className={styles.linkBtn}
          onClick={() => supabaseBrowser().auth.signOut()}
        >
          Sign out
        </button>
      </div>
      <p className="subtitle">
        All times in {MYT_LABEL}.{" "}
        <Link href="/requests">My requests</Link>
      </p>

      {clashes.length > 0 && (
        <div className={styles.clashBanner} role="alert">
          {clashes.map((c, i) => (
            <div key={i} className={styles.clashRow}>
              <p>
                <strong>Clash on {days.find((d) => d.iso === c.classEvent.date)?.dayName}:</strong>{" "}
                your class {formatRange(c.classEvent.start_time, c.classEvent.end_time)} overlaps your
                shift {formatRange(c.shiftEvent.start_time, c.shiftEvent.end_time)}.
              </p>
              {c.shiftEvent.id && c.classEvent.id && (
                <Link
                  href={`/requests/new?eventId=${c.shiftEvent.id}&clashWith=${c.classEvent.id}`}
                  className={styles.clashBtn}
                >
                  Ask boss to change my shift
                </Link>
              )}
            </div>
          ))}
        </div>
      )}

      <div className={styles.weekNav}>
        <button onClick={() => setWeekOffset((w) => w - 1)} aria-label="Previous week">‹ Prev</button>
        <strong>{formatWeekLabel(weekStartIso)}</strong>
        <button onClick={() => setWeekOffset((w) => w + 1)} aria-label="Next week">Next ›</button>
      </div>

      {deleteError && <div className="error">{deleteError}</div>}

      {state === "loading" && <div className="card">Loading events…</div>}
      {state === "error" && (
        <div className="card">
          <div className="error">{loadError}</div>
          <button className="btn" onClick={() => setReload((r) => r + 1)}>Try again</button>
        </div>
      )}

      {state === "ready" && events.length === 0 && (
        <div className="card" style={{ textAlign: "center", color: "#555" }}>
          No classes or shifts this week. Add one below or upload a timetable from the home page.
        </div>
      )}

      {state === "ready" && events.length > 0 && (
        <div className="card">
          {days.map((d) => {
            const dayEvents = events
              .filter((e) => e.date === d.iso)
              .sort((a, b) => a.start_time.localeCompare(b.start_time));
            return (
              <div key={d.iso} className={styles.dayRow}>
                <h3 className={styles.dayName}>{d.dayName}</h3>
                {dayEvents.length === 0 ? (
                  <p className={styles.noEvents}>—</p>
                ) : (
                  dayEvents.map((e) => (
                    <div
                      key={e.id}
                      className={`${styles.eventItem} ${clashedIds.has(e.id!) ? styles.clashing : ""}`}
                    >
                      <span className={`badge ${e.kind === "shift" ? "shift" : ""}`}>
                        {e.kind === "class" ? "Class" : "Shift"}
                      </span>
                      <div className={styles.eventMain}>
                        <span>{e.title}</span>
                        <span className={styles.eventTime}>
                          {formatRange(e.start_time, e.end_time)}
                          {e.location ? ` · ${e.location}` : ""}
                        </span>
                      </div>
                      <button
                        className={styles.deleteBtn}
                        onClick={() => deleteEvent(e.id!)}
                        aria-label={`Delete ${e.title}`}
                      >
                        ✕
                      </button>
                    </div>
                  ))
                )}
              </div>
            );
          })}
        </div>
      )}

      {!showForm && (
        <button className="btn" onClick={() => setShowForm(true)}>
          + Add
        </button>
      )}

      {showForm && (
        <div className="card">
          <h3>Add event manually</h3>
          <div className={styles.formGrid}>
            <select
              value={form.kind}
              onChange={(e) => setForm({ ...form, kind: e.target.value })}
              className={styles.select}
            >
              <option value="class">Class</option>
              <option value="shift">Shift</option>
            </select>
            <input
              placeholder="Title (e.g. TXL2063 Data Structures)"
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              className={styles.input}
            />
            <input
              type="date"
              value={form.date}
              onChange={(e) => setForm({ ...form, date: e.target.value })}
              className={styles.input}
            />
            <div className={styles.timeRow}>
              <input
                type="time"
                value={form.start_time}
                onChange={(e) => setForm({ ...form, start_time: e.target.value })}
                className={styles.input}
              />
              <span>to</span>
              <input
                type="time"
                value={form.end_time}
                onChange={(e) => setForm({ ...form, end_time: e.target.value })}
                className={styles.input}
              />
            </div>
            <input
              placeholder="Location (optional)"
              value={form.location}
              onChange={(e) => setForm({ ...form, location: e.target.value })}
              className={styles.input}
            />
          </div>
          {formError && <div className="error">{formError}</div>}
          <div className={styles.formActions}>
            <button className="btn" onClick={addEvent} disabled={saving}>
              {saving ? "Saving…" : "Save event"}
            </button>
            <button className={styles.linkBtn} onClick={() => setShowForm(false)}>
              Cancel
            </button>
          </div>
        </div>
      )}

      <a className={styles.exportBtn} href="/api/events/export" onClick={(e) => { e.preventDefault(); exportIcs(); }}>
        Export to my calendar (.ics)
      </a>
      {exportError && <div className="error">{exportError}</div>}
    </div>
  );
}
