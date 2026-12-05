import { useEffect, useMemo, useState, type ComponentProps } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { findClashes } from "@/lib/clash";
import { addDaysIso, MYT_LABEL, mytTodayIso, mytWeekStartIso, weekDays } from "@/lib/dates";
import type { Event } from "@/lib/types";
import {
  AppShell,
  Button,
  Card,
  Circled,
  CountChip,
  EmptyState,
  ErrorState,
  EventItem,
  Greeting,
  HeroCard,
  Icon,
  IconButton,
  Mascot,
  Section,
  Skeleton,
  StatCard,
  StatRow,
  Tile,
  TileRow,
  ui,
} from "@/components/ui";

// Home dashboard: this week at a glance, clashes first.

type HeroProps = ComponentProps<typeof HeroCard>;

function mytNowHHMM(): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: MYT_LABEL,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date());
}

function minutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

function durationMin(e: Event): number {
  let d = minutes(e.end_time) - minutes(e.start_time);
  if (d <= 0) d += 1440; // overnight shift
  return d;
}

function displayName(session: Session): string {
  const local = (session.user.email ?? "there").split("@")[0].split(/[._-]/)[0];
  return local.charAt(0).toUpperCase() + local.slice(1);
}

export default function HomePage() {
  const [session, setSession] = useState<Session | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [events, setEvents] = useState<Event[]>([]);
  const [pending, setPending] = useState<number | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [exportError, setExportError] = useState<string | null>(null);

  useEffect(() => {
    const sb = supabaseBrowser();
    sb.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setAuthChecked(true);
    });
    const { data: sub } = sb.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => sub.subscription.unsubscribe();
  }, []);

  const days = useMemo(() => weekDays(mytWeekStartIso()), []);

  useEffect(() => {
    if (!session) return;
    let cancelled = false;
    const auth = { Authorization: `Bearer ${session.access_token}` };
    setState("loading");
    setError(null);
    fetch(`/api/events?from=${days[0].iso}&to=${days[6].iso}`, { headers: auth })
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? "Failed to load your week");
        if (!cancelled) {
          setEvents(data.events);
          setState("ready");
        }
      })
      .catch((e) => {
        if (!cancelled) {
          setError(e.message);
          setState("error");
        }
      });
    // Requests are optional on this page: if they fail, just hide the count.
    fetch("/api/requests", { headers: auth })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data?.requests) {
          setPending((data.requests as { status: string }[]).filter((r) => r.status === "pending").length);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [session, days, reload]);

  const week = useMemo(() => {
    const today = mytTodayIso();
    const now = mytNowHHMM();
    const isPast = (e: Event) => e.date < today || (e.date === today && e.end_time <= now && e.end_time > e.start_time);
    const classes = events.filter((e) => e.kind === "class");
    const shifts = events.filter((e) => e.kind === "shift");
    const shiftMin = shifts.reduce((sum, e) => sum + durationMin(e), 0);
    const shiftDoneMin = shifts.filter(isPast).reduce((sum, e) => sum + durationMin(e), 0);
    const upcoming = events
      .filter((e) => !isPast(e))
      .sort((a, b) => (a.date + a.start_time).localeCompare(b.date + b.start_time))
      .slice(0, 3);
    const clashes = findClashes(events);
    const clashIds = new Set(clashes.flatMap((c) => [c.classEvent.id, c.shiftEvent.id]));
    return {
      today,
      classes: classes.length,
      classesDone: classes.filter(isPast).length,
      shiftHours: Math.round((shiftMin / 60) * 10) / 10,
      shiftProgress: shiftMin ? shiftDoneMin / shiftMin : 0,
      upcoming,
      clashes,
      clashIds,
    };
  }, [events]);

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
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = "my-schedule.ics";
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e: any) {
      setExportError(e.message ?? "Export failed");
    }
  }

  if (!authChecked) {
    return (
      <AppShell nav={false}>
        <Skeleton height={56} />
        <Skeleton height={220} />
        <Skeleton height={92} />
      </AppShell>
    );
  }

  if (!session) return <Landing />;

  const dayName = (iso: string) => days.find((d) => d.iso === iso)?.dayName;
  const firstClash = week.clashes[0];

  // One hero card that changes mood (colour, mascot, words) as the week loads.
  function heroProps(): HeroProps {
    if (state === "loading") {
      return {
        contentKey: "loading",
        tone: "green",
        title: <>Checking your <em>week</em>…</>,
        body: "Looking for classes and shifts that overlap.",
      };
    }
    if (state === "error") {
      return {
        contentKey: "error",
        tone: "blue",
        art: <Mascot mood="worried" />,
        title: <>Let&apos;s try <em>again</em></>,
        body: "We couldn't load your week just now.",
        action: <Button onClick={() => setReload((r) => r + 1)}>Try again</Button>,
      };
    }
    if (firstClash) {
      const n = week.clashes.length;
      return {
        contentKey: `clash-${n}`,
        tone: "plum",
        art: <Mascot mood="worried" />,
        title: (
          <>
            <Circled>
              <em>
                {n} clash{n > 1 ? "es" : ""}
              </em>
            </Circled>{" "}
            this week
          </>
        ),
        body: `Your class overlaps a shift on ${dayName(firstClash.classEvent.date) ?? firstClash.classEvent.date}. Sort it with your boss before the roster is out.`,
        action: (
          <Button
            href={
              firstClash.shiftEvent.id && firstClash.classEvent.id
                ? `/requests/new?eventId=${firstClash.shiftEvent.id}&clashWith=${firstClash.classEvent.id}`
                : "/requests/new"
            }
          >
            Ask boss to change my shift
          </Button>
        ),
      };
    }
    if (events.length === 0) {
      return {
        contentKey: "empty",
        tone: "blue",
        title: <>Schedules are <em>messy</em>. WhatsApp <em>forgets</em>.</>,
        body: "Add your timetable and work roster. We'll catch clashes and sort them with your boss.",
        action: <Button href="/import">Import my schedule</Button>,
      };
    }
    return {
      contentKey: "clear",
      tone: "green",
      title: <>All clear <em>this week</em></>,
      body: "No clashes between your classes and shifts. Need a day off anyway?",
      action: <Button href="/requests/new">Ask for a day off</Button>,
    };
  }

  return (
    <AppShell>
      <Greeting
        name={displayName(session)}
        actions={
          <>
            {pending !== null && (
              <CountChip icon="inbox" count={pending} label="pending requests" href="/requests" />
            )}
            <IconButton icon="logout" label="Sign out" plain onClick={() => supabaseBrowser().auth.signOut()} />
          </>
        }
      />

      <HeroCard {...heroProps()} />

      <Section title="Quick actions">
        <TileRow label="Quick actions">
          <Tile icon="upload" label="Import" href="/import" />
          <Tile icon="calendar" label="Calendar" href="/calendar" />
          <Tile icon="send" label="Ask boss" href="/requests/new" />
          <Tile icon="inbox" label="Requests" href="/requests" badge={pending ?? 0} />
          <Tile icon="download" label="Export .ics" onClick={exportIcs} />
        </TileRow>
        {exportError && <ErrorState message={exportError} />}
      </Section>

      <Section title="This week" linkLabel="See calendar" href="/calendar">
        {state === "loading" ? (
          <StatRow>
            <Skeleton height={112} />
            <Skeleton height={112} />
            <Skeleton height={112} />
          </StatRow>
        ) : (
          <StatRow>
            <StatCard
              icon="book"
              value={week.classes}
              unit={week.classes === 1 ? "class" : "classes"}
              label={`${week.classesDone} done`}
              progress={week.classes ? week.classesDone / week.classes : 0}
              color="var(--class)"
            />
            <StatCard
              icon="briefcase"
              value={week.shiftHours}
              unit="h"
              label="of shifts"
              progress={week.shiftProgress}
              color="var(--shift)"
            />
            <StatCard
              icon="alert"
              value={week.clashes.length}
              unit={week.clashes.length === 1 ? "clash" : "clashes"}
              label={week.clashes.length ? "needs sorting" : "all clear"}
              progress={week.clashes.length ? 1 : 0}
              color="var(--danger)"
              href="/calendar"
            />
          </StatRow>
        )}
      </Section>

      <Section title="Up next" linkLabel="See all" href="/calendar">
        {state === "loading" ? (
          <Skeleton height={60} count={3} />
        ) : week.upcoming.length === 0 ? (
          <EmptyState
            icon="calendar"
            title="Nothing else this week"
            body="Enjoy the break, or add next week's timetable and roster."
            action={
              <Button href="/import" variant="ghost" size="sm" icon="upload">
                Import schedule
              </Button>
            }
          />
        ) : (
          <Card tight>
            {week.upcoming.map((e) => (
              <EventItem
                key={e.id}
                kind={e.kind}
                title={e.title}
                start={e.start_time}
                end={e.end_time}
                location={e.location}
                clash={week.clashIds.has(e.id)}
                meta={<span>{e.date === week.today ? "Today" : dayName(e.date)}</span>}
              />
            ))}
          </Card>
        )}
      </Section>
    </AppShell>
  );
}

