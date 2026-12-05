import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/router";
import { formatMyDate, formatMyDateTime } from "@/lib/boss-side";

// Boss response page — public, no login. The boss opens /r/[token] from the
// WhatsApp message on a phone. Calls only /api/requests/by-token/[token];
// all token checking happens server-side.

interface BossRequest {
  id: string;
  request_date: string;
  reason: string;
  boss_name: string;
  status: "pending" | "approved" | "rejected";
  boss_note: string | null;
  responded_at: string | null;
  message: string;
  studentName: string;
}

interface OthersOff {
  count: number;
  names: string[];
}

type LoadState = "loading" | "ready" | "notfound" | "answered" | "done" | "error";

export default function BossResponsePage() {
  const router = useRouter();
  const token = typeof router.query.token === "string" ? router.query.token : null;

  const [request, setRequest] = useState<BossRequest | null>(null);
  const [others, setOthers] = useState<OthersOff | null>(null);
  const [state, setState] = useState<LoadState>("loading");
  const [showReject, setShowReject] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!token) return; // wait for router hydration
    let cancelled = false;
    setState("loading");
    fetch(`/api/requests/by-token/${encodeURIComponent(token)}`)
      .then(async (res) => {
        const data = await res.json();
        if (cancelled) return;
        if (res.status === 404) {
          setState("notfound");
          return;
        }
        if (!res.ok) throw new Error(data.error ?? "Failed to load request");
        setRequest(data.request);
        setOthers(data.othersOff ?? { count: 0, names: [] });
        setState(data.request.status !== "pending" ? "answered" : "ready");
      })
      .catch(() => {
        if (!cancelled) setState("error");
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  async function decide(decision: "approved" | "rejected", withNote?: string) {
    if (!token || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/requests/by-token/${encodeURIComponent(token)}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ decision, note: withNote || undefined }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (res.status === 409) {
          // Already decided (double tap or answered elsewhere) — show that.
          if (request) setState("answered");
          setBusy(false);
          return;
        }
        throw new Error(data.error ?? "Failed to send response");
      }
      setRequest((r) =>
        r
          ? {
              ...r,
              status: decision,
              boss_note: withNote || null,
              responded_at: data.request?.responded_at ?? new Date().toISOString(),
            }
          : r,
      );
      setState("done");
    } catch (e: any) {
      setError(e.message ?? "Network error");
      setBusy(false);
    }
  }

  const buttonsDisabled = busy || state !== "ready";

  return (
    <main className="container boss-page">
      {state === "loading" && <p className="subtitle">Loading…</p>}

      {state === "notfound" && (
        <div className="card" style={{ textAlign: "center" }}>
          <h1>Link not valid</h1>
          <p>This link is invalid or has expired. Please ask the student to send a new request.</p>
        </div>
      )}

      {state === "error" && (
        <div className="card" style={{ textAlign: "center" }}>
          <h1>Something went wrong</h1>
          <div className="error">Couldn't load this request. Check your connection and refresh.</div>
          <button className="btn" onClick={() => token && router.reload()}>
            Try again
          </button>
        </div>
      )}

      {request && (state === "ready" || state === "answered" || state === "done") && (
        <>
          <h1>Time-off request</h1>
          <p className="subtitle">
            From your staff member {request.studentName}
          </p>

          <div className="card">
            <p className="boss-date">
              <strong>{formatMyDate(request.request_date)}</strong>
            </p>
            <p>
              <strong>Reason:</strong> {request.reason}
            </p>
            <p className="boss-message">{request.message}</p>
          </div>

          {others && (
            <div
              className="card boss-others"
              aria-label={others.count > 0 ? `${others.count} others already off that day` : "No one else is off that day"}
            >
              {others.count > 0 ? (
                <p>
                  ⚠️ <strong>{others.count} others already off that day</strong>
                  {others.names.length > 0 && <> ({others.names.join(", ")})</>}
                </p>
              ) : (
                <p>No one else is off that day.</p>
              )}
            </div>
          )}

          {new Date(`${request.request_date}T23:59:59+08:00`) < new Date() && (
            <div className="card boss-past-notice">Notice: this date has already passed.</div>
          )}

          {(state === "answered" || state === "done") && (
            <div className="card" style={{ textAlign: "center" }} role="status">
              <p>
                {state === "done"
                  ? request.status === "approved"
                    ? "✓ Approved! The student has been updated."
                    : "✕ Rejected. The student has been updated."
                  : `You already responded: ${request.status}`}
              </p>
              {(state === "answered" || state === "done") && (
                <p className="subtitle">
                  {state === "answered" && request.responded_at
                    ? `on ${formatMyDateTime(request.responded_at)}`
                    : `just now`}
                </p>
              )}
              {request.boss_note && <p style={{ fontStyle: "italic" }}>“{request.boss_note}”</p>}
              <Link href={`/r/${encodeURIComponent(token ?? "")}/summary`} className="boss-summary-link">
                View approved off days this month →
              </Link>
            </div>
          )}

          {state === "ready" && (
            <div className="card">
              {!showReject && (
                <>
                  <button
                    className="btn btn-approve"
                    disabled={buttonsDisabled}
                    aria-label="Approve this time-off request"
                    onClick={() => decide("approved")}
                  >
                    ✓ Approve
                  </button>
                  <button
                    className="btn btn-reject"
                    disabled={buttonsDisabled}
                    aria-label="Can't approve this request"
                    onClick={() => setShowReject(true)}
                  >
                    ✕ Can't
                  </button>
                </>
              )}
              {showReject && (
                <>
                  <label htmlFor="boss-note">Reason (optional)</label>
                  <textarea
                    id="boss-note"
                    style={{ minHeight: 80 }}
                    placeholder="e.g. Too short-staffed that day"
                    maxLength={500}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                  />
                  <button
                    className="btn btn-reject"
                    disabled={buttonsDisabled}
                    aria-label="Confirm you can't approve this request"
                    onClick={() => decide("rejected", note)}
                  >
                    ✕ Confirm can't approve
                  </button>
                  <button
                    className="boss-cancel"
                    disabled={busy}
                    onClick={() => setShowReject(false)}
                  >
                    Back
                  </button>
                </>
              )}
              {error && <div className="error">{error}</div>}
            </div>
          )}
        </>
      )}
    </main>
  );
}
