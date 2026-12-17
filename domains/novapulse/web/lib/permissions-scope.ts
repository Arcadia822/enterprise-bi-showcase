import {
  isOrgFilterOperator,
  isOrgUserMatchMode,
  type FilterOperator,
} from '@local-bi/ui-kit/filters';
import {
  MAX_DATA_SOURCE_CONDITION_DEPTH,
  buildV3RlsOrgIndex,
  createCatalogOrgHierarchyMatcher,
  createV3RlsOrgHierarchyMatcher,
  evaluateV3RlsRow,
  type DataSourceFieldType,
  type DataSourceRowValue,
  type DomainPermissionPageMeta,
  type EffectiveDataSourcePermission,
  type EffectivePageVariablePermission,
  type EffectivePermissionsResponse,
  type PageVariableModeV2,
  type ResolvedDataSourceCondition,
  type ResolvedDataSourceExpressionClause,
} from '@local-bi/contracts';
import {
  NOVAPULSE_PERIOD_EXPENSE_POOL,
  NOVAPULSE_REGIONS,
  isSameDepartmentAsL1,
  resolveCashflowItem,
  resolveCity,
  resolveDepartment,
  resolveRegion,
} from '../../contracts/domain-taxonomy.ts';
import {
  NOVAPULSE_DATA_SOURCE_KEYS,
  NOVAPULSE_PERMISSION_DATA_SOURCES,
  NOVAPULSE_PERMISSION_DEPARTMENTS,
  NOVAPULSE_PERMISSION_ORG_NODES,
  NOVAPULSE_PERMISSION_PAGES,
  NOVAPULSE_PERMISSIONS_CATALOG,
  expandNovaPulseEnumFieldValues,
  isNovaPulseEnumField,
  type NovaPulseDataSourceKey,
} from '../../contracts/permissions.ts';
import type {
  AccountManagerMetric,
  BiDataset,
  BudgetReviewItem,
  CalendarNodeEvent,
  CashflowRecord,
  DepartmentKey,
  ProjectItem,
  RouteId,
} from '../data/types.ts';
export interface DepartmentOptionLike {
  readonly value: DepartmentKey | 'all';
  readonly label: string;
}

export interface ActiveFilterConditionLike {
  field: string;
  operator: FilterOperator;
  values: string[];
}

export interface ParsedVariableScope {
  readonly mode: 'all' | 'org_bound' | 'manual';
  readonly allowUnfilteredAll: boolean;
  readonly isWildcard: boolean;
  readonly allowedL1Keys: readonly DepartmentKey[];
  readonly allowedL1Set: ReadonlySet<string>;
  readonly explicitL1Set: ReadonlySet<string>;
  readonly ancestorL1Set?: ReadonlySet<string>;
  readonly allowedL2ByL1: ReadonlyMap<string, ReadonlySet<string>>;
  readonly hasL2Restrictions: boolean;
}

export interface ParsedEnumVariableScope {
  readonly mode: PageVariableModeV2;
  readonly allowUnfilteredAll: boolean;
  readonly isWildcard: boolean;
  readonly allowedValues: readonly string[];
  readonly allowedValueSet: ReadonlySet<string>;
}

export interface ParsedUserVariableScope {
  readonly mode: PageVariableModeV2;
  readonly allowUnfilteredAll: boolean;
  readonly isWildcard: boolean;
  readonly allowedValues: readonly string[];
  readonly allowedUserSet: ReadonlySet<string>;
}

const WILDCARD_PAGE_VARIABLE: EffectivePageVariablePermission = {
  mode: 'all',
  allowUnfilteredAll: true,
  allowedValues: ['*'],
};

const EMPTY_CLOSED_PAGE_VARIABLE: EffectivePageVariablePermission = {
  mode: 'manual',
  allowUnfilteredAll: false,
  allowedValues: [],
};

const PAGE_META_BY_ID = new Map<string, DomainPermissionPageMeta>();
const DERIVED_DETAIL_PARENT_PAGES = new Map<string, readonly string[]>();
for (const page of NOVAPULSE_PERMISSION_PAGES) {
  PAGE_META_BY_ID.set(page.id, page);
  if (page.derivedFromPages && page.derivedFromPages.length > 0) {
    DERIVED_DETAIL_PARENT_PAGES.set(page.id, page.derivedFromPages);
  }
}

const DEFAULT_ROUTE_PRIORITY: readonly RouteId[] = [
  'overview-today',
  'overview-month',
  'overview',
  'activities',
  'departments',
  'people-cost',
  'manager-efficiency',
  'projects',
  'clients',
  'dept-table',
  'people-table',
  'pivot',
  'funnel',
];

const ALWAYS_ALLOWED_ROUTES: ReadonlySet<RouteId> = new Set<RouteId>([
  'activities',
  'login',
  'status',
  'device',
]);

const L1_ALIAS_TO_KEY = new Map<string, string>();

export function resolveCanonicalL1Key(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return null;
  return L1_ALIAS_TO_KEY.get(trimmed) ?? null;
}
const L2_ALIAS_TO_META = new Map<string, { parentKey: string; l2Name: string }>();

export function resolveCanonicalL2Meta(
  raw: string | null | undefined,
): { readonly parentKey: string; readonly l2Name: string } | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return null;
  return L2_ALIAS_TO_META.get(trimmed) ?? null;
}

function registerCatalogDeptNode(node: {
  readonly key: string;
  readonly canonicalId: string;
  readonly label: { readonly zh: string; readonly en: string };
  readonly fullLabel?: { readonly zh: string; readonly en: string };
  readonly level: number;
  readonly parentKey?: string;
  readonly aliases?: readonly string[];
}): void {
  if (node.level === 1) {
    L1_ALIAS_TO_KEY.set(node.key.toLowerCase(), node.key);
    L1_ALIAS_TO_KEY.set(node.canonicalId.toLowerCase(), node.key);
    L1_ALIAS_TO_KEY.set(node.label.zh.toLowerCase(), node.key);
    L1_ALIAS_TO_KEY.set(node.label.en.toLowerCase(), node.key);
    for (const alias of node.aliases ?? []) {
      L1_ALIAS_TO_KEY.set(alias.toLowerCase(), node.key);
    }
  } else if (node.level === 2 && node.parentKey) {
    const meta = { parentKey: node.parentKey, l2Name: node.label.zh };
    L2_ALIAS_TO_META.set(node.key.toLowerCase(), meta);
    L2_ALIAS_TO_META.set(node.canonicalId.toLowerCase(), meta);
    L2_ALIAS_TO_META.set(node.label.zh.toLowerCase(), meta);
    L2_ALIAS_TO_META.set(node.label.en.toLowerCase(), meta);
    if (node.fullLabel) {
      L2_ALIAS_TO_META.set(node.fullLabel.zh.toLowerCase(), meta);
      L2_ALIAS_TO_META.set(node.fullLabel.en.toLowerCase(), meta);
    }
    for (const alias of node.aliases ?? []) {
      L2_ALIAS_TO_META.set(alias.toLowerCase(), meta);
    }
  }
}

for (const dept of NOVAPULSE_PERMISSION_DEPARTMENTS) {
  registerCatalogDeptNode(dept);
}
for (const node of NOVAPULSE_PERMISSION_ORG_NODES) {
  registerCatalogDeptNode(node);
}

const NOVAPULSE_STATIC_ORG_INDEX = buildV3RlsOrgIndex(NOVAPULSE_PERMISSIONS_CATALOG);
const BASE_ORG_HIERARCHY_MATCHER = createCatalogOrgHierarchyMatcher(NOVAPULSE_PERMISSIONS_CATALOG);
const ORG_HIERARCHY_MATCHER = createV3RlsOrgHierarchyMatcher(NOVAPULSE_STATIC_ORG_INDEX, {
  baseCatalogMatcher: BASE_ORG_HIERARCHY_MATCHER,
});

const DS_FIELD_TYPE_BY_DS = new Map<string, Map<string, DataSourceFieldType>>();
for (const ds of NOVAPULSE_PERMISSION_DATA_SOURCES) {
  const fieldMap = new Map<string, DataSourceFieldType>();
  for (const field of ds.fields ?? []) {
    fieldMap.set(field.key, field.type);
    for (const legacyKey of field.legacyKeys ?? []) {
      const trimmed = legacyKey.trim();
      if (trimmed && !fieldMap.has(trimmed)) {
        fieldMap.set(trimmed, field.type);
      }
    }
  }
  if (ds.key === 'contracts' && !fieldMap.has('owner')) {
    // CBI-69 backward compatibility: composite `owner` alias matches AM or PM on contracts (parity with PROJECTS_SCHEMA_COLS).
    fieldMap.set('owner', 'user_id');
  }
  DS_FIELD_TYPE_BY_DS.set(ds.key, fieldMap);
}

export function createDefaultEffectivePermissions(opts?: {
  userId?: string;
  isAdmin?: boolean;
  isGuest?: boolean;
  permHash?: string;
  policyRevision?: number;
}): EffectivePermissionsResponse {
  const isGuest = Boolean(opts?.isGuest);
  const isAdmin = !isGuest && Boolean(opts?.isAdmin);
  return {
    ok: true,
    userId: opts?.userId ?? '',
    isAdmin,
    isGuest,
    loginAllowed: isAdmin,
    permHash: opts?.permHash ?? '',
    policyRevision: opts?.policyRevision ?? 0,
    allowedPages: isAdmin ? ['*'] : ['activities'],
    variables: isAdmin
      ? {
          mode: 'all',
          allowUnfilteredAll: true,
          allowedValues: ['*'],
        }
      : {
          mode: 'manual',
          allowUnfilteredAll: false,
          allowedValues: [],
        },
    dataSources: isAdmin
      ? {}
      : Object.fromEntries(
          NOVAPULSE_DATA_SOURCE_KEYS.map((key) => [
            key,
            { allowed: false, mode: 'denied', allowedValues: [] },
          ]),
        ),
  };
}

export function isPageAllowed(
  route: RouteId,
  eff: EffectivePermissionsResponse | null | undefined,
): boolean {
  // CBI-123: NovaPulse BI /reports is offlined; legacy role configs mentioning 'reports' must never expose it.
  if ((route as string) === 'reports') {
    return false;
  }
  if (route === 'permissions') {
    return eff?.isAdmin === true && eff?.isGuest !== true;
  }
  if (
    ALWAYS_ALLOWED_ROUTES.has(route) ||
    (eff?.defaultLandingRoute && route === eff.defaultLandingRoute)
  ) {
    return true;
  }
  if (!eff) {
    return true;
  }
  if (eff.isAdmin || eff.isGuest) {
    return true;
  }
  if (Array.isArray(eff.hiddenPages) && eff.hiddenPages.some((h) => h.pageId === route)) {
    return false;
  }
  const hasWildcardPages = eff.allowedPages.includes('*');
  if (!hasWildcardPages && !eff.allowedPages.includes(route)) {
    return false;
  }

  const pageVarsEntry = eff.pageVariables?.[route];
  if (pageVarsEntry && typeof pageVarsEntry === 'object') {
    const pageMeta = PAGE_META_BY_ID.get(route);
    const optionalVarKeys = new Set(
      (pageMeta?.headerBindings ?? [])
        .filter((hb) => hb.requiredForVisibility === false)
        .map((hb) => hb.variableKey),
    );
    for (const [varKey, varPerm] of Object.entries(pageVarsEntry)) {
      if (!varPerm || optionalVarKeys.has(varKey)) continue;
      const vals = Array.isArray(varPerm.allowedValues) ? varPerm.allowedValues : [];
      if (varPerm.mode !== 'all' && !vals.includes('*') && vals.length === 0) {
        return false;
      }
    }
  }

  if (hasWildcardPages) {
    const derivedParents = DERIVED_DETAIL_PARENT_PAGES.get(route);
    if (
      derivedParents &&
      derivedParents.length > 0 &&
      ((eff.hiddenPages && eff.hiddenPages.length > 0) || eff.pageVariables)
    ) {
      const anyParentAllowed = derivedParents.some((p) => isPageAllowed(p as RouteId, eff));
      if (!anyParentAllowed) {
        return false;
      }
    }
  }

  return true;
}

export function getFirstAllowedRoute(
  eff: EffectivePermissionsResponse | null | undefined,
): RouteId {
  for (const r of DEFAULT_ROUTE_PRIORITY) {
    if (isPageAllowed(r, eff)) {
      return r;
    }
  }
  return 'activities';
}

const LEVEL_PREFIX_TOKEN_RE = /^l([2-9]|\d{2,}):([^:]+):(.+)$/i;

function parseLevelPrefixedOrgToken(
  token: string,
): { readonly level: number; readonly parentKey: string; readonly subPath: string } | null {
  const match = LEVEL_PREFIX_TOKEN_RE.exec(token.trim());
  if (!match) return null;
  const level = Number(match[1]);
  const rawParent = match[2]!.trim();
  const rawTail = match[3]!.trim();
  if (!rawParent || !rawTail || !Number.isFinite(level) || level < 2) return null;
  const parentKey = L1_ALIAS_TO_KEY.get(rawParent.toLowerCase()) ?? rawParent;
  const segs = rawTail
    .split(':')
    .map((s) => s.trim())
    .filter(Boolean);
  if (segs.length === 0) return null;
  return { level, parentKey, subPath: segs.join('::') };
}

