export type DateRangePresetId =
  | "all"
  | "today"
  | "last_7_days"
  | "last_30_days"
  | "this_month"
  | "last_month"
  | "this_quarter"
  | "ytd";

export interface DateRangeValue {
  startDate: string;
  endDate: string;
}

export interface DateRangePreset {
  id: DateRangePresetId;
  label: string;
}

export interface CalendarGridCell {
  iso: string;
  day: number;
  inMonth: boolean;
}

export const DEFAULT_DATE_RANGE_PRESETS: readonly DateRangePresetId[] = [
  "today",
  "last_7_days",
  "last_30_days",
  "this_month",
  "last_month",
  "this_quarter",
  "ytd",
] as const;

export const ALL_TIME_DATE_RANGE_PRESETS: readonly DateRangePresetId[] = [
  "all",
  "today",
  "last_7_days",
  "last_30_days",
  "this_month",
  "last_month",
  "this_quarter",
  "ytd",
] as const;

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const ISO_MONTH_RE = /^\d{4}-\d{2}$/;

function makeUtcDate(year: number, monthIndex0: number, day: number): Date {
  const d = new Date(Date.UTC(year, monthIndex0, day));
  d.setUTCFullYear(year, monthIndex0, day);
  return d;
}

function formatUtcIsoDate(date: Date): string {
  const y = String(date.getUTCFullYear()).padStart(4, "0");
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function parseIsoDateParts(iso: string): { year: number; month: number; day: number } | null {
  if (typeof iso !== "string" || !ISO_DATE_RE.test(iso)) return null;
  const year = Number(iso.slice(0, 4));
  const month = Number(iso.slice(5, 7));
  const day = Number(iso.slice(8, 10));
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const d = makeUtcDate(year, month - 1, day);
  if (
    d.getUTCFullYear() !== year ||
    d.getUTCMonth() !== month - 1 ||
    d.getUTCDate() !== day
  ) {
    return null;
  }
  return { year, month, day };
}

export function parseMonthIsoParts(monthIso: string): { year: number; month: number } | null {
  if (typeof monthIso !== "string") return null;
  if (ISO_DATE_RE.test(monthIso)) {
    const parsed = parseIsoDateParts(monthIso);
    return parsed ? { year: parsed.year, month: parsed.month } : null;
  }
  if (!ISO_MONTH_RE.test(monthIso)) return null;
  const year = Number(monthIso.slice(0, 4));
  const month = Number(monthIso.slice(5, 7));
  if (month < 1 || month > 12) return null;
  return { year, month };
}

export function isValidIsoDate(iso: string): boolean {
  return parseIsoDateParts(iso) !== null;
}

export function toLocalIsoDate(date: Date): string {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return "";
  const y = String(date.getFullYear()).padStart(4, "0");
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function addDaysIso(iso: string, deltaDays: number): string {
  const parts = parseIsoDateParts(iso);
  if (!parts) return iso;
  const d = makeUtcDate(parts.year, parts.month - 1, parts.day + Math.trunc(deltaDays));
  return formatUtcIsoDate(d);
}

export function shiftMonthIso(monthIso: string, deltaMonths: number): string {
  const parts = parseMonthIsoParts(monthIso);
  if (!parts) return monthIso.slice(0, 7);
  const d = makeUtcDate(parts.year, parts.month - 1 + Math.trunc(deltaMonths), 1);
  const y = String(d.getUTCFullYear()).padStart(4, "0");
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

export function getMonthBoundsIso(monthIso: string): DateRangeValue {
  const parts = parseMonthIsoParts(monthIso);
  if (!parts) return { startDate: "", endDate: "" };
  const start = makeUtcDate(parts.year, parts.month - 1, 1);
  const end = makeUtcDate(parts.year, parts.month, 0);
  return {
    startDate: formatUtcIsoDate(start),
    endDate: formatUtcIsoDate(end),
  };
}

export function clampDateToBounds(iso: string, minDate?: string, maxDate?: string): string {
  const validMin = minDate && isValidIsoDate(minDate) ? minDate : undefined;
  const validMax = maxDate && isValidIsoDate(maxDate) ? maxDate : undefined;
  if (!isValidIsoDate(iso)) {
    return validMin ?? validMax ?? iso;
  }
  let next = iso;
  if (validMin && next < validMin) next = validMin;
  if (validMax && next > validMax) next = validMax;
  if (validMin && next < validMin) next = validMin;
  return next;
}

export function normalizeDateRange(
  range: DateRangeValue,
  minDate?: string,
  maxDate?: string,
): DateRangeValue {
  const startValid = isValidIsoDate(range.startDate);
  const endValid = isValidIsoDate(range.endDate);
  let start = startValid ? range.startDate : endValid ? range.endDate : "";
  let end = endValid ? range.endDate : startValid ? range.startDate : "";
  if (start && end && end < start) {
    [start, end] = [end, start];
  }
  const clampedStart = clampDateToBounds(start, minDate, maxDate);
  const clampedEnd = clampDateToBounds(end, minDate, maxDate);
  if (clampedStart && clampedEnd && clampedEnd < clampedStart) {
    return { startDate: clampedStart, endDate: clampedStart };
  }
  return { startDate: clampedStart, endDate: clampedEnd };
}

export function computeDateRangePreset(
  presetId: DateRangePresetId,
  referenceDate: string,
  minDate?: string,
  maxDate?: string,
): DateRangeValue {
  if (presetId === "all") {
    return { startDate: "", endDate: "" };
  }
  const ref = isValidIsoDate(referenceDate) ? referenceDate : toLocalIsoDate(new Date());
  const parts = parseIsoDateParts(ref);
  if (!parts) return normalizeDateRange({ startDate: ref, endDate: ref }, minDate, maxDate);

  const yyyy = String(parts.year).padStart(4, "0");
  const mm = String(parts.month).padStart(2, "0");

  let raw: DateRangeValue;
  switch (presetId) {
    case "today":
      raw = { startDate: ref, endDate: ref };
      break;
    case "last_7_days":
      raw = { startDate: addDaysIso(ref, -6), endDate: ref };
      break;
    case "last_30_days":
      raw = { startDate: addDaysIso(ref, -29), endDate: ref };
      break;
    case "this_month":
      raw = { startDate: `${yyyy}-${mm}-01`, endDate: ref };
      break;
    case "last_month":
      raw = getMonthBoundsIso(shiftMonthIso(`${yyyy}-${mm}`, -1));
      break;
    case "this_quarter": {
      const quarterStartMonth = Math.floor((parts.month - 1) / 3) * 3 + 1;
      raw = {
        startDate: `${yyyy}-${String(quarterStartMonth).padStart(2, "0")}-01`,
        endDate: ref,
      };
      break;
    }
    case "ytd":
      raw = { startDate: `${yyyy}-01-01`, endDate: ref };
      break;
  }

  return normalizeDateRange(raw, minDate, maxDate);
}

export function inferMatchingPreset(
  value: DateRangeValue,
  referenceDate: string,
  presets: readonly DateRangePresetId[] = DEFAULT_DATE_RANGE_PRESETS,
  minDate?: string,
  maxDate?: string,
): DateRangePresetId | "custom" {
  const hasStart = isValidIsoDate(value.startDate);
  const hasEnd = isValidIsoDate(value.endDate);
  if (!hasStart && !hasEnd) {
    return presets.includes("all") ? "all" : "custom";
  }
  if (!hasStart || !hasEnd) {
    return "custom";
  }
  for (const presetId of presets) {
    if (presetId === "all") continue;
    const candidate = computeDateRangePreset(presetId, referenceDate, minDate, maxDate);
    if (candidate.startDate === value.startDate && candidate.endDate === value.endDate) {
      return presetId;
    }
  }
  return "custom";
}

export function formatDateRangeDisplay(
  value: DateRangeValue,
  placeholder = "Select date range",
): string {
  if (!isValidIsoDate(value.startDate) || !isValidIsoDate(value.endDate)) {
    return placeholder;
  }
  return `${value.startDate} ~ ${value.endDate}`;
}

export function buildMonthGrid(
  monthIso: string,
  weekStartsOn: 0 | 1 = 1,
): CalendarGridCell[] {
  const parts = parseMonthIsoParts(monthIso);
  if (!parts) return [];
  const firstOfMonth = makeUtcDate(parts.year, parts.month - 1, 1);
  const firstWeekday = firstOfMonth.getUTCDay();
  const leadingDays = (firstWeekday - weekStartsOn + 7) % 7;
  const cells: CalendarGridCell[] = [];
  for (let i = 0; i < 42; i += 1) {
    const cellDate = makeUtcDate(parts.year, parts.month - 1, 1 - leadingDays + i);
    cells.push({
      iso: formatUtcIsoDate(cellDate),
      day: cellDate.getUTCDate(),
      inMonth:
        cellDate.getUTCFullYear() === parts.year &&
        cellDate.getUTCMonth() === parts.month - 1,
    });
  }
  return cells;
}
