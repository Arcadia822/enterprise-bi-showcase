"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export type CopyFeedbackState = "idle" | "copied" | "error";

export const CLIPBOARD_CONTAINER_SELECTOR =
  '[role="dialog"], [role="alertdialog"], [data-radix-popper-content-wrapper]';

const DIALOG_FALLBACK_SELECTOR =
  '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"], [role="dialog"], [role="alertdialog"]';

const HIDDEN_COPY_NODE_STYLE =
  "position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;border:0;padding:0;margin:0;font-size:16px;";

function isConnectedElement(el: HTMLElement | null | undefined): el is HTMLElement {
  if (!el) return false;
  if (typeof el.isConnected === "boolean") return el.isConnected;
  return typeof document.contains === "function" ? document.contains(el) : true;
}

function resolveFallbackMountTarget(
  container: HTMLElement | null | undefined,
  active: HTMLElement | null,
): HTMLElement | null {
  if (isConnectedElement(container)) {
    return container;
  }

  const activeScope =
    typeof active?.closest === "function"
      ? active.closest<HTMLElement>(CLIPBOARD_CONTAINER_SELECTOR)
      : null;
  if (isConnectedElement(activeScope)) {
    return activeScope;
  }

  if (typeof document.querySelectorAll === "function") {
    const dialogs = Array.from(
      document.querySelectorAll<HTMLElement>(DIALOG_FALLBACK_SELECTOR),
    );
    const topOpen = dialogs
      .filter((el) => el.getAttribute?.("data-state") === "open" && isConnectedElement(el))
      .at(-1);
    if (topOpen) return topOpen;

    const topVisible = dialogs
      .filter((el) => el.getAttribute?.("data-state") !== "closed" && isConnectedElement(el))
      .at(-1);
    if (topVisible) return topVisible;
  }

  return document.body ?? null;
}

/**
 * Writes text to the clipboard. Uses the async Clipboard API when available in a secure context and falls back
 * to a focus-scope-safe hidden textarea (then contentEditable span) with document.execCommand("copy") when the
 * API is missing or refused (non-HTTPS LAN HTTP, sandboxed/cross-origin iframes, Safari/Feishu WebView).
 * Must be called from a user gesture. Rejects only when all strategies fail.
 */
export async function writeClipboard(
  text: string,
  container?: HTMLElement | null,
): Promise<void> {
  const canUseAsyncClipboard =
    typeof navigator !== "undefined" &&
    typeof navigator.clipboard?.writeText === "function" &&
    (typeof window === "undefined" || window.isSecureContext !== false);

  if (canUseAsyncClipboard) {
    try {
      await navigator.clipboard.writeText(text);
      return;
    } catch {
      // Fall through to the legacy DOM copy path below.
    }
  }

  const active =
    typeof HTMLElement !== "undefined" && document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
  const selection = document.getSelection?.() ?? null;
  const savedRanges = selection
    ? Array.from({ length: selection.rangeCount }, (_, index) => {
        const range = selection.getRangeAt(index);
        return typeof range.cloneRange === "function" ? range.cloneRange() : range;
      })
    : [];

  const mountTarget = resolveFallbackMountTarget(container, active);
  if (!mountTarget) {
    throw new Error("Copy failed");
  }

  let ok = false;
  try {
    // Primary fallback: mount an editable <textarea> inside the active focus scope (e.g. Radix Dialog)
    // so FocusScope does not intercept focusin and steal focus away before execCommand("copy").
    const area = document.createElement("textarea");
    area.value = text;
    area.readOnly = false;
    area.tabIndex = -1;
    area.setAttribute("aria-hidden", "true");
    area.style.cssText = HIDDEN_COPY_NODE_STYLE;
    mountTarget.appendChild(area);
    try {
      area.focus({ preventScroll: true });
      area.select();
      area.setSelectionRange(0, text.length);
      ok = document.execCommand("copy");
    } catch {
      ok = false;
    } finally {
      area.remove();
    }

    // Secondary fallback: contentEditable <span> inside the same mountTarget for WebViews / Safari
    // contexts where textarea execCommand("copy") returns false.
    if (!ok) {
      const span = document.createElement("span");
      span.textContent = text;
      span.contentEditable = "true";
      span.setAttribute("aria-hidden", "true");
      span.style.cssText = `${HIDDEN_COPY_NODE_STYLE}white-space:pre;`;
      mountTarget.appendChild(span);
      try {
        span.focus({ preventScroll: true });
        if (selection && typeof document.createRange === "function") {
          const range = document.createRange();
          range.selectNodeContents(span);
          selection.removeAllRanges();
          selection.addRange(range);
        }
        ok = document.execCommand("copy");
      } catch {
        ok = false;
      } finally {
        span.remove();
      }
    }
  } finally {
    if (active && isConnectedElement(active)) {
      try {
        active.focus?.({ preventScroll: true });
      } catch {
        // Ignore focus restoration errors.
      }
    }
    if (selection) {
      try {
        selection.removeAllRanges();
        for (const range of savedRanges) {
          selection.addRange(range);
        }
      } catch {
        // Ignore selection restoration errors if original nodes were detached.
      }
    }
  }

  if (!ok) throw new Error("Copy failed");
}

/** Shared clipboard state for actions that render their own button or menu. */
export function useCopyFeedback(duration = 1900) {
  const [state, setState] = useState<CopyFeedbackState>("idle");
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const timeout = useRef<ReturnType<typeof setTimeout> | null>(null);

  const reset = useCallback(() => {
    if (timeout.current) clearTimeout(timeout.current);
    timeout.current = null;
    setState("idle");
    setActiveKey(null);
  }, []);

  useEffect(() => () => {
    if (timeout.current) clearTimeout(timeout.current);
  }, []);

  const copy = useCallback(
    async (value: string, key = "default", container?: HTMLElement | null) => {
      if (timeout.current) clearTimeout(timeout.current);
      setActiveKey(key);
      try {
        await writeClipboard(value, container);
        setState("copied");
        timeout.current = setTimeout(reset, duration);
        return true;
      } catch {
        setState("error");
        timeout.current = setTimeout(reset, duration);
        return false;
      }
    },
    [duration, reset],
  );

  return { state, activeKey, copy, reset };
}
