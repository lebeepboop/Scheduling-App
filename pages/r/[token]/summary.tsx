import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/router";
import {
  AppShell,
  Button,
  Card,
  EmptyState,
  ErrorState,
  PageHeader,
  Skeleton,
  TextInput,
  ui,
} from "@/components/ui";
import { formatMyDate, mytCurrentMonth, MONTH_RE } from "@/lib/boss-side";
import { useAccountHome } from "@/lib/use-account-home";
import { PublicBrand } from "@/components/PublicBrand";
import styles from "../boss.module.css";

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

  const home = useAccountHome();
  const [month, setMonth] = useState<string>("");
  const [summary, setSummary] = useState<Summary | null>(null);
  const [state, setState] = useState<State>("loading");
  const [error, setError] = useState<string | null>(null);

  // Open on ?month=YYYY-MM when valid; otherwise the current MYT month.
  // Wait for router.isReady so the query exists on a hard refresh.
  useEffect(() => {
    if (!router.isReady) return;
    if (month) return; // user (or the URL init) already chose a month
    const q = router.query.month;
    if (typeof q === "string" && MONTH_RE.test(q)) {
      setMonth(q);
    } else {
      setMonth(mytCurrentMonth());
    }
  }, [router.isReady, router.query.month, month]);

  const load = useCallback(
    async (signalCancelled: () => boolean) => {
      if (!token || !month) return;
      setState("loading");
      setError(null);
      try {
        const res = await fetch(
          `/api/requests/summary?token=${encodeURIComponent(token)}&month=${encodeURIComponent(month)}`,
        );
        const data = await res.json();
        if (signalCancelled()) return;
        if (res.status === 404) {
          setState("notfound");
          return;
        }
        if (!res.ok) throw new Error(data.error ?? "Failed to load summary");
        setSummary(data);
        setState("ready");
      } catch (e) {
        if (signalCancelled()) return;
        setError(e instanceof Error ? e.message : "Network error");
        setState("error");
      }
    },
    [token, month],
  );

  useEffect(() => {
    let cancelled = false;
    const cancelledNow = () => cancelled;
    void load(cancelledNow);
    return () => {
      cancelled = true;
    };
  }, [token, month, load]);

  return (
    <AppShell nav={false}>
      <PublicBrand home={home} />
      <PageHeader
        title={<>Approved <em>off days</em></>}
        subtitle="Your team's time off for this month"
        back={token ? `/r/${encodeURIComponent(token)}` : undefined}
      />

      {state === "loading" && <Skeleton height={72} count={3} />}

      {state === "notfound" && (
        <EmptyState
          icon="x"
          title="This link doesn't work"
          body="It may be wrong or expired. Ask your staff member to send a new one."
        />
      )}

      {state === "error" && (
        <ErrorState message={error ?? "Please try again later."} onRetry={() => void load(() => false)} />
      )}

      {state === "ready" && summary && (
        <>
          <Card>
            <TextInput
              label="Month"
              id="month-input"
              type="month"
              value={month}
              min="2020-01"
              max="2030-12"
              onChange={(e) => {
                const v = e.target.value;
                if (MONTH_RE.test(v)) setMonth(v);
              }}
            />
            <p role="status">
              <strong>
                Total: {summary.total} approved day{summary.total === 1 ? "" : "s"}
              </strong>
            </p>
          </Card>

          <Card tight>
            {summary.days.length === 0 ? (
              <EmptyState
                title="Nothing approved this month"
                body="Days your staff is approved off will appear here once you approve requests."
              />
            ) : (
              <ul className={styles.summaryList}>
                {summary.days.map((day) => (
                  <li key={day.date} className={styles.summaryRow}>
                    <span>{formatMyDate(day.date)}</span>
                    <span className={ui.muted}>{day.names.join(", ")}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          {token && (
            <Button variant="ghost" href={`/r/${encodeURIComponent(token)}`}>
              Back to the request
            </Button>
          )}
        </>
      )}
    </AppShell>
  );
}
