"use client";

import * as React from "react";
import styles from "./scroll-area.module.css";

const IDLE_MS = 900;
const MIN_THUMB_PX = 24;
const EDGE_INSET_PX = 2;

export type ScrollAxis = "vertical" | "horizontal" | "both";
export type SingleScrollAxis = "vertical" | "horizontal";

type DragState = {
  pointerId: number;
  pointer: number;
  scroll: number;
  ratio: number;
};

export interface ScrollThumbProps {
  scroller: React.RefObject<HTMLElement | null>;
  axis?: ScrollAxis;
  className?: string;
  onOverflowChange?: (axis: SingleScrollAxis, overflowing: boolean) => void;
  onActivityChange?: (axis: SingleScrollAxis, active: boolean) => void;
}

function SingleAxisThumb({
  scroller,
  axis,
  className,
  onOverflowChange,
  onActivityChange,
}: {
  scroller: React.RefObject<HTMLElement | null>;
  axis: SingleScrollAxis;
  className?: string;
  onOverflowChange?: (axis: SingleScrollAxis, overflowing: boolean) => void;
  onActivityChange?: (axis: SingleScrollAxis, active: boolean) => void;
}) {
  const thumbRef = React.useRef<HTMLDivElement>(null);
  const idleTimer = React.useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const dragRef = React.useRef<DragState | null>(null);
  const minThumbRef = React.useRef(MIN_THUMB_PX);
  const lastOverflowRef = React.useRef<boolean | null>(null);
  const lastActiveRef = React.useRef<boolean>(false);
  const onOverflowChangeRef = React.useRef(onOverflowChange);
  const onActivityChangeRef = React.useRef(onActivityChange);
  onOverflowChangeRef.current = onOverflowChange;
  onActivityChangeRef.current = onActivityChange;

  const [overflowing, setOverflowing] = React.useState(false);
  const [visible, setVisible] = React.useState(false);
  const [dragging, setDragging] = React.useState(false);
  const horizontal = axis === "horizontal";

  const notifyActive = React.useCallback(
    (next: boolean) => {
      if (lastActiveRef.current === next) return;
      lastActiveRef.current = next;
      onActivityChangeRef.current?.(axis, next);
    },
    [axis],
  );

  const paint = React.useCallback(() => {
    const scrollerElement = scroller.current;
    if (!scrollerElement) return;
    const viewportSize = horizontal ? scrollerElement.clientWidth : scrollerElement.clientHeight;
    const totalSize = horizontal ? scrollerElement.scrollWidth : scrollerElement.scrollHeight;
    const overflow = totalSize - viewportSize;
    const nextOverflowing = overflow > 1;
    setOverflowing(nextOverflowing);
    if (lastOverflowRef.current !== nextOverflowing) {
      lastOverflowRef.current = nextOverflowing;
      onOverflowChangeRef.current?.(axis, nextOverflowing);
    }
    if (!nextOverflowing) {
      clearTimeout(idleTimer.current);
      dragRef.current = null;
      setDragging(false);
      setVisible(false);
      notifyActive(false);
      return;
    }
    const marker = thumbRef.current;
    if (!marker || viewportSize <= EDGE_INSET_PX * 2) return;
    const trackLength = viewportSize - EDGE_INSET_PX * 2;
    const length = Math.min(
      trackLength,
      Math.max(minThumbRef.current, (trackLength * viewportSize) / totalSize),
    );
    const travel = Math.max(0, trackLength - length);
    const currentScroll = horizontal
      ? Math.abs(scrollerElement.scrollLeft)
      : scrollerElement.scrollTop;
    const progress = Math.max(0, Math.min(1, currentScroll / overflow));
    if (horizontal) {
      marker.style.width = `${length}px`;
      marker.style.transform = `translate3d(${progress * travel}px, 0, 0)`;
    } else {
      marker.style.height = `${length}px`;
      marker.style.transform = `translate3d(0, ${progress * travel}px, 0)`;
    }
  }, [axis, horizontal, notifyActive, scroller]);

  React.useLayoutEffect(() => {
    paint();
  }, [overflowing, paint]);

  const hideLater = React.useCallback(() => {
    clearTimeout(idleTimer.current);
    idleTimer.current = setTimeout(() => {
      if (dragRef.current === null) {
        setVisible(false);
        notifyActive(false);
      }
    }, IDLE_MS);
  }, [notifyActive]);

  React.useEffect(() => {
    const scrollerElement = scroller.current;
    if (!scrollerElement) return;
    minThumbRef.current =
      (typeof getComputedStyle === "function"
        ? parseFloat(getComputedStyle(scrollerElement).getPropertyValue("--scrollbar-min"))
        : NaN) || MIN_THUMB_PX;
    paint();

    const onScroll = () => {
      paint();
      if (!lastOverflowRef.current) return;
      setVisible(true);
      notifyActive(true);
      hideLater();
    };

    scrollerElement.addEventListener("scroll", onScroll, { passive: true });
    scrollerElement.addEventListener("input", paint);

    const resizeObserver =
      typeof ResizeObserver === "function" ? new ResizeObserver(() => paint()) : null;
    const observeAll = () => {
      if (!resizeObserver) return;
      resizeObserver.disconnect();
      resizeObserver.observe(scrollerElement);
      Array.from(scrollerElement.children).forEach((child) => resizeObserver.observe(child));
    };
    observeAll();

    const mutationObserver =
      typeof MutationObserver === "function"
        ? new MutationObserver(() => {
            observeAll();
            paint();
          })
        : null;
    mutationObserver?.observe(scrollerElement, {
      childList: true,
      subtree: true,
      characterData: true,
    });

    return () => {
      scrollerElement.removeEventListener("scroll", onScroll);
      scrollerElement.removeEventListener("input", paint);
      resizeObserver?.disconnect();
      mutationObserver?.disconnect();
      clearTimeout(idleTimer.current);
      if (lastActiveRef.current) {
        lastActiveRef.current = false;
        onActivityChangeRef.current?.(axis, false);
      }
      if (lastOverflowRef.current) {
        lastOverflowRef.current = false;
        onOverflowChangeRef.current?.(axis, false);
      }
    };
  }, [axis, hideLater, notifyActive, paint, scroller]);

  const followDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    const scrollerElement = scroller.current;
    const current = dragRef.current;
    if (!scrollerElement || current === null) return;
    const pointer = horizontal ? event.clientX : event.clientY;
    const next = current.scroll + (pointer - current.pointer) * current.ratio;
    if (horizontal) scrollerElement.scrollLeft = next;
    else scrollerElement.scrollTop = next;
    current.pointer = pointer;
    current.scroll = horizontal ? scrollerElement.scrollLeft : scrollerElement.scrollTop;
  };

  if (!overflowing) return null;

  return (
    <div
      ref={thumbRef}
      aria-hidden="true"
      data-scroll-thumb=""
      data-axis={axis}
      data-visible={visible ? "true" : undefined}
      data-dragging={dragging ? "true" : undefined}
      className={[styles.thumb, className].filter(Boolean).join(" ")}
      onPointerEnter={() => {
        clearTimeout(idleTimer.current);
        setVisible(true);
        notifyActive(true);
      }}
      onPointerLeave={() => {
        if (dragRef.current === null) hideLater();
      }}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        const scrollerElement = scroller.current;
        if (!scrollerElement) return;
        const viewportSize = horizontal ? scrollerElement.clientWidth : scrollerElement.clientHeight;
        const totalSize = horizontal ? scrollerElement.scrollWidth : scrollerElement.scrollHeight;
        const trackLength = Math.max(1, viewportSize - EDGE_INSET_PX * 2);
        const length = Math.min(
          trackLength,
          Math.max(minThumbRef.current, (trackLength * viewportSize) / totalSize),
        );
        event.preventDefault();
        event.stopPropagation();
        event.currentTarget.setPointerCapture(event.pointerId);
        dragRef.current = {
          pointerId: event.pointerId,
          pointer: horizontal ? event.clientX : event.clientY,
          scroll: horizontal ? scrollerElement.scrollLeft : scrollerElement.scrollTop,
          ratio: (totalSize - viewportSize) / Math.max(1, trackLength - length),
        };
        clearTimeout(idleTimer.current);
        setDragging(true);
        setVisible(true);
        notifyActive(true);
      }}
      onPointerMove={(event) => {
        if (dragRef.current?.pointerId !== event.pointerId) return;
        followDrag(event);
      }}
      onPointerUp={(event) => {
        if (dragRef.current?.pointerId !== event.pointerId) return;
        dragRef.current = null;
        setDragging(false);
        if (event.currentTarget.hasPointerCapture(event.pointerId)) {
          event.currentTarget.releasePointerCapture(event.pointerId);
        }
        hideLater();
      }}
      onPointerCancel={() => {
        dragRef.current = null;
        setDragging(false);
        hideLater();
      }}
    />
  );
}

export function ScrollThumb({
  scroller,
  axis = "vertical",
  className,
  onOverflowChange,
  onActivityChange,
}: ScrollThumbProps) {
  return (
    <>
      {axis !== "horizontal" ? (
        <SingleAxisThumb
          key="vertical"
          scroller={scroller}
          axis="vertical"
          className={className}
          onOverflowChange={onOverflowChange}
          onActivityChange={onActivityChange}
        />
      ) : null}
      {axis !== "vertical" ? (
        <SingleAxisThumb
          key="horizontal"
          scroller={scroller}
          axis="horizontal"
          className={className}
          onOverflowChange={onOverflowChange}
          onActivityChange={onActivityChange}
        />
      ) : null}
    </>
  );
}

export default ScrollThumb;
