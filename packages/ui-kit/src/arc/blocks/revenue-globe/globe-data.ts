export type RegionId = string;

export type RegionItem = {
  id: RegionId;
  name: string;
  nameZh: string;
};

export type City = {
  name: string;
  nameZh: string;
  country: string;
  countryZh: string;
  lat: number;
  lon: number;
  tz: number;
  region: number;
  weight: number;
};

export type Tx = {
  id: number;
  t: number;
  city: number;
  amount: number;
  product: number;
};

export type Snapshot = {
  t: number;
  total: number;
  count: number;
  lastHour: number;
  regions: number[];
  cityRevenue: number[];
  cityCount: number[];
  top: number[];
};

export type GlobeDay = {
  revenue: Float64Array;
  counts: Float64Array;
  bins: number[];
  forecast: number[];
};

export interface RevenueGlobeDataset {
  regions: RegionItem[];
  cities: City[];
  hqIndex: number;
  nowSeconds: number;
  dateLabelZh: string;
  dateLabelEn: string;
  minuteTx: (m: number) => Tx[];
  snapshotAt: (t: number, pending?: { city: number; amount: number }[]) => Snapshot;
  forEachTx: (from: number, to: number, visit: (tx: Tx) => void) => void;
  largestBefore: (t: number, window: number, count: number) => Tx[];
  day: () => GlobeDay;
}

export const DAY = 86400;

export interface CreateGlobeDatasetOptions {
  regions: RegionItem[];
  cities: City[];
  hqIndex?: number;
  nowSeconds?: number;
  dateLabelZh: string;
  dateLabelEn: string;
  byMinute: Map<number, Tx[]>;
}

const sumArray = (values: ArrayLike<number>) => {
  let total = 0;
  for (let i = 0; i < values.length; i++) total += values[i];
  return total;
};

export function createGlobeDataset(options: CreateGlobeDatasetOptions): RevenueGlobeDataset {
  const {
    regions,
    cities,
    hqIndex = 0,
    nowSeconds = 16 * 3600 + 42 * 60,
    dateLabelZh,
    dateLabelEn,
    byMinute,
  } = options;
  const n = cities.length;
  let cachedDay: GlobeDay | null = null;

  const minuteTx = (m: number): Tx[] => byMinute.get(m) ?? [];

  const day = (): GlobeDay => {
    if (cachedDay) return cachedDay;
    const revenue = new Float64Array(1441 * n);
    const counts = new Float64Array(1441 * n);
    const bins = new Array(96).fill(0);
    for (let m = 0; m < 1440; m++) {
      const row = m * n;
      const next = row + n;
      for (let i = 0; i < n; i++) {
        revenue[next + i] = revenue[row + i];
        counts[next + i] = counts[row + i];
      }
      for (const tx of minuteTx(m)) {
        if (tx.city < 0 || tx.city >= n) continue;
        revenue[next + tx.city] += tx.amount;
        counts[next + tx.city] += 1;
        bins[Math.floor(m / 15)] += tx.amount;
      }
    }
    const forecast = regions.map((_, r) =>
      cities.reduce((acc, city, i) => acc + (city.region === r ? revenue[1440 * n + i] : 0), 0),
    );
    cachedDay = { revenue, counts, bins, forecast };
    return cachedDay;
  };

  const forEachTx = (from: number, to: number, visit: (tx: Tx) => void) => {
    const first = Math.max(0, Math.floor(from / 60));
    const last = Math.min(1439, Math.floor(to / 60));
    for (let m = first; m <= last; m++) {
      for (const tx of minuteTx(m)) {
        if (tx.t > to) break;
        if (tx.t > from) visit(tx);
      }
    }
  };

  const totalsAt = (t: number, revenue: Float64Array, counts: Float64Array) => {
    const d = day();
    const clamped = Math.max(0, Math.min(DAY, t));
    const m = Math.min(1440, Math.floor(clamped / 60));
    const row = m * n;
    for (let i = 0; i < n; i++) {
      revenue[i] = d.revenue[row + i];
      counts[i] = d.counts[row + i];
    }
    if (m < 1440) {
      for (const tx of minuteTx(m)) {
        if (tx.t > clamped) break;
        if (tx.city < 0 || tx.city >= n) continue;
        revenue[tx.city] += tx.amount;
        counts[tx.city] += 1;
      }
    }
  };

  const snapshotAt = (t: number, pending: { city: number; amount: number }[] = []): Snapshot => {
    const revenue = new Float64Array(n);
    const counts = new Float64Array(n);
    totalsAt(t, revenue, counts);
    for (const item of pending) {
      if (item.city < 0 || item.city >= n) continue;
      revenue[item.city] -= item.amount;
      counts[item.city] -= 1;
    }
    const before = new Float64Array(n);
    const beforeCounts = new Float64Array(n);
    totalsAt(t - 3600, before, beforeCounts);
    const total = sumArray(revenue);
    const regionTotals = regions.map((_, r) =>
      cities.reduce((acc, city, i) => acc + (city.region === r ? revenue[i] : 0), 0),
    );
    const order = cities.map((_, i) => i).sort((a, b) => revenue[b] - revenue[a]);
    return {
      t,
      total,
      count: sumArray(counts),
      lastHour: Math.max(0, total - sumArray(before)),
      regions: regionTotals,
      cityRevenue: Array.from(revenue),
      cityCount: Array.from(counts),
      top: order.slice(0, 5),
    };
  };

  const largestBefore = (t: number, window: number, count: number) => {
    const list: Tx[] = [];
    forEachTx(Math.max(0, t - window), t, (tx) => {
      if (tx.city !== hqIndex) list.push(tx);
    });
    return list.sort((a, b) => b.amount - a.amount).slice(0, count);
  };

  return {
    regions,
    cities,
    hqIndex,
    nowSeconds,
    dateLabelZh,
    dateLabelEn,
    minuteTx,
    snapshotAt,
    forEachTx,
    largestBefore,
    day,
  };
}

