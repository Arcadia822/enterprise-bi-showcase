"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { Calendar, ChevronLeft, ChevronRight, Clock, X } from "lucide-react";
import { Button } from "../button/button";
import {
  computeFloatingLayerStyle,
  FLOATING_LAYER_ATTR,
  resolveFloatingPortalContainer,
} from "../lib/floating-portal";
import { ScrollArea } from "../scroll-area/scroll-area";
import {
  addDaysIso,
  buildMonthGrid,
  isValidIsoDate,
  parseMonthIsoParts,
  shiftMonthIso,
  toLocalIsoDate,
  type CalendarGridCell,
} from "../date-range-picker/date-range-utils";
import styles from "./date-picker.module.css";

export interface DatePickerProps {
  /** Selected ISO date string (`YYYY-MM-DD`) or empty string / null / undefined. */
  readonly value?: string | null;
  readonly defaultValue?: string;
  readonly onChange?: (next: string) => void;
  readonly label?: string;
  readonly description?: string;
  readonly error?: string;
  readonly required?: boolean;
  readonly placeholder?: string;
  readonly minDate?: string;
  readonly maxDate?: string;
  readonly weekStartsOn?: 0 | 1;
  readonly locale?: "zh" | "en";
  readonly clearable?: boolean;
  readonly disabled?: boolean;
  readonly align?: "start" | "center" | "end";
  readonly id?: string;
  readonly className?: string;
  readonly "aria-label"?: string;
  readonly "data-testid"?: string;
}

export interface DateTimePickerProps
  extends Omit<DatePickerProps, "value" | "defaultValue" | "onChange"> {
  /** Selected local datetime string (`YYYY-MM-DDTHH:mm`) or ISO string. */
  readonly value?: string | null;
  readonly defaultValue?: string;
  /** Emits local `YYYY-MM-DDTHH:mm` (or `""` when cleared). */
  readonly onChange?: (next: string) => void;
  /** Step in minutes for the minute picker list (default 5; values 1, 5, 10, 15, 30 supported). */
  readonly minuteStep?: number;
}

const useIsoLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function isDateDisabled(iso: string, minDate?: string, maxDate?: string): boolean {
  if (minDate && isValidIsoDate(minDate) && iso < minDate) return true;
  if (maxDate && isValidIsoDate(maxDate) && iso > maxDate) return true;
  return false;
}

function getWeekdays(
  isZh: boolean,
  weekStartsOn: 0 | 1,
): readonly [string, string, string, string, string, string, string] {
  if (isZh) {
    return weekStartsOn === 1
      ? ["一", "二", "三", "四", "五", "六", "日"]
      : ["日", "一", "二", "三", "四", "五", "六"];
  }
  return weekStartsOn === 1
    ? ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"]
    : ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
}

function formatMonthHeading(monthIso: string, isZh: boolean): string {
  const parts = parseMonthIsoParts(monthIso);
  if (!parts) return monthIso;
  if (isZh) {
    return `${parts.year}年${parts.month}月`;
  }
  return `${parts.year}-${pad2(parts.month)}`;
}

function chunkGridWeeks(cells: readonly CalendarGridCell[]): CalendarGridCell[][] {
  const weeks: CalendarGridCell[][] = [];
  for (let i = 0; i < cells.length; i += 7) {
    weeks.push(cells.slice(i, i + 7));
  }
  return weeks;
}

function resolveGridTabStop(
  grid: readonly CalendarGridCell[],
  preferredIso: string,
  minDate?: string,
  maxDate?: string,
): string | null {
  if (
    preferredIso &&
    grid.some((c) => c.iso === preferredIso && !isDateDisabled(c.iso, minDate, maxDate))
  ) {
    return preferredIso;
  }
  const firstEnabledInMonth = grid.find(
    (c) => c.inMonth && !isDateDisabled(c.iso, minDate, maxDate),
  );
  if (firstEnabledInMonth) return firstEnabledInMonth.iso;
  const firstEnabledAny = grid.find((c) => !isDateDisabled(c.iso, minDate, maxDate));
  return firstEnabledAny ? firstEnabledAny.iso : null;
}

