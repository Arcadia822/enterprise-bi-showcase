"use client";

import * as React from "react";
import { ScrollThumb, type ScrollAxis } from "./scroll-thumb";
import styles from "./scroll-area.module.css";

export type { ScrollAxis, ScrollThumbProps } from "./scroll-thumb";

export interface ScrollAreaProps extends React.HTMLAttributes<HTMLDivElement> {
  axis?: ScrollAxis;
  className?: string;
  viewportClassName?: string;
  viewportRef?: React.Ref<HTMLDivElement>;
  children?: React.ReactNode;
}

/**
 * Factory-style scroll container with hidden native scrollbars and a floating ghost ScrollThumb.
 */
export const ScrollArea = React.forwardRef<HTMLDivElement, ScrollAreaProps>(function ScrollArea(
  { axis = "vertical", className, viewportClassName, viewportRef, children, ...rest },
  forwardedRef,
) {
  const internalViewportRef = React.useRef<HTMLDivElement>(null);

  React.useImperativeHandle(viewportRef, () => internalViewportRef.current as HTMLDivElement);

  return (
    <div
      ref={forwardedRef}
      className={[styles.root, className].filter(Boolean).join(" ")}
      data-axis={axis}
      {...rest}
    >
      <div
        ref={internalViewportRef}
        className={[styles.viewport, viewportClassName].filter(Boolean).join(" ")}
      >
        {children}
      </div>
      <ScrollThumb scroller={internalViewportRef} axis={axis} />
    </div>
  );
});

export default ScrollArea;
