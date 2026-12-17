"use client";

import { useMemo } from "react";
import type {
  CSSProperties,
  KeyboardEvent,
  MouseEvent,
  ReactNode,
} from "react";
import type { EntityRelationBinding, EntityType } from "../../lib/table-schema";
import {
  useEntityRelationBeforeNavigate,
  useEntityRelationResolver,
  useResolvedEntityRelation,
  type EntityRelationResolveInput,
} from "./entity-relation-context";
import styles from "./entity-relation-value.module.css";

export type EntityRelationVariant = "inline" | "block" | "unstyled";

export interface EntityRelationValueProps {
  /** Domain-defined entity type identifier (or supplied via `relation.entityType`). */
  readonly entityType?: EntityType;
  /** Target entity identifier; empty or nullish degrades cleanly to read-only text. */
  readonly entityId?: string | null;
  /** Optional declarative relation binding from table column schema. */
  readonly relation?: EntityRelationBinding;
  /** Optional source row forwarded to the domain resolver & availability checks. */
  readonly row?: Readonly<Record<string, unknown>>;
  /** Plain display label used when `children` is omitted and for accessible metadata. */
  readonly label?: string | null;
  /** Custom inner content (e.g. avatar + text, icon, badge, formatted field). */
  readonly children?: ReactNode;
  /** Rendered when both `children` and `label` are absent/blank. Defaults to `"—"`. */
  readonly fallback?: ReactNode;
  /** Optional source context / surface name forwarded to the domain resolver. */
  readonly sourceContext?: string;
  /** Optional domain-specific metadata forwarded to the resolver. */
  readonly meta?: Readonly<Record<string, unknown>>;
  /** Layout variant: `"inline"` (default text link), `"block"` (row/list item), `"unstyled"`. */
  readonly variant?: EntityRelationVariant;
  /**
   * Interactive element semantics when navigable:
   * - `"button"` (default): renders `<button type="button">`
   * - `"link"`: renders `<a href=...>` when an `href` is resolved and not masked (falls back to `<button>`)
   * - `"auto"`: same as `"link"` when `href` is resolved and not masked, otherwise `<button>`
   */
  readonly as?: "button" | "link" | "auto";
  /** Disable navigation while keeping display intact. */
  readonly disabled?: boolean;
  /** Explicitly flag this value as privacy-masked/redacted (monotonic: cannot unmask a globally masked or redacted value). */
  readonly masked?: boolean;
  /** Stop pointer and keyboard activation propagation to parent interactive rows (default `true`). */
  readonly stopPropagation?: boolean;
  /** Optional callback executed right before navigation (e.g. closing an active modal). */
  readonly onBeforeNavigate?: () => void;
  /** Optional tooltip override (automatically scrubbed/omitted when masked). */
  readonly title?: string;
  /** Optional aria-label override (automatically scrubbed/omitted when masked). */
  readonly ariaLabel?: string;
  /** Apply single-line truncation safety (`overflow: hidden; text-overflow: ellipsis; white-space: nowrap`). Defaults to `true` for `inline`, `false` otherwise. */
  readonly truncate?: boolean;
  /** Optional trailing slot rendered only when navigable (e.g. subtle arrow icon). */
  readonly trailing?: ReactNode;
  /** Class name applied to the root element in both navigable and plain degraded states. */
  readonly className?: string;
  /** Class name applied only when rendered as a navigable interactive control. */
  readonly linkClassName?: string;
  /** Class name applied only when degraded to read-only plain text. */
  readonly plainClassName?: string;
  /** Inline style override. */
  readonly style?: CSSProperties;
  /** Optional `data-testid`. */
  readonly testId?: string;
  /** Optional extra `data-*` attributes applied to the rendered element. */
  readonly dataAttributes?: Readonly<
    Record<string, string | number | boolean | undefined>
  >;
}

function joinClasses(...parts: Array<string | false | null | undefined>): string | undefined {
  const joined = parts.filter(Boolean).join(" ");
  return joined || undefined;
}