function isNarrowViewport(): boolean {
  if (typeof window === "undefined") return false;
  if (window.innerWidth < 640) return true;
  return Boolean(
    typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches,
  );
}

/**
 * Parses `YYYY-MM-DDTHH:mm`, `YYYY-MM-DD HH:mm`, or full ISO timestamp into local date + HH:mm parts.
 */
export function parseDateTimeParts(raw: string | null | undefined): {
  readonly date: string;
  readonly hour: number;
  readonly minute: number;
} | null {
  if (!raw || typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const localMatch = trimmed.match(/^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}):(\d{2}))?/);
  if (localMatch && isValidIsoDate(localMatch[1]!)) {
    if (/(?:Z|[+-]\d{2}:?\d{2})$/i.test(trimmed)) {
      const parsed = new Date(trimmed);
      if (!Number.isNaN(parsed.getTime())) {
        return {
          date: toLocalIsoDate(parsed),
          hour: parsed.getHours(),
          minute: parsed.getMinutes(),
        };
      }
    }
    const hour = localMatch[2] !== undefined ? Math.min(23, Math.max(0, Number(localMatch[2]))) : 9;
    const minute = localMatch[3] !== undefined ? Math.min(59, Math.max(0, Number(localMatch[3]))) : 0;
    return { date: localMatch[1]!, hour, minute };
  }
  return null;
}

export function formatDateTimeDisplay(
  raw: string | null | undefined,
  includeTime: boolean,
): string {
  if (!raw) return "";
  const parts = parseDateTimeParts(raw);
  if (!parts) return "";
  if (!includeTime) return parts.date;
  return `${parts.date} ${pad2(parts.hour)}:${pad2(parts.minute)}`;
}

/**
 * Standard accessible single-date picker with portaled custom calendar popover
 * (zero native `<input type="date">` browser quirks).
 */
