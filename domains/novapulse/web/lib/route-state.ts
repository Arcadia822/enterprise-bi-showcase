import type { EffectivePermissionsResponse } from '@local-bi/contracts';
import {
  DEFAULT_DATE_RANGE_PRESETS,
  isValidIsoDate,
  normalizeDateRange,
  type DateRangePresetId,
  type DateRangeValue,
} from '@local-bi/ui-kit/arc/date-range-picker/utils';
import { isOrgFilterOperator, type FilterOperator } from '@local-bi/ui-kit/filters';
import type { DepartmentKey, RouteId } from '../data/types.ts';
import {
  clampDepartmentScope,
  enforceRequiredDeptConditions,
  getFirstAllowedRoute,
  isL2SubDeptAllowed,
  isPageAllowed,
  parseEnumVariableScope,
  parseUserVariableScope,
  parseVariableScope,
  resolveCanonicalL1Key,
  resolveCanonicalL2Meta,
  type ActiveFilterConditionLike,
  type DepartmentOptionLike,
} from './permissions-scope.ts';
import {
  parsePermissionsTabParam,
  permissionsTabToUrlParam,
} from './permissions-tabs.ts';

export type SemanticVariantKey =
  | 'bu'
  | 'org'
  | 'dateRange'
  | 'periodExpense'
  | 'person'
  | 'dataSource'
  | 'entity';

export type FavoriteViewRouteId =
  | 'projects'
  | 'clients'
  | 'dept-table'
  | 'people-table'
  | 'departments'
  | 'people-cost'
  | 'manager-efficiency'
  | 'pivot'
  | 'funnel';

export type FavoriteDetailRouteId =
  | 'project-detail'
  | 'person-detail'
  | 'department-detail'
  | 'client-detail';

export const FAVORITABLE_VIEW_ROUTES: readonly FavoriteViewRouteId[] = [
  'projects',
  'clients',
  'dept-table',
  'people-table',
  'departments',
  'people-cost',
  'manager-efficiency',
  'pivot',
  'funnel',
] as const;

export const FAVORITABLE_DETAIL_ROUTES: readonly FavoriteDetailRouteId[] = [
  'project-detail',
  'person-detail',
  'department-detail',
  'client-detail',
] as const;

export const NON_FAVORITABLE_ROUTES: readonly RouteId[] = [
  'activities',
  'overview-today',
  'overview-month',
  'overview',
  'permissions',
  'login',
  'status',
  'device',
] as const;

const FAVORITABLE_VIEW_ROUTE_SET = new Set<string>(FAVORITABLE_VIEW_ROUTES);
const FAVORITABLE_DETAIL_ROUTE_SET = new Set<string>(FAVORITABLE_DETAIL_ROUTES);

export function isFavoritableViewRoute(
  route: string | undefined,
): route is FavoriteViewRouteId {
  return Boolean(route && FAVORITABLE_VIEW_ROUTE_SET.has(route));
}

export function isFavoritableDetailRoute(
  route: string | undefined,
): route is FavoriteDetailRouteId {
  return Boolean(route && FAVORITABLE_DETAIL_ROUTE_SET.has(route));
}

export function isRouteFavoritable(route: string | undefined): boolean {
  return isFavoritableViewRoute(route) || isFavoritableDetailRoute(route);
}

export function normalizeFavoriteViewRoute(
  route: string,
): FavoriteViewRouteId | undefined {
  return isFavoritableViewRoute(route) ? route : undefined;
}

export interface RouteStateSchema {
  readonly route: RouteId;
  readonly variants: readonly SemanticVariantKey[];
  readonly allowedQueryKeys: readonly string[];
  readonly supportedFilterFields: readonly string[];
  readonly supportedSecondaryFilterFields?: readonly string[];
  readonly favoritable: boolean;
}

const DATE_QUERY_KEYS = ['datePreset', 'dateFrom', 'dateTo'] as const;

export const ROUTE_STATE_SCHEMAS: Readonly<Record<RouteId, RouteStateSchema>> = {
  'overview-today': {
    route: 'overview-today',
    variants: ['bu'],
    allowedQueryKeys: ['bu', 'deptDir', 'txFilter'],
    supportedFilterFields: [],
    favoritable: false,
  },
  'overview-month': {
    route: 'overview-month',
    variants: ['bu'],
    allowedQueryKeys: ['bu', 'dailyMode', 'deptMetric'],
    supportedFilterFields: [],
    favoritable: false,
  },
  overview: {
    route: 'overview',
    variants: ['bu'],
    allowedQueryKeys: ['bu', 'deptMetric', 'hmMetric', 'hmDate'],
    supportedFilterFields: [],
    favoritable: false,
  },
  activities: {
    route: 'activities',
    variants: ['bu'],
    allowedQueryKeys: ['bu', 'item'],
    supportedFilterFields: [],
    favoritable: false,
  },
  departments: {
    route: 'departments',
    variants: ['bu', 'org', 'dateRange', 'periodExpense'],
    allowedQueryKeys: [
      'bu',
      ...DATE_QUERY_KEYS,
      'period',
      'view',
      'barMetric',
      'matrixMode',
      'trendMode',
      'level',
      'hiddenBuckets',
      'filters',
    ],
    supportedFilterFields: ['department', 'subDept', 'periodExpense'],
    favoritable: true,
  },
  'people-cost': {
    route: 'people-cost',
    variants: ['bu', 'org', 'dateRange', 'periodExpense'],
    allowedQueryKeys: [
      'bu',
      ...DATE_QUERY_KEYS,
      'period',
      'view',
      'barMode',
      'trendView',
      'tab',
      'q',
      'filters',
    ],
    supportedFilterFields: ['department', 'subDept', 'costCategory', 'periodExpense'],
    favoritable: true,
  },
  'manager-efficiency': {
    route: 'manager-efficiency',
    variants: ['bu', 'org', 'dateRange', 'person'],
    allowedQueryKeys: [
      'bu',
      ...DATE_QUERY_KEYS,
      'view',
      'chartMode',
      'donutMode',
      'tab',
      'amMonth',
      'q',
      'filters',
      'mgrFilters',
    ],
    supportedFilterFields: ['department', 'riskStatus', 'status'],
    supportedSecondaryFilterFields: ['pm', 'am'],
    favoritable: true,
  },
  projects: {
    route: 'projects',
    variants: ['org', 'person'],
    allowedQueryKeys: ['view', 'mode', 'qf', 'q', 'group', 'sort', 'dir', 'filters'],
    supportedFilterFields: [
      'tags',
      'department',
      'stage',
      'status',
      'opportunityStatus',
      'contractStatus',
      'budgetReviewStatus',
      'isEarlyEntry',
      'pm',
      'salesOwner',
    ],
    favoritable: true,
  },
  clients: {
    route: 'clients',
    variants: ['org', 'person'],
    allowedQueryKeys: ['view', 'q', 'qClear', 'group', 'sort', 'dir', 'filters'],
    supportedFilterFields: [
      'department',
      'org',
      'subDept',
      'accountManager',
      'region',
      'riskStatus',
      'inTransitStatus',
    ],
    favoritable: true,
  },
  'dept-table': {
    route: 'dept-table',
    variants: ['org'],
    allowedQueryKeys: ['view', 'q', 'sort', 'dir', 'sortMode', 'filters'],
    supportedFilterFields: ['department'],
    favoritable: true,
  },
  'people-table': {
    route: 'people-table',
    variants: ['org'],
    allowedQueryKeys: ['view', 'q', 'group', 'sort', 'dir', 'filters'],
    supportedFilterFields: ['department', 'org', 'subDept', 'role'],
    favoritable: true,
  },
  pivot: {
    route: 'pivot',
    variants: ['bu', 'org', 'dateRange', 'dataSource', 'person'],
    allowedQueryKeys: ['bu', ...DATE_QUERY_KEYS, 'table', 'view', 'filters', 'layout'],
    supportedFilterFields: ['*'],
    favoritable: true,
  },
  funnel: {
    route: 'funnel',
    variants: ['bu', 'org', 'dateRange', 'dataSource', 'person'],
    allowedQueryKeys: [
      'bu',
      ...DATE_QUERY_KEYS,
      'table',
      'view',
      'mode',
      'stageField',
      'breakdown',
      'agg',
      'valField',
      'chartView',
      'q',
      'filters',
    ],
    supportedFilterFields: ['*'],
    favoritable: true,
  },
  permissions: {
    route: 'permissions',
    variants: [],
    allowedQueryKeys: ['tab'],
    supportedFilterFields: [],
    favoritable: false,
  },
  'project-detail': {
    route: 'project-detail',
    variants: ['entity', 'person'],
    allowedQueryKeys: ['tab', 'dir', 'q', 'group', 'sort', 'sortDir', 'filters', 'actKind'],
    supportedFilterFields: ['category', 'direction', 'month', 'owner'],
    favoritable: true,
  },
  'person-detail': {
    route: 'person-detail',
    variants: ['entity'],
    allowedQueryKeys: ['tab'],
    supportedFilterFields: [],
    favoritable: true,
  },
  'department-detail': {
    route: 'department-detail',
    variants: ['entity'],
    allowedQueryKeys: ['tab'],
    supportedFilterFields: [],
    favoritable: true,
  },
  'client-detail': {
    route: 'client-detail',
    variants: ['entity'],
    allowedQueryKeys: ['tab'],
    supportedFilterFields: [],
    favoritable: true,
  },
  login: {
    route: 'login',
    variants: [],
    allowedQueryKeys: ['returnTo', 'auth_error', 'error', 'guest'],
    supportedFilterFields: [],
    favoritable: false,
  },
  status: {
    route: 'status',
    variants: [],
    allowedQueryKeys: [],
    supportedFilterFields: [],
    favoritable: false,
  },
  device: {
    route: 'device',
    variants: [],
    allowedQueryKeys: ['user_code'],
    supportedFilterFields: [],
    favoritable: false,
  },
};