export function extractCompositeSubOrgPath(params: {
  readonly departmentKey?: string | null;
  readonly orgPath?: string | null;
  readonly l2DeptName?: string | null;
  readonly l3DeptName?: string | null;
  readonly fallbackSubDept?: string | null;
}): string {
  const rawDept = (params.departmentKey ?? '').trim();
  const normalizedL1 =
    rawDept === 'rd_period_pool'
      ? 'rd_source_org'
      : (L1_ALIAS_TO_KEY.get(rawDept.toLowerCase()) ?? rawDept);

  const isSameAsL1 = (seg: string): boolean => {
    const trimmed = seg.trim();
    if (!trimmed || trimmed === '未标注') return true;
    if (!normalizedL1 || normalizedL1 === 'all' || normalizedL1 === 'unknown') return false;
    return (
      L1_ALIAS_TO_KEY.get(trimmed.toLowerCase()) === normalizedL1 ||
      isSameDepartmentAsL1(trimmed, normalizedL1) ||
      (rawDept === 'rd_period_pool' && trimmed === '产研期间费用归集')
    );
  };

  const cleanSegs = (rawSegs: readonly string[]): string[] => {
    const out: string[] = [];
    for (const raw of rawSegs) {
      const trimmed = raw.trim();
      if (!trimmed || trimmed === '未标注') continue;
      if (out.length === 0 && isSameAsL1(trimmed)) continue;
      if (out.length > 0 && out[out.length - 1]!.toLowerCase() === trimmed.toLowerCase()) continue;
      out.push(trimmed);
    }
    return out;
  };

  const rawOrgPath = (params.orgPath ?? '').trim();
  if (rawOrgPath.includes('/')) {
    const parts = rawOrgPath
      .split('/')
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length >= 2) {
      const subSegs = cleanSegs(parts.slice(1));
      if (subSegs.length > 0) {
        return subSegs.join('::');
      }
      return '';
    }
  }

  const explicitRawSegs: string[] = [];
  for (const fieldVal of [params.l2DeptName ?? '', params.l3DeptName ?? '']) {
    const trimmed = fieldVal.trim();
    if (!trimmed) continue;
    if (trimmed.includes('::')) {
      explicitRawSegs.push(...trimmed.split('::'));
    } else if (trimmed.includes('/')) {
      explicitRawSegs.push(...trimmed.split('/'));
    } else {
      explicitRawSegs.push(trimmed);
    }
  }
  const explicitSegs = cleanSegs(explicitRawSegs);
  if (explicitSegs.length > 0) {
    return explicitSegs.join('::');
  }

  const rawFallback = (params.fallbackSubDept ?? '').trim();
  if (!rawFallback || isSameAsL1(rawFallback)) {
    return '';
  }
  const splitFallback = rawFallback.includes('::')
    ? rawFallback.split('::')
    : rawFallback.includes('/')
      ? rawFallback.split('/')
      : [rawFallback];
  const fallbackSegs = cleanSegs(splitFallback);
  return fallbackSegs.join('::');
}

function parseDeptValues(rawValues: readonly string[]): {
  isWildcard: boolean;
  allowedL1Keys: DepartmentKey[];
  allowedL1Set: Set<string>;
  explicitL1Set: Set<string>;
  allowedL2ByL1: Map<string, Set<string>>;
  unmappedTokens: Set<string>;
} {
  const allowedL1Keys: DepartmentKey[] = [];
  const allowedL1Set = new Set<string>();
  const explicitL1Set = new Set<string>();
  const allowedL2ByL1 = new Map<string, Set<string>>();
  const unmappedTokens = new Set<string>();

  const addL1 = (key: string, explicit = true) => {
    if (!key) return;
    if (explicit) {
      explicitL1Set.add(key);
    }
    if (!allowedL1Set.has(key)) {
      allowedL1Set.add(key);
      allowedL1Keys.push(key);
    }
  };

  const addL2 = (parentKey: string, l2Name: string) => {
    addL1(parentKey, false);
    let set = allowedL2ByL1.get(parentKey);
    if (!set) {
      set = new Set<string>();
      allowedL2ByL1.set(parentKey, set);
    }
    set.add(l2Name);
  };

  let isWildcard = false;
  for (const raw of rawValues) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    if (trimmed === '*') {
      isWildcard = true;
      continue;
    }
    const lower = trimmed.toLowerCase();
    const directL2Meta = L2_ALIAS_TO_META.get(lower);
    if (directL2Meta) {
      addL2(directL2Meta.parentKey, directL2Meta.l2Name);
      continue;
    }

    const levelToken = parseLevelPrefixedOrgToken(trimmed);
    if (levelToken) {
      const canonSub = canonicalizeCompositeL2Path(levelToken.subPath, levelToken.parentKey);
      if (
        !canonSub ||
        L1_ALIAS_TO_KEY.get(canonSub.toLowerCase()) === levelToken.parentKey ||
        isSameDepartmentAsL1(canonSub, levelToken.parentKey)
      ) {
        addL1(levelToken.parentKey);
      } else {
        addL2(levelToken.parentKey, canonSub);
      }
      continue;
    }

    const sepIdx = trimmed.indexOf('::');
    if (sepIdx > 0) {
      const rawParent = trimmed.slice(0, sepIdx).trim();
      const rawL2 = trimmed.slice(sepIdx + 2).trim();
      const headL2Meta = L2_ALIAS_TO_META.get(rawParent.toLowerCase());
      if (headL2Meta) {
        addL2(headL2Meta.parentKey, rawL2 ? `${headL2Meta.l2Name}::${rawL2}` : headL2Meta.l2Name);
        continue;
      }
      const normalizedParent = L1_ALIAS_TO_KEY.get(rawParent.toLowerCase()) ?? rawParent;
      if (
        rawL2 &&
        L1_ALIAS_TO_KEY.get(rawL2.toLowerCase()) !== normalizedParent &&
        !isSameDepartmentAsL1(rawL2, normalizedParent)
      ) {
        const l2Meta =
          L2_ALIAS_TO_META.get(`${normalizedParent}::${rawL2}`.toLowerCase()) ??
          L2_ALIAS_TO_META.get(rawL2.toLowerCase());
        if (l2Meta && l2Meta.parentKey === normalizedParent) {
          addL2(l2Meta.parentKey, l2Meta.l2Name);
        } else {
          addL2(normalizedParent, canonicalizeCompositeL2Path(rawL2, normalizedParent));
        }
      } else {
        addL1(normalizedParent);
      }
      continue;
    }

    const l1Key = L1_ALIAS_TO_KEY.get(lower);
    if (l1Key) {
      addL1(l1Key);
      continue;
    }

    unmappedTokens.add(lower);
    addL1(trimmed);
  }

  return { isWildcard, allowedL1Keys, allowedL1Set, explicitL1Set, allowedL2ByL1, unmappedTokens };
}

function normalizePageVariablePermission(
  perm: EffectivePageVariablePermission,
): EffectivePageVariablePermission {
  const allowUnfilteredAll = perm.allowUnfilteredAll !== false;
  const rawValues = Array.isArray(perm.allowedValues) ? perm.allowedValues : [];
  if (perm.mode === 'all' || rawValues.includes('*')) {
    return {
      mode: 'all',
      allowUnfilteredAll,
      allowedValues: ['*'],
      ...(perm.dynamicBinding ? { dynamicBinding: perm.dynamicBinding } : null),
      ...(perm.orgBindingMode ? { orgBindingMode: perm.orgBindingMode } : null),
      ...(perm.orgTreeMode ? { orgTreeMode: perm.orgTreeMode } : null),
    };
  }
  const seen = new Set<string>();
  const cleaned: string[] = [];
  for (const val of rawValues) {
    if (typeof val !== 'string') continue;
    const trimmed = val.trim();
    if (trimmed && !seen.has(trimmed)) {
      seen.add(trimmed);
      cleaned.push(trimmed);
    }
  }
  return {
    mode: perm.mode === 'dynamic' ? 'dynamic' : 'manual',
    allowUnfilteredAll,
    allowedValues: cleaned,
    ...(perm.dynamicBinding ? { dynamicBinding: perm.dynamicBinding } : null),
    ...(perm.orgBindingMode ? { orgBindingMode: perm.orgBindingMode } : null),
    ...(perm.orgTreeMode ? { orgTreeMode: perm.orgTreeMode } : null),
  };
}

function mapLegacyOrgDeptVariable(
  eff: EffectivePermissionsResponse,
): EffectivePageVariablePermission {
  const vars = eff.variables;
  if (!vars) {
    return WILDCARD_PAGE_VARIABLE;
  }
  const mappedMode: PageVariableModeV2 = vars.mode === 'org_bound' ? 'dynamic' : vars.mode;
  return normalizePageVariablePermission({
    mode: mappedMode,
    allowUnfilteredAll: vars.allowUnfilteredAll,
    allowedValues: vars.allowedValues,
    ...(vars.orgBindingMode ? { orgBindingMode: vars.orgBindingMode } : null),
    ...(vars.orgTreeMode ? { orgTreeMode: vars.orgTreeMode } : null),
  });
}

function isAncestorsAndSubtreePageVariable(perm: EffectivePageVariablePermission): boolean {
  return (
    perm.orgTreeMode === 'ancestors_self_and_descendants' ||
    perm.dynamicBinding === 'user.orgAncestorsAndSubtree' ||
    (perm.mode === 'dynamic' && !perm.orgBindingMode && !perm.dynamicBinding)
  );
}

function unionEffectivePageVariablePermissions(
  perms: readonly EffectivePageVariablePermission[],
): EffectivePageVariablePermission {
  if (perms.length === 0) {
    return EMPTY_CLOSED_PAGE_VARIABLE;
  }
  if (perms.length === 1) {
    return normalizePageVariablePermission(perms[0]!);
  }
  const normalized = perms.map((p) => normalizePageVariablePermission(p));
  const allowUnfilteredAll = normalized.some((p) => p.allowUnfilteredAll === true);
  if (normalized.some((p) => p.mode === 'all' || p.allowedValues.includes('*'))) {
    return {
      mode: 'all',
      allowUnfilteredAll,
      allowedValues: ['*'],
    };
  }
  const allDynamic = normalized.every((p) => p.mode === 'dynamic');
  const anyAncestorsAndSubtree = normalized.some(isAncestorsAndSubtreePageVariable);
  const seen = new Set<string>();
  const mergedValues: string[] = [];
  const pushVal = (val: string) => {
    if (!seen.has(val)) {
      seen.add(val);
      mergedValues.push(val);
    }
  };
  for (const perm of normalized) {
    const isThisAncestors = isAncestorsAndSubtreePageVariable(perm);
    for (const val of perm.allowedValues) {
      pushVal(val);
      // When unioning an `ancestors_self_and_descendants` branch with a manual or subtree branch
      // that grants a full L1 subtree (e.g. 'china'), expand that L1's descendants explicitly so
      // ancestor-vs-sibling disambiguation never narrows the full-subtree grant.
      if (anyAncestorsAndSubtree && !isThisAncestors) {
        const l1Key = L1_ALIAS_TO_KEY.get(val.trim().toLowerCase());
        if (l1Key) {
          for (const node of NOVAPULSE_PERMISSION_ORG_NODES) {
            if (node.parentKey === l1Key) {
              pushVal(node.key);
            }
          }
        }
      }
    }
  }
  const allSelfAndDescendants =
    allDynamic &&
    normalized.every(
      (p) =>
        p.orgTreeMode === 'self_and_descendants' ||
        p.orgBindingMode === 'self_and_descendants' ||
        p.dynamicBinding === 'user.orgSubtree',
    );
  const sharedOrgTreeMode = anyAncestorsAndSubtree
    ? ('ancestors_self_and_descendants' as const)
    : allSelfAndDescendants
      ? ('self_and_descendants' as const)
      : undefined;
  return {
    mode: anyAncestorsAndSubtree || allDynamic ? 'dynamic' : 'manual',
    allowUnfilteredAll,
    allowedValues: mergedValues,
    ...(sharedOrgTreeMode === 'self_and_descendants'
      ? { orgBindingMode: 'self_and_descendants' as const, dynamicBinding: 'user.orgSubtree' as const }
      : null),
    ...(sharedOrgTreeMode ? { orgTreeMode: sharedOrgTreeMode } : null),
  };
}

export function resolveDetailParentRoute(
  route: RouteId,
  returnRoute?: RouteId | null,
  eff?: EffectivePermissionsResponse | null,
): RouteId {
  const parents = DERIVED_DETAIL_PARENT_PAGES.get(route);
  if (!parents || parents.length === 0) {
    return route;
  }
  if (eff?.pageVariables && Object.prototype.hasOwnProperty.call(eff.pageVariables, route)) {
    return route;
  }
  if (returnRoute && parents.includes(returnRoute)) {
    if (!eff || isPageAllowed(returnRoute, eff)) {
      return returnRoute;
    }
  }
  if (eff) {
    const firstAllowedParent = parents.find((p) => isPageAllowed(p as RouteId, eff));
    if (firstAllowedParent) {
      return firstAllowedParent as RouteId;
    }
    return route;
  }
  return (parents[0] as RouteId) ?? route;
}

export function resolvePageVariablePermission(
  eff: EffectivePermissionsResponse | null | undefined,
  pageId: RouteId | string | undefined,
  varKey: string,
): EffectivePageVariablePermission {
  if (!eff || eff.isAdmin || eff.isGuest) {
    return WILDCARD_PAGE_VARIABLE;
  }

  const pageVarsMap = eff.pageVariables;
  if (pageId && pageVarsMap && typeof pageVarsMap === 'object') {
    if (Object.prototype.hasOwnProperty.call(pageVarsMap, pageId)) {
      const pageEntry = pageVarsMap[pageId];
      if (pageEntry && Object.prototype.hasOwnProperty.call(pageEntry, varKey) && pageEntry[varKey]) {
        return normalizePageVariablePermission(pageEntry[varKey]!);
      }
      return WILDCARD_PAGE_VARIABLE;
    }

    const parentPages = DERIVED_DETAIL_PARENT_PAGES.get(pageId);
    if (parentPages && parentPages.length > 0) {
      const hasWildcardPages = eff.allowedPages.includes('*');
      const allowedPresentParents = parentPages.filter(
        (parentId) =>
          (hasWildcardPages || eff.allowedPages.includes(parentId)) &&
          Object.prototype.hasOwnProperty.call(pageVarsMap, parentId),
      );
      const candidateParents =
        allowedPresentParents.length > 0
          ? allowedPresentParents
          : parentPages.filter((parentId) =>
              Object.prototype.hasOwnProperty.call(pageVarsMap, parentId),
            );
      if (candidateParents.length > 0) {
        const parentPerms = candidateParents.map((parentId) => {
          const entry = pageVarsMap[parentId];
          if (entry && Object.prototype.hasOwnProperty.call(entry, varKey) && entry[varKey]) {
            return normalizePageVariablePermission(entry[varKey]!);
          }
          return WILDCARD_PAGE_VARIABLE;
        });
        return unionEffectivePageVariablePermissions(parentPerms);
      }
    }

    if (Object.prototype.hasOwnProperty.call(pageVarsMap, '*')) {
      const wildcardEntry = pageVarsMap['*'];
      if (
        wildcardEntry &&
        Object.prototype.hasOwnProperty.call(wildcardEntry, varKey) &&
        wildcardEntry[varKey]
      ) {
        return normalizePageVariablePermission(wildcardEntry[varKey]!);
      }
      return WILDCARD_PAGE_VARIABLE;
    }

    if (ALWAYS_ALLOWED_ROUTES.has(pageId as RouteId)) {
      return varKey === 'org_dept' ? mapLegacyOrgDeptVariable(eff) : WILDCARD_PAGE_VARIABLE;
    }

    if (eff.allowedPages.includes('*') || eff.allowedPages.includes(pageId)) {
      return WILDCARD_PAGE_VARIABLE;
    }

    return EMPTY_CLOSED_PAGE_VARIABLE;
  }

  return varKey === 'org_dept' ? mapLegacyOrgDeptVariable(eff) : WILDCARD_PAGE_VARIABLE;
}

