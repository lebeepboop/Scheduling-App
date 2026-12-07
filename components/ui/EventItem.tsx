import type { ReactNode } from "react";
import { formatTime12h } from "@/lib/dates";
import { Icon } from "./Icon";
import { ClashTag, KindTag } from "./Tags";
import s from "./ui.module.css";

/**
 * One class or shift in a list. Matches the Event shape in lib/types.ts:
 *   <EventItem kind={e.kind} title={e.title} start={e.start_time} end={e.end_time} location={e.location} />
 */
export function EventItem({
  kind,
  title,
  start,
  end,
  location,
  clash,
  meta,
  trailing,
}: {
  kind: "class" | "shift";
  title: string;
  /** HH:MM, 24h. "" = not known yet */
  start: string;
  end: string;
  location?: string | null;
  clash?: boolean;
  /** Extra text in the meta line, e.g. a day name. */
  meta?: ReactNode;
  /** Right side: a delete button, checkbox, etc. */
  trailing?: ReactNode;
}) {
  const bar = clash ? s.eventBarClash : kind === "class" ? s.eventBarClass : s.eventBarShift;
  return (
    <div className={s.eventItem}>
      <div className={s.eventTime}>
        <span>{start ? formatTime12h(start) : "?"}</span>
        <span className={s.eventTimeEnd}>{end ? formatTime12h(end) : "?"}</span>
      </div>
      <span className={`${s.eventBar} ${bar}`} aria-hidden />
      <div className={s.eventMain}>
        <span className={s.eventTitle}>{title}</span>
        <span className={s.eventMeta}>
          <KindTag kind={kind} />
          {clash && <ClashTag />}
          {meta}
          {location && (
            <span className={s.eventLocation}>
              <Icon name="pin" size={13} />
              {location}
            </span>
          )}
        </span>
      </div>
      {trailing}
    </div>
  );
}
