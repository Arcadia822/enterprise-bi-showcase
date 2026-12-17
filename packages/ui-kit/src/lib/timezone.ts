export const DEFAULT_FALLBACK_TIMEZONE = 'Asia/Shanghai';
export const AUTO_TIMEZONE_PREFERENCE = 'auto' as const;

export type TimezonePreference = 'auto' | string;

export interface TimezoneOption {
  readonly id: string;
  readonly labelZh: string;
  readonly labelEn: string;
}

export interface StandardTimezoneEntry {
  readonly id: string;
  readonly offsetMinutes: number;
  readonly offsetLabel: string;
  readonly label: string;
  readonly searchText: string;
}

export const FALLBACK_IANA_TIMEZONES: readonly string[] = [
  'Pacific/Pago_Pago',
  'Pacific/Honolulu',
  'America/Anchorage',
  'America/Los_Angeles',
  'America/Vancouver',
  'America/Phoenix',
  'America/Denver',
  'America/Chicago',
  'America/Mexico_City',
  'America/New_York',
  'America/Toronto',
  'America/Bogota',
  'America/Halifax',
  'America/Santiago',
  'America/St_Johns',
  'America/Sao_Paulo',
  'America/Argentina/Buenos_Aires',
  'Atlantic/South_Georgia',
  'Atlantic/Azores',
  'UTC',
  'Europe/London',
  'Europe/Dublin',
  'Europe/Lisbon',
  'Africa/Casablanca',
  'Europe/Paris',
  'Europe/Berlin',
  'Europe/Amsterdam',
  'Europe/Zurich',
  'Europe/Madrid',
  'Europe/Rome',
  'Europe/Stockholm',
  'Africa/Lagos',
  'Europe/Athens',
  'Europe/Helsinki',
  'Africa/Cairo',
  'Africa/Johannesburg',
  'Asia/Jerusalem',
  'Europe/Istanbul',
  'Europe/Moscow',
  'Asia/Riyadh',
  'Africa/Nairobi',
  'Asia/Tehran',
  'Asia/Dubai',
  'Asia/Baku',
  'Asia/Kabul',
  'Asia/Karachi',
  'Asia/Tashkent',
  'Asia/Kolkata',
  'Asia/Kathmandu',
  'Asia/Dhaka',
  'Asia/Almaty',
  'Asia/Yangon',
  'Asia/Bangkok',
  'Asia/Ho_Chi_Minh',
  'Asia/Jakarta',
  'Asia/Shanghai',
  'Asia/Hong_Kong',
  'Asia/Taipei',
  'Asia/Singapore',
  'Asia/Kuala_Lumpur',
  'Asia/Manila',
  'Australia/Perth',
  'Asia/Tokyo',
  'Asia/Seoul',
  'Australia/Adelaide',
  'Australia/Darwin',
  'Australia/Sydney',
  'Australia/Melbourne',
  'Australia/Brisbane',
  'Pacific/Guam',
  'Pacific/Noumea',
  'Pacific/Auckland',
  'Pacific/Fiji',
  'Pacific/Chatham',
  'Pacific/Tongatapu',
  'Pacific/Kiritimati',
] as const;

export const COMMON_TIMEZONES: readonly TimezoneOption[] = [
  {
    id: 'Asia/Shanghai',
    labelZh: '中国标准时间 · 上海',
    labelEn: 'China Standard Time · Shanghai',
  },
  {
    id: 'Asia/Singapore',
    labelZh: '新加坡',
    labelEn: 'Singapore',
  },
  {
    id: 'Asia/Tokyo',
    labelZh: '日本标准时间 · 东京',
    labelEn: 'Japan Standard Time · Tokyo',
  },
  {
    id: 'Europe/London',
    labelZh: '英国 · 伦敦',
    labelEn: 'United Kingdom · London',
  },
  {
    id: 'America/New_York',
    labelZh: '美国东部 · 纽约',
    labelEn: 'US Eastern · New York',
  },
  {
    id: 'America/Los_Angeles',
    labelZh: '美国太平洋 · 洛杉矶',
    labelEn: 'US Pacific · Los Angeles',
  },
  {
    id: 'UTC',
    labelZh: '协调世界时',
    labelEn: 'Coordinated Universal Time',
  },
] as const;