export function resolveEffectiveOrgDeptVariable(
  eff: EffectivePermissionsResponse | null | undefined,
  pageId?: RouteId | string,
): EffectivePageVariablePermission {
  return resolvePageVariablePermission(eff, pageId, 'org_dept');
}

export function projectEffectivePermissionsForPage<
  T extends EffectivePermissionsResponse | null | undefined,
>(eff: T, pageId: RouteId | string | undefined): T {
  if (!eff || !pageId || eff.isAdmin || eff.isGuest || !eff.pageVariables) {
    return eff;
  }
  const resolvedOrg = resolveEffectiveOrgDeptVariable(eff, pageId);
  const legacyMode: EffectivePermissionsResponse['variables']['mode'] =
    resolvedOrg.mode === 'dynamic' ? 'org_bound' : resolvedOrg.mode;
  const inferredOrgTreeMode =
    resolvedOrg.orgTreeMode ??
    (resolvedOrg.dynamicBinding === 'user.orgAncestorsAndSubtree' ||
    (resolvedOrg.mode === 'dynamic' &&
      !resolvedOrg.orgBindingMode &&
      !resolvedOrg.dynamicBinding)
      ? ('ancestors_self_and_descendants' as const)
      : undefined);
  return {
    ...eff,
    variables: {
      mode: legacyMode,
      allowUnfilteredAll: resolvedOrg.allowUnfilteredAll,
      allowedValues: resolvedOrg.allowedValues,
      ...(resolvedOrg.orgBindingMode ? { orgBindingMode: resolvedOrg.orgBindingMode } : null),
      ...(inferredOrgTreeMode ? { orgTreeMode: inferredOrgTreeMode } : null),
    },
  };
}

export function parseVariableScope(
  eff: EffectivePermissionsResponse | null | undefined,
  pageId?: RouteId | string,
): ParsedVariableScope {
  if (!eff || eff.isAdmin || eff.isGuest) {
    return {
      mode: 'all',
      allowUnfilteredAll: true,
      isWildcard: true,
      allowedL1Keys: [],
      allowedL1Set: new Set(),
      explicitL1Set: new Set(),
      allowedL2ByL1: new Map(),
      hasL2Restrictions: false,
    };
  }

  const fromPerPageVars = Boolean(eff.pageVariables && pageId);
  const vars = resolveEffectiveOrgDeptVariable(eff, pageId);
  const legacyMode: ParsedVariableScope['mode'] =
    vars.mode === 'dynamic' ? 'org_bound' : vars.mode;
  const allowUnfilteredAll = vars.allowUnfilteredAll !== false;
  if (vars.mode === 'all' || vars.allowedValues.includes('*')) {
    return {
      mode: legacyMode,
      allowUnfilteredAll,
      isWildcard: true,
      allowedL1Keys: [],
      allowedL1Set: new Set(),
      explicitL1Set: new Set(),
      allowedL2ByL1: new Map(),
      hasL2Restrictions: false,
    };
  }

  const parsed = parseDeptValues(vars.allowedValues);
  const isAncestorsAndSubtree =
    vars.orgTreeMode === 'ancestors_self_and_descendants' ||
    vars.dynamicBinding === 'user.orgAncestorsAndSubtree' ||
    (fromPerPageVars &&
      vars.mode === 'dynamic' &&
      !vars.orgBindingMode &&
      !vars.dynamicBinding) ||
    (!fromPerPageVars &&
      Boolean(eff.pageVariables) &&
      eff.variables.mode === 'org_bound' &&
      !eff.variables.orgBindingMode &&
      Object.values(eff.pageVariables ?? {}).some((pv) => {
        const org = pv?.org_dept;
        return Boolean(
          org &&
            (org.orgTreeMode === 'ancestors_self_and_descendants' ||
              org.dynamicBinding === 'user.orgAncestorsAndSubtree' ||
              (org.mode === 'dynamic' && !org.orgBindingMode && !org.dynamicBinding)),
        );
      }));
  const explicitL1Set = new Set<string>(parsed.explicitL1Set);
  const ancestorL1Set = new Set<string>();
  if (isAncestorsAndSubtree) {
    // When orgTreeMode is 'ancestors_self_and_descendants' and allowedValues includes both an L1 ancestor
    // (e.g. 'china') and a child L2 (e.g. 'china::华东大区'), keep 'china' selectable in L1 options and
    // allow L1-only rows of 'china', without falsely unlocking sibling L2s (e.g. 'china::华南大区').
    for (const l1Key of parsed.explicitL1Set) {
      if (parsed.allowedL2ByL1.has(l1Key)) {
        explicitL1Set.delete(l1Key);
        ancestorL1Set.add(l1Key);
      }
    }
  }
  return {
    mode: legacyMode,
    allowUnfilteredAll,
    isWildcard: parsed.isWildcard,
    allowedL1Keys: parsed.allowedL1Keys,
    allowedL1Set: parsed.allowedL1Set,
    explicitL1Set,
    ancestorL1Set,
    allowedL2ByL1: parsed.allowedL2ByL1,
    hasL2Restrictions: parsed.allowedL2ByL1.size > 0,
  };
}

export function parseEnumVariableScope(
  eff: EffectivePermissionsResponse | null | undefined,
  pageId?: RouteId | string,
  varKey = 'region',
): ParsedEnumVariableScope {
  if (!eff || eff.isAdmin || eff.isGuest) {
    return {
      mode: 'all',
      allowUnfilteredAll: true,
      isWildcard: true,
      allowedValues: [],
      allowedValueSet: new Set(),
    };
  }

  const perm = resolvePageVariablePermission(eff, pageId, varKey);
  const allowUnfilteredAll = perm.allowUnfilteredAll !== false;
  if (perm.mode === 'all' || perm.allowedValues.includes('*')) {
    return {
      mode: 'all',
      allowUnfilteredAll,
      isWildcard: true,
      allowedValues: [],
      allowedValueSet: new Set(),
    };
  }

  const allowedValueSet = new Set<string>();
  const allowedValues: string[] = [];
  for (const raw of perm.allowedValues) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    allowedValues.push(trimmed);
    if (varKey === 'region') {
      for (const expanded of buildNovaPulseRegionRowValues(trimmed)) {
        allowedValueSet.add(expanded.toLowerCase());
      }
    } else {
      allowedValueSet.add(trimmed.toLowerCase());
    }
  }

  return {
    mode: perm.mode,
    allowUnfilteredAll,
    isWildcard: false,
    allowedValues,
    allowedValueSet,
  };
}

function normalizeUserMatchTokens(rawValues: readonly string[]): Set<string> {
  const out = new Set<string>();
  for (const raw of rawValues) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const lower = trimmed.toLowerCase();
    out.add(lower);
    if (lower.startsWith('feishu:')) {
      const stripped = lower.slice('feishu:'.length).trim();
      if (stripped) {
        out.add(stripped);
      }
    }
  }
  return out;
}

function matchesAllowedUserSet(
  allowedUserSet: ReadonlySet<string>,
  candidates: readonly (string | null | undefined)[],
): boolean {
  if (allowedUserSet.size === 0) {
    return false;
  }
  for (const raw of candidates) {
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const lower = trimmed.toLowerCase();
    if (allowedUserSet.has(lower)) {
      return true;
    }
    if (lower.startsWith('feishu:')) {
      const stripped = lower.slice('feishu:'.length).trim();
      if (stripped && allowedUserSet.has(stripped)) {
        return true;
      }
    }
  }
  return false;
}

export function parseUserVariableScope(
  eff: EffectivePermissionsResponse | null | undefined,
  pageId?: RouteId | string,
  varKey = 'owner_user',
): ParsedUserVariableScope {
  if (!eff || eff.isAdmin || eff.isGuest) {
    return {
      mode: 'all',
      allowUnfilteredAll: true,
      isWildcard: true,
      allowedValues: [],
      allowedUserSet: new Set(),
    };
  }

  const perm = resolvePageVariablePermission(eff, pageId, varKey);
  const allowUnfilteredAll = perm.allowUnfilteredAll !== false;
  if (perm.mode === 'all' || perm.allowedValues.includes('*')) {
    return {
      mode: 'all',
      allowUnfilteredAll,
      isWildcard: true,
      allowedValues: [],
      allowedUserSet: new Set(),
    };
  }

  const allowedValues = perm.allowedValues.map((v) => v.trim()).filter((v) => v.length > 0);
  const allowedUserSet = normalizeUserMatchTokens(allowedValues);

  return {
    mode: perm.mode,
    allowUnfilteredAll,
    isWildcard: false,
    allowedValues,
    allowedUserSet,
  };
}

export function filterDepartmentOptionsByScope<T extends DepartmentOptionLike>(
  options: readonly T[],
  eff: EffectivePermissionsResponse | null | undefined,
  pageId?: RouteId | string,
): readonly T[] {
  const scope = parseVariableScope(eff, pageId);
  const nonAll = options.filter((opt) => opt.value !== 'all');
  const filteredNonAll = scope.isWildcard
    ? nonAll
    : nonAll.filter((opt) => scope.allowedL1Set.has(opt.value));

  if (!scope.allowUnfilteredAll) {
    return filteredNonAll;
  }
  const allOpt = options.find((opt) => opt.value === 'all');
  return allOpt ? [allOpt, ...filteredNonAll] : filteredNonAll;
}

export function getAllowedL1KeysFromScope(
  options: readonly DepartmentOptionLike[],
  eff: EffectivePermissionsResponse | null | undefined,
  pageId?: RouteId | string,
): DepartmentKey[] {
  const fromOpts = filterDepartmentOptionsByScope(options, eff, pageId)
    .filter((o) => o.value !== 'all')
    .map((o) => o.value);
  if (fromOpts.length > 0) {
    return fromOpts;
  }
  const scope = parseVariableScope(eff, pageId);
  return [...scope.allowedL1Keys];
}

export function clampDepartmentScope(
  requested: DepartmentKey | 'all',
  options: readonly DepartmentOptionLike[],
  eff: EffectivePermissionsResponse | null | undefined,
  pageId?: RouteId | string,
): DepartmentKey | 'all' {
  const scope = parseVariableScope(eff, pageId);
  const allowedKeys = getAllowedL1KeysFromScope(options, eff, pageId);

  if (!scope.allowUnfilteredAll) {
    if (requested !== 'all' && allowedKeys.includes(requested)) {
      return requested;
    }
    return allowedKeys[0] ?? 'all';
  }

  if (requested === 'all') {
    return 'all';
  }
  if (allowedKeys.includes(requested)) {
    return requested;
  }
  return allowedKeys.length === 1 ? allowedKeys[0]! : 'all';
}

function normalizeL2Token(rawSubDept: string, parentL1Key?: string): string {
  const trimmed = rawSubDept.trim();
  if (!trimmed) return '';
  if (parentL1Key) {
    const compositeMeta = L2_ALIAS_TO_META.get(`${parentL1Key}::${trimmed}`.toLowerCase());
    if (compositeMeta) {
      return compositeMeta.l2Name;
    }
  }
  const meta = L2_ALIAS_TO_META.get(trimmed.toLowerCase());
  if (meta && (!parentL1Key || meta.parentKey === parentL1Key)) {
    return meta.l2Name;
  }
  return trimmed;
}

function canonicalizeCompositeL2Path(rawL2: string, parentL1Key?: string): string {
  const trimmed = rawL2.trim();
  if (!trimmed) return '';
  const exactNorm = normalizeL2Token(trimmed, parentL1Key);
  if (exactNorm !== trimmed) {
    return exactNorm;
  }
  const sepIdx = trimmed.indexOf('::');
  if (sepIdx > 0) {
    const head = trimmed.slice(0, sepIdx).trim();
    const tail = trimmed.slice(sepIdx + 2).trim();
    if (head && tail) {
      const normHead = normalizeL2Token(head, parentL1Key);
      return `${normHead}::${tail}`;
    }
  }
  return trimmed;
}

function matchesAllowedL2Set(
  allowedL2: ReadonlySet<string>,
  subDept: string,
  parentL1Key?: string,
): boolean {
  if (allowedL2.has(subDept)) {
    return true;
  }
  const trimmedSub = subDept.trim();
  const subLower = trimmedSub.toLowerCase();
  const l1PrefixLower = parentL1Key ? `${parentL1Key.trim().toLowerCase()}::` : '';
  const strippedSub =
    l1PrefixLower && subLower.startsWith(l1PrefixLower)
      ? trimmedSub.slice(l1PrefixLower.length).trim()
      : trimmedSub;
  const canonicalSub = canonicalizeCompositeL2Path(strippedSub, parentL1Key);
  if (allowedL2.has(strippedSub) || allowedL2.has(canonicalSub)) {
    return true;
  }
  const strippedLower = strippedSub.toLowerCase();
  const canonicalLower = canonicalSub.toLowerCase();
  const sepIdx = strippedSub.indexOf('::');
  if (sepIdx > 0) {
    const head = strippedSub.slice(0, sepIdx).trim();
    if (head) {
      const normalizedHead = normalizeL2Token(head, parentL1Key);
      if (allowedL2.has(head) || allowedL2.has(normalizedHead)) {
        return true;
      }
    }
  }
  for (const allowed of allowedL2) {
    const allowedCanonical = canonicalizeCompositeL2Path(allowed, parentL1Key);
    const allowedLower = allowedCanonical.trim().toLowerCase();
    if (!allowedLower) continue;
    if (
      subLower === allowedLower ||
      strippedLower === allowedLower ||
      canonicalLower === allowedLower
    ) {
      return true;
    }
    const prefix = `${allowedLower}::`;
    if (
      subLower.startsWith(prefix) ||
      strippedLower.startsWith(prefix) ||
      canonicalLower.startsWith(prefix)
    ) {
      return true;
    }
    if (l1PrefixLower) {
      const qualifiedPrefix = `${l1PrefixLower}${allowedLower}::`;
      if (subLower.startsWith(qualifiedPrefix) || canonicalLower.startsWith(qualifiedPrefix)) {
        return true;
      }
    }
  }
  return false;
}