const c = (
  name: string,
  nameZh: string,
  country: string,
  countryZh: string,
  lat: number,
  lon: number,
  tz: number,
  region: number,
  weight: number,
): City => ({ name, nameZh, country, countryZh, lat, lon, tz, region, weight });

const DEFAULT_REGIONS: RegionItem[] = [
  { id: "east", name: "East Region", nameZh: "华东区" },
  { id: "north", name: "North & HQ", nameZh: "华北与总部" },
  { id: "apac", name: "APAC & EMEA", nameZh: "亚太及海外" },
  { id: "south", name: "South & West", nameZh: "华南及西南" },
];

const DEFAULT_CITIES: City[] = [
  c("Central HQ", "总部枢纽", "CN", "中国", 39.9, 116.41, 8, 1, 8.0),
  c("Shanghai", "上海", "CN", "中国", 31.23, 121.47, 8, 0, 5.6),
  c("Hangzhou", "杭州", "CN", "中国", 30.27, 120.15, 8, 0, 3.8),
  c("Nanjing", "南京", "CN", "中国", 32.06, 118.8, 8, 0, 3.2),
  c("Shenzhen", "深圳", "CN", "中国", 22.54, 114.06, 8, 3, 4.6),
  c("Chengdu", "成都", "CN", "中国", 30.57, 104.07, 8, 3, 3.0),
  c("Singapore", "新加坡", "SG", "新加坡", 1.35, 103.82, 8, 2, 4.5),
  c("Tokyo", "东京", "JP", "日本", 35.68, 139.69, 9, 2, 3.4),
  c("London", "伦敦", "GB", "英国", 51.51, -0.13, 0, 2, 2.4),
];

const DEFAULT_NOW = 16 * 3600 + 42 * 60;

function buildDefaultTimeline(): Map<number, Tx[]> {
  const byMinute = new Map<number, Tx[]>();
  const nowMinutes = Math.floor(DEFAULT_NOW / 60);
  let seed = 20260901;
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  let id = 1;
  for (let i = 0; i < 64; i++) {
    const city = Math.floor(rand() * DEFAULT_CITIES.length);
    const weight = DEFAULT_CITIES[city].weight;
    const t = Math.min(DEFAULT_NOW - 45, Math.max(1800, Math.round((i / 64) * (DEFAULT_NOW - 2400)) + (i % 7) * 15));
    const m = Math.min(nowMinutes - 1, Math.max(0, Math.floor(t / 60)));
    const amount = Math.round((120_000 + rand() * 480_000) * (weight / 4));
    const arr = byMinute.get(m) ?? [];
    arr.push({ id: id++, t, city, amount, product: i % 4 });
    byMinute.set(m, arr);
  }
  for (const arr of byMinute.values()) {
    arr.sort((a, b) => a.t - b.t);
  }
  return byMinute;
}

export const DEFAULT_GLOBE_DATASET: RevenueGlobeDataset = createGlobeDataset({
  regions: DEFAULT_REGIONS,
  cities: DEFAULT_CITIES,
  hqIndex: 0,
  nowSeconds: DEFAULT_NOW,
  dateLabelZh: "本年度累计",
  dateLabelEn: "Year to date",
  byMinute: buildDefaultTimeline(),
});

export interface GlobeCompactUnitConfig {
  readonly majorDivisor: number;
  readonly majorSuffix: string;
  readonly majorDecimals?: number;
  readonly minorDivisor: number;
  readonly minorSuffix: string;
  readonly minorDecimals?: number;
}

