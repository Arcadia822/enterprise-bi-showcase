"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import { Calendar, ChevronLeft, ChevronRight, RotateCcw } from "lucide-react";
import { Button } from "../button/button";
import { useToday } from "../lib/use-today";
import { Popover, PopoverContent, PopoverTrigger } from "../popover/popover";
import {
  ALL_TIME_DATE_RANGE_PRESETS,
  DEFAULT_DATE_RANGE_PRESETS,
  addDaysIso,
  buildMonthGrid,
  clampDateToBounds,
  computeDateRangePreset,
  formatDateRangeDisplay,
  getMonthBoundsIso,
  inferMatchingPreset,
  isValidIsoDate,
  normalizeDateRange,
  parseMonthIsoParts,
  shiftMonthIso,
  toLocalIsoDate,
  type CalendarGridCell,
  type DateRangePreset,
  type DateRangePresetId,
  type DateRangeValue,
} from "./date-range-utils";
import styles from "./date-range-picker.module.css";

export {
  ALL_TIME_DATE_RANGE_PRESETS,
  DEFAULT_DATE_RANGE_PRESETS,
  addDaysIso,
  buildMonthGrid,
  clampDateToBounds,
  computeDateRangePreset,
  formatDateRangeDisplay,
  getMonthBoundsIso,
  inferMatchingPreset,
  isValidIsoDate,
  normalizeDateRange,
  parseMonthIsoParts,
  shiftMonthIso,
  toLocalIsoDate,
  type CalendarGridCell,
  type DateRangePreset,
  type DateRangePresetId,
  type DateRangeValue,
};

export interface DateRangeLabels {
  placeholder?: string;
  presetsHeading?: string;
  customRangeLabel?: string;
  selectingEndHint?: string;
  prevMonthLabel?: string;
  nextMonthLabel?: string;
  startDateLabel?: string;
  endDateLabel?: string;
  applyLabel?: string;
  clearLabel?: string;
  monthFormat?: (year: number, monthIndex0: number) => string;
  weekdayLabels?: readonly [string, string, string, string, string, string, string];
  presets?: Partial<Record<DateRangePresetId, string>>;
}

export interface DateRangePickerProps {
  value: DateRangeValue;
  onChange: (next: DateRangeValue, presetId: DateRangePresetId | "custom") => void;
  referenceDate?: string;
  minDate?: string;
  maxDate?: string;
  presets?: readonly DateRangePresetId[];
  activePreset?: DateRangePresetId | "custom";
  /** Show direct custom start/end date inputs with Apply action inside the popover footer. Default false. */
  showCustomInputs?: boolean;
  /** Show a Reset/Clear button when a date range is active. Default false. */
  clearable?: boolean;
  /** Optional callback fired when the user clicks Reset/Clear (in addition to `onChange`). */
  onClear?: () => void;
  /** Optional initial popover open state (primarily for deterministic stories and tests). Default false. */
  defaultOpen?: boolean;
  weekStartsOn?: 0 | 1;
  locale?: string;
  labels?: DateRangeLabels;
  align?: "start" | "center" | "end";
  disabled?: boolean;
  size?: "sm" | "md";
  className?: string;
  "aria-label"?: string;
  "data-testid"?: string;
}

const DEFAULT_LABELS_EN: Required<Omit<DateRangeLabels, "presets" | "weekdayLabels">> & {
  presets: Record<DateRangePresetId, string>;
} = {
  placeholder: "Select date range",
  presetsHeading: "Quick ranges",
  customRangeLabel: "Custom range",
  selectingEndHint: "Select end date",
  prevMonthLabel: "Previous month",
  nextMonthLabel: "Next month",
  startDateLabel: "Start date",
  endDateLabel: "End date",
  applyLabel: "Apply",
  clearLabel: "Reset",
  monthFormat: (year, monthIndex0) => `${year}-${String(monthIndex0 + 1).padStart(2, "0")}`,
  presets: {
    all: "All time",
    today: "Today",
    last_7_days: "Last 7 days",
    last_30_days: "Last 30 days",
    this_month: "This month",
    last_month: "Last month",
    this_quarter: "This quarter",
    ytd: "Year to date",
  },
};

