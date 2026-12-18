import type { EffectiveDataSourcePermission, EffectivePermissionsResponse } from '@local-bi/contracts';
import type { OrgHierarchyFieldNode } from '@local-bi/ui-kit/table-schema';
import {
  NOVAPULSE_BUSINESS_UNITS,
  NOVAPULSE_L2_DEPARTMENTS,
  NOVAPULSE_PERIOD_EXPENSE_POOL,
  NOVAPULSE_RD_SOURCE_ORG,
  resolveCashflowItem,
  resolveDepartment,
  resolveL2Department,
} from '../../contracts/domain-taxonomy.ts';
import { buildNovaPulseOrgHierarchyNodes } from './table-registry.ts';
import {
  isL2SubDeptAllowed,
  isProjectAllowedByDataSource,
  isRecordAllowedByDataSource,
  parseVariableScope,
  scopeDatasetByVariableScope,
} from '../lib/permissions-scope.ts';
import { getAllPersonKeys } from './selectors.ts';
import type {
  AccountManagerMetric,
  BiDataset,
  CashflowRecord,
  DepartmentKey,
  DirectoryUserItem,
  PeopleCostCategoryKey,
  PersonRoleTag,
  ProjectItem,
  SpendCategoryKey,
} from './types.ts';

export interface PeopleTableRow {
  key: string;
  displayName: string;
  userId: string | null;
  departmentKey: DepartmentKey;
  departmentNameZh: string;
  departmentNameEn: string;
  l2DeptName: string | null;
  orgUnitId: string;
  orgUnitName: string;
  orgDisplayZh: string;
  orgDisplayEn: string;
  orgPathIds: readonly string[];
  orgNodeIds: readonly string[];
  rawLeafOrgIds?: readonly string[];
  roles: PersonRoleTag[];
  primaryRole: PersonRoleTag;
  laborCostHidden: boolean;
  totalCostCny: number | null;
  laborCostCny: number | null;
  rdManhourCostCny: number;
  travelAndReimbCostCny: number;
  ownedProjectCount: number;
  participatingProjectCount: number;
  associatedContractCny: number;
  associatedCollectionCny: number;
}

interface ParsedPersonTokens {
  full: string;
  fullLower: string;
  primary: string;
  secondary: string;
}

export function resolvePrimaryPersonRole(input: {
  readonly isPm: boolean;
  readonly isAm: boolean;
  readonly isRd: boolean;
}): PersonRoleTag {
  if (input.isPm) return 'delivery_pm';
  if (input.isAm) return 'account_manager';
  if (input.isRd) return 'rd_staff';
  return 'staff';
}

const r2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

function parsePersonTokens(raw: string): ParsedPersonTokens {
  const trimmed = raw.trim();
  const match = trimmed.match(/^(.+?)\s*[（(]([^）)]+)[）)]$/);
  if (!match) {
    const lower = trimmed.toLowerCase();
    return { full: trimmed, fullLower: lower, primary: lower, secondary: lower };
  }
  return {
    full: trimmed,
    fullLower: trimmed.toLowerCase(),
    primary: match[1]!.trim().toLowerCase(),
    secondary: match[2]!.trim().toLowerCase(),
  };
}

function personTokensMatch(a: ParsedPersonTokens, b: ParsedPersonTokens): boolean {
  if (!a.fullLower || !b.fullLower) return false;
  if (a.fullLower === b.fullLower) return true;
  if (a.primary && b.primary && a.primary === b.primary) return true;
  if (a.secondary && b.secondary && a.secondary === b.secondary) return true;
  if (a.fullLower === b.primary || a.fullLower === b.secondary) return true;
  if (b.fullLower === a.primary || b.fullLower === a.secondary) return true;
  return false;
}

function toPeopleCostBucket(cat: SpendCategoryKey): PeopleCostCategoryKey | null {
  if (cat === 'labor' || cat === 'severance') return 'labor';
  if (cat === 'rd_manhour') return 'rd_manhour';
  if (cat === 'direct_pay') return 'direct_pay';
  try {
    const spec = resolveCashflowItem(cat);
    if (spec.outflowBucket === 'exp_reimb') return 'employee_reimb';
  } catch {
    return null;
  }
  return null;
}

function extractDirectoryNameTokens(rawName: string): string[] {
  const trimmed = rawName.trim();
  if (!trimmed) return [];
  const tokens = new Set<string>([trimmed, trimmed.toLowerCase()]);
  const parenMatch = trimmed.match(/^(.+?)[（(]([^）)]+)[）)]\s*$/);
  if (parenMatch) {
    const base = parenMatch[1]?.trim() ?? '';
    const inner = parenMatch[2]?.trim() ?? '';
    if (base) {
      tokens.add(base);
      tokens.add(base.toLowerCase());
    }
    if (inner) {
      tokens.add(inner);
      tokens.add(inner.toLowerCase());
    }
  }
  return Array.from(tokens);
}

interface DirectoryIndex {
  byId: Map<string, DirectoryUserItem>;
  byName: Map<string, DirectoryUserItem | null>;
}

function expandUserIdVariants(raw?: string | null): string[] {
  const cleaned = raw?.trim();
  if (!cleaned) return [];
  const out = [cleaned];
  const sepIdx = cleaned.indexOf(':');
  if (sepIdx > 0 && sepIdx < cleaned.length - 1) {
    const bare = cleaned.slice(sepIdx + 1).trim();
    if (bare) out.push(bare);
  } else if (sepIdx === -1) {
    out.push(`feishu:${cleaned}`);
  }
  return out;
}

function buildDirectoryIndex(users?: readonly DirectoryUserItem[]): DirectoryIndex {
  const byId = new Map<string, DirectoryUserItem>();
  const byName = new Map<string, DirectoryUserItem | null>();
  if (!users || users.length === 0) return { byId, byName };

  for (const user of users) {
    const oid = user.open_id?.trim();
    const uid = user.userId?.trim();
    for (const variant of [...expandUserIdVariants(oid), ...expandUserIdVariants(uid)]) {
      if (!byId.has(variant)) byId.set(variant, user);
    }
    const identity = oid || uid || '';
    for (const tok of extractDirectoryNameTokens(user.name ?? '')) {
      const existing = byName.get(tok);
      if (existing === undefined) {
        byName.set(tok, user);
      } else if (existing !== null) {
        const existingId = existing.open_id?.trim() || existing.userId?.trim() || '';
        if (!existingId || !identity || existingId !== identity) {
          byName.set(tok, null);
        }
      }
    }
  }
  return { byId, byName };
}

