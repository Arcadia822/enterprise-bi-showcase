"use client";

import { forwardRef, useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent, ReactNode } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import type { Variants } from "motion/react";
import { Check, ChevronDown } from "lucide-react";
import type { BadgeTone } from "../badge/badge";
import {
  computeFloatingLayerStyle,
  FLOATING_LAYER_ATTR,
  resolveFloatingPortalContainer,
} from "../lib/floating-portal";
import { motionTokens } from "../lib/motion-tokens";
import { ScrollArea } from "../scroll-area/scroll-area";
import styles from "./select.module.css";

export interface SelectOption {
  readonly value: string;
  readonly label: string;
  readonly disabled?: boolean;
  readonly description?: string;
  readonly tone?: BadgeTone;
  readonly icon?: ReactNode;
}

export interface SelectProps {
  label?: string;
  description?: string;
  error?: string;
  required?: boolean;
  placeholder?: string;
  size?: "sm" | "md";
  id?: string;
  name?: string;
  dir?: "ltr" | "rtl";
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  disabled?: boolean;
  className?: string;
  "aria-label"?: string;
  "data-testid"?: string;
  options: readonly SelectOption[];
}

/** The shown value rolls in the direction of the list: a later option rises from below, an earlier one drops from above. */
const valueRoll: Variants = {
  enter: (direction: number) => ({ opacity: 0, y: `${direction * 0.35}em`, filter: `blur(${motionTokens.blur.soft}px)` }),
  center: { opacity: 1, y: 0, filter: "blur(0px)", transition: { duration: motionTokens.duration.standard, ease: [...motionTokens.ease.enter] } },
  exit: (direction: number) => ({ opacity: 0, y: `${direction * -0.3}em`, filter: `blur(${motionTokens.blur.subtle}px)`, transition: { duration: motionTokens.duration.fast, ease: [...motionTokens.ease.standard] } }),
};
/** Reduced motion keeps a short crossfade; the resting state matches valueRoll so server and client markup agree. */
const valueFade: Variants = { enter: { opacity: 0 }, center: { opacity: 1, y: 0, filter: "blur(0px)", transition: { duration: motionTokens.duration.instant } }, exit: { opacity: 0, transition: { duration: motionTokens.duration.instant } } };

const useIsoLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

/**
 * Custom accessible Select combobox + portaled listbox popover (zero native `<select>` elements).
 */