export function isL2SubDeptAllowed(
  subDeptName: string,
  parentL1Key: string | undefined,
  eff: EffectivePermissionsResponse | null | undefined,
  opts?: { readonly allowL1AttributedFallback?: boolean; readonly pageId?: RouteId | string },
): boolean {
  const scope = parseVariableScope(eff, opts?.pageId);
  if (scope.isWildcard) {
    return true;
  }
  const trimmed = subDeptName.trim();
  const normalizedL1ForCheck = parentL1Key === 'rd_period_pool' ? 'rd_source_org' : parentL1Key;
  const isUnassignedOrParentLabel =
    !trimmed ||
    trimmed === '未标注' ||
    (Boolean(normalizedL1ForCheck && normalizedL1ForCheck !== 'all') &&
      L1_ALIAS_TO_KEY.get(trimmed.toLowerCase()) === normalizedL1ForCheck);

  if (parentL1Key && parentL1Key !== 'all') {
    if (parentL1Key === 'rd_period_pool') {
      if (!scope.allowedL1Set.has('rd_period_pool') && !scope.allowedL1Set.has('rd_source_org')) {
        return false;
      }
      const hasRdExplicit =
        scope.explicitL1Set.has('rd_period_pool') || scope.explicitL1Set.has('rd_source_org');
      if (hasRdExplicit) {
        return true;
      }
      const rdAllowedL2 =
        scope.allowedL2ByL1.get('rd_source_org') ?? scope.allowedL2ByL1.get('rd_period_pool');
      if (!rdAllowedL2 || rdAllowedL2.size === 0) {
        return true;
      }
      if (isUnassignedOrParentLabel) {
        return Boolean(
          opts?.allowL1AttributedFallback ||
            scope.ancestorL1Set?.has('rd_source_org') ||
            scope.ancestorL1Set?.has('rd_period_pool'),
        );
      }
      return matchesAllowedL2Set(rdAllowedL2, trimmed, 'rd_source_org');
    }

    if (!scope.allowedL1Set.has(parentL1Key)) {
      return false;
    }
    if (scope.explicitL1Set.has(parentL1Key)) {
      return true;
    }
    const allowedL2 = scope.allowedL2ByL1.get(parentL1Key);
    if (!allowedL2 || allowedL2.size === 0) {
      return true;
    }
    if (isUnassignedOrParentLabel) {
      return Boolean(opts?.allowL1AttributedFallback || scope.ancestorL1Set?.has(parentL1Key));
    }
    return matchesAllowedL2Set(allowedL2, trimmed, parentL1Key);
  }
  if (isUnassignedOrParentLabel) {
    return opts?.allowL1AttributedFallback
      ? scope.allowedL1Set.size > 0
      : !scope.hasL2Restrictions ||
          scope.explicitL1Set.size > 0 ||
          (scope.ancestorL1Set?.size ?? 0) > 0;
  }
  for (const l1Key of scope.allowedL1Set) {
    if (scope.explicitL1Set.has(l1Key)) {
      return true;
    }
    const allowedL2 = scope.allowedL2ByL1.get(l1Key);
    if (!allowedL2 || allowedL2.size === 0 || matchesAllowedL2Set(allowedL2, trimmed, l1Key)) {
      return true;
    }
  }
  return false;
}

export function enforceRequiredDeptConditions<T extends ActiveFilterConditionLike>(
  nextConditions: readonly T[],
  allowedL1Keys: readonly DepartmentKey[],
  eff: EffectivePermissionsResponse | null | undefined,
  pageId?: RouteId | string,
): T[] {
  const scope = parseVariableScope(eff, pageId);
  const allowedSet = new Set<string>(
    allowedL1Keys.length > 0 ? allowedL1Keys : scope.allowedL1Keys,
  );

  const out: T[] = [];
  let deptCond: T | null = null;

  const formatSubPathOrgToken = (l1Key: string, subPath: string): string => {
    const segs = subPath
      .split('::')
      .map((s) => s.trim())
      .filter(Boolean);
    if (segs.length === 0) return l1Key;
    return `l${segs.length + 1}:${l1Key}:${segs.join(':')}`;
  };

  const resolveDefaultAllowedOrgToken = (l1Key: string | undefined): string | undefined => {
    if (!l1Key) return undefined;
    if (scope.hasL2Restrictions && !scope.explicitL1Set.has(l1Key)) {
      const l2Set = scope.allowedL2ByL1.get(l1Key);
      const firstL2 = l2Set ? Array.from(l2Set)[0] : undefined;
      if (firstL2) {
        return formatSubPathOrgToken(l1Key, firstL2);
      }
    }
    return l1Key;
  };

  const expandAndFilterDeptValues = (
    values: readonly string[],
    operator: FilterOperator,
  ): string[] => {
    if (scope.isWildcard) return [...values];
    if (allowedSet.size === 0) return [];

    const outVals: string[] = [];
    const pushUnique = (val: string) => {
      if (val && !outVals.includes(val)) outVals.push(val);
    };

    for (const v of values) {
      const trimmed = v.trim();
      if (!trimmed) continue;

      const aliasKey = L1_ALIAS_TO_KEY.get(trimmed.toLowerCase());
      const resolvedL1Key = allowedSet.has(trimmed)
        ? trimmed
        : aliasKey && allowedSet.has(aliasKey)
          ? aliasKey
          : null;

      if (resolvedL1Key) {
        const isL2OnlyL1 =
          scope.hasL2Restrictions &&
          !scope.explicitL1Set.has(resolvedL1Key) &&
          scope.allowedL2ByL1.has(resolvedL1Key);

        if (isL2OnlyL1 && operator === 'org_self_and_descendants') {
          for (const l2Name of scope.allowedL2ByL1.get(resolvedL1Key) ?? []) {
            pushUnique(formatSubPathOrgToken(resolvedL1Key, l2Name));
          }
          continue;
        }
        if (isL2OnlyL1 && operator === 'org_exact' && !scope.ancestorL1Set?.has(resolvedL1Key)) {
          continue;
        }
        pushUnique(trimmed);
        continue;
      }

      const levelToken = parseLevelPrefixedOrgToken(trimmed);
      if (levelToken) {
        if (
          allowedSet.has(levelToken.parentKey) &&
          isL2SubDeptAllowed(levelToken.subPath, levelToken.parentKey, eff, { pageId })
        ) {
          pushUnique(trimmed);
        }
        continue;
      }

      const sepIdx = trimmed.indexOf('::');
      if (sepIdx > 0) {
        const rawParent = trimmed.slice(0, sepIdx).trim();
        const rawL2 = trimmed.slice(sepIdx + 2).trim();
        const parentKey = L1_ALIAS_TO_KEY.get(rawParent.toLowerCase()) ?? rawParent;
        if (
          rawL2 &&
          allowedSet.has(parentKey) &&
          isL2SubDeptAllowed(rawL2, parentKey, eff, { pageId })
        ) {
          pushUnique(trimmed);
        }
      }
    }

    return outVals;
  };

  for (const cond of nextConditions) {
    if (cond.field === 'department') {
      if (cond.operator === 'org_matches_user') {
        if (!scope.isWildcard && allowedSet.size === 0) {
          continue;
        }
        const rawMode = cond.values[0]?.trim() ?? '';
        if (!isOrgUserMatchMode(rawMode)) {
          continue;
        }
        deptCond = { ...cond, values: [rawMode] };
        continue;
      }
      if (scope.isWildcard && scope.allowUnfilteredAll) {
        deptCond = cond;
        continue;
      }
      const validValues = expandAndFilterDeptValues(cond.values, cond.operator);
      if (cond.operator === 'not' || cond.operator === 'not_in') {
        if (!scope.allowUnfilteredAll) {
          const fallback = Array.from(allowedSet)[0];
          if (fallback) {
            deptCond = { ...cond, operator: 'in', values: [fallback] };
          }
        } else if (allowedSet.size > 0) {
          if (validValues.length > 0) {
            deptCond = { ...cond, values: validValues };
          }
        } else if (scope.isWildcard) {
          deptCond = cond;
        }
      } else if (
        validValues.length > 0 ||
        (cond.values.length === 0 &&
          isOrgFilterOperator(cond.operator) &&
          (scope.isWildcard || allowedSet.size > 0))
      ) {
        deptCond = { ...cond, values: validValues };
      }
      continue;
    }

    if (cond.field === 'subDept' && scope.hasL2Restrictions) {
      const validL2 = cond.values.filter((v) =>
        isL2SubDeptAllowed(v, undefined, eff, { pageId }),
      );
      if (validL2.length > 0) {
        out.push({ ...cond, values: validL2 });
      }
      continue;
    }

    out.push(cond);
  }

  if (!scope.allowUnfilteredAll) {
    const defaultL1 = allowedL1Keys[0] ?? scope.allowedL1Keys[0];
    if (deptCond && deptCond.values.length > 0) {
      out.unshift(deptCond);
    } else if (
      deptCond &&
      (deptCond.operator === 'org_exact' || deptCond.operator === 'org_self_and_descendants')
    ) {
      const defaultOrgToken = resolveDefaultAllowedOrgToken(defaultL1);
      if (defaultOrgToken) {
        out.unshift({ ...deptCond, values: [defaultOrgToken] });
      }
    } else if (defaultL1) {
      out.unshift({ field: 'department', operator: 'in', values: [defaultL1] } as T);
    }
  } else if (
    deptCond &&
    (deptCond.values.length > 0 ||
      (isOrgFilterOperator(deptCond.operator) && deptCond.operator !== 'org_matches_user'))
  ) {
    out.unshift(deptCond);
  }

  return out;
}

function getDataSourcePerm(
  eff: EffectivePermissionsResponse | null | undefined,
  dsKey: NovaPulseDataSourceKey,
): EffectiveDataSourcePermission | null {
  if (!eff || eff.isAdmin || eff.isGuest) {
    return null;
  }
  const dsMap = eff.dataSources;
  if (!dsMap || !Object.prototype.hasOwnProperty.call(dsMap, dsKey)) {
    return null;
  }
  return dsMap[dsKey] ?? null;
}

function nonEmptyStrings(...values: readonly (string | null | undefined)[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const val of values) {
    if (typeof val !== 'string') continue;
    const trimmed = val.trim();
    if (trimmed && !seen.has(trimmed)) {
      seen.add(trimmed);
      out.push(trimmed);
    }
  }
  return out;
}

const CATALOG_ORG_NODES_BY_TOKEN = new Map<
  string,
  Array<{ readonly key: string; readonly parentKey?: string }>
>();
{
  const registerCatalogOrgNode = (node: {
    readonly key: string;
    readonly canonicalId: string;
    readonly label: { readonly zh: string; readonly en: string };
    readonly fullLabel?: { readonly zh: string; readonly en: string };
    readonly parentKey?: string;
    readonly aliases?: readonly string[];
  }) => {
    const entry = {
      key: node.key,
      ...(node.parentKey !== undefined ? { parentKey: node.parentKey } : {}),
    };
    for (const raw of [
      node.key,
      node.canonicalId,
      node.label.zh,
      node.label.en,
      node.fullLabel?.zh,
      node.fullLabel?.en,
      ...(node.aliases ?? []),
    ]) {
      const lower = raw?.trim().toLowerCase();
      if (!lower) continue;
      const list = CATALOG_ORG_NODES_BY_TOKEN.get(lower);
      if (list) {
        if (!list.some((item) => item.key === entry.key)) {
          list.push(entry);
        }
      } else {
        CATALOG_ORG_NODES_BY_TOKEN.set(lower, [entry]);
      }
    }
  };
  for (const dept of NOVAPULSE_PERMISSIONS_CATALOG.departmentOptions) {
    registerCatalogOrgNode(dept);
  }
  for (const v of NOVAPULSE_PERMISSIONS_CATALOG.variables ?? []) {
    if (v.kind === 'org_hierarchy') {
      for (const node of v.nodes ?? []) {
        registerCatalogOrgNode(node);
      }
    }
  }
}

function isSafeBareL2TokenForL1(token: string, normalizedL1: string): boolean {
  if (!normalizedL1) {
    return true;
  }
  const sep = token.indexOf('::');
  const tokenToCheck = sep > 0 ? token.slice(0, sep).trim() : token;
  if (!tokenToCheck) {
    return true;
  }
  const catalogMatches = CATALOG_ORG_NODES_BY_TOKEN.get(tokenToCheck.toLowerCase());
  if (!catalogMatches || catalogMatches.length === 0) {
    return true;
  }
  return catalogMatches.some((n) => n.parentKey === normalizedL1 || n.key === normalizedL1);
}

function buildNovaPulseOrgRowValues(
  departmentKey: string | null | undefined,
  subDeptName?: string | null,
): string[] {
  const rawDept = (departmentKey ?? '').trim();
  const isMissingDept = !rawDept || rawDept === 'all' || rawDept === 'unknown';
  const rawSub = (subDeptName ?? '').trim();
  if (isMissingDept && (!rawSub || rawSub === '未标注')) {
    return [];
  }
  if (isMissingDept) {
    const canonicalSub = normalizeL2Token(rawSub);
    return canonicalSub !== rawSub ? [canonicalSub, rawSub] : [canonicalSub];
  }
  const isPeriodPool =
    rawDept === 'rd_period_pool' ||
    rawDept.toLowerCase() === 'dept_group_rd_period' ||
    rawDept === '产研期间费用归集';
  const normalizedL1 = isPeriodPool
    ? 'rd_source_org'
    : (L1_ALIAS_TO_KEY.get(rawDept.toLowerCase()) ?? rawDept);

  const isUnassignedOrParent =
    !rawSub ||
    rawSub === '未标注' ||
    L1_ALIAS_TO_KEY.get(rawSub.toLowerCase()) === normalizedL1 ||
    isSameDepartmentAsL1(rawSub, normalizedL1) ||
    (isPeriodPool && rawSub === '产研期间费用归集');

  if (isUnassignedOrParent) {
    return isPeriodPool ? ['rd_period_pool', 'rd_source_org'] : [normalizedL1];
  }

  const l1PrefixLower = normalizedL1 ? `${normalizedL1.toLowerCase()}::` : '';
  const strippedSub =
    l1PrefixLower && rawSub.toLowerCase().startsWith(l1PrefixLower)
      ? rawSub.slice(l1PrefixLower.length).trim()
      : rawSub;
  const canonicalSub = canonicalizeCompositeL2Path(strippedSub, normalizedL1);
  const out = new Set<string>([`${normalizedL1}::${canonicalSub}`]);
  if (canonicalSub.includes('::')) {
    const segs = canonicalSub
      .split('::')
      .map((s) => s.trim())
      .filter(Boolean);
    if (segs.length >= 2) {
      out.add(`l${segs.length + 1}:${normalizedL1}:${segs.join(':')}`);
    }
    if (isSafeBareL2TokenForL1(canonicalSub, normalizedL1)) {
      out.add(canonicalSub);
    }
  } else {
    if (isSafeBareL2TokenForL1(canonicalSub, normalizedL1)) {
      out.add(canonicalSub);
    }
    if (canonicalSub !== strippedSub && isSafeBareL2TokenForL1(strippedSub, normalizedL1)) {
      out.add(strippedSub);
    }
  }
  if (isPeriodPool) {
    out.add(`rd_period_pool::${canonicalSub}`);
  }
  return Array.from(out);
}

