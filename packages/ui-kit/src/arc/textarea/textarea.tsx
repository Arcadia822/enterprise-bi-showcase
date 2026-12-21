"use client";

import { forwardRef, useId, useState } from "react";
import type { ChangeEvent, TextareaHTMLAttributes } from "react";
import styles from "./textarea.module.css";

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  description?: string;
  error?: string;
  required?: boolean;
  showCount?: boolean;
}

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea(
  {
    label,
    description,
    error,
    required,
    showCount = false,
    id,
    className,
    rows = 3,
    maxLength,
    value,
    defaultValue,
    onChange,
    ...props
  },
  ref,
) {
  const generatedId = useId();
  const controlId = id ?? generatedId;
  const hintId = description ? `${controlId}-description` : undefined;
  const errorId = error ? `${controlId}-error` : undefined;
  const describedBy =
    [props["aria-describedby"], hintId, errorId].filter(Boolean).join(" ") || undefined;

  const [uncontrolledLength, setUncontrolledLength] = useState<number>(() =>
    typeof defaultValue === "string"
      ? defaultValue.length
      : typeof defaultValue === "number"
        ? String(defaultValue).length
        : 0,
  );

  const currentLength =
    typeof value === "string"
      ? value.length
      : typeof value === "number"
        ? String(value).length
        : uncontrolledLength;

  const handleChange = (event: ChangeEvent<HTMLTextAreaElement>) => {
    if (value === undefined) {
      setUncontrolledLength(event.target.value.length);
    }
    onChange?.(event);
  };

  return (
    <div className={styles.field}>
      {label ? (
        <label className={styles.label} htmlFor={controlId}>
          {label}
          {required ? (
            <span className={styles.required} aria-hidden="true">
              {" "}
              *
            </span>
          ) : null}
        </label>
      ) : null}
      <textarea
        {...props}
        ref={ref}
        id={controlId}
        rows={rows}
        maxLength={maxLength}
        value={value}
        defaultValue={defaultValue}
        onChange={handleChange}
        required={required}
        aria-invalid={error ? true : props["aria-invalid"]}
        aria-describedby={describedBy}
        className={[styles.textarea, className].filter(Boolean).join(" ")}
      />
      {description || error || (showCount && maxLength !== undefined) ? (
        <div className={styles.metaRow}>
          <div className={styles.messages}>
            {description ? (
              <span id={hintId} className={styles.description}>
                {description}
              </span>
            ) : null}
            {error ? (
              <span id={errorId} className={styles.error} role="alert">
                {error}
              </span>
            ) : null}
          </div>
          {showCount && maxLength !== undefined ? (
            <span className={styles.counter} aria-live="polite">
              {currentLength}/{maxLength}
            </span>
          ) : null}
        </div>
      ) : null}
    </div>
  );
});

Textarea.displayName = "Textarea";
export default Textarea;
