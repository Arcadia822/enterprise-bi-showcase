import type { EffectivePermissionsResponse } from '@local-bi/contracts';
import type { OfficeHub, OfficeMacroRegion } from '@local-bi/ui-kit/arc/blocks';
import {
  NOVAPULSE_BUSINESS_UNITS,
  NOVAPULSE_CITIES,
  NOVAPULSE_RD_SOURCE_ORG,
  resolveCity,
  resolveRegion,
} from '../../contracts/domain-taxonomy.ts';
import {
  isProjectAllowedByDataSource,
  isRecordAllowedByDataSource,
  parseVariableScope,
} from '../lib/permissions-scope.ts';
import type {
  BiDataset,
  DepartmentKey,
  DirectoryUserItem,
  ProjectItem,
} from './types.ts';

const L1_DEPT_KEY_BY_ID_OR_NAME = new Map<string, DepartmentKey>();
for (const bu of NOVAPULSE_BUSINESS_UNITS) {
  L1_DEPT_KEY_BY_ID_OR_NAME.set(bu.key.toLowerCase(), bu.key as DepartmentKey);
  L1_DEPT_KEY_BY_ID_OR_NAME.set(bu.canonicalId.toLowerCase(), bu.key as DepartmentKey);
  L1_DEPT_KEY_BY_ID_OR_NAME.set(bu.labelZh.toLowerCase(), bu.key as DepartmentKey);
  L1_DEPT_KEY_BY_ID_OR_NAME.set(bu.labelEn.toLowerCase(), bu.key as DepartmentKey);
  for (const alias of bu.sourceAliases) {
    L1_DEPT_KEY_BY_ID_OR_NAME.set(alias.toLowerCase(), bu.key as DepartmentKey);
  }
}
L1_DEPT_KEY_BY_ID_OR_NAME.set(NOVAPULSE_RD_SOURCE_ORG.key.toLowerCase(), NOVAPULSE_RD_SOURCE_ORG.key as DepartmentKey);
L1_DEPT_KEY_BY_ID_OR_NAME.set(NOVAPULSE_RD_SOURCE_ORG.canonicalId.toLowerCase(), NOVAPULSE_RD_SOURCE_ORG.key as DepartmentKey);
L1_DEPT_KEY_BY_ID_OR_NAME.set(NOVAPULSE_RD_SOURCE_ORG.labelZh.toLowerCase(), NOVAPULSE_RD_SOURCE_ORG.key as DepartmentKey);

function resolveDirectoryUserDeptKey(u: DirectoryUserItem): DepartmentKey | null {
  const raw = u as unknown as {
    departmentKey?: string;
    l1DeptId?: string;
    l1DeptName?: string;
    departmentName?: string;
    deptIds?: readonly string[];
    ancestorDeptIds?: readonly string[];
  };
  const candidates: string[] = [];
  if (raw.departmentKey) candidates.push(raw.departmentKey);
  if (raw.l1DeptId) candidates.push(raw.l1DeptId);
  if (raw.l1DeptName) candidates.push(raw.l1DeptName);
  if (raw.departmentName) candidates.push(raw.departmentName);
  for (const id of raw.deptIds ?? []) candidates.push(id);
  for (const id of raw.ancestorDeptIds ?? []) candidates.push(id);
  for (const cand of candidates) {
    const hit = L1_DEPT_KEY_BY_ID_OR_NAME.get(cand.trim().toLowerCase());
    if (hit) return hit;
  }
  return null;
}

type ConcreteMacroRegion = Exclude<OfficeMacroRegion, 'all'>;

function mapTaxonomyRegionToMacro(regionKey: string | null | undefined): ConcreteMacroRegion {
  switch (regionKey) {
    case 'north_america':
      return 'north_america';
    case 'europe':
      return 'europe';
    case 'middle_east_africa':
      return 'middle_east';
    case 'latin_america':
      return 'latam';
    case 'mainland':
    case 'southeast_asia':
    case 'hk_macau_tw':
    case 'oceania':
    case 'japan_korea':
    default:
      return 'apac';
  }
}

