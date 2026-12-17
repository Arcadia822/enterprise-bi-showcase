import type { DetailDrilldownScope, EffectivePermissionsResponse } from '@local-bi/contracts';
import {
  inferTableSchema,
  type OrgFieldGroupMeta,
  type OrgHierarchyFieldNode,
  type TableColumnOverride,
  type TableColumnSchema,
  type TableDataset,
} from '@local-bi/ui-kit/table-schema';
import {
  NOVAPULSE_BUSINESS_UNITS,
  NOVAPULSE_CASHFLOW_ITEMS,
  NOVAPULSE_PERIOD_EXPENSE_POOL,
  NOVAPULSE_RD_SOURCE_ORG,
  formatTaxonomyEnumLabel,
  isSameDepartmentAsL1,
  type NovaPulseCanonicalWebCategoryKey,
  type NovaPulseLegacyWebCategoryKey,
} from '../../contracts/domain-taxonomy.ts';
import { NOVAPULSE_PERMISSION_ORG_NODES } from '../../contracts/permissions.ts';
import { buildFunnelSnapshot, type FunnelAnalysisSnapshot } from './funnel-selector.ts';
import { filterRecords, getProjectStatusMeta, resolveDepartmentScope, SPEND_CATEGORY_ORDER } from './selectors.ts';
import type {
  BiDataset,
  CashflowDirection,
  DatasetDateBounds,
  DepartmentKey,
  Locale,
  RoleId,
  SpendCategoryKey,
} from './types.ts';
import {
  clampDepartmentScope,
  getAllowedL1KeysFromScope,
  isBudgetReviewAllowedByDataSource,
  isL2SubDeptAllowed,
  isProjectAllowedByDataSource,
  isRecordAllowedByDataSource,
  parseVariableScope,
  type DepartmentOptionLike,
} from '../lib/permissions-scope.ts';
import { novapulseEntityRelation } from '../lib/entity-relations.ts';

export type ProjectPhaseOptionLike =
  | string
  | {
      readonly labelZh: string;
      readonly labelEn: string;
    };

export interface TableRowMaskers {
  readonly maskName?: (value: string | null | undefined) => string;
  readonly maskProject?: (value: string | null | undefined) => string;
  readonly maskContract?: (value: string | null | undefined) => string;
}

export interface BuildNovaPulseTableDatasetsParams {
  readonly dataset: BiDataset;
  readonly effectivePermissions?: EffectivePermissionsResponse | null;
  readonly allowedL1Keys?: readonly DepartmentKey[] | null;
  readonly departmentOptions?: readonly DepartmentOptionLike[];
  readonly departmentScope?: DepartmentKey | 'all';
  readonly role?: RoleId;
  readonly dateRange: { readonly startDate: string; readonly endDate: string };
  readonly datasetDateBounds?: DatasetDateBounds;
  readonly locale: Locale;
  readonly projectPhaseOptions?: readonly ProjectPhaseOptionLike[];
  readonly getDepartmentLabel?: (deptKey: DepartmentKey) => string;
  readonly getDepartmentMeta?: (deptKey: DepartmentKey) => { readonly nameZh: string; readonly nameEn: string };
  readonly formatMonth?: (ym: string) => string;
  readonly getCategoryLabel?: (key: SpendCategoryKey) => string;
  readonly directionsLabels?: Readonly<Record<CashflowDirection, string>>;
  readonly riskLabels?: Readonly<Record<'none' | 'watch' | 'high', string>>;
  readonly authz?: {
    readonly authzReady?: boolean;
    readonly isAuthenticated?: boolean;
    readonly detailScope?: DetailDrilldownScope;
    readonly canDrilldown?: boolean;
    readonly allowedDetailDeptKeys?: readonly DepartmentKey[];
    readonly allowPeriodExpenseDetail?: boolean;
  };
  readonly canOpenProjectDetail?: boolean;
  readonly canOpenDepartmentDetail?: boolean;
  readonly includeLifecycleDataset?: boolean;
  readonly extraTables?: readonly TableDataset[];
}

export interface BuildNovaPulseLifecycleDatasetParams {
  readonly dataset: BiDataset;
  readonly effectivePermissions?: EffectivePermissionsResponse | null;
  readonly allowedL1Keys?: readonly DepartmentKey[] | null;
  readonly departmentOptions?: readonly DepartmentOptionLike[];
  readonly departmentScope?: DepartmentKey | 'all';
  readonly dateRange?: { readonly startDate?: string; readonly endDate?: string };
  readonly locale: Locale;
  readonly getDepartmentLabel?: (deptKey: DepartmentKey) => string;
}

export interface NovaPulseLifecycleDatasetResult {
  readonly table: TableDataset;
  readonly stageAccessDeniedById: Record<string, boolean>;
  readonly snapshot: FunnelAnalysisSnapshot;
}

export interface NovaPulseTableRegistryResult {
  readonly tables: readonly TableDataset[];
  readonly tablesById: Readonly<Record<string, TableDataset>>;
  readonly lifecycleStageAccessDeniedById?: Record<string, boolean>;
  readonly lifecycleSnapshot?: FunnelAnalysisSnapshot;
}

const EN_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const CATEGORY_ORDER: SpendCategoryKey[] = Array.from(
  new Set<SpendCategoryKey>([
    ...SPEND_CATEGORY_ORDER,
    ...NOVAPULSE_CASHFLOW_ITEMS.map((item) => item.webCategoryKey),
    'severance',
    'procurement_03',
    'channel_outsource',
    'actual_collection',
    'planned_collection',
  ]),
);

const DIRECTION_ORDER: readonly CashflowDirection[] = ['inflow', 'outflow', 'in_transit'];

const LEGACY_CATEGORY_LABELS: Record<NovaPulseLegacyWebCategoryKey, { zh: string; en: string }> = {
  severance: { zh: '离职补偿金', en: 'Severance' },
  procurement_03: { zh: '服务外采03', en: 'Service Outsource 03' },
  channel_outsource: { zh: '外包工时', en: 'Outsource Hours' },
};

const r2 = (n: number): number => (Number.isFinite(n) ? Math.round((n + Number.EPSILON) * 100) / 100 : 0);

function monthToQuarter(ym: string): string {
  if (!ym || ym.length < 7) return ym || '-';
  const year = ym.slice(0, 4);
  const monthNum = Number(ym.slice(5, 7));
  if (Number.isNaN(monthNum) || monthNum < 1 || monthNum > 12) return year;
  return `${year} Q${Math.ceil(monthNum / 3)}`;
}

