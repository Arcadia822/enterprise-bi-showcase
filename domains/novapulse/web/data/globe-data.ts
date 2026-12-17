import {
  createGlobeDataset,
  type City,
  type GlobeCurrencyConfig,
  type RegionItem,
  type RevenueGlobeDataset,
  type Tx,
} from '@local-bi/ui-kit/arc/blocks/revenue-globe/globe-data.ts';
import {
  NOVAPULSE_CITIES,
  NOVAPULSE_REGIONS,
  resolveCity,
  resolveRegion,
} from '../../contracts/domain-taxonomy.ts';
import { EMPTY_BI_DATASET } from './lakehouse-adapter.ts';
import type { BiDataset, CashflowRecord, ProjectItem } from './types.ts';

export const REGIONS: RegionItem[] = NOVAPULSE_REGIONS.map((r) => ({
  id: r.key,
  name: r.labelEn,
  nameZh: r.labelZh,
}));

const REGION_INDEX_BY_KEY = new Map<string, number>(
  NOVAPULSE_REGIONS.map((r, idx) => [r.key, idx]),
);

const REGION_INDEX_BY_LOWER = new Map<string, number>();
NOVAPULSE_REGIONS.forEach((r, idx) => {
  for (const tok of [r.key, r.code, r.labelZh, r.labelEn, ...r.sourceAliases]) {
    const norm = tok.trim().toLowerCase();
    if (norm) REGION_INDEX_BY_LOWER.set(norm, idx);
  }
});

export const CITIES: City[] = NOVAPULSE_CITIES.map((city) => ({
  name: city.labelEn,
  nameZh: city.labelZh,
  country: city.countryEn,
  countryZh: city.countryZh,
  lat: city.lat,
  lon: city.lon,
  tz: city.tzOffsetHours,
  region: REGION_INDEX_BY_KEY.get(city.regionKey) ?? 0,
  weight: city.isHq ? 8.5 : 4.2,
}));

const CITY_INDEX_BY_KEY = new Map<string, number>(
  NOVAPULSE_CITIES.map((city, idx) => [city.key, idx]),
);

const CITY_INDEX_BY_LOWER = new Map<string, number>();
const PRIMARY_CITY_BY_REGION_INDEX = new Map<number, number>();

NOVAPULSE_CITIES.forEach((city, idx) => {
  const regionIdx = REGION_INDEX_BY_KEY.get(city.regionKey) ?? 0;
  if (!PRIMARY_CITY_BY_REGION_INDEX.has(regionIdx)) {
    PRIMARY_CITY_BY_REGION_INDEX.set(regionIdx, idx);
  }
  for (const tok of [city.key, city.labelZh, city.labelEn, ...city.sourceAliases]) {
    const norm = tok.trim().toLowerCase();
    if (norm) CITY_INDEX_BY_LOWER.set(norm, idx);
  }
});

const HQ_CITY_INDEX = Math.max(
  0,
  NOVAPULSE_CITIES.findIndex((city) => city.isHq),
);

export function resolveExplicitRegionIndex(rawRegion: string | null | undefined): number | null {
  const trimmed = rawRegion?.trim();
  if (!trimmed) return null;
  try {
    const spec = resolveRegion(trimmed);
    const idx = REGION_INDEX_BY_KEY.get(spec.key);
    if (idx !== undefined) return idx;
  } catch {}
  return REGION_INDEX_BY_LOWER.get(trimmed.toLowerCase()) ?? null;
}

export function resolveExplicitCityOnlyIndex(
  rawCity: string | null | undefined,
): number | null {
  const trimmedCity = rawCity?.trim();
  if (!trimmedCity) return null;
  try {
    const spec = resolveCity(trimmedCity);
    const idx = CITY_INDEX_BY_KEY.get(spec.key);
    if (idx !== undefined) return idx;
  } catch {
    const lowerHit = CITY_INDEX_BY_LOWER.get(trimmedCity.toLowerCase());
    if (lowerHit !== undefined) return lowerHit;
  }
  return null;
}

export function resolveExplicitCityIndex(
  rawCity: string | null | undefined,
  rawRegion: string | null | undefined,
): number | null {
  const cityOnlyIdx = resolveExplicitCityOnlyIndex(rawCity);
  if (cityOnlyIdx !== null) return cityOnlyIdx;
  const regionIdx = resolveExplicitRegionIndex(rawRegion);
  if (regionIdx !== null) {
    return PRIMARY_CITY_BY_REGION_INDEX.get(regionIdx) ?? null;
  }
  return null;
}

const NOW = 16 * 3600 + 42 * 60;

