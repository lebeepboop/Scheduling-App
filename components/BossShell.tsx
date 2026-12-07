import Link from "next/link";
import { useRouter } from "next/router";
import { Icon, type IconName } from "@/components/ui";
import s from "@/components/ui/ui.module.css";

// The boss's own bottom bar: Home, Roster and Team. Students keep the
// student BottomNav from the UI kit.
const BOSS_NAV_ITEMS: { href: string; label: string; icon: IconName }[] = [
  { href: "/boss", label: "Home", icon: "home" },
  { href: "/boss/roster", label: "Roster", icon: "calendar" },
  { href: "/boss/team", label: "Team", icon: "user" },
];

export function BossNav() {
  const { pathname } = useRouter();
  return (
    <nav className={s.bottomNav} aria-label="Boss">
      <div className={s.bottomNavInner}>
        {BOSS_NAV_ITEMS.map((item) => {
          // Highlight only the current page — /boss/team must not light up Home.
          const active = pathname === item.href;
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

/** Shell for boss account pages: no student nav, boss nav instead. */
export function BossShell({ children }: { children: React.ReactNode }) {
  return (
    <>
      <main className={`${s.shell} ${s.shellWithNav}`}>{children}</main>
      <BossNav />
    </>
  );
}
