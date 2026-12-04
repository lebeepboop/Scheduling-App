import { useEffect, useState } from "react";
import { useRouter } from "next/router";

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
    <div className="container">
      {state === "loading" && <p>Loading…</p>}

      {state === "notfound" && (
        <div className="card" style={{ textAlign: "center" }}>
          <p>This link is invalid or has expired.</p>
        </div>
      )}

      {state === "error" && (
        <div className="card">
          <div className="error">Something went wrong. Please try again later.</div>
        </div>
      )}

      {request && state !== "notfound" && (
        <>
          <h1>Time-off request</h1>
          <div className="card">
            <p>
              <strong>Date:</strong> {request.request_date}
            </p>
            <p>
              <strong>From:</strong> {request.boss_name}
            </p>
            <p>
              <strong>Reason:</strong> {request.reason}
            </p>
            <p style={{ whiteSpace: "pre-wrap", color: "#444" }}>{request.message}</p>
          </div>

          {state === "answered" && (
            <div className="card" style={{ textAlign: "center" }}>
              <p>
                You already responded: <strong>{request.status}</strong>
              </p>
              {request.boss_note && <p style={{ fontStyle: "italic" }}>“{request.boss_note}”</p>}
            </div>
          )}

          {state === "ready" && (
            <div className="card">
              <textarea
                style={{ minHeight: 80 }}
                placeholder="Note (optional)"
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
              {error && <div className="error">{error}</div>}
              <button className="btn" onClick={() => decide("approved")} disabled={busy}>
                ✓ Approve
              </button>
              <button
                className="btn"
                style={{ background: "#b3261e", marginTop: 8 }}
                onClick={() => decide("rejected")}
                disabled={busy}
              >
                ✕ Reject
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
