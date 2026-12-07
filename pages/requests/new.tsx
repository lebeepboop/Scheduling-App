import { useEffect, useState } from "react";
import { useRouter } from "next/router";
import type { Session } from "@supabase/supabase-js";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { normalizeMyPhone } from "@/lib/whatsapp";
import { addDaysIso, formatRange, mytTodayIso } from "@/lib/dates";
import { formatMyDate } from "@/lib/boss-side";
import { swapOf, type ReturnColumns, type SwapShift } from "@/lib/cover";
import { shiftRangesOverlap } from "@/lib/clash";
import { DayPicker } from "@/components/DayPicker";
import { manualRequestMessage } from "@/lib/manual-templates";
import { calendarNextUrl, safeNextPath } from "@/lib/safe-path";
import { MessageReady } from "@/components/MessageReady";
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

const clashReason = (c: Event) =>
  `My class "${c.title}" (${formatRange(c.start_time, c.end_time)}) clashes with this shift`;

interface Membership {
  workplace_id: string;
  staff_name: string;
  name: string;
  boss_name: string;
  boss_phone: string;
}

export default function NewRequestPage() {
  const router = useRouter();
  const [session, setSession] = useState<Session | null>(null);

  const eventId = typeof router.query.eventId === "string" ? router.query.eventId : null;
  const clashWith = typeof router.query.clashWith === "string" ? router.query.clashWith : null;
  const coverId = typeof router.query.coverId === "string" ? router.query.coverId : null;

  // The page this was opened from, for Back.
  const from = safeNextPath(router.query.from);

  const [shift, setShift] = useState<Event | null>(null);
  const [clashEvent, setClashEvent] = useState<Event | null>(null);
  const [cover, setCover] = useState<{ coworker_name: string; swap: SwapShift | null } | null>(null);
  const [form, setForm] = useState({
    request_date: "",
    reason: "",
    boss_name: "",
    boss_phone: "",
  });
  const [language, setLanguage] = useState<RequestLanguage>("en");
  const [prefilled, setPrefilled] = useState(false);
  const [draft, setDraft] = useState("");
  const [state, setState] = useState<"form" | "review">("form");
  const [busy, setBusy] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<{ waUrl: string; bossName: string } | null>(null);
  // Optional workplace: pick one and the boss name/number come from the
  // server. "Another boss" keeps the manual form.
  const [memberships, setMemberships] = useState<Membership[]>([]);
  const [workplaceId, setWorkplaceId] = useState<string>("none");

  useEffect(() => {
    supabaseBrowser().auth.getSession().then(({ data }) => {
      if (!data.session) {
        router.replace(calendarNextUrl(router.asPath));
        return;
      }
      setSession(data.session);
      // Load the student's workplaces (boss name + number filled from the server).
      fetch("/api/workplaces", {
        headers: { Authorization: `Bearer ${data.session.access_token}` },
      })
        .then(async (res) => {
          const data = await res.json();
          if (res.ok && Array.isArray(data.memberships)) {
            setMemberships(data.memberships);
            // One workplace only: pick it by default and fill the boss fields.
            if (data.memberships.length === 1) {
              const m = data.memberships[0];
              setWorkplaceId(m.workplace_id);
              setForm((f) => ({ ...f, boss_name: m.boss_name, boss_phone: m.boss_phone }));
            }
          }
        })
        .catch(() => {});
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
          if (found && c) setForm((f) => ({ ...f, reason: clashReason(c) }));
        }
      })
      .catch((e) => setError(e.message))
      .finally(() => setPrefilled(true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session]);

  // Load the accepted cover ask so the student (and ILMU) can mention it.
  useEffect(() => {
    if (!session || !coverId) return;
    fetch("/api/cover", {
      headers: { Authorization: `Bearer ${session.access_token}` },
    })
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? "Failed to load covers");
        const found = (data.covers as Array<{ id: string; coworker_name: string; status: string } & ReturnColumns>).find(
          (c) => c.id === coverId,
        );
        if (found && found.status === "accepted") {
          setCover({ coworker_name: found.coworker_name, swap: swapOf(found) });
        };
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, coverId]);

  // Tapping a day picks the shift on it straight away. With two shifts that
  // day the student taps the right one.
  function pickDay(date: string, dayEvents: Event[]) {
    const shifts = dayEvents.filter((e) => e.kind === "shift");
    setForm((f) => ({ ...f, request_date: date }));
    pickShift(shifts.length === 1 ? shifts[0] : null, dayEvents);
  }

  function pickShift(next: Event | null, dayEvents: Event[]) {
    const clash = next ? (dayEvents.find((e) => e.kind === "class" && shiftRangesOverlap(e, next)) ?? null) : null;
    setShift(next);
    setClashEvent(clash);
    // Fill in the reason, but never over something the student typed.
    setForm((f) => {
      const ours = !f.reason || (clashEvent && f.reason === clashReason(clashEvent));
      return ours ? { ...f, reason: clash ? clashReason(clash) : "" } : f;
    });
  }

  const swapText = cover?.swap
    ? `${formatMyDate(cover.swap.date)}, ${formatRange(cover.swap.start_time, cover.swap.end_time)}`
    : null;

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
          cover_description: cover
            ? `${cover.coworker_name} has agreed to cover this shift${swapText ? `, and in return I will work ${cover.coworker_name}'s shift on ${swapText}` : ""}`
            : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Draft failed");
      setDraft(data.draft);
      setState("review");
    } catch (e: any) {
      setError(`${e.message} — ILMU may be down. Use “Write it myself” to write the message instead.`);
      setState("form");
    } finally {
      setBusy(false);
    }
  }

  // Fixed template, no ILMU — the student edits it in the review step.
  function writeItMyself() {
    setError(null);
    setDraft(
      manualRequestMessage(language, {
        dateFormatted: formatMyDate(form.request_date),
        reason: form.reason,
        bossName: form.boss_name,
        coverName: cover?.coworker_name ?? null,
        swapText,
      }),
    );
    setState("review");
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
          cover_id: coverId ?? null,
          workplace_id: workplaceId !== "none" ? workplaceId : null,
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
      // Save succeeded once — show the "message ready" screen instead of the
      // form, so it can't be saved twice by double tapping.
      setSaved({ waUrl: data.wa_url, bossName: form.boss_name });
      setSending(false);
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

  if (saved) {
    return (
      <AppShell>
        <PageHeader back={from ?? "/requests"} title={<>New <em>request</em></>} />
        <MessageReady
          title="Request saved"
          intro={`Now send it to ${saved.bossName} on WhatsApp.`}
          waUrl={saved.waUrl}
          links={[
            { href: "/requests", label: "Go to my requests", icon: "inbox" },
            { href: `/calendar?day=${form.request_date}`, label: "Back to my calendar", icon: "calendar" },
          ]}
        />
      </AppShell>
    );
  }

  const canDraft = !!(form.request_date && form.reason && form.boss_name && form.boss_phone);
  const pickedMembership = memberships.find((m) => m.workplace_id === workplaceId) ?? null;

  function chooseWorkplace(id: string) {
    setWorkplaceId(id);
    const m = memberships.find((x) => x.workplace_id === id);
    // A workplace fills the boss fields; "Another boss" clears them for
    // manual entry.
    if (m) setForm((f) => ({ ...f, boss_name: m.boss_name, boss_phone: m.boss_phone }));
    else setForm((f) => ({ ...f, boss_name: "", boss_phone: "" }));
  }

  return (
    <AppShell>
      <PageHeader
        back={state === "review" ? () => setState("form") : from ?? "/requests"}
        title={state === "form" ? <>Ask for <em>time off</em></> : <>Check your <em>message</em></>}
        subtitle={
          state === "form"
            ? "Fill this in and ILMU writes a polite WhatsApp to your boss."
            : `Edit anything you like, then send it to ${form.boss_name}.`
        }
      />

      {/* Only when opened for one shift: tapping a day must not push the
          calendar down under the finger. */}
      {shift && shift.id === eventId && state === "form" && (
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

      {cover && state === "form" && (
        <Alert tone="info">
          {cover.coworker_name} can cover this shift
          {swapText && `, and you take their shift on ${swapText}`}. ILMU will mention it in your message.
        </Alert>
      )}
      {memberships.length > 0 && state === "form" && (
        <Card>
          <p className={styles.meta} style={{ margin: "0 0 8px" }}>Send this request to</p>
          {/* Vertical list, not pills: long workplace names must fit 360px. */}
          <div role="radiogroup" aria-label="Workplace" className={ui.stack} style={{ gap: 6 }}>
            {[
              ...memberships.map((m) => ({ id: m.workplace_id, label: `${m.name} (${m.boss_name})` })),
              { id: "none", label: "Another boss" },
            ].map((o) => {
              const active = workplaceId === o.id;
              return (
                <button
                  key={o.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => chooseWorkplace(o.id)}
                  style={{
                    width: "100%",
                    textAlign: "left",
                    padding: "8px 10px",
                    borderRadius: 10,
                    border: `1px solid ${active ? "var(--brand, var(--border))" : "var(--border)"}`,
                    background: active ? "var(--brand-soft, transparent)" : "transparent",
                    fontWeight: active ? 600 : 400,
                    color: "var(--text)",
                    fontFamily: "inherit",
                    fontSize: "0.92rem",
                    overflowWrap: "anywhere",
                    cursor: "pointer",
                  }}
                >
                  {o.label}
                </button>
              );
            })}
          </div>
          {pickedMembership && (
            <p className={styles.meta} style={{ margin: "8px 0 0" }}>
              Boss: {pickedMembership.boss_name} · {pickedMembership.boss_phone} (from your workplace)
            </p>
          )}
        </Card>
      )}

      {state === "form" && (
        <Card>
          {/* A cover is for one shift, so its date can't change here. */}
          {(!eventId || prefilled) && !(coverId && shift) && (
            <DayPicker
              label="Date you need off"
              token={session.access_token}
              value={form.request_date}
              min={mytTodayIso()}
              onChange={pickDay}
              trailing={(e, dayEvents) =>
                e.kind === "shift" &&
                (shift?.id === e.id ? (
                  <span className={styles.meta}>Picked</span>
                ) : (
                  <Button size="sm" variant="ghost" onClick={() => pickShift(e, dayEvents)}>
                    Pick
                  </Button>
                ))
              }
            />
          )}
          {shift && !coverId && (
            <Button variant="ghost" size="sm" block icon="user" style={{ marginBottom: 14 }} href={`/cover/new?eventId=${shift.id}${clashEvent ? `&clashWith=${clashEvent.id}` : ""}${from ? `&from=${encodeURIComponent(from)}` : ""}`}>
              Find someone to cover or swap
            </Button>
          )}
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
            readOnly={!!pickedMembership}
            onChange={(e) => setForm({ ...form, boss_name: e.target.value })}
          />
          <TextInput
            label="Boss's WhatsApp number"
            type="tel"
            inputMode="tel"
            placeholder="012-345 6789"
            value={form.boss_phone}
            readOnly={!!pickedMembership}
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
          <Button variant="ghost" icon="message" onClick={writeItMyself} disabled={!canDraft}>
            Write it myself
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
