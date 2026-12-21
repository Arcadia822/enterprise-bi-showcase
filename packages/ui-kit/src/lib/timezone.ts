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
  readonly labelZh?: string;
  readonly labelEn?: string;
  readonly searchText: string;
}

export interface BuildStandardTimezoneCatalogOptions {
  readonly at?: Date;
  readonly zones?: readonly string[];
  readonly locale?: 'zh' | 'en';
}

const REGION_ZH_MAP: Readonly<Record<string, string>> = {
  Africa: '非洲',
  America: '美洲',
  Antarctica: '南极洲',
  Arctic: '北极',
  Asia: '亚洲',
  Atlantic: '大西洋',
  Australia: '澳大利亚',
  Europe: '欧洲',
  Indian: '印度洋',
  Pacific: '太平洋',
  Etc: '其他',
  UTC: '协调世界时',
};

const TIMEZONE_CITY_LABELS: Readonly<
  Record<string, { readonly zh: string; readonly en: string }>
> = {
  'Pacific/Pago_Pago': { zh: '帕果帕果 · 萨摩亚时间', en: 'Pago Pago · Samoa Time' },
  'Pacific/Honolulu': { zh: '檀香山 · 夏威夷时间', en: 'Honolulu · Hawaii Time' },
  'America/Anchorage': { zh: '安克雷奇 · 阿拉斯加时间', en: 'Anchorage · Alaska Time' },
  'America/Los_Angeles': { zh: '洛杉矶 · 美国太平洋时间', en: 'Los Angeles · US Pacific Time' },
  'America/Vancouver': { zh: '温哥华 · 加拿大太平洋时间', en: 'Vancouver · Pacific Time' },
  'America/Phoenix': { zh: '菲尼克斯 · 美国山地时间', en: 'Phoenix · Mountain Standard Time' },
  'America/Denver': { zh: '丹佛 · 美国山地时间', en: 'Denver · US Mountain Time' },
  'America/Chicago': { zh: '芝加哥 · 美国中部时间', en: 'Chicago · US Central Time' },
  'America/Mexico_City': { zh: '墨西哥城 · 墨西哥中部时间', en: 'Mexico City · Central Time' },
  'America/New_York': { zh: '纽约 · 美国东部时间', en: 'New York · US Eastern Time' },
  'America/Toronto': { zh: '多伦多 · 加拿大东部时间', en: 'Toronto · Eastern Time' },
  'America/Bogota': { zh: '波哥大 · 哥伦比亚时间', en: 'Bogota · Colombia Time' },
  'America/Halifax': { zh: '哈利法克斯 · 大西洋时间', en: 'Halifax · Atlantic Time' },
  'America/Santiago': { zh: '圣地亚哥 · 智利时间', en: 'Santiago · Chile Time' },
  'America/St_Johns': { zh: '圣约翰斯 · 纽芬兰时间', en: 'St. John’s · Newfoundland Time' },
  'America/Sao_Paulo': { zh: '圣保罗 · 巴西利亚时间', en: 'Sao Paulo · Brasilia Time' },
  'America/Argentina/Buenos_Aires': { zh: '布宜诺斯艾利斯 · 阿根廷时间', en: 'Buenos Aires · Argentina Time' },
  'Atlantic/South_Georgia': { zh: '南乔治亚 · 南乔治亚时间', en: 'South Georgia Time' },
  'Atlantic/Azores': { zh: '亚速尔群岛 · 亚速尔时间', en: 'Azores Time' },
  UTC: { zh: '协调世界时 · UTC', en: 'Coordinated Universal Time · UTC' },
  'Europe/London': { zh: '伦敦 · 英国时间', en: 'London · United Kingdom Time' },
  'Europe/Dublin': { zh: '都柏林 · 爱尔兰时间', en: 'Dublin · Ireland Time' },
  'Europe/Lisbon': { zh: '里斯本 · 西欧时间', en: 'Lisbon · Western European Time' },
  'Africa/Casablanca': { zh: '卡萨布兰卡 · 摩洛哥时间', en: 'Casablanca · Morocco Time' },
  'Europe/Paris': { zh: '巴黎 · 中欧时间', en: 'Paris · Central European Time' },
  'Europe/Berlin': { zh: '柏林 · 中欧时间', en: 'Berlin · Central European Time' },
  'Europe/Amsterdam': { zh: '阿姆斯特丹 · 中欧时间', en: 'Amsterdam · Central European Time' },
  'Europe/Zurich': { zh: '苏黎世 · 中欧时间', en: 'Zurich · Central European Time' },
  'Europe/Madrid': { zh: '马德里 · 中欧时间', en: 'Madrid · Central European Time' },
  'Europe/Rome': { zh: '罗马 · 中欧时间', en: 'Rome · Central European Time' },
  'Europe/Stockholm': { zh: '斯德哥尔摩 · 中欧时间', en: 'Stockholm · Central European Time' },
  'Africa/Lagos': { zh: '拉各斯 · 西非时间', en: 'Lagos · West Africa Time' },
  'Europe/Athens': { zh: '雅典 · 东欧时间', en: 'Athens · Eastern European Time' },
  'Europe/Helsinki': { zh: '赫尔辛基 · 东欧时间', en: 'Helsinki · Eastern European Time' },
  'Africa/Cairo': { zh: '开罗 · 埃及时间', en: 'Cairo · Egypt Time' },
  'Africa/Johannesburg': { zh: '约翰内斯堡 · 南非时间', en: 'Johannesburg · South Africa Time' },
  'Asia/Jerusalem': { zh: '耶路撒冷 · 以色列时间', en: 'Jerusalem · Israel Time' },
  'Europe/Istanbul': { zh: '伊斯坦布尔 · 土耳其时间', en: 'Istanbul · Turkey Time' },
  'Europe/Moscow': { zh: '莫斯科 · 莫斯科时间', en: 'Moscow · Moscow Time' },
  'Asia/Riyadh': { zh: '利雅得 · 阿拉伯标准时间', en: 'Riyadh · Arabia Standard Time' },
  'Africa/Nairobi': { zh: '内罗毕 · 东非时间', en: 'Nairobi · East Africa Time' },
  'Asia/Tehran': { zh: '德黑兰 · 伊朗时间', en: 'Tehran · Iran Time' },
  'Asia/Dubai': { zh: '迪拜 · 海湾标准时间', en: 'Dubai · Gulf Standard Time' },
  'Asia/Baku': { zh: '巴库 · 阿塞拜疆时间', en: 'Baku · Azerbaijan Time' },
  'Asia/Kabul': { zh: '喀布尔 · 阿富汗时间', en: 'Kabul · Afghanistan Time' },
  'Asia/Karachi': { zh: '卡拉奇 · 巴基斯坦时间', en: 'Karachi · Pakistan Time' },
  'Asia/Tashkent': { zh: '塔什干 · 乌兹别克斯坦时间', en: 'Tashkent · Uzbekistan Time' },
  'Asia/Kolkata': { zh: '加尔各答 · 印度标准时间', en: 'Kolkata · India Standard Time' },
  'Asia/Kathmandu': { zh: '加德满都 · 尼泊尔时间', en: 'Kathmandu · Nepal Time' },
  'Asia/Dhaka': { zh: '达卡 · 孟加拉国时间', en: 'Dhaka · Bangladesh Time' },
  'Asia/Almaty': { zh: '阿拉木图 · 哈萨克斯坦时间', en: 'Almaty · Kazakhstan Time' },
  'Asia/Yangon': { zh: '仰光 · 缅甸时间', en: 'Yangon · Myanmar Time' },
  'Asia/Bangkok': { zh: '曼谷 · 中南半岛时间', en: 'Bangkok · Indochina Time' },
  'Asia/Ho_Chi_Minh': { zh: '胡志明市 · 越南时间', en: 'Ho Chi Minh City · Indochina Time' },
  'Asia/Jakarta': { zh: '雅加达 · 印度尼西亚西部时间', en: 'Jakarta · Western Indonesia Time' },
  'Asia/Shanghai': { zh: '上海 · 中国标准时间', en: 'Shanghai · China Standard Time' },
  'Asia/Hong_Kong': { zh: '香港 · 香港标准时间', en: 'Hong Kong · Hong Kong Time' },
  'Asia/Taipei': { zh: '台北 · 台北标准时间', en: 'Taipei · Taipei Standard Time' },
  'Asia/Singapore': { zh: '新加坡 · 新加坡标准时间', en: 'Singapore · Singapore Time' },
  'Asia/Kuala_Lumpur': { zh: '吉隆坡 · 马来西亚时间', en: 'Kuala Lumpur · Malaysia Time' },
  'Asia/Manila': { zh: '马尼拉 · 菲律宾时间', en: 'Manila · Philippine Time' },
  'Australia/Perth': { zh: '珀斯 · 澳大利亚西部时间', en: 'Perth · Australian Western Time' },
  'Asia/Tokyo': { zh: '东京 · 日本标准时间', en: 'Tokyo · Japan Standard Time' },
  'Asia/Seoul': { zh: '首尔 · 韩国标准时间', en: 'Seoul · Korea Standard Time' },
  'Australia/Adelaide': { zh: '阿德莱德 · 澳大利亚中部时间', en: 'Adelaide · Australian Central Time' },
  'Australia/Darwin': { zh: '达尔文 · 澳大利亚中部时间', en: 'Darwin · Australian Central Time' },
  'Australia/Sydney': { zh: '悉尼 · 澳大利亚东部时间', en: 'Sydney · Australian Eastern Time' },
  'Australia/Melbourne': { zh: '墨尔本 · 澳大利亚东部时间', en: 'Melbourne · Australian Eastern Time' },
  'Australia/Brisbane': { zh: '布里斯班 · 澳大利亚东部时间', en: 'Brisbane · Australian Eastern Time' },
  'Pacific/Guam': { zh: '关岛 · 查莫罗标准时间', en: 'Guam · Chamorro Standard Time' },
  'Pacific/Noumea': { zh: '努美阿 · 新喀里多尼亚时间', en: 'Noumea · New Caledonia Time' },
  'Pacific/Auckland': { zh: '奥克兰 · 新西兰时间', en: 'Auckland · New Zealand Time' },
  'Pacific/Fiji': { zh: '斐济 · 斐济时间', en: 'Fiji · Fiji Time' },
  'Pacific/Chatham': { zh: '查塔姆群岛 · 查塔姆时间', en: 'Chatham Islands · Chatham Time' },
  'Pacific/Tongatapu': { zh: '汤加塔布 · 汤加时间', en: 'Tongatapu · Tonga Time' },
  'Pacific/Kiritimati': { zh: '圣诞岛 · 莱恩群岛时间', en: 'Kiritimati · Line Islands Time' },
};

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