export type TimestampFormatVariant =
  | 'datetime'
  | 'datetime-seconds'
  | 'short-datetime'
  | 'short-datetime-seconds'
  | 'time'
  | 'time-seconds'
  | 'date';

export interface FormatTimestampOptions {
  readonly locale?: 'zh' | 'en';
  readonly timeZone?: string;
  readonly variant?: TimestampFormatVariant;
  readonly includeOffset?: boolean;
  readonly fallback?: string;
}

interface DateTimeParts {
  year: string;
  month: string;
  day: string;
  hour: string;
  minute: string;
  second: string;
}

const OFFSET_NAME_RE = /^(?:GMT|UTC)(?:([+-])(\d{1,2})(?::?(\d{2}))?)?$/i;
const HHMM_RE = /^(\d{1,2}):(\d{2})$/;

export function isValidIanaTimezone(tz: unknown): tz is string {
  if (typeof tz !== 'string') return false;
  const trimmed = tz.trim();
  if (!trimmed || trimmed !== tz || trimmed.toLowerCase() === AUTO_TIMEZONE_PREFERENCE) {
    return false;
  }
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: trimmed });
    return true;
  } catch {
    return false;
  }
}

export function resolveBrowserTimezone(fallback: string = DEFAULT_FALLBACK_TIMEZONE): string {
  const safeFallback = isValidIanaTimezone(fallback) ? fallback : DEFAULT_FALLBACK_TIMEZONE;
  try {
    const resolved = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return isValidIanaTimezone(resolved) ? resolved : safeFallback;
  } catch {
    return safeFallback;
  }
}

export function resolveEffectiveTimezone(
  preference: TimezonePreference | null | undefined,
  browserTimezone?: string,
): string {
  const fallbackBrowser = isValidIanaTimezone(browserTimezone)
    ? browserTimezone
    : resolveBrowserTimezone();
  if (preference === undefined || preference === null || preference === AUTO_TIMEZONE_PREFERENCE) {
    return fallbackBrowser;
  }
  return isValidIanaTimezone(preference) ? preference : fallbackBrowser;
}

export function parseTimestampDate(value: string | number | Date | null | undefined): Date | null {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) {
    return Number.isFinite(value.getTime()) ? new Date(value.getTime()) : null;
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return null;
    const date = new Date(value);
    return Number.isFinite(date.getTime()) ? date : null;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const date = new Date(trimmed);
    return Number.isFinite(date.getTime()) ? date : null;
  }
  return null;
}

function getDateTimeParts(date: Date, timeZone: string): DateTimeParts {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  const parts = formatter.formatToParts(date);
  const lookup = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((part) => part.type === type)?.value ?? '00';
  const rawHour = lookup('hour');
  return {
    year: lookup('year'),
    month: lookup('month'),
    day: lookup('day'),
    hour: rawHour === '24' ? '00' : rawHour,
    minute: lookup('minute'),
    second: lookup('second'),
  };
}

function formatOffsetMinutes(totalMinutes: number): string {
  if (totalMinutes === 0) return 'UTC+0';
  const sign = totalMinutes > 0 ? '+' : '-';
  const absMinutes = Math.abs(totalMinutes);
  const hours = Math.floor(absMinutes / 60);
  const minutes = absMinutes % 60;
  return minutes === 0
    ? `UTC${sign}${hours}`
    : `UTC${sign}${hours}:${String(minutes).padStart(2, '0')}`;
}

export function formatStandardUtcOffset(offsetMinutes: number): string {
  const normalized = offsetMinutes === 0 ? 0 : offsetMinutes;
  const sign = normalized < 0 ? '-' : '+';
  const absMinutes = Math.abs(normalized);
  const hours = String(Math.floor(absMinutes / 60)).padStart(2, '0');
  const minutes = String(absMinutes % 60).padStart(2, '0');
  return `UTC${sign}${hours}:${minutes}`;
}

