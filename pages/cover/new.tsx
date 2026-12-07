import { useEffect, useState } from "react";
import { useRouter } from "next/router";
import type { Session } from "@supabase/supabase-js";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { normalizeMyPhone } from "@/lib/whatsapp";
import { formatMyDate } from "@/lib/boss-side";
import { formatRange, mytTodayIso } from "@/lib/dates";
import { coverMessage, type SwapShift } from "@/lib/cover";
import type { TeamSuggestion } from "@/lib/cover-team";
import { normalizeStaffName } from "@/lib/staff-name";
import { DayPicker } from "@/components/DayPicker";
import { MessageReady } from "@/components/MessageReady";
import { calendarNextUrl, safeNextPath } from "@/lib/safe-path";
import type { RequestLanguage } from "@/lib/request-schema";
import { Alert, AppShell, Button, Card, EmptyState, Icon, Loading, PageHeader, Segmented, Skeleton, TextArea, TextInput } from "@/components/ui";
import styles from "../requests/requests.module.css";

// Find someone to cover: pick a coworker from the imported roster (or type a
// name), enter their WhatsApp number and send them a /c/<token> link.
// Cover is optional — asking the boss directly works exactly as before.

const LANGUAGES: { value: RequestLanguage; label: string }[] = [
  { value: "en", label: "English" },
  { value: "bm", label: "BM" },
  { value: "manglish", label: "Manglish" },
];

interface ShiftInfo {
  id: string;
  date: string;
  start_time: string;
  end_time: string;
  location: string | null;
}

const shiftText = (s: { date: string; start_time: string; end_time: string }) =>
  `${formatMyDate(s.date)}, ${formatRange(s.start_time, s.end_time)}`;

const NO_SWAP = { date: "", start_time: "", end_time: "", location: null as string | null };
const sameShift = (a: SwapShift, b: SwapShift) =>
  a.date === b.date && a.start_time === b.start_time && a.end_time === b.end_time;

