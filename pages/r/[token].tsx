import { useEffect, useState } from "react";
import { useRouter } from "next/router";
import { Alert, AppShell, Button, Card, EmptyState, ErrorState, PageHeader, Skeleton, TextArea, ui } from "@/components/ui";
import styles from "./boss.module.css";

// Boss response page — public, no login. The boss opens /r/[token] from the
// WhatsApp message. Mobile-first: they'll be on their phone.

interface BossRequest {
  id: string;
  request_date: string;
  reason: string;
  boss_name: string;
  status: "pending" | "approved" | "rejected";
  boss_note: string | null;
  message: string;
}

type LoadState = "loading" | "ready" | "notfound" | "answered" | "error";

export default function BossResponsePage() {
  const router = useRouter();
  const token = typeof router.query.token === "string" ? router.query.token : null;

  const [request, setRequest] = useState<BossRequest | null>(null);
  const [state, setState] = useState<LoadState>("loading");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!token) return;
    setState("loading");
    fetch(`/api/requests/by-token/${encodeURIComponent(token)}`)
      .then(async (res) => {
        const data = await res.json();
        if (res.status === 404) {
          setState("notfound");
          return;
        }
        if (!res.ok) throw new Error(data.error ?? "Failed to load request");
        setRequest(data.request);
        if (data.request.status !== "pending") setState("answered");
        else setState("ready");
      })
      .catch(() => setState("error"));
  }, [token]);

  async function decide(decision: "approved" | "rejected") {
    if (!token) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/requests/by-token/${encodeURIComponent(token)}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ decision, note: note || undefined }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Failed to send response");
      setRequest((r) => (r ? { ...r, status: decision, boss_note: note || null } : r));
      setState("answered");
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <AppShell nav={false}>
      <p className={styles.brand}>ShiftKelas</p>

      {state === "loading" && <Skeleton height={180} count={2} />}

      {state === "notfound" && (
        <EmptyState
          icon="x"
          title="This link doesn't work"
          body="It may be wrong or more than 14 days old. Ask your staff member to send a new one."
        />
      )}

      {state === "error" && <ErrorState message="We couldn't load this request. Please try again in a moment." />}

      {request && state !== "notfound" && (
        <>
          <PageHeader
            title={<>Time off <em>request</em></>}
            subtitle={`Hi ${request.boss_name}, one of your staff is asking for a day off.`}
          />

          <Card>
            <p className={styles.label}>Date</p>
            <p className={styles.date}>{formatDate(request.request_date)}</p>
            <p className={styles.label}>Reason</p>
            <p className={styles.value}>{request.reason}</p>
            <blockquote className={styles.message}>{request.message}</blockquote>
          </Card>

          {state === "answered" && (
            <Alert
              tone={request.status === "approved" ? "success" : "warning"}
              title={request.status === "approved" ? "You approved this request" : "You said you can't approve this"}
            >
              {request.boss_note ? `Your note: “${request.boss_note}”` : "Your answer has been saved. Thank you!"}
            </Alert>
          )}

          {state === "ready" && (
            <Card>
              <TextArea
                label="Note"
                hint="Optional, e.g. “Ok, Ali will cover you”"
                rows={3}
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
              {error && <Alert tone="error">{error}</Alert>}
              <div className={ui.stack}>
                <Button variant="brand" icon="check" onClick={() => decide("approved")} loading={busy}>
                  Approve
                </Button>
                <Button variant="danger" icon="x" onClick={() => decide("rejected")} disabled={busy}>
                  Can't
                </Button>
              </div>
            </Card>
          )}
        </>
      )}
    </AppShell>
  );
}

function formatDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  if (!y || !m || !d) return iso;
  return new Intl.DateTimeFormat("en-MY", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(y, m - 1, d)));
}