export function getTimezoneOffsetMinutes(timeZone: string, at: Date = new Date()): number {
  const resolvedTz = resolveEffectiveTimezone(timeZone);
  const date = parseTimestampDate(at) ?? new Date();
  try {
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: resolvedTz,
      timeZoneName: 'shortOffset',
    });
    const tzName = formatter.formatToParts(date).find((part) => part.type === 'timeZoneName')?.value;
    if (tzName) {
      const match = OFFSET_NAME_RE.exec(tzName.trim());
      if (match) {
        const sign = match[1];
        const hoursStr = match[2];
        const minutesStr = match[3];
        if (!sign || !hoursStr) return 0;
        const hours = Number.parseInt(hoursStr, 10);
        const minutes = minutesStr ? Number.parseInt(minutesStr, 10) : 0;
        const signedMinutes = (sign === '-' ? -1 : 1) * (hours * 60 + minutes);
        return signedMinutes === 0 ? 0 : signedMinutes;
      }
    }
  } catch {
  }

  const parts = getDateTimeParts(date, resolvedTz);
  const wallUtcMs = Date.UTC(
    Number.parseInt(parts.year, 10),
    Number.parseInt(parts.month, 10) - 1,
    Number.parseInt(parts.day, 10),
    Number.parseInt(parts.hour, 10),
    Number.parseInt(parts.minute, 10),
    Number.parseInt(parts.second, 10),
  );
  const utcSecondsMs = Math.floor(date.getTime() / 1000) * 1000;
  const diffMinutes = Math.round((wallUtcMs - utcSecondsMs) / 60_000);
  return diffMinutes === 0 ? 0 : diffMinutes;
}

export function formatTimezoneOffset(timeZone: string, at: Date = new Date()): string {
  return formatOffsetMinutes(getTimezoneOffsetMinutes(timeZone, at));
}

export function formatStandardTimezoneLabel(timeZone: string, at: Date = new Date()): string {
  const resolvedTz = resolveEffectiveTimezone(timeZone);
  const offsetLabel = formatStandardUtcOffset(getTimezoneOffsetMinutes(resolvedTz, at));
  return `(${offsetLabel}) ${resolvedTz}`;
}

export function getSupportedIanaTimezones(): readonly string[] {
  const intlWithSupported = Intl as typeof Intl & {
    supportedValuesOf?: (key: string) => string[];
  };
  let rawZones: readonly string[] = FALLBACK_IANA_TIMEZONES;
  if (typeof intlWithSupported.supportedValuesOf === 'function') {
    try {
      const supported = intlWithSupported.supportedValuesOf('timeZone');
      if (Array.isArray(supported) && supported.length > 0) {
        rawZones = supported;
      }
    } catch {
      rawZones = FALLBACK_IANA_TIMEZONES;
    }
  }
  const unique = new Set<string>(rawZones);
  unique.add('UTC');
  return Array.from(unique);
}

export function buildStandardTimezoneCatalog(
  at: Date = new Date(),
  zones?: readonly string[],
): readonly StandardTimezoneEntry[] {
  const date = parseTimestampDate(at) ?? new Date();
  const sourceZones = zones
    ? Array.from(new Set(zones)).filter((z) => isValidIanaTimezone(z))
    : getSupportedIanaTimezones();

  const entries: StandardTimezoneEntry[] = sourceZones.map((id) => {
    const offsetMinutes = getTimezoneOffsetMinutes(id, date);
    const offsetLabel = formatStandardUtcOffset(offsetMinutes);
    const compactOffset = formatOffsetMinutes(offsetMinutes);
    const label = `(${offsetLabel}) ${id}`;
    const searchText = [
      label,
      id.replaceAll('_', ' '),
      compactOffset,
      offsetLabel.replace('UTC', 'GMT'),
      compactOffset.replace('UTC', 'GMT'),
    ]
      .join(' ')
      .toLowerCase();
    return {
      id,
      offsetMinutes,
      offsetLabel,
      label,
      searchText,
    };
  });

  entries.sort(
    (a, b) => a.offsetMinutes - b.offsetMinutes || a.id.localeCompare(b.id, 'en'),
  );
  return entries;
}

export function filterTimezoneCatalog(
  catalog: readonly StandardTimezoneEntry[],
  query: string,
): readonly StandardTimezoneEntry[] {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return catalog;
  const tokens = normalized.split(/\s+/).filter(Boolean);
  return catalog.filter((entry) =>
    tokens.every(
      (token) =>
        entry.searchText.includes(token) ||
        entry.searchText.includes(token.replaceAll('_', ' ')),
    ),
  );
}

