"use client";

import { forwardRef } from "react";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import styles from "./icon-button.module.css";

export type IconButtonVariant = "ghost" | "secondary" | "danger";
export type IconButtonSize = "sm" | "md";

export interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  "aria-label": string;
  variant?: IconButtonVariant;
  size?: IconButtonSize;
  loading?: boolean;
  title?: string;
  children: ReactNode;
}

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  {
    className,
    variant = "ghost",
    size = "sm",
    loading = false,
    disabled,
    type = "button",
    onClick,
    children,
    ...props
  },
  ref,
) {
  const classes = [styles.button, styles[variant], styles[size], className]
    .filter(Boolean)
    .join(" ");

  return (
    <button
      ref={ref}
      type={type}
      className={classes}
      disabled={disabled}
      aria-busy={loading ? "true" : undefined}
      {...props}
      aria-disabled={loading || props["aria-disabled"] || undefined}
      onClick={
        loading
          ? (event) => {
              event.preventDefault();
            }
          : onClick
      }
    >
      {loading ? <span className={styles.spinner} aria-hidden="true" /> : null}
      <span
        className={[styles.iconSlot, loading ? styles.iconHidden : ""].filter(Boolean).join(" ")}
        aria-hidden={loading ? "true" : undefined}
      >
        {children}
      </span>
    </button>
  );
});

IconButton.displayName = "IconButton";

export default IconButton;
