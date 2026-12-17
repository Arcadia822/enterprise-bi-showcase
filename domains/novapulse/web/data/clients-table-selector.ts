import type {
  EffectiveDataSourcePermission,
  EffectivePermissionsResponse,
} from '@local-bi/contracts';
import type { OrgHierarchyFieldNode } from '@local-bi/ui-kit/table-schema';
import {
  NOVAPULSE_BUSINESS_UNITS,
  NOVAPULSE_CITIES,
  NOVAPULSE_PERIOD_EXPENSE_POOL,
  NOVAPULSE_RD_SOURCE_ORG,
  NOVAPULSE_REGIONS,
  resolveCity,
  resolveRegion,
} from '../../contracts/domain-taxonomy.ts';
import {
  isProjectAllowedByDataSource,
  isRecordAllowedByDataSource,
  parseVariableScope,
  scopeDatasetByVariableScope,
} from '../lib/permissions-scope.ts';
import { getProjectStatusMeta } from './selectors.ts';
import { buildNovaPulseOrgHierarchyNodes } from './table-registry.ts';
import type {
  BiDataset,
  CashflowRecord,
  DepartmentKey,
  ProjectItem,
} from './types.ts';

export type ClientRiskStatus = 'high' | 'watch' | 'healthy';
export type ClientInTransitStatus = 'has_in_transit' | 'none';

export interface ClientAccountManagerEntry {
  readonly name: string;
  readonly userId: string | null;
}

export interface ClientTableRow extends Record<string, unknown> {
  readonly key: string;
  readonly clientName: string;
  readonly departmentKey: DepartmentKey;
  readonly departmentKeys: readonly DepartmentKey[];
  readonly departmentNameZh: string;
  readonly departmentNameEn: string;
  readonly l2DeptName: string | null;
  readonly orgUnitId: string;
  readonly orgDisplayZh: string;
  readonly orgDisplayEn: string;
  readonly orgPathIds: readonly string[];
  readonly orgNodeIds: readonly string[];
  readonly regionKey: string | null;
  readonly regionZh: string | null;
  readonly regionEn: string | null;
  readonly cityZh: string | null;
  readonly cityEn: string | null;
  readonly primaryAccountManager: string | null;
  readonly primaryAccountManagerUserId: string | null;
  readonly accountManagers: readonly string[];
  readonly accountManagerEntries: readonly ClientAccountManagerEntry[];
  readonly totalProjectCount: number;
  readonly activeProjectCount: number;
  readonly riskProjectCount: number;
  readonly contractTotalCny: number;
  readonly collectionsHidden: boolean;
  readonly collectedCny: number | null;
  readonly arCny: number | null;
  readonly inTransitCny: number | null;
  readonly collectionRatePct: number | null;
  readonly riskStatus: ClientRiskStatus;
  readonly inTransitStatus: ClientInTransitStatus;
  readonly latestActivityDate: string | null;
}

const r2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

function isDataSourceDenied(perm: EffectiveDataSourcePermission | null | undefined): boolean {
  if (!perm) return false;
  return !perm.allowed || perm.mode === 'denied';
}

export function isDataSourceDeniedForUser(
  eff: EffectivePermissionsResponse | null | undefined,
  dsKey: 'contracts' | 'collections' | 'expenses' | 'labor_cost',
): boolean {
  if (!eff || eff.isAdmin || eff.isGuest) return false;
  return isDataSourceDenied(eff.dataSources?.[dsKey]);
}

export function hasDataSourceRestriction(
  eff: EffectivePermissionsResponse | null | undefined,
  dsKey: 'contracts' | 'collections' | 'expenses' | 'labor_cost',
): boolean {
  if (!eff || eff.isAdmin || eff.isGuest) return false;
  const perm = eff.dataSources?.[dsKey];
  if (!perm) return false;
  if (!perm.allowed || perm.mode === 'denied') return true;
  if (perm.mode === 'all' || perm.allowedValues.includes('*')) return false;
  return true;
}