export interface GlobeCurrencyConfig {
  /** ISO 4217 currency code for Intl.NumberFormat (defaults to "USD"). */
  readonly currency?: string;
  /** Display symbol prefix for compact/stat readouts (defaults to resolved currency symbol or "$"). */
  readonly currencySymbol?: string;
  /** BCP 47 locale tag for Intl.NumberFormat (defaults to "en-US"). */
  readonly numberLocale?: string;
  /** Optional per-locale compact unit scaling (e.g. myriad/hundred-million suffixes). */
  readonly compactUnitsByLocale?: Partial<Record<"zh" | "en", GlobeCompactUnitConfig>>;
  /** Optional locale-agnostic compact unit scaling. */
  readonly compactUnits?: GlobeCompactUnitConfig;
  /** Optional custom formatter overriding monetary formatting. */
  readonly formatMoney?: (value: number) => string;
  /** Optional custom formatter overriding compact formatting. */
  readonly formatCompact?: (value: number, locale: "zh" | "en") => string;
}

const DEFAULT_CURRENCY = "USD";
const DEFAULT_NUMBER_LOCALE = "en-US";
const DEFAULT_CURRENCY_SYMBOL = "$";

const integer = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const currencyFormatterCache = new Map<string, Intl.NumberFormat>();
const currencySymbolCache = new Map<string, string>();

function getCurrencyFormatter(currency: string, numberLocale: string): Intl.NumberFormat {
  const key = `${numberLocale}:${currency}`;
  let formatter = currencyFormatterCache.get(key);
  if (!formatter) {
    formatter = new Intl.NumberFormat(numberLocale, {
      style: "currency",
      currency,
      maximumFractionDigits: 0,
    });
    currencyFormatterCache.set(key, formatter);
  }
  return formatter;
}

export function resolveCurrencySymbol(config?: GlobeCurrencyConfig): string {
  if (config?.currencySymbol !== undefined) {
    return config.currencySymbol;
  }
  const currency = config?.currency ?? DEFAULT_CURRENCY;
  const numberLocale = config?.numberLocale ?? DEFAULT_NUMBER_LOCALE;
  if (currency === DEFAULT_CURRENCY && numberLocale === DEFAULT_NUMBER_LOCALE) {
    return DEFAULT_CURRENCY_SYMBOL;
  }
  const key = `${numberLocale}:${currency}`;
  const cached = currencySymbolCache.get(key);
  if (cached !== undefined) {
    return cached;
  }
  const resolved =
    getCurrencyFormatter(currency, numberLocale)
      .formatToParts(0)
      .find((part) => part.type === "currency")?.value ?? currency;
  currencySymbolCache.set(key, resolved);
  return resolved;
}

export function formatMoney(value: number, config?: GlobeCurrencyConfig): string {
  if (config?.formatMoney) {
    return config.formatMoney(value);
  }
  if (config?.currency === undefined && config?.currencySymbol !== undefined) {
    const rounded = Math.round(value);
    const sign = rounded < 0 ? "-" : "";
    return `${sign}${config.currencySymbol}${integer.format(Math.abs(rounded))}`;
  }
  const currency = config?.currency ?? DEFAULT_CURRENCY;
  const numberLocale = config?.numberLocale ?? DEFAULT_NUMBER_LOCALE;
  return getCurrencyFormatter(currency, numberLocale).format(Math.round(value));
}

export const formatInt = (value: number) => integer.format(Math.round(value));

export function formatCompact(
  value: number,
  locale: "zh" | "en" = "zh",
  config?: GlobeCurrencyConfig,
): string {
  if (config?.formatCompact) {
    return config.formatCompact(value, locale);
  }
  const symbol = resolveCurrencySymbol(config);
  const sign = value < 0 ? "-" : "";
  const abs = Math.abs(value);
  const customUnits = config?.compactUnitsByLocale?.[locale] ?? config?.compactUnits;
  if (customUnits) {
    if (abs >= customUnits.majorDivisor) {
      return `${sign}${symbol}${(abs / customUnits.majorDivisor).toFixed(customUnits.majorDecimals ?? 2)}${customUnits.majorSuffix}`;
    }
    if (abs >= customUnits.minorDivisor) {
      return `${sign}${symbol}${(abs / customUnits.minorDivisor).toFixed(customUnits.minorDecimals ?? 1)}${customUnits.minorSuffix}`;
    }
    return formatMoney(value, config);
  }
  if (abs >= 1e9) return `${sign}${symbol}${(abs / 1e9).toFixed(abs >= 1e10 ? 1 : 2)}B`;
  if (abs >= 1e6) return `${sign}${symbol}${(abs / 1e6).toFixed(abs >= 1e7 ? 1 : 2)}M`;
  if (abs >= 1e3) return `${sign}${symbol}${(abs / 1e3).toFixed(abs >= 1e5 ? 0 : 1)}k`;
  return formatMoney(value, config);
}
const pad = (n: number) => String(n).padStart(2, "0");
export function formatClock(t: number, seconds = true) {
  const s = Math.max(0, Math.min(DAY - 1, Math.floor(t)));
  const base = `${pad(Math.floor(s / 3600))}:${pad(Math.floor(s / 60) % 60)}`;
  return seconds ? `${base}:${pad(s % 60)}` : base;
}
export const localTime = (t: number, tz: number) =>
  formatClock((((t + (tz - 8) * 3600) % DAY) + DAY) % DAY, false);