function buildNovaPulseL2RowValues(
  departmentKey: string | null | undefined,
  ...candidates: readonly (string | null | undefined)[]
): string[] {
  const rawDept = (departmentKey ?? '').trim();
  const isPeriodPool =
    rawDept === 'rd_period_pool' ||
    rawDept.toLowerCase() === 'dept_group_rd_period' ||
    rawDept === '产研期间费用归集';
  const normalizedL1 = isPeriodPool
    ? 'rd_source_org'
    : (L1_ALIAS_TO_KEY.get(rawDept.toLowerCase()) ?? rawDept);

  const out = new Set<string>();
  for (const candidate of candidates) {
    const trimmed = (candidate ?? '').trim();
    if (
      !trimmed ||
      trimmed === '未标注' ||
      (normalizedL1 && L1_ALIAS_TO_KEY.get(trimmed.toLowerCase()) === normalizedL1) ||
      (isPeriodPool && trimmed === '产研期间费用归集')
    ) {
      continue;
    }
    const l1PrefixLower = normalizedL1 ? `${normalizedL1.toLowerCase()}::` : '';
    const strippedCandidate =
      l1PrefixLower && trimmed.toLowerCase().startsWith(l1PrefixLower)
        ? trimmed.slice(l1PrefixLower.length).trim()
        : trimmed;
    const canonical = canonicalizeCompositeL2Path(strippedCandidate, normalizedL1 || undefined);
    if (normalizedL1) {
      out.add(`${normalizedL1}::${canonical}`);
      if (canonical.includes('::')) {
        const segs = canonical
          .split('::')
          .map((s) => s.trim())
          .filter(Boolean);
        if (segs.length >= 2) {
          out.add(`l${segs.length + 1}:${normalizedL1}:${segs.join(':')}`);
        }
      }
    }
    const sep = strippedCandidate.indexOf('::');
    if (sep > 0) {
      const head = strippedCandidate.slice(0, sep).trim();
      const tail = strippedCandidate.slice(sep + 2).trim();
      if (head && tail) {
        const headCanonical = normalizeL2Token(head, normalizedL1 || undefined);
        if (headCanonical && headCanonical !== head) {
          if (normalizedL1) {
            out.add(`${normalizedL1}::${headCanonical}::${tail}`);
          }
          out.add(`${headCanonical}::${tail}`);
        }
      }
      if (isSafeBareL2TokenForL1(canonical, normalizedL1)) {
        out.add(canonical);
      }
    } else {
      if (isSafeBareL2TokenForL1(canonical, normalizedL1)) {
        out.add(canonical);
      }
      if (isSafeBareL2TokenForL1(strippedCandidate, normalizedL1)) {
        out.add(strippedCandidate);
      }
    }
  }
  return Array.from(out);
}

function buildNovaPulseRegionRowValues(
  ...candidates: readonly (string | null | undefined)[]
): string[] {
  const out = new Set<string>(expandNovaPulseEnumFieldValues('region', candidates));
  for (const candidate of candidates) {
    const trimmed = (candidate ?? '').trim();
    if (!trimmed) continue;
    let matchedRegion = NOVAPULSE_REGIONS.find(
      (r) =>
        r.key.toLowerCase() === trimmed.toLowerCase() ||
        r.code.toLowerCase() === trimmed.toLowerCase() ||
        r.labelZh.toLowerCase() === trimmed.toLowerCase() ||
        r.labelEn.toLowerCase() === trimmed.toLowerCase() ||
        r.sourceAliases.some((a) => a.toLowerCase() === trimmed.toLowerCase()),
    );
    if (!matchedRegion) {
      try {
        matchedRegion = resolveRegion(trimmed);
      } catch {
        try {
          const city = resolveCity(trimmed);
          matchedRegion = NOVAPULSE_REGIONS.find((r) => r.key === city.regionKey);
        } catch {
          matchedRegion = undefined;
        }
      }
    }
    if (matchedRegion) {
      for (const tok of expandNovaPulseEnumFieldValues('region', [matchedRegion.key])) {
        out.add(tok);
      }
    }
  }
  return Array.from(out);
}

function rawScalarRowValue(val: unknown): DataSourceRowValue {
  if (typeof val === 'string') {
    const trimmed = val.trim();
    return trimmed.length > 0 ? trimmed : undefined;
  }
  if (typeof val === 'number' && Number.isFinite(val)) {
    return val;
  }
  if (typeof val === 'boolean') {
    return val;
  }
  return undefined;
}

function evaluateDataSourceExpressions(
  dsKey: NovaPulseDataSourceKey,
  perm: EffectiveDataSourcePermission,
  rowMap: Readonly<Record<string, DataSourceRowValue>>,
): boolean {
  const fieldMap = DS_FIELD_TYPE_BY_DS.get(dsKey);
  return evaluateV3RlsRow({
    row: rowMap,
    rule: perm,
    catalog: NOVAPULSE_PERMISSIONS_CATALOG,
    dataSourceKey: dsKey,
    fieldTypes: fieldMap,
    orgIndex: NOVAPULSE_STATIC_ORG_INDEX,
    orgMatcher: ORG_HIERARCHY_MATCHER,
    rowAccessor: (field) => (Object.prototype.hasOwnProperty.call(rowMap, field) ? rowMap[field] : undefined),
  });
}

function matchesDataSourceDept(
  perm: EffectiveDataSourcePermission | null,
  departmentKey: string | null | undefined,
  subDeptName?: string | readonly string[] | null,
  opts?: { readonly allowL1AttributedFallback?: boolean },
): boolean {
  if (!perm) {
    return true;
  }
  if (!perm.allowed || perm.mode === 'denied') {
    return false;
  }
  if (perm.mode === 'all' || perm.allowedValues.includes('*')) {
    return true;
  }
  const parsed = parseDeptValues(perm.allowedValues);
  if (parsed.isWildcard) {
    return true;
  }
  const dept = (departmentKey ?? '').trim();
  const rawSubCandidates = Array.isArray(subDeptName)
    ? nonEmptyStrings(...subDeptName)
    : nonEmptyStrings(typeof subDeptName === 'string' ? subDeptName : undefined);

  if (parsed.unmappedTokens.size > 0) {
    const allCandidates = dept ? [dept, ...rawSubCandidates] : rawSubCandidates;
    for (const cand of allCandidates) {
      const candLower = cand.toLowerCase();
      if (parsed.unmappedTokens.has(candLower)) {
        return true;
      }
      for (const tok of parsed.unmappedTokens) {
        if (candLower.startsWith(`${tok}::`)) {
          return true;
        }
      }
    }
  }

  if (!dept) {
    return false;
  }
  if (dept === 'rd_period_pool') {
    if (!parsed.allowedL1Set.has('rd_period_pool') && !parsed.allowedL1Set.has('rd_source_org')) {
      return false;
    }
    const hasRdExplicit =
      parsed.explicitL1Set.has('rd_period_pool') || parsed.explicitL1Set.has('rd_source_org');
    if (hasRdExplicit) {
      return true;
    }
    const rdL2Set =
      parsed.allowedL2ByL1.get('rd_source_org') ?? parsed.allowedL2ByL1.get('rd_period_pool');
    if (rdL2Set && rdL2Set.size > 0) {
      const effectiveSubs = rawSubCandidates.filter(
        (sub) =>
          sub !== '未标注' &&
          sub !== '产研期间费用归集' &&
          L1_ALIAS_TO_KEY.get(sub.toLowerCase()) !== 'rd_source_org',
      );
      if (effectiveSubs.length === 0) {
        return Boolean(opts?.allowL1AttributedFallback);
      }
      return effectiveSubs.some((sub) => matchesAllowedL2Set(rdL2Set, sub, 'rd_source_org'));
    }
    return true;
  }
  if (!parsed.allowedL1Set.has(dept)) {
    return false;
  }
  if (parsed.explicitL1Set.has(dept)) {
    return true;
  }
  const l2Set = parsed.allowedL2ByL1.get(dept);
  if (!l2Set || l2Set.size === 0) {
    return true;
  }
  const effectiveSubs = rawSubCandidates.filter(
    (sub) => sub !== '未标注' && L1_ALIAS_TO_KEY.get(sub.toLowerCase()) !== dept,
  );
  if (effectiveSubs.length === 0) {
    return Boolean(opts?.allowL1AttributedFallback);
  }
  return effectiveSubs.some((sub) => matchesAllowedL2Set(l2Set, sub, dept));
}

export function resolveRecordDataSourceKey(rec: CashflowRecord): NovaPulseDataSourceKey {
  if (rec.isPeriodExpense || rec.departmentKey === 'rd_period_pool') {
    return 'period_expenses';
  }
  if (
    rec.direction === 'inflow' ||
    rec.direction === 'in_transit' ||
    rec.sourceTable === 'collections'
  ) {
    return 'collections';
  }
  let bucket: string | null = null;
  try {
    bucket = resolveCashflowItem(rec.categoryKey).outflowBucket;
  } catch {
    bucket = null;
  }
  if (
    rec.categoryKey === 'labor' ||
    bucket === 'exp_labor' ||
    (rec.cashflowItemCode && rec.cashflowItemCode.toLowerCase().includes('labor'))
  ) {
    return 'labor_cost';
  }
  return 'expenses';
}

function collectExpressionClauseConditions(
  clauses: readonly ResolvedDataSourceExpressionClause[] | undefined,
  maxDepth = MAX_DATA_SOURCE_CONDITION_DEPTH,
): ResolvedDataSourceCondition[] {
  const out: ResolvedDataSourceCondition[] = [];
  const visit = (clause: ResolvedDataSourceExpressionClause, depth: number) => {
    for (const cond of clause.conditions ?? []) {
      out.push(cond);
    }
    if (depth >= maxDepth) {
      return;
    }
    for (const group of clause.groups ?? []) {
      visit(group, depth + 1);
    }
  };
  for (const clause of clauses ?? []) {
    visit(clause, 0);
  }
  return out;
}

const CUSTOM_FIELD_REQUIRED_COLUMNS_BY_DS_FIELD: Readonly<Record<string, readonly string[]>> = {
  region: ['region', 'region_key'],
  city: ['city'],
  contract_status: ['contract_status'],
  stage: ['stage', 'stage_key', 'stage_code', 'stage_label_zh', 'stage_label_en'],
  opportunity_status: ['opportunity_status'],
  budget_review_status: ['budget_review_status'],
  collection_status: ['collection_status'],
  risk_level: ['risk_level'],
  expense_category: ['expense_category'],
  cashflow_item: ['cashflow_item', 'cashflow_item_code'],
  outflow_bucket: ['outflow_bucket'],
  approval_status: ['approval_status'],
  dept_region: ['dept_region'],
  period_rule: ['period_rule'],
  account_manager_id: ['account_manager_id', 'account_manager_name'],
  pm_user_id: ['pm_user_id', 'pm_user_name'],
  reviewer_id: ['reviewer_id', 'reviewer_name'],
  owner: [
    'owner',
    'user_id',
    'operator_user_id',
    'operator_user_name',
    'account_manager_id',
    'account_manager_name',
    'pm_user_id',
    'pm_user_name',
    'reviewer_id',
    'reviewer_name',
  ],
  project_id: ['project_id'],
  contract_no: ['contract_no'],
  voucher_no: ['voucher_no'],
  project_name: ['project_name'],
  client_name: ['client_name'],
  tags: ['tags'],
  current_milestone: ['current_milestone', 'milestone'],
  note: ['note'],
  remark: ['remark'],
  contract_amount: ['contract_amount'],
  approved_budget: ['approved_budget'],
  amount: ['amount'],
  entry_date: ['entry_date'],
  contract_archived_date: ['contract_archived_date'],
  latest_milestone_date: ['latest_milestone_date'],
  acceptance_date: ['acceptance_date'],
  biz_date: ['biz_date'],
  biz_month: ['biz_month'],
  expected_collection_date: ['expected_collection_date'],
  reviewed_date: ['reviewed_date'],
  is_early_entry: ['is_early_entry'],
  is_active: ['is_active'],
  is_completed: ['is_completed'],
  is_at_risk: ['is_at_risk'],
  included_in_net_cashflow: ['included_in_net_cashflow'],
};

/**
 * When a data source has `fieldPermissions.mode === 'custom'`, the server enforces all
 * row-level expressions and org hierarchy filters BEFORE stripping non-whitelisted columns.
 * If the whitelist is empty, fail closed (`'denied'`). If any predicate column required to
 * re-evaluate `perm` client-side was omitted from `readableFields`, return `'server_pruned'`
 * so client-side re-filtering does not wipe out server-authorized rows.
 */
export function inspectCustomFieldPermissionsPruning(
  perm: EffectiveDataSourcePermission | null | undefined,
): 'none' | 'denied' | 'server_pruned' {
  if (!perm || !perm.allowed || perm.mode === 'denied') {
    return 'none';
  }
  if (perm.fieldPermissions?.mode !== 'custom') {
    return 'none';
  }
  const readable = perm.fieldPermissions.readableFields ?? [];
  const readableLower = new Set(readable.map((f) => f.trim().toLowerCase()).filter(Boolean));
  if (readableLower.size === 0) {
    return 'denied';
  }
  const allConditions = collectExpressionClauseConditions(perm.expressions);
  const hasAny = (candidates: readonly string[]) => candidates.some((c) => readableLower.has(c));
  const needsOrgDetail =
    perm.mode !== 'all' &&
    (!perm.allowedValues.includes('*') ||
      allConditions.some((c) => c.field === 'dept' || c.field === 'l2_dept'));
  if (needsOrgDetail) {
    const hasOrgCols =
      hasAny(['org_unit_id', 'org_path']) ||
      (hasAny(['l2_dept_id', 'l2_dept_name', 'owner_l2_dept_id', 'owner_l2_dept_name']) &&
        hasAny(['dept_name', 'attribution_dept', 'l1_dept_id', 'l1_dept_name']));
    if (!hasOrgCols) {
      return 'server_pruned';
    }
  }
  for (const cond of allConditions) {
    if (cond.field === 'dept' || cond.field === 'l2_dept') {
      continue;
    }
    const requiredCols = Object.prototype.hasOwnProperty.call(
      CUSTOM_FIELD_REQUIRED_COLUMNS_BY_DS_FIELD,
      cond.field,
    )
      ? CUSTOM_FIELD_REQUIRED_COLUMNS_BY_DS_FIELD[cond.field]!
      : [cond.field.trim().toLowerCase()];
    if (!hasAny(requiredCols)) {
      return 'server_pruned';
    }
  }
  return 'none';
}

