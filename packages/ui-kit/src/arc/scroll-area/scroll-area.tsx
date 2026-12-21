"use client";

import * as React from "react";
import { ScrollThumb, type ScrollAxis, type SingleScrollAxis } from "./scroll-thumb";
import styles from "./scroll-area.module.css";

export type { ScrollAxis, ScrollThumbProps } from "./scroll-thumb";

export type ScrollOverscrollBehavior = "auto" | "contain" | "none";
export type ScrollAreaSurface = "plain" | "panel";

export interface ScrollAreaProps extends React.HTMLAttributes<HTMLDivElement> {
  axis?: ScrollAxis;
  /**
   * Controls `overscroll-behavior` on the scroll viewport.
   * - `"auto"` (default): allows smooth scroll chaining to outer page containers once boundaries
   *   are reached or when content does not overflow.
   * - `"contain"`: isolates scrolling inside the container (recommended for modal dialogs, drawers,
   *   popovers, dropdown menus, and command palettes).
   * - `"none"`: isolates scrolling and suppresses browser bounce effects.
   */
  overscroll?: ScrollOverscrollBehavior;
  /**
   * Optional visual surface mode. `"panel"` opts the scroll area directly into the Base dashboard
   * panel hover & focus-within surface styling (`data-bi-panel="true"`).
   */
  surface?: ScrollAreaSurface;
  className?: string;
  viewportClassName?: string;
  viewportRef?: React.Ref<HTMLDivElement>;
  children?: React.ReactNode;
}

/**
 * Factory-style scroll container with hidden native scrollbars, real-time overflow state attributes,
 * non-trapping default scroll chaining, and a floating ghost ScrollThumb.
 */
export const ScrollArea = React.forwardRef<HTMLDivElement, ScrollAreaProps>(function ScrollArea(
  {
    axis = "vertical",
    overscroll = "auto",
    surface = "plain",
    className,
    viewportClassName,
    viewportRef,
    children,
    ...rest
  },
  forwardedRef,
) {
  const internalViewportRef = React.useRef<HTMLDivElement>(null);
  const [overflowState, setOverflowState] = React.useState<{ y: boolean; x: boolean }>({
    y: false,
    x: false,
  });
  const [activeAxes, setActiveAxes] = React.useState<{ y: boolean; x: boolean }>({
    y: false,
    x: false,
  });

  React.useImperativeHandle(viewportRef, () => internalViewportRef.current as HTMLDivElement);

  const handleOverflowChange = React.useCallback(
    (changedAxis: SingleScrollAxis, overflowing: boolean) => {
      setOverflowState((prev) => {
        const key = changedAxis === "horizontal" ? "x" : "y";
        if (prev[key] === overflowing) return prev;
        return { ...prev, [key]: overflowing };
      });
    },
    [],
  );

  const handleActivityChange = React.useCallback(
    (changedAxis: SingleScrollAxis, active: boolean) => {
      setActiveAxes((prev) => {
        const key = changedAxis === "horizontal" ? "x" : "y";
        if (prev[key] === active) return prev;
        return { ...prev, [key]: active };
      });
    },
    [],
  );

  const isScrollableY = (axis === "vertical" || axis === "both") && overflowState.y;
  const isScrollableX = (axis === "horizontal" || axis === "both") && overflowState.x;
  const isScrollable = isScrollableY || isScrollableX;
  const isScrollActive =
    ((axis === "vertical" || axis === "both") && activeAxes.y) ||
    ((axis === "horizontal" || axis === "both") && activeAxes.x);

  const restAttrs = rest as Record<string, unknown>;
  const explicitPanelAttr = restAttrs["data-bi-panel"];
  const resolvedPanelAttr =
    explicitPanelAttr !== undefined
      ? String(explicitPanelAttr)
      : surface === "panel"
        ? "true"
        : undefined;
  const isPanelSurface = surface === "panel" && resolvedPanelAttr !== "false";

  return (
    <div
      {...rest}
      ref={forwardedRef}
      className={[styles.root, isPanelSurface ? "bi-panel-surface" : undefined, className]
        .filter(Boolean)
        .join(" ")}
      data-scroll-area=""
      data-scroll-surface={surface}
      data-axis={axis}
      data-overscroll={overscroll}
      data-scrollable={isScrollable ? "true" : "false"}
      data-scrollable-y={isScrollableY ? "true" : "false"}
      data-scrollable-x={isScrollableX ? "true" : "false"}
      data-scroll-focus={isScrollActive ? "true" : undefined}
      data-bi-panel={resolvedPanelAttr}
    >
      <div
        ref={internalViewportRef}
        className={[styles.viewport, viewportClassName].filter(Boolean).join(" ")}
      >
        {children}
      </div>
      <ScrollThumb
        scroller={internalViewportRef}
        axis={axis}
        onOverflowChange={handleOverflowChange}
        onActivityChange={handleActivityChange}
      />
    </div>
  );
});

export default ScrollArea;
