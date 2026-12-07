import { Alert, Button } from "@/components/ui";
import { formatMyDate } from "@/lib/boss-side";
import { formatApprovalDate } from "@/lib/remind-message";
import { formatRange } from "@/lib/dates";
import type { ForgottenShift } from "@/lib/roster-check";

// "Your boss forgot" warnings, shared by Home and Calendar. The student can
// send a WhatsApp reminder, or dismiss the warning ("Not this job") when the
// shift belongs to another job or an old re-imported roster.

export function forgottenKey(f: ForgottenShift): string {
  return `${f.request_id}:${f.event_id}`;
}

export function ForgottenShifts({
  items,
  onRemind,
  onDismiss,
  remindingId,
}: {
  items: ForgottenShift[];
  onRemind: (f: ForgottenShift) => void;
  onDismiss: (f: ForgottenShift) => void;
  remindingId: string | null;
}) {
  if (items.length === 0) return null;
  return (
    <>
      {items.map((f) => (
        <Alert
          key={forgottenKey(f)}
          tone="warning"
          title={`You're rostered on ${formatMyDate(f.date)} (${formatRange(f.start_time, f.end_time)}), but ${f.boss_name} approved that day off on ${formatApprovalDate(f.responded_at)}.`}
        >
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 8 }}>
            <Button
              size="sm"
              variant="accent"
              icon="whatsapp"
              loading={remindingId === forgottenKey(f)}
              onClick={() => onRemind(f)}
            >
              Remind boss on WhatsApp
            </Button>
            <Button size="sm" variant="ghost" onClick={() => onDismiss(f)}>
              Not this job
            </Button>
          </div>
        </Alert>
      ))}
    </>
  );
}
