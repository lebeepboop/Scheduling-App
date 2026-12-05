import Link from "next/link";
import type { ReactNode } from "react";
import { Icon, type IconName } from "./Icon";
import s from "./ui.module.css";

/** Horizontal, swipeable row of tiles (the "Categories" row). */
export function TileRow({ children, label }: { children: ReactNode; label?: string }) {
  return (
    <div className={s.tileRow} role="list" aria-label={label}>
      {children}
    </div>
  );
}

/** Square shortcut: icon + label. Give `href` to navigate or `onClick` for an action. */
export function Tile({
  icon,
  label,
  href,
  onClick,
  badge,
}: {
  icon: IconName;
  label: string;
  href?: string;
  onClick?: () => void;
  /** Small orange count in the corner, e.g. pending requests. Hidden when 0. */
  badge?: number;
}) {
  const inner = (
    <>
      {!!badge && <span className={s.tileDot}>{badge}</span>}
      <Icon name={icon} size={26} strokeWidth={1.5} />
      <span className={s.tileLabel}>{label}</span>
    </>
  );
  return (
    <div role="listitem" style={{ display: "contents" }}>
      {href ? (
        <Link href={href} className={s.tile}>
          {inner}
        </Link>
      ) : (
        <button type="button" className={s.tile} onClick={onClick}>
          {inner}
        </button>
      )}
    </div>
  );
}
