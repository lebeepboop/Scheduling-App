import { useEffect, useState } from "react";
import { useRouter } from "next/router";
import type { Session } from "@supabase/supabase-js";
import { supabaseBrowser } from "@/lib/supabase-browser";
import type { ParsedEvent } from "@/lib/ilmu";
import { applyStaffTicks, visibleStaffEvents, staffNameOfShift } from "@/lib/staff-ticks";
import { gapsLabel, moveToWeek } from "@/lib/event-gaps";
import { WeekQuestion } from "@/components/WeekQuestion";
import { coworkerShiftsToSave } from "@/lib/cover";
import { expandRepeats, parseRepeatWeeks, DEFAULT_REPEAT_WEEKS, MAX_REPEAT_WEEKS } from "@/lib/expand-repeats";
import { Alert, AppShell, Button, Card, EmptyState, EventItem, PageHeader, TextInput } from "@/components/ui";
import styles from "./review.module.css";

// Review page: the student checks and fixes what ILMU read before saving.
// Each row is editable inline; rows can be deleted; "Save" confirms to /api/parse?save.

interface DraftEvent extends ParsedEvent {
  _keep: boolean;
  // Owner resolved ONCE from ILMU's original title, so editing a title later
  // never changes ownership, ticks or visibility. Never sent to /api/parse.
  _staff: string | null;
  // ILMU left something blank. Set once, so the form stays put while typing.
  _gaps: boolean;
}

const weekdayName = (iso: string) =>
  new Intl.DateTimeFormat("en-MY", { weekday: "long", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));