const CITY_SPEC_BY_KEY = new Map(NOVAPULSE_CITIES.map((c) => [c.key, c]));
const PRIMARY_CITY_BY_REGION = new Map<string, (typeof NOVAPULSE_CITIES)[number]>();
for (const c of NOVAPULSE_CITIES) {
  if (!PRIMARY_CITY_BY_REGION.has(c.regionKey)) {
    PRIMARY_CITY_BY_REGION.set(c.regionKey, c);
  }
}

function resolveCityKey(
  rawCity: string | null | undefined,
  rawRegion: string | null | undefined,
): string | null {
  const cTrim = rawCity?.trim();
  if (cTrim) {
    try {
      return resolveCity(cTrim).key;
    } catch {
      const lower = cTrim.toLowerCase();
      const found = NOVAPULSE_CITIES.find(
        (c) =>
          c.key === lower ||
          c.labelZh === cTrim ||
          c.labelEn.toLowerCase() === lower ||
          c.sourceAliases.some((a) => a.toLowerCase() === lower),
      );
      if (found) return found.key;
    }
  }
  const rTrim = rawRegion?.trim();
  if (rTrim) {
    try {
      const reg = resolveRegion(rTrim);
      return PRIMARY_CITY_BY_REGION.get(reg.key)?.key ?? null;
    } catch {
      return PRIMARY_CITY_BY_REGION.get(rTrim)?.key ?? null;
    }
  }
  return null;
}

export interface BuildOfficeMapHubsOptions {
  readonly mode: 'today' | 'month' | 'year';
  readonly date?: string;
  readonly month?: string;
  readonly months?: readonly string[];
  readonly allowedDepts?: readonly DepartmentKey[];
  readonly effectivePermissions?: EffectivePermissionsResponse | null;
  readonly directoryUsers?: readonly DirectoryUserItem[];
}