export function indexRawCollectionsByContract(
  records: readonly CashflowRecord[],
): Map<string, CashflowRecord[]> {
  const map = new Map<string, CashflowRecord[]>();
  for (const rec of records) {
    if (rec.sourceTable !== 'collections' || rec.isPeriodExpense) continue;
    const key = rec.contractNo?.trim();
    if (!key) continue;
    const list = map.get(key);
    if (list) list.push(rec);
    else map.set(key, [rec]);
  }
  return map;
}

export interface ProjectAuthorizedCollectionResult {
  readonly status: 'full' | 'partial' | 'denied';
  readonly collectedCny: number;
  readonly inTransitCny: number;
}

export function resolveProjectAuthorizedCollections(
  proj: ProjectItem,
  rawCollectionsByContract: ReadonlyMap<string, readonly CashflowRecord[]>,
  eff: EffectivePermissionsResponse | null | undefined,
): ProjectAuthorizedCollectionResult {
  if (isDataSourceDeniedForUser(eff, 'collections')) {
    return { status: 'denied', collectedCny: 0, inTransitCny: 0 };
  }
  if (!hasDataSourceRestriction(eff, 'collections')) {
    return {
      status: 'full',
      collectedCny: r2(proj.actualCollectionCny),
      inTransitCny: r2(proj.inTransitCollectionCny),
    };
  }

  const contractNo = proj.contractNo?.trim();
  const rawRecs = contractNo ? rawCollectionsByContract.get(contractNo) : undefined;
  if (rawRecs && rawRecs.length > 0) {
    let inflow = 0;
    let inTransit = 0;
    let allowedCount = 0;
    for (const rec of rawRecs) {
      if (!isRecordAllowedByDataSource(rec, eff)) continue;
      allowedCount += 1;
      if (rec.direction === 'inflow') {
        inflow = r2(inflow + rec.amountCny);
      } else if (rec.direction === 'in_transit') {
        inTransit = r2(inTransit + rec.amountCny);
      }
    }
    if (allowedCount === 0) {
      return { status: 'denied', collectedCny: 0, inTransitCny: 0 };
    }
    return {
      status: allowedCount === rawRecs.length ? 'full' : 'partial',
      collectedCny: inflow,
      inTransitCny: inTransit,
    };
  }

  // Fallback when raw collection rows are not present for this contract:
  // probe with the project's collection attributes.
  if (isProjectCollectionAllowed(eff, proj)) {
    return {
      status: 'full',
      collectedCny: r2(proj.actualCollectionCny),
      inTransitCny: r2(proj.inTransitCollectionCny),
    };
  }
  return { status: 'denied', collectedCny: 0, inTransitCny: 0 };
}

function isProjectCollectionAllowed(
  eff: EffectivePermissionsResponse | null | undefined,
  proj: ProjectItem,
): boolean {
  if (!eff || eff.isAdmin || eff.isGuest) return true;
  const probe: CashflowRecord = {
    id: '__probe_client_collection__',
    sourceTable: 'collections',
    date: '',
    month: '',
    direction: 'inflow',
    categoryKey: 'actual_collection',
    subCategory: '',
    departmentKey: proj.departmentKey,
    l2DeptName: proj.salesSubDept || null,
    ownerL2DeptName: proj.salesSubDept || null,
    orgUnitId: proj.orgUnitId ?? null,
    orgUnitName: proj.orgUnitName ?? null,
    orgPath: proj.orgPath ?? null,
    orgPathIds: proj.orgPathIds,
    orgNodeIds: proj.orgNodeIds,
    costCenter: '',
    contractNo: proj.contractNo,
    projectName: proj.name,
    counterparty: proj.client,
    owner: proj.salesOwner,
    accountManagerId: proj.salesOwnerUserId ?? null,
    accountManagerName: proj.salesOwner || null,
    region: proj.region ?? null,
    regionKey: proj.regionKey ?? null,
    city: proj.city ?? null,
    amountCny: 0,
    isPeriodExpense: false,
    statusKey: '',
    dataOrigin: proj.dataOrigin,
  };
  return isRecordAllowedByDataSource(probe, eff);
}

