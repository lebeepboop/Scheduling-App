import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/router";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { APP_NAME } from "@/lib/app-name";
import { formatMyDate } from "@/lib/boss-side";
import { addDaysIso, formatRange, formatTime12h, formatWeekLabel, mytWeekStartIso } from "@/lib/dates";
import { rosterDayOptions } from "@/lib/roster-days";
import { gapsLabel, moveToWeek } from "@/lib/event-gaps";
import { staffNameOfShift } from "@/lib/staff-ticks";
import { normalizeStaffName } from "@/lib/staff-name";
import { matchMember, shiftKey, type RosterMember, type RosterWarning } from "@/lib/workplace-roster";
import type { ParsedEvent } from "@/lib/ilmu";
import { BossShell } from "@/components/BossShell";
import { WeekQuestion } from "@/components/WeekQuestion";
import { ScheduleReader } from "@/components/ScheduleReader";
import {
  Alert,
  Button,
  Card,
  EmptyState,
  ErrorState,
  IconButton,
  PageHeader,
  Select,
  Skeleton,
  TextInput,
  ui,
} from "@/components/ui";
import styles from "../review.module.css";

// Boss roster: see the published week, or upload / edit a roster, check it
// for approved days off and class clashes, and publish it to the students'
// calendars. All checks run on the server (/api/boss/roster).

const SIGN_IN = `/calendar?next=${encodeURIComponent("/boss/roster")}`;

interface PublishedShift {
  id: string;
  member_id: string | null;
  staff_name: string;
  date: string;
  start_time: string;
  end_time: string;
  location: string | null;
}

interface Row {
  id: number;
  staff_name: string;
  date: string;
  start_time: string;
  end_time: string;
  location: string;
  /** Where it sits in the list. Updated when editing ends, so a shift doesn't jump while the boss is typing. */
  slot: string;
  /** The roster said "Mon" without a date, so this day moves with the week the boss picks. */
  weekdayOnly?: boolean;
}

type View = "week" | "upload" | "edit" | "done";

let nextRowId = 1;

class SignedOutError extends Error {}

