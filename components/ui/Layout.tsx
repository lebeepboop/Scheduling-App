import Link from "next/link";
import { useRouter } from "next/router";
import { useEffect, useState, type ReactNode } from "react";
import { Icon, type IconName } from "./Icon";
import { RevealText } from "./Motion";
import s from "./ui.module.css";

/* ------------------------------------------------------------------ */
/* AppShell: wrap every page in this.                                  */
/* ------------------------------------------------------------------ */

export function AppShell({
  children,
  nav = true,
}: {
  children: ReactNode;
  /** Bottom navigation for the student. Turn off for the boss page / sign-in. */
  nav?: boolean;
}) {
  return (
    <>
      <main className={`${s.shell} ${nav ? s.shellWithNav : ""}`}>{children}</main>
      {nav && <BottomNav />}
    </>
  );
}

/** Add a module's page here to put it in the bottom bar (max 5). */
export const NAV_ITEMS: { href: string; label: string; icon: IconName; match?: string[] }[] = [
  { href: "/", label: "Home", icon: "home" },
  { href: "/calendar", label: "Calendar", icon: "calendar" },
  { href: "/import", label: "Import", icon: "upload", match: ["/review"] },
  { href: "/requests", label: "Requests", icon: "inbox", match: ["/requests/new", "/cover/new"] },
];

// Each page mounts its own nav, so remember where the indicator was
// to slide it from the previous tab to the new one.
let lastNavIndex: number | null = null;

export function BottomNav() {
  const { pathname } = useRouter();
  const activeIndex = NAV_ITEMS.findIndex(
    (item) => pathname === item.href || (item.match ?? []).includes(pathname),
  );
  const [pos, setPos] = useState(lastNavIndex ?? activeIndex);
  useEffect(() => {
    const id = requestAnimationFrame(() => setPos(activeIndex));
    lastNavIndex = activeIndex;
    return () => cancelAnimationFrame(id);
  }, [activeIndex]);

  return (
    <nav className={s.bottomNav} aria-label="Main">
      <div className={s.bottomNavInner}>
        {activeIndex >= 0 && pos >= 0 && (
          <span
            className={s.navIndicator}
            aria-hidden
            style={{
              width: `calc((100% - 12px) / ${NAV_ITEMS.length})`,
              transform: `translateX(${pos * 100}%)`,
            }}
          />
        )}
        {NAV_ITEMS.map((item, i) => {
          const active = i === activeIndex;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`${s.navItem} ${active ? s.navItemActive : ""}`}
              aria-current={active ? "page" : undefined}
            >
              <Icon name={item.icon} size={21} />
              {item.label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}

/* ------------------------------------------------------------------ */
/* Headers                                                             */
/* ------------------------------------------------------------------ */

/** "Welcome back, Aina" row with avatar and optional actions on the right. */
export function Greeting({
  name,
  hello = "Welcome back",
  actions,
}: {
  name: string;
  hello?: string;
  actions?: ReactNode;
}) {
  const initial = name.trim().charAt(0).toUpperCase() || "?";
  return (
    <header className={s.greeting}>
      <div className={s.avatar} aria-hidden>
        {initial}
      </div>
      <div className={s.greetingText}>
        <p className={s.greetingHello}>{hello}</p>
        <p className={s.greetingName}>{name}</p>
      </div>
      {actions && <div className={s.greetingActions}>{actions}</div>}
    </header>
  );
}

/** Small chip with an icon and a number, e.g. pending requests. */
export function CountChip({ icon, count, label, href }: { icon: IconName; count: number; label: string; href?: string }) {
  const content = (
    <>
      <Icon name={icon} size={16} />
      {count}
    </>
  );
  return href ? (
    <Link href={href} className={s.countChip} aria-label={`${count} ${label}`}>
      {content}
    </Link>
  ) : (
    <span className={s.countChip} aria-label={`${count} ${label}`}>
      {content}
    </span>
  );
}

/** Title + subtitle at the top of an inner page. `action` sits top-right. */
export function PageHeader({
  title,
  subtitle,
  action,
  back,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  action?: ReactNode;
  /** Back button: a path, e.g. "/requests", or a function for a step inside the page. */
  back?: string | (() => void);
}) {
  return (
    <header className={s.pageHeader}>
      {(back || action) && (
        <div className={s.pageHeaderTop}>
          {typeof back === "string" ? (
            <Link href={back} className={s.backBtn}>
              <Icon name="chevronLeft" />
              Back
            </Link>
          ) : back ? (
            <button type="button" className={s.backBtn} onClick={back}>
              <Icon name="chevronLeft" />
              Back
            </button>
          ) : (
            <span />
          )}
          {action}
        </div>
      )}
      <h1 className={s.pageTitle}>
        <RevealText>{title}</RevealText>
      </h1>
      {subtitle && <p className={s.pageSubtitle}>{subtitle}</p>}
    </header>
  );
}

/** A titled block with an optional "See all ›" link. */
export function Section({
  title,
  linkLabel = "See all",
  href,
  children,
}: {
  title: ReactNode;
  linkLabel?: string;
  href?: string;
  children: ReactNode;
}) {
  return (
    <section className={s.section}>
      <div className={s.sectionHeader}>
        <h2 className={s.sectionTitle}>{title}</h2>
        {href && (
          <Link href={href} className={s.sectionLink}>
            {linkLabel}
            <Icon name="chevronRight" size={16} />
          </Link>
        )}
      </div>
      {children}
    </section>
  );
}
