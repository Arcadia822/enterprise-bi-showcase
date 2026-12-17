import { useEffect } from 'react';
import { useI18n } from '../../i18n/context.tsx';
import { containsSensitiveText, scrubTooltipText } from '../../lib/privacy-mask.ts';

const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'INPUT', 'TEXTAREA', 'OPTION', 'SELECT']);
const SVG_TEXT_TAGS = new Set(['text', 'tspan']);

function isSkippable(el: Element): boolean {
  if (SKIP_TAGS.has(el.tagName)) return true;
  if (el.closest('[data-pii], [data-pii-exempt]')) return true;
  return false;
}

function scanSubtree(root: Element) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT);
  for (let node = walker.nextNode() as Element | null; node; node = walker.nextNode() as Element | null) {
    if (node instanceof HTMLElement || node instanceof SVGElement) {
      const titleVal = node.getAttribute('title');
      if (titleVal && containsSensitiveText(titleVal)) {
        const scrubbedTitle = scrubTooltipText(titleVal, true);
        if (scrubbedTitle !== titleVal) {
          node.dataset.piiOrigTitle = titleVal;
          node.setAttribute('title', scrubbedTitle);
        }
      }
      const ariaVal = node.getAttribute('aria-label');
      if (ariaVal && containsSensitiveText(ariaVal)) {
        const scrubbedAria = scrubTooltipText(ariaVal, true);
        if (scrubbedAria !== ariaVal) {
          node.dataset.piiOrigAriaLabel = ariaVal;
          node.setAttribute('aria-label', scrubbedAria);
        }
      }
    }

    if (isSkippable(node)) {
      if (node instanceof HTMLElement || node instanceof SVGElement) {
        delete node.dataset.piiBlur;
      }
      continue;
    }

    const isSvgText = SVG_TEXT_TAGS.has(node.tagName.toLowerCase());
    const isLeafHtml = node instanceof HTMLElement && node.childElementCount === 0;
    if (!isSvgText && !isLeafHtml) continue;

    const text = node.textContent;
    if (containsSensitiveText(text)) {
      (node as HTMLElement | SVGElement).dataset.piiBlur = 'true';
    } else if (node instanceof HTMLElement || node instanceof SVGElement) {
      delete node.dataset.piiBlur;
    }
  }
}

function clearAllBlurAttributes() {
  for (const el of document.querySelectorAll('[data-pii-blur]')) {
    el.removeAttribute('data-pii-blur');
  }
  for (const el of document.querySelectorAll('[data-pii-orig-title]')) {
    const htmlEl = el as HTMLElement | SVGElement;
    const orig = htmlEl.dataset.piiOrigTitle;
    if (orig !== undefined) {
      htmlEl.setAttribute('title', orig);
    }
    delete htmlEl.dataset.piiOrigTitle;
  }
  for (const el of document.querySelectorAll('[data-pii-orig-aria-label]')) {
    const htmlEl = el as HTMLElement | SVGElement;
    const orig = htmlEl.dataset.piiOrigAriaLabel;
    if (orig !== undefined) {
      htmlEl.setAttribute('aria-label', orig);
    }
    delete htmlEl.dataset.piiOrigAriaLabel;
  }
}

/**
 * React-safe catch-all privacy blur guard:
 * Never mutates Text nodes or childNodes — toggles `data-pii-blur="true"` on leaf elements & SVG `<text>` nodes
 * (including Radix portals, charts, Treemap tiles, and filter popovers) whenever sensitive content slips through.
 */
export function PrivacyBlurGuard() {
  const { privacyMask } = useI18n();

  useEffect(() => {
    if (typeof document === 'undefined') return;

    if (!privacyMask) {
      clearAllBlurAttributes();
      return;
    }

    let rafId = 0;
    const run = () => {
      rafId = 0;
      scanSubtree(document.body);
    };

    const schedule = () => {
      if (!rafId) {
        rafId = window.requestAnimationFrame(run);
      }
    };

    run();

    const observer = new MutationObserver((mutations) => {
      for (const m of mutations) {
        if (m.type === 'attributes' && m.attributeName !== 'title' && m.attributeName !== 'aria-label') {
          continue;
        }
        schedule();
        return;
      }
    });

    observer.observe(document.body, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['title', 'aria-label'],
    });

    return () => {
      observer.disconnect();
      if (rafId) window.cancelAnimationFrame(rafId);
      clearAllBlurAttributes();
    };
  }, [privacyMask]);

  return null;
}