export function routeSupportsVariant(route: RouteId, variant: SemanticVariantKey): boolean {
  const schema = ROUTE_STATE_SCHEMAS[route];
  return Boolean(schema && schema.variants.includes(variant));
}

export function getAllowedQueryKeysForRoute(route: RouteId): ReadonlySet<string> {
  return new Set(ROUTE_STATE_SCHEMAS[route]?.allowedQueryKeys ?? []);
}

export interface WorkbenchHistoryState {
  readonly __cwRouteState: 1;
  readonly entryId: string;
  readonly route: RouteId;
  readonly fullPath: string;
  readonly scrollTop?: number;
  readonly scrollTargets?: Readonly<Record<string, number>>;
  readonly returnRoutes?: {
    readonly person?: RouteId;
    readonly department?: RouteId;
    readonly client?: RouteId;
  };
  readonly pageMeta?: Readonly<Record<string, unknown>>;
}

let historyEntryCounter = 0;
export function nextHistoryEntryId(): string {
  historyEntryCounter += 1;
  return `cw_${Date.now().toString(36)}_${historyEntryCounter}`;
}

export function readWorkbenchHistoryState(raw: unknown): WorkbenchHistoryState | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const candidate = raw as Partial<WorkbenchHistoryState>;
  if (candidate.__cwRouteState !== 1) return null;
  if (typeof candidate.entryId !== 'string' || !candidate.entryId) return null;
  if (typeof candidate.route !== 'string' || !candidate.route) return null;
  return {
    __cwRouteState: 1,
    entryId: candidate.entryId,
    route: candidate.route as RouteId,
    fullPath: typeof candidate.fullPath === 'string' ? candidate.fullPath : '/',
    ...(typeof candidate.scrollTop === 'number' && Number.isFinite(candidate.scrollTop)
      ? { scrollTop: Math.max(0, candidate.scrollTop) }
      : null),
    ...(candidate.scrollTargets && typeof candidate.scrollTargets === 'object'
      ? { scrollTargets: { ...candidate.scrollTargets } }
      : null),
    ...(candidate.returnRoutes && typeof candidate.returnRoutes === 'object'
      ? { returnRoutes: { ...candidate.returnRoutes } }
      : null),
    ...(candidate.pageMeta && typeof candidate.pageMeta === 'object'
      ? { pageMeta: { ...candidate.pageMeta } }
      : null),
  };
}

export function createWorkbenchHistoryState(
  route: RouteId,
  fullPath: string,
  extra?: Partial<Omit<WorkbenchHistoryState, '__cwRouteState' | 'route' | 'fullPath'>>,
): WorkbenchHistoryState {
  return {
    __cwRouteState: 1,
    entryId: extra?.entryId || nextHistoryEntryId(),
    route,
    fullPath,
    ...(extra?.scrollTop !== undefined ? { scrollTop: Math.max(0, extra.scrollTop) } : null),
    ...(extra?.scrollTargets ? { scrollTargets: { ...extra.scrollTargets } } : null),
    ...(extra?.returnRoutes ? { returnRoutes: { ...extra.returnRoutes } } : null),
    ...(extra?.pageMeta ? { pageMeta: { ...extra.pageMeta } } : null),
  };
}

export function mergeWorkbenchHistoryState(
  base: WorkbenchHistoryState | null,
  route: RouteId,
  fullPath: string,
  patch?: Partial<Omit<WorkbenchHistoryState, '__cwRouteState' | 'route' | 'fullPath'>>,
): WorkbenchHistoryState {
  const prevScrollTargets = base?.scrollTargets ?? {};
  const nextScrollTargets = patch?.scrollTargets
    ? { ...prevScrollTargets, ...patch.scrollTargets }
    : base?.scrollTargets;
  const prevPageMeta = base?.pageMeta ?? {};
  const nextPageMeta = patch?.pageMeta
    ? { ...prevPageMeta, ...patch.pageMeta }
    : base?.pageMeta;
  const nextReturnRoutes = patch?.returnRoutes
    ? { ...(base?.returnRoutes ?? {}), ...patch.returnRoutes }
    : base?.returnRoutes;

  return createWorkbenchHistoryState(route, fullPath, {
    entryId: patch?.entryId ?? base?.entryId,
    scrollTop: patch?.scrollTop ?? base?.scrollTop,
    scrollTargets: nextScrollTargets,
    returnRoutes: nextReturnRoutes,
    pageMeta: nextPageMeta,
  });
}

const VALID_FILTER_OPERATORS = new Set<string>([
  'in',
  'not',
  'not_in',
  'contains',
  'not_contains',
  'eq',
  'neq',
  'gt',
  'gte',
  'lt',
  'lte',
  'between',
  'is_empty',
  'is_not_empty',
  'org_exact',
  'org_self_and_descendants',
  'org_matches_user',
]);

export function encodeFilterConditionsParam(
  conditions: readonly ActiveFilterConditionLike[],
): string | null {
  const cleaned = conditions
    .filter((c) => c && typeof c.field === 'string' && c.field.trim().length > 0)
    .map((c) => {
      const rawArr = Array.isArray(c.values) ? c.values : [];
      if (c.operator === 'between') {
        const minVal =
          rawArr[0] === undefined || rawArr[0] === null
            ? ''
            : typeof rawArr[0] === 'string'
              ? rawArr[0].trim()
              : String(rawArr[0]).trim();
        const maxVal =
          rawArr[1] === undefined || rawArr[1] === null
            ? ''
            : typeof rawArr[1] === 'string'
              ? rawArr[1].trim()
              : String(rawArr[1]).trim();
        return {
          field: c.field.trim(),
          operator: c.operator,
          values: minVal || maxVal ? [minVal, maxVal] : [],
        };
      }
      return {
        field: c.field.trim(),
        operator: c.operator,
        values: Array.from(
          new Set(
            rawArr
              .map((v) => (typeof v === 'string' ? v.trim() : String(v ?? '').trim()))
              .filter(Boolean),
          ),
        ),
      };
    })
    .filter((c) => c.values.length > 0 || isOrgFilterOperator(c.operator));

  if (cleaned.length === 0) return null;
  cleaned.sort(
    (a, b) => a.field.localeCompare(b.field) || a.operator.localeCompare(b.operator),
  );
  return JSON.stringify(cleaned);
}

