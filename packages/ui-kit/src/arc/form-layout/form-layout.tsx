"use client";

import type { FormHTMLAttributes, HTMLAttributes, ReactNode } from "react";
import styles from "./form-layout.module.css";

export interface SingleColumnFormProps extends FormHTMLAttributes<HTMLFormElement> {
  /** Spacing between stacked single-column field rows. Default "md". */
  readonly gap?: "sm" | "md" | "lg";
  /** Optional footer action bar (e.g., Cancel / Submit buttons). */
  readonly footer?: ReactNode;
  /** Pin the footer bar at the bottom on mobile (<640px) for single-thumb reachability. */
  readonly stickyFooterOnMobile?: boolean;
  /** Optional maximum form width on wide desktop viewports (default "100%"). */
  readonly maxWidth?: number | string;
  readonly testId?: string;
}

/**
 * Single-column vertical form container enforcing strictly one field per row,
 * zero horizontal overflow on both desktop and 390x844 mobile viewports.
 */
export function SingleColumnForm({
  gap = "md",
  footer,
  stickyFooterOnMobile = false,
  maxWidth,
  testId,
  className,
  style,
  children,
  ...props
}: SingleColumnFormProps) {
  const mergedStyle =
    maxWidth !== undefined
      ? { ...style, maxWidth: typeof maxWidth === "number" ? `${maxWidth}px` : maxWidth }
      : style;

  return (
    <form
      {...props}
      className={[styles.form, className].filter(Boolean).join(" ")}
      style={mergedStyle}
      data-layout="single-column-form"
      data-gap={gap}
      data-testid={testId}
    >
      <div className={styles.fields}>{children}</div>
      {footer ? (
        <div
          className={styles.footer}
          data-sticky-mobile={stickyFooterOnMobile ? "true" : undefined}
          data-testid={testId ? `${testId}-footer` : "single-column-form-footer"}
        >
          {footer}
        </div>
      ) : null}
    </form>
  );
}

export interface FormFieldRowProps extends HTMLAttributes<HTMLDivElement> {
  /** Human-readable field label rendered above the control (one attribute per row). */
  readonly label?: ReactNode;
  /** Associated control ID for `<label htmlFor>`. */
  readonly htmlFor?: string;
  /** Displays a clear required asterisk marker beside the label. */
  readonly required?: boolean;
  /** Optional right-aligned label metadata (e.g., character count or quick action). */
  readonly labelExtra?: ReactNode;
  /** Optional helper copy rendered below the control. */
  readonly helperText?: ReactNode;
  /** Optional validation error rendered below the control with `role="alert"`. */
  readonly error?: ReactNode;
  readonly testId?: string;
  readonly children: ReactNode;
}

/**
 * Strictly one-attribute-per-row field stack: crisp label + required marker +
 * full-width control slot + helper/error text. Zero horizontal overflow on desktop & mobile.
 */
export function FormFieldRow({
  label,
  htmlFor,
  required = false,
  labelExtra,
  helperText,
  error,
  testId,
  className,
  children,
  ...props
}: FormFieldRowProps) {
  return (
    <div
      {...props}
      className={[styles.row, className].filter(Boolean).join(" ")}
      data-form-field-row="true"
      data-invalid={error ? "true" : undefined}
      data-testid={testId}
    >
      {label || labelExtra ? (
        <div className={styles.labelBar}>
          {label ? (
            htmlFor ? (
              <label htmlFor={htmlFor} className={styles.label}>
                <span>{label}</span>
                {required ? (
                  <span className={styles.required} aria-hidden="true">
                    *
                  </span>
                ) : null}
              </label>
            ) : (
              <span className={styles.label}>
                <span>{label}</span>
                {required ? (
                  <span className={styles.required} aria-hidden="true">
                    *
                  </span>
                ) : null}
              </span>
            )
          ) : (
            <span />
          )}
          {labelExtra ? <span className={styles.labelExtra}>{labelExtra}</span> : null}
        </div>
      ) : null}

      <div className={styles.control}>{children}</div>

      {helperText ? <span className={styles.helperText}>{helperText}</span> : null}
      {error ? (
        <span className={styles.errorText} role="alert">
          {error}
        </span>
      ) : null}
    </div>
  );
}
