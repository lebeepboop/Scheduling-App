import { useEffect, useId, useState, type ReactNode } from "react";
import { formatMyDate } from "@/lib/boss-side";
import { findClashes } from "@/lib/clash";
import { mytTodayIso } from "@/lib/dates";
import { formatDayLong, monthOf } from "@/lib/month-grid";
import type { Event } from "@/lib/types";
import { useMonthEvents } from "@/lib/use-month-events";
import { EventItem, Icon } from "@/components/ui";
import { MonthCalendar } from "./MonthCalendar";
import s from "./DayPicker.module.css";

/**
 * Date field that opens our own calendar and shows what the student has on
 * the day they tap. If their events can't load, picking a date still works.
 */
export function DayPicker({
  label,
  token,
  value,
  onChange,
  min,
  trailing,
}: {
  label: string;
  token: string;
  /** YYYY-MM-DD, "" = not picked yet */
  value: string;
  /** Also gives what is on that day. */
  onChange: (iso: string, dayEvents: Event[]) => void;
  min?: string;
  /** Right side of each event on the picked day, e.g. a button. */
  trailing?: (event: Event, dayEvents: Event[]) => ReactNode;
}) {
  const id = useId();
  const [open, setOpen] = useState(!value);
  const [month, setMonth] = useState(monthOf(value || mytTodayIso()));
  const { events, state } = useMonthEvents(open ? token : null, month);

  // Shifts the boss already approved off aren't clashes. Optional: if this
  // fails, the picker still works.
  const [approvedOff, setApprovedOff] = useState<string[]>([]);
  useEffect(() => {
    let cancelled = false;
    fetch("/api/requests/roster-check", { headers: { Authorization: `Bearer ${token}` } })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data) setApprovedOff(data.approvedOffShiftIds ?? []);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [token]);
  const clashes = findClashes(events.filter((e) => !approvedOff.includes(e.id!)));
  const clashDates = new Set(clashes.flatMap((c) => [c.classEvent.date, c.shiftEvent.date]));
  const onDay = (iso: string) =>
    events.filter((e) => e.date === iso).sort((a, b) => a.start_time.localeCompare(b.start_time));

  return (
    <div className={s.field}>
      <span id={`${id}-label`} className={s.label}>
        {label}
      </span>
      <button
        id={`${id}-value`}
        type="button"
        className={s.value}
        aria-labelledby={`${id}-label ${id}-value`}
        aria-expanded={open}
        onClick={() => {
          if (!open && value) setMonth(monthOf(value));
          setOpen(!open);
        }}
      >
        {value ? formatMyDate(value) : "Pick a day"}
        <Icon name="calendar" size={18} />
      </button>
      {open && (
        <div className={s.panel}>
          <MonthCalendar
            month={month}
            onMonthChange={setMonth}
            selected={value}
            onSelect={(iso) => onChange(iso, onDay(iso))}
            events={events}
            clashDates={clashDates}
            min={min}
            busy={state === "loading"}
          />
          {value && monthOf(value) === month && (
            <div className={s.dayEvents} aria-live="polite">
              <p className={s.dayTitle}>{formatDayLong(value)}</p>
              {state === "error" ? (
                <p className={s.empty}>We couldn&apos;t load what you have that day. You can still pick it.</p>
              ) : onDay(value).length === 0 ? (
                <p className={s.empty}>{state === "loading" ? "Loading…" : "Nothing on your calendar that day."}</p>
              ) : (
                onDay(value).map((e) => (
                  <EventItem
                    key={e.id}
                    kind={e.kind}
                    title={e.title}
                    start={e.start_time}
                    end={e.end_time}
                    location={e.location}
                    meta={approvedOff.includes(e.id!) && <span>Approved off</span>}
                    trailing={trailing?.(e, onDay(value))}
                  />
                ))
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
