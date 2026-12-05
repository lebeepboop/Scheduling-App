import type { HTMLAttributes, ReactNode } from "react";
import { RevealText } from "./Motion";
import s from "./ui.module.css";

/** Plain dark surface. `tight` for lists (less padding). */
export function Card({
  title,
  tight,
  className,
  children,
  ...rest
}: HTMLAttributes<HTMLDivElement> & { title?: ReactNode; tight?: boolean }) {
  return (
    <div className={`${s.card} ${tight ? s.cardTight : ""} ${className ?? ""}`} {...rest}>
      {title && <h3 className={s.cardTitle}>{title}</h3>}
      {children}
    </div>
  );
}

export type HeroTone = "green" | "plum" | "blue";
const TONE: Record<HeroTone, string> = { green: s.heroGreen, plum: s.heroPlum, blue: s.heroBlue };

/**
 * The big hero card. Put <em> around words in `title` for the italic accent:
 *   <HeroCard title={<>Not sure <em>what</em> to do?</>} … />
 * The headline fades in word by word. Changing `tone` fades the colour; changing
 * `contentKey` replays the text and art animation (keep the same card mounted).
 */
export function HeroCard({
  title,
  body,
  action,
  art = <Mascot />,
  tone = "green",
  contentKey,
}: {
  title: ReactNode;
  body?: ReactNode;
  /** Usually a <Button variant="light">. */
  action?: ReactNode;
  /** Illustration top-right. Pass null to hide. */
  art?: ReactNode;
  tone?: HeroTone;
  /** Change this when the message changes, to replay the entrance. */
  contentKey?: string;
}) {
  return (
    <section className={`${s.hero} ${TONE[tone]}`}>
      <Swirl />
      {art && (
        <div className={s.heroArt} key={`art-${contentKey ?? ""}`}>
          {art}
        </div>
      )}
      <div key={`content-${contentKey ?? ""}`}>
        <h2 className={s.heroTitle}>
          <RevealText delay={120}>{title}</RevealText>
        </h2>
        {body && <p className={s.heroBody}>{body}</p>}
        {action && <div className={s.heroAction}>{action}</div>}
      </div>
    </section>
  );
}

function Swirl() {
  // Faint petal shape behind the mascot.
  return (
    <svg className={s.heroSwirl} viewBox="0 0 200 200" aria-hidden>
      {[0, 60, 120].map((r) => (
        <ellipse key={r} cx="100" cy="100" rx="34" ry="92" fill="currentColor" transform={`rotate(${r} 100 100)`} />
      ))}
    </svg>
  );
}

/** ShiftKelas mascot: a sun. `worried` when something needs sorting. */
export function Mascot({ size = 92, mood = "happy" }: { size?: number; mood?: "happy" | "worried" }) {
  const rays = Array.from({ length: 12 }, (_, i) => i * 30);
  return (
    <svg className={s.mascot} width={size} height={size} viewBox="0 0 100 100" aria-hidden>
      <g stroke="#1a1a1a" strokeWidth="2.2" strokeLinejoin="round">
        {rays.map((deg) => (
          <path
            key={deg}
            d="M50 8 L56 22 L44 22 Z"
            fill="#f6b72c"
            transform={`rotate(${deg} 50 50)`}
          />
        ))}
        <circle cx="50" cy="50" r="27" fill="#f6b72c" />
      </g>
      {/* face */}
      <circle cx="43.5" cy="45" r="1.9" fill="#1a1a1a" />
      <circle cx="56.5" cy="45" r="1.9" fill="#1a1a1a" />
      {mood === "happy" ? (
        <path d="M44 58 Q50 63 56 58" fill="none" stroke="#1a1a1a" strokeWidth="2" strokeLinecap="round" />
      ) : (
        <>
          <path d="M39.5 39.5 L46 41 M60.5 39.5 L54 41" stroke="#1a1a1a" strokeWidth="1.8" strokeLinecap="round" />
          <path d="M44 60 Q47 56.5 50 59 Q53 61.5 56 58" fill="none" stroke="#1a1a1a" strokeWidth="2" strokeLinecap="round" />
          <path d="M66 36 q2.5 4 0 6 q-2.5 -2 0 -6z" fill="#9db8ff" stroke="#1a1a1a" strokeWidth="1.2" />
        </>
      )}
      <circle cx="39" cy="53" r="2.4" fill="#f0603a" opacity="0.55" />
      <circle cx="61" cy="53" r="2.4" fill="#f0603a" opacity="0.55" />
    </svg>
  );
}