function Landing() {
  return (
    <AppShell nav={false}>
      <p className={ui.muted} style={{ fontFamily: "var(--font-display)", fontSize: "1.1rem", margin: "6px 0 18px" }}>
        ShiftKelas
      </p>
      <HeroCard
        title={
          <>
            Schedules are <em>messy</em>. WhatsApp <em>forgets</em>.
          </>
        }
        body="Classes and work shifts in one place. Catch clashes, and get your boss to approve time off with one tap."
        action={<Button href="/calendar?next=/">Get started</Button>}
      />
      <Section title="How it works">
        <Card>
          <ol className={ui.stack} style={{ margin: 0, paddingLeft: 0, listStyle: "none", gap: 16 }}>
            {(
              [
                ["upload", "Upload your timetable PDF or roster photo. ILMU reads it."],
                ["alert", "See clashes between classes and shifts before they happen."],
                ["send", "ILMU drafts a polite WhatsApp to your boss, in BM, English or Manglish."],
                ["check", "Your boss approves with one tap. No app, and it's on record."],
              ] as const
            ).map(([icon, text]) => (
              <li key={icon} className={ui.row} style={{ gap: 12, alignItems: "flex-start" }}>
                <Icon name={icon} size={20} />
                <span>{text}</span>
              </li>
            ))}
          </ol>
        </Card>
      </Section>
    </AppShell>
  );
}