function isPlaceholderSubDept(
  raw: string | null | undefined,
  deptKey: string,
  deptNameZh: string,
  deptNameEn: string,
): boolean {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return true;
  const low = trimmed.toLowerCase();
  return (
    trimmed === '—' ||
    trimmed === '未标注' ||
    trimmed === '未分配' ||
    low === 'unassigned' ||
    low === 'none' ||
    low === deptKey.toLowerCase() ||
    low === deptNameZh.toLowerCase() ||
    low === deptNameEn.toLowerCase()
  );
}

function resolveRegionSpec(raw: string | null | undefined): {
  key: string;
  zh: string;
  en: string;
} | null {
  const trimmed = raw?.trim();
  if (!trimmed) return null;
  try {
    const spec = resolveRegion(trimmed);
    return { key: spec.key, zh: spec.labelZh, en: spec.labelEn };
  } catch {
    const low = trimmed.toLowerCase();
    const hit = NOVAPULSE_REGIONS.find(
      (r) =>
        r.key.toLowerCase() === low ||
        r.labelZh.toLowerCase() === low ||
        r.labelEn.toLowerCase() === low,
    );
    return hit ? { key: hit.key, zh: hit.labelZh, en: hit.labelEn } : null;
  }
}

function resolveCitySpec(raw: string | null | undefined): {
  zh: string;
  en: string;
} | null {
  const trimmed = raw?.trim();
  if (!trimmed) return null;
  try {
    const spec = resolveCity(trimmed);
    return { zh: spec.labelZh, en: spec.labelEn };
  } catch {
    const low = trimmed.toLowerCase();
    const hit = NOVAPULSE_CITIES.find(
      (c) => c.labelZh.toLowerCase() === low || c.labelEn.toLowerCase() === low,
    );
    return hit ? { zh: hit.labelZh, en: hit.labelEn } : null;
  }
}

interface ClientAccumulator {
  key: string;
  clientName: string;
  projects: ProjectItem[];
  contractNos: Set<string>;
  deptContractTotals: Map<DepartmentKey, { contractCny: number; projectCount: number }>;
  l2ContractTotals: Map<string, { deptKey: DepartmentKey; l2Name: string; contractCny: number; projectCount: number }>;
  amTotals: Map<string, { name: string; userId: string | null; contractCny: number; projectCount: number }>;
  orgNodeIds: Set<string>;
  regionKey: string | null;
  regionZh: string | null;
  regionEn: string | null;
  cityZh: string | null;
  cityEn: string | null;
  totalProjectCount: number;
  activeProjectCount: number;
  riskProjectCount: number;
  contractTotalCny: number;
  collectedCny: number;
  inTransitCny: number;
  anyProjectCollectionAllowed: boolean;
  allProjectsCollectionFullyAllowed: boolean;
  latestActivityDate: string | null;
}