const DEFAULT_LABELS_ZH: Required<Omit<DateRangeLabels, "presets" | "weekdayLabels">> & {
  presets: Record<DateRangePresetId, string>;
} = {
  placeholder: "选择日期范围",
  presetsHeading: "快捷区间",
  customRangeLabel: "自定义区间",
  selectingEndHint: "请选择结束日期",
  prevMonthLabel: "上个月",
  nextMonthLabel: "下个月",
  startDateLabel: "开始日期",
  endDateLabel: "结束日期",
  applyLabel: "应用",
  clearLabel: "重置",
  monthFormat: (year, monthIndex0) => `${year}年${monthIndex0 + 1}月`,
  presets: {
    all: "全部时间",
    today: "今天",
    last_7_days: "近 7 天",
    last_30_days: "近 30 天",
    this_month: "本月",
    last_month: "上月",
    this_quarter: "本季度",
    ytd: "本年至今",
  },
};

function getDefaultWeekdays(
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

function isDateDisabled(iso: string, minDate?: string, maxDate?: string): boolean {
  if (minDate && isValidIsoDate(minDate) && iso < minDate) return true;
  if (maxDate && isValidIsoDate(maxDate) && iso > maxDate) return true;
  return false;
}

function getInitialLeftMonth(
  value: DateRangeValue,
  referenceDate: string,
  minDate?: string,
  maxDate?: string,
): string {
  const anchorIso = isValidIsoDate(value.endDate)
    ? value.endDate
    : isValidIsoDate(value.startDate)
      ? value.startDate
      : isValidIsoDate(referenceDate)
        ? referenceDate
        : maxDate && isValidIsoDate(maxDate)
          ? maxDate
          : toLocalIsoDate(new Date());
  const anchorMonth = anchorIso.slice(0, 7);
  const candidateLeft = shiftMonthIso(anchorMonth, -1);
  if (minDate && isValidIsoDate(minDate)) {
    const candidateBounds = getMonthBoundsIso(candidateLeft);
    if (candidateBounds.endDate < minDate) {
      return anchorMonth;
    }
  }
  return candidateLeft;
}

export function DateRangePicker({
  value,
  onChange,
  referenceDate,
  minDate,
  maxDate,
  presets = DEFAULT_DATE_RANGE_PRESETS,
  activePreset,
  showCustomInputs = false,
  clearable = false,
  onClear,
  defaultOpen = false,
  weekStartsOn = 1,
  locale = "en-US",
  labels,
  align = "start",
  disabled = false,
  size = "sm",
  className,
  "aria-label": ariaLabel,
  "data-testid": testId = "date-range-picker",
}: DateRangePickerProps) {
  const localToday = useToday();
  const localTodayIso = useMemo(
    () => (localToday ? toLocalIsoDate(localToday) : ""),
    [localToday],
  );
  const hasExplicitRef = Boolean(referenceDate && isValidIsoDate(referenceDate));
  const effectiveReferenceDate = hasExplicitRef
    ? (referenceDate as string)
    : localTodayIso;

  const isZh = locale.toLowerCase().startsWith("zh");
  const baseLabels = isZh ? DEFAULT_LABELS_ZH : DEFAULT_LABELS_EN;
  const resolvedLabels = useMemo(
    () => ({
      placeholder: labels?.placeholder ?? baseLabels.placeholder,
      presetsHeading: labels?.presetsHeading ?? baseLabels.presetsHeading,
      customRangeLabel: labels?.customRangeLabel ?? baseLabels.customRangeLabel,
      selectingEndHint: labels?.selectingEndHint ?? baseLabels.selectingEndHint,
      prevMonthLabel: labels?.prevMonthLabel ?? baseLabels.prevMonthLabel,
      nextMonthLabel: labels?.nextMonthLabel ?? baseLabels.nextMonthLabel,
      startDateLabel: labels?.startDateLabel ?? baseLabels.startDateLabel,
      endDateLabel: labels?.endDateLabel ?? baseLabels.endDateLabel,
      applyLabel: labels?.applyLabel ?? baseLabels.applyLabel,
      clearLabel: labels?.clearLabel ?? baseLabels.clearLabel,
      monthFormat: labels?.monthFormat ?? baseLabels.monthFormat,
      weekdayLabels: labels?.weekdayLabels ?? getDefaultWeekdays(isZh, weekStartsOn),
      presets: { ...baseLabels.presets, ...labels?.presets },
    }),
    [baseLabels, isZh, labels, weekStartsOn],
  );

  const [open, setOpen] = useState(defaultOpen);
  const [draftStart, setDraftStart] = useState<string | null>(null);
  const [hoverDate, setHoverDate] = useState<string | null>(null);
  const [customStartInput, setCustomStartInput] = useState<string>(() =>
    isValidIsoDate(value.startDate) ? value.startDate : "",
  );
  const [customEndInput, setCustomEndInput] = useState<string>(() =>
    isValidIsoDate(value.endDate) ? value.endDate : "",
  );
  const [leftMonth, setLeftMonth] = useState(() =>
    getInitialLeftMonth(value, effectiveReferenceDate, minDate, maxDate),
  );
  const pendingFocusIsoRef = useRef<string | null>(null);
  const gridContainerRef = useRef<HTMLDivElement>(null);

  const rightMonth = useMemo(() => shiftMonthIso(leftMonth, 1), [leftMonth]);

  const handleOpenChange = useCallback(
    (nextOpen: boolean) => {
      if (disabled && nextOpen) return;
      setDraftStart(null);
      setHoverDate(null);
      if (nextOpen) {
        setCustomStartInput(isValidIsoDate(value.startDate) ? value.startDate : "");
        setCustomEndInput(isValidIsoDate(value.endDate) ? value.endDate : "");
        setLeftMonth(
          getInitialLeftMonth(value, effectiveReferenceDate, minDate, maxDate),
        );
      }
      setOpen(nextOpen);
    },
    [disabled, effectiveReferenceDate, maxDate, minDate, value],
  );

  const resolvedActivePreset = useMemo(() => {
    if (activePreset !== undefined) return activePreset;
    if (!effectiveReferenceDate) {
      return !isValidIsoDate(value.startDate) &&
        !isValidIsoDate(value.endDate) &&
        presets.includes("all")
        ? ("all" as const)
        : ("custom" as const);
    }
    return inferMatchingPreset(
      value,
      effectiveReferenceDate,
      presets,
      minDate,
      maxDate,
    );
  }, [activePreset, effectiveReferenceDate, maxDate, minDate, presets, value]);

  const committedRange = useMemo(() => {
    if (!isValidIsoDate(value.startDate) || !isValidIsoDate(value.endDate)) return null;
    return value.startDate <= value.endDate
      ? value
      : { startDate: value.endDate, endDate: value.startDate };
  }, [value]);

  const canGoPrev = useMemo(() => {
    const targetPrev = shiftMonthIso(leftMonth, -1);
    const bounds = getMonthBoundsIso(targetPrev);
    if (minDate && isValidIsoDate(minDate) && bounds.endDate < minDate) return false;
    if (maxDate && isValidIsoDate(maxDate) && bounds.startDate > maxDate) return false;
    return true;
  }, [leftMonth, maxDate, minDate]);

  const canGoNext = useMemo(() => {
    const targetNextRight = shiftMonthIso(rightMonth, 1);
    const bounds = getMonthBoundsIso(targetNextRight);
    if (maxDate && isValidIsoDate(maxDate) && bounds.startDate > maxDate) return false;
    if (minDate && isValidIsoDate(minDate) && bounds.endDate < minDate) return false;
    return true;
  }, [maxDate, minDate, rightMonth]);

  const handlePrevMonth = useCallback(() => {
    if (!canGoPrev) return;
    setLeftMonth((prev) => shiftMonthIso(prev, -1));
  }, [canGoPrev]);

  const handleNextMonth = useCallback(() => {
    if (!canGoNext) return;
    setLeftMonth((prev) => shiftMonthIso(prev, 1));
  }, [canGoNext]);

  const handlePresetClick = useCallback(
    (presetId: DateRangePresetId) => {
      const anchor = effectiveReferenceDate || toLocalIsoDate(new Date());
      const nextRange = computeDateRangePreset(presetId, anchor, minDate, maxDate);
      onChange(nextRange, presetId);
      setDraftStart(null);
      setHoverDate(null);
      setCustomStartInput(nextRange.startDate);
      setCustomEndInput(nextRange.endDate);
      if (presetId !== "all") {
        setLeftMonth(getInitialLeftMonth(nextRange, anchor, minDate, maxDate));
      }
      setOpen(false);
    },
    [effectiveReferenceDate, maxDate, minDate, onChange],
  );

  const handleClearRange = useCallback(() => {
    const emptyRange: DateRangeValue = { startDate: "", endDate: "" };
    onChange(emptyRange, presets.includes("all") ? "all" : "custom");
    onClear?.();
    setDraftStart(null);
    setHoverDate(null);
    setCustomStartInput("");
    setCustomEndInput("");
    setOpen(false);
  }, [onChange, onClear, presets]);

  const canApplyCustomInputs =
    isValidIsoDate(customStartInput) && isValidIsoDate(customEndInput);

  const handleApplyCustomInputs = useCallback(() => {
    if (!isValidIsoDate(customStartInput) || !isValidIsoDate(customEndInput)) {
      return;
    }
    const nextRange = normalizeDateRange(
      { startDate: customStartInput, endDate: customEndInput },
      minDate,
      maxDate,
    );
    onChange(nextRange, "custom");
    setDraftStart(null);
    setHoverDate(null);
    setOpen(false);
  }, [customEndInput, customStartInput, maxDate, minDate, onChange]);

  const handleDayClick = useCallback(
    (iso: string) => {
      if (isDateDisabled(iso, minDate, maxDate)) return;
      if (draftStart === null) {
        setDraftStart(iso);
        setHoverDate(iso);
        setCustomStartInput(iso);
        setCustomEndInput("");
        return;
      }
      const nextRange = normalizeDateRange(
        { startDate: draftStart, endDate: iso },
        minDate,
        maxDate,
      );
      setCustomStartInput(nextRange.startDate);
      setCustomEndInput(nextRange.endDate);
      onChange(nextRange, "custom");
      setDraftStart(null);
      setHoverDate(null);
      setOpen(false);
    },
    [draftStart, maxDate, minDate, onChange],
  );

  useEffect(() => {
    const targetIso = pendingFocusIsoRef.current;
    if (!targetIso || !gridContainerRef.current) return;
    const btn = gridContainerRef.current.querySelector<HTMLButtonElement>(
      `button[data-testid="${testId}-day-${targetIso}"]`,
    );
    if (btn && !btn.disabled) {
      pendingFocusIsoRef.current = null;
      btn.focus();
    }
  }, [leftMonth, testId]);

  const handleGridKeyDown = useCallback(
    (event: KeyboardEvent<HTMLButtonElement>, currentIso: string) => {
      const deltaMap: Record<string, number> = {
        ArrowLeft: -1,
        ArrowRight: 1,
        ArrowUp: -7,
        ArrowDown: 7,
      };
      const delta = deltaMap[event.key];
      if (delta === undefined) return;
      event.preventDefault();
      const targetIso = addDaysIso(currentIso, delta);
      if (isDateDisabled(targetIso, minDate, maxDate)) return;
      const targetMonth = targetIso.slice(0, 7);
      const immediateBtn = gridContainerRef.current?.querySelector<HTMLButtonElement>(
        `button[data-testid="${testId}-day-${targetIso}"]`,
      );
      if (immediateBtn && !immediateBtn.disabled) {
        immediateBtn.focus();
        return;
      }
      if (targetMonth < leftMonth && canGoPrev) {
        pendingFocusIsoRef.current = targetIso;
        setLeftMonth((prev) => shiftMonthIso(prev, -1));
      } else if (targetMonth > rightMonth && canGoNext) {
        pendingFocusIsoRef.current = targetIso;
        setLeftMonth((prev) => shiftMonthIso(prev, 1));
      }
    },
    [canGoNext, canGoPrev, leftMonth, maxDate, minDate, rightMonth, testId],
  );

  const hasValidValue =
    isValidIsoDate(value.startDate) && isValidIsoDate(value.endDate);
  const presetDisplayLabel =
    resolvedActivePreset !== "custom"
      ? resolvedLabels.presets[resolvedActivePreset]
      : undefined;
  const displayText =
    resolvedActivePreset !== "custom" &&
    Boolean(presetDisplayLabel && presetDisplayLabel.trim())
      ? (presetDisplayLabel as string)
      : formatDateRangeDisplay(value, resolvedLabels.placeholder);
  const isPlaceholder = resolvedActivePreset === "custom" && !hasValidValue;

  const previewBounds = useMemo(() => {
    if (draftStart === null) return null;
    const rawTarget =
      hoverDate && !isDateDisabled(hoverDate, minDate, maxDate)
        ? hoverDate
        : draftStart;
    return draftStart <= rawTarget
      ? { startDate: draftStart, endDate: rawTarget }
      : { startDate: rawTarget, endDate: draftStart };
  }, [draftStart, hoverDate, maxDate, minDate]);

  const monthsToRender = useMemo(
    () => [
      { monthIso: leftMonth, position: "left" as const },
      { monthIso: rightMonth, position: "right" as const },
    ],
    [leftMonth, rightMonth],
  );

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={disabled}
          data-testid={`${testId}-trigger`}
          data-active-preset={resolvedActivePreset}
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-label={ariaLabel ?? displayText}
          className={[styles.trigger, styles[size], className]
            .filter(Boolean)
            .join(" ")}
        >
          <Calendar
            size={14}
            strokeWidth={1.8}
            className={styles.triggerIcon}
            aria-hidden="true"
          />
          <span
            data-placeholder={isPlaceholder ? "true" : undefined}
            className={[
              styles.triggerText,
              isPlaceholder ? styles.triggerPlaceholder : "",
            ]
              .filter(Boolean)
              .join(" ")}
          >
            {displayText}
          </span>
        </button>
      </PopoverTrigger>

      <PopoverContent
        align={align}
        role="dialog"
        aria-label={ariaLabel ?? resolvedLabels.customRangeLabel}
        data-testid={`${testId}-popover`}
        className={styles.popoverContent}
      >
        <div className={styles.panel}>
          <div className={styles.presetsRail}>
            <div className={styles.presetsHeading}>
              {resolvedLabels.presetsHeading}
            </div>
            {presets.map((presetId) => {
              const isActive =
                draftStart === null && resolvedActivePreset === presetId;
              return (
                <button
                  key={presetId}
                  type="button"
                  data-testid={`${testId}-preset-${presetId}`}
                  data-active={isActive ? "true" : undefined}
                  aria-pressed={isActive}
                  className={styles.presetButton}
                  onClick={() => handlePresetClick(presetId)}
                >
                  {resolvedLabels.presets[presetId]}
                </button>
              );
            })}
          </div>

          <div className={styles.calendarsSection}>
            <div ref={gridContainerRef} className={styles.monthsGrid}>
              {monthsToRender.map(({ monthIso, position }) => {
                const monthParts = parseMonthIsoParts(monthIso);
                const monthTitle = monthParts
                  ? resolvedLabels.monthFormat(monthParts.year, monthParts.month - 1)
                  : monthIso;
                const cells = buildMonthGrid(monthIso, weekStartsOn);
                const rows: CalendarGridCell[][] = [];
                for (let r = 0; r < cells.length; r += 7) {
                  rows.push(cells.slice(r, r + 7));
                }

                return (
                  <div key={monthIso} className={styles.monthPane}>
                    <div className={styles.monthHeader}>
                      {position === "left" ? (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className={styles.navButton}
                          data-testid={`${testId}-prev-month`}
                          aria-label={resolvedLabels.prevMonthLabel}
                          disabled={!canGoPrev}
                          onClick={handlePrevMonth}
                        >
                          <ChevronLeft
                            size={15}
                            strokeWidth={1.8}
                            aria-hidden="true"
                          />
                        </Button>
                      ) : (
                        <span className={styles.navSpacer} aria-hidden="true" />
                      )}

                      <div className={styles.monthTitle}>{monthTitle}</div>

                      {position === "right" ? (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className={styles.navButton}
                          data-testid={`${testId}-next-month`}
                          aria-label={resolvedLabels.nextMonthLabel}
                          disabled={!canGoNext}
                          onClick={handleNextMonth}
                        >
                          <ChevronRight
                            size={15}
                            strokeWidth={1.8}
                            aria-hidden="true"
                          />
                        </Button>
                      ) : (
                        <span className={styles.navSpacer} aria-hidden="true" />
                      )}
                    </div>

                    <div
                      role="grid"
                      aria-label={monthTitle}
                      className={styles.grid}
                    >
                      <div role="row" className={styles.weekdaysRow}>
                        {resolvedLabels.weekdayLabels.map((weekday, idx) => (
                          <div
                            key={`${monthIso}-wd-${idx}`}
                            role="columnheader"
                            aria-label={weekday}
                            className={styles.weekdayCell}
                          >
                            {weekday}
                          </div>
                        ))}
                      </div>

                      {rows.map((week, rowIdx) => (
                        <div
                          key={`${monthIso}-row-${rowIdx}`}
                          role="row"
                          className={styles.daysRow}
                        >
                          {week.map((cell) => {
                            const cellDisabled = isDateDisabled(
                              cell.iso,
                              minDate,
                              maxDate,
                            );
                            const isToday =
                              cell.inMonth &&
                              Boolean(effectiveReferenceDate) &&
                              cell.iso === effectiveReferenceDate;

                            let isSelectedStart = false;
                            let isSelectedEnd = false;
                            let isInRange = false;
                            let isInPreview = false;

                            if (cell.inMonth) {
                              if (previewBounds) {
                                isSelectedStart =
                                  cell.iso === previewBounds.startDate;
                                isSelectedEnd =
                                  cell.iso === previewBounds.endDate;
                                isInPreview =
                                  cell.iso >= previewBounds.startDate &&
                                  cell.iso <= previewBounds.endDate;
                              } else if (committedRange) {
                                isSelectedStart =
                                  cell.iso === committedRange.startDate;
                                isSelectedEnd =
                                  cell.iso === committedRange.endDate;
                                isInRange =
                                  cell.iso > committedRange.startDate &&
                                  cell.iso < committedRange.endDate;
                              }
                            }

                            const isAriaSelected = previewBounds
                              ? cell.inMonth && cell.iso === draftStart
                              : isSelectedStart || isSelectedEnd || isInRange;

                            return (
                              <div
                                key={`${monthIso}-${cell.iso}`}
                                role="gridcell"
                                className={styles.dayCell}
                              >
                                <button
                                  type="button"
                                  data-testid={
                                    cell.inMonth
                                      ? `${testId}-day-${cell.iso}`
                                      : undefined
                                  }
                                  data-date={cell.iso}
                                  data-outside={
                                    cell.inMonth ? undefined : "true"
                                  }
                                  data-selected-start={
                                    isSelectedStart ? "true" : undefined
                                  }
                                  data-selected-end={
                                    isSelectedEnd ? "true" : undefined
                                  }
                                  data-in-range={
                                    isInRange ? "true" : undefined
                                  }
                                  data-in-preview={
                                    isInPreview ? "true" : undefined
                                  }
                                  data-today={isToday ? "true" : undefined}
                                  data-disabled={
                                    cellDisabled ? "true" : undefined
                                  }
                                  disabled={cellDisabled}
                                  aria-disabled={
                                    cellDisabled ? "true" : undefined
                                  }
                                  aria-selected={isAriaSelected}
                                  aria-label={cell.iso}
                                  tabIndex={cell.inMonth ? 0 : -1}
                                  className={styles.dayButton}
                                  onClick={() => handleDayClick(cell.iso)}
                                  onMouseEnter={() => {
                                    if (draftStart !== null && !cellDisabled) {
                                      setHoverDate(cell.iso);
                                    }
                                  }}
                                  onFocus={() => {
                                    if (draftStart !== null && !cellDisabled) {
                                      setHoverDate(cell.iso);
                                    }
                                  }}
                                  onKeyDown={(e) =>
                                    handleGridKeyDown(e, cell.iso)
                                  }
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
                );
              })}
            </div>

            {draftStart !== null ||
            showCustomInputs ||
            (clearable &&
              (hasValidValue ||
                draftStart !== null ||
                isValidIsoDate(value.startDate) ||
                isValidIsoDate(value.endDate))) ? (
              <div className={styles.footerBar} data-testid={`${testId}-footer`}>
                {draftStart !== null ? (
                  <div className={styles.footerHint} aria-live="polite">
                    <span className={styles.selectingHint}>
                      {draftStart} · {resolvedLabels.selectingEndHint}
                    </span>
                  </div>
                ) : null}

                {showCustomInputs ? (
                  <div className={styles.customInputsRow} data-testid={`${testId}-custom-inputs`}>
                    <label className={styles.customInputField}>
                      <span className={styles.customInputLabel}>
                        {resolvedLabels.startDateLabel}
                      </span>
                      <input
                        type="date"
                        className={styles.customDateInput}
                        data-testid={`${testId}-start-input`}
                        aria-label={resolvedLabels.startDateLabel}
                        value={customStartInput}
                        min={minDate}
                        max={maxDate}
                        onChange={(e) => setCustomStartInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            if (canApplyCustomInputs) {
                              handleApplyCustomInputs();
                            }
                          }
                        }}
                      />
                    </label>
                    <span className={styles.customInputSep} aria-hidden="true">
                      –
                    </span>
                    <label className={styles.customInputField}>
                      <span className={styles.customInputLabel}>
                        {resolvedLabels.endDateLabel}
                      </span>
                      <input
                        type="date"
                        className={styles.customDateInput}
                        data-testid={`${testId}-end-input`}
                        aria-label={resolvedLabels.endDateLabel}
                        value={customEndInput}
                        min={minDate}
                        max={maxDate}
                        onChange={(e) => setCustomEndInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            if (canApplyCustomInputs) {
                              handleApplyCustomInputs();
                            }
                          }
                        }}
                      />
                    </label>
                    <Button
                      type="button"
                      variant="primary"
                      size="sm"
                      disabled={!canApplyCustomInputs}
                      data-testid={`${testId}-apply-custom`}
                      onClick={handleApplyCustomInputs}
                    >
                      {resolvedLabels.applyLabel}
                    </Button>
                  </div>
                ) : null}

                {clearable &&
                (hasValidValue ||
                  draftStart !== null ||
                  isValidIsoDate(value.startDate) ||
                  isValidIsoDate(value.endDate)) ? (
                  <div className={styles.footerActions}>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      data-testid={`${testId}-clear`}
                      onClick={handleClearRange}
                    >
                      <RotateCcw size={13} strokeWidth={1.8} aria-hidden="true" />
                      <span>{resolvedLabels.clearLabel}</span>
                    </Button>
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}

export default DateRangePicker;