export default function NewCoverPage() {
  const router = useRouter();
  const [session, setSession] = useState<Session | null>(null);
  const [loaded, setLoaded] = useState(false);

  const eventId = typeof router.query.eventId === "string" ? router.query.eventId : null;
  const clashWith = typeof router.query.clashWith === "string" ? router.query.clashWith : null;

  // The page this was opened from, for Back.
  const from = safeNextPath(router.query.from);

  const [shift, setShift] = useState<ShiftInfo | null>(null);
  const [shiftMissing, setShiftMissing] = useState(false);
  const [suggestions, setSuggestions] = useState<TeamSuggestion[]>([]);
  const [rosterLoaded, setRosterLoaded] = useState(false);
  const [form, setForm] = useState({ coworker_name: "", coworker_phone: "" });
  // Swap: the coworker's shift the student offers to take in return.
  const [mode, setMode] = useState<"cover" | "swap">("cover");
  const [swap, setSwap] = useState(NO_SWAP);
  const [otherShift, setOtherShift] = useState(false);
  // null = follow the template. Once the student edits the message by hand,
  // name, language and swap changes stop overwriting it.
  const [editedMessage, setEditedMessage] = useState<string | null>(null);
  const [language, setLanguage] = useState<RequestLanguage>("en");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<{ waUrl: string; coworkerName: string } | null>(null);

  useEffect(() => {
    supabaseBrowser().auth.getSession().then(({ data }) => {
      if (!data.session) {
        router.replace(calendarNextUrl(router.asPath));
        return;
      }
      setSession(data.session);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Load the shift + suggestions. Failures here leave the manual form usable.
  useEffect(() => {
    if (!session || !eventId) return;
    let cancelled = false;
    const auth = { Authorization: `Bearer ${session.access_token}` };
    fetch(`/api/cover/suggestions?eventId=${encodeURIComponent(eventId)}`, { headers: auth })
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? "Failed to load the shift");
        if (cancelled) return;
        if (!data.shift) {
          setShiftMissing(true);
          return;
        }
        setShift(data.shift);
        setSuggestions(data.suggestions ?? []);
        setRosterLoaded(true);
      })
      .catch((e) => {
        if (!cancelled) setError(e.message);
      })
      .finally(() => {
        if (!cancelled) setLoaded(true);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, eventId]);

  // Another person means another list of shifts to swap with.
  function setName(name: string) {
    setForm((f) => ({ ...f, coworker_name: name }));
    if (normalizeStaffName(name) !== normalizeStaffName(form.coworker_name)) {
      setSwap(NO_SWAP);
      setOtherShift(false);
    }
  }

  const theirShifts =
    suggestions.find((s) => normalizeStaffName(s.name) === normalizeStaffName(form.coworker_name))?.shifts ?? [];
  const offer: SwapShift | null =
    mode === "swap" && swap.date && swap.start_time && swap.end_time ? swap : null;
  const message =
    editedMessage ??
    (shift
      ? coverMessage(
          language,
          form.coworker_name.trim() || "there",
          formatMyDate(shift.date),
          formatRange(shift.start_time, shift.end_time),
          shift.location,
          offer && { dateFormatted: formatMyDate(offer.date), timeRange: formatRange(offer.start_time, offer.end_time) },
        )
      : "");

  async function sendViaWhatsApp() {
    if (!session || !shift) return;
    setError(null);
    try {
      normalizeMyPhone(form.coworker_phone);
    } catch (e: any) {
      setError(e.message);
      return;
    }
    if (!form.coworker_name.trim()) {
      setError("Enter the coworker's name");
      return;
    }
    setSending(true);
    try {
      const res = await fetch("/api/cover", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          shift_event_id: shift.id,
          clash_event_id: clashWith ?? null,
          coworker_name: form.coworker_name,
          coworker_phone: form.coworker_phone,
          message,
          language,
          swap: offer,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Save failed");
      // wa.me URL with the /c/<token> link appended by the server. Saved
      // once — show the "message ready" screen so it can't double-save.
      setSaved({ waUrl: data.wa_url, coworkerName: form.coworker_name });
      setSending(false);
    } catch (e: any) {
      setError(e.message);
      setSending(false);
    }
  }

  if (!loaded && eventId) {
    return (
      <AppShell>
        <Loading />
      </AppShell>
    );
  }
  // No shift to cover: clear message + way out, never an endless skeleton.
  if (!eventId || (loaded && (!shift || shiftMissing))) {
    return (
      <AppShell>
        <PageHeader back={from ?? "/calendar"} title={<>Find someone <em>to cover</em></>} />
        <EmptyState
          icon="briefcase"
          title="No shift to cover"
          body={
            !eventId
              ? "Open this page from a clash on your calendar, or pick a shift there first."
              : error ?? "We couldn't load that shift. It may have been deleted."
          }
          action={
            <Button size="sm" icon="calendar" href="/calendar">
              Go to my calendar
            </Button>
          }
        />
      </AppShell>
    );
  }

  if (!session) {
    return (
      <AppShell>
        <Loading />
      </AppShell>
    );
  }

  if (saved) {
    return (
      <AppShell>
        <PageHeader back={from ?? "/requests"} title={<>New <em>cover request</em></>} />
        <MessageReady
          title="Cover request saved"
          intro={`Now send it to ${saved.coworkerName} on WhatsApp. Their answer lands on your My Requests page.`}
          waUrl={saved.waUrl}
          links={[
            { href: "/requests", label: "Go to my requests", icon: "inbox" },
            { href: shift ? `/calendar?day=${shift.date}` : "/calendar", label: "Back to my calendar", icon: "calendar" },
          ]}
        />
      </AppShell>
    );
  }

  const canSend = !!(shift && form.coworker_name.trim() && form.coworker_phone.trim() && message.trim() && (mode === "cover" || offer));

  return (
    <AppShell>
      <PageHeader
        back={from ?? (shift ? `/calendar?day=${shift.date}` : "/calendar")}
        title={<>Cover <em>or swap</em></>}
        subtitle="Send a coworker a link to answer. Your boss approves it after that."
      />

      {shift && (
        <div className={styles.context}>
          <Icon name="briefcase" size={18} />
          <span>
            <strong>Shift:</strong> {formatMyDate(shift.date)}, {formatRange(shift.start_time, shift.end_time)}
            {shift.location ? ` at ${shift.location}` : ""}
          </span>
        </div>
      )}

      <Card title="Who can cover?">
        {rosterLoaded && suggestions.length > 0 && (
          <div className={styles.chips}>
            {suggestions.map((s) => (
              <button
                key={s.name}
                type="button"
                className={`${styles.chip} ${form.coworker_name === s.name ? styles.chipActive : ""}`}
                aria-pressed={form.coworker_name === s.name}
                onClick={() => setName(s.name)}
              >
                {s.name}
                <span className={styles.chipNote}>
                  {" "}
                  · {s.note} · {s.on_app ? "On BolehOff" : "Ask by WhatsApp"}
                </span>
              </button>
            ))}
          </div>
        )}
        {rosterLoaded && suggestions.length === 0 && (
          <p className={styles.meta}>No suggestions from your rosters yet. Type a name below.</p>
        )}
        {!rosterLoaded && <Skeleton height={48} count={2} />}
        <TextInput
          label="Coworker's name"
          placeholder="e.g. Carmen"
          value={form.coworker_name}
          onChange={(e) => setName(e.target.value)}
        />
        <TextInput
          label="Their WhatsApp number"
          type="tel"
          inputMode="tel"
          placeholder="012-345 6789"
          value={form.coworker_phone}
          onChange={(e) => setForm({ ...form, coworker_phone: e.target.value })}
        />
        <p className={styles.meta} style={{ margin: "4px 0 8px" }}>What are you offering?</p>
        <Segmented<"cover" | "swap">
          label="Cover or swap"
          value={mode}
          onChange={setMode}
          options={[
            { value: "cover", label: "Just cover me" },
            { value: "swap", label: "Swap shifts" },
          ]}
        />
        {mode === "swap" && (
          <div style={{ marginBottom: 14 }}>
            <p className={styles.meta} style={{ margin: "0 0 8px" }}>
              I&apos;ll take one of {form.coworker_name.trim() || "their"}
              {form.coworker_name.trim() ? "'s" : ""} shifts in return:
            </p>
            {theirShifts.length > 0 && (
              <div className={styles.chips}>
                {theirShifts.map((s) => {
                  const active = !otherShift && sameShift(s, swap);
                  return (
                    <button
                      key={`${s.date}${s.start_time}${s.end_time}`}
                      type="button"
                      className={`${styles.chip} ${active ? styles.chipActive : ""}`}
                      aria-pressed={active}
                      onClick={() => {
                        setOtherShift(false);
                        setSwap(s);
                      }}
                    >
                      {shiftText(s)}
                    </button>
                  );
                })}
                <button
                  type="button"
                  className={`${styles.chip} ${otherShift ? styles.chipActive : ""}`}
                  aria-pressed={otherShift}
                  onClick={() => {
                    setOtherShift(true);
                    setSwap(NO_SWAP);
                  }}
                >
                  Another shift
                </button>
              </div>
            )}
            {(otherShift || theirShifts.length === 0) && (
              <div style={{ marginTop: 10 }}>
                <DayPicker
                  label="Day of their shift"
                  token={session.access_token}
                  value={swap.date}
                  min={mytTodayIso()}
                  onChange={(date) => setSwap((s) => ({ ...s, date }))}
                />
                <div className={styles.timeRow}>
                  <TextInput
                    label="Starts"
                    type="time"
                    value={swap.start_time}
                    onChange={(e) => setSwap((s) => ({ ...s, start_time: e.target.value }))}
                  />
                  <TextInput
                    label="Ends"
                    type="time"
                    value={swap.end_time}
                    onChange={(e) => setSwap((s) => ({ ...s, end_time: e.target.value }))}
                  />
                </div>
              </div>
            )}
          </div>
        )}
        <p className={styles.meta} style={{ margin: "4px 0 8px" }}>Write it in</p>
        <Segmented<RequestLanguage>
          label="Message language"
          value={language}
          onChange={setLanguage}
          options={LANGUAGES}
        />
        <TextArea
          label="Message"
          rows={6}
          value={message}
          onChange={(e) => setEditedMessage(e.target.value)}
          hint="A link for them to answer with one tap is added automatically."
        />
        {editedMessage !== null && (
          <Button variant="link" size="sm" block icon="refresh" onClick={() => setEditedMessage(null)}>
            Reset message
          </Button>
        )}
        {error && <Alert tone="error">{error}</Alert>}
        <Button variant="brand" icon="whatsapp" onClick={sendViaWhatsApp} loading={sending} disabled={!canSend}>
          {sending ? "Saving…" : "Send on WhatsApp"}
        </Button>
        <Button
          variant="link"
          size="sm"
          block
          href={eventId ? `/requests/new?eventId=${eventId}${clashWith ? `&clashWith=${clashWith}` : ""}${from ? `&from=${encodeURIComponent(from)}` : ""}` : "/requests/new"}
        >
          Ask my boss directly instead
        </Button>
      </Card>
    </AppShell>
  );
}