export function formatTimezoneOptionLabel(
  tzId: string,
  locale: 'zh' | 'en',
  at: Date = new Date(),
): string {
  const resolvedTz = resolveEffectiveTimezone(tzId);
  const offset = formatTimezoneOffset(resolvedTz, at);
  const option = COMMON_TIMEZONES.find((item) => item.id === resolvedTz);
  if (option) {
    const label = locale === 'zh' ? option.labelZh : option.labelEn;
    return `${label} (${option.id} · ${offset})`;
  }
  return `${resolvedTz} (${offset})`;
}

export function formatTimestampInTimezone(
  value: string | number | Date | null | undefined,
  options?: FormatTimestampOptions,
): string {
  const fallback = options?.fallback ?? '—';
  const date = parseTimestampDate(value);
  if (!date) return fallback;

  const resolvedTz = resolveEffectiveTimezone(options?.timeZone);
  const variant = options?.variant ?? 'datetime';
  const parts = getDateTimeParts(date, resolvedTz);

  let formatted: string;
  switch (variant) {
    case 'datetime':
      formatted = `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`;
      break;
    case 'datetime-seconds':
      formatted = `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}:${parts.second}`;
      break;
    case 'short-datetime':
      formatted = `${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`;
      break;
    case 'short-datetime-seconds':
      formatted = `${parts.month}-${parts.day} ${parts.hour}:${parts.minute}:${parts.second}`;
      break;
    case 'time':
      formatted = `${parts.hour}:${parts.minute}`;
      break;
    case 'time-seconds':
      formatted = `${parts.hour}:${parts.minute}:${parts.second}`;
      break;
    case 'date':
      formatted = `${parts.year}-${parts.month}-${parts.day}`;
      break;
  }

  if (options?.includeOffset) {
    return `${formatted} (${formatTimezoneOffset(resolvedTz, date)})`;
  }
  return formatted;
}

export function formatDailyWallClockInTimezone(
  hhmm: string,
  sourceTimeZone: string,
  targetTimeZone: string,
  referenceDate: Date = new Date(),
): { hhmm: string; offsetLabel: string; isoTimestamp: string } {
  const resolvedSource = resolveEffectiveTimezone(sourceTimeZone);
  const resolvedTarget = resolveEffectiveTimezone(targetTimeZone);
  const refDate = parseTimestampDate(referenceDate) ?? new Date();

  const match = HHMM_RE.exec(hhmm.trim());
  const rawHour = match ? Number.parseInt(match[1], 10) : 0;
  const rawMinute = match ? Number.parseInt(match[2], 10) : 0;
  const targetHour = Number.isFinite(rawHour) ? Math.min(23, Math.max(0, rawHour)) : 0;
  const targetMinute = Number.isFinite(rawMinute) ? Math.min(59, Math.max(0, rawMinute)) : 0;

  const sourceDateParts = getDateTimeParts(refDate, resolvedSource);
  const desiredWallMs = Date.UTC(
    Number.parseInt(sourceDateParts.year, 10),
    Number.parseInt(sourceDateParts.month, 10) - 1,
    Number.parseInt(sourceDateParts.day, 10),
    targetHour,
    targetMinute,
    0,
    0,
  );

  // Iteratively converge on the UTC instant whose wall clock in sourceTimeZone equals desiredWallMs.
  let guessMs = desiredWallMs;
  for (let i = 0; i < 4; i += 1) {
    const guessParts = getDateTimeParts(new Date(guessMs), resolvedSource);
    const actualWallMs = Date.UTC(
      Number.parseInt(guessParts.year, 10),
      Number.parseInt(guessParts.month, 10) - 1,
      Number.parseInt(guessParts.day, 10),
      Number.parseInt(guessParts.hour, 10),
      Number.parseInt(guessParts.minute, 10),
      Number.parseInt(guessParts.second, 10),
      0,
    );
    const delta = desiredWallMs - actualWallMs;
    if (delta === 0) break;
    guessMs += delta;
  }

  const instant = new Date(guessMs);
  return {
    hhmm: formatTimestampInTimezone(instant, { timeZone: resolvedTarget, variant: 'time' }),
    offsetLabel: formatTimezoneOffset(resolvedTarget, instant),
    isoTimestamp: instant.toISOString(),
  };
}
