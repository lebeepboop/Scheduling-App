import Link from "next/link";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { Icon, type IconName } from "./Icon";
import s from "./ui.module.css";

export type ButtonVariant = "light" | "brand" | "accent" | "ghost" | "danger" | "link";

const VARIANT: Record<ButtonVariant, string> = {
  light: s.btnLight,
  brand: s.btnBrand,
  accent: s.btnAccent,
  ghost: s.btnGhost,
  danger: s.btnDanger,
  link: s.btnLink,
};

type ButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> & {
  children: ReactNode;
  /** light = main action (white pill). brand/accent = coloured. ghost = secondary. */
  variant?: ButtonVariant;
  size?: "md" | "sm";
  /** Full width. Default true for md, false for sm. */
  block?: boolean;
  icon?: IconName;
  /** Shows a spinner and disables the button. */
  loading?: boolean;
  /** Render as a Next.js link instead of a <button>. */
  href?: string;
};

export function Button({
  children,
  variant = "light",
  size = "md",
  block,
  icon,
  loading,
  href,
  className,
  disabled,
  type = "button",
  ...rest
}: ButtonProps) {
  const isBlock = block ?? size === "md";
  const cls = [
    s.btn,
    size === "md" ? s.btnMd : s.btnSm,
    VARIANT[variant],
    isBlock ? s.btnBlock : "",
    className ?? "",
  ].join(" ");

  const content = (
    <>
      {loading ? <span className={s.spinner} aria-hidden /> : icon ? <Icon name={icon} size={18} /> : null}
      {children}
    </>
  );

  if (href && !disabled) {
    return (
      <Link href={href} className={cls}>
        {content}
      </Link>
    );
  }

  return (
    <button type={type} className={cls} disabled={disabled || loading} aria-busy={loading || undefined} {...rest}>
      {content}
    </button>
  );
}

type IconButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> & {
  icon: IconName;
  /** Required: what the button does, read out by screen readers. */
  label: string;
  plain?: boolean;
  href?: string;
};

export function IconButton({ icon, label, plain, href, className, type = "button", ...rest }: IconButtonProps) {
  const cls = `${s.iconBtn} ${plain ? s.iconBtnPlain : ""} ${className ?? ""}`;
  if (href) {
    return (
      <Link href={href} className={cls} aria-label={label} title={label}>
        <Icon name={icon} />
      </Link>
    );
  }
  return (
    <button type={type} className={cls} aria-label={label} title={label} {...rest}>
      <Icon name={icon} />
    </button>
  );
}
