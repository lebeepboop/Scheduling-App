import { cloneElement, Fragment, isValidElement, type CSSProperties, type ReactElement, type ReactNode } from "react";
import s from "./ui.module.css";

/**
 * Fades text in word by word. Keeps <em> and other inline elements intact:
 *   <RevealText>Not sure <em>what</em> to do?</RevealText>
 * HeroCard and PageHeader titles already use this.
 */
export function RevealText({
  children,
  delay = 0,
  step = 55,
}: {
  children: ReactNode;
  /** ms before the first word. */
  delay?: number;
  /** ms between words. */
  step?: number;
}) {
  let index = 0;
  const walk = (node: ReactNode): ReactNode => {
    if (typeof node === "string" || typeof node === "number") {
      return String(node)
        .split(/(\s+)/)
        .map((part, k) =>
          part === "" || /^\s+$/.test(part) ? (
            part
          ) : (
            <span key={k} className={s.word} style={{ "--w": index++ } as CSSProperties}>
              {part}
            </span>
          ),
        );
    }
    if (Array.isArray(node)) return node.map((n, k) => <Fragment key={k}>{walk(n)}</Fragment>);
    if (isValidElement(node)) {
      const el = node as ReactElement<{ children?: ReactNode }>;
      if (el.props.children === undefined) return el;
      return cloneElement(el, undefined, walk(el.props.children));
    }
    return node;
  };
  return (
    <span style={{ "--text-delay": `${delay}ms`, "--text-step": `${step}ms` } as CSSProperties}>
      {walk(children)}
    </span>
  );
}

/** Draws a hand-drawn circle around its content, like a pen mark. */
export function Circled({ children, delay = 700 }: { children: ReactNode; delay?: number }) {
  return (
    <span className={s.circled}>
      {children}
      <svg
        className={s.circledSvg}
        viewBox="0 0 120 50"
        preserveAspectRatio="none"
        aria-hidden
        style={{ "--draw-delay": `${delay}ms` } as CSSProperties}
      >
        <path
          pathLength={1}
          vectorEffect="non-scaling-stroke"
          d="M14 30 C 8 12, 70 2, 106 12 C 124 18, 118 40, 80 46 C 44 51, 6 44, 6 30 C 6 20, 26 10, 52 8"
        />
      </svg>
    </span>
  );
}
