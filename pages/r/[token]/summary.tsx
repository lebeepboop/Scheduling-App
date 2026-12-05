import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/router";
import { formatMyDate, mytCurrentMonth, MONTH_RE } from "@/lib/boss-side";

// Roster summary — public, no login. Reached via the link on the approval
// page; the same token scopes the data to this boss only. Calls only
// GET /api/requests/summary?token=...&month=YYYY-MM.

interface SummaryDay {
  date: string;
  names: string[];
}

interface Summary {
  month: string;
  total: number;
  days: SummaryDay[];
}

type State = "loading" | "ready" | "notfound" | "error";

export default function RosterSummaryPage() {
  const router = useRouter();
  const token = typeof router.query.token === "string" ? router.query.token : null;

  const [month, setMonth] = useState<string>("");
  const [summary, setSummary] = useState<Summary | null>(null);
  const [state, setState] = useState<State>("loading");
  const [error, setError] = useState<string | null>(null);

  // Default to the current Asia/Kuala_Lumpur month once mounted.
  useEffect(() => {
    setMonth(mytCurrentMonth());
  }, []);

  useEffect(() => {
    if (!token || !month) return;
    let cancelled = false;
    setState("loading");
    fetch(
      `/api/requests/summary?token=${encodeURIComponent(token)}&month=${encodeURIComponent(month)}`,
    )
      .then(async (res) => {
        const data = await res.json();
        if (cancelled) return;
        if (res.status === 404) {
          setState("notfound");
          return;
        }
        if (!res.ok) throw new Error(data.error ?? "Failed to load summary");
        setSummary(data);
        setState("ready");
      })
      .catch((e: Error) => {
        if (cancelled) return;
        setError(e.message);
        setState("error");
      });
    return () => {
      cancelled = true;
    };
  }, [token, month]);

  return (
    <main className="container boss-page">
      {state === "loading" && <p className="subtitle">Loading…</p>}

      {state === "notfound" && (
        <div className="card" style={{ textAlign: "center" }}>
          <h1>Link not valid</h1>
          <p>This link is invalid or has expired.</p>
        </div>
      )}

      {state === "error" && (
        <div className="card">
          <h1>Something went wrong</h1>
          <div className="error">{error ?? "Please try again later."}</div>
          <button className="btn" onClick={() => token && router.reload()}>
            Try again
          </button>
        </div>
      )}

      {state === "ready" && summary && (
        <>
          <h1>Approved off days</h1>
          <p className="subtitle">Your team's time off for this month</p>

          <div className="card">
            <label htmlFor="month-input">Month</label>
            <input
              id="month-input"
              type="month"
              className="boss-month-input"
              value={month}
              min="2020-01"
              max="2030-12"
              onChange={(e) => {
                const v = e.target.value;
                if (MONTH_RE.test(v)) setMonth(v);
              }}
            />
            <p className="boss-total" role="status">
              <strong>Total: {summary.total} approved day{summary.total === 1 ? "" : "s"}</strong>
            </p>
          </div>

          <div className="card">
            {summary.days.length === 0 ? (
              <p>No approved off days this month.</p>
            ) : (
              <ul className="boss-summary-list">
                {summary.days.map((day) => (
                  <li key={day.date} className="event-row">
                    <span>{formatMyDate(day.date)}</span>
                    <span>{day.names.join(", ")}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <Link href={`/r/${encodeURIComponent(token ?? "")}`} className="boss-summary-link">
            ← Back to latest request
          </Link>
        </>
      )}
    </main>
  );
}