function resolveIntlTimezoneName(
  timeZone: string,
  locale: 'zh' | 'en',
  at: Date,
): string | null {
  const intlLocale = locale === 'zh' ? 'zh-CN' : 'en-US';
  for (const tzStyle of ['longGeneric', 'long'] as const) {
    try {
      const formatter = new Intl.DateTimeFormat(intlLocale, {
        timeZone,
        timeZoneName: tzStyle,
      });
      const part = formatter.formatToParts(at).find((item) => item.type === 'timeZoneName')?.value;
      if (part && part.trim() && !OFFSET_NAME_RE.test(part.trim())) {
        return part.trim();
      }
    } catch {
      // Fallback to next style
    }
  }
  return null;
}

export function formatTimezoneDisplayName(
  timeZone: string,
  locale: 'zh' | 'en',
  at: Date = new Date(),
): string {
  const resolvedTz = resolveEffectiveTimezone(timeZone);
  const curated = TIMEZONE_CITY_LABELS[resolvedTz];
  if (curated) {
    return curated[locale];
  }
  const intlName = resolveIntlTimezoneName(resolvedTz, locale, at);
  const parts = resolvedTz.split('/');
  const region = parts[0] ?? resolvedTz;
  const city = (parts[parts.length - 1] ?? resolvedTz).replaceAll('_', ' ');
  if (locale === 'zh') {
    const regionZh = REGION_ZH_MAP[region];
    if (intlName) {
      return regionZh && parts.length > 1 ? `${intlName} · ${regionZh}/${city}` : intlName;
    }
    return regionZh && parts.length > 1 ? `${regionZh} · ${city}` : resolvedTz;
  }
  if (intlName) {
    return parts.length > 1 ? `${city} · ${intlName}` : intlName;
  }
  return resolvedTz.replaceAll('_', ' ');
}