const noWeekYet = (e: ParsedEvent) => e.kind === "shift" && e.weekday_only === true;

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
  // Monday of the week a roster without dates is for; "" until picked.
  const [rosterWeek, setRosterWeek] = useState("");
  // Weekly timetable: whole weeks 1..MAX_REPEAT_WEEKS, counting the first week.
  const [weeksInput, setWeeksInput] = useState(String(DEFAULT_REPEAT_WEEKS));

  useEffect(() => {
    supabaseBrowser().auth.getSession().then(({ data }) => setSession(data.session));
    const raw = sessionStorage.getItem("pendingEvents");
    if (raw) {
      const parsed = JSON.parse(raw);
      const drafts: DraftEvent[] = parsed.events.map(
        (e: ParsedEvent) => ({
          ...e,
          _keep: true,
          repeats_weekly: e.kind === "class" && e.repeats_weekly === true,
          _staff: e.kind === "shift" ? staffNameOfShift(e.title) : null,
          _gaps: gapsLabel(e) !== null,
        }),
      );
      setSource(parsed.source ?? "");

      // Multi-staff roster: ALL shifts start unticked until a name is picked;
      // classes stay ticked. A remembered name goes through the same logic.
      const remembered = localStorage.getItem("myStaffName");
      const result = applyStaffTicks(drafts, remembered);
      setEvents(result.events);
      setStaffNames(result.staffNames);
      if (result.staffNames.length > 0 && remembered && result.staffNames.includes(remembered)) {
        setMyName(remembered);
        setShowAllStaff(false);
      } else if (result.staffNames.length > 0) {
        localStorage.removeItem("myStaffName");
      }
    }
    setLoaded(true);
  }, []);

  function pickMyName(name: string) {
    setMyName(name);
    localStorage.setItem("myStaffName", name);
    // Show only that person's shifts — hide everyone else's entirely
    setShowAllStaff(false);
    // Tick only that person's shifts; classes are never changed
    const result = applyStaffTicks(events, name);
    setEvents(result.events);
  }

  const visibleEvents = visibleStaffEvents(events, staffNames, myName, showAllStaff);

  function update(i: number, field: keyof DraftEvent, value: string | boolean) {
    setEvents((prev) => prev.map((e, idx) => (idx === i ? { ...e, [field]: value } : e)));
  }

  function pickWeek(monday: string) {
    setRosterWeek(monday);
    setError(null);
    setEvents((prev) => prev.map((e) => (noWeekYet(e) ? { ...e, date: moveToWeek(e.date, monday) } : e)));
  }

  const askWeek = visibleEvents.some(noWeekYet);
  const toFill = visibleEvents.filter((e) => e._gaps && e._keep);

  // How many events will actually be saved after weekly expansion.
  const kept = events.filter((e) => e._keep);
  const hasRepeating = kept.some((e) => e.kind === "class" && e.repeats_weekly === true);
  const parsedWeeks = hasRepeating ? parseRepeatWeeks(weeksInput) : null;
  const weeksValid = !hasRepeating || parsedWeeks !== null;
  const saveCount = expandRepeats(kept, parsedWeeks ?? DEFAULT_REPEAT_WEEKS).length;

  async function save() {
    const keptNow = events.filter((e) => e._keep);
    if (keptNow.length === 0) {
      setError("Nothing selected to save");
      return;
    }
    if (!rosterWeek && keptNow.some(noWeekYet)) {
      setError("Choose which week this roster is for.");
      return;
    }
    const incomplete = keptNow.find((e) => !e.title.trim() || gapsLabel(e));
    if (incomplete) {
      setError(`${incomplete.title.trim() || "An event"}: ${gapsLabel(incomplete) ?? "Needs a title"}. Fill it in, or untick it to skip it.`);
      return;
    }
    const repeats = keptNow.some((e) => e.kind === "class" && e.repeats_weekly === true);
    const weeks = parseRepeatWeeks(weeksInput);
    if (repeats && weeks === null) {
      setError(`Number of weeks must be a whole number from 1 to ${MAX_REPEAT_WEEKS}`);
      return;
    }
    const expanded = expandRepeats(keptNow, weeks ?? DEFAULT_REPEAT_WEEKS);
    if (expanded.length === 0) {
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
          events: expanded,
          // Other staff's shifts from a multi-staff roster, saved only to
          // suggest who can cover. _keep/_staff never leave the client.
          ...(myName && staffNames.length > 0
            ? { coworkers: coworkerShiftsToSave(events, myName) }
            : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Save failed");
      sessionStorage.removeItem("pendingEvents");
      router.push(data.skipped > 0 ? `/calendar?skipped=${data.skipped}` : "/calendar");
    } catch (e: any) {
      setError(e.message);
      setBusy(false);
    }
  }

  if (!loaded) return null;

  if (events.length === 0) {
    return (
      <AppShell>
        <PageHeader back="/import" title={<>Review <em>schedule</em></>} />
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

  const keptCount = saveCount;
  const weeksInvalid = hasRepeating && !weeksValid;

  // The date (unless its week isn't picked yet) and what is still missing.
  const when = (e: DraftEvent) => {
    const gaps = gapsLabel(e);
    const date = noWeekYet(e) && !rosterWeek && e.date ? weekdayName(e.date) : e.date;
    return (
      <>
        {date}
        {gaps && <strong style={{ color: "var(--warn)", marginLeft: date ? 8 : 0 }}>{gaps}</strong>}
      </>
    );
  };

  const editFields = (e: DraftEvent) => {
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
            onChange={(ev) => {
              update(i, "date", ev.target.value);
              // An exact date was picked, so the week question no longer applies to it.
              update(i, "weekday_only", false);
            }}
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
  };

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
          {myName && (
            <p className={styles.note}>
              We also save coworkers&apos; names and shift times, only to suggest who can cover.
            </p>
          )}
        </Card>
      )}

      {askWeek && <WeekQuestion value={rosterWeek} onPick={pickWeek} />}

      {toFill.length > 0 && (
        <Card title="Fill in what's missing">
          <p className={styles.note} style={{ margin: 0 }}>
            ILMU couldn&apos;t find these, so it left them blank. Untick an event below to skip it.
          </p>
          {toFill.map((e) => editFields(e))}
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
              meta={
                e.kind === "class" ? (
                  <span>
                    {when(e)}
                    <label style={{ display: "inline-flex", alignItems: "center", gap: 4, marginLeft: 8, cursor: "pointer" }}>
                      <input
                        type="checkbox"
                        checked={e.repeats_weekly === true}
                        onChange={(ev) => update(i, "repeats_weekly", ev.target.checked)}
                        aria-label={`Repeats weekly: ${e.title}`}
                      />
                      Repeats weekly
                    </label>
                  </span>
                ) : (
                  <span>{when(e)}</span>
                )
              }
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
        {visibleEvents.filter((e) => !toFill.includes(e)).map((e) => editFields(e))}
      </details>

      {error && <Alert tone="error">{error}</Alert>}
      {weeksInvalid && (
        <Alert tone="error">Number of weeks must be a whole number from 1 to {MAX_REPEAT_WEEKS}</Alert>
      )}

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

      {hasRepeating && (
        <Card>
          <TextInput
            label="Number of weeks"
            hint="How many weeks this weekly timetable runs, counting the first week (1–20)."
            type="number"
            inputMode="numeric"
            min={1}
            max={MAX_REPEAT_WEEKS}
            step={1}
            value={weeksInput}
            error={weeksInvalid ? "Must be a whole number from 1 to 20" : null}
            onChange={(e) => setWeeksInput(e.target.value)}
          />
        </Card>
      )}

      <Button
        icon="check"
        onClick={save}
        loading={busy}
        disabled={keptCount === 0 || weeksInvalid}
      >
        {busy ? "Saving…" : `Save ${keptCount} event${keptCount === 1 ? "" : "s"} to my calendar`}
      </Button>
    </AppShell>
  );
}