function getCustomPrunedOutflowFallbackKeys(
  eff: EffectivePermissionsResponse | null | undefined,
  opts?: { readonly cashflowItemMissing?: boolean; readonly isPeriodExpenseMissing?: boolean },
): NovaPulseDataSourceKey[] {
  const out: NovaPulseDataSourceKey[] = [];
  const laborPerm = getDataSourcePerm(eff, 'labor_cost');
  if (
    laborPerm &&
    laborPerm.allowed &&
    laborPerm.mode !== 'denied' &&
    laborPerm.fieldPermissions?.mode === 'custom' &&
    opts?.cashflowItemMissing !== false
  ) {
    const fields = (laborPerm.fieldPermissions.readableFields ?? []).map((f) =>
      f.trim().toLowerCase(),
    );
    if (
      fields.length > 0 &&
      !fields.includes('cashflow_item') &&
      !fields.includes('cashflow_item_code')
    ) {
      out.push('labor_cost');
    }
  }
  const periodPerm = getDataSourcePerm(eff, 'period_expenses');
  if (
    periodPerm &&
    periodPerm.allowed &&
    periodPerm.mode !== 'denied' &&
    periodPerm.fieldPermissions?.mode === 'custom' &&
    opts?.isPeriodExpenseMissing !== false
  ) {
    const fields = (periodPerm.fieldPermissions.readableFields ?? []).map((f) =>
      f.trim().toLowerCase(),
    );
    if (fields.length > 0 && !fields.includes('is_period_expense')) {
      out.push('period_expenses');
    }
  }
  return out;
}

function isRecordAllowedForDataSourceKey(
  rec: CashflowRecord,
  dsKey: NovaPulseDataSourceKey,
  eff: EffectivePermissionsResponse | null | undefined,
): boolean {
  const perm = getDataSourcePerm(eff, dsKey);
  const customPruneState = inspectCustomFieldPermissionsPruning(perm);
  if (customPruneState === 'denied') return false;
  if (customPruneState === 'server_pruned') return true;
  const compositeSubPath = extractCompositeSubOrgPath({
    departmentKey: rec.departmentKey,
    orgPath: rec.orgPath,
    l2DeptName: rec.ownerL2DeptName || rec.l2DeptName,
    l3DeptName: rec.l3DeptName,
  });
  const subDeptCandidates = compositeSubPath.includes('::')
    ? nonEmptyStrings(compositeSubPath, rec.orgUnitId)
    : nonEmptyStrings(
        compositeSubPath,
        rec.ownerL2DeptName,
        rec.l2DeptName,
        rec.ownerL2DeptId,
        rec.l2DeptId,
      );
  if (perm?.mode === 'expression') {
    const owners = nonEmptyStrings(
      rec.operatorUserId,
      rec.operatorUserName,
      rec.userId,
      rec.accountManagerId,
      rec.accountManagerName,
      rec.owner,
    );
    const accountManagers = nonEmptyStrings(
      rec.accountManagerId,
      rec.accountManagerName,
      rec.userId,
      rec.owner,
    );
    const l2Values = compositeSubPath.includes('::')
      ? buildNovaPulseL2RowValues(rec.departmentKey, compositeSubPath)
      : buildNovaPulseL2RowValues(
          rec.departmentKey,
          rec.ownerL2DeptName,
          rec.l2DeptName,
          rec.ownerL2DeptId,
          rec.l2DeptId,
        );
    const deptValues =
      l2Values.length > 0
        ? nonEmptyStrings(
            ...buildNovaPulseOrgRowValues(rec.departmentKey, compositeSubPath || subDeptCandidates[0]),
            ...l2Values,
          )
        : buildNovaPulseOrgRowValues(rec.departmentKey, undefined);
    let resolvedOutflowBucket: string | null | undefined = rec.outflowBucket;
    if (resolvedOutflowBucket === undefined) {
      try {
        resolvedOutflowBucket = resolveCashflowItem(rec.categoryKey).outflowBucket;
      } catch {
        resolvedOutflowBucket = null;
      }
    }
    const rawRisk = rec.riskLabel !== undefined ? rec.riskLabel : rec.riskKey;
    const rawPeriodRule = rec.periodRuleRaw !== undefined ? rec.periodRuleRaw : rec.periodExpenseRule;
    const rawCollStatus =
      rec.rawCollectionStatus !== undefined ? rec.rawCollectionStatus : rec.statusKey;
    const rawApprStatus =
      rec.rawApprovalStatus !== undefined ? rec.rawApprovalStatus : rec.statusKey;
    const cashflowItemCandidates =
      rec.rawCashflowItem !== undefined || rec.rawCashflowItemCode !== undefined
        ? nonEmptyStrings(rec.rawCashflowItem, rec.rawCashflowItemCode)
        : nonEmptyStrings(rec.cashflowItemCode, rec.subCategory, rec.categoryKey);
    const amountVal = rec.rawAmount !== undefined ? rec.rawAmount : rec.amountCny;
    const earlyEntryVal =
      rec.rawIsEarlyEntry !== undefined ? rec.rawIsEarlyEntry : rec.isEarlyEntry;
    const netCashflowVal =
      rec.rawIncludedInNetCashflow !== undefined
        ? rec.rawIncludedInNetCashflow
        : rec.includedInNetCashflow;
    return evaluateDataSourceExpressions(dsKey, perm, {
      dept: deptValues,
      l2_dept: l2Values,
      account_manager_id: accountManagers,
      owner: owners,
      region: expandNovaPulseEnumFieldValues('region', nonEmptyStrings(rec.regionKey, rec.region)),
      city: rawScalarRowValue(rec.city),
      dept_region: expandNovaPulseEnumFieldValues('dept_region', nonEmptyStrings(rec.deptRegion)),
      collection_status:
        dsKey === 'collections'
          ? expandNovaPulseEnumFieldValues('collection_status', nonEmptyStrings(rawCollStatus))
          : undefined,
      approval_status:
        dsKey !== 'collections'
          ? expandNovaPulseEnumFieldValues('approval_status', nonEmptyStrings(rawApprStatus))
          : undefined,
      expense_category: expandNovaPulseEnumFieldValues(
        'expense_category',
        nonEmptyStrings(rec.expenseCategory),
      ),
      cashflow_item: expandNovaPulseEnumFieldValues('cashflow_item', cashflowItemCandidates),
      outflow_bucket: expandNovaPulseEnumFieldValues(
        'outflow_bucket',
        nonEmptyStrings(resolvedOutflowBucket),
      ),
      risk_level: expandNovaPulseEnumFieldValues('risk_level', nonEmptyStrings(rawRisk)),
      opportunity_status: expandNovaPulseEnumFieldValues(
        'opportunity_status',
        nonEmptyStrings(rec.opportunityStatus),
      ),
      period_rule: expandNovaPulseEnumFieldValues('period_rule', nonEmptyStrings(rawPeriodRule)),
      voucher_no: rawScalarRowValue(rec.docNo),
      contract_no: rawScalarRowValue(rec.contractNo),
      project_name: rawScalarRowValue(rec.projectName),
      client_name: rawScalarRowValue(rec.counterparty),
      note: rawScalarRowValue(rec.notes),
      remark: rawScalarRowValue(rec.notes),
      amount: rawScalarRowValue(amountVal),
      biz_date: rawScalarRowValue(rec.date),
      biz_month: rawScalarRowValue(rec.month),
      expected_collection_date: rawScalarRowValue(rec.expectedCollectionDate),
      contract_archived_date: rawScalarRowValue(rec.contractArchivedDate),
      is_early_entry: rawScalarRowValue(earlyEntryVal),
      included_in_net_cashflow: rawScalarRowValue(netCashflowVal),
    });
  }
  return matchesDataSourceDept(perm, rec.departmentKey, subDeptCandidates);
}

export function isRecordAllowedByDataSource(
  rec: CashflowRecord,
  eff: EffectivePermissionsResponse | null | undefined,
): boolean {
  const dsKey = resolveRecordDataSourceKey(rec);
  if (isRecordAllowedForDataSourceKey(rec, dsKey, eff)) {
    return true;
  }
  if (dsKey === 'expenses') {
    const fallbackKeys = getCustomPrunedOutflowFallbackKeys(eff);
    if (fallbackKeys.some((key) => isRecordAllowedForDataSourceKey(rec, key, eff))) {
      return true;
    }
  }
  return false;
}

export interface LiveLedgerRowLike {
  readonly source_id: string;
  readonly direction: string;
  readonly cashflow_item: string;
  readonly biz_date: string;
  readonly attribution_dept: string;
  readonly is_period_expense: boolean;
  readonly amount: number;
  readonly contract_no: string | null;
  readonly l1_dept_id?: string | null;
  readonly l2_dept_id?: string | null;
  readonly l2_dept_name?: string | null;
  readonly owner_l2_dept_id?: string | null;
  readonly owner_l2_dept_name?: string | null;
  readonly l3_dept_id?: string | null;
  readonly l3_dept_name?: string | null;
  readonly org_unit_id?: string | null;
  readonly org_unit_name?: string | null;
  readonly org_path?: string | null;
  readonly region?: string | null;
  readonly region_key?: string | null;
  readonly user_id?: string | null;
  readonly account_manager_id?: string | null;
  readonly account_manager_name?: string | null;
  readonly operator_user_id?: string | null;
  readonly operator_user_name?: string | null;
}

export function liveLedgerRowToCashflowRecord(row: LiveLedgerRowLike): CashflowRecord {
  const normDir = String(row.direction ?? '').trim().toUpperCase();
  const direction = normDir === 'INFLOW' ? 'inflow' : normDir === 'OUTFLOW' ? 'outflow' : 'in_transit';

  let dept: ReturnType<typeof resolveDepartment> | null = null;
  if (row.attribution_dept && row.attribution_dept.trim()) {
    try {
      dept = resolveDepartment(row.attribution_dept);
    } catch {
      dept = null;
    }
  }
  let item: ReturnType<typeof resolveCashflowItem> | null = null;
  if (row.cashflow_item && row.cashflow_item.trim()) {
    try {
      item = resolveCashflowItem(row.cashflow_item);
    } catch {
      item = null;
    }
  }
  const categoryKey =
    (item?.webCategoryKey as CashflowRecord['categoryKey'] | undefined) ??
    (direction === 'inflow' ? 'actual_collection' : 'corp_advance_other');
  const bizDate = String(row.biz_date ?? '');
  const resolvedDeptKey =
    dept?.kind === 'business_unit'
      ? dept.spec.key
      : dept?.kind === 'period_expense_pool'
        ? NOVAPULSE_PERIOD_EXPENSE_POOL.key
        : row.attribution_dept?.trim() || 'unknown';

  const optStr = (val: string | null | undefined): string | undefined => {
    if (typeof val !== 'string') return undefined;
    const trimmed = val.trim();
    return trimmed.length > 0 ? trimmed : undefined;
  };

  const l1Display = optStr(row.attribution_dept);
  const rawL2Name = optStr(row.l2_dept_name) ?? optStr(row.owner_l2_dept_name);
  const rawL2Id = optStr(row.l2_dept_id) ?? optStr(row.owner_l2_dept_id);
  const rawL3Name = optStr(row.l3_dept_name);
  const rawL3Id = optStr(row.l3_dept_id);
  const isSameAsL1 = (val: string | undefined): boolean => {
    if (!val) return false;
    const lower = val.toLowerCase();
    if (l1Display && lower === l1Display.toLowerCase()) return true;
    if (
      L1_ALIAS_TO_KEY.get(lower) === resolvedDeptKey ||
      isSameDepartmentAsL1(val, resolvedDeptKey)
    ) {
      return true;
    }
    const lvlMatch = val.match(/^l2:([^:]+):(.+)$/i);
    if (lvlMatch) {
      const parentPart = lvlMatch[1]!.trim();
      const leafPart = lvlMatch[2]!.trim();
      if (
        (L1_ALIAS_TO_KEY.get(parentPart.toLowerCase()) === resolvedDeptKey ||
          parentPart.toLowerCase() === resolvedDeptKey.toLowerCase()) &&
        (isSameDepartmentAsL1(leafPart, resolvedDeptKey) ||
          (l1Display !== undefined && leafPart.toLowerCase() === l1Display.toLowerCase()))
      ) {
        return true;
      }
    }
    return false;
  };
  const l2WasFolded = Boolean(rawL2Name && isSameAsL1(rawL2Name));
  let foldedL2Name = rawL2Name && !l2WasFolded ? rawL2Name : undefined;
  let foldedL2Id =
    foldedL2Name
      ? rawL2Id
      : !l2WasFolded && rawL2Id && !isSameAsL1(rawL2Id)
        ? rawL2Id
        : undefined;
  const l3WasFolded = Boolean(rawL3Name && isSameAsL1(rawL3Name));
  let foldedL3Name = rawL3Name && !l3WasFolded ? rawL3Name : undefined;
  let foldedL3Id =
    foldedL3Name
      ? rawL3Id
      : !l3WasFolded && rawL3Id && !isSameAsL1(rawL3Id)
        ? rawL3Id
        : undefined;
  if (
    foldedL2Name &&
    foldedL3Name &&
    foldedL2Name.toLowerCase() === foldedL3Name.toLowerCase()
  ) {
    foldedL3Name = undefined;
    foldedL3Id = undefined;
  }
  if (!foldedL2Name && foldedL3Name) {
    foldedL2Name = foldedL3Name;
    foldedL2Id = foldedL3Id;
    foldedL3Name = undefined;
    foldedL3Id = undefined;
  }
  const rawOrgPath = optStr(row.org_path);
  let foldedOrgPath: string | undefined;
  if (rawOrgPath) {
    const segs = rawOrgPath
      .split('/')
      .map((s) => s.trim())
      .filter(Boolean);
    const deduped: string[] = [];
    for (const seg of segs) {
      if (deduped.length > 0 && deduped[deduped.length - 1]!.toLowerCase() === seg.toLowerCase()) {
        continue;
      }
      if (deduped.length === 1 && isSameAsL1(seg)) {
        continue;
      }
      deduped.push(seg);
    }
    foldedOrgPath = deduped.length > 0 ? deduped.join(' / ') : undefined;
  }

  return {
    id: String(row.source_id),
    sourceTable: direction === 'inflow' ? 'collections' : 'expenses',
    date: bizDate,
    month: bizDate.slice(0, 7),
    direction,
    categoryKey,
    subCategory: row.cashflow_item || '',
    departmentKey: resolvedDeptKey,
    attributionDept: l1Display,
    l1DeptId: optStr(row.l1_dept_id),
    l2DeptId: foldedL2Id,
    l2DeptName: foldedL2Name,
    ownerL2DeptId: foldedL2Id,
    ownerL2DeptName: foldedL2Name,
    l3DeptId: foldedL3Id,
    l3DeptName: foldedL3Name,
    orgUnitId:
      optStr(row.org_unit_id) && !isSameAsL1(optStr(row.org_unit_id))
        ? optStr(row.org_unit_id)
        : (foldedL3Id ?? foldedL2Id ?? optStr(row.l1_dept_id)),
    orgUnitName:
      optStr(row.org_unit_name) && !isSameAsL1(optStr(row.org_unit_name))
        ? optStr(row.org_unit_name)
        : (foldedL3Name ?? foldedL2Name ?? l1Display),
    orgPath: foldedOrgPath,
    region: optStr(row.region),
    regionKey: optStr(row.region_key),
    userId: optStr(row.user_id),
    accountManagerId: optStr(row.account_manager_id),
    accountManagerName: optStr(row.account_manager_name),
    operatorUserId: optStr(row.operator_user_id),
    operatorUserName: optStr(row.operator_user_name),
    costCenter: '',
    contractNo: row.contract_no || null,
    projectName: '',
    counterparty: '',
    owner: optStr(row.operator_user_name) || optStr(row.account_manager_name) || optStr(row.user_id) || '',
    amountCny: Math.abs(Number(row.amount ?? 0)),
    isPeriodExpense: Boolean(row.is_period_expense),
    statusKey: direction === 'inflow' ? 'received' : 'approved',
    dataOrigin: 'real',
  };
}

