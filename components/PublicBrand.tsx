import { APP_NAME, APP_TAGLINE } from "@/lib/app-name";
import type { AccountHome } from "@/lib/use-account-home";
import { Button, Mascot } from "@/components/ui";
import styles from "@/pages/r/boss.module.css";

// Shared header for the public pages (/r/[token], summary, /c/[token], join):
// the sun mascot, the name, and what this is. People who are signed in also
// get a way back into the app.
export function PublicBrand({ home }: { home?: AccountHome | null }) {
  return (
    <div className={styles.publicBrand}>
      <Mascot size={44} />
      <div className={styles.publicBrandText}>
        <span className={styles.publicBrandName}>{APP_NAME}</span>
        <span className={styles.publicBrandTag}>{APP_TAGLINE}</span>
      </div>
      {home && (
        <Button size="sm" variant="ghost" icon="chevronLeft" href={home.href} style={{ marginLeft: "auto", flexShrink: 0 }}>
          {home.label}
        </Button>
      )}
    </div>
  );
}