// A fresh session every time, so a page left open for long still works.
async function api(path: string, body?: object): Promise<{ status: number; data: any }> {
  const { data } = await supabaseBrowser().auth.getSession();
  if (!data.session) throw new SignedOutError("Please sign in again");
  const res = await fetch(path, {
    method: body ? "POST" : "GET",
    headers: {
      Authorization: `Bearer ${data.session.access_token}`,
      ...(body ? { "content-type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok && res.status !== 409) throw new Error(json.error ?? "Something went wrong. Please try again.");
  return { status: res.status, data: json };
}

const mondayOf = (date: string) => addDaysIso(date, -((new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7));

const slotOf = (s: { date: string; start_time: string }) => `${s.date} ${s.start_time}`;

function byDay<T>(shifts: T[], slot: (s: T) => string): [string, T[]][] {
  const days = new Map<string, T[]>();
  for (const s of [...shifts].sort((a, b) => slot(a).localeCompare(slot(b)))) {
    const day = slot(s).split(" ")[0];
    days.set(day, [...(days.get(day) ?? []), s]);
  }
  return [...days.entries()];
}

/** The dates written on the roster, or the whole week when it only has weekdays. */
function rangeOf(rows: Row[], monday: string): { start: string; end: string } {
  const dates = rows.filter((r) => r.date && !r.weekdayOnly).map((r) => r.date);
  if (dates.length === 0 || rows.some((r) => r.weekdayOnly)) dates.push(monday, addDaysIso(monday, 6));
  dates.sort();
  return { start: dates[0], end: dates[dates.length - 1] };
}

export default function BossRosterPage() {
  const router = useRouter();
  const [view, setView] = useState<View>("week");
  const [workplace, setWorkplace] = useState<{ id: string; name: string; join_url: string } | null>(null);
  const [members, setMembers] = useState<RosterMember[]>([]);
  const [published, setPublished] = useState<PublishedShift[]>([]);
  const [weekStart, setWeekStart] = useState(mytWeekStartIso);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [loadError, setLoadError] = useState("");

  const [rows, setRows] = useState<Row[]>([]);
  const [range, setRange] = useState({ start: "", end: "" });
  // Roster name -> member the boss picked ("" = nobody). Exact matches need no entry.
  const [links, setLinks] = useState<Record<string, string>>({});
  // For a roster without dates: the Monday the boss picked, "" = not picked yet. null = the roster has dates.
  const [rosterWeek, setRosterWeek] = useState<string | null>(null);
  const [openRow, setOpenRow] = useState<number | null>(null);
  // null = not checked since the last change
  const [warnings, setWarnings] = useState<RosterWarning[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copy, setCopy] = useState<"idle" | "copied" | "failed">("idle");

  const load = useCallback(async () => {
    setState("loading");
    try {
      const { data } = await api("/api/workplaces");
      setWorkplace(data.workplace);
      if (data.workplace) {
        const roster = await api(
          `/api/boss/roster?workplace_id=${data.workplace.id}&from=${weekStart}&to=${addDaysIso(weekStart, 6)}`,
        );
        setMembers(roster.data.members);
        setPublished(roster.data.shifts);
      }
      setState("ready");
    } catch (e: any) {
      if (e instanceof SignedOutError) {
        router.replace(SIGN_IN);
        return;
      }
      setLoadError(e.message);
      setState("error");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [weekStart]);

  // Opened from a request: start on that week instead of this one.
  const openedWeek = useRef(false);
  useEffect(() => {
    if (!router.isReady) return;
    const day = router.query.week;
    if (!openedWeek.current) {
      openedWeek.current = true;
      if (typeof day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(day) && !Number.isNaN(Date.parse(day)) && mondayOf(day) !== weekStart) {
        setWeekStart(mondayOf(day)); // loads when the week changes
        return;
      }
    }
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load, router.isReady]);

  const memberFor = useCallback(
    (name: string): string | null => {
      const picked = links[normalizeStaffName(name)];
      return picked !== undefined ? picked || null : matchMember(name, members);
    },
    [links, members],
  );

  // Names with no exact match: the boss says who they are, once per name.
  const unmatched = useMemo(() => {
    const names = new Map<string, string>();
    for (const r of rows) {
      const key = normalizeStaffName(r.staff_name);
      if (key && !matchMember(r.staff_name, members)) names.set(key, r.staff_name.trim());
    }
    return [...names.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [rows, members]);

  function openEditor(newRows: Row[], start: string, end: string, newLinks: Record<string, string> = {}) {
    setRows(newRows);
    setRange({ start, end });
    setLinks(newLinks);
    setRosterWeek(null);
    setOpenRow(null);
    setWarnings(null);
    setError(null);
    setView("edit");
  }

  function fromIlmu(events: ParsedEvent[]) {
    const shifts = events.filter((e) => e.kind === "shift");
    if (shifts.length === 0) {
      setError("We couldn't find any work shifts in this. Try a clearer photo, or add the shifts by hand.");
      return;
    }
    // Days without dates are put in this week until the boss says which week it is.
    const thisWeek = mytWeekStartIso();
    const newRows = shifts.map((s) => {
      const date = s.weekday_only ? moveToWeek(s.date, thisWeek) : s.date;
      return {
        id: nextRowId++,
        staff_name: staffNameOfShift(s.title) ?? "",
        date,
        start_time: s.start_time,
        end_time: s.end_time,
        location: s.location ?? "",
        slot: slotOf({ ...s, date }),
        weekdayOnly: s.weekday_only === true,
      };
    });
    const { start, end } = rangeOf(newRows, thisWeek);
    openEditor(newRows, start, end);
    if (newRows.some((r) => r.weekdayOnly) || newRows.every((r) => !r.date)) setRosterWeek("");
  }

  function pickWeek(monday: string) {
    const moved = rows.map((r) => {
      const date = r.weekdayOnly ? moveToWeek(r.date, monday) : r.date;
      return { ...r, date, slot: slotOf({ ...r, date }) };
    });
    setRosterWeek(monday);
    setRows(moved);
    setRange(rangeOf(moved, monday));
    changed();
  }

  function editWeek() {
    const newLinks: Record<string, string> = {};
    for (const s of published) {
      if (s.member_id && matchMember(s.staff_name, members) !== s.member_id) {
        newLinks[normalizeStaffName(s.staff_name)] = s.member_id;
      }
    }
    openEditor(
      published.map((s) => ({
        id: nextRowId++,
        staff_name: s.staff_name,
        date: s.date,
        start_time: s.start_time,
        end_time: s.end_time,
        location: s.location ?? "",
        slot: slotOf(s),
      })),
      weekStart,
      addDaysIso(weekStart, 6),
      newLinks,
    );
  }

  // Any change means the last check no longer counts.
  function changed() {
    setWarnings(null);
    setError(null);
  }

  function toggleRow(id: number | null) {
    setRows((prev) => prev.map((r) => ({ ...r, slot: slotOf(r) })));
    setOpenRow(id);
  }

  function update(id: number, field: keyof Omit<Row, "id" | "slot" | "weekdayOnly">, value: string) {
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, [field]: value } : r)));
    changed();
  }

  function addRow() {
    const id = nextRowId++;
    setRows((prev) => [
      ...prev,
      { id, staff_name: "", date: range.start, start_time: "", end_time: "", location: "", slot: `${range.start} ` },
    ]);
    setOpenRow(id);
    changed();
  }

  const withMember = (r: Row) => ({ ...r, member_id: memberFor(r.staff_name) });

  async function submit() {
    if (!workplace || busy) return;
    if (rosterWeek === "") {
      setError("Choose which week this roster is for, at the top of the page.");
      return;
    }
    const incomplete = rows.find((r) => !r.staff_name.trim() || !r.date || !r.start_time || !r.end_time);
    if (incomplete) {
      toggleRow(incomplete.id);
      setError("Fill in the name, day and times for every shift. We've opened the first one to fix.");
      return;
    }
    // Missing or backwards roster dates get their own message from the server.
    const outside = range.start && range.start <= range.end && rows.find((r) => r.date < range.start || r.date > range.end);
    if (outside) {
      toggleRow(outside.id);
      setError("This shift is outside your roster dates. Pick another day or change the dates.");
      return;
    }
    toggleRow(null);
    setBusy(true);
    setError(null);
    const body = {
      workplace_id: workplace.id,
      start: range.start,
      end: range.end,
      shifts: rows.map(withMember).map(({ id: _id, slot: _slot, weekdayOnly: _weekdayOnly, ...s }) => s),
    };
    try {
      if (warnings === null) {
        const { data } = await api("/api/boss/roster", { action: "check", ...body });
        setWarnings(data.warnings);
        return;
      }
      const { status, data } = await api("/api/boss/roster", {
        action: "publish",
        accepted: warnings.map((w) => w.key),
        ...body,
      });
      if (status === 409) {
        setWarnings(data.warnings);
        setError("Something changed while you were checking. Look at the warnings again.");
        return;
      }
      setView("done");
    } catch (e: any) {
      if (e instanceof SignedOutError) setError("You've been signed out. Sign in again in another tab, then come back.");
      else setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function copyJoinLink() {
    try {
      await navigator.clipboard.writeText(workplace?.join_url ?? "");
      setCopy("copied");
      window.setTimeout(() => setCopy("idle"), 2000);
    } catch {
      setCopy("failed");
    }
  }

  function showWeekOf(date: string) {
    const monday = mondayOf(date);
    setView("week");
    if (monday === weekStart) void load();
    else setWeekStart(monday);
  }

  function leaveEditor() {
    if (!busy && window.confirm("Leave without publishing? Your changes will be lost.")) setView("week");
  }

  const dateLabel = range.start && range.end ? `${formatMyDate(range.start)} to ${formatMyDate(range.end)}` : "";

  if (state === "ready" && !workplace) {
    return (
      <BossShell>
        <PageHeader back="/boss" title={<>Work <em>roster</em></>} />
        <EmptyState
          icon="briefcase"
          title="No workplace yet"
          body="Set up your workplace on the Home page first."
          action={<Button size="sm" href="/boss">Go to Home</Button>}
        />
      </BossShell>
    );
  }

  if (view === "upload") {
    return (
      <BossShell>
        <PageHeader back={() => setView("week")} title={<>Upload a <em>roster</em></>} subtitle="ILMU reads it. You check it before anyone sees it." />
        {error && <Alert tone="error">{error}</Alert>}
        <ScheduleReader
          initialMode="file"
          textLabel="Roster text"
          textPlaceholder="e.g. Mon 14 Dec: Aina 6pm–11pm, Ben 12pm–6pm"
          fileLabel="Tap to choose a roster photo or PDF"
          onSignedOut={() => router.replace(SIGN_IN)}
          onRead={fromIlmu}
        />
      </BossShell>
    );
  }

  if (view === "done") {
    const message = `The roster for ${dateLabel} is ready. Check your shifts on ${APP_NAME}: ${
      typeof window === "undefined" ? "" : window.location.origin
    }/calendar`;
    return (
      <BossShell>
        <PageHeader title={<>Roster <em>published</em></>} subtitle={dateLabel} />
        <Alert tone="success" title="Your roster is live">
          Staff who joined your workplace can see their shifts on their calendar now.
        </Alert>
        <div className={ui.stack}>
          <Button
            variant="brand"
            icon="whatsapp"
            external
            href={`https://wa.me/?text=${encodeURIComponent(message)}`}
          >
            Share on WhatsApp
          </Button>
          <Button variant="ghost" icon="calendar" onClick={() => showWeekOf(range.start)}>
            See the roster
          </Button>
          <Button variant="ghost" icon="home" href="/boss">
            Back to boss home
          </Button>
        </div>
      </BossShell>
    );
  }

  if (view === "edit") {
    // A shift being edited isn't nagged about.
    const needs = (r: Row) => (openRow === r.id ? null : gapsLabel(r) ?? (r.staff_name.trim() ? null : "Needs a name"));
    const toFix = rows.filter((r) => needs(r)).length;
    const warningsFor = (r: Row) => (warnings ?? []).filter((w) => w.shift === shiftKey(withMember(r)));
    return (
      <BossShell>
        <PageHeader back={leaveEditor} title={<>Check the <em>roster</em></>} subtitle="Tap a shift to change it. Nothing is shared until you publish." />

        {rosterWeek !== null && <WeekQuestion value={rosterWeek} onPick={pickWeek} />}

        {toFix > 0 && (
          <Alert tone="warning" title={`${toFix} shift${toFix === 1 ? " needs" : "s need"} more details`}>
            The roster didn&apos;t say, so they&apos;re left blank. Tap Edit to fill them in.
          </Alert>
        )}

        <Card title="Roster dates">
          <div className={styles.editGrid}>
            <TextInput
              label="First day"
              type="date"
              value={range.start}
              onChange={(e) => {
                setRange({ ...range, start: e.target.value });
                changed();
              }}
            />
            <TextInput
              label="Last day"
              type="date"
              value={range.end}
              onChange={(e) => {
                setRange({ ...range, end: e.target.value });
                changed();
              }}
            />
          </div>
        </Card>

        {unmatched.length > 0 && (
          <Card title="Who are these?">
            <p className={ui.muted} style={{ margin: "0 0 12px" }}>
              {members.length > 0
                ? "These names don't match anyone on your team. Their shifts stay on your roster, but won't reach anyone's calendar unless you pick the person."
                : "Nobody has joined your team yet. Send them your join link, and their shifts can go to their calendar."}
            </p>
            {members.length === 0 && (
              <p style={{ margin: "0 0 12px", fontWeight: 600, overflowWrap: "anywhere" }}>
                {unmatched.map(([, name]) => name).join(", ")}
              </p>
            )}
            {members.length > 0 && unmatched.map(([key, name]) => (
              <Select
                key={key}
                label={name}
                value={links[key] ?? ""}
                onChange={(e) => {
                  setLinks({ ...links, [key]: e.target.value });
                  changed();
                }}
                options={[
                  { value: "", label: "Not on your team yet" },
                  ...members.map((m) => ({ value: m.id, label: m.staff_name })),
                ]}
              />
            ))}
            {copy === "failed" && (
              <p style={{ margin: "0 0 12px", overflowWrap: "anywhere" }}>Copy this link: {workplace?.join_url}</p>
            )}
            {state === "error" && <Alert tone="error">{loadError}</Alert>}
            <div className={ui.row} style={{ flexWrap: "wrap" }}>
              <Button size="sm" icon={copy === "copied" ? "check" : undefined} onClick={copyJoinLink}>
                {copy === "copied" ? "Copied" : "Copy join link"}
              </Button>
              {/* Reloads the team only; the roster being edited stays. */}
              <Button
                size="sm"
                variant="ghost"
                loading={state === "loading"}
                onClick={() => {
                  changed();
                  void load();
                }}
              >
                They&apos;ve joined, check again
              </Button>
            </div>
          </Card>
        )}

        {byDay(rows, (r) => r.slot).map(([date, dayRows]) => (
          <Card key={date || "none"} title={date ? formatMyDate(date) : "No day yet"} tight>
            {dayRows.map((r) => (
              <div key={r.id} style={{ padding: "10px 0", borderBottom: "1px solid var(--border)" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <strong>{r.staff_name.trim() || "No name"}</strong>
                    <div className={ui.muted} style={{ fontSize: "0.85rem" }}>
                      {r.start_time && r.end_time
                        ? formatRange(r.start_time, r.end_time)
                        : r.start_time || r.end_time
                          ? `${r.start_time ? formatTime12h(r.start_time) : "?"}–${r.end_time ? formatTime12h(r.end_time) : "?"}`
                          : "No time yet"}
                      {r.location && ` · ${r.location}`}
                    </div>
                  </div>
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-expanded={openRow === r.id}
                    onClick={() => toggleRow(openRow === r.id ? null : r.id)}
                  >
                    {openRow === r.id ? "Done" : "Edit"}
                  </Button>
                  <IconButton
                    icon="trash"
                    plain
                    label={`Remove ${r.staff_name || "shift"}`}
                    onClick={() => {
                      setRows((prev) => prev.filter((x) => x.id !== r.id));
                      changed();
                    }}
                  />
                </div>
                {needs(r) && <Alert tone="warning">{needs(r)}</Alert>}
                {warningsFor(r).map((w) => (
                  <Alert key={w.key} tone="warning">
                    {w.text}
                  </Alert>
                ))}
                {openRow === r.id && (
                  <div style={{ marginTop: 10 }}>
                    <TextInput
                      label="Staff name"
                      value={r.staff_name}
                      maxLength={80}
                      onChange={(e) => update(r.id, "staff_name", e.target.value)}
                    />
                    <div className={styles.editGrid}>
                      <Select
                        label="Day"
                        value={r.date}
                        onChange={(e) => update(r.id, "date", e.target.value)}
                        options={rosterDayOptions(range.start, range.end, r.date)}
                      />
                      <TextInput
                        label="Location"
                        value={r.location}
                        maxLength={200}
                        onChange={(e) => update(r.id, "location", e.target.value)}
                      />
                      <TextInput label="Starts" type="time" value={r.start_time} onChange={(e) => update(r.id, "start_time", e.target.value)} />
                      <TextInput label="Ends" type="time" value={r.end_time} onChange={(e) => update(r.id, "end_time", e.target.value)} />
                    </div>
                  </div>
                )}
              </div>
            ))}
          </Card>
        ))}

        <div className={ui.stack}>
          <Button variant="ghost" icon="plus" onClick={addRow}>
            Add a shift
          </Button>
          {error && <Alert tone="error">{error}</Alert>}
          {warnings !== null && warnings.length === 0 && (
            <Alert tone="success" title="No problems found">
              Nobody is rostered on an approved day off or during a class we know about.
            </Alert>
          )}
          {warnings !== null && warnings.length > 0 && (
            <Alert tone="warning" title={`${warnings.length} thing${warnings.length === 1 ? "" : "s"} to check`}>
              They&apos;re marked on the shifts above. Change those shifts, or publish anyway.
            </Alert>
          )}
          {warnings !== null && <p className={ui.muted} style={{ margin: 0 }}>This replaces your roster from {dateLabel}.</p>}
          <Button variant="brand" icon="check" loading={busy} disabled={rows.length === 0} onClick={submit}>
            {warnings === null ? "Check for problems" : warnings.length > 0 ? "Publish anyway" : "Publish roster"}
          </Button>
          <Button
            variant="link"
            size="sm"
            block
            disabled={busy}
            onClick={leaveEditor}
          >
            Cancel
          </Button>
        </div>
      </BossShell>
    );
  }

  return (
    <BossShell>
      <PageHeader title={<>Work <em>roster</em></>} subtitle={workplace?.name} />
      <Button
        icon="upload"
        disabled={state !== "ready"}
        onClick={() => {
          setError(null);
          setView("upload");
        }}
      >
        Upload a roster
      </Button>

      {/* Only after loading: this page is prerendered, when "this week" was another week. */}
      {workplace && (
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", margin: "18px 0 12px" }}>
          <IconButton icon="chevronLeft" label="Previous week" onClick={() => setWeekStart((w) => addDaysIso(w, -7))} />
          <strong>{formatWeekLabel(weekStart)}</strong>
          <IconButton icon="chevronRight" label="Next week" onClick={() => setWeekStart((w) => addDaysIso(w, 7))} />
        </div>
      )}

      {workplace && weekStart !== mytWeekStartIso() && (
        <Button variant="link" size="sm" block onClick={() => setWeekStart(mytWeekStartIso())}>
          Back to this week
        </Button>
      )}

      {state === "loading" && <Skeleton height={90} count={3} />}
      {state === "error" && <ErrorState message={loadError} onRetry={() => void load()} />}
      {state === "ready" && published.length === 0 && (
        <EmptyState
          title="No roster for this week"
          body="Upload a photo or PDF, or add the shifts by hand."
          action={
            <Button size="sm" variant="ghost" icon="plus" onClick={editWeek}>
              Add by hand
            </Button>
          }
        />
      )}
      {state === "ready" && published.length > 0 && (
        <>
          {byDay(published, slotOf).map(([date, shifts]) => (
            <Card key={date} title={formatMyDate(date)} tight>
              {shifts.map((s) => (
                <div key={s.id} style={{ padding: "10px 0", borderBottom: "1px solid var(--border)" }}>
                  <strong>{s.staff_name}</strong>
                  <div className={ui.muted} style={{ fontSize: "0.85rem" }}>
                    {formatRange(s.start_time, s.end_time)}
                    {s.location && ` · ${s.location}`}
                    {!s.member_id && ` · Not on anyone's calendar`}
                  </div>
                </div>
              ))}
            </Card>
          ))}
          <Button variant="ghost" onClick={editWeek}>
            Edit this week
          </Button>
        </>
      )}
    </BossShell>
  );
}