export function buildClientsTableRows(
  dataset: BiDataset,
  effectivePermissions: EffectivePermissionsResponse | null | undefined,
  getDepartmentLabel?: (key: DepartmentKey | 'all') => string,
): ClientTableRow[] {
  const variableScope = parseVariableScope(effectivePermissions);
  const scopedDataset = scopeDatasetByVariableScope(dataset, effectivePermissions);

  const collectionsDenied = isDataSourceDeniedForUser(effectivePermissions, 'collections');
  const collectionsRestricted = hasDataSourceRestriction(effectivePermissions, 'collections');
  const spendRestricted =
    hasDataSourceRestriction(effectivePermissions, 'expenses') ||
    hasDataSourceRestriction(effectivePermissions, 'labor_cost');

  const rawCollectionsByContract = indexRawCollectionsByContract(scopedDataset.records);

  const visibleProjects = scopedDataset.projects.filter((p) =>
    isProjectAllowedByDataSource(p, effectivePermissions),
  );
  const visibleRecords = scopedDataset.records.filter((r) =>
    isRecordAllowedByDataSource(r, effectivePermissions),
  );

  if (visibleProjects.length === 0) {
    return [];
  }

  const highRiskContracts = new Set<string>();
  const latestRecordDateByContract = new Map<string, string>();
  const latestRecordDateByCounterparty = new Map<string, string>();
  for (const rec of visibleRecords) {
    if (rec.contractNo) {
      if (rec.riskKey === 'high' || rec.riskKey === 'watch') {
        highRiskContracts.add(rec.contractNo);
      }
      if (rec.date) {
        const prev = latestRecordDateByContract.get(rec.contractNo);
        if (!prev || rec.date > prev) {
          latestRecordDateByContract.set(rec.contractNo, rec.date);
        }
      }
    }
    const cp = rec.counterparty?.trim().toLowerCase();
    if (cp && rec.date && (rec.direction === 'inflow' || rec.direction === 'in_transit')) {
      const prev = latestRecordDateByCounterparty.get(cp);
      if (!prev || rec.date > prev) {
        latestRecordDateByCounterparty.set(cp, rec.date);
      }
    }
  }

  const deptLabelMap = new Map<string, { zh: string; en: string }>();
  for (const bu of NOVAPULSE_BUSINESS_UNITS) {
    deptLabelMap.set(bu.key, { zh: bu.labelZh, en: bu.labelEn });
  }
  deptLabelMap.set(NOVAPULSE_RD_SOURCE_ORG.key, {
    zh: NOVAPULSE_RD_SOURCE_ORG.labelZh,
    en: NOVAPULSE_RD_SOURCE_ORG.labelEn,
  });
  deptLabelMap.set(NOVAPULSE_PERIOD_EXPENSE_POOL.key, {
    zh: NOVAPULSE_PERIOD_EXPENSE_POOL.labelZh,
    en: NOVAPULSE_PERIOD_EXPENSE_POOL.labelEn,
  });
  for (const td of dataset.meta.taxonomy?.departments ?? []) {
    if (td.level === 2 || td.kind === 'l2_department') continue;
    if (td.key) {
      deptLabelMap.set(td.key, {
        zh: td.labelZh || td.canonicalLabelZh || td.key,
        en: td.labelEn || td.labelZh || td.key,
      });
    }
  }
  for (const d of dataset.departments) {
    if (d.departmentKey) {
      deptLabelMap.set(d.departmentKey, {
        zh: d.nameZh || d.departmentKey,
        en: d.nameEn || d.nameZh || d.departmentKey,
      });
    }
  }

  const resolveDeptLabels = (deptKey: DepartmentKey, fallbackName?: string) => {
    const meta = deptLabelMap.get(deptKey);
    const customLabel = getDepartmentLabel?.(deptKey);
    const zh =
      meta?.zh ||
      (customLabel && customLabel !== deptKey ? customLabel : '') ||
      fallbackName ||
      String(deptKey);
    const en =
      meta?.en ||
      (customLabel && customLabel !== deptKey ? customLabel : '') ||
      fallbackName ||
      String(deptKey);
    return { zh, en };
  };

  const accumByLower = new Map<string, ClientAccumulator>();

  for (const p of visibleProjects) {
    const clientName = p.client?.trim();
    if (!clientName) continue;
    const lowerKey = clientName.toLowerCase();

    let acc = accumByLower.get(lowerKey);
    if (!acc) {
      acc = {
        key: clientName,
        clientName,
        projects: [],
        contractNos: new Set<string>(),
        deptContractTotals: new Map(),
        l2ContractTotals: new Map(),
        amTotals: new Map(),
        orgNodeIds: new Set<string>(),
        regionKey: null,
        regionZh: null,
        regionEn: null,
        cityZh: null,
        cityEn: null,
        totalProjectCount: 0,
        activeProjectCount: 0,
        riskProjectCount: 0,
        contractTotalCny: 0,
        collectedCny: 0,
        inTransitCny: 0,
        anyProjectCollectionAllowed: false,
        allProjectsCollectionFullyAllowed: true,
        latestActivityDate: null,
      };
      accumByLower.set(lowerKey, acc);
    }

    acc.projects.push(p);
    acc.totalProjectCount += 1;
    if (p.contractNo) acc.contractNos.add(p.contractNo);
    acc.contractTotalCny = r2(acc.contractTotalCny + p.contractAmountCny);

    const projColl = resolveProjectAuthorizedCollections(
      p,
      rawCollectionsByContract,
      effectivePermissions,
    );
    if (projColl.status !== 'denied') {
      acc.anyProjectCollectionAllowed = true;
      acc.collectedCny = r2(acc.collectedCny + projColl.collectedCny);
      acc.inTransitCny = r2(acc.inTransitCny + projColl.inTransitCny);
    }
    if (projColl.status !== 'full') {
      acc.allProjectsCollectionFullyAllowed = false;
    }

    const statusMeta = getProjectStatusMeta(p.feishuStatusKey || p.statusLabelZh);
    if (!statusMeta.isCompleted) {
      acc.activeProjectCount += 1;
    }

    const collPct =
      projColl.status === 'full' && p.contractAmountCny > 0
        ? (projColl.collectedCny / p.contractAmountCny) * 100
        : null;
    const isRisk =
      highRiskContracts.has(p.contractNo) ||
      statusMeta.isAtRisk ||
      p.statusKey === 'on_hold' ||
      p.statusKey === 'terminated' ||
      (!spendRestricted && p.budgetBurnPct !== null && p.budgetBurnPct > 100) ||
      (!spendRestricted &&
        projColl.status === 'full' &&
        p.advanceGapCny > 0 &&
        collPct !== null &&
        collPct < 30);
    if (isRisk) {
      acc.riskProjectCount += 1;
    }

    if (p.departmentKey) {
      const prevDept = acc.deptContractTotals.get(p.departmentKey) ?? {
        contractCny: 0,
        projectCount: 0,
      };
      prevDept.contractCny = r2(prevDept.contractCny + p.contractAmountCny);
      prevDept.projectCount += 1;
      acc.deptContractTotals.set(p.departmentKey, prevDept);
      acc.orgNodeIds.add(p.departmentKey);

      const dLabels = resolveDeptLabels(p.departmentKey, p.departmentName);
      if (!isPlaceholderSubDept(p.salesSubDept, p.departmentKey, dLabels.zh, dLabels.en)) {
        const l2Name = p.salesSubDept.trim();
        const l2Id = `l2:${p.departmentKey}:${l2Name}`;
        acc.orgNodeIds.add(l2Id);
        const prevL2 = acc.l2ContractTotals.get(l2Id) ?? {
          deptKey: p.departmentKey,
          l2Name,
          contractCny: 0,
          projectCount: 0,
        };
        prevL2.contractCny = r2(prevL2.contractCny + p.contractAmountCny);
        prevL2.projectCount += 1;
        acc.l2ContractTotals.set(l2Id, prevL2);
      }
      if (p.orgUnitId?.trim()) acc.orgNodeIds.add(p.orgUnitId.trim());
      for (const nid of p.orgNodeIds ?? []) {
        if (nid?.trim()) acc.orgNodeIds.add(nid.trim());
      }
    }

    const amName = p.salesOwner?.trim();
    if (amName) {
      const amKey = amName.toLowerCase();
      const prevAm = acc.amTotals.get(amKey) ?? {
        name: amName,
        userId: p.salesOwnerUserId ?? null,
        contractCny: 0,
        projectCount: 0,
      };
      if (!prevAm.userId && p.salesOwnerUserId) prevAm.userId = p.salesOwnerUserId;
      prevAm.contractCny = r2(prevAm.contractCny + p.contractAmountCny);
      prevAm.projectCount += 1;
      acc.amTotals.set(amKey, prevAm);
    }

    if (!acc.regionKey) {
      const reg = resolveRegionSpec(p.regionKey ?? p.region);
      if (reg) {
        acc.regionKey = reg.key;
        acc.regionZh = reg.zh;
        acc.regionEn = reg.en;
      }
    }
    if (!acc.cityZh) {
      const city = resolveCitySpec(p.city);
      if (city) {
        acc.cityZh = city.zh;
        acc.cityEn = city.en;
      }
    }

    for (const candidateDate of [
      p.milestoneDate,
      p.acceptanceDate,
      p.kickoffDate,
      p.archiveDate,
      p.contractNo ? latestRecordDateByContract.get(p.contractNo) : undefined,
    ]) {
      if (candidateDate && (!acc.latestActivityDate || candidateDate > acc.latestActivityDate)) {
        acc.latestActivityDate = candidateDate;
      }
    }
  }

  const rows: ClientTableRow[] = [];

  for (const acc of accumByLower.values()) {
    const cpLatest = latestRecordDateByCounterparty.get(acc.clientName.toLowerCase());
    if (cpLatest && (!acc.latestActivityDate || cpLatest > acc.latestActivityDate)) {
      acc.latestActivityDate = cpLatest;
    }

    const sortedDepts = Array.from(acc.deptContractTotals.entries()).sort(
      (a, b) =>
        b[1].contractCny - a[1].contractCny ||
        b[1].projectCount - a[1].projectCount ||
        a[0].localeCompare(b[0]),
    );
    const primaryDeptKey: DepartmentKey =
      sortedDepts[0]?.[0] ??
      scopedDataset.departments[0]?.departmentKey ??
      dataset.departments[0]?.departmentKey ??
      'unknown';

    if (!variableScope.isWildcard && !variableScope.allowedL1Set.has(primaryDeptKey)) {
      const anyAllowed = sortedDepts.some(([dKey]) => variableScope.allowedL1Set.has(dKey));
      if (!anyAllowed) continue;
    }

    const primaryDeptLabels = resolveDeptLabels(primaryDeptKey);

    const matchingL2s = Array.from(acc.l2ContractTotals.values())
      .filter((entry) => entry.deptKey === primaryDeptKey)
      .sort(
        (a, b) =>
          b.contractCny - a.contractCny ||
          b.projectCount - a.projectCount ||
          a.l2Name.localeCompare(b.l2Name),
      );
    const primaryL2Name = matchingL2s[0]?.l2Name ?? null;
    const orgUnitId = primaryL2Name ? `l2:${primaryDeptKey}:${primaryL2Name}` : primaryDeptKey;
    const orgDisplayZh = primaryL2Name
      ? `${primaryDeptLabels.zh} / ${primaryL2Name}`
      : primaryDeptLabels.zh;
    const orgDisplayEn = primaryL2Name
      ? `${primaryDeptLabels.en} / ${primaryL2Name}`
      : primaryDeptLabels.en;
    const orgPathIds = primaryL2Name ? [primaryDeptKey, orgUnitId] : [primaryDeptKey];
    const orgNodeIds = Array.from(new Set([...orgPathIds, ...acc.orgNodeIds]));

    const sortedAms = Array.from(acc.amTotals.values()).sort(
      (a, b) =>
        b.contractCny - a.contractCny ||
        b.projectCount - a.projectCount ||
        a.name.localeCompare(b.name),
    );
    const primaryAm = sortedAms[0] ?? null;

    const collectionsHidden =
      collectionsDenied || (collectionsRestricted && !acc.anyProjectCollectionAllowed);
    const collectionsPartiallyHidden =
      !collectionsHidden && collectionsRestricted && !acc.allProjectsCollectionFullyAllowed;
    const collectedCny = collectionsHidden ? null : r2(acc.collectedCny);
    const inTransitCny = collectionsHidden ? null : r2(acc.inTransitCny);
    const arCny =
      collectionsHidden || collectionsPartiallyHidden || collectedCny === null
        ? null
        : r2(Math.max(0, acc.contractTotalCny - collectedCny));
    const collectionRatePct =
      collectionsHidden ||
      collectionsPartiallyHidden ||
      collectedCny === null ||
      acc.contractTotalCny <= 0
        ? null
        : Math.round((collectedCny / acc.contractTotalCny) * 1000) / 10;

    const riskStatus: ClientRiskStatus =
      acc.riskProjectCount > 0
        ? 'high'
        : (inTransitCny !== null && inTransitCny > 0) ||
            (collectionRatePct !== null && collectionRatePct < 50 && acc.contractTotalCny > 0)
          ? 'watch'
          : 'healthy';

    const inTransitStatus: ClientInTransitStatus =
      inTransitCny !== null && inTransitCny > 0 ? 'has_in_transit' : 'none';

    rows.push({
      key: acc.key,
      clientName: acc.clientName,
      departmentKey: primaryDeptKey,
      departmentKeys: sortedDepts.map(([dKey]) => dKey),
      departmentNameZh: primaryDeptLabels.zh,
      departmentNameEn: primaryDeptLabels.en,
      l2DeptName: primaryL2Name,
      orgUnitId,
      orgDisplayZh,
      orgDisplayEn,
      orgPathIds,
      orgNodeIds,
      regionKey: acc.regionKey,
      regionZh: acc.regionZh,
      regionEn: acc.regionEn,
      cityZh: acc.cityZh,
      cityEn: acc.cityEn,
      primaryAccountManager: primaryAm?.name ?? null,
      primaryAccountManagerUserId: primaryAm?.userId ?? null,
      accountManagers: sortedAms.map((am) => am.name),
      accountManagerEntries: sortedAms.map((am) => ({
        name: am.name,
        userId: am.userId,
      })),
      totalProjectCount: acc.totalProjectCount,
      activeProjectCount: acc.activeProjectCount,
      riskProjectCount: acc.riskProjectCount,
      contractTotalCny: r2(acc.contractTotalCny),
      collectionsHidden,
      collectedCny,
      arCny,
      inTransitCny,
      collectionRatePct,
      riskStatus,
      inTransitStatus,
      latestActivityDate: acc.latestActivityDate,
    });
  }

  return rows.sort(
    (a, b) =>
      b.contractTotalCny - a.contractTotalCny ||
      b.totalProjectCount - a.totalProjectCount ||
      a.clientName.localeCompare(b.clientName),
  );
}