export function decodeFilterConditionsParam(
  raw: string | null | undefined,
): ActiveFilterConditionLike[] {
  if (!raw || typeof raw !== 'string') return [];
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 8192) return [];
  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (!Array.isArray(parsed)) return [];
    const out: ActiveFilterConditionLike[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      const candidate = item as {
        field?: unknown;
        operator?: unknown;
        values?: unknown;
      };
      if (typeof candidate.field !== 'string' || !candidate.field.trim()) continue;
      if (typeof candidate.operator !== 'string' || !VALID_FILTER_OPERATORS.has(candidate.operator)) {
        continue;
      }
      const operator = candidate.operator as FilterOperator;
      const rawVals = Array.isArray(candidate.values) ? candidate.values : [];
      if (operator === 'between') {
        const minVal = typeof rawVals[0] === 'string' ? rawVals[0].trim() : '';
        const maxVal = typeof rawVals[1] === 'string' ? rawVals[1].trim() : '';
        if (!minVal && !maxVal) continue;
        out.push({
          field: candidate.field.trim(),
          operator,
          values: [minVal, maxVal],
        });
        continue;
      }
      const values = Array.from(
        new Set(
          rawVals
            .filter((v): v is string => typeof v === 'string')
            .map((v) => v.trim())
            .filter(Boolean),
        ),
      );
      if (values.length === 0 && !isOrgFilterOperator(operator)) continue;
      out.push({
        field: candidate.field.trim(),
        operator,
        values,
      });
    }
    return out;
  } catch {
    return [];
  }
}

export function isValidRouteDatePreset(raw: string | null | undefined): raw is DateRangePresetId {
  return Boolean(
    raw && (DEFAULT_DATE_RANGE_PRESETS as readonly string[]).includes(raw),
  );
}

export interface ParsedRouteDateRange {
  readonly preset: DateRangePresetId | 'custom';
  readonly range?: DateRangeValue;
}

export function parseRouteDateRangeParams(
  params: URLSearchParams,
): ParsedRouteDateRange | null {
  const rawPreset = params.get('datePreset')?.trim();
  const rawFrom = params.get('dateFrom')?.trim();
  const rawTo = params.get('dateTo')?.trim();

  if (rawPreset && rawPreset !== 'custom' && isValidRouteDatePreset(rawPreset)) {
    return { preset: rawPreset };
  }
  if (rawFrom && rawTo && isValidIsoDate(rawFrom) && isValidIsoDate(rawTo)) {
    return {
      preset: 'custom',
      range: normalizeDateRange({ startDate: rawFrom, endDate: rawTo }),
    };
  }
  return null;
}

export function serializeRouteDateRangeParams(
  dateRange: {
    readonly isCustomized: boolean;
    readonly preset: DateRangePresetId | 'custom';
    readonly range: DateRangeValue;
  },
): Record<string, string | null> {
  if (!dateRange.isCustomized) {
    return { datePreset: null, dateFrom: null, dateTo: null };
  }
  if (dateRange.preset !== 'custom') {
    return { datePreset: dateRange.preset, dateFrom: null, dateTo: null };
  }
  if (isValidIsoDate(dateRange.range.startDate) && isValidIsoDate(dateRange.range.endDate)) {
    const normalized = normalizeDateRange(dateRange.range);
    return {
      datePreset: 'custom',
      dateFrom: normalized.startDate,
      dateTo: normalized.endDate,
    };
  }
  return { datePreset: null, dateFrom: null, dateTo: null };
}

const ORG_LIKE_FILTER_FIELDS = new Set<string>([
  'department',
  'departmentKey',
  'departmentName',
  'org',
  'orgUnitId',
  'subDept',
  'l2DeptName',
  'ownerL2DeptName',
  'salesSubDept',
  'costCenter',
  'parentOrg',
  'parentOrgZh',
]);

const SUBDEPT_LIKE_FILTER_FIELDS = new Set<string>([
  'subDept',
  'l2DeptName',
  'ownerL2DeptName',
  'salesSubDept',
]);

const PERSON_LIKE_FILTER_FIELDS = new Set<string>([
  'pm',
  'am',
  'salesOwner',
  'owner',
  'person',
  'owner_user',
  'accountManager',
  'deliveryPm',
  'reviewer',
  'initiator',
]);

const PERIOD_LIKE_FILTER_FIELDS = new Set<string>([
  'periodExpense',
  'isPeriodExpense',
  'periodType',
]);

const PROJECT_CONTRACT_FILTER_FIELDS = new Set<string>(['contractNo']);
const PROJECT_NAME_FILTER_FIELDS = new Set<string>(['project', 'title', 'projectName']);
const CLIENT_FILTER_FIELDS = new Set<string>(['client', 'counterparty', 'clientName']);

const TABLE_ID_REQUIRED_DATA_SOURCES: Readonly<Record<string, readonly string[]>> = {
  novapulse_lifecycle: ['contracts'],
  projects: ['contracts'],
  cashflow: ['collections', 'expenses'],
  collections: ['collections'],
  expenses: ['expenses'],
  budget_reviews: ['budget_reviews'],
  account_managers: ['contracts', 'collections'],
  dept_monthly_summary: ['collections', 'expenses'],
  people: ['labor_cost', 'expenses', 'contracts'],
  departments: ['contracts', 'collections', 'expenses'],
};

export function isTableIdAllowedByPermissions(
  tableId: string | null | undefined,
  eff: EffectivePermissionsResponse | null | undefined,
  availableTableIds?: ReadonlySet<string>,
): boolean {
  const trimmed = tableId?.trim();
  if (!trimmed) return false;
  if (availableTableIds !== undefined) {
    return availableTableIds.has(trimmed);
  }
  const required = Object.prototype.hasOwnProperty.call(TABLE_ID_REQUIRED_DATA_SOURCES, trimmed)
    ? TABLE_ID_REQUIRED_DATA_SOURCES[trimmed]
    : undefined;
  if (!Array.isArray(required) || required.length === 0) {
    return false;
  }
  if (!eff || eff.isAdmin || eff.isGuest) return true;
  // A table is accessible if at least one of its backing data sources is not explicitly denied.
  return required.some((dsKey) => {
    const ds = eff.dataSources?.[dsKey];
    if (!ds) return true;
    return ds.allowed !== false && ds.mode !== 'denied';
  });
}

export function isPeriodExpenseAllowedByPermissions(
  eff: EffectivePermissionsResponse | null | undefined,
  allowPeriodExpenseDetail?: boolean,
): boolean {
  if (allowPeriodExpenseDetail === false) return false;
  if (!eff || eff.isAdmin || eff.isGuest) return true;
  const ds = eff.dataSources?.period_expenses;
  if (ds && (ds.allowed === false || ds.mode === 'denied')) {
    return false;
  }
  return true;
}

export interface PruneFilterConditionsContext {
  readonly route: RouteId;
  readonly effectivePermissions: EffectivePermissionsResponse | null | undefined;
  readonly allowedL1Keys: readonly DepartmentKey[];
  readonly supportedFields?: ReadonlySet<string>;
  readonly visiblePersonKeys?: ReadonlySet<string>;
  readonly visibleProjectContracts?: ReadonlySet<string>;
  readonly visibleProjectNames?: ReadonlySet<string>;
  readonly visibleClientKeys?: ReadonlySet<string>;
  readonly visibleDepartmentKeys?: ReadonlySet<string>;
  readonly allowPeriodExpenseDetail?: boolean;
  readonly enforceRequiredDept?: boolean;
}

export interface PruneFilterConditionsResult {
  readonly conditions: ActiveFilterConditionLike[];
  readonly pruned: boolean;
}

