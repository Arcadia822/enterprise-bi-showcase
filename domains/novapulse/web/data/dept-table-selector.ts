import type { EffectivePermissionsResponse } from '@local-bi/contracts';
import type { OrgHierarchyFieldNode } from '@local-bi/ui-kit/table-schema';
import { resolveCashflowItem } from '../../contracts/domain-taxonomy.ts';
import { NOVAPULSE_PERMISSION_ORG_NODES } from '../../contracts/permissions.ts';
import {
  isL2SubDeptAllowed,
  isProjectAllowedByDataSource,
  isRecordAllowedByDataSource,
  parseVariableScope,
  scopeDatasetByVariableScope,
} from '../lib/permissions-scope.ts';
import { getAllDepartmentDetailKeys, getDepartmentDetail } from './selectors.ts';
import type { BiDataset, CashflowRecord, DepartmentKey } from './types.ts';

export interface DepartmentTableRow {
  key: string;
  nameZh: string;
  nameEn: string;
  level: number;
  parentDeptKey: string | null;
  parentDeptNameZh: string | null;
  parentDeptNameEn: string | null;
  orgPathKeys: readonly string[];
  orgPathLabelsZh: readonly string[];
  orgPathLabelsEn: readonly string[];
  projectCount: number;
  headcount: number;
  contractTotalCny: number;
  budgetTotalCny: number;
  collectedCny: number;
  inTransitCny: number;
  spendCny: number;
  netCashflowCny: number;
  budgetBurnPct: number | null;
  collectionRatePct: number | null;
}

const r2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

function isOperatingCashflowCategory(cat: CashflowRecord['categoryKey']): boolean {
  try {
    return resolveCashflowItem(cat).includedInNetCashflow;
  } catch {
    return cat !== 'corp_reserved';
  }
}

