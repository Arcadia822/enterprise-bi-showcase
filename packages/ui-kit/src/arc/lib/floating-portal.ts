import type { CSSProperties } from "react";

export const FLOATING_LAYER_ATTR = "data-arc-floating-layer";

/**
 * Resolves the portal target for custom floating layers (`Select`, `DatePicker`, `DateTimePicker`).
 *
 * - Inside a Radix `<Dialog>`, `<AlertDialog>`, or `<Popover>` (all of which mount their
 *   `DismissableLayer` + `FocusScope` + `RemoveScroll` boundary on `[role="dialog"]` /
 *   `[role="alertdialog"]`), portaling into that enclosing layer keeps the floating panel:
 *   1. inside Radix's `DismissableLayer` (clicks do not trigger `onPointerDownOutside`),
 *   2. inside Radix's `FocusScope` (focusing/arrow-keying never yanks focus back),
 *   3. inside `react-remove-scroll` (wheel/touch scroll works inside nested `ScrollArea`s), and
 *   4. immune to modal `<Dialog>` setting `document.body.style.pointerEvents = "none"`.
 * - Outside those overlays, portals into `document.body` so `ScrollArea` / `SingleColumnForm`
 *   (`overflow: hidden` / `overflow-x: clip`) cannot clip the floating panel.
 */
export function resolveFloatingPortalContainer(trigger: HTMLElement | null): HTMLElement | null {
  if (typeof document === "undefined") return null;
  if (trigger && typeof trigger.closest === "function") {
    const enclosingOverlay = trigger.closest<HTMLElement>('[role="dialog"], [role="alertdialog"]');
    if (enclosingOverlay) return enclosingOverlay;
  }
  return document.body ?? null;
}

/**
 * Finds the nearest ancestor of `container` that creates a containing block for `position: fixed`
 * descendants (e.g. Radix Popper's transformed `[data-radix-popper-content-wrapper]` or an
 * animating `motion.div`). Returns `null` when `position: fixed` uses the viewport directly.
 */
export function findFixedContainingBlock(container: HTMLElement | null): HTMLElement | null {
  if (
    typeof window === "undefined" ||
    typeof window.getComputedStyle !== "function" ||
    !container ||
    container === document.body
  ) {
    return null;
  }
  let curr: HTMLElement | null = container;
  while (curr && curr !== document.body && curr !== document.documentElement) {
    const cs = window.getComputedStyle(curr);
    const hasTransform = Boolean(cs.transform && cs.transform !== "none");
    const hasFilter = Boolean(cs.filter && cs.filter !== "none");
    const hasPerspective = Boolean(cs.perspective && cs.perspective !== "none");
    const webkitBackdrop = (cs as CSSStyleDeclaration & { webkitBackdropFilter?: string })
      .webkitBackdropFilter;
    const hasBackdrop =
      Boolean(cs.backdropFilter && cs.backdropFilter !== "none") ||
      Boolean(webkitBackdrop && webkitBackdrop !== "none");
    const hasContain = Boolean(
      cs.contain &&
        (cs.contain.includes("paint") ||
          cs.contain.includes("layout") ||
          cs.contain.includes("strict") ||
          cs.contain.includes("content")),
    );
    if (hasTransform || hasFilter || hasPerspective || hasBackdrop || hasContain) {
      return curr;
    }
    curr = curr.parentElement;
  }
  return null;
}

export interface FloatingBoxInput {
  readonly trigger: HTMLElement | null;
  readonly portalContainer: HTMLElement | null;
  readonly align: "start" | "center" | "end";
  readonly preferredWidth: number;
  readonly preferredHeight: number;
  readonly minWidth?: number;
  readonly gap?: number;
  readonly matchTriggerWidth?: boolean;
  readonly clampMaxHeight?: boolean;
}

/**
 * Computes viewport-clamped `position: fixed` coordinates for a floating panel, automatically
 * compensating if `portalContainer` sits inside a transformed ancestor (such as a Radix Popover).
 */
export function computeFloatingLayerStyle({
  trigger,
  portalContainer,
  align,
  preferredWidth,
  preferredHeight,
  minWidth = 160,
  gap = 6,
  matchTriggerWidth = false,
  clampMaxHeight = false,
}: FloatingBoxInput): CSSProperties | null {
  if (!trigger || typeof window === "undefined") return null;
  const rect = trigger.getBoundingClientRect();
  const vw = window.innerWidth || 1024;
  const vh = window.innerHeight || 768;
  const maxAllowedWidth = Math.max(minWidth, vw - 16);
  const desiredWidth = matchTriggerWidth ? Math.max(rect.width, preferredWidth) : preferredWidth;
  const panelWidth = Math.min(desiredWidth, maxAllowedWidth);

  let viewportLeft = rect.left;
  if (align === "end") {
    viewportLeft = rect.right - panelWidth;
  } else if (align === "center") {
    viewportLeft = rect.left + rect.width / 2 - panelWidth / 2;
  }
  const clampedViewportLeft = Math.max(8, Math.min(viewportLeft, vw - panelWidth - 8));

  const spaceBelow = vh - rect.bottom - (gap + 4);
  const spaceAbove = rect.top - (gap + 4);
  const openUp = spaceBelow < Math.min(preferredHeight, 240) && spaceAbove > spaceBelow;
  const maxHeight = clampMaxHeight
    ? Math.max(120, Math.min(preferredHeight, openUp ? spaceAbove : spaceBelow))
    : undefined;

  const cb = findFixedContainingBlock(portalContainer);
  const cbRect = cb ? cb.getBoundingClientRect() : null;

  const left = cbRect ? clampedViewportLeft - cbRect.left : clampedViewportLeft;
  const verticalStyle: CSSProperties = openUp
    ? {
        bottom: `${Math.round(cbRect ? cbRect.bottom - (rect.top - gap) : vh - rect.top + gap)}px`,
        top: "auto",
      }
    : {
        top: `${Math.round(cbRect ? rect.bottom + gap - cbRect.top : rect.bottom + gap)}px`,
        bottom: "auto",
      };

  return {
    position: "fixed",
    left: `${Math.round(left)}px`,
    right: "auto",
    pointerEvents: "auto",
    ...(matchTriggerWidth
      ? { width: `${Math.round(panelWidth)}px` }
      : { maxWidth: `${Math.round(vw - 16)}px` }),
    ...(maxHeight !== undefined ? { maxHeight: `${Math.round(maxHeight)}px` } : {}),
    ...verticalStyle,
  };
}
