import { Icon } from "./Icon";
import s from "./ui.module.css";

// Tags always carry an icon + word, so meaning never relies on colour alone.

export function KindTag({ kind }: { kind: "class" | "shift" }) {
  return kind === "class" ? (
    <span className={`${s.tag} ${s.tagClass}`}>
      <Icon name="book" size={13} strokeWidth={2} />
      Class
    </span>
  ) : (
    <span className={`${s.tag} ${s.tagShift}`}>
      <Icon name="briefcase" size={13} strokeWidth={2} />
      Shift
    </span>
  );
}

export type RequestStatus = "pending" | "approved" | "rejected";

const STATUS = {
  pending: { cls: s.tagPending, icon: "clock", label: "Pending" },
  approved: { cls: s.tagApproved, icon: "check", label: "Approved" },
  rejected: { cls: s.tagRejected, icon: "x", label: "Declined" },
} as const;

export function StatusPill({ status }: { status: RequestStatus }) {
  const v = STATUS[status];
  return (
    <span className={`${s.tag} ${v.cls}`}>
      <Icon name={v.icon} size={13} strokeWidth={2.2} />
      {v.label}
    </span>
  );
}

export function ClashTag() {
  return (
    <span className={`${s.tag} ${s.tagClash}`}>
      <Icon name="alert" size={13} strokeWidth={2} />
      Clash
    </span>
  );
}
