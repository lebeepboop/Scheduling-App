import { APP_NAME, APP_TAGLINE } from "@/lib/app-name";
import { Mascot } from "@/components/ui";
import styles from "@/pages/r/boss.module.css";

// Shared header for the public pages (/r/[token], summary, /c/[token]):
// the sun mascot, the name, and what this is — instead of a bare grey label.
export function PublicBrand() {
  return (
    <div className={styles.publicBrand}>
      <Mascot size={44} />
      <div className={styles.publicBrandText}>
        <span className={styles.publicBrandName}>{APP_NAME}</span>
        <span className={styles.publicBrandTag}>{APP_TAGLINE}</span>
      </div>
    </div>
  );
}