export function pruneFilterConditionsByPermissions(
  rawConditions: readonly ActiveFilterConditionLike[],
  ctx: PruneFilterConditionsContext,
): PruneFilterConditionsResult {
  const {
    route,
    effectivePermissions,
    allowedL1Keys,
    supportedFields,
    visiblePersonKeys,
    visibleProjectContracts,
    visibleProjectNames,
    visibleClientKeys,
    visibleDepartmentKeys,
    allowPeriodExpenseDetail,
    enforceRequiredDept = false,
  } = ctx;

  const filterValuesByVisibleSet = (
    values: readonly string[],
    allowedSet: ReadonlySet<string>,
  ): string[] => {
    if (allowedSet.size === 0) return [];
    const lowerSet = new Set<string>();
    for (const v of allowedSet) lowerSet.add(v.trim().toLowerCase());
    return values.filter((raw) => {
      const trimmed = raw.trim();
      if (!trimmed) return false;
      return allowedSet.has(trimmed) || lowerSet.has(trimmed.toLowerCase());
    });
  };

  const schema = ROUTE_STATE_SCHEMAS[route];
  const wildcardFields = schema?.supportedFilterFields.includes('*');
  const effectiveSupportedFields =
    supportedFields ??
    (wildcardFields
      ? null
      : new Set<string>([
          ...(schema?.supportedFilterFields ?? []),
          ...(schema?.supportedSecondaryFilterFields ?? []),
        ]));

  let pruned = false;
  const isRestrictedUser = Boolean(
    effectivePermissions && !effectivePermissions.isAdmin && !effectivePermissions.isGuest,
  );
  const orgScope = parseVariableScope(effectivePermissions, route);
  const userScope = parseUserVariableScope(effectivePermissions, route, 'owner_user');
  const regionScope = parseEnumVariableScope(effectivePermissions, route, 'region');
  const contractStatusScope = parseEnumVariableScope(
    effectivePermissions,
    route,
    'contract_status',
  );
  const periodAllowed = isPeriodExpenseAllowedByPermissions(
    effectivePermissions,
    allowPeriodExpenseDetail,
  );

  const stage1: ActiveFilterConditionLike[] = [];

  for (const cond of rawConditions) {
    if (!cond || typeof cond.field !== 'string' || !cond.field.trim()) {
      pruned = true;
      continue;
    }
    const field = cond.field.trim();
    if (effectiveSupportedFields && !effectiveSupportedFields.has(field)) {
      pruned = true;
      continue;
    }

    if (PERIOD_LIKE_FILTER_FIELDS.has(field)) {
      if (!periodAllowed) {
        const isPeriodTruthy = (v: string) => {
          const low = v.trim().toLowerCase();
          return (
            low === 'include' ||
            low === 'true' ||
            low === '1' ||
            low === 'yes' ||
            low === '是' ||
            low.includes('期间费用') ||
            low.includes('period')
          );
        };
        const filtered = cond.values.filter((v) => !isPeriodTruthy(v));
        if (filtered.length !== cond.values.length) {
          pruned = true;
        }
        if (filtered.length > 0 && (cond.operator === 'in' || cond.operator === 'eq')) {
          stage1.push({ ...cond, values: filtered });
        } else {
          pruned = true;
        }
        continue;
      }
      stage1.push(cond);
      continue;
    }

    if (PROJECT_CONTRACT_FILTER_FIELDS.has(field) && isRestrictedUser && visibleProjectContracts) {
      const nextVals = filterValuesByVisibleSet(cond.values, visibleProjectContracts);
      if (nextVals.length !== cond.values.length) pruned = true;
      if (nextVals.length > 0) {
        stage1.push({ ...cond, values: nextVals });
      } else {
        pruned = true;
      }
      continue;
    }

    if (PROJECT_NAME_FILTER_FIELDS.has(field) && isRestrictedUser && visibleProjectNames) {
      const nextVals = filterValuesByVisibleSet(cond.values, visibleProjectNames);
      if (nextVals.length !== cond.values.length) pruned = true;
      if (nextVals.length > 0) {
        stage1.push({ ...cond, values: nextVals });
      } else {
        pruned = true;
      }
      continue;
    }

    if (CLIENT_FILTER_FIELDS.has(field) && isRestrictedUser && visibleClientKeys) {
      const nextVals = filterValuesByVisibleSet(cond.values, visibleClientKeys);
      if (nextVals.length !== cond.values.length) pruned = true;
      if (nextVals.length > 0) {
        stage1.push({ ...cond, values: nextVals });
      } else {
        pruned = true;
      }
      continue;
    }

    if (PERSON_LIKE_FILTER_FIELDS.has(field) && isRestrictedUser) {
      const nextVals = cond.values.filter((rawVal) => {
        const val = rawVal.trim();
        if (!val) return false;
        const lower = val.toLowerCase();
        // Opaque privacy-masked filter tokens (`uid:<userId>` or `masked:<label>`)
        if (lower.startsWith('uid:')) {
          const uid = lower.slice(4).trim();
          if (!uid) return false;
          if (!userScope.isWildcard) {
            const stripped = uid.startsWith('feishu:') ? uid.slice(7).trim() : uid;
            if (!userScope.allowedUserSet.has(uid) && !userScope.allowedUserSet.has(stripped)) {
              return false;
            }
          }
          if (visiblePersonKeys && visiblePersonKeys.size === 0) {
            return false;
          }
          return true;
        }
        if (lower.startsWith('masked:')) {
          if (!userScope.isWildcard) return false;
          if (visiblePersonKeys && visiblePersonKeys.size === 0) return false;
          return true;
        }
        if (!userScope.isWildcard) {
          const stripped = lower.startsWith('feishu:') ? lower.slice(7).trim() : lower;
          if (!userScope.allowedUserSet.has(lower) && !userScope.allowedUserSet.has(stripped)) {
            return false;
          }
        }
        if (visiblePersonKeys && visiblePersonKeys.size > 0) {
          if (!visiblePersonKeys.has(val)) {
            let matched = false;
            for (const visible of visiblePersonKeys) {
              if (visible.toLowerCase() === lower) {
                matched = true;
                break;
              }
            }
            if (!matched) return false;
          }
        } else if (visiblePersonKeys && visiblePersonKeys.size === 0) {
          return false;
        }
        return true;
      });
      if (nextVals.length !== cond.values.length) {
        pruned = true;
      }
      if (nextVals.length > 0) {
        stage1.push({ ...cond, values: nextVals });
      } else {
        pruned = true;
      }
      continue;
    }

    if (field === 'region' && isRestrictedUser && !regionScope.isWildcard) {
      const nextVals = cond.values.filter((v) =>
        regionScope.allowedValueSet.has(v.trim().toLowerCase()),
      );
      if (nextVals.length !== cond.values.length) pruned = true;
      if (nextVals.length > 0) {
        stage1.push({ ...cond, values: nextVals });
      } else {
        pruned = true;
      }
      continue;
    }

    if (
      (field === 'contractStatus' || field === 'contract_status') &&
      isRestrictedUser &&
      !contractStatusScope.isWildcard
    ) {
      const nextVals = cond.values.filter((v) =>
        contractStatusScope.allowedValueSet.has(v.trim().toLowerCase()),
      );
      if (nextVals.length !== cond.values.length) pruned = true;
      if (nextVals.length > 0) {
        stage1.push({ ...cond, values: nextVals });
      } else {
        pruned = true;
      }
      continue;
    }

    const isBareL2ValueAuthorized = (rawVal: string): boolean => {
      const trimmed = rawVal.trim();
      if (!trimmed) return false;
      const low = trimmed.toLowerCase();
      // 1. Reject/authorize known L1 keys or aliases immediately (e.g. 'china', '中国区', 'ibg', '国际业务部')
      const canonicalL1 = resolveCanonicalL1Key(trimmed);
      if (canonicalL1) {
        return orgScope.allowedL1Set.has(canonicalL1);
      }
      // 2. Statically resolve known catalog L2 keys, zh/en labels, fullLabels & aliases
      //    (e.g. '华北区', 'North China', '电网事业部', 'SEA Region') under per-page org scope
      const l2Meta = resolveCanonicalL2Meta(trimmed);
      if (l2Meta) {
        return isL2SubDeptAllowed(l2Meta.l2Name, l2Meta.parentKey, effectivePermissions, {
          pageId: route,
        });
      }
      // 3. If dataset-backed visibleDepartmentKeys are available, match authorized dynamic L2 sub-depts
      //    and re-verify against the target route's page-scoped org permissions
      if (visibleDepartmentKeys) {
        if (visibleDepartmentKeys.size === 0) return false;
        for (const k of visibleDepartmentKeys) {
          if (k.startsWith('l2:')) {
            const subPart = k.slice(3);
            const sep = subPart.indexOf(':');
            const parentKey = sep > 0 ? subPart.slice(0, sep).trim() : undefined;
            const subName = sep >= 0 ? subPart.slice(sep + 1).trim() : subPart.trim();
            if (
              (k.toLowerCase() === low || subName.toLowerCase() === low) &&
              isL2SubDeptAllowed(subName, parentKey, effectivePermissions, { pageId: route })
            ) {
              return true;
            }
          } else if (k.toLowerCase() === low) {
            const l1 = resolveCanonicalL1Key(k) ?? k;
            if (orgScope.allowedL1Set.has(l1)) return true;
          }
        }
        return false;
      }
      // 4. Without dataset-backed visibleDepartmentKeys: only match explicit L2 entries in scope
      //    (fail closed for arbitrary unknown/non-catalog strings so unauthorized L2s never leak)
      if (orgScope.allowedL2ByL1.size > 0) {
        for (const [l1Key, l2Set] of orgScope.allowedL2ByL1.entries()) {
          if (!orgScope.allowedL1Set.has(l1Key)) continue;
          for (const allowedL2 of l2Set) {
            if (allowedL2.trim().toLowerCase() === low) return true;
          }
        }
      }
      return false;
    };

    if (SUBDEPT_LIKE_FILTER_FIELDS.has(field) && isRestrictedUser && !orgScope.isWildcard) {
      const nextVals = cond.values.filter(isBareL2ValueAuthorized);
      if (nextVals.length !== cond.values.length) pruned = true;
      if (nextVals.length > 0) {
        stage1.push({ ...cond, values: nextVals });
      } else {
        pruned = true;
      }
      continue;
    }

    if (
      ORG_LIKE_FILTER_FIELDS.has(field) &&
      field !== 'department' &&
      field !== 'org' &&
      isRestrictedUser &&
      !orgScope.isWildcard
    ) {
      const singleValAllowed = (rawVal: string) => {
        if (field === 'costCenter') {
          const canonicalL1 = resolveCanonicalL1Key(rawVal);
          if (canonicalL1) {
            return orgScope.allowedL1Set.has(canonicalL1);
          }
          if (!rawVal.startsWith('l2:') && !rawVal.includes('::')) {
            return isBareL2ValueAuthorized(rawVal);
          }
        }
        const test = enforceRequiredDeptConditions(
          [{ field: 'department', operator: 'in', values: [rawVal] }],
          allowedL1Keys,
          effectivePermissions,
          route,
        );
        const matched = test.find((c) => c.field === 'department');
        if (!matched) return false;
        const low = rawVal.trim().toLowerCase();
        return matched.values.some((mv) => mv.trim().toLowerCase() === low);
      };
      const nextVals = cond.values.filter(singleValAllowed);
      if (nextVals.length !== cond.values.length) pruned = true;
      if (nextVals.length > 0) {
        stage1.push({ ...cond, values: nextVals });
      } else {
        pruned = true;
      }
      continue;
    }

    stage1.push(cond);
  }

  // Enforce department/org conditions via canonical enforceRequiredDeptConditions
  const hasDeptOrOrgCond = stage1.some((c) => c.field === 'department' || c.field === 'org');
  let finalConditions = stage1;
  if (hasDeptOrOrgCond || enforceRequiredDept) {
    // Map 'org' temporarily to 'department' if present so enforceRequiredDeptConditions handles it identically
    const orgFieldName = stage1.some((c) => c.field === 'org') ? 'org' : 'department';
    const mapped = stage1.map((c) =>
      c.field === 'org' ? { ...c, field: 'department' } : c,
    );
    const enforced = enforceRequiredDeptConditions(
      mapped,
      allowedL1Keys,
      effectivePermissions,
      route,
    );
    if (!enforceRequiredDept && isRestrictedUser && !orgScope.isWildcard && hasDeptOrOrgCond) {
      // On routes whose dataset is already scoped by RLS (enforceRequiredDept === false),
      // if all values of a department/org filter were unauthorized and enforceRequiredDeptConditions
      // synthesized a fallback default chip, drop the dead filter chip instead of keeping a
      // mismatched demo key chip (e.g. 'china' against localized '中国区' in Pivot/Funnel).
      const origDept = mapped.find((c) => c.field === 'department');
      const enforcedDept = enforced.find((c) => c.field === 'department');
      const isUserMatch = origDept?.operator === 'org_matches_user';
      const origLowerSet = new Set((origDept?.values ?? []).map((v) => v.trim().toLowerCase()));
      const keptAnyOriginal =
        isUserMatch ||
        (enforcedDept?.values ?? []).some((v) => {
          const low = v.trim().toLowerCase();
          if (origLowerSet.has(low)) return true;
          if (v.startsWith('l2:')) {
            const parent = v.slice(3).split(':')[0]?.trim().toLowerCase();
            return Boolean(parent && origLowerSet.has(parent));
          }
          return false;
        });
      finalConditions = enforced
        .filter((c) => {
          if (c.field === 'department' && !keptAnyOriginal) return false;
          return true;
        })
        .map((c) =>
          c.field === 'department' &&
          orgFieldName === 'org' &&
          !stage1.some((s) => s.field === 'department')
            ? { ...c, field: 'org' }
            : c,
        );
    } else {
      finalConditions = enforced
        .map((c) =>
          c.field === 'department' &&
          orgFieldName === 'org' &&
          !stage1.some((s) => s.field === 'department')
            ? { ...c, field: 'org' }
            : c,
        )
        .filter((c) => {
          if (
            !enforceRequiredDept &&
            !hasDeptOrOrgCond &&
            (c.field === 'department' || c.field === 'org')
          ) {
            return false;
          }
          return true;
        });
    }
    if (
      encodeFilterConditionsParam(finalConditions) !== encodeFilterConditionsParam(stage1)
    ) {
      pruned = true;
    }
  }

  return { conditions: finalConditions, pruned };
}