export function formatStandardTimezoneLabel(
  timeZone: string,
  localeOrAt?: 'zh' | 'en' | Date,
  atArg?: Date,
): string {
  const locale: 'zh' | 'en' =
    localeOrAt === 'zh' || localeOrAt === 'en' ? localeOrAt : 'en';
  const at = localeOrAt instanceof Date ? localeOrAt : (atArg ?? new Date());
  const resolvedTz = resolveEffectiveTimezone(timeZone);
  const offsetLabel = formatStandardUtcOffset(getTimezoneOffsetMinutes(resolvedTz, at));
  const displayName = formatTimezoneDisplayName(resolvedTz, locale, at);
  return `(${offsetLabel}) ${displayName}`;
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
  atOrOptions: Date | BuildStandardTimezoneCatalogOptions = new Date(),
  zonesArg?: readonly string[],
  localeArg?: 'zh' | 'en',
): readonly StandardTimezoneEntry[] {
  const opts: BuildStandardTimezoneCatalogOptions =
    atOrOptions instanceof Date
      ? { at: atOrOptions, zones: zonesArg, locale: localeArg }
      : atOrOptions;
  const date = parseTimestampDate(opts.at ?? new Date()) ?? new Date();
  const locale: 'zh' | 'en' = opts.locale ?? localeArg ?? 'en';
  const sourceZones = opts.zones
    ? Array.from(new Set(opts.zones)).filter((z) => isValidIanaTimezone(z))
    : getSupportedIanaTimezones();

  const entries: StandardTimezoneEntry[] = sourceZones.map((id) => {
    const offsetMinutes = getTimezoneOffsetMinutes(id, date);
    const offsetLabel = formatStandardUtcOffset(offsetMinutes);
    const compactOffset = formatOffsetMinutes(offsetMinutes);
    const displayZh = formatTimezoneDisplayName(id, 'zh', date);
    const displayEn = formatTimezoneDisplayName(id, 'en', date);
    const labelZh = `(${offsetLabel}) ${displayZh}`;
    const labelEn = `(${offsetLabel}) ${displayEn}`;
    const label = locale === 'zh' ? labelZh : labelEn;
    const extraAliases = id === 'Asia/Shanghai' ? '北京 beijing 中国 china' : '';
    const searchText = [
      labelZh,
      labelEn,
      id,
      id.replaceAll('_', ' '),
      compactOffset,
      offsetLabel.replace('UTC', 'GMT'),
      compactOffset.replace('UTC', 'GMT'),
      extraAliases,
    ]
      .join(' ')
      .toLowerCase();
    return {
      id,
      offsetMinutes,
      offsetLabel,
      label,
      labelZh,
      labelEn,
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
