import { useEffect, useState } from "react";
import { useRouter } from "next/router";
import type { Session } from "@supabase/supabase-js";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { normalizeMyPhone } from "@/lib/whatsapp";
import { addDaysIso, formatRange, mytTodayIso } from "@/lib/dates";
import type { Event } from "@/lib/types";
import type { RequestLanguage } from "@/lib/request-schema";

// Compose page: the student asks the boss for an off day / shift change.
// Reached from the calendar's clash banner (eventId + clashWith) or directly.

const LANGUAGES: { value: RequestLanguage; label: string }[] = [
  { value: "en", label: "English" },
  { value: "bm", label: "Bahasa Melayu" },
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

  if (!session) return <div className="container"><p>Loading…</p></div>;

  return (
    <div className="container">
      <h1>Ask boss for time off</h1>
      <p className="subtitle">
        {shift
          ? `About: ${shiftDescription(shift)}`
          : "Pick the date you need off, then send a polite WhatsApp to your boss."}
      </p>

      {state === "form" && (
        <div className="card">
          <input
            type="date"
            value={form.request_date}
            onChange={(e) => setForm({ ...form, request_date: e.target.value })}
            style={{ width: "100%", marginBottom: 8, padding: 10, borderRadius: 8, border: "1px solid #e2e2e6" }}
            aria-label="Date you need off"
          />
          <textarea
            style={{ minHeight: 80 }}
            placeholder="Reason (e.g. class presentation at that time)"
            value={form.reason}
            onChange={(e) => setForm({ ...form, reason: e.target.value })}
          />
          <input
            placeholder="Boss's name"
            value={form.boss_name}
            onChange={(e) => setForm({ ...form, boss_name: e.target.value })}
            style={{ width: "100%", marginTop: 8, padding: 10, borderRadius: 8, border: "1px solid #e2e2e6" }}
          />
          <input
            placeholder="Boss's WhatsApp number (e.g. 012-345 6789)"
            value={form.boss_phone}
            onChange={(e) => setForm({ ...form, boss_phone: e.target.value })}
            style={{ width: "100%", marginTop: 8, padding: 10, borderRadius: 8, border: "1px solid #e2e2e6" }}
          />
          <div className="tabs" style={{ marginTop: 12 }}>
            {LANGUAGES.map((l) => (
              <button
                key={l.value}
                className={`tab ${language === l.value ? "active" : ""}`}
                onClick={() => setLanguage(l.value)}
              >
                {l.label}
              </button>
            ))}
          </div>
          {error && <div className="error">{error}</div>}
          <button
            className="btn"
            onClick={draftWithIlmu}
            disabled={busy || !form.request_date || !form.reason || !form.boss_name || !form.boss_phone}
          >
            {busy ? "Drafting…" : "✨ Draft with ILMU"}
          </button>
        </div>
      )}

      {state === "review" && (
        <div className="card">
          <h3>Message to {form.boss_name}</h3>
          <textarea
            style={{ minHeight: 180 }}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            aria-label="Message draft"
          />
          {error && <div className="error">{error}</div>}
          <button className="btn" onClick={sendViaWhatsApp} disabled={sending || !draft.trim()}>
            {sending ? "Saving…" : "Send via WhatsApp"}
          </button>
          <button
            className="btn"
            style={{ background: "#555", marginTop: 8 }}
            onClick={draftWithIlmu}
            disabled={busy}
          >
            {busy ? "Redrafting…" : "Regenerate"}
          </button>
          <button
            className="btn"
            style={{ background: "none", color: "#1a5cff", border: "1px solid #e2e2e6", marginTop: 8 }}
            onClick={() => setState("form")}
          >
            Back to form
          </button>
        </div>
      )}
    </div>
  );
}