export function normalizeCleanPath(input: string): string {
  let cleaned = input.trim();
  if (cleaned.startsWith('#')) {
    cleaned = cleaned.slice(1);
  }
  const hashIdx = cleaned.indexOf('#');
  if (hashIdx >= 0) {
    cleaned = cleaned.slice(0, hashIdx);
  }
  if (!cleaned.startsWith('/')) {
    cleaned = `/${cleaned}`;
  }
  cleaned = cleaned.replace(/\/{2,}/g, '/');
  if (cleaned.length > 1 && cleaned.endsWith('/')) {
    cleaned = cleaned.slice(0, -1);
  }
  return cleaned || '/';
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export interface ParsedRouteLocation {
  readonly route: RouteId;
  readonly pathname: string;
  readonly selectedProjectContract: string | null;
  readonly projectDetailTab: 'ledger' | 'budget' | 'activity';
  readonly selectedPersonKey: string | null;
  readonly selectedDepartmentKey: string | null;
  readonly selectedClientKey: string | null;
}

const VALID_ROUTE_SET = new Set<string>(Object.keys(ROUTE_STATE_SCHEMAS));

export function parseRoutePathname(pathname: string, search = ''): ParsedRouteLocation {
  const normalized = normalizeCleanPath(pathname);
  const queryTab = (() => {
    if (!search) return null;
    try {
      return new URLSearchParams(search).get('tab')?.trim().toLowerCase() ?? null;
    } catch {
      return null;
    }
  })();

  if (normalized === '/') {
    return {
      route: 'overview-today',
      pathname: '/overview-today',
      selectedProjectContract: null,
      projectDetailTab: 'ledger',
      selectedPersonKey: null,
      selectedDepartmentKey: null,
      selectedClientKey: null,
    };
  }
  if (normalized === '/overview') {
    return {
      route: 'overview',
      pathname: '/overview',
      selectedProjectContract: null,
      projectDetailTab: 'ledger',
      selectedPersonKey: null,
      selectedDepartmentKey: null,
      selectedClientKey: null,
    };
  }
  const stripped = normalized.slice(1);
  const [head = '', ...rest] = stripped.split('/');
  if ((head === 'projects' || head === 'project-detail') && rest.length > 0) {
    const lastSeg = rest[rest.length - 1]?.trim();
    if (
      rest.length >= 2 &&
      (lastSeg === 'ledger' || lastSeg === 'budget' || lastSeg === 'activity')
    ) {
      const contractSeg = rest.slice(0, -1).join('/').trim();
      if (contractSeg) {
        const contractNo = safeDecode(contractSeg);
        const tabFromQueryOrSeg: 'ledger' | 'budget' | 'activity' =
          queryTab === 'budget' || queryTab === 'activity' || queryTab === 'ledger'
            ? queryTab
            : lastSeg;
        return {
          route: 'project-detail',
          pathname: `/projects/${encodeURIComponent(contractNo)}`,
          selectedProjectContract: contractNo,
          projectDetailTab: tabFromQueryOrSeg,
          selectedPersonKey: null,
          selectedDepartmentKey: null,
          selectedClientKey: null,
        };
      }
    }
    const param = rest.join('/').trim();
    if (param) {
      const contractNo = safeDecode(param);
      const tabFromQuery: 'ledger' | 'budget' | 'activity' =
        queryTab === 'budget' || queryTab === 'activity' ? queryTab : 'ledger';
      return {
        route: 'project-detail',
        pathname: `/projects/${encodeURIComponent(contractNo)}`,
        selectedProjectContract: contractNo,
        projectDetailTab: tabFromQuery,
        selectedPersonKey: null,
        selectedDepartmentKey: null,
        selectedClientKey: null,
      };
    }
  }
  const param = rest.join('/').trim();
  if ((head === 'people' || head === 'person-detail') && param) {
    const personKey = safeDecode(param);
    return {
      route: 'person-detail',
      pathname: `/people/${encodeURIComponent(personKey)}`,
      selectedProjectContract: null,
      projectDetailTab: 'ledger',
      selectedPersonKey: personKey,
      selectedDepartmentKey: null,
      selectedClientKey: null,
    };
  }
  if ((head === 'departments' || head === 'department-detail') && param) {
    const deptKey = safeDecode(param);
    return {
      route: 'department-detail',
      pathname: `/departments/${encodeURIComponent(deptKey)}`,
      selectedProjectContract: null,
      projectDetailTab: 'ledger',
      selectedPersonKey: null,
      selectedDepartmentKey: deptKey,
      selectedClientKey: null,
    };
  }
  if ((head === 'clients' || head === 'client-detail') && param) {
    const clientKey = safeDecode(param);
    return {
      route: 'client-detail',
      pathname: `/clients/${encodeURIComponent(clientKey)}`,
      selectedProjectContract: null,
      projectDetailTab: 'ledger',
      selectedPersonKey: null,
      selectedDepartmentKey: null,
      selectedClientKey: clientKey,
    };
  }
  if (head === 'activities' || head === 'calendar') {
    return {
      route: 'activities',
      pathname: '/activities',
      selectedProjectContract: null,
      projectDetailTab: 'ledger',
      selectedPersonKey: null,
      selectedDepartmentKey: null,
      selectedClientKey: null,
    };
  }
  if (head === 'device') {
    return {
      route: 'device',
      pathname: '/device',
      selectedProjectContract: null,
      projectDetailTab: 'ledger',
      selectedPersonKey: null,
      selectedDepartmentKey: null,
      selectedClientKey: null,
    };
  }
  if (head === 'managers') {
    return {
      route: 'manager-efficiency',
      pathname: '/manager-efficiency',
      selectedProjectContract: null,
      projectDetailTab: 'ledger',
      selectedPersonKey: null,
      selectedDepartmentKey: null,
      selectedClientKey: null,
    };
  }
  if (head === 'people' && !param) {
    return {
      route: 'people-table',
      pathname: '/people-table',
      selectedProjectContract: null,
      projectDetailTab: 'ledger',
      selectedPersonKey: null,
      selectedDepartmentKey: null,
      selectedClientKey: null,
    };
  }
  if (head === 'analytics') {
    return {
      route: 'pivot',
      pathname: '/pivot',
      selectedProjectContract: null,
      projectDetailTab: 'ledger',
      selectedPersonKey: null,
      selectedDepartmentKey: null,
      selectedClientKey: null,
    };
  }
  const resolvedRoute = VALID_ROUTE_SET.has(head) ? (head as RouteId) : 'overview';
  return {
    route: resolvedRoute,
    pathname: `/${resolvedRoute}`,
    selectedProjectContract: null,
    projectDetailTab: 'ledger',
    selectedPersonKey: null,
    selectedDepartmentKey: null,
    selectedClientKey: null,
  };
}

export function canonicalizeSearchParamsForRoute(
  route: RouteId,
  rawParams: URLSearchParams,
): URLSearchParams {
  const allowedKeys = getAllowedQueryKeysForRoute(route);
  const entries: Array<[string, string]> = [];
  const seen = new Set<string>();
  rawParams.forEach((value, key) => {
    const trimmedKey = key.trim();
    const trimmedVal = value.trim();
    if (!trimmedKey || !trimmedVal || seen.has(trimmedKey)) return;
    if (!allowedKeys.has(trimmedKey)) return;
    seen.add(trimmedKey);
    entries.push([trimmedKey, trimmedVal]);
  });
  entries.sort((a, b) => a[0].localeCompare(b[0]));
  const out = new URLSearchParams();
  for (const [k, v] of entries) {
    out.set(k, v);
  }
  return out;
}

export function buildCanonicalRouteUrl(pathname: string, search = ''): string {
  const parsed = parseRoutePathname(pathname, search);
  const params = new URLSearchParams(search);
  if (parsed.route === 'project-detail' && parsed.projectDetailTab !== 'ledger') {
    params.set('tab', parsed.projectDetailTab);
  } else if (parsed.route === 'project-detail' && params.get('tab') === 'ledger') {
    params.delete('tab');
  }
  const canonicalParams = canonicalizeSearchParamsForRoute(parsed.route, params);
  const qs = canonicalParams.toString();
  return qs ? `${parsed.pathname}?${qs}` : parsed.pathname;
}

export function normalizeSafeRelativeRouteUrl(rawUrl: string | null | undefined): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (
    !trimmed ||
    trimmed.length > 4096 ||
    /[\u0000-\u001f\u007f\\]/.test(trimmed) ||
    !trimmed.startsWith('/') ||
    trimmed.startsWith('//') ||
    trimmed.startsWith('/\\')
  ) {
    return null;
  }
  try {
    const parsed = new URL(trimmed, 'http://localhost.invalid');
    if (parsed.origin !== 'http://localhost.invalid' || parsed.pathname.startsWith('//')) {
      return null;
    }
    return buildCanonicalRouteUrl(parsed.pathname, parsed.search);
  } catch {
    return null;
  }
}

