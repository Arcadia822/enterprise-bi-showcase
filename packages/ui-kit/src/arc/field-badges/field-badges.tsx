"use client";

import { useEffect, useState, type HTMLAttributes, type ReactNode } from "react";
import { Building2 } from "lucide-react";
import { Badge, type BadgeColor, type BadgeSize, type BadgeTone } from "../badge/badge";
import styles from "./field-badges.module.css";

function deriveInitials(name: string): string {
  const clean = name.replace(/[\u2060\u2061]/g, "").trim();
  if (!clean) return "?";
  const parts = clean.split(/\s+/);
  if (parts.length >= 2) {
    return `${parts[0]![0] ?? ""}${parts[1]![0] ?? ""}`.toUpperCase();
  }
  return clean.slice(0, 2).toUpperCase();
}

export interface PersonBadgeProps extends HTMLAttributes<HTMLSpanElement> {
  /** Human-readable person display name (never raw user ID). */
  readonly name: string;
  readonly avatarUrl?: string;
  /** Optional secondary label (e.g., department or title). */
  readonly secondaryLabel?: string;
  /** Optional compact role tag displayed inline. */
  readonly roleTag?: string;
  readonly size?: "sm" | "md";
  /** Privacy redaction mask mode. */
  readonly masked?: boolean;
  readonly testId?: string;
}

/**
 * Light/Dark-aware Bitable Person field presentation badge:
 * avatar/initials chip + single-line display name + optional secondary/role tag.
 */
export function PersonBadge({
  name,
  avatarUrl,
  secondaryLabel,
  roleTag,
  size = "md",
  masked = false,
  testId,
  className,
  ...props
}: PersonBadgeProps) {
  const [imgFailed, setImgFailed] = useState(false);
  useEffect(() => {
    setImgFailed(false);
  }, [avatarUrl]);
  const cleanName = name.trim() || "—";
  const displayName = masked ? "•" : cleanName;
  const initials = masked ? "•" : deriveInitials(cleanName);
  const showImage = !masked && Boolean(avatarUrl) && !imgFailed;

  return (
    <span
      {...props}
      className={[styles.personBadge, className].filter(Boolean).join(" ")}
      data-size={size}
      data-field-badge="person"
      data-testid={testId}
      title={
        props.title ?? (!masked && secondaryLabel ? `${displayName} · ${secondaryLabel}` : displayName)
      }
    >
      <span className={styles.personAvatar} aria-hidden="true">
        {showImage ? (
          <img
            src={avatarUrl}
            alt=""
            className={styles.personAvatarImg}
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
          />
        ) : (
          <span className={styles.personInitials}>{initials}</span>
        )}
      </span>
      <span className={styles.personName}>{displayName}</span>
      {roleTag && !masked ? <span className={styles.personRoleTag}>{roleTag}</span> : null}
      {secondaryLabel && !masked ? (
        <span className={styles.personSecondary}>{secondaryLabel}</span>
      ) : null}
    </span>
  );
}

export interface OrgBadgeProps extends HTMLAttributes<HTMLSpanElement> {
  /** Human-readable organization / department display name. */
  readonly name: string;
  readonly icon?: ReactNode;
  readonly secondaryLabel?: string;
  readonly size?: "sm" | "md";
  readonly tone?: "neutral" | "info" | "subtle";
  readonly testId?: string;
}

/**
 * Light/Dark-aware Bitable Organization / Department presentation pill:
 * crisp building icon + single-line department display name.
 */
export function OrgBadge({
  name,
  icon,
  secondaryLabel,
  size = "md",
  tone = "neutral",
  testId,
  className,
  ...props
}: OrgBadgeProps) {
  const displayName = name.trim() || "—";
  const iconSize = size === "sm" ? 11 : 12;

  return (
    <span
      {...props}
      className={[styles.orgBadge, className].filter(Boolean).join(" ")}
      data-size={size}
      data-tone={tone}
      data-field-badge="org"
      data-testid={testId}
      title={props.title ?? (secondaryLabel ? `${displayName} · ${secondaryLabel}` : displayName)}
    >
      <span className={styles.orgIcon} aria-hidden="true">
        {icon ?? <Building2 size={iconSize} strokeWidth={1.8} />}
      </span>
      <span className={styles.orgName}>{displayName}</span>
      {secondaryLabel ? <span className={styles.orgSecondary}>{secondaryLabel}</span> : null}
    </span>
  );
}

const BADGE_COLORS = new Set<string>(["teal", "sky", "orchid", "violet", "rose", "amber"]);
const BADGE_TONES = new Set<string>(["neutral", "success", "info", "warning", "danger"]);

export type EnumBadgeToneValue = BadgeTone | BadgeColor;

export interface EnumBadgeProps extends Omit<HTMLAttributes<HTMLSpanElement>, "color"> {
  /** Human-readable localized enum label. */
  readonly label: string;
  /** Optional raw enum code used to look up semantic tone from `toneMap`. */
  readonly value?: string;
  /** Explicit semantic tone (overrides `toneMap`). */
  readonly tone?: BadgeTone;
  /** Explicit categorical color (overrides `tone`). */
  readonly color?: BadgeColor;
  /** Semantic tone/color lookup map keyed by enum `value`. */
  readonly toneMap?: Readonly<Record<string, EnumBadgeToneValue>>;
  readonly size?: BadgeSize;
  readonly dot?: boolean;
  readonly icon?: ReactNode;
  readonly outline?: boolean;
  readonly pill?: boolean;
  readonly testId?: string;
}

/**
 * Controlled Bitable Enum presentation pill with automatic semantic tone/color mapping.
 * Built directly on Arc Badge tokens for guaranteed Light/Dark WCAG contrast.
 */
export function EnumBadge({
  label,
  value,
  tone,
  color,
  toneMap,
  size = "sm",
  dot = false,
  icon,
  outline = false,
  pill = true,
  testId,
  className,
  ...props
}: EnumBadgeProps) {
  const mapped = value !== undefined && toneMap ? toneMap[value] : undefined;
  const resolvedColor: BadgeColor | undefined =
    color ?? (mapped && BADGE_COLORS.has(mapped) ? (mapped as BadgeColor) : undefined);
  const resolvedTone: BadgeTone =
    tone ?? (mapped && BADGE_TONES.has(mapped) ? (mapped as BadgeTone) : "neutral");

  return (
    <Badge
      {...props}
      tone={resolvedTone}
      color={resolvedColor}
      size={size}
      dot={dot}
      icon={icon}
      outline={outline}
      pill={pill}
      data-field-badge="enum"
      data-enum-value={value}
      data-testid={testId}
      className={className}
    >
      {label}
    </Badge>
  );
}