function getMonthEndIso(ym: string): string {
  if (!/^\d{4}-\d{2}$/.test(ym)) return '';
  const year = Number(ym.slice(0, 4));
  const month = Number(ym.slice(5, 7));
  const d = new Date(Date.UTC(year, month, 0));
  return `${String(d.getUTCFullYear()).padStart(4, '0')}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

function isFullMonthInBounds(
  ym: string,
  startDate: string,
  endDate: string,
  referenceDate: string,
): boolean {
  if (startDate > `${ym}-01`) return false;
  const refMonth = referenceDate ? referenceDate.slice(0, 7) : '';
  if (refMonth && ym === refMonth) {
    return !referenceDate || endDate >= referenceDate;
  }
  const monthEnd = getMonthEndIso(ym);
  return Boolean(monthEnd) && endDate >= monthEnd;
}

function normalizeIsoDay(raw: string | null | undefined): string {
  const trimmed = (raw ?? '').trim().replace(/\//g, '-');
  if (!trimmed) return '';
  return trimmed.length >= 10 ? trimmed.slice(0, 10) : trimmed;
}

function defaultFormatMonth(ym: string, locale: Locale): string {
  if (!ym || ym.length < 7) return ym;
  const y = ym.slice(0, 4);
  const m = Number(ym.slice(5, 7));
  if (Number.isNaN(m)) return ym;
  return locale === 'zh' ? `${y}年${m}月` : `${EN_MONTHS[m - 1] ?? m} ${y}`;
}

function defaultGetCategoryLabel(key: SpendCategoryKey, locale: Locale): string {
  if (key === 'labor') return locale === 'en' ? 'Labor Cost' : '用工成本';
  if (key in LEGACY_CATEGORY_LABELS) {
    return LEGACY_CATEGORY_LABELS[key as NovaPulseLegacyWebCategoryKey][locale];
  }
  const item = NOVAPULSE_CASHFLOW_ITEMS.find(
    (entry) => entry.webCategoryKey === (key as NovaPulseCanonicalWebCategoryKey),
  );
  if (item) return locale === 'en' ? item.labelEn : item.labelZh;
  return key;
}

function createDepartmentLabelResolver(
  dataset: BiDataset,
  locale: Locale,
  customGetLabel?: (deptKey: DepartmentKey) => string,
  customGetMeta?: (deptKey: DepartmentKey) => { readonly nameZh: string; readonly nameEn: string },
): (deptKey: DepartmentKey) => string {
  const fallbackMap = new Map<string, { zh: string; en: string }>();
  for (const bu of NOVAPULSE_BUSINESS_UNITS) {
    fallbackMap.set(bu.key, { zh: bu.labelZh, en: bu.labelEn });
  }
  fallbackMap.set(NOVAPULSE_RD_SOURCE_ORG.key, {
    zh: NOVAPULSE_RD_SOURCE_ORG.labelZh,
    en: NOVAPULSE_RD_SOURCE_ORG.labelEn,
  });
  fallbackMap.set(NOVAPULSE_PERIOD_EXPENSE_POOL.key, {
    zh: NOVAPULSE_PERIOD_EXPENSE_POOL.labelZh,
    en: NOVAPULSE_PERIOD_EXPENSE_POOL.labelEn,
  });
  for (const dept of dataset.meta.taxonomy?.departments ?? []) {
    if (
      (typeof dept.level === 'number' && dept.level >= 2) ||
      dept.kind === 'l2_department' ||
      dept.kind === 'l3_department'
    ) {
      continue;
    }
    if (dept.key) {
      fallbackMap.set(dept.key, {
        zh: dept.labelZh || dept.canonicalLabelZh || dept.key,
        en: dept.labelEn || dept.labelZh || dept.key,
      });
    }
  }
  for (const d of dataset.departments) {
    if (d.departmentKey) {
      fallbackMap.set(d.departmentKey, {
        zh: d.nameZh || d.departmentKey,
        en: d.nameEn || d.nameZh || d.departmentKey,
      });
    }
  }

  return (deptKey: DepartmentKey): string => {
    if (customGetLabel) {
      const label = customGetLabel(deptKey);
      if (label && label !== deptKey) return label;
    }
    if (customGetMeta) {
      const meta = customGetMeta(deptKey);
      const val = locale === 'zh' ? meta.nameZh : meta.nameEn;
      if (val) return val;
    }
    const entry = fallbackMap.get(deptKey);
    if (entry) return locale === 'zh' ? entry.zh : entry.en;
    return String(deptKey);
  };
}

function inferDatasetDateBounds(dataset: BiDataset, customBounds?: DatasetDateBounds): DatasetDateBounds {
  if (customBounds) return customBounds;
  const sortedDates = dataset.meta.availableDates.filter(Boolean).slice().sort();
  const sortedMonths = dataset.meta.availableMonths.filter(Boolean).slice().sort();
  const minDate = sortedDates[0] || (sortedMonths[0] ? `${sortedMonths[0]}-01` : '');
  const maxDate =
    dataset.meta.latestBusinessDay ||
    sortedDates[sortedDates.length - 1] ||
    (sortedMonths[sortedMonths.length - 1] ? getMonthEndIso(sortedMonths[sortedMonths.length - 1]!) : '');
  const referenceDate = dataset.meta.latestBusinessDay || dataset.meta.snapshotDate || maxDate;
  return { minDate, maxDate, referenceDate };
}

function resolveScopeParams(params: {
  dataset: BiDataset;
  effectivePermissions?: EffectivePermissionsResponse | null;
  allowedL1Keys?: readonly DepartmentKey[] | null;
  departmentOptions?: readonly DepartmentOptionLike[];
  departmentScope?: DepartmentKey | 'all';
  role?: RoleId;
  getDeptLabel: (deptKey: DepartmentKey) => string;
}) {
  const {
    dataset,
    effectivePermissions,
    allowedL1Keys,
    departmentOptions,
    departmentScope = 'all',
    role = 'ops_admin',
    getDeptLabel,
  } = params;

  const demoOptions: DepartmentOptionLike[] =
    departmentOptions && departmentOptions.length > 0
      ? [...departmentOptions]
      : [
          { value: 'all', label: 'All' },
          ...dataset.departments
            .filter((d) => d.departmentKey !== NOVAPULSE_PERIOD_EXPENSE_POOL.key)
            .map((d) => ({ value: d.departmentKey, label: getDeptLabel(d.departmentKey) })),
        ];

  const resolvedAllowedL1Keys: DepartmentKey[] =
    allowedL1Keys !== undefined && allowedL1Keys !== null
      ? [...allowedL1Keys]
      : getAllowedL1KeysFromScope(demoOptions, effectivePermissions);

  const effectiveDept: DepartmentKey | 'all' =
    departmentOptions && departmentOptions.length > 0
      ? clampDepartmentScope(departmentScope, departmentOptions, effectivePermissions)
      : (() => {
          const scope = parseVariableScope(effectivePermissions);
          const keys =
            resolvedAllowedL1Keys.length > 0 ? resolvedAllowedL1Keys : [...scope.allowedL1Keys];
          if (!scope.allowUnfilteredAll) {
            if (departmentScope !== 'all' && keys.includes(departmentScope)) {
              return departmentScope;
            }
            return keys[0] ?? 'all';
          }
          if (departmentScope === 'all') return 'all';
          if (keys.length === 0 || keys.includes(departmentScope)) return departmentScope;
          return keys.length === 1 ? keys[0]! : 'all';
        })();

  const allowedDepts = resolveDepartmentScope(role, effectiveDept, dataset, resolvedAllowedL1Keys);
  return { resolvedAllowedL1Keys, effectiveDept, allowedDepts };
}

function buildOrderedMonthAndQuarterLists(
  monthKeys: ReadonlySet<string>,
  hasUnassigned: boolean,
  unassignedLabel: string,
  formatMonthFn: (ym: string) => string,
): { monthOrder: string[]; quarterOrder: string[] } {
  const orderedMonths = Array.from(monthKeys).filter(Boolean).sort((a, b) => a.localeCompare(b));
  const monthOrder = [
    ...orderedMonths.map((m) => formatMonthFn(m)),
    ...(hasUnassigned ? [unassignedLabel] : []),
  ];
  const quarterOrder = [
    ...Array.from(new Set(orderedMonths.map(monthToQuarter))),
    ...(hasUnassigned ? [unassignedLabel] : []),
  ];
  return { monthOrder, quarterOrder };
}

function buildDeptValueOrder(
  allowedDepts: readonly DepartmentKey[],
  presentLabels: ReadonlySet<string>,
  getDeptLabel: (deptKey: DepartmentKey) => string,
): string[] {
  const ordered = allowedDepts.map((d) => getDeptLabel(d));
  const extra = [...presentLabels].filter((label) => !ordered.includes(label));
  return [...ordered, ...extra].filter(
    (value, idx, arr) => presentLabels.has(value) && arr.indexOf(value) === idx,
  );
}

function isUnassignedContractPlaceholder(raw: string): boolean {
  const trimmed = raw.trim();
  return trimmed === '' || trimmed === '—' || trimmed === '无合同编号' || trimmed === 'None';
}

function isPlaceholderSubDept(raw: string | null | undefined): boolean {
  const trimmed = (raw ?? '').trim();
  return (
    !trimmed ||
    trimmed === '—' ||
    trimmed === '未标注' ||
    trimmed === '未分配' ||
    trimmed === 'Unassigned' ||
    trimmed === 'None'
  );
}

export function buildNovaPulseOrgHierarchyNodes(
  dataset: BiDataset,
  locale: Locale,
  getDeptLabel: (deptKey: DepartmentKey) => string,
  allowedDepts?: readonly DepartmentKey[],
): OrgHierarchyFieldNode[] {
  const isZh = locale === 'zh';
  const allowedSet =
    allowedDepts && allowedDepts.length > 0 ? new Set<string>(allowedDepts) : null;

  const catalogByKey = new Map<string, (typeof NOVAPULSE_PERMISSION_ORG_NODES)[number]>();
  for (const node of NOVAPULSE_PERMISSION_ORG_NODES) {
    catalogByKey.set(node.key.toLowerCase(), node);
    if (node.level === 2 && node.parentKey) {
      catalogByKey.set(`l2:${node.parentKey}:${node.label.zh}`.toLowerCase(), node);
    }
  }

  const l1Order: string[] = [];
  const l1Info = new Map<string, { labelZh: string; labelEn: string }>();
  const registerL1 = (key: string, nameZh?: string, nameEn?: string) => {
    const trimmed = key.trim();
    if (!trimmed) return;
    if (allowedSet && !allowedSet.has(trimmed)) return;
    if (!l1Info.has(trimmed)) {
      const cat = catalogByKey.get(trimmed.toLowerCase());
      const resolvedLabel = getDeptLabel(trimmed);
      l1Order.push(trimmed);
      l1Info.set(trimmed, {
        labelZh: nameZh?.trim() || cat?.label.zh || resolvedLabel || trimmed,
        labelEn: nameEn?.trim() || cat?.label.en || resolvedLabel || trimmed,
      });
    }
  };

  for (const d of dataset.departments) {
    registerL1(d.departmentKey, d.nameZh, d.nameEn);
  }
  for (const k of allowedDepts ?? []) {
    registerL1(k);
  }

  interface DynamicSubOrgEntry {
    id: string;
    parentId: string;
    rootL1Key: string;
    level: number;
    labelZh: string;
    labelEn: string;
    pathIds: string[];
    pathLabelsZh: string[];
    pathLabelsEn: string[];
    subSegs: string[];
  }

  const subOrgById = new Map<string, DynamicSubOrgEntry>();
  const childIdsByParent = new Map<string, string[]>();

  const registerSubOrgPath = (
    parentKey: string,
    rawSegments: readonly (string | null | undefined)[],
    leafLabelEn?: string,
  ) => {
    const pKey = parentKey.trim();
    if (!pKey || !l1Info.has(pKey)) return;
    const parentInfo = l1Info.get(pKey)!;
    const cleanedSegs: string[] = [];
    for (const raw of rawSegments) {
      if (isPlaceholderSubDept(raw)) continue;
      const seg = raw!.trim();
      const segLower = seg.toLowerCase();
      if (
        cleanedSegs.length === 0 &&
        (segLower === pKey.toLowerCase() ||
          segLower === parentInfo.labelZh.toLowerCase() ||
          segLower === parentInfo.labelEn.toLowerCase() ||
          isSameDepartmentAsL1(seg, pKey))
      ) {
        continue;
      }
      if (
        cleanedSegs.length > 0 &&
        cleanedSegs[cleanedSegs.length - 1]!.toLowerCase() === segLower
      ) {
        continue;
      }
      cleanedSegs.push(seg);
    }
    if (cleanedSegs.length === 0) return;

    let currentParentId = pKey;
    const pathIds: string[] = [pKey];
    const pathLabelsZh: string[] = [parentInfo.labelZh];
    const pathLabelsEn: string[] = [parentInfo.labelEn];

    for (let idx = 0; idx < cleanedSegs.length; idx += 1) {
      const prefixSegs = cleanedSegs.slice(0, idx + 1);
      const level = idx + 2;
      const segZh = cleanedSegs[idx]!;
      const id = `l${level}:${pKey}:${prefixSegs.join(':')}`;
      const isLeaf = idx === cleanedSegs.length - 1;
      const cat =
        catalogByKey.get(id.toLowerCase()) ??
        catalogByKey.get(`${pKey}::${prefixSegs.join('::')}`.toLowerCase());
      const resolvedLabelZh = cat?.label.zh ?? segZh;
      const resolvedLabelEn = (isLeaf && leafLabelEn?.trim()) || cat?.label.en || segZh;

      pathIds.push(id);
      pathLabelsZh.push(resolvedLabelZh);
      pathLabelsEn.push(resolvedLabelEn);

      if (!subOrgById.has(id)) {
        subOrgById.set(id, {
          id,
          parentId: currentParentId,
          rootL1Key: pKey,
          level,
          labelZh: resolvedLabelZh,
          labelEn: resolvedLabelEn,
          pathIds: [...pathIds],
          pathLabelsZh: [...pathLabelsZh],
          pathLabelsEn: [...pathLabelsEn],
          subSegs: [...prefixSegs],
        });
        const siblings = childIdsByParent.get(currentParentId);
        if (siblings) siblings.push(id);
        else childIdsByParent.set(currentParentId, [id]);
      }
      currentParentId = id;
    }
  };

  const extractSubSegsFromEntity = (params: {
    orgPath?: string | null;
    l2Name?: string | null;
    l3Name?: string | null;
    fallbackSub?: string | null;
  }): string[] => {
    const rawPath = (params.orgPath ?? '').trim();
    if (rawPath.includes('/')) {
      const parts = rawPath
        .split('/')
        .map((s) => s.trim())
        .filter(Boolean);
      if (parts.length >= 2) {
        return parts.slice(1);
      }
      return [];
    }
    const explicit = [params.l2Name, params.l3Name].filter(
      (s): s is string => typeof s === 'string' && !isPlaceholderSubDept(s),
    );
    if (explicit.length > 0) return explicit;
    const rawFallback = (params.fallbackSub ?? '').trim();
    if (isPlaceholderSubDept(rawFallback)) return [];
    if (rawFallback.includes('::')) return rawFallback.split('::');
    if (rawFallback.includes('/')) return rawFallback.split('/');
    return [rawFallback];
  };

  for (const p of dataset.projects) {
    registerSubOrgPath(
      p.departmentKey,
      extractSubSegsFromEntity({
        orgPath: p.orgPath,
        l2Name: p.l2DeptName,
        l3Name: p.l3DeptName,
        fallbackSub: p.salesSubDept,
      }),
    );
  }
  for (const r of dataset.records) {
    registerSubOrgPath(
      r.departmentKey,
      extractSubSegsFromEntity({
        orgPath: r.orgPath,
        l2Name: r.ownerL2DeptName || r.l2DeptName,
        l3Name: r.l3DeptName,
      }),
    );
  }
  for (const row of dataset.dailyCashflowSummary ?? []) {
    registerSubOrgPath(
      row.departmentKey,
      extractSubSegsFromEntity({
        orgPath: row.orgPath,
        l2Name: row.l2DeptName,
        l3Name: row.l3DeptName,
      }),
    );
  }
  for (const am of dataset.accountManagers) {
    registerSubOrgPath(
      am.departmentKey,
      extractSubSegsFromEntity({
        orgPath: am.orgPath,
        l2Name: am.l2DeptName,
        l3Name: am.l3DeptName,
        fallbackSub: am.subDepartment,
      }),
    );
  }
  const taxDepts = dataset.meta.taxonomy?.departments ?? [];
  const taxDeptByKey = new Map<string, (typeof taxDepts)[number]>();
  for (const td of taxDepts) {
    if (td.key) taxDeptByKey.set(td.key, td);
    if (td.canonicalId) taxDeptByKey.set(td.canonicalId, td);
  }
  for (const td of taxDepts) {
    const isSub =
      (typeof td.level === 'number' && td.level >= 2) ||
      td.kind === 'l2_department' ||
      td.kind === 'l3_department';
    if (!isSub) continue;
    const chain: string[] = [];
    const visited = new Set<string>();
    let cur: (typeof taxDepts)[number] | undefined = td;
    let rootKey: string | null = null;
    while (cur && !visited.has(cur.key)) {
      visited.add(cur.key);
      const curIsSub =
        (typeof cur.level === 'number' && cur.level >= 2) ||
        cur.kind === 'l2_department' ||
        cur.kind === 'l3_department';
      if (!curIsSub) {
        rootKey = cur.key;
        break;
      }
      const lbl = (cur.labelZh || cur.canonicalLabelZh || cur.key || '').trim();
      if (lbl) chain.unshift(lbl);
      const nextParentKey = cur.parentDeptKey ?? cur.parentDeptId ?? '';
      if (!nextParentKey) break;
      if (l1Info.has(nextParentKey)) {
        rootKey = nextParentKey;
        break;
      }
      cur = taxDeptByKey.get(nextParentKey);
    }
    if (!rootKey) {
      const l1Cand = td.l1DeptId ? taxDeptByKey.get(td.l1DeptId)?.key : undefined;
      rootKey = l1Cand ?? (td.parentDeptKey && l1Info.has(td.parentDeptKey) ? td.parentDeptKey : null);
    }
    if (rootKey && chain.length > 0) {
      registerSubOrgPath(rootKey, chain, td.labelEn);
    }
  }

  const nodes: OrgHierarchyFieldNode[] = [];
  const emitSubOrgSubtree = (parentId: string) => {
    const childIds = childIdsByParent.get(parentId) ?? [];
    for (const cid of childIds) {
      const child = subOrgById.get(cid);
      if (!child) continue;
      const catNode =
        catalogByKey.get(child.id.toLowerCase()) ??
        catalogByKey.get(`${child.rootL1Key}::${child.subSegs.join('::')}`.toLowerCase());
      const childLabel = isZh ? child.labelZh : child.labelEn;
      const fullPathLabels = isZh ? child.pathLabelsZh : child.pathLabelsEn;
      const compositeZh = `${child.rootL1Key}::${child.subSegs.join('::')}`;
      const compositeEn = `${child.rootL1Key}::${child.pathLabelsEn.slice(1).join('::')}`;
      const childAliases = Array.from(
        new Set(
          [
            child.id,
            compositeZh,
            compositeEn,
            ...(child.level === 2 ? [child.labelZh, child.labelEn] : []),
            ...(catNode?.aliases ?? []),
          ]
            .map((v) => v.trim())
            .filter(Boolean),
        ),
      );
      nodes.push({
        id: child.id,
        label: childLabel,
        labelZh: child.labelZh,
        labelEn: child.labelEn,
        fullLabel: fullPathLabels.join(' / '),
        parentId: child.parentId,
        level: child.level,
        path: child.pathIds,
        aliases: childAliases,
      });
      emitSubOrgSubtree(child.id);
    }
  };

  for (const l1Key of l1Order) {
    const info = l1Info.get(l1Key)!;
    const catL1 = catalogByKey.get(l1Key.toLowerCase());
    const label = isZh ? info.labelZh : info.labelEn;
    const aliases = Array.from(
      new Set(
        [
          l1Key,
          `dept_${l1Key}`,
          info.labelZh,
          info.labelEn,
          ...(catL1?.aliases ?? []),
        ]
          .map((v) => v.trim())
          .filter(Boolean),
      ),
    );
    nodes.push({
      id: l1Key,
      label,
      labelZh: info.labelZh,
      labelEn: info.labelEn,
      parentId: null,
      level: 1,
      path: [l1Key],
      aliases,
    });

    emitSubOrgSubtree(l1Key);
  }

  return nodes;
}

function buildOrgFieldGroup(
  nodes: readonly OrgHierarchyFieldNode[],
  subNodeField?: string,
): OrgFieldGroupMeta {
  return {
    nodeIdField: 'departmentKey',
    labelField: 'department',
    ...(subNodeField ? { subNodeField } : {}),
    backingFields: subNodeField
      ? ['department', 'departmentKey', subNodeField]
      : ['department', 'departmentKey'],
    nodes,
  };
}

export function maskTableRowsForDisplay(
  rows: readonly Record<string, unknown>[],
  schema: readonly TableColumnSchema[],
  maskers: TableRowMaskers,
): Record<string, unknown>[] {
  const sensitiveCols = schema.filter(
    (col) => col.sensitive === 'name' || col.sensitive === 'project' || col.sensitive === 'contract',
  );
  if (sensitiveCols.length === 0) return [...rows];

  return rows.map((row) => {
    const next: Record<string, unknown> = { ...row };
    for (const col of sensitiveCols) {
      const raw = row[col.id];
      if (typeof raw !== 'string' || !raw) continue;
      if (col.sensitive === 'name' && maskers.maskName) {
        next[col.id] = maskers.maskName(raw);
      } else if (col.sensitive === 'project' && maskers.maskProject) {
        next[col.id] = maskers.maskProject(raw);
      } else if (col.sensitive === 'contract' && maskers.maskContract) {
        next[col.id] = isUnassignedContractPlaceholder(raw) ? raw : maskers.maskContract(raw);
      }
    }
    return next;
  });
}

export function buildNovaPulseLifecycleDataset(
  params: BuildNovaPulseLifecycleDatasetParams,
): NovaPulseLifecycleDatasetResult {
  const {
    dataset,
    effectivePermissions,
    allowedL1Keys,
    departmentOptions,
    departmentScope = 'all',
    dateRange,
    locale,
    getDepartmentLabel,
  } = params;
  const isZh = locale === 'zh';
  const getDeptLabel = createDepartmentLabelResolver(dataset, locale, getDepartmentLabel);

  const { resolvedAllowedL1Keys, effectiveDept } = resolveScopeParams({
    dataset,
    effectivePermissions,
    allowedL1Keys,
    departmentOptions,
    departmentScope,
    getDeptLabel,
  });

  const snapshot = buildFunnelSnapshot({
    dataset,
    effectivePermissions,
    departmentKey: effectiveDept,
    startDate: dateRange?.startDate || undefined,
    endDate: dateRange?.endDate || undefined,
    allowedL1Keys: resolvedAllowedL1Keys.length > 0 ? resolvedAllowedL1Keys : undefined,
  });

  const stageAccessDeniedById: Record<string, boolean> = {};
  const rows: Record<string, unknown>[] = [];
  const stageOrder: string[] = [];

  for (const stage of snapshot.stages) {
    stageAccessDeniedById[stage.id] = stage.dataSourceDenied;
    stageOrder.push(stage.id);
    if (stage.dataSourceDenied) continue;
    for (const item of stage.items) {
      const resolvedDeptLabel = getDeptLabel(item.departmentKey);
      const deptDisplay =
        resolvedDeptLabel && resolvedDeptLabel !== item.departmentKey
          ? resolvedDeptLabel
          : isZh
            ? item.departmentNameZh || item.departmentKey
            : item.departmentNameEn || item.departmentNameZh || item.departmentKey;

      rows.push({
        id: item.id,
        stageId: item.stageId,
        entityKind: item.entityKind,
        contractNo: item.contractNo,
        title: item.title,
        client: item.client,
        department: deptDisplay,
        departmentKey: item.departmentKey,
        salesSubDept: item.salesSubDept,
        statusLabel: isZh ? item.statusLabelZh : item.statusLabelEn,
        statusTone: item.statusTone,
        amountCny: item.amountCny,
        secondaryAmountCny: item.secondaryAmountCny ?? 0,
        secondaryLabel: (isZh ? item.secondaryLabelZh : item.secondaryLabelEn) ?? '',
        eventDate: item.eventDate ?? '',
        owner: item.owner,
        pm: item.pm,
        recordCount: item.recordCount,
        _canOpenProjectDetail: item.canOpenProjectDetail,
        _canOpenDepartmentDetail: item.canOpenDepartmentDetail,
      });
    }
  }

  const deptOrder = snapshot.departmentComparison.map((row) => {
    const resolved = getDeptLabel(row.departmentKey);
    if (resolved && resolved !== row.departmentKey) return resolved;
    return isZh ? row.nameZh || row.departmentKey : row.nameEn || row.nameZh || row.departmentKey;
  });

  const lifecycleOrgNodes = buildNovaPulseOrgHierarchyNodes(
    dataset,
    locale,
    getDeptLabel,
    resolvedAllowedL1Keys.length > 0 ? resolvedAllowedL1Keys : undefined,
  );

  const overrides: Record<string, TableColumnOverride> = {
    id: {
      labelZh: '记录主键',
      labelEn: 'Record ID',
      isEntityKey: true,
      hiddenInDrilldown: true,
    },
    stageId: {
      labelZh: '漏斗阶段',
      labelEn: 'Lifecycle Stage',
      valueOrder: stageOrder,
      hiddenInDrilldown: true,
    },
    entityKind: {
      labelZh: '实体类型',
      labelEn: 'Entity Kind',
      hiddenInDrilldown: true,
    },
    contractNo: {
      labelZh: '合同编号',
      labelEn: 'Contract No.',
      sensitive: 'contract',
      entityRelation: novapulseEntityRelation('project', {
        keyField: 'contractNo',
        displayField: 'contractNo',
        availabilityField: '_canOpenProjectDetail',
      }),
      entityLinkKind: 'project',
      entityLinkKeyField: 'contractNo',
      isDimension: true,
      isEntityKey: true,
      isMeasure: true,
    },
    title: {
      labelZh: '项目 / 事项名称',
      labelEn: 'Project / Item',
      sensitive: 'project',
      entityRelation: novapulseEntityRelation('project', {
        keyField: 'contractNo',
        displayField: 'title',
        availabilityField: '_canOpenProjectDetail',
      }),
      entityLinkKind: 'project',
      entityLinkKeyField: 'contractNo',
    },
    client: {
      labelZh: '客户名称',
      labelEn: 'Client',
      sensitive: 'project',
      entityRelation: novapulseEntityRelation('client', {
        keyField: 'client',
        displayField: 'client',
      }),
    },
    department: {
      labelZh: '组织',
      labelEn: 'Organization',
      type: 'org_hierarchy',
      valueOrder: deptOrder,
      entityRelation: novapulseEntityRelation('department', {
        keyField: 'departmentKey',
        displayField: 'department',
        availabilityField: '_canOpenDepartmentDetail',
      }),
      entityLinkKind: 'department',
      entityLinkKeyField: 'departmentKey',
      orgFieldGroup: buildOrgFieldGroup(lifecycleOrgNodes, 'salesSubDept'),
    },
    departmentKey: {
      labelZh: '组织编码',
      labelEn: 'Org Key',
      isDimension: false,
      hiddenInDrilldown: true,
    },
    salesSubDept: {
      labelZh: '子组织',
      labelEn: 'Sub-Org',
      isDimension: false,
      hiddenInDrilldown: true,
    },
    statusLabel: {
      labelZh: '当前状态',
      labelEn: 'Status',
    },
    statusTone: {
      labelZh: '状态色调',
      labelEn: 'Status Tone',
      hiddenInDrilldown: true,
    },
    amountCny: {
      labelZh: '金额',
      labelEn: 'Amount',
      format: 'currency',
      sensitive: 'money',
    },
    secondaryAmountCny: {
      labelZh: '辅助金额',
      labelEn: 'Secondary Amount',
      format: 'currency',
      sensitive: 'money',
      hiddenInDrilldown: true,
    },
    secondaryLabel: {
      labelZh: '辅助金额口径',
      labelEn: 'Secondary Label',
      hiddenInDrilldown: true,
    },
    eventDate: {
      labelZh: '关键日期',
      labelEn: 'Key Date',
      type: 'date',
      format: 'date',
      isDateField: true,
    },
    owner: {
      labelZh: '负责人',
      labelEn: 'Owner',
      sensitive: 'name',
      entityRelation: novapulseEntityRelation('person', {
        keyField: 'owner',
        displayField: 'owner',
      }),
    },
    pm: {
      labelZh: '交付经理',
      labelEn: 'Delivery PM',
      sensitive: 'name',
      entityRelation: novapulseEntityRelation('person', {
        keyField: 'pm',
        displayField: 'pm',
      }),
      hiddenInDrilldown: true,
    },
    recordCount: {
      labelZh: '记录笔数',
      labelEn: 'Records',
      format: 'number',
      hiddenInDrilldown: true,
    },
  };

  const schema = inferTableSchema(rows, overrides, locale);
  const table: TableDataset = {
    id: 'novapulse_lifecycle',
    label: isZh ? '全链路经营生命周期' : 'Business Lifecycle',
    labelZh: '全链路经营生命周期',
    labelEn: 'Business Lifecycle',
    title: isZh ? '全链路经营转化漏斗' : 'Business Lifecycle Funnel',
    titleZh: '全链路经营转化漏斗',
    titleEn: 'Business Lifecycle Funnel',
    rows,
    schema,
    defaultDateField: 'eventDate',
    defaultEntityKey: 'id',
    defaultValueField: 'amountCny',
    stageAccessDeniedById,
  };

  return { table, stageAccessDeniedById, snapshot };
}

export function buildNovaPulseTableRegistry(
  params: BuildNovaPulseTableDatasetsParams,
): NovaPulseTableRegistryResult {
  const {
    dataset,
    effectivePermissions,
    allowedL1Keys,
    departmentOptions,
    departmentScope = 'all',
    role = 'ops_admin',
    dateRange,
    datasetDateBounds: customDateBounds,
    locale,
    projectPhaseOptions = [],
    getDepartmentLabel,
    getDepartmentMeta,
    formatMonth: customFormatMonth,
    getCategoryLabel: customGetCategoryLabel,
    directionsLabels,
    riskLabels,
    authz,
    includeLifecycleDataset = false,
    extraTables = [],
  } = params;

  const isZh = locale === 'zh';
  const txt = (zh: string, en: string) => (isZh ? zh : en);
  const formatMonthFn = customFormatMonth ?? ((ym: string) => defaultFormatMonth(ym, locale));
  const getCategoryLabelFn =
    customGetCategoryLabel ?? ((key: SpendCategoryKey) => defaultGetCategoryLabel(key, locale));
  const getDeptLabel = createDepartmentLabelResolver(
    dataset,
    locale,
    getDepartmentLabel,
    getDepartmentMeta,
  );

  const dirLabels: Record<CashflowDirection, string> = {
    inflow: directionsLabels?.inflow ?? txt('回款流入', 'Cash Inflow'),
    outflow: directionsLabels?.outflow ?? txt('支出占用', 'Spend Occupancy'),
    in_transit: directionsLabels?.in_transit ?? txt('在途储备', 'In-Transit AR'),
  };
  const rskLabels: Record<'none' | 'watch' | 'high', string> = {
    none: riskLabels?.none ?? txt('无风险', 'No Risk'),
    watch: riskLabels?.watch ?? txt('关注', 'Watch'),
    high: riskLabels?.high ?? txt('高风险', 'High Risk'),
  };

  const { resolvedAllowedL1Keys, effectiveDept, allowedDepts } = resolveScopeParams({
    dataset,
    effectivePermissions,
    allowedL1Keys,
    departmentOptions,
    departmentScope,
    role,
    getDeptLabel,
  });

  const allowedSet = new Set(allowedDepts);
  const allowedL1Set =
    resolvedAllowedL1Keys.length > 0 ? new Set<DepartmentKey>(resolvedAllowedL1Keys) : null;
  const authorizedProjectContracts = new Set<string>();
  for (const p of dataset.projects) {
    const cn = (p.contractNo ?? '').trim();
    if (!cn) continue;
    if (allowedL1Set && !allowedL1Set.has(p.departmentKey)) continue;
    if (
      !isL2SubDeptAllowed(p.salesSubDept, p.departmentKey, effectivePermissions, {
        allowL1AttributedFallback: true,
      })
    ) {
      continue;
    }
    if (!isProjectAllowedByDataSource(p, effectivePermissions)) continue;
    authorizedProjectContracts.add(cn);
  }
  const datasetDateBounds = inferDatasetDateBounds(dataset, customDateBounds);
  const activeStartDate = dateRange.startDate || '';
  const activeEndDate = dateRange.endDate || '';
  const hasDayBounds = Boolean(activeStartDate && activeEndDate);
  const startMonthBound = activeStartDate ? activeStartDate.slice(0, 7) : '';
  const endMonthBound = activeEndDate ? activeEndDate.slice(0, 7) : '';

  const effectiveAuthzReady = authz?.authzReady ?? Boolean(effectivePermissions);
  const isAuthenticated = authz?.isAuthenticated ?? Boolean(effectivePermissions);
  const detailScope: DetailDrilldownScope = authz?.detailScope ?? 'all';
  const canDrilldown = authz?.canDrilldown ?? true;
  const isAuthzPending = isAuthenticated && !effectiveAuthzReady;
  const isCashflowDenied =
    isAuthzPending || (effectiveAuthzReady && (detailScope === 'denied' || !canDrilldown));
  const cashflowAllowedSet = new Set(authz?.allowedDetailDeptKeys ?? []);
  const allowPeriodExpenseDetail =
    authz?.allowPeriodExpenseDetail ??
    (() => {
      if (!effectivePermissions || effectivePermissions.isAdmin || effectivePermissions.isGuest) {
        return true;
      }
      const perm = effectivePermissions.dataSources?.period_expenses;
      if (!perm) return true;
      return perm.allowed && perm.mode !== 'denied';
    })();

  const availableMonths = (() => {
    const base =
      dataset.meta.availableMonths.length > 0
        ? [...dataset.meta.availableMonths]
        : Array.from(
            new Set<string>([
              ...dataset.departments.flatMap((d) => d.monthly.map((m) => m.month)),
              ...dataset.records.map((r) => r.month),
            ]),
          );
    return base
      .filter((m) => Boolean(m) && (!hasDayBounds || (m >= startMonthBound && m <= endMonthBound)))
      .sort((a, b) => a.localeCompare(b));
  })();

  const sharedOrgHierarchyNodes = buildNovaPulseOrgHierarchyNodes(
    dataset,
    locale,
    getDeptLabel,
    allowedDepts,
  );

  const budgetReviewTable = ((): TableDataset => {
    const unscheduledLabel = txt('未排期', 'Unscheduled');
    const unassignedProject = txt('无关联项目', 'Unassigned');
    const noContractLabel = txt('无合同编号', 'None');
    const unassignedPerson = txt('未指定', 'Unassigned');
    const unreviewedLabel = txt('未评审', 'Unreviewed');

    const deptSet = new Set<string>();
    const monthKeySet = new Set<string>();
    let hasUnscheduled = false;

    const filtered = dataset.budgetReviews.filter((r) => {
      if (allowedSet.size > 0 && !allowedSet.has(r.departmentKey)) return false;
      if (effectiveDept !== 'all' && r.departmentKey !== effectiveDept) return false;
      if (!isBudgetReviewAllowedByDataSource(r, effectivePermissions)) return false;
      const rawDate = (r.reviewedDate || r.initiatedDate || '').replace(/\//g, '-');
      if (hasDayBounds && rawDate && (rawDate < activeStartDate || rawDate > activeEndDate)) {
        return false;
      }
      return true;
    });

    const rows: Record<string, unknown>[] = filtered.map((r) => {
      const deptLabel = getDeptLabel(r.departmentKey);
      const reviewStatusLabel = r.status
        ? formatTaxonomyEnumLabel('budget_review_status', r.status, locale)
        : unreviewedLabel;
      const reviewerLabel = r.reviewer || unassignedPerson;
      const initiatorLabel = r.initiator || unassignedPerson;
      const rawDate = (r.reviewedDate || r.initiatedDate || '').replace(/\//g, '-');
      const ym = rawDate.length >= 7 ? rawDate.slice(0, 7) : '';
      if (ym) monthKeySet.add(ym);
      else hasUnscheduled = true;

      const quarterLabel = ym ? monthToQuarter(ym) : unscheduledLabel;
      const monthLabel = ym ? formatMonthFn(ym) : unscheduledLabel;
      const projectRaw = r.projectName || r.title;
      const projectLabel = projectRaw || unassignedProject;
      const rawContractNo = (r.contractNo ?? '').trim();
      const contractLabel = rawContractNo || noContractLabel;
      const estProfit = r2(r.estimatedGrossProfit);
      const estMarginPct =
        r.contractAmountCny > 0 ? r2((r.estimatedGrossProfit / r.contractAmountCny) * 100) : 0;

      deptSet.add(deptLabel);

      return {
        reviewId: r.id,
        contractNo: contractLabel,
        project: projectLabel,
        title: r.title || projectLabel,
        department: deptLabel,
        departmentKey: r.departmentKey,
        reviewStatus: reviewStatusLabel,
        approvalNode: r.approvalNode || '',
        initiator: initiatorLabel,
        reviewer: reviewerLabel,
        initiatedDate: normalizeIsoDay(r.initiatedDate),
        reviewedDate: normalizeIsoDay(r.reviewedDate),
        month: monthLabel,
        quarter: quarterLabel,
        location: r.location || '',
        currency: r.currency || 'CNY',
        projectStatusZh: r.projectStatusZh || '',
        dataOrigin: r.dataOrigin,
        approvedBudget: r2(r.approvedBudgetCny),
        contractAmount: r2(r.contractAmountCny),
        netContractExTax: r2(r.netContractExTax),
        estimatedLaborCost: r2(r.estimatedLaborCost),
        estimatedOutsourceCost: r2(r.estimatedOutsourceCost),
        estimatedManDays: r2(r.estimatedManDays),
        estimatedGrossProfit: estProfit,
        estimatedGrossMarginPct: estMarginPct,
        _canOpenProjectDetail: Boolean(rawContractNo && authorizedProjectContracts.has(rawContractNo)),
      };
    });

    const deptOrder = buildDeptValueOrder(allowedDepts, deptSet, getDeptLabel);
    const { monthOrder, quarterOrder } = buildOrderedMonthAndQuarterLists(
      monthKeySet,
      hasUnscheduled,
      unscheduledLabel,
      formatMonthFn,
    );

    const overrides: Record<string, TableColumnOverride> = {
      department: {
        labelZh: '组织',
        labelEn: 'Organization',
        type: 'org_hierarchy',
        valueOrder: deptOrder,
        entityRelation: novapulseEntityRelation('department', {
          keyField: 'departmentKey',
          displayField: 'department',
        }),
        orgFieldGroup: buildOrgFieldGroup(sharedOrgHierarchyNodes),
      },
      departmentKey: { labelZh: '组织编码', labelEn: 'Org Key', isDimension: false, hiddenInDrilldown: true },
      reviewStatus: { labelZh: '评审状态', labelEn: 'Review Status' },
      reviewer: {
        labelZh: '评审人',
        labelEn: 'Reviewer',
        sensitive: 'name',
        entityRelation: novapulseEntityRelation('person', {
          keyField: 'reviewer',
          displayField: 'reviewer',
        }),
      },
      initiator: {
        labelZh: '发起人',
        labelEn: 'Initiator',
        sensitive: 'name',
        entityRelation: novapulseEntityRelation('person', {
          keyField: 'initiator',
          displayField: 'initiator',
        }),
      },
      approvalNode: { labelZh: '审批节点', labelEn: 'Approval Node' },
      quarter: { labelZh: '季度', labelEn: 'Quarter', valueOrder: quarterOrder },
      month: { labelZh: '月份', labelEn: 'Month', valueOrder: monthOrder },
      initiatedDate: { labelZh: '发起日期', labelEn: 'Initiated Date', type: 'date', format: 'date', isDateField: true },
      reviewedDate: { labelZh: '评审日期', labelEn: 'Reviewed Date', type: 'date', format: 'date', isDateField: true },
      project: {
        labelZh: '项目名称',
        labelEn: 'Project',
        sensitive: 'project',
        entityRelation: novapulseEntityRelation('project', {
          keyField: 'contractNo',
          displayField: 'project',
          availabilityField: '_canOpenProjectDetail',
        }),
        entityLinkKind: 'project',
        entityLinkKeyField: 'contractNo',
      },
      title: { labelZh: '评审标题', labelEn: 'Title', sensitive: 'project' },
      contractNo: {
        labelZh: '合同编号',
        labelEn: 'Contract No.',
        sensitive: 'contract',
        entityRelation: novapulseEntityRelation('project', {
          keyField: 'contractNo',
          displayField: 'contractNo',
          availabilityField: '_canOpenProjectDetail',
        }),
        entityLinkKind: 'project',
        isDimension: true,
        isEntityKey: true,
        isMeasure: true,
      },
      location: { labelZh: '城市/地区', labelEn: 'Location' },
      currency: { labelZh: '币种', labelEn: 'Currency' },
      projectStatusZh: { labelZh: '关联项目状态', labelEn: 'Project Status' },
      dataOrigin: { labelZh: '数据来源', labelEn: 'Data Origin' },
      approvedBudget: { labelZh: '核定预算 (¥)', labelEn: 'Approved Budget (CNY)', format: 'number', sensitive: 'money' },
      contractAmount: { labelZh: '合同金额 (¥)', labelEn: 'Contract Amount (CNY)', format: 'number', sensitive: 'money' },
      netContractExTax: { labelZh: '不含税合同额 (¥)', labelEn: 'Net Contract Ex-Tax (CNY)', format: 'number', sensitive: 'money' },
      estimatedLaborCost: { labelZh: '预估人工成本 (¥)', labelEn: 'Est. Labor Cost (CNY)', format: 'number', sensitive: 'money' },
      estimatedOutsourceCost: { labelZh: '预估外采成本 (¥)', labelEn: 'Est. Outsource Cost (CNY)', format: 'number', sensitive: 'money' },
      estimatedManDays: { labelZh: '预估人天', labelEn: 'Est. Man-Days', format: 'number' },
      estimatedGrossProfit: { labelZh: '预估毛利 (¥)', labelEn: 'Est. Gross Profit (CNY)', format: 'number', sensitive: 'money' },
      estimatedGrossMarginPct: { labelZh: '预估毛利率 (%)', labelEn: 'Est. Gross Margin (%)', format: 'percent' },
      reviewId: {
        labelZh: '评审单数',
        labelEn: 'Reviews',
        format: 'text',
        isDimension: true,
        isEntityKey: true,
        isMeasure: true,
      },
    };

    const schema = inferTableSchema(rows, overrides, locale);
    return {
      id: 'budget_reviews',
      label: txt('预算评审', 'Budget Reviews'),
      labelZh: '预算评审',
      labelEn: 'Budget Reviews',
      title: txt('预算评审透视', 'Budget Reviews Pivot'),
      titleZh: '预算评审透视',
      titleEn: 'Budget Reviews Pivot',
      rows,
      schema,
      defaultDateField: 'reviewedDate',
      defaultEntityKey: 'reviewId',
      defaultValueField: 'approvedBudget',
    };
  })();

  const collectionSourceRecords = isCashflowDenied
    ? []
    : dataset.records.filter((r) => {
        if (!(r.direction === 'inflow' || r.direction === 'in_transit' || r.sourceTable === 'collections')) {
          return false;
        }
        if (r.direction === 'outflow') return false;
        if (allowedSet.size > 0 && !allowedSet.has(r.departmentKey)) return false;
        if (effectiveDept !== 'all' && r.departmentKey !== effectiveDept) return false;
        if (
          effectiveAuthzReady &&
          detailScope === 'scoped' &&
          cashflowAllowedSet.size > 0 &&
          !cashflowAllowedSet.has(r.departmentKey)
        ) {
          return false;
        }
        if (
          !isL2SubDeptAllowed(
            r.ownerL2DeptName || r.l2DeptName || '',
            r.departmentKey,
            effectivePermissions,
          )
        ) {
          return false;
        }
        if (!isRecordAllowedByDataSource(r, effectivePermissions)) return false;
        if (hasDayBounds && (!r.date || r.date < activeStartDate || r.date > activeEndDate)) {
          return false;
        }
        return true;
      });

  const expenseSourceRecords = isCashflowDenied
    ? []
    : filterRecords(
        {
          departmentKey: effectiveDept,
          startDate: activeStartDate || undefined,
          endDate: activeEndDate || undefined,
          includePeriodExpense: allowPeriodExpenseDetail,
        },
        { role, dataset },
      ).filter((rec) => {
        if (rec.direction !== 'outflow' || rec.sourceTable === 'collections') return false;
        const isPeriodRow =
          rec.departmentKey === NOVAPULSE_PERIOD_EXPENSE_POOL.key || rec.isPeriodExpense;
        if (isPeriodRow) {
          if (effectiveAuthzReady && !allowPeriodExpenseDetail) return false;
          if (
            !isL2SubDeptAllowed(
              rec.ownerL2DeptName || rec.l2DeptName || '',
              NOVAPULSE_PERIOD_EXPENSE_POOL.key,
              effectivePermissions,
            )
          ) {
            return false;
          }
        } else {
          if (
            effectiveAuthzReady &&
            detailScope === 'scoped' &&
            cashflowAllowedSet.size > 0 &&
            !cashflowAllowedSet.has(rec.departmentKey)
          ) {
            return false;
          }
          if (
            !isL2SubDeptAllowed(
              rec.ownerL2DeptName || rec.l2DeptName || '',
              rec.departmentKey,
              effectivePermissions,
            )
          ) {
            return false;
          }
        }
        if (
          allowedSet.size > 0 &&
          rec.departmentKey !== NOVAPULSE_PERIOD_EXPENSE_POOL.key &&
          !allowedSet.has(rec.departmentKey)
        ) {
          return false;
        }
        if (!isRecordAllowedByDataSource(rec, effectivePermissions)) return false;
        return true;
      });

  const projectsTable = ((): TableDataset => {
    const isNarrower = Boolean(
      hasDayBounds &&
        ((datasetDateBounds.minDate && activeStartDate > datasetDateBounds.minDate) ||
          (datasetDateBounds.maxDate && activeEndDate < datasetDateBounds.maxDate)),
    );
    const periodByContract = new Map<string, { coll: number; spend: number }>();
    if (!isCashflowDenied && hasDayBounds && dataset.records.length > 0) {
      for (const r of collectionSourceRecords) {
        if (r.isPeriodExpense || !r.contractNo || r.direction !== 'inflow') continue;
        const slot = periodByContract.get(r.contractNo) ?? { coll: 0, spend: 0 };
        slot.coll = r2(slot.coll + r.amountCny);
        periodByContract.set(r.contractNo, slot);
      }
      for (const r of expenseSourceRecords) {
        if (r.isPeriodExpense || !r.contractNo || r.direction !== 'outflow') continue;
        const slot = periodByContract.get(r.contractNo) ?? { coll: 0, spend: 0 };
        slot.spend = r2(slot.spend + r.amountCny);
        periodByContract.set(r.contractNo, slot);
      }
    }

    const projectSourceItems = dataset.projects
      .filter((p) => {
        if (allowedSet.size > 0 && !allowedSet.has(p.departmentKey)) return false;
        if (effectiveDept !== 'all' && p.departmentKey !== effectiveDept) return false;
        if (
          !isL2SubDeptAllowed(p.salesSubDept, p.departmentKey, effectivePermissions, {
            allowL1AttributedFallback: true,
          })
        ) {
          return false;
        }
        if (!isProjectAllowedByDataSource(p, effectivePermissions)) return false;
        if (!hasDayBounds) return true;
        const overlaps =
          (!p.ganttStart || p.ganttStart <= activeEndDate) &&
          (!p.ganttEnd || p.ganttEnd >= activeStartDate);
        return overlaps || periodByContract.has(p.contractNo);
      })
      .map((p) => {
        const reviewed = isBudgetReviewAllowedByDataSource(p, effectivePermissions)
          ? p
          : { ...p, budgetReviewStatus: null };
        if (!isNarrower || isCashflowDenied || dataset.records.length === 0) {
          return reviewed;
        }
        const period = periodByContract.get(p.contractNo) ?? { coll: 0, spend: 0 };
        return {
          ...reviewed,
          actualCollectionCny: period.coll,
          actualSpendCny: period.spend,
          advanceGapCny: r2(period.spend - period.coll),
        };
      });

    const unassignedGeo = txt('未标注', 'Unassigned');
    const unassignedPerson = txt('未分配', 'Unassigned');
    const unassignedSubDept = txt('未标注', 'Unassigned');

    const formatContractStatus = (raw: string): string => {
      if (!raw) return formatTaxonomyEnumLabel('contract_status', '未签约', locale);
      if (raw === '收款已完结') return isZh ? raw : 'Settled';
      if (raw === '已终止') return isZh ? raw : 'Terminated';
      return formatTaxonomyEnumLabel('contract_status', raw, locale);
    };

    const presentStageSet = new Set<string>();
    const deptSet = new Set<string>();

    const rows: Record<string, unknown>[] = projectSourceItems.map((p) => {
      const statusMeta = getProjectStatusMeta(p.feishuStatusKey || p.statusLabelZh);
      const stageLabel = isZh ? statusMeta.labelZh : statusMeta.labelEn;
      presentStageSet.add(stageLabel);

      const deptLabel = getDeptLabel(p.departmentKey);
      deptSet.add(deptLabel);

      const opportunityStatusLabel = p.opportunityStatus
        ? formatTaxonomyEnumLabel('opportunity_status', p.opportunityStatus, locale)
        : txt('无', 'None');
      const contractStatusLabel = formatContractStatus(p.contractStatus);
      const budgetReviewLabel = p.budgetReviewStatus
        ? formatTaxonomyEnumLabel('budget_review_status', p.budgetReviewStatus, locale)
        : txt('未评审', 'Unreviewed');

      const pmName = p.pm || unassignedPerson;
      const salesName = p.salesOwner || unassignedPerson;
      const regionLabel = (p.region || '').trim() || unassignedGeo;
      const cityLabel = (p.city || '').trim() || unassignedGeo;
      const salesSubDept = (p.salesSubDept || '').trim() || unassignedSubDept;

      const cashMargin = r2(p.actualCollectionCny - p.actualSpendCny);
      const collectionRate =
        p.contractAmountCny > 0 ? r2((p.actualCollectionCny / p.contractAmountCny) * 100) : 0;

      const rawContractNo = (p.contractNo ?? '').trim();
      return {
        projectId: p.projectId || p.id,
        contractNo: p.contractNo,
        project: p.name,
        client: p.client || '',
        department: deptLabel,
        departmentKey: p.departmentKey,
        salesSubDept,
        region: regionLabel,
        city: cityLabel,
        projectStage: stageLabel,
        statusKey: p.statusKey,
        opportunityStatus: opportunityStatusLabel,
        contractStatus: contractStatusLabel,
        budgetReviewStatus: budgetReviewLabel,
        isEarlyEntry: Boolean(p.isEarlyEntry),
        tags: Array.isArray(p.tags) ? [...p.tags] : [],
        productType: p.productType || '',
        pm: pmName,
        salesOwner: salesName,
        milestoneName: p.milestoneName || '',
        isEstimatedDate: Boolean(p.isEstimatedDate),
        kickoffDate: normalizeIsoDay(p.kickoffDate),
        archiveDate: normalizeIsoDay(p.archiveDate),
        milestoneDate: normalizeIsoDay(p.milestoneDate),
        acceptanceDate: normalizeIsoDay(p.acceptanceDate),
        ganttStart: normalizeIsoDay(p.ganttStart),
        ganttEnd: normalizeIsoDay(p.ganttEnd),
        dataOrigin: p.dataOrigin,
        contractAmount: r2(p.contractAmountCny),
        budget: r2(p.budgetCny),
        actualCollection: r2(p.actualCollectionCny),
        inTransitCollection: r2(p.inTransitCollectionCny),
        actualSpend: r2(p.actualSpendCny),
        advanceGap: r2(p.advanceGapCny),
        cashMargin,
        collectionRate,
        budgetBurnPct: r2(p.budgetBurnPct ?? 0),
        _canOpenProjectDetail: Boolean(rawContractNo && authorizedProjectContracts.has(rawContractNo)),
      };
    });

    const orderedFromTaxonomy = projectPhaseOptions
      .map((opt) => (typeof opt === 'string' ? opt : isZh ? opt.labelZh : opt.labelEn))
      .filter((label) => presentStageSet.has(label));
    const extraStages = [...presentStageSet].filter((s) => !orderedFromTaxonomy.includes(s));
    const orderedStageValues = [...orderedFromTaxonomy, ...extraStages];
    const deptOrder = buildDeptValueOrder(allowedDepts, deptSet, getDeptLabel);

    const overrides: Record<string, TableColumnOverride> = {
      department: {
        labelZh: '组织',
        labelEn: 'Organization',
        type: 'org_hierarchy',
        valueOrder: deptOrder,
        entityRelation: novapulseEntityRelation('department', {
          keyField: 'departmentKey',
          displayField: 'department',
        }),
        orgFieldGroup: buildOrgFieldGroup(sharedOrgHierarchyNodes, 'salesSubDept'),
      },
      departmentKey: { labelZh: '组织编码', labelEn: 'Org Key', isDimension: false, hiddenInDrilldown: true },
      salesSubDept: { labelZh: '子组织', labelEn: 'Sub-Org', isDimension: false, hiddenInDrilldown: true },
      region: { labelZh: '区域', labelEn: 'Region' },
      city: { labelZh: '城市', labelEn: 'City' },
      projectStage: { labelZh: '项目阶段', labelEn: 'Project Stage', valueOrder: orderedStageValues },
      statusKey: { labelZh: '阶段分组编码', labelEn: 'Stage Bucket Key', hiddenInDrilldown: true },
      opportunityStatus: { labelZh: '商机状态', labelEn: 'Opportunity Status' },
      contractStatus: { labelZh: '合同状态', labelEn: 'Contract Status' },
      budgetReviewStatus: { labelZh: '预算评审状态', labelEn: 'Budget Review' },
      isEarlyEntry: { labelZh: '提前入场', labelEn: 'Early Entry', type: 'boolean', format: 'boolean' },
      tags: { labelZh: '项目标签', labelEn: 'Tags', type: 'string_array' },
      productType: { labelZh: '产品类型', labelEn: 'Product Type' },
      pm: {
        labelZh: '交付经理',
        labelEn: 'Delivery PM',
        sensitive: 'name',
        entityRelation: novapulseEntityRelation('person', {
          keyField: 'pm',
          displayField: 'pm',
        }),
      },
      salesOwner: {
        labelZh: '客户经理',
        labelEn: 'Account Manager',
        sensitive: 'name',
        entityRelation: novapulseEntityRelation('person', {
          keyField: 'salesOwner',
          displayField: 'salesOwner',
        }),
      },
      project: {
        labelZh: '项目名称',
        labelEn: 'Project',
        sensitive: 'project',
        entityRelation: novapulseEntityRelation('project', {
          keyField: 'contractNo',
          displayField: 'project',
          availabilityField: '_canOpenProjectDetail',
        }),
        entityLinkKind: 'project',
        entityLinkKeyField: 'contractNo',
      },
      client: {
        labelZh: '客户名称',
        labelEn: 'Client',
        sensitive: 'project',
        entityRelation: novapulseEntityRelation('client', {
          keyField: 'client',
          displayField: 'client',
        }),
      },
      projectId: { labelZh: '项目编码', labelEn: 'Project ID', isEntityKey: true, hiddenInDrilldown: true },
      milestoneName: { labelZh: '当前里程碑', labelEn: 'Milestone' },
      isEstimatedDate: { labelZh: '排期推算', labelEn: 'Estimated Date', type: 'boolean', format: 'boolean' },
      kickoffDate: { labelZh: '入场日期', labelEn: 'Kickoff Date', type: 'date', format: 'date', isDateField: true },
      archiveDate: { labelZh: '归档日期', labelEn: 'Archive Date', type: 'date', format: 'date', isDateField: true },
      milestoneDate: { labelZh: '里程碑日期', labelEn: 'Milestone Date', type: 'date', format: 'date', isDateField: true },
      acceptanceDate: { labelZh: '验收日期', labelEn: 'Acceptance Date', type: 'date', format: 'date', isDateField: true },
      ganttStart: { labelZh: '排期开始', labelEn: 'Gantt Start', type: 'date', format: 'date', isDateField: true, hiddenInDrilldown: true },
      ganttEnd: { labelZh: '排期结束', labelEn: 'Gantt End', type: 'date', format: 'date', isDateField: true, hiddenInDrilldown: true },
      dataOrigin: { labelZh: '数据来源', labelEn: 'Data Origin' },
      contractAmount: { labelZh: '合同金额 (¥)', labelEn: 'Contract Amount (CNY)', format: 'number', sensitive: 'money' },
      budget: { labelZh: '核定预算 (¥)', labelEn: 'Approved Budget (CNY)', format: 'number', sensitive: 'money' },
      actualCollection: { labelZh: '已回款 (¥)', labelEn: 'Collected (CNY)', format: 'number', sensitive: 'money' },
      inTransitCollection: { labelZh: '在途回款 (¥)', labelEn: 'In-Transit (CNY)', format: 'number', sensitive: 'money' },
      actualSpend: { labelZh: '已支出 (¥)', labelEn: 'Actual Spend (CNY)', format: 'number', sensitive: 'money' },
      advanceGap: { labelZh: '垫资敞口 (¥)', labelEn: 'Advance Exposure (CNY)', format: 'number', sensitive: 'money' },
      cashMargin: { labelZh: '收支结余 (¥)', labelEn: 'Cash Margin (CNY)', format: 'number', sensitive: 'money' },
      collectionRate: { labelZh: '回款率', labelEn: 'Collection Rate', format: 'percent' },
      budgetBurnPct: { labelZh: '预算消耗率', labelEn: 'Budget Burn', format: 'percent' },
      contractNo: {
        labelZh: '合同编号',
        labelEn: 'Contract No.',
        sensitive: 'contract',
        entityRelation: novapulseEntityRelation('project', {
          keyField: 'contractNo',
          displayField: 'contractNo',
          availabilityField: '_canOpenProjectDetail',
        }),
        entityLinkKind: 'project',
        isDimension: true,
        isEntityKey: true,
        isMeasure: true,
      },
    };

    const schema = inferTableSchema(rows, overrides, locale);
    return {
      id: 'projects',
      entityType: 'project',
      label: txt('项目台账', 'Projects'),
      labelZh: '项目台账',
      labelEn: 'Projects',
      title: txt('项目台账透视', 'Projects Pivot'),
      titleZh: '项目台账透视',
      titleEn: 'Projects Pivot',
      rows,
      schema,
      defaultDateField: 'kickoffDate',
      defaultEntityKey: 'contractNo',
      defaultValueField: 'contractAmount',
    };
  })();

  const collectionsTable = ((): TableDataset => {
    const nonTransitLabel = txt('非在途/正常', 'N/A / Normal');
    const unassignedProject = txt('无关联项目', 'Unassigned');
    const unassignedOwner = txt('未指定', 'Unassigned');
    const unassignedCounterparty = txt('未标注', 'Unassigned');
    const unassignedSubDept = txt('未标注', 'Unassigned');
    const unassignedGeo = txt('未标注', 'Unassigned');
    const unknownStatus = txt('未知', 'Unknown');

    const deptValues = allowedDepts.map((d) => getDeptLabel(d));
    const directionValues = [dirLabels.inflow, dirLabels.in_transit];
    const riskValues = [rskLabels.high, rskLabels.watch, rskLabels.none, nonTransitLabel];

    const monthSet = new Set<string>(availableMonths);
    for (const r of collectionSourceRecords) {
      if (r.month) monthSet.add(r.month);
    }
    const { monthOrder, quarterOrder } = buildOrderedMonthAndQuarterLists(
      monthSet,
      false,
      unassignedGeo,
      formatMonthFn,
    );

    const rows: Record<string, unknown>[] = collectionSourceRecords.map((rec) => {
      const deptLabel = getDeptLabel(rec.departmentKey);
      const subDept = (rec.ownerL2DeptName || rec.l2DeptName || '').trim() || unassignedSubDept;
      const dirLabel = dirLabels[rec.direction];
      const statusLabel = rec.statusKey
        ? formatTaxonomyEnumLabel('collection_status', rec.statusKey, locale)
        : unknownStatus;
      const riskLabel = rec.riskKey ? rskLabels[rec.riskKey] : nonTransitLabel;
      const quarterLabel = monthToQuarter(rec.month);
      const monthLabel = formatMonthFn(rec.month);
      const regionLabel = rec.region
        ? formatTaxonomyEnumLabel('region', rec.region.trim(), locale)
        : unassignedGeo;
      const cityLabel = rec.city
        ? formatTaxonomyEnumLabel('city', rec.city.trim(), locale)
        : unassignedGeo;
      const project = rec.projectName || unassignedProject;
      const counterparty = rec.counterparty || unassignedCounterparty;
      const owner = rec.owner || unassignedOwner;

      const rawContractNo = (rec.contractNo ?? '').trim();
      return {
        recordId: rec.id,
        docNo: rec.docNo || '',
        contractNo: rec.contractNo || '',
        project,
        department: deptLabel,
        departmentKey: rec.departmentKey,
        subDept,
        counterparty,
        owner,
        direction: dirLabel,
        category: getCategoryLabelFn(rec.categoryKey),
        subCategory: rec.subCategory || '',
        cashflowItemCode: rec.cashflowItemCode || '',
        status: statusLabel,
        risk: riskLabel,
        commitFlag: rec.commitFlag || '',
        date: normalizeIsoDay(rec.date),
        expectedCollectionDate: normalizeIsoDay(rec.expectedCollectionDate),
        quarter: quarterLabel,
        month: monthLabel,
        region: regionLabel,
        city: cityLabel,
        dataOrigin: rec.dataOrigin,
        actualCollectionAmount: rec.direction === 'inflow' ? r2(rec.amountCny) : 0,
        inTransitAmount: rec.direction === 'in_transit' ? r2(rec.amountCny) : 0,
        grossAmount: r2(rec.amountCny),
        _canOpenProjectDetail: Boolean(rawContractNo && authorizedProjectContracts.has(rawContractNo)),
      };
    });

    const overrides: Record<string, TableColumnOverride> = {
      department: {
        labelZh: '组织',
        labelEn: 'Organization',
        type: 'org_hierarchy',
        valueOrder: deptValues,
        entityRelation: novapulseEntityRelation('department', {
          keyField: 'departmentKey',
          displayField: 'department',
        }),
        orgFieldGroup: buildOrgFieldGroup(sharedOrgHierarchyNodes, 'subDept'),
      },
      departmentKey: { labelZh: '组织编码', labelEn: 'Org Key', isDimension: false, hiddenInDrilldown: true },
      subDept: { labelZh: '子组织', labelEn: 'Sub-Org', isDimension: false, hiddenInDrilldown: true },
      direction: { labelZh: '回款状态口径', labelEn: 'Direction', valueOrder: directionValues },
      category: { labelZh: '现金流项', labelEn: 'Category' },
      subCategory: { labelZh: '细分类型', labelEn: 'Sub-Category' },
      cashflowItemCode: { labelZh: '现金流编码', labelEn: 'Cashflow Code' },
      status: { labelZh: '回款状态', labelEn: 'Status' },
      risk: { labelZh: '在途风险', labelEn: 'Collection Risk', valueOrder: riskValues },
      commitFlag: { labelZh: '承诺标识', labelEn: 'Commit Flag' },
      date: { labelZh: '业务日期', labelEn: 'Date', type: 'date', format: 'date', isDateField: true },
      expectedCollectionDate: {
        labelZh: '预计回款日',
        labelEn: 'Expected Date',
        type: 'date',
        format: 'date',
        isDateField: true,
      },
      quarter: { labelZh: '季度', labelEn: 'Quarter', valueOrder: quarterOrder },
      month: { labelZh: '月份', labelEn: 'Month', valueOrder: monthOrder },
      region: { labelZh: '区域', labelEn: 'Region' },
      city: { labelZh: '城市', labelEn: 'City' },
      docNo: { labelZh: '单据编号', labelEn: 'Doc No.' },
      contractNo: {
        labelZh: '合同编号',
        labelEn: 'Contract No.',
        sensitive: 'contract',
        entityRelation: novapulseEntityRelation('project', {
          keyField: 'contractNo',
          displayField: 'contractNo',
          availabilityField: '_canOpenProjectDetail',
        }),
        entityLinkKind: 'project',
        isDimension: true,
        isEntityKey: true,
        isMeasure: true,
      },
      project: {
        labelZh: '项目/事项',
        labelEn: 'Project / Item',
        sensitive: 'project',
        entityRelation: novapulseEntityRelation('project', {
          keyField: 'contractNo',
          displayField: 'project',
          availabilityField: '_canOpenProjectDetail',
        }),
        entityLinkKind: 'project',
        entityLinkKeyField: 'contractNo',
      },
      counterparty: {
        labelZh: '客户/往来方',
        labelEn: 'Counterparty',
        sensitive: 'project',
        entityRelation: novapulseEntityRelation('client', {
          keyField: 'counterparty',
          displayField: 'counterparty',
        }),
      },
      owner: {
        labelZh: '客户经理/责任人',
        labelEn: 'Owner',
        sensitive: 'name',
        entityRelation: novapulseEntityRelation('person', {
          keyField: 'owner',
          displayField: 'owner',
        }),
      },
      dataOrigin: { labelZh: '数据来源', labelEn: 'Data Origin' },
      actualCollectionAmount: { labelZh: '实际回款 (¥)', labelEn: 'Actual Inflow (CNY)', format: 'number', sensitive: 'money' },
      inTransitAmount: { labelZh: '在途回款 (¥)', labelEn: 'In-Transit (CNY)', format: 'number', sensitive: 'money' },
      grossAmount: { labelZh: '流水金额 (¥)', labelEn: 'Amount (CNY)', format: 'number', sensitive: 'money' },
      recordId: {
        labelZh: '流水笔数',
        labelEn: 'Transactions',
        format: 'text',
        isDimension: true,
        isEntityKey: true,
        isMeasure: true,
      },
    };

    const schema = inferTableSchema(rows, overrides, locale);
    return {
      id: 'collections',
      label: txt('回款流水', 'Collections'),
      labelZh: '回款流水',
      labelEn: 'Collections',
      title: txt('回款流水透视', 'Collections Pivot'),
      titleZh: '回款流水透视',
      titleEn: 'Collections Pivot',
      rows,
      schema,
      defaultDateField: 'date',
      defaultEntityKey: 'contractNo',
      defaultValueField: 'grossAmount',
    };
  })();

  const expensesTable = ((): TableDataset => {
    const operatingLabel = txt('运营/项目收支', 'Operating');
    const periodLabel = txt('期间费用', 'Period Expense');
    const unassignedProject = txt('无关联项目', 'Unassigned');
    const unassignedOwner = txt('未指定', 'Unassigned');
    const unassignedSubDept = txt('未标注', 'Unassigned');
    const unassignedGeo = txt('未标注', 'Unassigned');

    const buCount = dataset.departments.length;
    const hasRdPoolRecords = expenseSourceRecords.some(
      (r) => r.departmentKey === NOVAPULSE_PERIOD_EXPENSE_POOL.key,
    );
    const deptValues = [
      ...allowedDepts.map((d) => getDeptLabel(d)),
      ...(allowPeriodExpenseDetail &&
      (hasRdPoolRecords || (buCount > 0 && allowedDepts.length >= buCount))
        ? [getDeptLabel(NOVAPULSE_PERIOD_EXPENSE_POOL.key)]
        : []),
    ];

    const categoryOrder = CATEGORY_ORDER.map((c) => getCategoryLabelFn(c));
    const periodValues = allowPeriodExpenseDetail ? [operatingLabel, periodLabel] : [operatingLabel];

    const monthSet = new Set<string>(availableMonths);
    for (const r of expenseSourceRecords) {
      if (r.month) monthSet.add(r.month);
    }
    const { monthOrder, quarterOrder } = buildOrderedMonthAndQuarterLists(
      monthSet,
      false,
      unassignedGeo,
      formatMonthFn,
    );

    const rows: Record<string, unknown>[] = expenseSourceRecords.map((rec) => {
      const deptLabel = getDeptLabel(rec.departmentKey);
      const subDept = (rec.ownerL2DeptName || rec.l2DeptName || '').trim() || unassignedSubDept;
      const catLabel = getCategoryLabelFn(rec.categoryKey);
      const periodTypeLabel = rec.isPeriodExpense ? periodLabel : operatingLabel;
      const costCenter = rec.costCenter || deptLabel;
      const quarterLabel = monthToQuarter(rec.month);
      const monthLabel = formatMonthFn(rec.month);
      const regionLabel = rec.region
        ? formatTaxonomyEnumLabel('region', rec.region.trim(), locale)
        : unassignedGeo;
      const cityLabel = rec.city
        ? formatTaxonomyEnumLabel('city', rec.city.trim(), locale)
        : unassignedGeo;
      const project = rec.projectName || unassignedProject;
      const owner = rec.owner || unassignedOwner;

      const rawContractNo = (rec.contractNo ?? '').trim();
      return {
        recordId: rec.id,
        docNo: rec.docNo || '',
        contractNo: rec.contractNo || '',
        project,
        counterparty: rec.counterparty || '',
        department: deptLabel,
        departmentKey: rec.departmentKey,
        subDept,
        category: catLabel,
        subCategory: rec.subCategory || '',
        expenseCategory: rec.expenseCategory || '',
        cashflowItemCode: rec.cashflowItemCode || '',
        periodType: periodTypeLabel,
        isPeriodExpense: Boolean(rec.isPeriodExpense),
        periodExpenseRule: rec.periodExpenseRule || '',
        isEarlyEntry: Boolean(rec.isEarlyEntry),
        statusKey: rec.statusKey || '',
        opportunityStatus: rec.opportunityStatus || '',
        costCenter,
        date: normalizeIsoDay(rec.date),
        quarter: quarterLabel,
        month: monthLabel,
        region: regionLabel,
        city: cityLabel,
        owner,
        dataOrigin: rec.dataOrigin,
        outflowAmount: r2(rec.amountCny),
        grossAmount: r2(rec.amountCny),
        _canOpenProjectDetail: Boolean(rawContractNo && authorizedProjectContracts.has(rawContractNo)),
      };
    });

    const overrides: Record<string, TableColumnOverride> = {
      department: {
        labelZh: '组织',
        labelEn: 'Organization',
        type: 'org_hierarchy',
        valueOrder: deptValues,
        entityRelation: novapulseEntityRelation('department', {
          keyField: 'departmentKey',
          displayField: 'department',
        }),
        orgFieldGroup: buildOrgFieldGroup(sharedOrgHierarchyNodes, 'subDept'),
      },
      departmentKey: { labelZh: '组织编码', labelEn: 'Org Key', isDimension: false, hiddenInDrilldown: true },
      subDept: { labelZh: '子组织', labelEn: 'Sub-Org', isDimension: false, hiddenInDrilldown: true },
      category: { labelZh: '费用项', labelEn: 'Category', valueOrder: categoryOrder },
      subCategory: { labelZh: '细分类型', labelEn: 'Sub-Category' },
      expenseCategory: { labelZh: '费用分类', labelEn: 'Expense Category' },
      cashflowItemCode: { labelZh: '现金流编码', labelEn: 'Cashflow Code' },
      periodType: { labelZh: '费用口径', labelEn: 'Expense Scope', valueOrder: periodValues },
      isPeriodExpense: { labelZh: '是否期间费用', labelEn: 'Period Expense', type: 'boolean', format: 'boolean' },
      periodExpenseRule: { labelZh: '期间费用判定规则', labelEn: 'Period Rule' },
      isEarlyEntry: { labelZh: '提前入场', labelEn: 'Early Entry', type: 'boolean', format: 'boolean' },
      statusKey: { labelZh: '审批状态', labelEn: 'Status' },
      opportunityStatus: { labelZh: '商机状态', labelEn: 'Opportunity Status' },
      costCenter: { labelZh: '原始部门/成本中心', labelEn: 'Cost Center' },
      date: { labelZh: '业务日期', labelEn: 'Date', type: 'date', format: 'date', isDateField: true },
      quarter: { labelZh: '季度', labelEn: 'Quarter', valueOrder: quarterOrder },
      month: { labelZh: '月份', labelEn: 'Month', valueOrder: monthOrder },
      region: { labelZh: '区域', labelEn: 'Region' },
      city: { labelZh: '城市', labelEn: 'City' },
      docNo: { labelZh: '单据编号', labelEn: 'Doc No.' },
      contractNo: {
        labelZh: '合同编号',
        labelEn: 'Contract No.',
        sensitive: 'contract',
        entityRelation: novapulseEntityRelation('project', {
          keyField: 'contractNo',
          displayField: 'contractNo',
          availabilityField: '_canOpenProjectDetail',
        }),
        entityLinkKind: 'project',
        isDimension: true,
        isEntityKey: true,
        isMeasure: true,
      },
      project: {
        labelZh: '项目/事项',
        labelEn: 'Project / Item',
        sensitive: 'project',
        entityRelation: novapulseEntityRelation('project', {
          keyField: 'contractNo',
          displayField: 'project',
          availabilityField: '_canOpenProjectDetail',
        }),
        entityLinkKind: 'project',
        entityLinkKeyField: 'contractNo',
      },
      counterparty: {
        labelZh: '供应商/往来方',
        labelEn: 'Counterparty',
        sensitive: 'project',
      },
      owner: {
        labelZh: '经办/责任人',
        labelEn: 'Owner',
        sensitive: 'name',
        entityRelation: novapulseEntityRelation('person', {
          keyField: 'owner',
          displayField: 'owner',
        }),
      },
      dataOrigin: { labelZh: '数据来源', labelEn: 'Data Origin' },
      outflowAmount: { labelZh: '支出占用 (¥)', labelEn: 'Outflow (CNY)', format: 'number', sensitive: 'money' },
      grossAmount: { labelZh: '流水金额 (¥)', labelEn: 'Amount (CNY)', format: 'number', sensitive: 'money' },
      recordId: {
        labelZh: '流水笔数',
        labelEn: 'Transactions',
        format: 'text',
        isDimension: true,
        isEntityKey: true,
        isMeasure: true,
      },
    };

    const schema = inferTableSchema(rows, overrides, locale);
    return {
      id: 'expenses',
      label: txt('支出占用流水', 'Expenses'),
      labelZh: '支出占用流水',
      labelEn: 'Expenses',
      title: txt('支出占用流水透视', 'Expenses Pivot'),
      titleZh: '支出占用流水透视',
      titleEn: 'Expenses Pivot',
      rows,
      schema,
      defaultDateField: 'date',
      defaultEntityKey: 'recordId',
      defaultValueField: 'outflowAmount',
    };
  })();

  const accountManagersTable = ((): TableDataset => {
    const unassignedSubDept = txt('未标注', 'Unassigned');
    const unassignedMonth = txt('未标注', 'Unassigned');
    const unassignedPerson = txt('未指定', 'Unassigned');

    const deptSet = new Set<string>();
    const monthKeySet = new Set<string>();
    let hasUnassignedMonth = false;

    const filteredManagers = dataset.accountManagers.filter((am) => {
      if (allowedSet.size > 0 && !allowedSet.has(am.departmentKey)) return false;
      if (effectiveDept !== 'all' && am.departmentKey !== effectiveDept) return false;
      if (
        !isL2SubDeptAllowed(
          am.l2DeptName || am.subDepartment || '',
          am.departmentKey,
          effectivePermissions,
        )
      ) {
        return false;
      }
      return true;
    });

    const rows: Record<string, unknown>[] = [];
    for (const am of filteredManagers) {
      const deptLabel = getDeptLabel(am.departmentKey);
      const subDept = (am.l2DeptName || am.subDepartment || '').trim() || unassignedSubDept;
      const managerLabel = am.name || unassignedPerson;

      const buildBaseFields = () => ({
        managerId: am.id,
        accountManager: managerLabel,
        department: deptLabel,
        departmentKey: am.departmentKey,
        subDept,
        roleTitle: am.roleTitle || '',
        city: am.city || '',
        status: am.status || '',
        tenureYears: r2(am.tenureYears ?? 0),
        annualRevenueTargetCny: r2(am.annualRevenueTargetCny ?? 0),
        clientCount: am.clientCount ?? 0,
        invoicedArCny: r2(am.invoicedArCny ?? 0),
        bidPrepAmountCny: r2(am.bidPrepAmountCny ?? 0),
        bidPendingSignAmountCny: r2(am.bidPendingSignAmountCny ?? 0),
        ytdTravelDays: r2(am.ytdTravelDays ?? 0),
        dataOrigin: am.dataOrigin,
      });

      if (am.monthlyMetrics.length > 0) {
        for (const m of am.monthlyMetrics) {
          if (hasDayBounds && (m.month < startMonthBound || m.month > endMonthBound)) continue;
          if (m.month) monthKeySet.add(m.month);
          else hasUnassignedMonth = true;
          deptSet.add(deptLabel);
          rows.push({
            ...buildBaseFields(),
            quarter: m.month ? monthToQuarter(m.month) : unassignedMonth,
            month: m.month ? formatMonthFn(m.month) : unassignedMonth,
            signedContract: r2(m.signedContractCny),
            actualCollection: r2(m.actualCollectionCny),
            outflow: r2(m.outflowCny),
            netContribution: r2(m.netContributionCny),
            projectCount: m.projectCount,
            highRiskProjects: m.highRiskProjects,
            amRowId: `${am.id}-${m.month}`,
          });
        }
      } else {
        const ym = am.latestMonth || '';
        const inBounds = !hasDayBounds || !ym || (ym >= startMonthBound && ym <= endMonthBound);
        if (!inBounds) continue;
        if (ym) monthKeySet.add(ym);
        else hasUnassignedMonth = true;
        deptSet.add(deptLabel);
        rows.push({
          ...buildBaseFields(),
          quarter: ym ? monthToQuarter(ym) : unassignedMonth,
          month: ym ? formatMonthFn(ym) : unassignedMonth,
          signedContract: r2(am.signedContractCny),
          actualCollection: r2(am.actualCollectionCny),
          outflow: r2(am.outflowCny),
          netContribution: r2(am.netContributionCny),
          projectCount: am.projectCount,
          highRiskProjects: am.highRiskProjects,
          amRowId: `${am.id}-${ym || 'summary'}`,
        });
      }
    }

    const deptOrder = buildDeptValueOrder(allowedDepts, deptSet, getDeptLabel);
    const { monthOrder, quarterOrder } = buildOrderedMonthAndQuarterLists(
      monthKeySet,
      hasUnassignedMonth,
      unassignedMonth,
      formatMonthFn,
    );

    const overrides: Record<string, TableColumnOverride> = {
      managerId: { labelZh: '成员编码', labelEn: 'Manager ID', hiddenInDrilldown: true },
      department: {
        labelZh: '组织',
        labelEn: 'Organization',
        type: 'org_hierarchy',
        valueOrder: deptOrder,
        entityRelation: novapulseEntityRelation('department', {
          keyField: 'departmentKey',
          displayField: 'department',
        }),
        orgFieldGroup: buildOrgFieldGroup(sharedOrgHierarchyNodes, 'subDept'),
      },
      departmentKey: { labelZh: '组织编码', labelEn: 'Org Key', isDimension: false, hiddenInDrilldown: true },
      subDept: { labelZh: '子组织', labelEn: 'Sub-Org', isDimension: false, hiddenInDrilldown: true },
      accountManager: {
        labelZh: '客户经理',
        labelEn: 'Account Manager',
        sensitive: 'name',
        entityRelation: novapulseEntityRelation('person', {
          keyField: 'accountManager',
          displayField: 'accountManager',
        }),
      },
      quarter: { labelZh: '季度', labelEn: 'Quarter', valueOrder: quarterOrder },
      month: { labelZh: '月份', labelEn: 'Month', valueOrder: monthOrder },
      roleTitle: { labelZh: '岗位头衔', labelEn: 'Role Title' },
      city: { labelZh: '常驻城市', labelEn: 'City' },
      status: { labelZh: '在职状态', labelEn: 'Status' },
      dataOrigin: { labelZh: '数据来源', labelEn: 'Data Origin' },
      signedContract: { labelZh: '签约金额 (¥)', labelEn: 'Signed Contracts (CNY)', format: 'number', sensitive: 'money' },
      actualCollection: { labelZh: '实际回款 (¥)', labelEn: 'Actual Collections (CNY)', format: 'number', sensitive: 'money' },
      outflow: { labelZh: '支出占用 (¥)', labelEn: 'Outflow (CNY)', format: 'number', sensitive: 'money' },
      netContribution: { labelZh: '净贡献 (¥)', labelEn: 'Net Contribution (CNY)', format: 'number', sensitive: 'money' },
      projectCount: { labelZh: '负责项目数', labelEn: 'Projects', format: 'number' },
      highRiskProjects: { labelZh: '高风险项目数', labelEn: 'High-Risk Projects', format: 'number' },
      tenureYears: { labelZh: '司龄 (年)', labelEn: 'Tenure (Yrs)', format: 'number' },
      annualRevenueTargetCny: { labelZh: '年度营收目标 (¥)', labelEn: 'Annual Revenue Target (CNY)', format: 'number', sensitive: 'money' },
      clientCount: { labelZh: '客户数', labelEn: 'Clients', format: 'number' },
      invoicedArCny: { labelZh: '已开票应收 (¥)', labelEn: 'Invoiced AR (CNY)', format: 'number', sensitive: 'money' },
      bidPrepAmountCny: { labelZh: '投标筹备金额 (¥)', labelEn: 'Bid Prep Amount (CNY)', format: 'number', sensitive: 'money' },
      bidPendingSignAmountCny: { labelZh: '待签约金额 (¥)', labelEn: 'Pending Sign Amount (CNY)', format: 'number', sensitive: 'money' },
      ytdTravelDays: { labelZh: '年度出差天数', labelEn: 'YTD Travel Days', format: 'number' },
      amRowId: {
        labelZh: '人月样本数',
        labelEn: 'Manager-Months',
        format: 'text',
        isDimension: true,
        isEntityKey: true,
        isMeasure: true,
      },
    };

    const schema = inferTableSchema(rows, overrides, locale);
    return {
      id: 'account_managers',
      label: txt('客户经理效能', 'Account Managers'),
      labelZh: '客户经理效能',
      labelEn: 'Account Managers',
      title: txt('客户经理效能透视', 'Account Managers Pivot'),
      titleZh: '客户经理效能透视',
      titleEn: 'Account Managers Pivot',
      rows,
      schema,
      defaultDateField: 'month',
      defaultEntityKey: 'amRowId',
      defaultValueField: 'signedContract',
    };
  })();

  const deptMonthlySummaryTable = ((): TableDataset => {
    const summaryDepartments = dataset.departments.filter((d) => {
      if (allowedSet.size > 0 && !allowedSet.has(d.departmentKey)) return false;
      if (effectiveDept !== 'all' && d.departmentKey !== effectiveDept) return false;
      return true;
    });

    const deptValues = summaryDepartments.map((d) => (isZh ? d.nameZh : d.nameEn));
    const orderedMonths = Array.from(
      new Set<string>([
        ...availableMonths,
        ...summaryDepartments.flatMap((d) =>
          d.monthly
            .map((m) => m.month)
            .filter((ym) => !hasDayBounds || (ym >= startMonthBound && ym <= endMonthBound)),
        ),
      ]),
    )
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b));
    const monthOrder = orderedMonths.map((m) => formatMonthFn(m));
    const quarterOrder = Array.from(new Set(orderedMonths.map(monthToQuarter)));
    const categoryOrder = CATEGORY_ORDER.map((c) => getCategoryLabelFn(c));
    const directionOrder = DIRECTION_ORDER.map((d) => dirLabels[d]);

    const referenceDate = datasetDateBounds.referenceDate;
    const operatingCatSet = new Set<SpendCategoryKey>(SPEND_CATEGORY_ORDER);
    const hasOperatingDataSourceRestriction = Boolean(
      effectivePermissions &&
        !effectivePermissions.isAdmin &&
        !effectivePermissions.isGuest &&
        effectivePermissions.dataSources &&
        (['collections', 'expenses', 'labor_cost'] as const).some((key) => {
          const perm = effectivePermissions.dataSources?.[key];
          return Boolean(perm && (!perm.allowed || perm.mode !== 'all'));
        }),
    );
    const deptsWithOperatingRecords = new Set<DepartmentKey>();
    for (const rec of dataset.records) {
      if (rec.isPeriodExpense || rec.departmentKey === NOVAPULSE_PERIOD_EXPENSE_POOL.key) continue;
      deptsWithOperatingRecords.add(rec.departmentKey);
    }

    const rows: Record<string, unknown>[] = [];
    for (const dept of summaryDepartments) {
      const deptLabel = isZh ? dept.nameZh : dept.nameEn;
      const parentOrg = isZh ? dept.parentOrgZh : dept.parentOrgEn;
      for (const m of dept.monthly) {
        if (!m.month) continue;
        if (hasDayBounds && (m.month < startMonthBound || m.month > endMonthBound)) continue;
        const monthLabel = formatMonthFn(m.month);
        const quarterLabel = monthToQuarter(m.month);

        const usePartialFromRecords =
          hasDayBounds &&
          !isCashflowDenied &&
          !hasOperatingDataSourceRestriction &&
          (detailScope === 'all' || cashflowAllowedSet.has(dept.departmentKey)) &&
          deptsWithOperatingRecords.has(dept.departmentKey) &&
          !isFullMonthInBounds(m.month, activeStartDate, activeEndDate, referenceDate);

        let attachedMonthlyMeta = false;
        const nextMonthlyMeta = () => {
          if (attachedMonthlyMeta) {
            return {
              periodExpenseExcludedCny: 0,
              forecastLaborDailyCny: 0,
            };
          }
          attachedMonthlyMeta = true;
          return {
            periodExpenseExcludedCny: r2(m.periodExpenseExcludedCny),
            forecastLaborDailyCny: r2(m.forecastLaborDailyCny),
          };
        };

        const pushRow = (entry: {
          direction: string;
          category: string;
          inflowAmount: number;
          outflowAmount: number;
          inTransitAmount: number;
          netAmount: number;
          grossAmount: number;
        }) => {
          rows.push({
            department: deptLabel,
            departmentKey: dept.departmentKey,
            parentOrgZh: dept.parentOrgZh,
            parentOrg,
            quarter: quarterLabel,
            month: monthLabel,
            direction: entry.direction,
            category: entry.category,
            dataOrigin: dept.dataOrigin,
            inflowAmount: entry.inflowAmount,
            outflowAmount: entry.outflowAmount,
            inTransitAmount: entry.inTransitAmount,
            netAmount: entry.netAmount,
            grossAmount: entry.grossAmount,
            ...nextMonthlyMeta(),
          });
        };

        if (usePartialFromRecords) {
          const monthEnd = getMonthEndIso(m.month);
          const boundStart = activeStartDate > `${m.month}-01` ? activeStartDate : `${m.month}-01`;
          const boundEnd = activeEndDate < monthEnd ? activeEndDate : monthEnd;
          let coll = 0;
          let inTransit = 0;
          const catSums = new Map<SpendCategoryKey, number>();
          for (const rec of dataset.records) {
            if (rec.departmentKey !== dept.departmentKey || rec.isPeriodExpense) continue;
            if (!rec.date || rec.date < boundStart || rec.date > boundEnd) continue;
            if (rec.direction === 'inflow') coll = r2(coll + rec.amountCny);
            else if (rec.direction === 'in_transit') inTransit = r2(inTransit + rec.amountCny);
            else if (rec.direction === 'outflow' && operatingCatSet.has(rec.categoryKey)) {
              catSums.set(rec.categoryKey, r2((catSums.get(rec.categoryKey) ?? 0) + rec.amountCny));
            }
          }
          if (coll !== 0) {
            pushRow({
              direction: dirLabels.inflow,
              category: getCategoryLabelFn('actual_collection'),
              inflowAmount: coll,
              outflowAmount: 0,
              inTransitAmount: 0,
              netAmount: coll,
              grossAmount: coll,
            });
          }
          if (inTransit !== 0) {
            pushRow({
              direction: dirLabels.in_transit,
              category: getCategoryLabelFn('planned_collection'),
              inflowAmount: 0,
              outflowAmount: 0,
              inTransitAmount: inTransit,
              netAmount: 0,
              grossAmount: inTransit,
            });
          }
          for (const [catKey, val] of catSums.entries()) {
            if (val === 0) continue;
            pushRow({
              direction: dirLabels.outflow,
              category: getCategoryLabelFn(catKey),
              inflowAmount: 0,
              outflowAmount: val,
              inTransitAmount: 0,
              netAmount: r2(-val),
              grossAmount: val,
            });
          }
          continue;
        }

        if (m.collectionCny !== 0) {
          pushRow({
            direction: dirLabels.inflow,
            category: getCategoryLabelFn('actual_collection'),
            inflowAmount: r2(m.collectionCny),
            outflowAmount: 0,
            inTransitAmount: 0,
            netAmount: r2(m.collectionCny),
            grossAmount: r2(m.collectionCny),
          });
        }

        if (m.inTransitCny !== 0) {
          pushRow({
            direction: dirLabels.in_transit,
            category: getCategoryLabelFn('planned_collection'),
            inflowAmount: 0,
            outflowAmount: 0,
            inTransitAmount: r2(m.inTransitCny),
            netAmount: 0,
            grossAmount: r2(m.inTransitCny),
          });
        }

        let emittedOutflow = 0;
        for (const catKey of CATEGORY_ORDER) {
          if (catKey === 'actual_collection' || catKey === 'planned_collection') continue;
          const val = m.byCategory[catKey] ?? 0;
          if (val === 0) continue;
          emittedOutflow = r2(emittedOutflow + val);
          pushRow({
            direction: dirLabels.outflow,
            category: getCategoryLabelFn(catKey),
            inflowAmount: 0,
            outflowAmount: r2(val),
            inTransitAmount: 0,
            netAmount: r2(-val),
            grossAmount: r2(val),
          });
        }

        if (emittedOutflow === 0 && m.spendCny !== 0) {
          pushRow({
            direction: dirLabels.outflow,
            category: getCategoryLabelFn('corp_advance_other'),
            inflowAmount: 0,
            outflowAmount: r2(m.spendCny),
            inTransitAmount: 0,
            netAmount: r2(-m.spendCny),
            grossAmount: r2(m.spendCny),
          });
        }
      }
    }

    const overrides: Record<string, TableColumnOverride> = {
      department: {
        labelZh: '组织',
        labelEn: 'Organization',
        type: 'org_hierarchy',
        valueOrder: deptValues,
        entityRelation: novapulseEntityRelation('department', {
          keyField: 'departmentKey',
          displayField: 'department',
        }),
        orgFieldGroup: buildOrgFieldGroup(sharedOrgHierarchyNodes),
      },
      departmentKey: { labelZh: '组织编码', labelEn: 'Org Key', isDimension: false, hiddenInDrilldown: true },
      parentOrgZh: { labelZh: '所属组织 (中文)', labelEn: 'Parent Org (ZH)', hiddenInDrilldown: true },
      parentOrg: { labelZh: '所属组织', labelEn: 'Parent Org' },
      category: { labelZh: '现金流/费用项', labelEn: 'Category', valueOrder: categoryOrder },
      direction: { labelZh: '收支方向', labelEn: 'Direction', valueOrder: directionOrder },
      quarter: { labelZh: '季度', labelEn: 'Quarter', valueOrder: quarterOrder },
      month: { labelZh: '月份', labelEn: 'Month', valueOrder: monthOrder },
      dataOrigin: { labelZh: '数据来源', labelEn: 'Data Origin' },
      inflowAmount: { labelZh: '实际回款 (¥)', labelEn: 'Actual Inflow (CNY)', format: 'number', sensitive: 'money' },
      outflowAmount: { labelZh: '支出占用 (¥)', labelEn: 'Outflow (CNY)', format: 'number', sensitive: 'money' },
      netAmount: { labelZh: '净现金流 (¥)', labelEn: 'Net Cashflow (CNY)', format: 'number', sensitive: 'money' },
      inTransitAmount: { labelZh: '在途/计划回款 (¥)', labelEn: 'In-Transit AR (CNY)', format: 'number', sensitive: 'money' },
      grossAmount: { labelZh: '汇总金额 (¥)', labelEn: 'Summary Amount (CNY)', format: 'number', sensitive: 'money' },
      periodExpenseExcludedCny: { labelZh: '已剔除期间费用 (¥)', labelEn: 'Period Expense Excluded (CNY)', format: 'number', sensitive: 'money' },
      forecastLaborDailyCny: { labelZh: '日均预测人力成本 (¥)', labelEn: 'Forecast Daily Labor (CNY)', format: 'number', sensitive: 'money' },
    };

    const schema = inferTableSchema(rows, overrides, locale);
    return {
      id: 'dept_monthly_summary',
      label: txt('部门月度汇总核对', 'Dept Monthly Summary'),
      labelZh: '部门月度汇总核对',
      labelEn: 'Dept Monthly Summary',
      title: txt('部门月度汇总核对透视', 'Dept Monthly Summary Pivot'),
      titleZh: '部门月度汇总核对透视',
      titleEn: 'Dept Monthly Summary Pivot',
      rows,
      schema,
      defaultDateField: 'month',
      defaultEntityKey: 'department',
      defaultValueField: 'netAmount',
    };
  })();

  const tables: TableDataset[] = [
    budgetReviewTable,
    projectsTable,
    collectionsTable,
    expensesTable,
    accountManagersTable,
    deptMonthlySummaryTable,
  ];

  let lifecycleStageAccessDeniedById: Record<string, boolean> | undefined;
  let lifecycleSnapshot: FunnelAnalysisSnapshot | undefined;

  if (includeLifecycleDataset) {
    const lifecycle = buildNovaPulseLifecycleDataset({
      dataset,
      effectivePermissions,
      allowedL1Keys: resolvedAllowedL1Keys,
      departmentOptions,
      departmentScope,
      dateRange,
      locale,
      getDepartmentLabel,
    });
    tables.unshift(lifecycle.table);
    lifecycleStageAccessDeniedById = lifecycle.stageAccessDeniedById;
    lifecycleSnapshot = lifecycle.snapshot;
  }

  for (const extra of extraTables) {
    if (!tables.some((t) => t.id === extra.id)) {
      tables.push(extra);
    }
  }

  const tablesById: Record<string, TableDataset> = Object.create(null);
  for (const t of tables) {
    tablesById[t.id] = t;
  }
  return {
    tables,
    tablesById,
    ...(lifecycleStageAccessDeniedById ? { lifecycleStageAccessDeniedById } : {}),
    ...(lifecycleSnapshot ? { lifecycleSnapshot } : {}),
  };
}

export function buildNovaPulseTableDatasets(
  params: BuildNovaPulseTableDatasetsParams,
): TableDataset[] {
  return [...buildNovaPulseTableRegistry(params).tables];
}