function lookupDirectory(
  index: DirectoryIndex,
  query: { userId?: string | null; name?: string | null },
): DirectoryUserItem | undefined {
  for (const variant of expandUserIdVariants(query.userId)) {
    const hit = index.byId.get(variant);
    if (hit) return hit;
  }
  const rawName = query.name?.trim();
  if (rawName) {
    for (const tok of extractDirectoryNameTokens(rawName)) {
      const hit = index.byName.get(tok);
      if (hit === null) return undefined;
      if (hit) return hit;
    }
  }
  return undefined;
}

function isDataSourceDenied(perm: EffectiveDataSourcePermission | null | undefined): boolean {
  if (!perm) return false;
  return !perm.allowed || perm.mode === 'denied';
}

function isLaborPermScopedOutForPerson(
  eff: EffectivePermissionsResponse | null | undefined,
  departmentKey: DepartmentKey,
  l2DeptName: string | null,
): boolean {
  if (!eff || eff.isAdmin || eff.isGuest) return false;
  const probe: CashflowRecord = {
    id: '__probe_labor__',
    sourceTable: 'labor_cost',
    date: '',
    month: '',
    direction: 'outflow',
    categoryKey: 'labor',
    subCategory: '',
    departmentKey,
    l2DeptName,
    ownerL2DeptName: l2DeptName,
    costCenter: '',
    contractNo: null,
    projectName: '',
    counterparty: '',
    owner: '',
    amountCny: 0,
    isPeriodExpense: false,
    statusKey: '',
    dataOrigin: 'real',
  };
  return !isRecordAllowedByDataSource(probe, eff);
}

function isProjectCollectionAllowed(
  eff: EffectivePermissionsResponse | null | undefined,
  proj: ProjectItem,
): boolean {
  if (!eff || eff.isAdmin || eff.isGuest) return true;
  const probe: CashflowRecord = {
    id: '__probe_collection__',
    sourceTable: 'collections',
    date: '',
    month: '',
    direction: 'inflow',
    categoryKey: 'actual_collection',
    subCategory: '',
    departmentKey: proj.departmentKey,
    l2DeptName: proj.salesSubDept || null,
    ownerL2DeptName: proj.salesSubDept || null,
    costCenter: '',
    contractNo: proj.contractNo,
    projectName: proj.name,
    counterparty: proj.client,
    owner: proj.salesOwner,
    amountCny: 0,
    isPeriodExpense: false,
    statusKey: '',
    dataOrigin: proj.dataOrigin,
  };
  return isRecordAllowedByDataSource(probe, eff);
}

interface PersonAccumulator {
  key: string;
  tokens: ParsedPersonTokens;
  matchedAm: AccountManagerMetric | null;
  userId: string | null;
  isPm: boolean;
  isAm: boolean;
  hasVisibleActivity: boolean;
  deptFreq: Map<DepartmentKey, number>;
  l2DeptFreq: Map<string, number>;
  costCenterFreq: Map<string, number>;
  firstManagedDept: DepartmentKey | null;
  ownedProjectIds: Set<string>;
  associatedProjects: Map<string, ProjectItem>;
  laborCostCny: number;
  rdManhourCostCny: number;
  travelCostCny: number;
  reimbCostCny: number;
}

