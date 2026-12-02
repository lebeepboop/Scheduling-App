import { useEffect, useState } from "react";
import { useRouter } from "next/router";
import type { Session } from "@supabase/supabase-js";
import { supabaseBrowser } from "@/lib/supabase-browser";
import type { ParsedEvent } from "@/lib/ilmu";

// Review page: the student checks and fixes what ILMU read before saving.
// Each row is editable inline; rows can be deleted; "Save" confirms to /api/parse?save.

interface DraftEvent extends ParsedEvent {
  _keep: boolean;
}

export default function ReviewPage() {
  const router = useRouter();
  const [events, setEvents] = useState<DraftEvent[]>([]);
  const [source, setSource] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  // Multi-staff roster: staff names found in shift titles, and which one the user picked
  const [staffNames, setStaffNames] = useState<string[]>([]);
  const [myName, setMyName] = useState<string | null>(null);
  const [showAllStaff, setShowAllStaff] = useState(false);
  const [session, setSession] = useState<Session | null>(null);

  useEffect(() => {
    supabaseBrowser().auth.getSession().then(({ data }) => setSession(data.session));
    const raw = sessionStorage.getItem("pendingEvents");
    if (raw) {
      const parsed = JSON.parse(raw);
      const withKeep = parsed.events.map((e: ParsedEvent) => ({ ...e, _keep: true }));
      setEvents(withKeep);
      setSource(parsed.source ?? "");

      // Detect a multi-staff roster: titles like "CARMEN — Shift ..." carry a name prefix.
      const names = new Set<string>();
      for (const e of withKeep) {
        if (e.kind === "shift") {
          const m = e.title.match(/^([A-Z][A-Za-z]+)\s+—/);
          if (m) names.add(m[1]);
        }
      }
      const unique = [...names].sort();
      if (unique.length > 1) {
        setStaffNames(unique);
        // Pre-select the name remembered from a previous upload, if any
        const remembered = localStorage.getItem("myStaffName");
        if (remembered && unique.includes(remembered)) {
          setMyName(remembered);
          setShowAllStaff(false);
          setEvents(
            withKeep.map((e: DraftEvent) => ({
              ...e,
              _keep: e.title.startsWith(remembered + " —"),
            })),
          );
        }
      }
    }
    setLoaded(true);
  }, []);

  function pickMyName(name: string) {
    setMyName(name);
    localStorage.setItem("myStaffName", name);
    // Show only that person's shifts — hide everyone else's entirely
    setShowAllStaff(false);
  }

  const visibleEvents = myName && !showAllStaff
    ? events.filter((e) => e.title.startsWith(myName + " —") || e.kind === "class")
    : events;

  function update(i: number, field: keyof DraftEvent, value: string | boolean) {
    setEvents((prev) => prev.map((e, idx) => (idx === i ? { ...e, [field]: value } : e)));
  }

  async function save() {
    const kept = events.filter((e) => e._keep);
    if (kept.length === 0) {
      setError("Nothing selected to save");
      return;
    }
    // Fetch a fresh session so an expired token refreshes before the call.
    const { data: sessionData } = await supabaseBrowser().auth.getSession();
    const freshSession = sessionData.session;
    if (!freshSession) {
      router.push("/calendar?next=/review");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/parse", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          Authorization: `Bearer ${freshSession.access_token}`,
        },
        body: JSON.stringify({
          text: source,
          save: true,
          events: kept.map(({ _keep, ...e }) => e),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Save failed");
      sessionStorage.removeItem("pendingEvents");
      router.push("/calendar");
    } catch (e: any) {
      setError(e.message);
      setBusy(false);
    }
  }

  if (!loaded) return null;

  if (events.length === 0) {
    return (
      <div className="container">
        <h1>Review schedule</h1>
        <p className="subtitle">
          Nothing was parsed yet — go back and upload your timetable or roster first.
        </p>
        <button className="btn" onClick={() => router.push("/")}>
          Back to upload
        </button>
      </div>
    );
  }

  return (
    <div className="container">
      <h1>Review schedule</h1>
      <p className="subtitle">
        ILMU read {events.length} event{events.length > 1 ? "s" : ""}. Fix anything wrong, untick
        what to skip, then save.
      </p>

      {staffNames.length > 1 && (
        <div className="card">
          <strong>This roster has {staffNames.length} staff. Which one are you?</strong>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 10 }}>
            {staffNames.map((name) => (
              <button
                key={name}
                className={`tab ${myName === name ? "active" : ""}`}
                style={{ flex: "0 0 auto", padding: "8px 16px" }}
                onClick={() => pickMyName(name)}
              >
                {name}
              </button>
            ))}
          </div>
          {myName && (
            <p style={{ fontSize: "0.85rem", margin: "10px 0 0" }}>
              Showing only {myName}&apos;s shifts.{" "}
              <button
                style={{ background: "none", border: "none", color: "#1a5cff", cursor: "pointer", padding: 0 }}
                onClick={() => setShowAllStaff(true)}
              >
                Show everyone
              </button>
            </p>
          )}
        </div>
      )}

      <div className="card">
        {visibleEvents.map((e) => {
          const i = events.indexOf(e);
          return (
            <div className="event-row" key={i}>
              <label style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <input
                  type="checkbox"
                  checked={e._keep}
                  onChange={(ev) => update(i, "_keep", ev.target.checked)}
                />
                <span className={`badge ${e.kind === "shift" ? "shift" : ""}`}>{e.kind}</span>
                <span>{e.title}</span>
              </label>
              <span style={{ color: "#555", fontSize: "0.9rem" }}>
                {e.date} {e.start_time}–{e.end_time}
                {e.location ? ` · ${e.location}` : ""}
              </span>
            </div>
          );
        })}
      </div>

      <details className="card">
        <summary style={{ cursor: "pointer", fontWeight: 600 }}>
          Edit fields (if ILMU misread something)
        </summary>
        {visibleEvents.map((e) => {
          const i = events.indexOf(e);
          return (
            <div key={i} style={{ borderBottom: "1px solid #eee", padding: "12px 0" }}>
            <input
              style={{ width: "100%", marginBottom: 6, padding: 8, borderRadius: 6, border: "1px solid #ddd" }}
              value={e.title}
              onChange={(ev) => update(i, "title", ev.target.value)}
              placeholder="Title"
            />
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              <input
                type="date"
                value={e.date}
                onChange={(ev) => update(i, "date", ev.target.value)}
                style={{ padding: 8, borderRadius: 6, border: "1px solid #ddd" }}
              />
              <input
                type="time"
                value={e.start_time}
                onChange={(ev) => update(i, "start_time", ev.target.value)}
                style={{ padding: 8, borderRadius: 6, border: "1px solid #ddd" }}
              />
              <input
                type="time"
                value={e.end_time}
                onChange={(ev) => update(i, "end_time", ev.target.value)}
                style={{ padding: 8, borderRadius: 6, border: "1px solid #ddd" }}
              />
              <input
                value={e.location ?? ""}
                onChange={(ev) => update(i, "location", ev.target.value)}
                placeholder="Location"
                style={{ flex: 1, minWidth: 120, padding: 8, borderRadius: 6, border: "1px solid #ddd" }}
              />
            </div>
          </div>
          );
        })}
      </details>

      {error && <div className="error">{error}</div>}

      {!session && (
        <div className="card" style={{ marginBottom: 16 }}>
          <strong>Sign in first.</strong>{" "}
          <span style={{ color: "#555" }}>
            Your events are saved to your account, so you need to be signed in before saving.
          </span>
          <div style={{ marginTop: 12 }}>
            <button className="btn" onClick={() => router.push("/calendar?next=/review")}>
              Go to sign in
            </button>
          </div>
        </div>
      )}

      <button className="btn" onClick={save} disabled={busy}>
        {busy ? "Saving…" : `Save ${events.filter((e) => e._keep).length} events to my calendar`}
      </button>
    </div>
  );
}