function resolveRecordCityIndex(
  rec: CashflowRecord,
  projectByContract: Map<string, ProjectItem>,
): number | null {
  const proj = rec.contractNo ? projectByContract.get(rec.contractNo) : undefined;
  const explicitCity = rec.city ?? proj?.city ?? null;
  const explicitRegion = rec.regionKey ?? rec.region ?? proj?.regionKey ?? proj?.region ?? null;
  return resolveExplicitCityIndex(explicitCity, explicitRegion);
}

export function buildGlobeDataset(
  ds: BiDataset,
  opts?: { startDate?: string; endDate?: string },
): RevenueGlobeDataset {
  const projectByContract = new Map<string, ProjectItem>();
  for (const p of ds.projects) {
    if (p.contractNo) projectByContract.set(p.contractNo, p);
  }

  const startDateOpt = opts?.startDate?.trim() || undefined;
  const endDateOpt = opts?.endDate?.trim() || undefined;

  const inflows = ds.records
    .filter((r) => {
      if (r.direction !== 'inflow' || r.isPeriodExpense || r.amountCny <= 0) return false;
      if (startDateOpt && (!r.date || r.date < startDateOpt)) return false;
      if (endDateOpt && (!r.date || r.date > endDateOpt)) return false;
      return true;
    })
    .slice()
    .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));

  const earliestDate = startDateOpt ?? ds.meta.availableDates[0] ?? inflows[0]?.date ?? '';
  const latestDate =
    endDateOpt ||
    ds.meta.latestBusinessDay ||
    ds.meta.availableDates[ds.meta.availableDates.length - 1] ||
    inflows[inflows.length - 1]?.date ||
    '';

  const startMs = earliestDate ? Date.parse(`${earliestDate}T00:00:00Z`) : 0;
  const endMs = latestDate ? Date.parse(`${latestDate}T23:59:59Z`) : 0;
  const spanMs = endMs > startMs ? endMs - startMs : 1;

  const byMinute = new Map<number, Tx[]>();
  const nowMinutes = Math.floor(NOW / 60);

  inflows.forEach((rec, idx) => {
    const ms = rec.date ? Date.parse(`${rec.date}T12:00:00Z`) : NaN;
    const frac =
      Number.isFinite(ms) && endMs > startMs
        ? Math.min(0.995, Math.max(0.03, (ms - startMs) / spanMs))
        : 0.5;
    const targetSec = Math.min(
      NOW - 45,
      Math.max(1800, Math.round(frac * (NOW - 2400)) + (idx % 5) * 8),
    );
    const minute = Math.min(nowMinutes - 1, Math.max(0, Math.floor(targetSec / 60)));
    const city = resolveRecordCityIndex(rec, projectByContract);
    if (city === null) return;
    const arr = byMinute.get(minute) ?? [];
    arr.push({
      id: idx + 1,
      t: targetSec,
      city,
      amount: Math.round(rec.amountCny * 100) / 100,
      product: 0,
    });
    byMinute.set(minute, arr);
  });

  for (const arr of byMinute.values()) {
    arr.sort((a, b) => a.t - b.t);
  }

  const months = ds.meta.availableMonths;
  const firstMonth = months[0] ?? '';
  const lastMonth = months[months.length - 1] ?? '';
  const hasExplicitRange = Boolean(startDateOpt && endDateOpt);
  const dateLabelZh = hasExplicitRange
    ? startDateOpt === endDateOpt
      ? startDateOpt!
      : `${startDateOpt} ~ ${endDateOpt}`
    : firstMonth && lastMonth && firstMonth !== lastMonth
      ? `${firstMonth} ~ ${lastMonth}`
      : lastMonth || '实时湖仓';
  const dateLabelEn = hasExplicitRange
    ? startDateOpt === endDateOpt
      ? startDateOpt!
      : `${startDateOpt} ~ ${endDateOpt}`
    : firstMonth && lastMonth && firstMonth !== lastMonth
      ? `${firstMonth} - ${lastMonth}`
      : lastMonth || 'Live Lakehouse';

  return createGlobeDataset({
    regions: REGIONS,
    cities: CITIES,
    hqIndex: HQ_CITY_INDEX,
    nowSeconds: NOW,
    dateLabelZh,
    dateLabelEn,
    byMinute,
  });
}

export const NOVAPULSE_GLOBE_CURRENCY: GlobeCurrencyConfig = {
  currency: 'CNY',
  currencySymbol: '¥',
  numberLocale: 'zh-CN',
  compactUnitsByLocale: {
    zh: {
      majorDivisor: 1e8,
      majorSuffix: '亿',
      majorDecimals: 2,
      minorDivisor: 1e4,
      minorSuffix: '万',
      minorDecimals: 1,
    },
  },
};

export const EMPTY_GLOBE_DATASET: RevenueGlobeDataset = buildGlobeDataset(EMPTY_BI_DATASET);
