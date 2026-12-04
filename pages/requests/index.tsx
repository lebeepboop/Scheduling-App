import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/router";
import type { Session } from "@supabase/supabase-js";
import { supabaseBrowser } from "@/lib/supabase-browser";

// My Requests: the student's off-day requests filtered by status, with a
// "Nudge boss" button when a pending request is overdue (computed at read
// time by the API — no cron job).

interface RequestRow {
  id: string;
  request_date: string;
  reason: string;
  boss_name: string;
  status: "pending" | "approved" | "rejected";
  boss_note: string | null;
  nudge_count: number;
  overdue: boolean;
}

type StatusFilter = "pending" | "approved" | "rejected";

const STATUS_LABEL: Record<StatusFilter, string> = {
  pending: "Pending",
  approved: "Approved",
  rejected: "Rejected",
};

export default function MyRequestsPage() {
  const router = useRouter();
  const [session, setSession] = useState<Session | null>(null);
  const [requests, setRequests] = useState<RequestRow[]>([]);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<StatusFilter>("pending");
  const [nudgingId, setNudgingId] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    supabaseBrowser().auth.getSession().then(({ data }) => {
      if (!data.session) {
        router.replace(`/calendar?next=${encodeURIComponent("/requests")}`);
        return;
      }
      setSession(data.session);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!session) return;
    let cancelled = false;
    setState("loading");
    setError(null);
    fetch("/api/requests", {
      headers: { Authorization: `Bearer ${session.access_token}` },
    })
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? "Failed to load requests");
        if (!cancelled) {
          setRequests(data.requests);
          setState("ready");
        }
      })
      .catch((e) => {
        if (!cancelled) {
          setError(e.message);
          setState("error");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [session, reload]);

  async function nudge(req: RequestRow) {
    if (!session) return;
    setNudgingId(req.id);
    setError(null);
    try {
      const res = await fetch(`/api/requests/${req.id}/nudge`, {
        method: "POST",
        headers: { Authorization: `Bearer ${session.access_token}` },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Nudge failed");
      window.location.href = data.wa_url;
      setReload((r) => r + 1);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setNudgingId(null);
    }
  }

  if (!session) return <div className="container"><p>Loading…</p></div>;

  const visible = requests.filter((r) => r.status === filter);

  return (
    <div className="container">
      <h1>My requests</h1>
      <p className="subtitle">Off-day requests you sent to your boss.</p>

      <div className="tabs">
        {(Object.keys(STATUS_LABEL) as StatusFilter[]).map((s) => (
          <button
            key={s}
            className={`tab ${filter === s ? "active" : ""}`}
            onClick={() => setFilter(s)}
          >
            {STATUS_LABEL[s]} ({requests.filter((r) => r.status === s).length})
          </button>
        ))}
      </div>

      {state === "loading" && <div className="card">Loading…</div>}
      {state === "error" && (
        <div className="card">
          <div className="error">{error}</div>
          <button className="btn" onClick={() => setReload((r) => r + 1)}>Try again</button>
        </div>
      )}

      {state === "ready" && visible.length === 0 && (
        <div className="card" style={{ textAlign: "center", color: "#555" }}>
          No {STATUS_LABEL[filter].toLowerCase()} requests.
        </div>
      )}

      {state === "ready" &&
        visible.map((r) => (
          <div className="card" key={r.id}>
            <div style={{ display: "flex", justifyContent: "space-between" }}>
              <strong>{r.request_date}</strong>
              <span className={`badge ${r.status === "approved" ? "ok" : r.status === "rejected" ? "bad" : ""}`}>
                {r.status}
              </span>
            </div>
            <p style={{ margin: "8px 0 4px" }}>{r.reason}</p>
            <p style={{ margin: 0, color: "#555", fontSize: "0.85rem" }}>
              To {r.boss_name}
              {r.nudge_count > 0 ? ` · nudged ${r.nudge_count}×` : ""}
            </p>
            {r.boss_note && (
              <p style={{ margin: "8px 0 0", fontStyle: "italic" }}>Boss: {r.boss_note}</p>
            )}
            {r.status === "pending" && r.overdue && (
              <button
                className="btn"
                style={{ marginTop: 12 }}
                onClick={() => nudge(r)}
                disabled={nudgingId === r.id}
              >
                {nudgingId === r.id ? "Preparing…" : "Nudge boss"}
              </button>
            )}
          </div>
        ))}

      <Link href="/requests/new">
        <button className="btn">+ New request</button>
      </Link>
    </div>
  );
}