export function buildPeopleTableRows(
  dataset: BiDataset,
  effectivePermissions: EffectivePermissionsResponse | null | undefined,
  getDepartmentLabel: (key: DepartmentKey | 'all') => string,
  directoryUsers?: readonly DirectoryUserItem[],
): PeopleTableRow[] {
  const variableScope = parseVariableScope(effectivePermissions);
  const scopedDataset = scopeDatasetByVariableScope(dataset, effectivePermissions);

  const dsRestrictionActive = Boolean(
    effectivePermissions && !effectivePermissions.isAdmin && !effectivePermissions.isGuest,
  );
  const laborPerm = dsRestrictionActive
    ? effectivePermissions?.dataSources?.labor_cost
    : undefined;
  const contractsPerm = dsRestrictionActive
    ? effectivePermissions?.dataSources?.contracts
    : undefined;

  const laborDenied = dsRestrictionActive && isDataSourceDenied(laborPerm);
  const contractsDenied = dsRestrictionActive && isDataSourceDenied(contractsPerm);
  const hasPersonDsRestriction =
    dsRestrictionActive &&
    Boolean(
      effectivePermissions?.dataSources?.labor_cost ||
        effectivePermissions?.dataSources?.expenses ||
        effectivePermissions?.dataSources?.contracts,
    );

  const visibleProjects = scopedDataset.projects.filter((p) =>
    isProjectAllowedByDataSource(p, effectivePermissions),
  );
  const visibleRecords = scopedDataset.records.filter((r) =>
    isRecordAllowedByDataSource(r, effectivePermissions),
  );
  const visibleAccountManagers = contractsDenied
    ? []
    : scopedDataset.accountManagers.filter((am) =>
        isProjectAllowedByDataSource(
          {
            departmentKey: am.departmentKey,
            salesSubDept: am.l2DeptName || am.subDepartment || '',
          },
          effectivePermissions,
        ),
      );

  const canonicalKeys = getAllPersonKeys(scopedDataset);
  if (canonicalKeys.length === 0) return [];

  const accumulators: PersonAccumulator[] = canonicalKeys.map((key) => ({
    key,
    tokens: parsePersonTokens(key),
    matchedAm: null,
    userId: null,
    isPm: false,
    isAm: false,
    hasVisibleActivity: false,
    deptFreq: new Map<DepartmentKey, number>(),
    l2DeptFreq: new Map<string, number>(),
    costCenterFreq: new Map<string, number>(),
    firstManagedDept: null,
    ownedProjectIds: new Set<string>(),
    associatedProjects: new Map<string, ProjectItem>(),
    laborCostCny: 0,
    rdManhourCostCny: 0,
    travelCostCny: 0,
    reimbCostCny: 0,
  }));

  const byFullLower = new Map<string, PersonAccumulator>();
  const byPrimary = new Map<string, PersonAccumulator>();
  const bySecondary = new Map<string, PersonAccumulator>();
  for (const acc of accumulators) {
    if (acc.tokens.fullLower && !byFullLower.has(acc.tokens.fullLower)) {
      byFullLower.set(acc.tokens.fullLower, acc);
    }
    if (acc.tokens.primary && !byPrimary.has(acc.tokens.primary)) {
      byPrimary.set(acc.tokens.primary, acc);
    }
    if (acc.tokens.secondary && !bySecondary.has(acc.tokens.secondary)) {
      bySecondary.set(acc.tokens.secondary, acc);
    }
  }

  const findAccumulator = (rawName: string | null | undefined): PersonAccumulator | null => {
    const trimmed = rawName?.trim();
    if (!trimmed) return null;
    const tok = parsePersonTokens(trimmed);
    const direct =
      byFullLower.get(tok.fullLower) ??
      byPrimary.get(tok.primary) ??
      bySecondary.get(tok.secondary) ??
      byPrimary.get(tok.fullLower) ??
      bySecondary.get(tok.fullLower);
    if (direct) return direct;
    return accumulators.find((acc) => personTokensMatch(acc.tokens, tok)) ?? null;
  };

  for (const am of visibleAccountManagers) {
    const acc = findAccumulator(am.name);
    if (!acc) continue;
    acc.matchedAm = am;
    acc.isAm = true;
    if (!acc.userId && am.id) acc.userId = am.id;
    if (!contractsDenied) {
      acc.hasVisibleActivity = true;
    }
    if (am.l2DeptName?.trim()) {
      const l2 = am.l2DeptName.trim();
      acc.l2DeptFreq.set(l2, (acc.l2DeptFreq.get(l2) ?? 0) + 1);
    }
  }

  const projectByContract = new Map<string, ProjectItem>();
  for (const proj of visibleProjects) {
    const contractKey = proj.contractNo.trim() || proj.id;
    if (proj.contractNo.trim()) {
      projectByContract.set(proj.contractNo.trim(), proj);
    }

    const pmAcc = findAccumulator(proj.pm);
    if (pmAcc) {
      pmAcc.isPm = true;
      pmAcc.hasVisibleActivity = true;
      if (!pmAcc.userId && proj.pmUserId) pmAcc.userId = proj.pmUserId;
      if (!pmAcc.firstManagedDept) pmAcc.firstManagedDept = proj.departmentKey;
      pmAcc.deptFreq.set(proj.departmentKey, (pmAcc.deptFreq.get(proj.departmentKey) ?? 0) + 1);
      pmAcc.ownedProjectIds.add(contractKey);
      pmAcc.associatedProjects.set(contractKey, proj);
    }

    const salesAcc = findAccumulator(proj.salesOwner);
    if (salesAcc) {
      salesAcc.isAm = true;
      salesAcc.hasVisibleActivity = true;
      if (!salesAcc.userId && proj.salesOwnerUserId) salesAcc.userId = proj.salesOwnerUserId;
      if (!salesAcc.firstManagedDept) salesAcc.firstManagedDept = proj.departmentKey;
      salesAcc.deptFreq.set(
        proj.departmentKey,
        (salesAcc.deptFreq.get(proj.departmentKey) ?? 0) + 1,
      );
      salesAcc.ownedProjectIds.add(contractKey);
      salesAcc.associatedProjects.set(contractKey, proj);
    }
  }

  const matchRecordPerson = (rec: CashflowRecord): PersonAccumulator | null => {
    const byOwner = findAccumulator(rec.owner);
    if (byOwner) return byOwner;
    if (
      rec.categoryKey === 'employee_reimb' &&
      rec.counterparty &&
      rec.counterparty !== '员工国内报销'
    ) {
      return findAccumulator(rec.counterparty);
    }
    return null;
  };

  for (const rec of visibleRecords) {
    const acc = matchRecordPerson(rec);
    if (!acc) continue;
    acc.hasVisibleActivity = true;
    if (!acc.userId && rec.userId) acc.userId = rec.userId;

    if (rec.departmentKey !== 'rd_period_pool') {
      acc.deptFreq.set(rec.departmentKey, (acc.deptFreq.get(rec.departmentKey) ?? 0) + 1);
    }
    const l2Name = (rec.ownerL2DeptName || rec.l2DeptName || '').trim();
    if (l2Name) {
      acc.l2DeptFreq.set(l2Name, (acc.l2DeptFreq.get(l2Name) ?? 0) + 1);
    }
    if (rec.costCenter) {
      acc.costCenterFreq.set(rec.costCenter, (acc.costCenterFreq.get(rec.costCenter) ?? 0) + 1);
    }

    if (rec.direction !== 'outflow' || rec.isPeriodExpense) continue;

    const bucket = toPeopleCostBucket(rec.categoryKey);
    if (bucket === 'labor') {
      acc.laborCostCny = r2(acc.laborCostCny + rec.amountCny);
    } else if (bucket === 'rd_manhour') {
      acc.rdManhourCostCny = r2(acc.rdManhourCostCny + rec.amountCny);
    } else if (bucket === 'direct_pay') {
      acc.travelCostCny = r2(acc.travelCostCny + rec.amountCny);
    } else if (bucket === 'employee_reimb') {
      acc.reimbCostCny = r2(acc.reimbCostCny + rec.amountCny);
    }

    if (bucket && rec.contractNo) {
      const cNo = rec.contractNo.trim();
      const linkedProj = cNo ? projectByContract.get(cNo) : undefined;
      if (linkedProj) {
        acc.associatedProjects.set(cNo, linkedProj);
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
  for (const taxDept of dataset.meta.taxonomy?.departments ?? []) {
    if (taxDept.key) {
      deptLabelMap.set(taxDept.key, {
        zh: taxDept.labelZh || taxDept.key,
        en: taxDept.labelEn || taxDept.labelZh || taxDept.key,
      });
    }
  }
  for (const dept of dataset.departments) {
    if (dept.departmentKey) {
      deptLabelMap.set(dept.departmentKey, {
        zh: dept.nameZh || dept.departmentKey,
        en: dept.nameEn || dept.nameZh || dept.departmentKey,
      });
    }
  }

  const dirIndex = buildDirectoryIndex(directoryUsers);
  const deptTokenToKey = new Map<string, { key: DepartmentKey; zh: string; en: string }>();
  const registerDeptToken = (tok: string | null | undefined, entry: { key: DepartmentKey; zh: string; en: string }) => {
    const t = tok?.trim();
    if (!t) return;
    deptTokenToKey.set(t, entry);
    deptTokenToKey.set(t.toLowerCase(), entry);
  };
  for (const bu of NOVAPULSE_BUSINESS_UNITS) {
    const entry = { key: bu.key as DepartmentKey, zh: bu.labelZh, en: bu.labelEn };
    registerDeptToken(bu.key, entry);
    registerDeptToken(bu.canonicalId, entry);
    registerDeptToken(bu.sandboxDeptId, entry);
    registerDeptToken(bu.labelZh, entry);
    registerDeptToken(bu.labelEn, entry);
    for (const a of bu.sourceAliases) registerDeptToken(a, entry);
  }
  {
    const rdEntry = {
      key: NOVAPULSE_RD_SOURCE_ORG.key as DepartmentKey,
      zh: NOVAPULSE_RD_SOURCE_ORG.labelZh,
      en: NOVAPULSE_RD_SOURCE_ORG.labelEn,
    };
    registerDeptToken(NOVAPULSE_RD_SOURCE_ORG.key, rdEntry);
    registerDeptToken(NOVAPULSE_RD_SOURCE_ORG.canonicalId, rdEntry);
    registerDeptToken(NOVAPULSE_RD_SOURCE_ORG.sandboxDeptId, rdEntry);
    registerDeptToken(NOVAPULSE_RD_SOURCE_ORG.labelZh, rdEntry);
    registerDeptToken(NOVAPULSE_RD_SOURCE_ORG.labelEn, rdEntry);
    for (const a of NOVAPULSE_RD_SOURCE_ORG.sourceAliases) registerDeptToken(a, rdEntry);
  }
  for (const td of dataset.meta.taxonomy?.departments ?? []) {
    if (td.level === 2 || td.kind === 'l2_department') continue;
    const entry = {
      key: td.key as DepartmentKey,
      zh: td.labelZh || td.canonicalLabelZh || td.key,
      en: td.labelEn || td.labelZh || td.key,
    };
    registerDeptToken(td.key, entry);
    registerDeptToken(td.canonicalId, entry);
    registerDeptToken(td.code, entry);
    registerDeptToken(td.labelZh, entry);
    registerDeptToken(td.labelEn, entry);
    for (const a of td.aliases ?? []) registerDeptToken(a, entry);
  }
  for (const d of dataset.departments) {
    const entry = { key: d.departmentKey, zh: d.nameZh || d.departmentKey, en: d.nameEn || d.nameZh || d.departmentKey };
    registerDeptToken(d.departmentKey, entry);
    registerDeptToken(d.nameZh, entry);
    registerDeptToken(d.nameEn, entry);
  }

  const ORG_ROOT_SENTINEL_IDS = new Set(['dept_root', '0', 'dept_external']);
  const isOrgRootSentinel = (token: string | null | undefined): boolean => {
    const lower = token?.trim().toLowerCase() ?? '';
    return !lower || ORG_ROOT_SENTINEL_IDS.has(lower);
  };
  const nonSentinelToken = (token: string | null | undefined): string | null => {
    const trimmed = token?.trim() ?? '';
    return trimmed && !isOrgRootSentinel(trimmed) ? trimmed : null;
  };

  type DeptEntry = { key: DepartmentKey; zh: string; en: string };
  const l2TokenToParentEntry = new Map<string, { parent: DeptEntry; l2Label: string }>();
  const registerL2Token = (
    tok: string | null | undefined,
    parent: DeptEntry | undefined,
    l2Label: string,
  ) => {
    const t = nonSentinelToken(tok);
    if (!t || !parent) return;
    const val = { parent, l2Label };
    l2TokenToParentEntry.set(t, val);
    l2TokenToParentEntry.set(t.toLowerCase(), val);
  };
  for (const l2 of NOVAPULSE_L2_DEPARTMENTS) {
    const parent =
      deptTokenToKey.get(l2.l1Key) ??
      deptTokenToKey.get(l2.l1DeptId);
    registerL2Token(l2.key, parent, l2.labelZh);
    registerL2Token(l2.canonicalId, parent, l2.labelZh);
    registerL2Token(l2.labelZh, parent, l2.labelZh);
    registerL2Token(l2.labelEn, parent, l2.labelZh);
    for (const a of l2.sourceAliases) registerL2Token(a, parent, l2.labelZh);
  }
  for (const td of dataset.meta.taxonomy?.departments ?? []) {
    if ((td.level !== 2 && td.kind !== 'l2_department') || !td.parentDeptKey) continue;
    const parent =
      deptTokenToKey.get(td.parentDeptKey) ??
      deptTokenToKey.get(td.parentDeptKey.toLowerCase());
    const l2Label = td.labelZh || td.canonicalLabelZh || td.key;
    registerL2Token(td.key, parent, l2Label);
    registerL2Token(td.canonicalId, parent, l2Label);
    registerL2Token(td.code, parent, l2Label);
    registerL2Token(td.labelZh, parent, l2Label);
    registerL2Token(td.labelEn, parent, l2Label);
    for (const a of td.aliases ?? []) registerL2Token(a, parent, l2Label);
  }

  const tryMatchL1 = (token: string | null | undefined): DeptEntry | null => {
    const trimmed = nonSentinelToken(token);
    if (!trimmed) return null;
    const hit = deptTokenToKey.get(trimmed) ?? deptTokenToKey.get(trimmed.toLowerCase());
    if (hit) return hit;
    try {
      const res = resolveDepartment(trimmed);
      return {
        key: res.spec.key as DepartmentKey,
        zh: res.spec.labelZh,
        en: res.spec.labelEn,
      };
    } catch {
      return null;
    }
  };

  const tryMatchL2Parent = (
    token: string | null | undefined,
  ): { parent: DeptEntry; l2Label: string } | null => {
    const trimmed = nonSentinelToken(token);
    if (!trimmed) return null;
    const hit =
      l2TokenToParentEntry.get(trimmed) ?? l2TokenToParentEntry.get(trimmed.toLowerCase());
    if (hit) return hit;
    try {
      const l2Spec = resolveL2Department(trimmed);
      const parent = tryMatchL1(l2Spec.l1Key) ?? tryMatchL1(l2Spec.l1DeptId);
      if (parent) return { parent, l2Label: l2Spec.labelZh };
    } catch {}
    return null;
  };

  type ResolvedDirOrg = {
    entry: DeptEntry;
    l2Name: string | null;
    cleanPath: string[];
    resolvedL1Id: string | null;
    resolvedL2Id: string | null;
    strippedWrapperIds: readonly string[];
  };

  const resolveDirOrg = (dir: DirectoryUserItem): ResolvedDirOrg | null => {
    const rawPath = (dir.departmentPath ?? [])
      .map((s) => s.trim())
      .filter((s) => Boolean(s) && !isOrgRootSentinel(s));
    const explicitL2Name = nonSentinelToken(dir.l2DeptName);
    const rawDirL1Id = nonSentinelToken(dir.l1DeptId);
    const rawDirL2Id = nonSentinelToken(dir.l2DeptId);
    const rawDirPrimaryId = nonSentinelToken(dir.primaryDeptId);

    // 1) Try explicit L1 tokens, then scan departmentPath segments (stripping any company-root wrapper),
    //    then primaryDeptId.
    let l1Entry: DeptEntry | null =
      tryMatchL1(dir.l1DeptId) ?? tryMatchL1(dir.l1DeptName);
    let matchedL1PathIdx = -1;
    if (l1Entry) {
      matchedL1PathIdx = rawPath.findIndex(
        (seg) => tryMatchL1(seg)?.key === l1Entry!.key,
      );
    } else {
      for (let i = 0; i < rawPath.length; i += 1) {
        const hit = tryMatchL1(rawPath[i]);
        if (hit) {
          l1Entry = hit;
          matchedL1PathIdx = i;
          break;
        }
      }
      if (!l1Entry) {
        l1Entry = tryMatchL1(dir.primaryDeptId);
      }
    }

    if (l1Entry) {
      const isShifted = matchedL1PathIdx > 0;
      const cleanPath = matchedL1PathIdx >= 0 ? rawPath.slice(matchedL1PathIdx) : rawPath;
      const explicitL2MatchesL1 = Boolean(
        explicitL2Name && tryMatchL1(explicitL2Name)?.key === l1Entry.key,
      );
      // When a company-root wrapper was stripped (matchedL1PathIdx > 0) or explicitL2Name
      // itself names the L1 BU, ignore unshifted dir.l2DeptName and derive L2 from cleanPath.
      const derivedL2 =
        isShifted || explicitL2MatchesL1
          ? cleanPath.length >= 2
            ? (cleanPath[cleanPath.length - 1] ?? null)
            : null
          : explicitL2Name ??
            (cleanPath.length >= 2 ? (cleanPath[cleanPath.length - 1] ?? null) : null);

      const strippedWrapperIds: string[] = [];
      let resolvedL1Id: string | null = null;
      let resolvedL2Id: string | null = null;
      if (isShifted) {
        if (rawDirL1Id) strippedWrapperIds.push(rawDirL1Id);
        if (matchedL1PathIdx === 1) {
          resolvedL1Id = rawDirL2Id ?? (!derivedL2 ? rawDirPrimaryId : null);
          resolvedL2Id =
            derivedL2 && rawDirPrimaryId && rawDirPrimaryId !== resolvedL1Id
              ? rawDirPrimaryId
              : null;
        } else {
          if (rawDirL2Id) strippedWrapperIds.push(rawDirL2Id);
          resolvedL1Id = !derivedL2 ? rawDirPrimaryId : null;
          resolvedL2Id = derivedL2 ? rawDirPrimaryId : null;
        }
      } else {
        resolvedL1Id = rawDirL1Id ?? (!derivedL2 ? rawDirPrimaryId : null);
        resolvedL2Id = derivedL2
          ? (rawDirL2Id && rawDirL2Id !== resolvedL1Id
              ? rawDirL2Id
              : rawDirPrimaryId && rawDirPrimaryId !== resolvedL1Id
                ? rawDirPrimaryId
                : null)
          : null;
      }

      return {
        entry: l1Entry,
        l2Name: derivedL2,
        cleanPath,
        resolvedL1Id,
        resolvedL2Id,
        strippedWrapperIds,
      };
    }

    // 2) Try L2-to-parent-L1 taxonomy lookup before synthesizing a raw custom L1 fallback.
    //    Always match unambiguous L2 IDs (primaryDeptId / l2DeptId); only match bare L2 names
    //    when there is no distinct custom L1 department name (so custom BUs with generic sub-depts
    //    like "研发部" are not hijacked into another BU).
    const hasCustomL1Context = Boolean(
      nonSentinelToken(dir.l1DeptName) || rawPath.length >= 2,
    );
    const l2Candidates = hasCustomL1Context
      ? [rawDirL2Id, rawDirPrimaryId]
      : [rawDirL2Id, explicitL2Name, rawDirPrimaryId, ...rawPath];
    for (const cand of l2Candidates) {
      const l2Hit = tryMatchL2Parent(cand);
      if (l2Hit) {
        const resolvedL2Name = explicitL2Name ?? l2Hit.l2Label;
        return {
          entry: l2Hit.parent,
          l2Name: resolvedL2Name,
          cleanPath: [l2Hit.parent.zh, resolvedL2Name],
          resolvedL1Id: null,
          resolvedL2Id: rawDirL2Id ?? rawDirPrimaryId,
          strippedWrapperIds: rawDirL1Id ? [rawDirL1Id] : [],
        };
      }
    }

    // 3) Custom non-taxonomy department fallback ONLY when a real non-sentinel hierarchy exists.
    //    When upstream resolveDepartmentHierarchy stripped the entire chain as root
    //    (Array.isArray(departmentPath) with rawPath.length === 0 and no l1DeptName/l1DeptId),
    //    return null instead of turning an opaque parentDeptId===null root primaryDeptId into a BU.
    const rawL1Name = nonSentinelToken(dir.l1DeptName) ?? rawPath[0] ?? null;
    const rawL1Id =
      rawDirL1Id ??
      (!Array.isArray(dir.departmentPath) || rawPath.length > 0 ? rawDirPrimaryId : null);
    if (rawL1Name || rawL1Id) {
      const entry: DeptEntry = {
        key: (rawL1Id || rawL1Name!) as DepartmentKey,
        zh: rawL1Name || rawL1Id!,
        en: rawL1Name || rawL1Id!,
      };
      const derivedL2 =
        explicitL2Name ??
        (rawPath.length >= 2 ? (rawPath[rawPath.length - 1] ?? null) : null);
      return {
        entry,
        l2Name: derivedL2,
        cleanPath: rawPath,
        resolvedL1Id: rawL1Id,
        resolvedL2Id:
          derivedL2 && rawDirL2Id && rawDirL2Id !== rawL1Id
            ? rawDirL2Id
            : derivedL2 && rawDirPrimaryId && rawDirPrimaryId !== rawL1Id
              ? rawDirPrimaryId
              : null,
        strippedWrapperIds: [],
      };
    }
    return null;
  };

  const fallbackDept =
    scopedDataset.departments[0]?.departmentKey ??
    dataset.departments[0]?.departmentKey ??
    'unknown';

  const rows: PeopleTableRow[] = [];

  for (const acc of accumulators) {
    if (hasPersonDsRestriction) {
      if (laborDenied && contractsDenied) {
        const inRecords = visibleRecords.some((r) => matchRecordPerson(r) === acc);
        if (!inRecords) continue;
      } else if (!acc.hasVisibleActivity) {
        continue;
      }
    }

    const dirMatch = lookupDirectory(dirIndex, { userId: acc.userId, name: acc.key });
    const resolvedUserId =
      acc.userId ?? (dirMatch?.userId?.trim() || dirMatch?.open_id?.trim() || null);
    const dirOrg = dirMatch ? resolveDirOrg(dirMatch) : null;
    const dirDeptEntry = dirOrg?.entry ?? null;

    let departmentKey: DepartmentKey =
      dirDeptEntry?.key ?? acc.matchedAm?.departmentKey ?? fallbackDept;
    if (!dirDeptEntry && !acc.matchedAm) {
      if (acc.firstManagedDept) {
        departmentKey = acc.firstManagedDept;
      } else if (acc.deptFreq.size > 0) {
        let bestDept: DepartmentKey = fallbackDept;
        let bestCount = -1;
        for (const [dKey, count] of acc.deptFreq.entries()) {
          if (count > bestCount) {
            bestCount = count;
            bestDept = dKey;
          }
        }
        departmentKey = bestDept;
      }
    }

    const dirL2Name = dirOrg?.l2Name ?? null;
    const matchedAmMatchesDept = Boolean(
      acc.matchedAm && acc.matchedAm.departmentKey === departmentKey,
    );
    const matchedAmL2 = matchedAmMatchesDept
      ? acc.matchedAm?.l2DeptName?.trim() || null
      : null;

    // When Feishu org directory resolved the user's org (dirDeptEntry !== null), it is the
    // authoritative truth for the entire org path (both L1 and L2): never graft stale L2 from
    // matchedAm or historical records onto an L1-only Feishu user.
    let l2DeptName: string | null = dirDeptEntry
      ? (dirL2Name ?? null)
      : matchedAmL2;
    if (!dirDeptEntry && !l2DeptName && acc.l2DeptFreq.size > 0) {
      let bestL2Count = -1;
      for (const [name, count] of acc.l2DeptFreq.entries()) {
        if (count > bestL2Count) {
          bestL2Count = count;
          l2DeptName = name;
        }
      }
    }

    if (!variableScope.isWildcard) {
      const l1Allowed =
        variableScope.allowedL1Set.has(departmentKey) ||
        (departmentKey === 'rd_period_pool' && variableScope.allowedL1Set.has('rd_source_org'));
      if (!l1Allowed) continue;
      if (
        variableScope.hasL2Restrictions &&
        l2DeptName &&
        !isL2SubDeptAllowed(l2DeptName, departmentKey, effectivePermissions)
      ) {
        continue;
      }
    }

    let costCenter = '';
    if (acc.costCenterFreq.size > 0) {
      let bestCcCount = -1;
      for (const [cc, count] of acc.costCenterFreq.entries()) {
        if (count > bestCcCount) {
          bestCcCount = count;
          costCenter = cc;
        }
      }
    }

    const rawDirPrimaryRole =
      (dirMatch as { primaryRole?: string; attributes?: { primaryRole?: string } } | null)
        ?.primaryRole ??
      (dirMatch as { primaryRole?: string; attributes?: { primaryRole?: string } } | null)
        ?.attributes?.primaryRole;
    const explicitDirRole: PersonRoleTag | null =
      rawDirPrimaryRole === 'delivery_pm' ||
      rawDirPrimaryRole === 'account_manager' ||
      rawDirPrimaryRole === 'rd_staff' ||
      rawDirPrimaryRole === 'staff'
        ? rawDirPrimaryRole
        : null;

    const isRd =
      acc.rdManhourCostCny > 0 ||
      /产研|研发|产品/.test(costCenter) ||
      /产研|研发|产品/.test(l2DeptName ?? '');
    const primaryRole =
      explicitDirRole ??
      resolvePrimaryPersonRole({
        isPm: acc.isPm,
        isAm: acc.isAm,
        isRd,
      });
    const roles: PersonRoleTag[] = [primaryRole];

    const rowLaborDenied =
      laborDenied ||
      (dsRestrictionActive &&
        isLaborPermScopedOutForPerson(effectivePermissions, departmentKey, l2DeptName));

    const travelAndReimbCostCny = r2(acc.travelCostCny + acc.reimbCostCny);
    const nonLaborCostCny = r2(acc.rdManhourCostCny + travelAndReimbCostCny);
    const laborCostCny = rowLaborDenied ? null : r2(acc.laborCostCny);
    const totalCostCny = rowLaborDenied
      ? nonLaborCostCny > 0
        ? nonLaborCostCny
        : null
      : r2(acc.laborCostCny + nonLaborCostCny);

    let associatedContractCny = 0;
    let associatedCollectionCny = 0;
    for (const proj of acc.associatedProjects.values()) {
      associatedContractCny = r2(associatedContractCny + proj.contractAmountCny);
      if (isProjectCollectionAllowed(effectivePermissions, proj)) {
        associatedCollectionCny = r2(associatedCollectionCny + proj.actualCollectionCny);
      }
    }

    const metaLabel = deptLabelMap.get(departmentKey);
    const fallbackLabel = getDepartmentLabel(departmentKey);
    const departmentNameZh = dirDeptEntry?.zh ?? metaLabel?.zh ?? fallbackLabel;
    const departmentNameEn = dirDeptEntry?.en ?? metaLabel?.en ?? fallbackLabel;

    const l2CanonicalNodeId =
      l2DeptName &&
      l2DeptName.toLowerCase() !== departmentNameZh.toLowerCase() &&
      l2DeptName.toLowerCase() !== departmentNameEn.toLowerCase() &&
      l2DeptName.toLowerCase() !== departmentKey.toLowerCase()
        ? `l2:${departmentKey}:${l2DeptName}`
        : null;
    const matchedAmMatchesOrg =
      !dirDeptEntry &&
      matchedAmMatchesDept &&
      (l2CanonicalNodeId
        ? Boolean(matchedAmL2 && matchedAmL2.toLowerCase() === l2DeptName?.toLowerCase())
        : !matchedAmL2);

    const cleanDirPath = dirOrg?.cleanPath ?? [];
    const etlOrgPath = matchedAmMatchesOrg ? acc.matchedAm?.orgPath?.trim() || '' : '';
    const orgDisplayZh =
      cleanDirPath.length > 0
        ? cleanDirPath.join(' / ')
        : etlOrgPath ||
          (l2DeptName && l2DeptName !== departmentNameZh
            ? `${departmentNameZh} / ${l2DeptName}`
            : departmentNameZh);
    const orgDisplayEn =
      cleanDirPath.length > 0
        ? cleanDirPath.length === 1 && departmentNameEn
          ? departmentNameEn
          : cleanDirPath
              .map((seg, idx) => (idx === 0 && departmentNameEn ? departmentNameEn : seg))
              .join(' / ')
        : l2DeptName && l2DeptName !== departmentNameEn
          ? `${departmentNameEn} / ${l2DeptName}`
          : departmentNameEn;

    // Canonicalize orgUnitId to the orgTreeNodes ID so L1-only Feishu users match filters & group consistently.
    const orgUnitId = l2CanonicalNodeId ?? departmentKey;
    const strippedWrapperSet = new Set(
      (dirOrg?.strippedWrapperIds ?? []).map((id) => id.trim().toLowerCase()),
    );
    const dirL1IdTrimmed = dirOrg?.resolvedL1Id ?? '';
    const rawLeafCandidates = dirDeptEntry
      ? l2CanonicalNodeId
        ? [dirOrg?.resolvedL2Id, dirMatch?.primaryDeptId].filter(
            (v) => {
              const t = v?.trim();
              if (!t) return false;
              if (dirL1IdTrimmed && t === dirL1IdTrimmed) return false;
              if (strippedWrapperSet.has(t.toLowerCase())) return false;
              return true;
            },
          )
        : [dirOrg?.resolvedL1Id, dirMatch?.primaryDeptId].filter(
            (v) => {
              const t = v?.trim();
              return Boolean(t) && !strippedWrapperSet.has(t!.toLowerCase());
            },
          )
      : matchedAmMatchesOrg
        ? l2CanonicalNodeId
          ? [acc.matchedAm?.l2DeptId, acc.matchedAm?.orgUnitId].filter(
              (v) =>
                !acc.matchedAm?.l1DeptId?.trim() ||
                v?.trim() !== acc.matchedAm.l1DeptId.trim(),
            )
          : [acc.matchedAm?.orgUnitId, acc.matchedAm?.l1DeptId]
        : [];
    const rawLeafOrgIds = Array.from(
      new Set(
        rawLeafCandidates
          .map((v) => (typeof v === 'string' ? nonSentinelToken(v) : null))
          .filter((v): v is string => Boolean(v) && v !== departmentKey && v !== l2CanonicalNodeId),
      ),
    );
    const orgUnitName =
      cleanDirPath[cleanDirPath.length - 1] ??
      l2DeptName ??
      (matchedAmMatchesOrg ? acc.matchedAm?.orgUnitName?.trim() : null) ??
      departmentNameZh;

    const orgPathIds = Array.from(
      new Set(
        [
          departmentKey,
          ...(l2CanonicalNodeId ? [l2CanonicalNodeId] : []),
          ...(matchedAmMatchesOrg ? (acc.matchedAm?.orgPathIds ?? []) : []),
        ]
          .map((v) => nonSentinelToken(v))
          .filter((v): v is string => Boolean(v)),
      ),
    );
    const orgNodeIds = Array.from(
      new Set(
        (dirDeptEntry
          ? [
              departmentKey,
              l2CanonicalNodeId,
              dirOrg?.resolvedL1Id,
              dirOrg?.resolvedL2Id,
              dirMatch?.primaryDeptId,
              ...(dirMatch?.deptIds ?? []),
            ].filter((v) => {
              const t = typeof v === 'string' ? v.trim() : '';
              return Boolean(t) && !strippedWrapperSet.has(t.toLowerCase());
            })
          : [
              departmentKey,
              l2CanonicalNodeId,
              ...(matchedAmMatchesDept && acc.matchedAm?.l1DeptId
                ? [acc.matchedAm.l1DeptId]
                : []),
              ...(matchedAmMatchesOrg
                ? [
                    acc.matchedAm?.orgUnitId,
                    acc.matchedAm?.l2DeptId,
                    ...(acc.matchedAm?.orgPathIds ?? []),
                    ...(acc.matchedAm?.orgNodeIds ?? []),
                  ]
                : []),
            ]
        )
          .map((v) => (typeof v === 'string' ? nonSentinelToken(v) : null))
          .filter((v): v is string => Boolean(v)),
      ),
    );

    rows.push({
      key: acc.key,
      displayName: acc.key,
      userId: resolvedUserId,
      departmentKey,
      departmentNameZh,
      departmentNameEn,
      l2DeptName,
      orgUnitId,
      orgUnitName,
      orgDisplayZh,
      orgDisplayEn,
      orgPathIds,
      orgNodeIds,
      rawLeafOrgIds,
      roles,
      primaryRole: roles[0]!,
      laborCostHidden: rowLaborDenied,
      totalCostCny,
      laborCostCny,
      rdManhourCostCny: r2(acc.rdManhourCostCny),
      travelAndReimbCostCny,
      ownedProjectCount: acc.ownedProjectIds.size,
      participatingProjectCount: acc.associatedProjects.size,
      associatedContractCny,
      associatedCollectionCny,
    });
  }

  return rows;
}

export function buildPeopleOrgTreeNodes(
  rows: readonly PeopleTableRow[],
  dataset: BiDataset,
  locale: 'zh' | 'en',
  getDepartmentLabel: (key: DepartmentKey) => string,
  allowedDepts?: readonly DepartmentKey[],
): OrgHierarchyFieldNode[] {
  const baseNodes = buildNovaPulseOrgHierarchyNodes(dataset, locale, getDepartmentLabel, allowedDepts);
  const byId = new Map<string, OrgHierarchyFieldNode>();
  const out: OrgHierarchyFieldNode[] = [];
  for (const node of baseNodes) {
    const cloned: OrgHierarchyFieldNode = {
      ...node,
      aliases: node.aliases ? [...node.aliases] : undefined,
    };
    byId.set(cloned.id, cloned);
    out.push(cloned);
  }
  const mergeAliases = (nodeId: string, extraAliases: readonly string[]) => {
    if (extraAliases.length === 0) return;
    const idx = out.findIndex((n) => n.id === nodeId);
    if (idx < 0) return;
    const current = out[idx]!;
    const merged = Array.from(
      new Set([...(current.aliases ?? []), ...extraAliases].map((v) => v.trim()).filter(Boolean)),
    );
    const updated: OrgHierarchyFieldNode = { ...current, aliases: merged };
    out[idx] = updated;
    byId.set(nodeId, updated);
  };

  const isZh = locale === 'zh';
  const rowMeta = rows.map((row) => {
    const l1Id = row.departmentKey;
    const l2Name = row.l2DeptName?.trim() || '';
    const hasDistinctL2 = Boolean(
      l1Id &&
        l2Name &&
        l2Name.toLowerCase() !== row.departmentNameZh.toLowerCase() &&
        l2Name.toLowerCase() !== row.departmentNameEn.toLowerCase() &&
        l2Name.toLowerCase() !== l1Id.toLowerCase(),
    );
    return { row, l1Id, l2Name, hasDistinctL2 };
  });

  // Pass 1: materialize/enrich all L1 nodes first so their full alias set is known before L2 pass.
  for (const { row, l1Id, hasDistinctL2 } of rowMeta) {
    if (!l1Id) continue;
    const l1LeafAliases = !hasDistinctL2
      ? (row.rawLeafOrgIds ?? []).filter((id) => !id.trim().toLowerCase().startsWith('l2:'))
      : [];
    if (!byId.has(l1Id)) {
      const l1Label = isZh ? row.departmentNameZh : row.departmentNameEn;
      const l1Node: OrgHierarchyFieldNode = {
        id: l1Id,
        label: l1Label,
        labelZh: row.departmentNameZh,
        labelEn: row.departmentNameEn,
        parentId: null,
        level: 1,
        path: [l1Id],
        aliases: Array.from(
          new Set([l1Id, row.departmentNameZh, row.departmentNameEn, ...l1LeafAliases].filter(Boolean)),
        ),
      };
      byId.set(l1Id, l1Node);
      out.push(l1Node);
    } else if (l1LeafAliases.length > 0) {
      mergeAliases(l1Id, l1LeafAliases);
    }
  }

  // Collect all L1 canonical IDs, labels, and aliases (case-insensitive) so an L1 token can NEVER
  // cross-contaminate any L2 node's alias list.
  const allL1Tokens = new Set<string>();
  for (const node of out) {
    if (node.level !== 1 && node.parentId !== null) continue;
    for (const tok of [node.id, node.label, node.labelZh, node.labelEn, ...(node.aliases ?? [])]) {
      const normalized = tok?.trim().toLowerCase();
      if (normalized) allL1Tokens.add(normalized);
    }
  }

  // Pass 2: materialize/enrich all L2 nodes with L1-token filtering.
  for (const { row, l1Id, l2Name, hasDistinctL2 } of rowMeta) {
    if (!hasDistinctL2 || !l2Name) continue;
    const l2Id = `l2:${l1Id}:${l2Name}`;
    const l2LeafAliases = (row.rawLeafOrgIds ?? []).filter((id) => {
      const normalized = id.trim().toLowerCase();
      return Boolean(normalized) && !allL1Tokens.has(normalized);
    });
    if (!byId.has(l2Id)) {
      const parentLabel = isZh ? row.departmentNameZh : row.departmentNameEn;
      const l2Node: OrgHierarchyFieldNode = {
        id: l2Id,
        label: l2Name,
        labelZh: l2Name,
        labelEn: l2Name,
        fullLabel: `${parentLabel} / ${l2Name}`,
        parentId: l1Id,
        level: 2,
        path: [l1Id, l2Id],
        aliases: Array.from(
          new Set([l2Id, `${l1Id}::${l2Name}`, l2Name, ...l2LeafAliases].filter(Boolean)),
        ),
      };
      byId.set(l2Id, l2Node);
      out.push(l2Node);
    } else if (l2LeafAliases.length > 0) {
      mergeAliases(l2Id, l2LeafAliases);
    }
  }
  return out;
}