function buildExtraDataProps(
  dataAttributes?: Readonly<Record<string, string | number | boolean | undefined>>,
): Record<string, string> | undefined {
  if (!dataAttributes) return undefined;
  const out: Record<string, string> = {};
  for (const [key, val] of Object.entries(dataAttributes)) {
    if (val === undefined || val === false) continue;
    const attrName = key.startsWith("data-") ? key : `data-${key}`;
    out[attrName] = val === true ? "true" : String(val);
  }
  return out;
}

export function EntityRelationValue({
  entityType: entityTypeProp,
  entityId,
  relation,
  row,
  label,
  children,
  fallback = "—",
  sourceContext,
  meta,
  variant = "inline",
  as = "button",
  disabled = false,
  masked,
  stopPropagation = true,
  onBeforeNavigate,
  title,
  ariaLabel,
  truncate,
  trailing,
  className,
  linkClassName,
  plainClassName,
  style,
  testId,
  dataAttributes,
}: EntityRelationValueProps) {
  const resolver = useEntityRelationResolver();
  const contextBeforeNavigate = useEntityRelationBeforeNavigate();
  const resolvedEntityType = (entityTypeProp ?? relation?.entityType ?? "").trim();
  const normalizedLabel = typeof label === "string" ? label : undefined;
  const trimmedLabel = normalizedLabel?.trim() ?? "";
  const hasCustomChildren = children !== undefined && children !== null && children !== false;
  const isEmptyDisplay = !hasCustomChildren && !trimmedLabel;

  const resolveInput = useMemo<EntityRelationResolveInput>(() => {
    const normalizedId = typeof entityId === "string" ? entityId.trim() : "";
    return {
      entityType: resolvedEntityType,
      entityId: normalizedId,
      displayLabel: trimmedLabel || undefined,
      row,
      relation,
      sourceContext,
      meta: meta ?? relation?.meta,
    };
  }, [entityId, meta, relation, resolvedEntityType, row, sourceContext, trimmedLabel]);

  const resolved = useResolvedEntityRelation(resolveInput, {
    disabled: disabled || isEmptyDisplay,
    masked,
  });

  const shouldTruncate = truncate ?? variant === "inline";
  const extraDataProps = buildExtraDataProps(dataAttributes);

  // Never emit title or aria-label when privacy-masked/redacted so raw or partially-scrubbed PII cannot leak into DOM attributes.
  const safeTitle = resolved.isMasked
    ? undefined
    : (title ?? resolved.title ?? (trimmedLabel || undefined));

  const safeAriaLabel = resolved.isMasked
    ? undefined
    : (ariaLabel ?? resolved.ariaLabel);

  if (isEmptyDisplay) {
    const emptyClass = joinClasses(
      variant === "block"
        ? styles.blockPlain
        : variant === "unstyled"
          ? styles.unstyledPlain
          : styles.inlinePlain,
      className,
      plainClassName,
    );
    return (
      <span
        className={emptyClass}
        style={style}
        data-testid={testId}
        data-entity-relation={resolvedEntityType || undefined}
        data-entity-relation-state="empty"
        {...extraDataProps}
      >
        {fallback}
      </span>
    );
  }

  const displayedLabel =
    resolved.isMasked && normalizedLabel !== undefined
      ? (resolver?.maskDisplayValue
          ? resolver.maskDisplayValue(normalizedLabel, resolvedEntityType)
          : "•••")
      : normalizedLabel;

  const innerContent = hasCustomChildren ? children : displayedLabel;

  const renderInner = (showTrailing: boolean) => {
    if (variant === "unstyled") {
      return (
        <>
          {innerContent}
          {showTrailing && trailing ? (
            <span className={styles.trailing} aria-hidden="true">
              {trailing}
            </span>
          ) : null}
        </>
      );
    }
    if (variant === "block") {
      return (
        <>
          {shouldTruncate ? (
            <span className={styles.contentTruncate}>{innerContent}</span>
          ) : (
            innerContent
          )}
          {showTrailing && trailing ? (
            <span className={styles.trailing} aria-hidden="true">
              {trailing}
            </span>
          ) : null}
        </>
      );
    }
    return (
      <>
        <span className={shouldTruncate ? styles.contentTruncate : styles.content}>
          {innerContent}
        </span>
        {showTrailing && trailing ? (
          <span className={styles.trailing} aria-hidden="true">
            {trailing}
          </span>
        ) : null}
      </>
    );
  };

  if (!resolved.navigable) {
    const plainClass = joinClasses(
      variant === "block"
        ? styles.blockPlain
        : variant === "unstyled"
          ? styles.unstyledPlain
          : styles.inlinePlain,
      shouldTruncate && variant !== "unstyled" ? styles.truncate : undefined,
      className,
      plainClassName,
    );
    return (
      <span
        className={plainClass}
        style={style}
        title={safeTitle}
        data-testid={testId}
        data-entity-relation={resolvedEntityType || undefined}
        data-entity-relation-state={resolved.reason ?? "plain"}
        {...extraDataProps}
      >
        {renderInner(false)}
      </span>
    );
  }

  const interactiveClass = joinClasses(
    variant === "block"
      ? styles.blockLink
      : variant === "unstyled"
        ? styles.unstyledLink
        : styles.inlineLink,
    shouldTruncate && variant !== "unstyled" ? styles.truncate : undefined,
    className,
    linkClassName,
  );

  const performNavigate = () => {
    onBeforeNavigate?.();
    contextBeforeNavigate?.();
    resolved.navigate();
  };

  const useAnchor =
    (as === "link" || as === "auto") &&
    Boolean(resolved.href) &&
    !resolved.isMasked;

  if (useAnchor && resolved.href) {
    const handleAnchorClick = (event: MouseEvent<HTMLAnchorElement>) => {
      if (
        !event.metaKey &&
        !event.ctrlKey &&
        !event.shiftKey &&
        !event.altKey &&
        event.button === 0
      ) {
        event.preventDefault();
        if (stopPropagation) event.stopPropagation();
        performNavigate();
      } else if (stopPropagation) {
        event.stopPropagation();
      }
    };

    const handleAnchorKeyDown = (event: KeyboardEvent<HTMLAnchorElement>) => {
      if (
        (event.key === "Enter" || event.key === " ") &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.shiftKey &&
        !event.altKey
      ) {
        event.preventDefault();
        if (stopPropagation) event.stopPropagation();
        performNavigate();
      }
    };

    return (
      <a
        href={resolved.href}
        className={interactiveClass}
        style={style}
        title={safeTitle}
        aria-label={safeAriaLabel}
        data-testid={testId}
        data-entity-link={resolvedEntityType}
        data-entity-relation={resolvedEntityType}
        data-entity-relation-state="navigable"
        onClick={handleAnchorClick}
        onKeyDown={handleAnchorKeyDown}
        {...extraDataProps}
      >
        {renderInner(true)}
      </a>
    );
  }

  const handleButtonClick = (event: MouseEvent<HTMLButtonElement>) => {
    if (stopPropagation) event.stopPropagation();
    performNavigate();
  };

  const handleButtonKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (stopPropagation) event.stopPropagation();
      performNavigate();
    }
  };

  return (
    <button
      type="button"
      className={interactiveClass}
      style={style}
      title={safeTitle}
      aria-label={safeAriaLabel}
      data-testid={testId}
      data-entity-link={resolvedEntityType}
      data-entity-relation={resolvedEntityType}
      data-entity-relation-state="navigable"
      onClick={handleButtonClick}
      onKeyDown={handleButtonKeyDown}
      {...extraDataProps}
    >
      {renderInner(true)}
    </button>
  );
}

export default EntityRelationValue;