function rawRowStrings(row: Record<string, unknown>, keys: readonly string[]): string[] {
  return nonEmptyStrings(
    ...keys.map((key) => {
      const val = row[key];
      return typeof val === 'string' ? val : undefined;
    }),
  );
}

function resolveRawL1DeptKey(row: Record<string, unknown>): string | undefined {
  const candidates = rawRowStrings(row, [
    'attribution_dept',
    'dept_name',
    'l1_dept_id',
    'l1_dept_name',
    'dept_key',
    'attribution_dept_key',
  ]);
  for (const c of candidates) {
    const key = L1_ALIAS_TO_KEY.get(c.toLowerCase());
    if (key) return key;
  }
  return candidates[0];
}

export function isLakehouseRawRowAllowedByDataSource(
  row: Record<string, unknown>,
  dsKey: NovaPulseDataSourceKey,
  eff: EffectivePermissionsResponse | null | undefined,
): boolean {
  const perm = getDataSourcePerm(eff, dsKey);
  if (!perm) return true;
  if (!perm.allowed || perm.mode === 'denied') return false;
  const customPruneState = inspectCustomFieldPermissionsPruning(perm);
  if (customPruneState === 'denied') return false;
  if (customPruneState === 'server_pruned') return true;
  const rawL1Key = resolveRawL1DeptKey(row);
  const rawCompositeSub = extractCompositeSubOrgPath({
    departmentKey: rawL1Key,
    orgPath: typeof row.org_path === 'string' ? row.org_path : undefined,
    l2DeptName:
      rawRowStrings(row, ['owner_l2_dept_name', 'l2_dept_name'])[0] ?? undefined,
    l3DeptName: rawRowStrings(row, ['l3_dept_name'])[0] ?? undefined,
  });
  if (perm.mode !== 'expression') {
    const subDeptCandidates = rawCompositeSub.includes('::')
      ? nonEmptyStrings(rawCompositeSub, typeof row.org_unit_id === 'string' ? row.org_unit_id : undefined)
      : nonEmptyStrings(
          rawCompositeSub,
          ...rawRowStrings(row, [
            'owner_l2_dept_name',
            'l2_dept_name',
            'owner_l2_dept_id',
            'l2_dept_id',
          ]),
        );
    return matchesDataSourceDept(perm, rawL1Key, subDeptCandidates, {
      allowL1AttributedFallback: dsKey === 'contracts' || dsKey === 'budget_reviews',
    });
  }

  const l1Key = rawL1Key;
  const l1Candidates = rawRowStrings(row, [
    'attribution_dept',
    'dept_name',
    'l1_dept_id',
    'l1_dept_name',
    'dept_key',
    'attribution_dept_key',
  ]);
  const l2Candidates = rawRowStrings(row, [
    'owner_l2_dept_name',
    'l2_dept_name',
    'owner_l2_dept_id',
    'l2_dept_id',
  ]);
  const l2Values = rawCompositeSub.includes('::')
    ? buildNovaPulseL2RowValues(l1Key, rawCompositeSub)
    : buildNovaPulseL2RowValues(l1Key, ...l2Candidates);
  // V3 parity: use the row's effective (leaf-most) org node so exact(L1) excludes child L2/L3 rows.
  const deptValues =
    l2Values.length > 0
      ? nonEmptyStrings(
          ...buildNovaPulseOrgRowValues(l1Key, rawCompositeSub || l2Candidates[0]),
          ...l2Values,
        )
      : nonEmptyStrings(...buildNovaPulseOrgRowValues(l1Key, undefined), ...l1Candidates);

  const rowMap: Record<string, DataSourceRowValue> = {
    dept: deptValues,
    l2_dept: l2Values,
    account_manager_id: rawRowStrings(row, ['account_manager_id', 'account_manager_name']),
    pm_user_id: rawRowStrings(row, ['pm_user_id', 'pm_user_name']),
    reviewer_id: rawRowStrings(row, ['reviewer_id', 'reviewer_name']),
    owner: rawRowStrings(row, [
      'owner',
      'user_id',
      'operator_user_id',
      'operator_user_name',
      'account_manager_id',
      'account_manager_name',
      'pm_user_id',
      'pm_user_name',
      'reviewer_id',
      'reviewer_name',
    ]),
    region: expandNovaPulseEnumFieldValues('region', rawRowStrings(row, ['region', 'region_key'])),
    stage: expandNovaPulseEnumFieldValues(
      'stage',
      rawRowStrings(row, ['stage', 'stage_key', 'stage_code', 'stage_label_zh', 'stage_label_en']),
    ),
    cashflow_item: expandNovaPulseEnumFieldValues(
      'cashflow_item',
      rawRowStrings(row, ['cashflow_item', 'cashflow_item_code']),
    ),
    current_milestone: rawRowStrings(row, ['current_milestone', 'milestone']),
  };

  const dsFieldMap = DS_FIELD_TYPE_BY_DS.get(dsKey);
  if (dsFieldMap) {
    for (const fieldKey of dsFieldMap.keys()) {
      if (Object.prototype.hasOwnProperty.call(rowMap, fieldKey)) {
        continue;
      }
      if (isNovaPulseEnumField(fieldKey)) {
        rowMap[fieldKey] = expandNovaPulseEnumFieldValues(fieldKey, rawRowStrings(row, [fieldKey]));
      } else {
        rowMap[fieldKey] = rawScalarRowValue(row[fieldKey]);
      }
    }
  }

  return evaluateDataSourceExpressions(dsKey, perm, rowMap);
}

function isRawLaborCostRow(row: Record<string, unknown>): boolean {
  const item = typeof row.cashflow_item === 'string' ? row.cashflow_item.trim() : '';
  const itemLower = item.toLowerCase();
  const code =
    typeof row.cashflow_item_code === 'string' ? row.cashflow_item_code.trim().toLowerCase() : '';
  const bucket =
    typeof row.outflow_bucket === 'string' ? row.outflow_bucket.trim().toLowerCase() : '';
  return (
    code === 'exp_labor_cost' ||
    bucket === 'exp_labor' ||
    itemLower === 'exp_labor_cost' ||
    item === '用工薪酬' ||
    item.startsWith('用工成本')
  );
}

export function isLakehouseExpensesRawRowAllowedByDataSource(
  row: Record<string, unknown>,
  eff: EffectivePermissionsResponse | null | undefined,
): boolean {
  if (isRawLaborCostRow(row)) {
    return isLakehouseRawRowAllowedByDataSource(row, 'labor_cost', eff);
  }
  if (row.is_period_expense === true) {
    return isLakehouseRawRowAllowedByDataSource(row, 'period_expenses', eff);
  }
  if (isLakehouseRawRowAllowedByDataSource(row, 'expenses', eff)) {
    return true;
  }
  const fallbackKeys = getCustomPrunedOutflowFallbackKeys(eff, {
    cashflowItemMissing: row.cashflow_item === undefined && row.cashflow_item_code === undefined,
    isPeriodExpenseMissing: row.is_period_expense === undefined,
  });
  return fallbackKeys.some((key) => isLakehouseRawRowAllowedByDataSource(row, key, eff));
}

export function isLakehouseLedgerRawRowAllowedByDataSource(
  row: Record<string, unknown>,
  eff: EffectivePermissionsResponse | null | undefined,
): boolean {
  const dir = typeof row.direction === 'string' ? row.direction.trim().toUpperCase() : '';
  if (dir === 'INFLOW') {
    return isLakehouseRawRowAllowedByDataSource(row, 'collections', eff);
  }
  if (isRawLaborCostRow(row)) {
    return isLakehouseRawRowAllowedByDataSource(row, 'labor_cost', eff);
  }
  if (row.is_period_expense === true) {
    return isLakehouseRawRowAllowedByDataSource(row, 'period_expenses', eff);
  }
  if (dir === 'OUTFLOW') {
    if (isLakehouseRawRowAllowedByDataSource(row, 'expenses', eff)) {
      return true;
    }
    const fallbackKeys = getCustomPrunedOutflowFallbackKeys(eff, {
      cashflowItemMissing: row.cashflow_item === undefined && row.cashflow_item_code === undefined,
      isPeriodExpenseMissing: row.is_period_expense === undefined,
    });
    return fallbackKeys.some((key) => isLakehouseRawRowAllowedByDataSource(row, key, eff));
  }
  if (row.direction === undefined && eff?.dataSources) {
    const ledgerKeys: readonly NovaPulseDataSourceKey[] = [
      'collections',
      'expenses',
      'labor_cost',
      'period_expenses',
    ];
    const anyCustomWithoutDirection = ledgerKeys.some((key) => {
      const perm = getDataSourcePerm(eff, key);
      if (!perm || !perm.allowed || perm.mode === 'denied') return false;
      if (perm.fieldPermissions?.mode !== 'custom') return false;
      const fields = (perm.fieldPermissions.readableFields ?? []).map((f) => f.trim().toLowerCase());
      return fields.length > 0 && !fields.includes('direction');
    });
    if (anyCustomWithoutDirection) {
      return true;
    }
  }
  return false;
}

export type ProjectDataSourceRowInput = Pick<ProjectItem, 'departmentKey' | 'salesSubDept'> &
  Partial<
    Pick<
      ProjectItem,
      | 'projectId'
      | 'contractNo'
      | 'name'
      | 'client'
      | 'l2DeptName'
      | 'l3DeptName'
      | 'orgPath'
      | 'salesOwner'
      | 'salesOwnerUserId'
      | 'pm'
      | 'pmUserId'
      | 'region'
      | 'regionKey'
      | 'city'
      | 'contractStatus'
      | 'feishuStatusKey'
      | 'rawStage'
      | 'rawStageKey'
      | 'statusKey'
      | 'statusLabelZh'
      | 'statusLabelEn'
      | 'opportunityStatus'
      | 'budgetReviewStatus'
      | 'rawBudgetReviewStatus'
      | 'tags'
      | 'rawTags'
      | 'milestoneName'
      | 'contractAmountCny'
      | 'rawContractAmount'
      | 'budgetCny'
      | 'approvedBudgetCny'
      | 'rawApprovedBudget'
      | 'kickoffDate'
      | 'archiveDate'
      | 'milestoneDate'
      | 'acceptanceDate'
      | 'isEarlyEntry'
      | 'rawIsEarlyEntry'
      | 'isActive'
      | 'isCompleted'
      | 'isAtRisk'
    >
  >;

export function isProjectAllowedByDataSource(
  project: ProjectDataSourceRowInput,
  eff: EffectivePermissionsResponse | null | undefined,
): boolean {
  const perm = getDataSourcePerm(eff, 'contracts');
  const customPruneState = inspectCustomFieldPermissionsPruning(perm);
  if (customPruneState === 'denied') return false;
  if (customPruneState === 'server_pruned') return true;
  const projectSubPath = extractCompositeSubOrgPath({
    departmentKey: project.departmentKey,
    orgPath: project.orgPath,
    l2DeptName: project.l2DeptName,
    l3DeptName: project.l3DeptName,
    fallbackSubDept: project.salesSubDept,
  });
  if (perm?.mode === 'expression') {
    const approvedBudgetVal =
      project.rawApprovedBudget !== undefined
        ? rawScalarRowValue(project.rawApprovedBudget)
        : project.approvedBudgetCny !== undefined
          ? rawScalarRowValue(project.approvedBudgetCny)
          : rawScalarRowValue(project.budgetCny);
    const contractAmountVal =
      project.rawContractAmount !== undefined
        ? rawScalarRowValue(project.rawContractAmount)
        : rawScalarRowValue(project.contractAmountCny);
    const earlyEntryVal =
      project.rawIsEarlyEntry !== undefined
        ? rawScalarRowValue(project.rawIsEarlyEntry)
        : rawScalarRowValue(project.isEarlyEntry);
    const budgetReviewStatusVal =
      project.rawBudgetReviewStatus !== undefined
        ? project.rawBudgetReviewStatus
        : project.budgetReviewStatus;
    const tagsVal =
      project.rawTags !== undefined
        ? rawScalarRowValue(project.rawTags)
        : Array.isArray(project.tags) && project.tags.length > 0
          ? project.tags.join(',')
          : undefined;
    const stageCandidates =
      project.rawStage !== undefined || project.rawStageKey !== undefined
        ? nonEmptyStrings(project.rawStageKey, project.rawStage)
        : nonEmptyStrings(
            project.feishuStatusKey,
            project.statusLabelZh,
            project.statusLabelEn,
            project.feishuStatusKey ? undefined : project.statusKey,
          );
    return evaluateDataSourceExpressions('contracts', perm, {
      dept: buildNovaPulseOrgRowValues(project.departmentKey, projectSubPath || project.salesSubDept),
      l2_dept: buildNovaPulseL2RowValues(project.departmentKey, projectSubPath || project.salesSubDept),
      account_manager_id: nonEmptyStrings(project.salesOwnerUserId, project.salesOwner),
      pm_user_id: nonEmptyStrings(project.pmUserId, project.pm),
      owner: nonEmptyStrings(
        project.salesOwnerUserId,
        project.salesOwner,
        project.pmUserId,
        project.pm,
      ),
      region: expandNovaPulseEnumFieldValues(
        'region',
        nonEmptyStrings(project.regionKey, project.region),
      ),
      city: rawScalarRowValue(project.city),
      contract_status: expandNovaPulseEnumFieldValues(
        'contract_status',
        nonEmptyStrings(project.contractStatus),
      ),
      stage: expandNovaPulseEnumFieldValues('stage', stageCandidates),
      opportunity_status: expandNovaPulseEnumFieldValues(
        'opportunity_status',
        nonEmptyStrings(project.opportunityStatus),
      ),
      budget_review_status: expandNovaPulseEnumFieldValues(
        'budget_review_status',
        nonEmptyStrings(budgetReviewStatusVal),
      ),
      project_id: rawScalarRowValue(project.projectId),
      contract_no: rawScalarRowValue(project.contractNo),
      project_name: rawScalarRowValue(project.name),
      client_name: rawScalarRowValue(project.client),
      tags: tagsVal,
      current_milestone: rawScalarRowValue(project.milestoneName),
      contract_amount: contractAmountVal,
      approved_budget: approvedBudgetVal,
      entry_date: rawScalarRowValue(project.kickoffDate),
      contract_archived_date: rawScalarRowValue(project.archiveDate),
      latest_milestone_date: rawScalarRowValue(project.milestoneDate),
      acceptance_date: rawScalarRowValue(project.acceptanceDate),
      is_early_entry: earlyEntryVal,
      is_active: rawScalarRowValue(project.isActive),
      is_completed: rawScalarRowValue(project.isCompleted),
      is_at_risk: rawScalarRowValue(project.isAtRisk),
    });
  }
  return matchesDataSourceDept(perm, project.departmentKey, projectSubPath || project.salesSubDept, {
    allowL1AttributedFallback: true,
  });
}

