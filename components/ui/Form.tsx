import { useId, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";
import { Icon, type IconName } from "./Icon";
import s from "./ui.module.css";

type FieldBits = {
  label?: ReactNode;
  hint?: ReactNode;
  error?: string | null;
};

function FieldWrap({
  id,
  label,
  hint,
  error,
  children,
}: FieldBits & { id: string; children: ReactNode }) {
  return (
    <div className={s.field}>
      {label && (
        <label htmlFor={id} className={s.fieldLabel}>
          {label}
        </label>
      )}
      {children}
      {error ? (
        <span id={`${id}-msg`} className={s.fieldError}>
          {error}
        </span>
      ) : hint ? (
        <span id={`${id}-msg`} className={s.fieldHint}>
          {hint}
        </span>
      ) : null}
    </div>
  );
}

/** Labelled text input. All normal <input> props work. */
export function TextInput({ label, hint, error, id, className, ...rest }: FieldBits & InputHTMLAttributes<HTMLInputElement>) {
  const auto = useId();
  const fid = id ?? auto;
  return (
    <FieldWrap id={fid} label={label} hint={hint} error={error}>
      <input
        id={fid}
        className={`${s.control} ${error ? s.controlInvalid : ""} ${className ?? ""}`}
        aria-invalid={error ? true : undefined}
        aria-describedby={error || hint ? `${fid}-msg` : undefined}
        {...rest}
      />
    </FieldWrap>
  );
}

export function TextArea({ label, hint, error, id, className, ...rest }: FieldBits & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const auto = useId();
  const fid = id ?? auto;
  return (
    <FieldWrap id={fid} label={label} hint={hint} error={error}>
      <textarea
        id={fid}
        className={`${s.control} ${error ? s.controlInvalid : ""} ${className ?? ""}`}
        aria-invalid={error ? true : undefined}
        aria-describedby={error || hint ? `${fid}-msg` : undefined}
        {...rest}
      />
    </FieldWrap>
  );
}

export function Select({
  label,
  hint,
  error,
  id,
  className,
  options,
  ...rest
}: FieldBits & SelectHTMLAttributes<HTMLSelectElement> & { options: { value: string; label: string }[] }) {
  const auto = useId();
  const fid = id ?? auto;
  return (
    <FieldWrap id={fid} label={label} hint={hint} error={error}>
      <select
        id={fid}
        className={`${s.control} ${error ? s.controlInvalid : ""} ${className ?? ""}`}
        aria-invalid={error ? true : undefined}
        {...rest}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </FieldWrap>
  );
}

/** Pill switcher (tabs / filters / language picker). */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: { value: T; label: string; icon?: IconName; count?: number }[];
  value: T;
  onChange: (value: T) => void;
  /** What is being chosen, for screen readers. */
  label: string;
}) {
  const index = Math.max(0, options.findIndex((o) => o.value === value));
  return (
    <div className={s.segmented} role="radiogroup" aria-label={label}>
      <span
        className={s.segmentThumb}
        aria-hidden
        style={{
          width: `calc((100% - 8px) / ${options.length})`,
          transform: `translateX(${index * 100}%)`,
        }}
      />
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={active}
            className={`${s.segment} ${active ? s.segmentActive : ""}`}
            onClick={() => onChange(o.value)}
          >
            {o.icon && <Icon name={o.icon} size={16} />}
            {o.label}
            {o.count !== undefined && <span className={s.segmentCount}>{o.count}</span>}
          </button>
        );
      })}
    </div>
  );
}