export function buildOfficeMapHubs(
  dataset: BiDataset,
  options: BuildOfficeMapHubsOptions,
): OfficeHub[] {
  const eff = options.effectivePermissions ?? null;
  let allowedSet: Set<string> | null =
    options.allowedDepts && options.allowedDepts.length > 0
      ? new Set<string>(options.allowedDepts)
      : null;

  if (eff && !eff.isAdmin) {
    const varScope = parseVariableScope(eff);
    if (!varScope.isWildcard) {
      if (allowedSet) {
        allowedSet = new Set(Array.from(allowedSet).filter((d) => varScope.allowedL1Set.has(d)));
      } else {
        allowedSet = new Set<string>(varScope.allowedL1Set);
      }
    }
  }

  const projectByContract = new Map<string, ProjectItem>();
  for (const p of dataset.projects) {
    if (p.contractNo) projectByContract.set(p.contractNo, p);
  }

  type HubAcc = {
    collectionCny: number;
    spendCny: number;
    projectIds: Set<string>;
    txCount: number;
    headcount: number;
  };
  const accByCity = new Map<string, HubAcc>();

  const ensureCity = (cityKey: string): HubAcc => {
    let slot = accByCity.get(cityKey);
    if (!slot) {
      slot = {
        collectionCny: 0,
        spendCny: 0,
        projectIds: new Set<string>(),
        txCount: 0,
        headcount: 0,
      };
      accByCity.set(cityKey, slot);
    }
    return slot;
  };

  // 1. Aggregate authorized projects by city hub
  for (const p of dataset.projects) {
    if (allowedSet && !allowedSet.has(p.departmentKey)) continue;
    if (eff && !eff.isAdmin && !isProjectAllowedByDataSource(p, eff)) continue;
    const cityKey = resolveCityKey(p.city, p.regionKey ?? p.region);
    if (!cityKey) continue;
    ensureCity(cityKey).projectIds.add(p.projectId || p.contractNo);
  }

  // 2. Aggregate authorized records matching the requested timeframe (today / month / year)
  const targetDate = options.date || dataset.meta.latestBusinessDay || '';
  const targetMonth = options.month || dataset.meta.currentMonth || '';
  const yearMonthSet =
    options.mode === 'year' && options.months && options.months.length > 0
      ? new Set(options.months)
      : null;

  for (const r of dataset.records) {
    if (r.isPeriodExpense || r.direction === 'in_transit') continue;
    if (allowedSet && r.departmentKey !== 'rd_period_pool' && !allowedSet.has(r.departmentKey)) {
      continue;
    }
    if (eff && !eff.isAdmin && !isRecordAllowedByDataSource(r, eff)) continue;
    if (options.mode === 'today' && targetDate && r.date !== targetDate) continue;
    if (options.mode === 'month' && targetMonth && r.month !== targetMonth) continue;
    if (yearMonthSet && !yearMonthSet.has(r.month)) continue;

    const proj = r.contractNo ? projectByContract.get(r.contractNo) : undefined;
    const cityKey = resolveCityKey(
      r.city ?? proj?.city,
      r.regionKey ?? r.region ?? proj?.regionKey ?? proj?.region,
    );
    if (!cityKey) continue;
    const slot = ensureCity(cityKey);
    if (r.direction === 'inflow') {
      slot.collectionCny += r.amountCny;
    } else if (r.direction === 'outflow') {
      slot.spendCny += r.amountCny;
    }
    slot.txCount += 1;
    if (proj && (!eff || eff.isAdmin || isProjectAllowedByDataSource(proj, eff))) {
      slot.projectIds.add(proj.projectId || proj.contractNo);
    }
  }

  // 3. Aggregate global headcount strictly within allowed departments (never leak unscoped org hubs)
  for (const u of options.directoryUsers ?? []) {
    if (allowedSet) {
      const userDept = resolveDirectoryUserDeptKey(u);
      if (!userDept || !allowedSet.has(userDept)) continue;
    }
    const attrs = (u as unknown as { attributes?: Record<string, unknown>; city?: string; regionKey?: string });
    const rawCity = attrs.city ?? (typeof attrs.attributes?.city === 'string' ? attrs.attributes.city : undefined);
    const rawRegion = attrs.regionKey ?? (typeof attrs.attributes?.regionKey === 'string' ? attrs.attributes.regionKey : undefined);
    const cityKey = resolveCityKey(rawCity, rawRegion);
    if (!cityKey) continue;
    ensureCity(cityKey).headcount += 1;
  }

  const hubs: OfficeHub[] = [];
  for (const [cityKey, acc] of accByCity.entries()) {
    const spec = CITY_SPEC_BY_KEY.get(cityKey);
    if (!spec) continue;
    // Skip empty hubs with zero projects, zero transactions, and zero headcount
    if (
      acc.collectionCny === 0 &&
      acc.spendCny === 0 &&
      acc.projectIds.size === 0 &&
      acc.headcount === 0
    ) {
      continue;
    }
    hubs.push({
      id: spec.key,
      cityZh: spec.labelZh,
      cityEn: spec.labelEn,
      countryZh: spec.countryZh,
      countryEn: spec.countryEn,
      macroRegion: mapTaxonomyRegionToMacro(spec.regionKey),
      lat: spec.lat,
      lon: spec.lon,
      isHq: Boolean(spec.isHq) || spec.key === 'shanghai',
      collectionCny: Math.round(acc.collectionCny * 100) / 100,
      spendCny: Math.round(acc.spendCny * 100) / 100,
      projectCount: acc.projectIds.size,
      txCount: acc.txCount,
      headcount: Math.max(acc.headcount, acc.projectIds.size > 0 ? 1 : 0),
    });
  }

  // Ensure strictly ONE HQ marker (prefer Shanghai HQ if present, else Beijing HQ)
  const hasShanghai = hubs.some((h) => h.id === 'shanghai');
  return hubs
    .map((h) => ({
      ...h,
      isHq: hasShanghai ? h.id === 'shanghai' : Boolean(h.isHq),
    }))
    .sort(
      (a, b) =>
        b.collectionCny - a.collectionCny ||
        b.projectCount - a.projectCount ||
        b.headcount - a.headcount,
    );
}
