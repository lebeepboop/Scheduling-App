import { useEffect, useState } from "react";
import { useRouter } from "next/router";
import type { Session } from "@supabase/supabase-js";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { normalizeMyPhone } from "@/lib/whatsapp";
import { formatMyDate } from "@/lib/boss-side";
import { formatRange } from "@/lib/dates";
import { coverMessage } from "@/lib/cover";
import { MessageReady } from "@/components/MessageReady";
import { calendarNextUrl } from "@/lib/safe-path";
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

interface Suggestion {
  name: string;
  note: string;
}

export default function NewCoverPage() {
  const router = useRouter();
  const [session, setSession] = useState<Session | null>(null);
  const [loaded, setLoaded] = useState(false);

  const eventId = typeof router.query.eventId === "string" ? router.query.eventId : null;
  const clashWith = typeof router.query.clashWith === "string" ? router.query.clashWith : null;

  const [shift, setShift] = useState<ShiftInfo | null>(null);
  const [shiftMissing, setShiftMissing] = useState(false);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [rosterLoaded, setRosterLoaded] = useState(false);
  const [form, setForm] = useState({ coworker_name: "", coworker_phone: "", message: "" });
  // Once the student edits the message by hand, name/language changes stop
  // overwriting it; a "Reset message" button rebuilds it from the template.
  const [messageEdited, setMessageEdited] = useState(false);
  const [language, setLanguage] = useState<RequestLanguage>("en");
  const [busy, setBusy] = useState(false);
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
        const s = data.shift as ShiftInfo;
        setForm((f) => ({
          ...f,
          message: coverMessage(
            language,
            f.coworker_name || "there",
            formatMyDate(s.date),
            formatRange(s.start_time, s.end_time),
            s.location,
          ),
        }));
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

  // Shared by picking a suggestion and typing a name: keep the message in
  // sync with the name unless the student edited it by hand.
  function setNameAndMaybeRebuild(name: string) {
    if (shift && !messageEdited) {
      setForm((f) => ({
        ...f,
        coworker_name: name,
        message: coverMessage(language, name || "there", formatMyDate(shift.date), formatRange(shift.start_time, shift.end_time), shift.location),
      }));
    } else {
      setForm((f) => ({ ...f, coworker_name: name }));
    }
  }

  function pickName(name: string) {
    setNameAndMaybeRebuild(name);
  }

  // Always rebuilds (force), clearing the hand-edited flag.
  function rebuildMessage(lang: RequestLanguage, name: string) {
    setMessageEdited(false);
    if (!shift) return;
    setForm((f) => ({
      ...f,
      message: coverMessage(lang, name || "there", formatMyDate(shift.date), formatRange(shift.start_time, shift.end_time), shift.location),
    }));
  }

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
          message: form.message,
          language,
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
        <PageHeader title={<>Find someone <em>to cover</em></>} />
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
        <PageHeader title={<>New <em>cover request</em></>} />
        <MessageReady
          title="Cover request saved"
          intro={`Now send it to ${saved.coworkerName} on WhatsApp. Their answer lands on your My Requests page.`}
          waUrl={saved.waUrl}
          backHref="/requests"
          backLabel="Back to my requests"
        />
      </AppShell>
    );
  }

  const canSend = !!(shift && form.coworker_name.trim() && form.coworker_phone.trim() && form.message.trim());

  return (
    <AppShell>
      <PageHeader
        back={clashWith ? `/calendar` : "/requests"}
        title={<>Find someone <em>to cover</em></>}
        subtitle="Send a coworker a link to say if they can take your shift."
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
                onClick={() => pickName(s.name)}
              >
                {s.name}
                <span className={styles.chipNote}> · {s.note}</span>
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
          onChange={(e) => setNameAndMaybeRebuild(e.target.value)}
        />
        <TextInput
          label="Their WhatsApp number"
          type="tel"
          inputMode="tel"
          placeholder="012-345 6789"
          value={form.coworker_phone}
          onChange={(e) => setForm({ ...form, coworker_phone: e.target.value })}
        />
        <p className={styles.meta} style={{ margin: "4px 0 8px" }}>Write it in</p>
        <Segmented<RequestLanguage>
          label="Message language"
          value={language}
          onChange={(lang) => {
            setLanguage(lang);
            // Don't overwrite a message the student edited by hand;
            // "Reset message" rebuilds it on purpose.
            if (!messageEdited) rebuildMessage(lang, form.coworker_name);
          }}
          options={LANGUAGES}
        />
        <TextArea
          label="Message"
          rows={6}
          value={form.message}
          onChange={(e) => {
            setMessageEdited(true);
            setForm({ ...form, message: e.target.value });
          }}
          hint="A link for them to answer with one tap is added automatically."
        />
        {messageEdited && (
        <Button
          variant="link"
          size="sm"
          block
          icon="refresh"
          onClick={() => rebuildMessage(language, form.coworker_name)}
        >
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
          href={eventId ? `/requests/new?eventId=${eventId}${clashWith ? `&clashWith=${clashWith}` : ""}` : "/requests/new"}
        >
          Ask my boss directly instead
        </Button>
      </Card>
    </AppShell>
  );
}
