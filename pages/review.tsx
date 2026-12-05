import { useEffect, useState } from "react";
import { useRouter } from "next/router";
import type { Session } from "@supabase/supabase-js";
import { supabaseBrowser } from "@/lib/supabase-browser";
import type { ParsedEvent } from "@/lib/ilmu";
import { Alert, AppShell, Button, Card, EmptyState, EventItem, PageHeader, TextInput } from "@/components/ui";
import styles from "./review.module.css";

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
      <AppShell>
        <PageHeader title={<>Review <em>schedule</em></>} />
        <EmptyState
          icon="upload"
          title="Nothing to review yet"
          body="Upload your timetable or roster first. ILMU will read it and bring you back here."
          action={
            <Button href="/import" size="sm" icon="upload">
              Go to import
            </Button>
          }
        />
      </AppShell>
    );
  }

  const keptCount = events.filter((e) => e._keep).length;

  return (
    <AppShell>
      <PageHeader
        back="/import"
        title={<>Review <em>schedule</em></>}
        subtitle={`ILMU read ${events.length} event${events.length > 1 ? "s" : ""}. Untick what to skip and fix anything wrong, then save.`}
      />

      {staffNames.length > 1 && (
        <Card title={`This roster has ${staffNames.length} staff. Which one are you?`}>
          <div className={styles.chips}>
            {staffNames.map((name) => (
              <button
                key={name}
                type="button"
                className={`${styles.chip} ${myName === name ? styles.chipActive : ""}`}
                aria-pressed={myName === name}
                onClick={() => pickMyName(name)}
              >
                {name}
              </button>
            ))}
          </div>
          {myName && (
            <p className={styles.note}>
              Showing only {myName}&apos;s shifts.{" "}
              <Button variant="link" size="sm" onClick={() => setShowAllStaff(true)}>
                Show everyone
              </Button>
            </p>
          )}
        </Card>
      )}

      <Card tight>
        {visibleEvents.map((e) => {
          const i = events.indexOf(e);
          return (
            <EventItem
              key={i}
              kind={e.kind}
              title={e.title}
              start={e.start_time}
              end={e.end_time}
              location={e.location}
              meta={<span>{e.date}</span>}
              trailing={
                <input
                  type="checkbox"
                  checked={e._keep}
                  onChange={(ev) => update(i, "_keep", ev.target.checked)}
                  aria-label={`Keep ${e.title}`}
                />
              }
            />
          );
        })}
      </Card>

      <details className={styles.details}>
        <summary>Edit details (if ILMU misread something)</summary>
        {visibleEvents.map((e) => {
          const i = events.indexOf(e);
          return (
            <div key={i} className={styles.editBlock}>
              <TextInput
                label="Title"
                value={e.title}
                onChange={(ev) => update(i, "title", ev.target.value)}
              />
              <div className={styles.editGrid}>
                <TextInput
                  label="Date"
                  type="date"
                  value={e.date}
                  onChange={(ev) => update(i, "date", ev.target.value)}
                />
                <TextInput
                  label="Location"
                  value={e.location ?? ""}
                  onChange={(ev) => update(i, "location", ev.target.value)}
                />
                <TextInput
                  label="Starts"
                  type="time"
                  value={e.start_time}
                  onChange={(ev) => update(i, "start_time", ev.target.value)}
                />
                <TextInput
                  label="Ends"
                  type="time"
                  value={e.end_time}
                  onChange={(ev) => update(i, "end_time", ev.target.value)}
                />
              </div>
            </div>
          );
        })}
      </details>

      {error && <Alert tone="error">{error}</Alert>}

      {!session && (
        <Alert
          tone="info"
          title="Sign in first"
          action={
            <Button size="sm" variant="ghost" href="/calendar?next=/review">
              Go to sign in
            </Button>
          }
        >
          Your events are saved to your account, so you need to sign in before saving.
        </Alert>
      )}

      <Button icon="check" onClick={save} loading={busy} disabled={keptCount === 0}>
        {busy ? "Saving…" : `Save ${keptCount} event${keptCount === 1 ? "" : "s"} to my calendar`}
      </Button>
    </AppShell>
  );
}
