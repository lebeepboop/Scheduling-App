import { useEffect, useState } from "react";
import { monthWeeks } from "./month-grid";
import { addDaysIso } from "./dates";
import type { Event } from "./types";

/**
 * The student's events for every day the month calendar shows, plus a day on
 * each side so overnight clashes at the edges are found. Events stay on screen
 * while the next month loads.
 */
export function useMonthEvents(token: string | null, month: string, reload = 0) {
  const [events, setEvents] = useState<Event[]>([]);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState<string | null>(null);
  const days = monthWeeks(month).flat();
  const from = addDaysIso(days[0], -1);
  const to = addDaysIso(days[days.length - 1], 1);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    setState("loading");
    setError(null);
    fetch(`/api/events?from=${from}&to=${to}`, { headers: { Authorization: `Bearer ${token}` } })
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? "Failed to load events");
        if (cancelled) return;
        setEvents(data.events);
        setState("ready");
      })
      .catch((e) => {
        if (cancelled) return;
        setError(e.message);
        setState("error");
      });
    return () => {
      cancelled = true;
    };
  }, [token, from, to, reload]);

  return { events, setEvents, state, error, from, to };
}