function hasDataSourceRestriction(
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

function computeL1RecordTotals(
  records: readonly CashflowRecord[],
  l1Key: DepartmentKey,
  allowedMonths: ReadonlySet<string> | null,
): { inflowCny: number; inTransitCny: number; spendCny: number } {
  let inflowCny = 0;
  let inTransitCny = 0;
  let spendCny = 0;

  for (const r of records) {
    if (r.departmentKey !== l1Key) continue;
    if (r.isPeriodExpense) continue;
    if (allowedMonths && !allowedMonths.has(r.month)) continue;
    if (r.direction === 'inflow') {
      inflowCny = r2(inflowCny + r.amountCny);
    } else if (r.direction === 'in_transit') {
      inTransitCny = r2(inTransitCny + r.amountCny);
    } else if (r.direction === 'outflow' && isOperatingCashflowCategory(r.categoryKey)) {
      spendCny = r2(spendCny + r.amountCny);
    }
  }

  return { inflowCny, inTransitCny, spendCny };
}

const LEVEL_DEPT_KEY_RE = /^l([2-9]|\d{2,}):(.+)$/i;

function isDepartmentKeyInVariableScope(
  deptKey: string,
  eff: EffectivePermissionsResponse | null | undefined,
  isWildcard: boolean,
  allowedL1Set: ReadonlySet<string>,
): boolean {
  const match = LEVEL_DEPT_KEY_RE.exec(deptKey);
  if (match) {
    const remainder = match[2]!;
    const colonIdx = remainder.indexOf(':');
    if (colonIdx > 0) {
      const parentKey = remainder.slice(0, colonIdx).trim();
      const rawTail = remainder.slice(colonIdx + 1).trim();
      const subPath = rawTail
        .split(':')
        .map((s) => s.trim())
        .filter(Boolean)
        .join('::');
      return isL2SubDeptAllowed(subPath, parentKey, eff);
    }
    return isL2SubDeptAllowed(remainder.trim(), undefined, eff);
  }
  return isWildcard || allowedL1Set.has(deptKey);
}

export function buildDepartmentTableRows(
  dataset: BiDataset,
  effectivePermissions: EffectivePermissionsResponse | null | undefined,
  getDepartmentLabel?: (key: DepartmentKey | 'all') => string,
): DepartmentTableRow[] {
  const variableScope = parseVariableScope(effectivePermissions);
  const varScoped = scopeDatasetByVariableScope(dataset, effectivePermissions);

  const gatedProjects = varScoped.projects.filter((p) =>
    isProjectAllowedByDataSource(p, effectivePermissions),
  );
  const gatedRecords = varScoped.records.filter((r) =>
    isRecordAllowedByDataSource(r, effectivePermissions),
  );
  const gatedDataset: BiDataset = {
    ...varScoped,
    projects: gatedProjects,
    records: gatedRecords,
  };

  const candidateKeys = getAllDepartmentDetailKeys(varScoped).filter((deptKey) =>
    isDepartmentKeyInVariableScope(
      deptKey,
      effectivePermissions,
      variableScope.isWildcard,
      variableScope.allowedL1Set,
    ),
  );

  const collectionsRestricted = hasDataSourceRestriction(effectivePermissions, 'collections');
  const spendRestricted =
    hasDataSourceRestriction(effectivePermissions, 'expenses') ||
    hasDataSourceRestriction(effectivePermissions, 'labor_cost');
  const allowedMonths =
    gatedDataset.meta.availableMonths.length > 0
      ? new Set(gatedDataset.meta.availableMonths)
      : null;

  const seenCanonicalKeys = new Set<string>();
  const rows: DepartmentTableRow[] = [];

  for (const deptKey of candidateKeys) {
    const detail = getDepartmentDetail(deptKey, gatedDataset);
    if (!detail || seenCanonicalKeys.has(detail.key)) continue;
    seenCanonicalKeys.add(detail.key);

    const projectCount = detail.projects.length;
    const headcount = detail.kpis.memberCount;
    const contractTotalCny = r2(
      detail.projects.reduce((sum, p) => sum + p.contractAmountCny, 0),
    );
    const budgetTotalCny = r2(
      detail.projects.reduce((sum, p) => sum + p.budgetCny, 0),
    );

    let collectedCny = detail.kpis.inflowCny;
    let inTransitCny = detail.kpis.inTransitCny;
    let spendCny = detail.kpis.spendCny;

    if (detail.level === 1) {
      // L1 summary rows in ds.departments hold full-dept totals, so recompute from gated records
      // whenever Tab 2 L2 restrictions or Tab 3 data source restrictions apply.
      const l2ScopedOnL1 =
        variableScope.hasL2Restrictions &&
        !variableScope.explicitL1Set.has(detail.departmentKey) &&
        variableScope.allowedL2ByL1.has(detail.departmentKey);

      if (collectionsRestricted || spendRestricted || l2ScopedOnL1) {
        const recTotals = computeL1RecordTotals(
          gatedRecords,
          detail.departmentKey,
          allowedMonths,
        );
        if (collectionsRestricted || l2ScopedOnL1) {
          collectedCny = recTotals.inflowCny;
          inTransitCny = recTotals.inTransitCny;
        }
        if (spendRestricted || l2ScopedOnL1) {
          spendCny = recTotals.spendCny;
        }
      }
    }

    const netCashflowCny = r2(collectedCny - spendCny);
    const budgetBurnPct =
      budgetTotalCny > 0 ? r2((spendCny / budgetTotalCny) * 100) : null;
    const collectionRatePct =
      contractTotalCny > 0 ? r2((collectedCny / contractTotalCny) * 100) : null;

    let nameZh = detail.nameZh;
    let nameEn = detail.nameEn;
    let parentDeptKey: string | null = null;
    let parentDeptNameZh: string | null = null;
    let parentDeptNameEn: string | null = null;

    if (detail.level === 1) {
      const labelFromFn = getDepartmentLabel?.(detail.departmentKey);
      if (labelFromFn && labelFromFn !== detail.departmentKey) {
        if (nameZh === detail.key) nameZh = labelFromFn;
        if (nameEn === detail.key) nameEn = labelFromFn;
      }
    } else {
      parentDeptKey =
        detail.parentDept?.key ??
        (detail.departmentKey !== 'unassigned' ? detail.departmentKey : null);
      const parentFallback =
        parentDeptKey && getDepartmentLabel ? getDepartmentLabel(parentDeptKey) : null;
      parentDeptNameZh = detail.parentDept?.nameZh ?? parentFallback ?? null;
      parentDeptNameEn = detail.parentDept?.nameEn ?? parentFallback ?? null;
    }

    const orgPathKeys =
      detail.orgPathKeys && detail.orgPathKeys.length > 0
        ? [...detail.orgPathKeys]
        : detail.level >= 2 && parentDeptKey
          ? [parentDeptKey, detail.key]
          : [detail.key];
    const orgPathLabelsZh =
      detail.orgPathLabelsZh && detail.orgPathLabelsZh.length > 0
        ? [...detail.orgPathLabelsZh]
        : detail.level >= 2 && parentDeptNameZh
          ? [parentDeptNameZh, nameZh]
          : [nameZh];
    const orgPathLabelsEn =
      detail.orgPathLabelsEn && detail.orgPathLabelsEn.length > 0
        ? [...detail.orgPathLabelsEn]
        : detail.level >= 2 && parentDeptNameEn
          ? [parentDeptNameEn, nameEn]
          : [nameEn];

    rows.push({
      key: detail.key,
      nameZh,
      nameEn,
      level: detail.level,
      parentDeptKey,
      parentDeptNameZh,
      parentDeptNameEn,
      orgPathKeys,
      orgPathLabelsZh,
      orgPathLabelsEn,
      projectCount,
      headcount,
      contractTotalCny,
      budgetTotalCny,
      collectedCny,
      inTransitCny,
      spendCny,
      netCashflowCny,
      budgetBurnPct,
      collectionRatePct,
    });
  }

  return rows.sort(
    (a, b) =>
      a.level - b.level ||
      b.contractTotalCny - a.contractTotalCny ||
      b.spendCny - a.spendCny ||
      a.nameZh.localeCompare(b.nameZh),
  );
}

const CATALOG_ALIASES_BY_KEY = (() => {
  const map = new Map<string, readonly string[]>();
  for (const node of NOVAPULSE_PERMISSION_ORG_NODES) {
    const aliases = [
      node.key,
      node.canonicalId,
      node.label.zh,
      node.label.en,
      ...(node.fullLabel ? [node.fullLabel.zh, node.fullLabel.en] : []),
      ...(node.aliases ?? []),
    ];
    map.set(node.key.toLowerCase(), aliases);
    if (node.level === 2 && node.parentKey) {
      map.set(`l2:${node.parentKey}:${node.label.zh}`.toLowerCase(), aliases);
    }
  }
  return map;
})();

export function buildDepartmentOrgTreeNodes(
  rows: readonly DepartmentTableRow[],
  locale: 'zh' | 'en' = 'zh',
): OrgHierarchyFieldNode[] {
  const isZh = locale === 'zh';
  const rowKeySet = new Set(rows.map((r) => r.key));
  const childrenByParent = new Map<string, DepartmentTableRow[]>();
  const rootRows: DepartmentTableRow[] = [];

  for (const row of rows) {
    if (row.parentDeptKey && rowKeySet.has(row.parentDeptKey)) {
      const bucket = childrenByParent.get(row.parentDeptKey);
      if (bucket) bucket.push(row);
      else childrenByParent.set(row.parentDeptKey, [row]);
    } else {
      rootRows.push(row);
    }
  }

  const toNode = (row: DepartmentTableRow, parentId: string | null): OrgHierarchyFieldNode => {
    const label = isZh ? row.nameZh : row.nameEn;
    const pathLabels = isZh ? row.orgPathLabelsZh : row.orgPathLabelsEn;
    const fullLabel = pathLabels.length > 1 ? pathLabels.join(' / ') : label;
    const rootL1Key = row.orgPathKeys[0] ?? row.parentDeptKey ?? row.key;
    const subLabelsZh = row.orgPathLabelsZh.slice(1);
    const subLabelsEn = row.orgPathLabelsEn.slice(1);
    const compositeZh =
      row.level >= 2 && subLabelsZh.length > 0
        ? `${rootL1Key}::${subLabelsZh.join('::')}`
        : row.level >= 2 && row.parentDeptKey
          ? `${row.parentDeptKey}::${row.nameZh}`
          : '';
    const compositeEn =
      row.level >= 2 && subLabelsEn.length > 0
        ? `${rootL1Key}::${subLabelsEn.join('::')}`
        : row.level >= 2 && row.parentDeptKey
          ? `${row.parentDeptKey}::${row.nameEn}`
          : '';
    const levelToken =
      row.level >= 2 && subLabelsZh.length > 0
        ? `l${row.level}:${rootL1Key}:${subLabelsZh.join(':')}`
        : '';
    const catalogAliases =
      CATALOG_ALIASES_BY_KEY.get(row.key.toLowerCase()) ??
      (compositeZh ? CATALOG_ALIASES_BY_KEY.get(compositeZh.toLowerCase()) : undefined) ??
      [];
    const rawAliases = [
      row.key,
      ...(row.level === 1 ? [`dept_${row.key}`] : []),
      ...(compositeZh ? [compositeZh] : []),
      ...(compositeEn ? [compositeEn] : []),
      ...(levelToken ? [levelToken] : []),
      row.nameZh,
      row.nameEn,
      ...catalogAliases,
    ];
    const aliases = Array.from(new Set(rawAliases.map((a) => a.trim()).filter(Boolean)));
    return {
      id: row.key,
      label,
      labelZh: row.nameZh,
      labelEn: row.nameEn,
      fullLabel,
      parentId,
      level: row.level,
      path: row.orgPathKeys,
      aliases,
    };
  };

  const out: OrgHierarchyFieldNode[] = [];
  const visited = new Set<string>();
  const visit = (row: DepartmentTableRow, parentId: string | null) => {
    if (visited.has(row.key)) return;
    visited.add(row.key);
    out.push(toNode(row, parentId));
    for (const child of childrenByParent.get(row.key) ?? []) {
      visit(child, row.key);
    }
  };

  for (const root of rootRows) {
    visit(root, null);
  }
  return out;
}