export const Select = forwardRef<HTMLButtonElement, SelectProps>(function Select(
  {
    label,
    description,
    error,
    required,
    placeholder = "Select an option",
    size = "md",
    options,
    id,
    name,
    dir,
    value,
    defaultValue = "",
    onValueChange,
    open: controlledOpen,
    defaultOpen = false,
    onOpenChange,
    className,
    disabled = false,
    "aria-label": ariaLabel,
    "data-testid": testId,
  },
  ref,
) {
  const generatedId = useId();
  const controlId = id ?? generatedId;
  const listboxId = `${controlId}-listbox`;
  const hintId = description ? `${controlId}-description` : undefined;
  const errorId = error ? `${controlId}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(" ") || undefined;
  const reduceMotion = useReducedMotion();

  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const optionRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const assignTriggerRef = useCallback(
    (node: HTMLButtonElement | null) => {
      triggerRef.current = node;
      if (typeof ref === "function") {
        ref(node);
      } else if (ref) {
        ref.current = node;
      }
    },
    [ref],
  );

  const [uncontrolledValue, setUncontrolledValue] = useState(defaultValue);
  const currentValue = value !== undefined ? value : uncontrolledValue;
  const [uncontrolledOpen, setUncontrolledOpen] = useState(defaultOpen);
  const isOpen = controlledOpen !== undefined ? controlledOpen : uncontrolledOpen;
  const [portalContainer, setPortalContainer] = useState<HTMLElement | null>(null);
  const [floatingStyle, setFloatingStyle] = useState<CSSProperties | null>(null);

  const setOpen = useCallback(
    (next: boolean) => {
      if (disabled && next) return;
      if (controlledOpen === undefined) {
        setUncontrolledOpen(next);
      }
      onOpenChange?.(next);
    },
    [controlledOpen, disabled, onOpenChange],
  );

  const index = options.findIndex((option) => option.value === currentValue);
  const activeOption = index >= 0 ? options[index] : undefined;
  const shown = currentValue ? (activeOption?.label ?? "") : placeholder;
  const [previousIndex, setPreviousIndex] = useState(index);
  const [direction, setDirection] = useState(1);
  if (previousIndex !== index) {
    setPreviousIndex(index);
    setDirection(index > previousIndex ? 1 : -1);
  }

  const [highlightedIndex, setHighlightedIndex] = useState<number>(() =>
    index >= 0 ? index : options.findIndex((o) => !o.disabled),
  );

  const updatePosition = useCallback(() => {
    const container = resolveFloatingPortalContainer(triggerRef.current);
    setPortalContainer(container);
    setFloatingStyle(
      computeFloatingLayerStyle({
        trigger: triggerRef.current,
        portalContainer: container,
        align: "start",
        preferredWidth: 160,
        preferredHeight: 280,
        minWidth: 160,
        gap: 4,
        matchTriggerWidth: true,
        clampMaxHeight: true,
      }),
    );
  }, []);

  useIsoLayoutEffect(() => {
    if (!isOpen) return;
    updatePosition();
    const rafId =
      typeof window !== "undefined" && typeof window.requestAnimationFrame === "function"
        ? window.requestAnimationFrame(updatePosition)
        : 0;
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      if (rafId && typeof window.cancelAnimationFrame === "function") {
        window.cancelAnimationFrame(rafId);
      }
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [isOpen, updatePosition]);

  useEffect(() => {
    if (!isOpen) return;
    setHighlightedIndex(index >= 0 ? index : options.findIndex((o) => !o.disabled));
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (rootRef.current?.contains(target) || popoverRef.current?.contains(target)) {
        return;
      }
      setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus({ preventScroll: true });
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [index, isOpen, options, setOpen]);

  useEffect(() => {
    if (!isOpen || highlightedIndex < 0) return;
    optionRefs.current[highlightedIndex]?.scrollIntoView?.({ block: "nearest" });
  }, [highlightedIndex, isOpen]);

  const selectOption = (opt: SelectOption) => {
    if (opt.disabled) return;
    if (value === undefined) {
      setUncontrolledValue(opt.value);
    }
    onValueChange?.(opt.value);
    setOpen(false);
    triggerRef.current?.focus({ preventScroll: true });
  };

  const findNextEnabledIndex = (start: number, delta: 1 | -1): number => {
    if (options.length === 0) return -1;
    for (let step = 1; step <= options.length; step += 1) {
      const candidate = (start + delta * step + options.length) % options.length;
      if (!options[candidate]?.disabled) return candidate;
    }
    return -1;
  };

  const handleTriggerKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!isOpen) {
        setOpen(true);
        return;
      }
      const next = findNextEnabledIndex(
        highlightedIndex < 0 ? 0 : highlightedIndex,
        event.key === "ArrowDown" ? 1 : -1,
      );
      if (next >= 0) setHighlightedIndex(next);
      return;
    }
    if (event.key === "Home" && isOpen) {
      event.preventDefault();
      const first = options.findIndex((o) => !o.disabled);
      if (first >= 0) setHighlightedIndex(first);
      return;
    }
    if (event.key === "End" && isOpen) {
      event.preventDefault();
      for (let i = options.length - 1; i >= 0; i -= 1) {
        if (!options[i]?.disabled) {
          setHighlightedIndex(i);
          break;
        }
      }
      return;
    }
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (!isOpen) {
        setOpen(true);
      } else if (highlightedIndex >= 0 && options[highlightedIndex]) {
        selectOption(options[highlightedIndex]!);
      }
    }
  };

  const activeDescendantId =
    isOpen && highlightedIndex >= 0 && options[highlightedIndex]
      ? `${listboxId}-opt-${highlightedIndex}`
      : undefined;

  const listboxPanel = isOpen ? (
    <div
      ref={popoverRef}
      id={listboxId}
      role="listbox"
      aria-label={label ?? ariaLabel ?? placeholder}
      className={styles.content}
      style={floatingStyle ?? undefined}
      data-state="open"
      {...{ [FLOATING_LAYER_ATTR]: "true" }}
    >
      <ScrollArea axis="vertical" overscroll="contain" className={styles.scrollArea}>
        <div className={styles.viewport}>
          {options.map((option, optIndex) => {
            const selected = option.value === currentValue;
            const highlighted = optIndex === highlightedIndex;
            return (
              <button
                key={option.value}
                ref={(node) => {
                  optionRefs.current[optIndex] = node;
                }}
                id={`${listboxId}-opt-${optIndex}`}
                type="button"
                role="option"
                aria-selected={selected}
                disabled={option.disabled}
                data-disabled={option.disabled ? "" : undefined}
                data-highlighted={highlighted ? "" : undefined}
                data-state={selected ? "checked" : "unchecked"}
                className={styles.item}
                onPointerEnter={() => setHighlightedIndex(optIndex)}
                onClick={() => selectOption(option)}
              >
                <span className={styles.itemBody}>
                  {option.icon ? (
                    <span className={styles.optionIcon} aria-hidden="true">{option.icon}</span>
                  ) : option.tone ? (
                    <span className={styles.toneDot} data-tone={option.tone} aria-hidden="true" />
                  ) : null}
                  <span className={styles.itemTextCol}>
                    <span className={styles.itemLabel}>{option.label}</span>
                    {option.description ? (
                      <span className={styles.itemDesc}>{option.description}</span>
                    ) : null}
                  </span>
                </span>
                {selected ? (
                  <span className={styles.indicator} aria-hidden="true">
                    <Check size={15} strokeWidth={1.85} />
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      </ScrollArea>
    </div>
  ) : null;

  return (
    <div ref={rootRef} className={styles.field} dir={dir}>
      {label ? (
        <label htmlFor={controlId} className={styles.label}>
          {label}
          {required ? <span className={styles.required} aria-hidden="true"> *</span> : null}
        </label>
      ) : null}
      {name ? (
        <input type="hidden" name={name} value={currentValue} disabled={disabled} />
      ) : null}
      <div className={styles.controlWrap}>
        <button
          ref={assignTriggerRef}
          type="button"
          id={controlId}
          role="combobox"
          aria-expanded={isOpen}
          aria-haspopup="listbox"
          aria-controls={listboxId}
          aria-activedescendant={activeDescendantId}
          aria-required={required || undefined}
          aria-label={!label ? (ariaLabel ?? placeholder) : ariaLabel}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          disabled={disabled}
          data-disabled={disabled ? "" : undefined}
          data-state={isOpen ? "open" : "closed"}
          data-size={size}
          data-testid={testId}
          className={[styles.trigger, className].filter(Boolean).join(" ")}
          onClick={() => setOpen(!isOpen)}
          onKeyDown={handleTriggerKeyDown}
        >
          <span className={styles.valueWrap}>
            {activeOption?.icon ? (
              <span className={styles.optionIcon} aria-hidden="true">{activeOption.icon}</span>
            ) : activeOption?.tone ? (
              <span className={styles.toneDot} data-tone={activeOption.tone} aria-hidden="true" />
            ) : null}
            <span className={styles.valueText}>
              <AnimatePresence initial={false} custom={direction}>
                <motion.span
                  key={currentValue ? `value-${currentValue}` : "placeholder"}
                  data-placeholder={currentValue ? undefined : ""}
                  custom={direction}
                  variants={reduceMotion ? valueFade : valueRoll}
                  initial="enter"
                  animate="center"
                  exit="exit"
                >
                  {shown}
                </motion.span>
              </AnimatePresence>
            </span>
          </span>
          <span className={styles.chevron} aria-hidden="true">
            <ChevronDown size={16} strokeWidth={1.75} />
          </span>
        </button>

        {listboxPanel && typeof document !== "undefined"
          ? (() => {
              const target = portalContainer ?? resolveFloatingPortalContainer(triggerRef.current);
              return target ? createPortal(listboxPanel, target) : listboxPanel;
            })()
          : listboxPanel}
      </div>
      {description ? <span id={hintId} className={styles.hint}>{description}</span> : null}
      {error ? <span id={errorId} className={styles.error} role="alert">{error}</span> : null}
    </div>
  );
});

export interface EnumSelectOption extends SelectOption {
  readonly tone?: BadgeTone;
}

export interface EnumSelectProps extends Omit<SelectProps, "options"> {
  options: readonly EnumSelectOption[];
  /** Optional tone map keyed by option value (used when an option does not declare an explicit `tone`). */
  toneMap?: Readonly<Record<string, BadgeTone>>;
}

/**
 * Controlled enum selector built on standard accessible combobox/listbox (zero native `<select>`).
 * Displays semantic tone dots beside enum values in both trigger and popover listbox.
 */
export const EnumSelect = forwardRef<HTMLButtonElement, EnumSelectProps>(function EnumSelect(
  { options, toneMap, ...props },
  ref,
) {
  const enrichedOptions: readonly SelectOption[] = toneMap
    ? options.map((opt) => ({
        ...opt,
        tone: opt.tone ?? toneMap[opt.value],
      }))
    : options;

  return <Select {...props} ref={ref} options={enrichedOptions} />;
});

Select.displayName = "Select";
EnumSelect.displayName = "EnumSelect";
