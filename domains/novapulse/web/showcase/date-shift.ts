export const SHOWCASE_ANCHOR_DATE = '2026-12-17';

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const ISO_MONTH_RE = /^(\d{4})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;

export function formatLocalIsoDate(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function parseUtcMidnightMs(isoDate: string): number | null {
  const match = ISO_DATE_RE.exec(isoDate.trim());
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  const ms = Date.UTC(y, m - 1, d);
  const check = new Date(ms);
  if (
    check.getUTCFullYear() !== y ||
    check.getUTCMonth() + 1 !== m ||
    check.getUTCDate() !== d
  ) {
    return null;
  }
  return ms;
}

function formatUtcIsoDate(ms: number): string {
  const dt = new Date(ms);
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function daysInUtcMonth(year: number, month1To12: number): number {
  return new Date(Date.UTC(year, month1To12, 0)).getUTCDate();
}

export function computeShowcaseDeltaDays(
  anchorDate: string | null | undefined = SHOWCASE_ANCHOR_DATE,
  now: Date = new Date(),
): number {
  const anchorMs = parseUtcMidnightMs(anchorDate || SHOWCASE_ANCHOR_DATE);
  const todayMs = parseUtcMidnightMs(formatLocalIsoDate(now));
  if (anchorMs === null || todayMs === null) return 0;
  return Math.round((todayMs - anchorMs) / MS_PER_DAY);
}

export function computeShowcaseDeltaMonths(
  anchorDate: string | null | undefined = SHOWCASE_ANCHOR_DATE,
  now: Date = new Date(),
): number {
  const anchorMatch = ISO_DATE_RE.exec((anchorDate || SHOWCASE_ANCHOR_DATE).trim());
  if (!anchorMatch) return 0;
  const anchorYear = Number(anchorMatch[1]);
  const anchorMonth = Number(anchorMatch[2]);
  const targetYear = now.getFullYear();
  const targetMonth = now.getMonth() + 1;
  return (targetYear - anchorYear) * 12 + (targetMonth - anchorMonth);
}

export function shiftIsoDate(isoDate: string, deltaDays: number): string {
  if (!isoDate || deltaDays === 0) return isoDate;
  const ms = parseUtcMidnightMs(isoDate);
  if (ms === null) return isoDate;
  return formatUtcIsoDate(ms + deltaDays * MS_PER_DAY);
}

export function shiftIsoMonth(isoMonth: string, deltaMonths: number): string {
  if (!isoMonth || deltaMonths === 0) return isoMonth;
  const match = ISO_MONTH_RE.exec(isoMonth.trim());
  if (!match) return isoMonth;
  const totalMonths = Number(match[1]) * 12 + (Number(match[2]) - 1) + deltaMonths;
  const year = Math.floor(totalMonths / 12);
  const month = (((totalMonths % 12) + 12) % 12) + 1;
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}`;
}

export function shiftIsoTimestamp(isoTimestamp: string, deltaDays: number): string {
  if (!isoTimestamp || deltaDays === 0) return isoTimestamp;
  const ms = Date.parse(isoTimestamp);
  if (!Number.isFinite(ms)) return isoTimestamp;
  return new Date(ms + deltaDays * MS_PER_DAY).toISOString();
}

/**
 * Shift an ISO date (`YYYY-MM-DD`) so every row's calendar month moves 1-to-1
 * with `deltaMonths` (preventing cross-month drift between monthly cubes and
 * daily ledger rows on month/year boundaries), while mapping the anchor month's
 * days monotonically onto `[1 .. targetDay]` so anchor-day rows always land on
 * live Today.
 */
export function shiftIsoDateCalendarAligned(
  isoDate: string,
  deltaDays: number,
  anchorDate: string = SHOWCASE_ANCHOR_DATE,
  explicitDeltaMonths?: number,
): string {
  const trimmed = isoDate.trim();
  if (!trimmed || (deltaDays === 0 && (explicitDeltaMonths === undefined || explicitDeltaMonths === 0))) {
    return isoDate;
  }
  const rowMatch = ISO_DATE_RE.exec(trimmed);
  const anchorMatch = ISO_DATE_RE.exec(anchorDate.trim());
  if (!rowMatch || !anchorMatch) {
    return shiftIsoDate(trimmed, deltaDays);
  }

  const targetDate = shiftIsoDate(anchorDate, deltaDays);
  const targetMatch = ISO_DATE_RE.exec(targetDate);
  if (!targetMatch) {
    return shiftIsoDate(trimmed, deltaDays);
  }

  const anchorYear = Number(anchorMatch[1]);
  const anchorMonth = Number(anchorMatch[2]);
  const anchorDay = Number(anchorMatch[3]);
  const targetYear = Number(targetMatch[1]);
  const targetMonth = Number(targetMatch[2]);
  const targetDay = Number(targetMatch[3]);

  const effectiveDeltaMonths =
    explicitDeltaMonths ?? (targetYear - anchorYear) * 12 + (targetMonth - anchorMonth);

  const rowYear = Number(rowMatch[1]);
  const rowMonth = Number(rowMatch[2]);
  const rowDay = Number(rowMatch[3]);

  if (rowYear === anchorYear && rowMonth === anchorMonth) {
    if (rowDay === anchorDay) {
      return targetDate;
    }
    if (rowDay > anchorDay) {
      // Preserve future offset past anchorDate (e.g., upcoming due_date / milestone)
      return shiftIsoDate(targetDate, rowDay - anchorDay);
    }
    // Map prior days in the anchor month monotonically into [1 .. targetDay]
    const scaledDay =
      targetDay <= 1
        ? 1
        : Math.max(1, Math.min(targetDay, Math.round((rowDay / anchorDay) * targetDay)));
    return `${String(targetYear).padStart(4, '0')}-${String(targetMonth).padStart(2, '0')}-${String(scaledDay).padStart(2, '0')}`;
  }

  const shiftedMonth = shiftIsoMonth(`${rowMatch[1]}-${rowMatch[2]}`, effectiveDeltaMonths);
  const smMatch = ISO_MONTH_RE.exec(shiftedMonth);
  if (!smMatch) return shiftIsoDate(trimmed, deltaDays);
  const newYear = Number(smMatch[1]);
  const newMonth = Number(smMatch[2]);
  const clampedDay = Math.min(rowDay, daysInUtcMonth(newYear, newMonth));
  return `${smMatch[1]}-${smMatch[2]}-${String(clampedDay).padStart(2, '0')}`;
}

/**
 * Reverse-shift ISO dates (`YYYY-MM-DD`) and ISO months (`YYYY-MM`) inside a
 * user search DSL query string so DuckDB SQL executes accurately against
 * unshifted anchor Parquet files.
 */
export function unshiftSearchDslDates(
  searchRaw: string,
  deltaDays: number,
  anchorDate: string = SHOWCASE_ANCHOR_DATE,
  explicitDeltaMonths?: number,
): string {
  if (!searchRaw || (deltaDays === 0 && (explicitDeltaMonths === undefined || explicitDeltaMonths === 0))) {
    return searchRaw;
  }
  const anchorMatch = ISO_DATE_RE.exec(anchorDate.trim());
  const targetDate = shiftIsoDate(anchorDate, deltaDays);
  const targetMatch = ISO_DATE_RE.exec(targetDate);
  if (!anchorMatch || !targetMatch) return searchRaw;

  const anchorYear = Number(anchorMatch[1]);
  const anchorMonth = Number(anchorMatch[2]);
  const anchorDay = Number(anchorMatch[3]);
  const targetYear = Number(targetMatch[1]);
  const targetMonth = Number(targetMatch[2]);
  const targetDay = Number(targetMatch[3]);
  const effectiveDeltaMonths =
    explicitDeltaMonths ?? (targetYear - anchorYear) * 12 + (targetMonth - anchorMonth);

  // First replace full YYYY-MM-DD dates, then standalone YYYY-MM months
  const withDatesUnshifted = searchRaw.replace(
    /\b(\d{4})-(\d{2})-(\d{2})\b/g,
    (full, yStr: string, mStr: string, dStr: string) => {
      const y = Number(yStr);
      const m = Number(mStr);
      const d = Number(dStr);
      if (m < 1 || m > 12 || d < 1 || d > 31) return full;
      if (y === targetYear && m === targetMonth) {
        if (d === targetDay) return anchorDate;
        if (d > targetDay) {
          return shiftIsoDate(anchorDate, d - targetDay);
        }
        const approxDay =
          targetDay <= 1
            ? anchorDay
            : Math.max(1, Math.min(anchorDay, Math.round((d / targetDay) * anchorDay)));
        return `${String(anchorYear).padStart(4, '0')}-${String(anchorMonth).padStart(2, '0')}-${String(approxDay).padStart(2, '0')}`;
      }
      const origMonth = shiftIsoMonth(`${yStr}-${mStr}`, -effectiveDeltaMonths);
      const omMatch = ISO_MONTH_RE.exec(origMonth);
      if (!omMatch) return full;
      const clampedDay = Math.min(d, daysInUtcMonth(Number(omMatch[1]), Number(omMatch[2])));
      return `${omMatch[1]}-${omMatch[2]}-${String(clampedDay).padStart(2, '0')}`;
    },
  );

  // Now unshift standalone YYYY-MM tokens not immediately followed by -DD
  return withDatesUnshifted.replace(
    /\b(\d{4})-(\d{2})(?!-\d{2})\b/g,
    (full, yStr: string, mStr: string) => {
      const m = Number(mStr);
      if (m < 1 || m > 12) return full;
      return shiftIsoMonth(`${yStr}-${mStr}`, -effectiveDeltaMonths);
    },
  );
}

const DATE_ROW_FIELDS = [
  'biz_date',
  'entry_date',
  'contract_archived_date',
  'latest_milestone_date',
  'acceptance_date',
  'reviewed_date',
  'expected_collection_date',
  'due_date',
  'event_date',
] as const;

export function shiftLakehouseRowDates<T extends object>(
  row: T,
  deltaDays: number,
  deltaMonths?: number,
  anchorDate: string = SHOWCASE_ANCHOR_DATE,
): T {
  if (deltaDays === 0 && (deltaMonths === undefined || deltaMonths === 0)) {
    return row;
  }
  const src = row as Record<string, unknown>;
  let mutated = false;
  const next: Record<string, unknown> = { ...src };

  const effectiveDeltaMonths =
    deltaMonths ??
    (() => {
      const targetIso = shiftIsoDate(anchorDate, deltaDays);
      const aMatch = ISO_DATE_RE.exec(anchorDate);
      const tMatch = ISO_DATE_RE.exec(targetIso);
      if (!aMatch || !tMatch) return 0;
      return (
        (Number(tMatch[1]) - Number(aMatch[1])) * 12 +
        (Number(tMatch[2]) - Number(aMatch[2]))
      );
    })();

  for (const field of DATE_ROW_FIELDS) {
    const raw = src[field];
    if (typeof raw === 'string' && ISO_DATE_RE.test(raw.trim())) {
      const shifted = shiftIsoDateCalendarAligned(
        raw,
        deltaDays,
        anchorDate,
        effectiveDeltaMonths,
      );
      if (shifted !== raw) {
        next[field] = shifted;
        mutated = true;
      }
    }
  }

  if (typeof src.biz_month === 'string' && ISO_MONTH_RE.test(src.biz_month.trim())) {
    const shiftedMonth = shiftIsoMonth(src.biz_month, effectiveDeltaMonths);
    if (shiftedMonth !== src.biz_month) {
      next.biz_month = shiftedMonth;
      mutated = true;
    }
  }

  return mutated ? (next as T) : row;
}

export function shiftLakehouseRows<T extends object>(
  rows: readonly T[],
  deltaDays: number,
  deltaMonths?: number,
  anchorDate: string = SHOWCASE_ANCHOR_DATE,
): T[] {
  if (deltaDays === 0 && (deltaMonths === undefined || deltaMonths === 0)) {
    return rows as T[];
  }
  return rows.map((row) => shiftLakehouseRowDates(row, deltaDays, deltaMonths, anchorDate));
}