export function canonicalizeFavoriteRouteUrl(rawUrl: string | null | undefined): string | null {
  const safe = normalizeSafeRelativeRouteUrl(rawUrl);
  if (!safe) return null;
  const qIdx = safe.indexOf('?');
  const path = qIdx >= 0 ? safe.slice(0, qIdx) : safe;
  const search = qIdx >= 0 ? safe.slice(qIdx) : '';
  const parsed = parseRoutePathname(path, search);
  if (!isRouteFavoritable(parsed.route)) {
    return null;
  }
  return safe;
}

export interface InheritableSourceVariants {
  readonly departmentScope: DepartmentKey | 'all';
  readonly isDateRangeCustomized: boolean;
  readonly dateRangePreset: DateRangePresetId | 'custom';
  readonly dateRange: DateRangeValue;
  readonly includePeriodExpense: boolean;
}

export interface VariantPruningContext {
  readonly effectivePermissions: EffectivePermissionsResponse | null | undefined;
  readonly effectivePermissionsReady?: boolean;
  readonly departmentOptions: readonly DepartmentOptionLike[];
  readonly allowedL1Keys?: readonly DepartmentKey[];
  readonly visibleProjectContracts?: ReadonlySet<string>;
  readonly visibleProjectNames?: ReadonlySet<string>;
  readonly visiblePersonKeys?: ReadonlySet<string>;
  readonly visibleDepartmentKeys?: ReadonlySet<string>;
  readonly visibleClientKeys?: ReadonlySet<string>;
  readonly availableTableIds?: ReadonlySet<string>;
  readonly allowPeriodExpenseDetail?: boolean;
  readonly datasetReady?: boolean;
}