export function DatePicker({
  value: controlledValue,
  defaultValue = "",
  onChange,
  label,
  description,
  error,
  required,
  placeholder,
  minDate,
  maxDate,
  weekStartsOn = 1,
  locale = "zh",
  clearable = true,
  disabled = false,
  align = "start",
  id,
  className,
  "aria-label": ariaLabel,
  "data-testid": testId,
}: DatePickerProps) {
  const isZh = locale === "zh";
  const generatedId = useId();
  const controlId = id ?? generatedId;
  const hintId = description ? `${controlId}-description` : undefined;
  const errorId = error ? `${controlId}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(" ") || undefined;

  const [uncontrolledValue, setUncontrolledValue] = useState(defaultValue);
  const currentValue = controlledValue !== undefined ? (controlledValue ?? "") : uncontrolledValue;
  const validSelectedDate = isValidIsoDate(currentValue) ? currentValue : "";

  const todayIso = useMemo(() => toLocalIsoDate(new Date()), []);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [viewMonth, setViewMonth] = useState<string>(() =>
    (validSelectedDate || todayIso).slice(0, 7),
  );
  const [focusedDate, setFocusedDate] = useState<string>(() => validSelectedDate || todayIso);
  const [portalContainer, setPortalContainer] = useState<HTMLElement | null>(null);
  const [floatingStyle, setFloatingStyle] = useState<CSSProperties | null>(null);

  const updatePosition = useCallback(() => {
    const container = resolveFloatingPortalContainer(triggerRef.current);
    setPortalContainer(container);
    const narrow = isNarrowViewport();
    const measuredWidth = popoverRef.current?.offsetWidth || 0;
    const preferredWidth = Math.max(narrow ? 330 : 266, measuredWidth);
    setFloatingStyle(
      computeFloatingLayerStyle({
        trigger: triggerRef.current,
        portalContainer: container,
        align,
        preferredWidth,
        preferredHeight: narrow ? 410 : 340,
        minWidth: 240,
        gap: 6,
      }),
    );
  }, [align]);

  useIsoLayoutEffect(() => {
    if (!open) return;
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
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;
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
  }, [open]);

  const commit = (next: string) => {
    if (controlledValue === undefined) {
      setUncontrolledValue(next);
    }
    onChange?.(next);
  };

  const handleOpenChange = (nextOpen: boolean) => {
    if (disabled && nextOpen) return;
    setOpen(nextOpen);
    if (nextOpen) {
      const anchor = validSelectedDate || todayIso;
      setViewMonth(anchor.slice(0, 7));
      setFocusedDate(anchor);
    }
  };

  const handleGridKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    let deltaDays = 0;
    let deltaMonths = 0;
    if (event.key === "ArrowLeft") deltaDays = -1;
    else if (event.key === "ArrowRight") deltaDays = 1;
    else if (event.key === "ArrowUp") deltaDays = -7;
    else if (event.key === "ArrowDown") deltaDays = 7;
    else if (event.key === "PageUp") deltaMonths = -1;
    else if (event.key === "PageDown") deltaMonths = 1;
    else return;

    event.preventDefault();
    const base = isValidIsoDate(focusedDate) ? focusedDate : todayIso;
    const nextIso =
      deltaMonths !== 0
        ? `${shiftMonthIso(base.slice(0, 7), deltaMonths)}-${base.slice(8, 10)}`
        : addDaysIso(base, deltaDays);
    const resolvedIso = isValidIsoDate(nextIso)
      ? nextIso
      : `${shiftMonthIso(base.slice(0, 7), deltaMonths)}-01`;
    setFocusedDate(resolvedIso);
    setViewMonth(resolvedIso.slice(0, 7));
    requestAnimationFrame(() => {
      popoverRef.current
        ?.querySelector<HTMLButtonElement>(`button[data-date="${resolvedIso}"]`)
        ?.focus({ preventScroll: true });
    });
  };

  const grid = useMemo(() => buildMonthGrid(viewMonth, weekStartsOn), [viewMonth, weekStartsOn]);
  const weeks = useMemo(() => chunkGridWeeks(grid), [grid]);
  const tabStopIso = useMemo(
    () => resolveGridTabStop(grid, focusedDate, minDate, maxDate),
    [grid, focusedDate, minDate, maxDate],
  );
  const weekdays = useMemo(() => getWeekdays(isZh, weekStartsOn), [isZh, weekStartsOn]);
  const resolvedPlaceholder = placeholder ?? (isZh ? "选择日期" : "Select date");

  const shiftViewMonth = (delta: number) => {
    const nextMonth = shiftMonthIso(viewMonth, delta);
    setViewMonth(nextMonth);
    const nextGrid = buildMonthGrid(nextMonth, weekStartsOn);
    const nextFocus = resolveGridTabStop(nextGrid, "", minDate, maxDate);
    if (nextFocus) {
      setFocusedDate(nextFocus);
    }
  };

  const popoverNode = open ? (
    <div
      ref={popoverRef}
      className={styles.popover}
      style={floatingStyle ?? undefined}
      data-align={align}
      {...{ [FLOATING_LAYER_ATTR]: "true" }}
    >
      <div className={styles.calendarPanel} role="dialog" aria-label={resolvedPlaceholder}>
        <div className={styles.calHeader}>
          <button
            type="button"
            className={styles.navBtn}
            aria-label={isZh ? "上个月" : "Previous month"}
            onClick={() => shiftViewMonth(-1)}
          >
            <ChevronLeft size={15} strokeWidth={1.75} aria-hidden="true" />
          </button>
          <span className={styles.monthLabel}>{formatMonthHeading(viewMonth, isZh)}</span>
          <button
            type="button"
            className={styles.navBtn}
            aria-label={isZh ? "下个月" : "Next month"}
            onClick={() => shiftViewMonth(1)}
          >
            <ChevronRight size={15} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>

        <div className={styles.weekdayRow} aria-hidden="true">
          {weekdays.map((day) => (
            <span key={day} className={styles.weekday}>
              {day}
            </span>
          ))}
        </div>

        <div
          className={styles.dayGrid}
          role="grid"
          aria-label={formatMonthHeading(viewMonth, isZh)}
          onKeyDown={handleGridKeyDown}
        >
          {weeks.map((week, weekIdx) => (
            <div key={weekIdx} role="row" className={styles.weekRow}>
              {week.map((cell) => {
                const cellDisabled = isDateDisabled(cell.iso, minDate, maxDate);
                const selected = cell.iso === validSelectedDate;
                const isToday = cell.iso === todayIso;
                const isTabStop = !cellDisabled && cell.iso === tabStopIso;
                return (
                  <div key={cell.iso} role="gridcell" className={styles.dayCell}>
                    <button
                      type="button"
                      className={styles.dayBtn}
                      disabled={cellDisabled}
                      tabIndex={isTabStop ? 0 : -1}
                      aria-pressed={selected}
                      aria-label={cell.iso}
                      data-outside={!cell.inMonth ? "true" : undefined}
                      data-selected={selected ? "true" : undefined}
                      data-today={isToday ? "true" : undefined}
                      data-date={cell.iso}
                      onFocus={() => setFocusedDate(cell.iso)}
                      onClick={() => {
                        commit(cell.iso);
                        setOpen(false);
                        triggerRef.current?.focus({ preventScroll: true });
                      }}
                    >
                      {cell.day}
                    </button>
                  </div>
                );
              })}
            </div>
          ))}
        </div>

        <div className={styles.calFooter}>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={isDateDisabled(todayIso, minDate, maxDate)}
            onClick={() => {
              commit(todayIso);
              setOpen(false);
              triggerRef.current?.focus({ preventScroll: true });
            }}
          >
            {isZh ? "今天" : "Today"}
          </Button>
          {clearable && validSelectedDate ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                commit("");
                setOpen(false);
                triggerRef.current?.focus({ preventScroll: true });
              }}
            >
              {isZh ? "清除" : "Clear"}
            </Button>
          ) : null}
        </div>
      </div>
    </div>
  ) : null;

  return (
    <div ref={rootRef} className={styles.field}>
      {label ? (
        <label htmlFor={controlId} className={styles.label}>
          {label}
          {required ? (
            <span className={styles.required} aria-hidden="true">
              {" "}
              *
            </span>
          ) : null}
        </label>
      ) : null}

      <div className={styles.triggerShell}>
        <button
          ref={triggerRef}
          type="button"
          id={controlId}
          disabled={disabled}
          aria-label={!label ? (ariaLabel ?? resolvedPlaceholder) : ariaLabel}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          aria-haspopup="dialog"
          aria-expanded={open}
          data-testid={testId}
          data-filled={validSelectedDate ? "true" : undefined}
          className={[styles.trigger, className].filter(Boolean).join(" ")}
          onClick={() => handleOpenChange(!open)}
        >
          <Calendar size={15} strokeWidth={1.75} className={styles.triggerIcon} aria-hidden="true" />
          <span
            className={styles.triggerText}
            data-placeholder={validSelectedDate ? undefined : "true"}
          >
            {validSelectedDate || resolvedPlaceholder}
          </span>
        </button>
        {clearable && validSelectedDate && !disabled ? (
          <button
            type="button"
            className={styles.clearBtn}
            aria-label={isZh ? "清除日期" : "Clear date"}
            onClick={() => commit("")}
          >
            <X size={14} strokeWidth={1.75} aria-hidden="true" />
          </button>
        ) : null}

        {popoverNode && typeof document !== "undefined"
          ? (() => {
              const target = portalContainer ?? resolveFloatingPortalContainer(triggerRef.current);
              return target ? createPortal(popoverNode, target) : popoverNode;
            })()
          : popoverNode}
      </div>

      {description ? (
        <span id={hintId} className={styles.description}>
          {description}
        </span>
      ) : null}
      {error ? (
        <span id={errorId} className={styles.error} role="alert">
          {error}
        </span>
      ) : null}
    </div>
  );
}

/**
 * Standard accessible date + time picker with portaled custom calendar and custom scrollable
 * hour/minute selector (zero native `<input type="datetime-local">` or `<select>`).
 */
export function DateTimePicker({
  value: controlledValue,
  defaultValue = "",
  onChange,
  minuteStep = 5,
  label,
  description,
  error,
  required,
  placeholder,
  minDate,
  maxDate,
  weekStartsOn = 1,
  locale = "zh",
  clearable = true,
  disabled = false,
  align = "start",
  id,
  className,
  "aria-label": ariaLabel,
  "data-testid": testId,
}: DateTimePickerProps) {
  const isZh = locale === "zh";
  const generatedId = useId();
  const controlId = id ?? generatedId;
  const hintId = description ? `${controlId}-description` : undefined;
  const errorId = error ? `${controlId}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(" ") || undefined;

  const [uncontrolledValue, setUncontrolledValue] = useState(defaultValue);
  const currentValue = controlledValue !== undefined ? (controlledValue ?? "") : uncontrolledValue;
  const parsed = useMemo(() => parseDateTimeParts(currentValue), [currentValue]);

  const todayIso = useMemo(() => toLocalIsoDate(new Date()), []);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [viewMonth, setViewMonth] = useState<string>(() =>
    (parsed?.date || todayIso).slice(0, 7),
  );
  const [draftDate, setDraftDate] = useState<string>(() => parsed?.date || todayIso);
  const [focusedDate, setFocusedDate] = useState<string>(() => parsed?.date || todayIso);
  const [draftHour, setDraftHour] = useState<number>(() => parsed?.hour ?? 18);
  const [draftMinute, setDraftMinute] = useState<number>(() => parsed?.minute ?? 0);
  const [portalContainer, setPortalContainer] = useState<HTMLElement | null>(null);
  const [floatingStyle, setFloatingStyle] = useState<CSSProperties | null>(null);

  const updatePosition = useCallback(() => {
    const container = resolveFloatingPortalContainer(triggerRef.current);
    setPortalContainer(container);
    const narrow = isNarrowViewport();
    const measuredWidth = popoverRef.current?.offsetWidth || 0;
    const preferredWidth = Math.max(narrow ? 332 : 392, measuredWidth);
    setFloatingStyle(
      computeFloatingLayerStyle({
        trigger: triggerRef.current,
        portalContainer: container,
        align,
        preferredWidth,
        preferredHeight: narrow ? 490 : 340,
        minWidth: 240,
        gap: 6,
      }),
    );
  }, [align]);

  useIsoLayoutEffect(() => {
    if (!open) return;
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
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;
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
  }, [open]);

  const safeStep = Math.max(1, Math.min(30, Math.round(minuteStep)));
  const hours = useMemo(() => Array.from({ length: 24 }, (_, h) => h), []);
  const minutes = useMemo(() => {
    const out: number[] = [];
    for (let m = 0; m < 60; m += safeStep) {
      out.push(m);
    }
    if (draftMinute % safeStep !== 0 && !out.includes(draftMinute)) {
      out.push(draftMinute);
      out.sort((a, b) => a - b);
    }
    return out;
  }, [draftMinute, safeStep]);

  const commit = (next: string) => {
    if (controlledValue === undefined) {
      setUncontrolledValue(next);
    }
    onChange?.(next);
  };

  const handleOpenChange = (nextOpen: boolean) => {
    if (disabled && nextOpen) return;
    setOpen(nextOpen);
    if (nextOpen) {
      const nextDate = parsed?.date || todayIso;
      setDraftDate(nextDate);
      setFocusedDate(nextDate);
      setDraftHour(parsed?.hour ?? 18);
      setDraftMinute(parsed?.minute ?? 0);
      setViewMonth(nextDate.slice(0, 7));
    }
  };

  const handleGridKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    let deltaDays = 0;
    let deltaMonths = 0;
    if (event.key === "ArrowLeft") deltaDays = -1;
    else if (event.key === "ArrowRight") deltaDays = 1;
    else if (event.key === "ArrowUp") deltaDays = -7;
    else if (event.key === "ArrowDown") deltaDays = 7;
    else if (event.key === "PageUp") deltaMonths = -1;
    else if (event.key === "PageDown") deltaMonths = 1;
    else return;

    event.preventDefault();
    const base = isValidIsoDate(focusedDate) ? focusedDate : draftDate || todayIso;
    const nextIso =
      deltaMonths !== 0
        ? `${shiftMonthIso(base.slice(0, 7), deltaMonths)}-${base.slice(8, 10)}`
        : addDaysIso(base, deltaDays);
    const resolvedIso = isValidIsoDate(nextIso)
      ? nextIso
      : `${shiftMonthIso(base.slice(0, 7), deltaMonths)}-01`;
    setFocusedDate(resolvedIso);
    setViewMonth(resolvedIso.slice(0, 7));
    requestAnimationFrame(() => {
      popoverRef.current
        ?.querySelector<HTMLButtonElement>(`button[data-date="${resolvedIso}"]`)
        ?.focus({ preventScroll: true });
    });
  };

  const handleTimeListKeyDown = (
    event: ReactKeyboardEvent<HTMLDivElement>,
    values: readonly number[],
    current: number,
    onSelect: (next: number) => void,
    kind: "hour" | "minute",
  ) => {
    const idx = values.indexOf(current);
    let nextIdx = -1;
    if (event.key === "ArrowDown") nextIdx = (idx + 1) % values.length;
    else if (event.key === "ArrowUp") nextIdx = (idx - 1 + values.length) % values.length;
    else if (event.key === "Home") nextIdx = 0;
    else if (event.key === "End") nextIdx = values.length - 1;
    else return;

    event.preventDefault();
    const nextVal = values[nextIdx];
    if (nextVal === undefined) return;
    onSelect(nextVal);
    requestAnimationFrame(() => {
      const btn = popoverRef.current?.querySelector<HTMLButtonElement>(
        `button[data-time-${kind}="${nextVal}"]`,
      );
      btn?.focus({ preventScroll: true });
      btn?.scrollIntoView?.({ block: "nearest" });
    });
  };

  const grid = useMemo(() => buildMonthGrid(viewMonth, weekStartsOn), [viewMonth, weekStartsOn]);
  const weeks = useMemo(() => chunkGridWeeks(grid), [grid]);
  const tabStopIso = useMemo(
    () => resolveGridTabStop(grid, focusedDate, minDate, maxDate),
    [grid, focusedDate, minDate, maxDate],
  );
  const weekdays = useMemo(() => getWeekdays(isZh, weekStartsOn), [isZh, weekStartsOn]);
  const resolvedPlaceholder = placeholder ?? (isZh ? "选择日期与时间" : "Select date & time");
  const displayValue = parsed ? formatDateTimeDisplay(currentValue, true) : "";

  const shiftViewMonth = (delta: number) => {
    const nextMonth = shiftMonthIso(viewMonth, delta);
    setViewMonth(nextMonth);
    const nextGrid = buildMonthGrid(nextMonth, weekStartsOn);
    const nextFocus = resolveGridTabStop(nextGrid, "", minDate, maxDate);
    if (nextFocus) {
      setFocusedDate(nextFocus);
    }
  };

  const applyDraft = () => {
    if (!isValidIsoDate(draftDate) || isDateDisabled(draftDate, minDate, maxDate)) return;
    commit(`${draftDate}T${pad2(draftHour)}:${pad2(draftMinute)}`);
    setOpen(false);
    triggerRef.current?.focus({ preventScroll: true });
  };

  const popoverNode = open ? (
    <div
      ref={popoverRef}
      className={styles.popover}
      style={floatingStyle ?? undefined}
      data-align={align}
      {...{ [FLOATING_LAYER_ATTR]: "true" }}
    >
      <div className={styles.dateTimeBody} role="dialog" aria-label={resolvedPlaceholder}>
        <div className={styles.dateTimeSplit}>
          <div className={styles.calendarPanel}>
            <div className={styles.calHeader}>
              <button
                type="button"
                className={styles.navBtn}
                aria-label={isZh ? "上个月" : "Previous month"}
                onClick={() => shiftViewMonth(-1)}
              >
                <ChevronLeft size={15} strokeWidth={1.75} aria-hidden="true" />
              </button>
              <span className={styles.monthLabel}>{formatMonthHeading(viewMonth, isZh)}</span>
              <button
                type="button"
                className={styles.navBtn}
                aria-label={isZh ? "下个月" : "Next month"}
                onClick={() => shiftViewMonth(1)}
              >
                <ChevronRight size={15} strokeWidth={1.75} aria-hidden="true" />
              </button>
            </div>

            <div className={styles.weekdayRow} aria-hidden="true">
              {weekdays.map((day) => (
                <span key={day} className={styles.weekday}>
                  {day}
                </span>
              ))}
            </div>

            <div
              className={styles.dayGrid}
              role="grid"
              aria-label={formatMonthHeading(viewMonth, isZh)}
              onKeyDown={handleGridKeyDown}
            >
              {weeks.map((week, weekIdx) => (
                <div key={weekIdx} role="row" className={styles.weekRow}>
                  {week.map((cell) => {
                    const cellDisabled = isDateDisabled(cell.iso, minDate, maxDate);
                    const selected = cell.iso === draftDate;
                    const isToday = cell.iso === todayIso;
                    const isTabStop = !cellDisabled && cell.iso === tabStopIso;
                    return (
                      <div key={cell.iso} role="gridcell" className={styles.dayCell}>
                        <button
                          type="button"
                          className={styles.dayBtn}
                          disabled={cellDisabled}
                          tabIndex={isTabStop ? 0 : -1}
                          aria-pressed={selected}
                          aria-label={cell.iso}
                          data-outside={!cell.inMonth ? "true" : undefined}
                          data-selected={selected ? "true" : undefined}
                          data-today={isToday ? "true" : undefined}
                          data-date={cell.iso}
                          onFocus={() => setFocusedDate(cell.iso)}
                          onClick={() => {
                            setDraftDate(cell.iso);
                            setFocusedDate(cell.iso);
                          }}
                        >
                          {cell.day}
                        </button>
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>

          <div className={styles.timeColumns}>
            <div className={styles.timeHeader}>
              <Clock size={13} strokeWidth={1.75} aria-hidden="true" />
              <span>{`${pad2(draftHour)}:${pad2(draftMinute)}`}</span>
            </div>
            <div className={styles.timeLists}>
              <ScrollArea axis="vertical" overscroll="contain" className={styles.timeScroll}>
                <div
                  className={styles.timeList}
                  role="listbox"
                  aria-label={isZh ? "小时" : "Hour"}
                  onKeyDown={(e) =>
                    handleTimeListKeyDown(e, hours, draftHour, setDraftHour, "hour")
                  }
                >
                  {hours.map((h) => {
                    const active = h === draftHour;
                    return (
                      <button
                        key={h}
                        type="button"
                        role="option"
                        tabIndex={active ? 0 : -1}
                        aria-selected={active}
                        className={styles.timeOption}
                        data-time-hour={h}
                        data-selected={active ? "true" : undefined}
                        onClick={() => setDraftHour(h)}
                      >
                        {pad2(h)}
                      </button>
                    );
                  })}
                </div>
              </ScrollArea>
              <ScrollArea axis="vertical" overscroll="contain" className={styles.timeScroll}>
                <div
                  className={styles.timeList}
                  role="listbox"
                  aria-label={isZh ? "分钟" : "Minute"}
                  onKeyDown={(e) =>
                    handleTimeListKeyDown(e, minutes, draftMinute, setDraftMinute, "minute")
                  }
                >
                  {minutes.map((m) => {
                    const active = m === draftMinute;
                    return (
                      <button
                        key={m}
                        type="button"
                        role="option"
                        tabIndex={active ? 0 : -1}
                        aria-selected={active}
                        className={styles.timeOption}
                        data-time-minute={m}
                        data-selected={active ? "true" : undefined}
                        onClick={() => setDraftMinute(m)}
                      >
                        {pad2(m)}
                      </button>
                    );
                  })}
                </div>
              </ScrollArea>
            </div>
          </div>
        </div>

        <div className={styles.calFooter}>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={isDateDisabled(todayIso, minDate, maxDate)}
            onClick={() => {
              const now = new Date();
              const nextDate = toLocalIsoDate(now);
              const nextHour = now.getHours();
              const nextMinute = Math.floor(now.getMinutes() / safeStep) * safeStep;
              setDraftDate(nextDate);
              setFocusedDate(nextDate);
              setDraftHour(nextHour);
              setDraftMinute(nextMinute);
              setViewMonth(nextDate.slice(0, 7));
            }}
          >
            {isZh ? "此刻" : "Now"}
          </Button>
          <div className={styles.calFooterRight}>
            {clearable && displayValue ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  commit("");
                  setOpen(false);
                  triggerRef.current?.focus({ preventScroll: true });
                }}
              >
                {isZh ? "清除" : "Clear"}
              </Button>
            ) : null}
            <Button
              type="button"
              variant="primary"
              size="sm"
              data-testid={testId ? `${testId}-confirm` : "datetime-picker-confirm"}
              onClick={applyDraft}
            >
              {isZh ? "确定" : "Confirm"}
            </Button>
          </div>
        </div>
      </div>
    </div>
  ) : null;

  return (
    <div ref={rootRef} className={styles.field}>
      {label ? (
        <label htmlFor={controlId} className={styles.label}>
          {label}
          {required ? (
            <span className={styles.required} aria-hidden="true">
              {" "}
              *
            </span>
          ) : null}
        </label>
      ) : null}

      <div className={styles.triggerShell}>
        <button
          ref={triggerRef}
          type="button"
          id={controlId}
          disabled={disabled}
          aria-label={!label ? (ariaLabel ?? resolvedPlaceholder) : ariaLabel}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          aria-haspopup="dialog"
          aria-expanded={open}
          data-testid={testId}
          data-filled={displayValue ? "true" : undefined}
          className={[styles.trigger, className].filter(Boolean).join(" ")}
          onClick={() => handleOpenChange(!open)}
        >
          <Calendar size={15} strokeWidth={1.75} className={styles.triggerIcon} aria-hidden="true" />
          <span
            className={styles.triggerText}
            data-placeholder={displayValue ? undefined : "true"}
          >
            {displayValue || resolvedPlaceholder}
          </span>
        </button>
        {clearable && displayValue && !disabled ? (
          <button
            type="button"
            className={styles.clearBtn}
            aria-label={isZh ? "清除日期时间" : "Clear date and time"}
            onClick={() => commit("")}
          >
            <X size={14} strokeWidth={1.75} aria-hidden="true" />
          </button>
        ) : null}

        {popoverNode && typeof document !== "undefined"
          ? (() => {
              const target = portalContainer ?? resolveFloatingPortalContainer(triggerRef.current);
              return target ? createPortal(popoverNode, target) : popoverNode;
            })()
          : popoverNode}
      </div>

      {description ? (
        <span id={hintId} className={styles.description}>
          {description}
        </span>
      ) : null}
      {error ? (
        <span id={errorId} className={styles.error} role="alert">
          {error}
        </span>
      ) : null}
    </div>
  );
}
