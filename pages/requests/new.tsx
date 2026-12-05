import { useEffect, useState } from "react";
import { useRouter } from "next/router";
import type { Session } from "@supabase/supabase-js";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { normalizeMyPhone } from "@/lib/whatsapp";
import { addDaysIso, formatRange, mytTodayIso } from "@/lib/dates";
import type { Event } from "@/lib/types";
import type { RequestLanguage } from "@/lib/request-schema";
import { Alert, AppShell, Button, Card, Icon, Loading, PageHeader, Segmented, TextArea, TextInput, ui } from "@/components/ui";
import styles from "./requests.module.css";

// Compose page: the student asks the boss for an off day / shift change.
// Reached from the calendar's clash banner (eventId + clashWith) or directly.

const LANGUAGES: { value: RequestLanguage; label: string }[] = [
  { value: "en", label: "English" },
  { value: "bm", label: "BM" },
  { value: "manglish", label: "Manglish" },
];

export default function NewRequestPage() {
  const router = useRouter();
  const [session, setSession] = useState<Session | null>(null);

  const eventId = typeof router.query.eventId === "string" ? router.query.eventId : null;
  const clashWith = typeof router.query.clashWith === "string" ? router.query.clashWith : null;

  const [shift, setShift] = useState<Event | null>(null);
  const [clashEvent, setClashEvent] = useState<Event | null>(null);
  const [form, setForm] = useState({
    request_date: "",
    reason: "",
    boss_name: "",
    boss_phone: "",
  });
  const [language, setLanguage] = useState<RequestLanguage>("en");
  const [draft, setDraft] = useState("");
  const [state, setState] = useState<"form" | "review">("form");
  const [busy, setBusy] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    supabaseBrowser().auth.getSession().then(({ data }) => {
      if (!data.session) {
        const next = router.asPath;
        router.replace(`/calendar?next=${encodeURIComponent(next)}`);
        return;
      }
      setSession(data.session);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Prefill from the linked shift + clashing class.
  useEffect(() => {
    if (!session || !eventId) return;
    const today = mytTodayIso();
    fetch(`/api/events?from=${addDaysIso(today, -365)}&to=${addDaysIso(today, 365)}`, {
      headers: { Authorization: `Bearer ${session.access_token}` },
    })
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? "Failed to load events");
        const found = (data.events as Event[]).find((e) => e.id === eventId) ?? null;
        setShift(found);
        if (found) setForm((f) => ({ ...f, request_date: found.date }));
        if (clashWith) {
          const c = (data.events as Event[]).find((e) => e.id === clashWith) ?? null;
          setClashEvent(c);
          if (found && c) {
            setForm((f) => ({
              ...f,
              reason: `My class "${c.title}" (${formatRange(c.start_time, c.end_time)}) clashes with this shift`,
            }));
          }
        }
      })
      .catch((e) => setError(e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session]);

  function shiftDescription(e: Event): string {
    return `${e.title} on ${e.date}, ${formatRange(e.start_time, e.end_time)}${e.location ? ` at ${e.location}` : ""}`;
  }

  async function draftWithIlmu() {
    if (!session) return;
    setError(null);
    setBusy(true);
    try {
      const res = await fetch("/api/requests/draft", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          request_date: form.request_date,
          reason: form.reason,
          boss_name: form.boss_name,
          language,
          shift_description: shift ? shiftDescription(shift) : undefined,
          clash_description: clashEvent ? shiftDescription(clashEvent) : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Draft failed");
      setDraft(data.draft);
      setState("review");
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function sendViaWhatsApp() {
    if (!session) return;
    setError(null);
    let phone: string;
    try {
      phone = normalizeMyPhone(form.boss_phone);
    } catch (e: any) {
      setError(e.message);
      return;
    }
    setSending(true);
    try {
      const res = await fetch("/api/requests", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          shift_event_id: shift?.id ?? null,
          clash_event_id: clashEvent?.id ?? null,
          request_date: form.request_date,
          reason: form.reason,
          boss_name: form.boss_name,
          boss_phone: form.boss_phone,
          message: draft,
          language,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Save failed");
      // The server returns the finished wa.me URL (message + approval link).
      window.location.href = data.wa_url;
      router.push("/requests");
    } catch (e: any) {
      setError(e.message);
      setSending(false);
    }
  }

  if (!session) {
    return (
      <AppShell>
        <Loading />
      </AppShell>
    );
  }

  const canDraft = !!(form.request_date && form.reason && form.boss_name && form.boss_phone);

  return (
    <AppShell>
      <PageHeader
        back={state === "review" ? undefined : "/requests"}
        title={state === "form" ? <>Ask for <em>time off</em></> : <>Check your <em>message</em></>}
        subtitle={
          state === "form"
            ? "Fill this in and ILMU writes a polite WhatsApp to your boss."
            : `Edit anything you like, then send it to ${form.boss_name}.`
        }
      />

      {shift && state === "form" && (
        <div className={styles.context}>
          <Icon name="briefcase" size={18} />
          <span>
            <strong>Shift:</strong> {shiftDescription(shift)}
            {clashEvent && (
              <>
                <br />
                <strong>Clashes with:</strong> {shiftDescription(clashEvent)}
              </>
            )}
          </span>
        </div>
      )}

      {state === "form" && (
        <Card>
          <TextInput
            label="Date you need off"
            type="date"
            value={form.request_date}
            onChange={(e) => setForm({ ...form, request_date: e.target.value })}
          />
          <TextArea
            label="Reason"
            placeholder="e.g. Replacement class at that time"
            value={form.reason}
            rows={3}
            onChange={(e) => setForm({ ...form, reason: e.target.value })}
          />
          <TextInput
            label="Boss's name"
            placeholder="e.g. Mr Lim"
            value={form.boss_name}
            onChange={(e) => setForm({ ...form, boss_name: e.target.value })}
          />
          <TextInput
            label="Boss's WhatsApp number"
            type="tel"
            inputMode="tel"
            placeholder="012-345 6789"
            value={form.boss_phone}
            onChange={(e) => setForm({ ...form, boss_phone: e.target.value })}
          />
          <p className={styles.meta} style={{ margin: "4px 0 8px" }}>Write it in</p>
          <Segmented<RequestLanguage>
            label="Message language"
            value={language}
            onChange={setLanguage}
            options={LANGUAGES}
          />
          {error && <Alert tone="error">{error}</Alert>}
          <Button icon="sparkle" onClick={draftWithIlmu} loading={busy} disabled={!canDraft}>
            {busy ? "Drafting…" : "Draft with ILMU"}
          </Button>
        </Card>
      )}

      {state === "review" && (
        <Card>
          <TextArea
            label={`Message to ${form.boss_name}`}
            className={styles.draft}
            rows={9}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            hint="A link for your boss to approve with one tap is added automatically."
          />
          {error && <Alert tone="error">{error}</Alert>}
          <div className={ui.stack}>
            <Button variant="brand" icon="whatsapp" onClick={sendViaWhatsApp} loading={sending} disabled={!draft.trim()}>
              {sending ? "Saving…" : "Send on WhatsApp"}
            </Button>
            <Button variant="ghost" icon="refresh" onClick={draftWithIlmu} loading={busy}>
              {busy ? "Redrafting…" : "Write it again"}
            </Button>
            <Button variant="link" size="sm" block onClick={() => setState("form")}>
              Back to details
            </Button>
          </div>
        </Card>
      )}
    </AppShell>
  );
}