/**
 * Same-Variant-Only Cross-Page Inheritance:
 * Computes the query string to carry onto `targetRoute` when navigating from another page.
 * ONLY includes variants declared by `targetRoute`'s schema AND authorized by `effectivePermissions`.
 */
export function buildInheritedSearchForRoute(
  targetRoute: RouteId,
  source: InheritableSourceVariants,
  ctx: VariantPruningContext,
): string {
  const params = new URLSearchParams();

  if (routeSupportsVariant(targetRoute, 'bu')) {
    const clampedBu = clampDepartmentScope(
      source.departmentScope,
      ctx.departmentOptions,
      ctx.effectivePermissions,
      targetRoute,
    );
    const scope = parseVariableScope(ctx.effectivePermissions, targetRoute);
    // Persist explicit non-'all' BU selection when user can choose among multiple options or has a specific BU active
    if (clampedBu !== 'all' && (scope.allowUnfilteredAll || scope.allowedL1Keys.length > 1)) {
      params.set('bu', clampedBu);
    }
  }

  if (routeSupportsVariant(targetRoute, 'dateRange') && source.isDateRangeCustomized) {
    const serialized = serializeRouteDateRangeParams({
      isCustomized: source.isDateRangeCustomized,
      preset: source.dateRangePreset,
      range: source.dateRange,
    });
    for (const [k, v] of Object.entries(serialized)) {
      if (v) params.set(k, v);
    }
  }

  if (
    routeSupportsVariant(targetRoute, 'periodExpense') &&
    source.includePeriodExpense &&
    isPeriodExpenseAllowedByPermissions(ctx.effectivePermissions, ctx.allowPeriodExpenseDetail)
  ) {
    params.set('period', '1');
  }

  const canonical = canonicalizeSearchParamsForRoute(targetRoute, params);
  const qs = canonical.toString();
  return qs ? `?${qs}` : '';
}

export interface SanitizedRouteResult {
  readonly url: string;
  readonly pathname: string;
  readonly search: string;
  readonly route: RouteId;
  readonly redirected: boolean;
  readonly pruned: boolean;
  readonly prunedReasons: readonly string[];
}

function isEntityDetailAuthorized(
  parsed: ParsedRouteLocation,
  ctx: VariantPruningContext,
): boolean {
  const eff = ctx.effectivePermissions;
  if (!eff || eff.isAdmin || eff.isGuest || ctx.effectivePermissionsReady === false) {
    return true;
  }
  if (parsed.route === 'department-detail' && parsed.selectedDepartmentKey) {
    const deptKey = parsed.selectedDepartmentKey.trim();
    const scope = parseVariableScope(eff, 'department-detail');
    if (deptKey.startsWith('l2:')) {
      const rem = deptKey.slice(3);
      const colonIdx = rem.indexOf(':');
      if (colonIdx > 0) {
        const parentKey = rem.slice(0, colonIdx).trim();
        const l2Name = rem.slice(colonIdx + 1).trim();
        return isL2SubDeptAllowed(l2Name, parentKey, eff, { pageId: 'department-detail' });
      }
      return isL2SubDeptAllowed(rem.trim(), undefined, eff, { pageId: 'department-detail' });
    }
    if (!scope.isWildcard && !scope.allowedL1Set.has(deptKey)) {
      return false;
    }
    if (ctx.datasetReady && ctx.visibleDepartmentKeys && ctx.visibleDepartmentKeys.size > 0) {
      return ctx.visibleDepartmentKeys.has(deptKey);
    }
    return true;
  }
  if (!ctx.datasetReady) {
    return true;
  }
  if (parsed.route === 'project-detail' && parsed.selectedProjectContract) {
    if (ctx.visibleProjectContracts) {
      return ctx.visibleProjectContracts.has(parsed.selectedProjectContract.trim());
    }
    return true;
  }
  if (parsed.route === 'person-detail' && parsed.selectedPersonKey) {
    if (ctx.visiblePersonKeys) {
      return ctx.visiblePersonKeys.has(parsed.selectedPersonKey.trim());
    }
    return true;
  }
  if (parsed.route === 'client-detail' && parsed.selectedClientKey) {
    if (ctx.visibleClientKeys) {
      return ctx.visibleClientKeys.has(parsed.selectedClientKey.trim());
    }
    return true;
  }
  return true;
}

/**
 * Full Route Sanitization + Immediate effectivePermissions / RLS Intersection & Pruning:
 * 1. Validates page access (isPageAllowed).
 * 2. Validates entity access for detail routes.
 * 3. Strips undeclared query keys (same-variant-only, zero ghost chips).
 * 4. Intersects BU, org/department filters, member filters, periodExpense, and dataSource (`table`)
 *    against `effectivePermissions`, immediately downgrading/removing unauthorized values.
 */
