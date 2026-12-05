import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { Icon, type IconName } from "./Icon";
import s from "./ui.module.css";

/** Circular progress ring with an icon in the middle. progress: 0–1. */
export function StatRing({
  progress,
  icon,
  color = "var(--accent)",
  size = 44,
}: {
  progress: number;
  icon: IconName;
  color?: string;
  size?: number;
}) {
  const stroke = 3.5;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const p = Math.max(0, Math.min(1, Number.isFinite(progress) ? progress : 0));
  return (
    <div className={s.ring} style={{ width: size, height: size }}>
      <svg width={size} height={size} aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} fill="var(--surface-2)" stroke="var(--surface-3)" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          className={s.ringArc}
          strokeDasharray={c}
          strokeDashoffset={c * (1 - p)}
          style={{ "--c": `${c}px` } as CSSProperties}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </svg>
      <span className={s.ringIcon}>
        <Icon name={icon} size={18} />
      </span>
    </div>
  );
}

/** Ring + big number + unit, e.g. "3,548 steps". */
export function StatCard({
  icon,
  value,
  unit,
  label,
  progress = 0,
  color,
  href,
}: {
  icon: IconName;
  value: ReactNode;
  unit?: string;
  /** Small grey line under the number. */
  label?: string;
  progress?: number;
  color?: string;
  href?: string;
}) {
  const body = (
    <>
      <StatRing progress={progress} icon={icon} color={color} />
      <div>
        <p className={s.statValue}>
          {value}
          {unit && <span className={s.statUnit}>{unit}</span>}
        </p>
        {label && <p className={s.statLabel}>{label}</p>}
      </div>
    </>
  );
  return href ? (
    <Link href={href} className={s.statCard}>
      {body}
    </Link>
  ) : (
    <div className={s.statCard}>{body}</div>
  );
}

/** Three StatCards side by side. */
export function StatRow({ children }: { children: ReactNode }) {
  return <div className={s.statRow}>{children}</div>;
}
