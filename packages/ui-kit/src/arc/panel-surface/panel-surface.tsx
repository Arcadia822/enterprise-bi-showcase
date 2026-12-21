"use client";

import * as React from "react";
import styles from "./panel-surface.module.css";

export const BI_PANEL_SURFACE_CLASS = "bi-panel-surface";
export const BI_PANEL_ATTR = "data-bi-panel";

export type PanelSurfaceTag = "section" | "article" | "div" | "aside";
export type PanelSurfacePadding = "none" | "sm" | "md" | "lg";

export type PanelSurfaceElementMap = {
  section: HTMLElement;
  article: HTMLElement;
  div: HTMLDivElement;
  aside: HTMLElement;
};

export interface PanelSurfaceProps<T extends PanelSurfaceTag = "section">
  extends React.HTMLAttributes<PanelSurfaceElementMap[T]> {
  /** Underlying semantic element (default `"section"`). */
  as?: T;
  /** Internal padding scale (default `"md"` -> `var(--space-5)`). */
  padding?: PanelSurfacePadding;
  /** Opt-in hover/focus emphasis; set `false` to disable panel hover treatment (default `true`). */
  interactive?: boolean;
  children?: React.ReactNode;
}

/**
 * Unified Base dashboard panel surface primitive.
 * Automatically participates in the restrained Base panel hover, keyboard focus-within,
 * scrollable-panel accent ring, high-contrast, and reduced-motion contract.
 */
function PanelSurfaceInner<T extends PanelSurfaceTag = "section">(
  { as, padding = "md", interactive = true, className, children, ...rest }: PanelSurfaceProps<T>,
  forwardedRef: React.ForwardedRef<PanelSurfaceElementMap[T]>,
) {
  const Tag = (as ?? "section") as React.ElementType;
  const restAttrs = rest as Record<string, unknown>;
  const explicitPanelAttr = restAttrs["data-bi-panel"];
  const resolvedPanelAttr =
    explicitPanelAttr !== undefined
      ? String(explicitPanelAttr)
      : interactive
        ? "true"
        : "false";
  const isInteractive = resolvedPanelAttr !== "false";

  const classes = [
    styles.panel,
    isInteractive ? BI_PANEL_SURFACE_CLASS : undefined,
    className,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <Tag
      {...rest}
      ref={forwardedRef}
      className={classes}
      data-bi-panel={resolvedPanelAttr}
      data-panel-padding={padding}
    >
      {children}
    </Tag>
  );
}

PanelSurfaceInner.displayName = "PanelSurface";

export const PanelSurface = React.forwardRef(PanelSurfaceInner) as <
  T extends PanelSurfaceTag = "section",
>(
  props: PanelSurfaceProps<T> & { ref?: React.Ref<PanelSurfaceElementMap[T]> },
) => React.ReactElement | null;

export const DashboardPanel = PanelSurface;
export type DashboardPanelProps<T extends PanelSurfaceTag = "section"> = PanelSurfaceProps<T>;

export default PanelSurface;