export function sanitizeAndPruneRouteUrl(
  rawUrl: string,
  ctx: VariantPruningContext,
): SanitizedRouteResult {
  const safe = normalizeSafeRelativeRouteUrl(rawUrl) ?? '/overview-today';
  const qIdx = safe.indexOf('?');
  const rawPathname = qIdx >= 0 ? safe.slice(0, qIdx) : safe;
  const rawSearch = qIdx >= 0 ? safe.slice(qIdx) : '';
  const parsed = parseRoutePathname(rawPathname, rawSearch);
  const prunedReasons: string[] = [];
  const eff = ctx.effectivePermissions;
  const enforcePerms = Boolean(eff && ctx.effectivePermissionsReady !== false);

  // 1. Page-level access check
  if (
    enforcePerms &&
    parsed.route !== 'login' &&
    parsed.route !== 'status' &&
    parsed.route !== 'device' &&
    !isPageAllowed(parsed.route, eff)
  ) {
    const fallbackRoute = getFirstAllowedRoute(eff);
    const fallbackPath = `/${fallbackRoute}`;
    return {
      url: fallbackPath,
      pathname: fallbackPath,
      search: '',
      route: fallbackRoute,
      redirected: true,
      pruned: true,
      prunedReasons: ['page_denied'],
    };
  }

  // 2. Entity-level access check on detail routes
  if (enforcePerms && !isEntityDetailAuthorized(parsed, ctx)) {
    const preferredParent: RouteId =
      parsed.route === 'project-detail'
        ? 'projects'
        : parsed.route === 'client-detail'
          ? 'clients'
          : parsed.route === 'department-detail'
            ? 'departments'
            : 'people-cost';
    const fallbackRoute = isPageAllowed(preferredParent, eff)
      ? preferredParent
      : getFirstAllowedRoute(eff);
    const fallbackPath = `/${fallbackRoute}`;
    return {
      url: fallbackPath,
      pathname: fallbackPath,
      search: '',
      route: fallbackRoute,
      redirected: true,
      pruned: true,
      prunedReasons: ['entity_denied'],
    };
  }

  // 3. Schema query key filtering
  const rawParams = new URLSearchParams(rawSearch);
  if (parsed.route === 'project-detail' && parsed.projectDetailTab !== 'ledger') {
    rawParams.set('tab', parsed.projectDetailTab);
  }
  const allowedKeys = getAllowedQueryKeysForRoute(parsed.route);
  const filteredParams = new URLSearchParams();
  rawParams.forEach((value, key) => {
    const trimmedKey = key.trim();
    const trimmedVal = value.trim();
    if (!trimmedKey || !trimmedVal) {
      prunedReasons.push(`empty_param:${trimmedKey}`);
      return;
    }
    if (!allowedKeys.has(trimmedKey)) {
      prunedReasons.push(`undeclared_param:${trimmedKey}`);
      return;
    }
    filteredParams.set(trimmedKey, trimmedVal);
  });

  // 4. Route-specific canonicalization & immediate effectivePermissions intersection
  if (parsed.route === 'permissions') {
    const rawTab = filteredParams.get('tab');
    if (rawTab) {
      const canonicalTab = permissionsTabToUrlParam(parsePermissionsTabParam(rawTab));
      if (canonicalTab !== rawTab) {
        filteredParams.set('tab', canonicalTab);
        prunedReasons.push('permissions_tab_normalized');
      }
    }
  }

  if (parsed.route === 'project-detail' && filteredParams.get('tab') === 'ledger') {
    filteredParams.delete('tab');
  }

  const allowedL1Keys =
    ctx.allowedL1Keys ??
    ctx.departmentOptions.filter((o) => o.value !== 'all').map((o) => o.value);

  // 4a. BU variant pruning
  if (routeSupportsVariant(parsed.route, 'bu') && filteredParams.has('bu') && enforcePerms) {
    const requestedBu = filteredParams.get('bu')! as DepartmentKey | 'all';
    const clampedBu = clampDepartmentScope(
      requestedBu,
      ctx.departmentOptions,
      eff,
      parsed.route,
    );
    const scope = parseVariableScope(eff, parsed.route);
    if (clampedBu !== requestedBu) {
      prunedReasons.push('bu_unauthorized');
      if (clampedBu === 'all' || (!scope.allowUnfilteredAll && scope.allowedL1Keys.length <= 1)) {
        filteredParams.delete('bu');
      } else {
        filteredParams.set('bu', clampedBu);
      }
    } else if (clampedBu === 'all') {
      filteredParams.delete('bu');
    }
  }

  // 4b. Period expense variant pruning
  if (
    routeSupportsVariant(parsed.route, 'periodExpense') &&
    filteredParams.has('period') &&
    enforcePerms
  ) {
    if (!isPeriodExpenseAllowedByPermissions(eff, ctx.allowPeriodExpenseDetail)) {
      filteredParams.delete('period');
      prunedReasons.push('period_expense_denied');
    } else if (filteredParams.get('period') !== '1') {
      filteredParams.delete('period');
    }
  }

  // 4c. Data source / table variant pruning (Pivot / Funnel)
  if (routeSupportsVariant(parsed.route, 'dataSource') && filteredParams.has('table') && enforcePerms) {
    const requestedTable = filteredParams.get('table')!;
    if (!isTableIdAllowedByPermissions(requestedTable, eff, ctx.availableTableIds)) {
      filteredParams.delete('table');
      filteredParams.delete('view');
      filteredParams.delete('filters');
      filteredParams.delete('layout');
      filteredParams.delete('stageField');
      filteredParams.delete('breakdown');
      filteredParams.delete('valField');
      prunedReasons.push('data_source_denied');
    }
  }

  // 4d. Filter conditions pruning (primary `filters` and secondary `mgrFilters`)
  if (filteredParams.has('filters')) {
    const rawFilters = filteredParams.get('filters')?.trim() ?? '';
    const isExplicitEmptyOverride = rawFilters === '[]' && filteredParams.has('view');
    const decoded = decodeFilterConditionsParam(rawFilters);
    const prunedRes = pruneFilterConditionsByPermissions(decoded, {
      route: parsed.route,
      effectivePermissions: enforcePerms ? eff : null,
      allowedL1Keys,
      visiblePersonKeys: ctx.datasetReady ? ctx.visiblePersonKeys : undefined,
      visibleProjectContracts: ctx.datasetReady ? ctx.visibleProjectContracts : undefined,
      visibleProjectNames: ctx.datasetReady ? ctx.visibleProjectNames : undefined,
      visibleClientKeys: ctx.datasetReady ? ctx.visibleClientKeys : undefined,
      visibleDepartmentKeys: ctx.datasetReady ? ctx.visibleDepartmentKeys : undefined,
      allowPeriodExpenseDetail: ctx.allowPeriodExpenseDetail,
      enforceRequiredDept: false,
    });
    if (prunedRes.pruned) {
      prunedReasons.push('filters_pruned');
    }
    const reencoded = encodeFilterConditionsParam(prunedRes.conditions);
    if (reencoded) {
      filteredParams.set('filters', reencoded);
    } else if (isExplicitEmptyOverride) {
      filteredParams.set('filters', '[]');
    } else {
      filteredParams.delete('filters');
    }
  }

  if (filteredParams.has('mgrFilters')) {
    const schema = ROUTE_STATE_SCHEMAS[parsed.route];
    const decoded = decodeFilterConditionsParam(filteredParams.get('mgrFilters'));
    const prunedRes = pruneFilterConditionsByPermissions(decoded, {
      route: parsed.route,
      effectivePermissions: enforcePerms ? eff : null,
      allowedL1Keys,
      supportedFields: new Set(schema.supportedSecondaryFilterFields ?? []),
      visiblePersonKeys: ctx.datasetReady ? ctx.visiblePersonKeys : undefined,
      visibleProjectContracts: ctx.datasetReady ? ctx.visibleProjectContracts : undefined,
      visibleProjectNames: ctx.datasetReady ? ctx.visibleProjectNames : undefined,
      visibleClientKeys: ctx.datasetReady ? ctx.visibleClientKeys : undefined,
      visibleDepartmentKeys: ctx.datasetReady ? ctx.visibleDepartmentKeys : undefined,
      allowPeriodExpenseDetail: ctx.allowPeriodExpenseDetail,
      enforceRequiredDept: false,
    });
    if (prunedRes.pruned) {
      prunedReasons.push('mgr_filters_pruned');
    }
    const reencoded = encodeFilterConditionsParam(prunedRes.conditions);
    if (reencoded) {
      filteredParams.set('mgrFilters', reencoded);
    } else {
      filteredParams.delete('mgrFilters');
    }
  }

  // 4e. Date range parameter validation
  if (routeSupportsVariant(parsed.route, 'dateRange')) {
    const hasAnyDateParam =
      filteredParams.has('datePreset') ||
      filteredParams.has('dateFrom') ||
      filteredParams.has('dateTo');
    if (hasAnyDateParam) {
      const parsedDate = parseRouteDateRangeParams(filteredParams);
      if (!parsedDate) {
        filteredParams.delete('datePreset');
        filteredParams.delete('dateFrom');
        filteredParams.delete('dateTo');
        prunedReasons.push('invalid_date_range');
      } else if (parsedDate.preset !== 'custom') {
        filteredParams.set('datePreset', parsedDate.preset);
        filteredParams.delete('dateFrom');
        filteredParams.delete('dateTo');
      } else if (parsedDate.range) {
        filteredParams.set('datePreset', 'custom');
        filteredParams.set('dateFrom', parsedDate.range.startDate);
        filteredParams.set('dateTo', parsedDate.range.endDate);
      }
    }
  }

  const canonicalParams = canonicalizeSearchParamsForRoute(parsed.route, filteredParams);
  const qs = canonicalParams.toString();
  const nextSearch = qs ? `?${qs}` : '';
  const nextUrl = `${parsed.pathname}${nextSearch}`;

  return {
    url: nextUrl,
    pathname: parsed.pathname,
    search: nextSearch,
    route: parsed.route,
    redirected: false,
    pruned: prunedReasons.length > 0 || nextUrl !== safe,
    prunedReasons,
  };
}
