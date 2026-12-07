import { useEffect, useRef, type KeyboardEvent } from "react";
import { formatMonth } from "@/lib/boss-side";
import { formatTime12h, mytTodayIso } from "@/lib/dates";
import { addMonths, dayForKey, formatDayLong, monthOf, monthWeeks, WEEKDAYS } from "@/lib/month-grid";
import type { Event } from "@/lib/types";
import { IconButton } from "@/components/ui";
import s from "./MonthCalendar.module.css";

// The month calendar, used as the student's calendar and as a date picker.
// Classes are outlined and shifts are filled, with a key underneath, and every
// day is read out in words, so nothing depends on colour alone.

const MAX_CHIPS = 2;

function dayLabel(iso: string, events: Event[], clash: boolean, today: string): string {
  const count = (kind: string, one: string, many: string) => {
    const n = events.filter((e) => e.kind === kind).length;
    return n === 0 ? null : `${n} ${n === 1 ? one : many}`;
  };
  return [
    formatDayLong(iso),
    iso === today ? "today" : null,
    count("class", "class", "classes"),
    count("shift", "shift", "shifts"),
    events.length === 0 ? "free" : null,
    clash ? "clash" : null,
  ]
    .filter(Boolean)
    .join(", ");
}

export function MonthCalendar({
  month,
  onMonthChange,
  selected,
  onSelect,
  events,
  clashDates,
  min,
  busy,
}: {
  /** YYYY-MM */
  month: string;
  onMonthChange: (month: string) => void;
  /** YYYY-MM-DD, "" = nothing picked yet */
  selected: string;
  onSelect: (iso: string) => void;
  events: Event[];
  clashDates?: Set<string>;
  /** Days before this can't be picked. */
  min?: string;
  busy?: boolean;
}) {
  const today = mytTodayIso();
  const weeks = monthWeeks(month);
  const days = weeks.flat();
  const grid = useRef<HTMLDivElement>(null);
  const focusNext = useRef<string | null>(null);

  // After an arrow key, focus the new day, also when the month just changed.
  useEffect(() => {
    if (!focusNext.current) return;
    grid.current?.querySelector<HTMLButtonElement>(`[data-day="${focusNext.current}"]`)?.focus();
    focusNext.current = null;
  });

  function pick(iso: string) {
    if (min && iso < min) return;
    onSelect(iso);
    if (monthOf(iso) !== month) onMonthChange(monthOf(iso));
  }

  function onKeyDown(e: KeyboardEvent, iso: string) {
    const next = dayForKey(iso, e.key);
    if (!next) return;
    e.preventDefault();
    if (min && next < min) return;
    focusNext.current = next;
    pick(next);
  }

  // One day can be reached with Tab; the arrow keys do the rest.
  const usable = days.filter((d) => monthOf(d) === month && !(min && d < min));
  const tabStop = usable.includes(selected) ? selected : usable.includes(today) ? today : usable[0];

  return (
    <div className={s.calendar}>
      <div className={s.nav}>
        <IconButton
          icon="chevronLeft"
          label="Previous month"
          disabled={!!min && month <= monthOf(min)}
          onClick={() => onMonthChange(addMonths(month, -1))}
        />
        <strong className={s.month} aria-live="polite">
          {formatMonth(month)}
        </strong>
        <IconButton icon="chevronRight" label="Next month" onClick={() => onMonthChange(addMonths(month, 1))} />
      </div>

      <div className={s.week} aria-hidden>
        {WEEKDAYS.map((d) => (
          <span key={d} className={s.weekday}>
            {d}
          </span>
        ))}
      </div>

      <div ref={grid} role="group" aria-label={formatMonth(month)} aria-busy={busy || undefined} className={busy ? s.busy : undefined}>
        {weeks.map((week) => (
          <div key={week[0]} className={s.week}>
            {week.map((iso) => {
              const dayEvents = events
                .filter((e) => e.date === iso)
                .sort((a, b) => a.start_time.localeCompare(b.start_time));
              const clash = clashDates?.has(iso) ?? false;
              const shown = dayEvents.length > MAX_CHIPS ? MAX_CHIPS - 1 : MAX_CHIPS;
              const cls = [
                s.day,
                monthOf(iso) !== month ? s.other : "",
                iso === today ? s.today : "",
                iso === selected ? s.selected : "",
              ].join(" ");
              return (
                <button
                  key={iso}
                  type="button"
                  data-day={iso}
                  className={cls}
                  aria-label={dayLabel(iso, dayEvents, clash, today)}
                  aria-pressed={iso === selected}
                  aria-current={iso === today ? "date" : undefined}
                  tabIndex={iso === tabStop ? 0 : -1}
                  disabled={!!min && iso < min}
                  onClick={() => pick(iso)}
                  onKeyDown={(e) => onKeyDown(e, iso)}
                >
                  <span className={s.number}>{Number(iso.slice(8))}</span>
                  {clash && <span className={s.clash}>!</span>}
                  {dayEvents.slice(0, shown).map((e) => (
                    <span key={e.id} className={`${s.chip} ${e.kind === "class" ? s.chipClass : s.chipShift}`}>
                      {formatTime12h(e.start_time)}
                    </span>
                  ))}
                  {dayEvents.length > shown && <span className={s.more}>+{dayEvents.length - shown}</span>}
                </button>
              );
            })}
          </div>
        ))}
      </div>

      <p className={s.key} aria-hidden>
        <span className={`${s.chip} ${s.chipClass}`}>Class</span>
        <span className={`${s.chip} ${s.chipShift}`}>Shift</span>
        {clashDates && (
          <span className={s.keyClash}>
            <span className={s.clashInline}>!</span> Clash
          </span>
        )}
      </p>
    </div>
  );
}