export function buildClientsOrgTreeNodes(
  rows: readonly ClientTableRow[],
  dataset: BiDataset,
  locale: 'zh' | 'en',
  getDepartmentLabel: (key: DepartmentKey | 'all') => string,
  allowedL1Keys?: readonly DepartmentKey[],
): OrgHierarchyFieldNode[] {
  const baseNodes = buildNovaPulseOrgHierarchyNodes(
    dataset,
    locale,
    (deptKey) => getDepartmentLabel(deptKey),
    allowedL1Keys,
  );
  const byId = new Map<string, OrgHierarchyFieldNode>(baseNodes.map((n) => [n.id, n]));
  const result: OrgHierarchyFieldNode[] = [...baseNodes];
  const isZh = locale === 'zh';

  for (const row of rows) {
    if (!byId.has(row.departmentKey)) {
      const label = isZh ? row.departmentNameZh : row.departmentNameEn;
      const node: OrgHierarchyFieldNode = {
        id: row.departmentKey,
        label,
        labelZh: row.departmentNameZh,
        labelEn: row.departmentNameEn,
        parentId: null,
        level: 1,
        path: [row.departmentKey],
        aliases: Array.from(
          new Set([row.departmentKey, row.departmentNameZh, row.departmentNameEn].filter(Boolean)),
        ),
      };
      byId.set(node.id, node);
      result.push(node);
    }
    if (row.l2DeptName && !byId.has(row.orgUnitId)) {
      const parentLabel = isZh ? row.departmentNameZh : row.departmentNameEn;
      const node: OrgHierarchyFieldNode = {
        id: row.orgUnitId,
        label: row.l2DeptName,
        labelZh: row.l2DeptName,
        labelEn: row.l2DeptName,
        fullLabel: `${parentLabel} / ${row.l2DeptName}`,
        parentId: row.departmentKey,
        level: 2,
        path: [row.departmentKey, row.orgUnitId],
        aliases: Array.from(
          new Set([
            row.orgUnitId,
            `${row.departmentKey}::${row.l2DeptName}`,
            row.l2DeptName,
          ]),
        ),
      };
      byId.set(node.id, node);
      result.push(node);
    }
  }

  return result;
}
