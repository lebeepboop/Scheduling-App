import type { ReactNode } from "react";
import { Button } from "./Button";
import { Icon, type IconName } from "./Icon";
import s from "./ui.module.css";

// Every page needs loading, empty and error states. These are them.

const ALERT = {
  error: { cls: s.alertError, icon: "alert" },
  warning: { cls: s.alertWarning, icon: "alert" },
  success: { cls: s.alertSuccess, icon: "check" },
  info: { cls: s.alertInfo, icon: "bell" },
} as const;

export function Alert({
  tone = "error",
  title,
  children,
  action,
}: {
  tone?: keyof typeof ALERT;
  title?: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
}) {
  const v = ALERT[tone];
  return (
    <div className={`${s.alert} ${v.cls}`} role={tone === "error" ? "alert" : "status"}>
      <Icon name={v.icon} size={18} />
      <div className={s.alertBody}>
        {title && <p className={s.alertTitle}>{title}</p>}
        {children && <div>{children}</div>}
        {action && <div className={s.alertAction}>{action}</div>}
      </div>
    </div>
  );
}

/** Error with a "Try again" button. */
export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <Alert
      tone="error"
      title="Something went wrong"
      action={
        onRetry && (
          <Button size="sm" variant="ghost" icon="refresh" onClick={onRetry}>
            Try again
          </Button>
        )
      }
    >
      {message}
    </Alert>
  );
}

export function EmptyState({
  icon = "calendar",
  title,
  body,
  action,
}: {
  icon?: IconName;
  title: ReactNode;
  body?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className={s.empty}>
      <span className={s.emptyIcon}>
        <Icon name={icon} size={22} />
      </span>
      <p className={s.emptyTitle}>{title}</p>
      {body && <p className={s.emptyBody}>{body}</p>}
      {action}
    </div>
  );
}

/** Grey shimmering placeholders while data loads. */
export function Skeleton({ height = 64, count = 1 }: { height?: number; count?: number }) {
  return (
    <div aria-hidden>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className={s.skeleton} style={{ height }} />
      ))}
    </div>
  );
}

export function Loading({ label = "Loading…" }: { label?: string }) {
  return (
    <div className={s.loadingLine} role="status">
      <span className={s.spinner} aria-hidden />
      {label}
    </div>
  );
}