export type BudgetReviewDataSourceRowInput = Pick<BudgetReviewItem, 'departmentKey'> &
  Partial<
    Pick<
      BudgetReviewItem,
      | 'projectId'
      | 'contractNo'
      | 'projectName'
      | 'title'
      | 'reviewer'
      | 'reviewerId'
      | 'initiator'
      | 'status'
      | 'rawStatus'
      | 'region'
      | 'regionKey'
      | 'city'
      | 'location'
      | 'reviewedDate'
    >
  > & {
    readonly approvedBudgetCny?: number | null;
    readonly rawApprovedBudget?: number | null;
  };

export function isBudgetReviewAllowedByDataSource(
  review: BudgetReviewDataSourceRowInput,
  eff: EffectivePermissionsResponse | null | undefined,
): boolean {
  const perm = getDataSourcePerm(eff, 'budget_reviews');
  const customPruneState = inspectCustomFieldPermissionsPruning(perm);
  if (customPruneState === 'denied') return false;
  if (customPruneState === 'server_pruned') return true;
  if (perm?.mode === 'expression') {
    const rawStatusVal = review.rawStatus !== undefined ? review.rawStatus : review.status;
    const rawBudgetVal =
      review.rawApprovedBudget !== undefined
        ? review.rawApprovedBudget
        : review.approvedBudgetCny;
    return evaluateDataSourceExpressions('budget_reviews', perm, {
      dept: buildNovaPulseOrgRowValues(review.departmentKey, undefined),
      reviewer_id: nonEmptyStrings(review.reviewerId, review.reviewer),
      owner: nonEmptyStrings(review.initiator, review.reviewerId, review.reviewer),
      budget_review_status: expandNovaPulseEnumFieldValues(
        'budget_review_status',
        nonEmptyStrings(rawStatusVal),
      ),
      region: buildNovaPulseRegionRowValues(review.regionKey, review.region, review.location),
      city: rawScalarRowValue(review.city),
      project_id: rawScalarRowValue(review.projectId),
      contract_no: rawScalarRowValue(review.contractNo),
      project_name: rawScalarRowValue(review.projectName ?? review.title),
      approved_budget: rawScalarRowValue(rawBudgetVal),
      reviewed_date: rawScalarRowValue(review.reviewedDate),
    });
  }
  return matchesDataSourceDept(perm, review.departmentKey, undefined, {
    allowL1AttributedFallback: true,
  });
}

export function isCalendarEventAllowedByDataSource(
  ev: CalendarNodeEvent,
  eff: EffectivePermissionsResponse | null | undefined,
): boolean {
  let dsKey: NovaPulseDataSourceKey;
  if (ev.type === 'collection_actual' || ev.type === 'collection_due') {
    dsKey = 'collections';
  } else if (ev.type === 'spend_major') {
    dsKey = 'expenses';
  } else if (ev.type === 'budget_review') {
    dsKey = 'budget_reviews';
  } else {
    dsKey = 'contracts';
  }
  const perm = getDataSourcePerm(eff, dsKey);
  if (!perm) return true;
  if (!perm.allowed || perm.mode === 'denied') return false;
  if (perm.mode === 'expression') {
    return evaluateDataSourceExpressions(dsKey, perm, {
      dept:
        ev.departmentKey === 'all'
          ? []
          : buildNovaPulseOrgRowValues(ev.departmentKey, undefined),
    });
  }
  if (perm.mode === 'all' || perm.allowedValues.includes('*')) return true;
  if (ev.departmentKey === 'all') return true;
  return matchesDataSourceDept(perm, ev.departmentKey, undefined, {
    allowL1AttributedFallback: true,
  });
}

function matchesRegionScope(
  regionScope: ParsedEnumVariableScope,
  ...candidates: readonly (string | null | undefined)[]
): boolean {
  if (regionScope.isWildcard) {
    return true;
  }
  if (regionScope.allowedValueSet.size === 0) {
    return false;
  }
  const rowTokens = buildNovaPulseRegionRowValues(...candidates);
  return rowTokens.some((tok) => regionScope.allowedValueSet.has(tok.toLowerCase()));
}

function isProjectOwnedByAccountManager(proj: ProjectItem, am: AccountManagerMetric): boolean {
  const amTokens = normalizeUserMatchTokens(
    nonEmptyStrings((am as { userId?: string | null }).userId, am.id, am.name),
  );
  if (amTokens.size === 0) {
    return false;
  }
  return matchesAllowedUserSet(amTokens, [
    proj.salesOwnerUserId,
    proj.salesOwner,
    proj.pmUserId,
    proj.pm,
  ]);
}

/**
 * Scope the lakehouse dataset strictly by per-page / Tab 2 variable filters
 * (`org_dept`, `region`, `owner_user` from `effectivePermissions.pageVariables` / `variables`).
 * Never inspects `dataSources` so data-source permissions remain detail-only (Layer-1 / Layer-2 isolation).
 */
export function scopeDatasetByVariableScope(
  dataset: BiDataset,
  eff: EffectivePermissionsResponse | null | undefined,
  pageId?: RouteId | string,
): BiDataset {
  const scope = parseVariableScope(eff, pageId);
  const regionScope = parseEnumVariableScope(eff, pageId, 'region');
  const ownerScope = parseUserVariableScope(eff, pageId, 'owner_user');
  if (scope.isWildcard && regionScope.isWildcard && ownerScope.isWildcard) {
    return dataset;
  }

  const canRdPool =
    scope.isWildcard ||
    scope.allowedL1Set.has('rd_period_pool') ||
    scope.allowedL1Set.has('rd_source_org');
  const rdL2Set =
    scope.allowedL2ByL1.get('rd_source_org') ?? scope.allowedL2ByL1.get('rd_period_pool');
  const hasRdExplicitL1 =
    scope.isWildcard ||
    scope.explicitL1Set.has('rd_period_pool') ||
    scope.explicitL1Set.has('rd_source_org');

  const scopedProjects = dataset.projects.filter((proj) => {
    if (!scope.isWildcard) {
      if (!scope.allowedL1Set.has(proj.departmentKey)) {
        return false;
      }
      if (
        scope.hasL2Restrictions &&
        !isL2SubDeptAllowed(
          extractCompositeSubOrgPath({
            departmentKey: proj.departmentKey,
            orgPath: proj.orgPath,
            l2DeptName: proj.l2DeptName,
            l3DeptName: proj.l3DeptName,
            fallbackSubDept: proj.salesSubDept,
          }),
          proj.departmentKey,
          eff,
          {
            allowL1AttributedFallback: true,
            pageId,
          },
        )
      ) {
        return false;
      }
    }
    if (!regionScope.isWildcard) {
      if (!matchesRegionScope(regionScope, proj.regionKey, proj.region, proj.city)) {
        return false;
      }
    }
    if (!ownerScope.isWildcard) {
      if (
        !matchesAllowedUserSet(ownerScope.allowedUserSet, [
          proj.salesOwnerUserId,
          proj.salesOwner,
          proj.pmUserId,
          proj.pm,
        ])
      ) {
        return false;
      }
    }
    return true;
  });

  const allProjectContractSet =
    !regionScope.isWildcard || !ownerScope.isWildcard
      ? new Set(dataset.projects.map((p) => p.contractNo.trim()).filter(Boolean))
      : null;
  const scopedProjectContractSet =
    allProjectContractSet !== null
      ? new Set(scopedProjects.map((p) => p.contractNo.trim()).filter(Boolean))
      : null;

  return {
    ...dataset,
    departments: scope.isWildcard
      ? dataset.departments
      : dataset.departments.filter((d) => scope.allowedL1Set.has(d.departmentKey)),
    records: dataset.records.filter((rec) => {
      if (!scope.isWildcard) {
        const recSubPath = extractCompositeSubOrgPath({
          departmentKey: rec.departmentKey,
          orgPath: rec.orgPath,
          l2DeptName: rec.ownerL2DeptName || rec.l2DeptName,
          l3DeptName: rec.l3DeptName,
        });
        if (rec.departmentKey === 'rd_period_pool') {
          if (!canRdPool) {
            return false;
          }
          if (rdL2Set && rdL2Set.size > 0 && !hasRdExplicitL1) {
            const isRdAncestorAllowed =
              !recSubPath &&
              (scope.ancestorL1Set?.has('rd_source_org') ||
                scope.ancestorL1Set?.has('rd_period_pool'));
            if (
              !isRdAncestorAllowed &&
              (!recSubPath || !matchesAllowedL2Set(rdL2Set, recSubPath, 'rd_source_org'))
            ) {
              return false;
            }
          }
        } else {
          if (!scope.allowedL1Set.has(rec.departmentKey)) {
            return false;
          }
          if (
            scope.hasL2Restrictions &&
            !isL2SubDeptAllowed(recSubPath, rec.departmentKey, eff, { pageId })
          ) {
            return false;
          }
        }
      }
      if (!regionScope.isWildcard) {
        if (
          !matchesRegionScope(
            regionScope,
            rec.regionKey,
            rec.region,
            rec.deptRegion,
            rec.city,
          )
        ) {
          return false;
        }
      }
      if (!ownerScope.isWildcard) {
        if (
          !matchesAllowedUserSet(ownerScope.allowedUserSet, [
            rec.operatorUserId,
            rec.operatorUserName,
            rec.userId,
            rec.accountManagerId,
            rec.accountManagerName,
            rec.owner,
          ])
        ) {
          return false;
        }
      }
      return true;
    }),
    ...(dataset.dailyCashflowSummary
      ? {
          dailyCashflowSummary: dataset.dailyCashflowSummary.filter((row) => {
            if (scope.isWildcard) return true;
            const rowSubPath = extractCompositeSubOrgPath({
              departmentKey: row.departmentKey,
              orgPath: row.orgPath,
              l2DeptName: row.l2DeptName,
              l3DeptName: row.l3DeptName,
            });
            if (row.departmentKey === 'rd_period_pool') {
              if (!canRdPool) return false;
              if (rdL2Set && rdL2Set.size > 0 && !hasRdExplicitL1) {
                const isRdAncestorAllowed =
                  !rowSubPath &&
                  (scope.ancestorL1Set?.has('rd_source_org') ||
                    scope.ancestorL1Set?.has('rd_period_pool'));
                if (
                  !isRdAncestorAllowed &&
                  (!rowSubPath || !matchesAllowedL2Set(rdL2Set, rowSubPath, 'rd_source_org'))
                ) {
                  return false;
                }
              }
              return true;
            }
            if (!scope.allowedL1Set.has(row.departmentKey)) return false;
            if (
              scope.hasL2Restrictions &&
              !isL2SubDeptAllowed(rowSubPath, row.departmentKey, eff, { pageId })
            ) {
              return false;
            }
            return true;
          }),
        }
      : null),
    projects: scopedProjects,
    budgetReviews: dataset.budgetReviews.filter((r) => {
      if (!scope.isWildcard && !scope.allowedL1Set.has(r.departmentKey)) {
        return false;
      }
      if (!regionScope.isWildcard && !matchesRegionScope(regionScope, r.location)) {
        return false;
      }
      if (
        !ownerScope.isWildcard &&
        !matchesAllowedUserSet(ownerScope.allowedUserSet, [
          r.reviewerId,
          r.reviewer,
          r.initiator,
        ])
      ) {
        return false;
      }
      return true;
    }),
    accountManagers: dataset.accountManagers.filter((am) => {
      if (!scope.isWildcard) {
        if (!scope.allowedL1Set.has(am.departmentKey)) {
          return false;
        }
        if (
          scope.hasL2Restrictions &&
          !isL2SubDeptAllowed(
            extractCompositeSubOrgPath({
              departmentKey: am.departmentKey,
              orgPath: am.orgPath,
              l2DeptName: am.l2DeptName,
              l3DeptName: am.l3DeptName,
              fallbackSubDept: am.subDepartment,
            }),
            am.departmentKey,
            eff,
            { pageId },
          )
        ) {
          return false;
        }
      }
      if (!regionScope.isWildcard) {
        if (regionScope.allowedValueSet.size === 0) {
          return false;
        }
        const amDirectRegionValues = nonEmptyStrings(
          (am as { regionKey?: string | null }).regionKey,
          (am as { region?: string | null }).region,
          am.city,
        );
        if (amDirectRegionValues.length > 0) {
          if (!matchesRegionScope(regionScope, ...amDirectRegionValues)) {
            return false;
          }
        } else {
          const amProjectsWithRegion = dataset.projects.filter(
            (p) =>
              isProjectOwnedByAccountManager(p, am) &&
              nonEmptyStrings(p.regionKey, p.region, p.city).length > 0,
          );
          if (
            amProjectsWithRegion.length > 0 &&
            !amProjectsWithRegion.some((p) =>
              matchesRegionScope(regionScope, p.regionKey, p.region, p.city),
            )
          ) {
            return false;
          }
        }
      }
      if (!ownerScope.isWildcard) {
        if (
          !matchesAllowedUserSet(ownerScope.allowedUserSet, [
            (am as { userId?: string | null }).userId,
            am.id,
            am.name,
          ])
        ) {
          return false;
        }
      }
      return true;
    }),
    calendarEvents: dataset.calendarEvents.filter((ev) => {
      if (
        !scope.isWildcard &&
        ev.departmentKey !== 'all' &&
        !scope.allowedL1Set.has(ev.departmentKey)
      ) {
        return false;
      }
      if (
        allProjectContractSet &&
        scopedProjectContractSet &&
        ev.contractNo &&
        allProjectContractSet.has(ev.contractNo.trim()) &&
        !scopedProjectContractSet.has(ev.contractNo.trim())
      ) {
        return false;
      }
      if (
        (!regionScope.isWildcard && regionScope.allowedValueSet.size === 0) ||
        (!ownerScope.isWildcard && ownerScope.allowedUserSet.size === 0)
      ) {
        return false;
      }
      return true;
    }),
  };
}
