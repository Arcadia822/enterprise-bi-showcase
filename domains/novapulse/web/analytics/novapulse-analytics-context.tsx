import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  AnalyticsEngineError,
  DuckDbWorkerEngine,
  WaveSliceLoader,
  createTieredSliceCache,
  intersectCompiledDuckDbWhere,
  type SliceCacheStore,
  type SliceCacheTier,
  type SliceLoaderProgress,
  type WaveLoaderPhase,
} from '@local-bi/analytics-core';
import type {
  BiShellRuntimeContext,
  CompiledDuckDbWhere,
  DataSourceExpressionOperator,
  DataSourceFieldType,
  DatasetTaxonomyManifest,
  DetailDrilldownScope,
  EffectivePageVariablePermission,
  EffectivePermissionsResponse,
  OrgHierarchyBindingMode,
  PageVariableModeV2,
  PlatformRole,
  ResolvedDataSourceCondition,
  ResolvedDataSourceExpressionClause,
  SliceAuthzSummary,
  TwoLayerAuthzSnapshot,
  UiPermissionsSummary,
  VariableDynamicBinding,
} from '@local-bi/contracts';
import { NOVAPULSE_DATA_SOURCE_KEYS } from '../../contracts/permissions.ts';
import {
  NOVAPULSE_BUSINESS_UNITS,
  NOVAPULSE_L2_DEPARTMENTS,
} from '../../contracts/domain-taxonomy.ts';
import {
  EMPTY_BI_DATASET,
  buildDatasetFromLakehouse,
  type LakehouseAccountManagerRow,
  type LakehouseBudgetReviewRow,
  type LakehouseCalendarMilestoneRow,
  type LakehouseCollectionRow,
  type LakehouseDailyCashflowSummaryRow,
  type LakehouseDeptMonthlySummaryRow,
  type LakehouseExpenseRow,
  type LakehouseLedgerRow,
  type LakehouseMonthlyCubeRow,
  type LakehouseProjectBoardRow,
  type LakehouseProjectRow,
} from '../data/lakehouse-adapter.ts';
import type { BiDataset, DepartmentKey } from '../data/types.ts';
import {
  isLakehouseExpensesRawRowAllowedByDataSource,
  isLakehouseLedgerRawRowAllowedByDataSource,
  isLakehouseRawRowAllowedByDataSource,
  isRecordAllowedByDataSource,
  liveLedgerRowToCashflowRecord,
} from '../lib/permissions-scope.ts';
import {
  NOVAPULSE_ANALYTICS_VIEWS,
  buildNovaPulseDeptBreakdownQuery,
  buildNovaPulseDrilldownQuery,
  buildNovaPulseOverviewSummaryQuery,
  buildNovaPulsePivotQuery,
  buildNovaPulseProjectBoardSummaryQuery,
  buildNovaPulseTableScanQuery,
  stripWhereIfColumnsPruned,
  wrapMissingUserIdColumnIfNeeded,
  type NovaPulseAnalyticsViewName,
  type NovaPulseDrilldownViewName,
  type NovaPulsePivotGroupByColumn,
} from './novapulse-schemas.ts';
import {
  buildAuthorizedBootstrapDataset,
  loadShowcaseBootstrap,
} from '../showcase/bootstrap-loader.ts';
import {
  SHOWCASE_ANCHOR_DATE,
  computeShowcaseDeltaDays,
  computeShowcaseDeltaMonths,
  shiftLakehouseRowDates,
  shiftLakehouseRows,
  unshiftSearchDslDates,
} from '../showcase/date-shift.ts';

export type NovaPulseAnalyticsStatus =
  | 'idle'
  | 'loading_wave1'
  | 'wave1_ready'
  | 'loading_wave2'
  | 'ready'
  | 'error'
  | 'purged';

export interface NovaPulseLiveOverviewSummary {
  readonly totalInflow: number;
  readonly totalOutflow: number;
  readonly netCashflow: number;
  readonly rowCount: number;
}

export interface NovaPulseLiveDeptSummaryRow {
  readonly attribution_dept: string;
  readonly total_inflow: number;
  readonly total_outflow: number;
  readonly net_cashflow: number;
  readonly month_count: number;
}

export interface NovaPulseLiveProjectSummaryRow {
  readonly dept_name: string;
  readonly stage: string;
  readonly project_count: number;
  readonly total_contract_amount: number;
}

export interface NovaPulseLiveLedgerRow {
  readonly source_id: string;
  readonly direction: string;
  readonly cashflow_item: string;
  readonly outflow_bucket: string | null;
  readonly biz_date: string;
  readonly biz_month: string;
  readonly raw_dept: string;
  readonly attribution_dept: string;
  readonly is_period_expense: boolean;
  readonly period_rule: string;
  readonly amount: number;
  readonly signed_amount: number;
  readonly contract_no: string | null;
  readonly is_demo_data: boolean;
  readonly l1_dept_id?: string | null;
  readonly l2_dept_id?: string | null;
  readonly l2_dept_name?: string | null;
  readonly owner_l2_dept_id?: string | null;
  readonly owner_l2_dept_name?: string | null;
  readonly region?: string | null;
  readonly region_key?: string | null;
  readonly user_id?: string | null;
  readonly account_manager_id?: string | null;
  readonly account_manager_name?: string | null;
  readonly operator_user_id?: string | null;
  readonly operator_user_name?: string | null;
}

export interface NovaPulseDrilldownQueryResult {
  readonly allowed: boolean;
  readonly scopeMode: DetailDrilldownScope;
  readonly deniedReason?: 'policy_denied' | 'slice_unavailable' | 'unauthenticated';
  readonly rows: readonly NovaPulseLiveLedgerRow[];
  readonly rowCount: number;
  readonly inflowCny: number;
  readonly outflowCny: number;
  readonly netCny: number;
  readonly latencyMs: number;
}

export interface NovaPulseLivePivotRow {
  readonly attribution_dept?: string;
  readonly biz_month?: string;
  readonly total_inflow: number;
  readonly exp_labor: number;
  readonly exp_reimb: number;
  readonly exp_proc: number;
  readonly exp_outsource: number;
  readonly exp_tax_amort: number;
  readonly total_outflow: number;
  readonly net_cashflow: number;
  readonly row_count: number;
}

export interface NovaPulsePivotQueryResult {
  readonly allowed: boolean;
  readonly scopeMode: DetailDrilldownScope;
  readonly rows: readonly NovaPulseLivePivotRow[];
  readonly rowCount: number;
  readonly latencyMs: number;
}

export interface NovaPulseAnalyticsTelemetry {
  readonly status: NovaPulseAnalyticsStatus;
  readonly cacheTier: SliceCacheTier | null;
  readonly dataVersion: string | null;
  readonly wave1Ready: boolean;
  readonly wave2Ready: boolean;
  readonly datasetReady: boolean;
  readonly detailScope: DetailDrilldownScope;
  readonly canDrilldown: boolean;
  readonly allowedDetailDepts: readonly string[];
  readonly loadedSlices: readonly string[];
  readonly cacheHits: readonly string[];
  readonly cacheMisses: readonly string[];
  readonly queryCount: number;
  readonly lastQueryLatencyMs: number | null;
  readonly wave1RowCounts: {
    readonly monthly_cube: number;
    readonly project_board: number;
  };
}

export interface NovaPulseAnalyticsContextValue {
  readonly status: NovaPulseAnalyticsStatus;
  readonly cacheTier: SliceCacheTier | null;
  readonly dataVersion: string | null;
  readonly wave1Ready: boolean;
  readonly wave2Ready: boolean;
  readonly dataset: BiDataset;
  readonly taxonomy: DatasetTaxonomyManifest | null;
  readonly datasetReady: boolean;
  readonly dataLoading: boolean;
  readonly dataError: string | null;
  readonly authz: TwoLayerAuthzSnapshot | null;
  readonly authzReady: boolean;
  readonly effectivePermissions: EffectivePermissionsResponse;
  readonly effectivePermissionsReady: boolean;
  readonly refreshEffectivePermissions: () => Promise<EffectivePermissionsResponse | null>;
  readonly detailScope: DetailDrilldownScope;
  readonly canDrilldown: boolean;
  readonly allowedDetailDepts: readonly string[];
  readonly allowedDetailDeptKeys: readonly DepartmentKey[];
  readonly allowPeriodExpenseDetail: boolean;
  readonly loadedSlices: readonly string[];
  readonly cacheHits: readonly string[];
  readonly cacheMisses: readonly string[];
  readonly queryCount: number;
  readonly lastQueryLatencyMs: number | null;
  readonly errorMessage: string | null;
  readonly liveOverview: NovaPulseLiveOverviewSummary | null;
  readonly liveDeptRows: readonly NovaPulseLiveDeptSummaryRow[];
  readonly liveProjectSummary: readonly NovaPulseLiveProjectSummaryRow[];
  readonly runDrilldownSearch: (options: {
    readonly searchRaw: string;
    readonly direction?: 'INFLOW' | 'OUTFLOW';
    readonly dept?: string;
    readonly contractNo?: string;
    readonly includePeriodExpense?: boolean;
    readonly limit?: number;
    readonly viewName?: NovaPulseDrilldownViewName;
  }) => Promise<NovaPulseDrilldownQueryResult>;
  readonly runPivotAggregation: (options: {
    readonly groupBy: readonly NovaPulsePivotGroupByColumn[];
    readonly dept?: string;
  }) => Promise<NovaPulsePivotQueryResult>;
}

declare global {
  interface Window {
    __NOVAPULSE_ANALYTICS__?: NovaPulseAnalyticsTelemetry;
  }
}

export interface NovaPulseAnalyticsProviderProps {
  readonly runtime: BiShellRuntimeContext;
  readonly children?: ReactNode;
  readonly engineFactory?: () => DuckDbWorkerEngine;
  readonly cacheFactory?: () => SliceCacheStore;
  readonly activeRoute?: string;
}

const NON_ANALYTICS_ROUTE_PREFIXES = ['/permissions', '/login', '/device', '/status'] as const;

function normalizeLocationPath(pathname?: string, hash?: string): string {
  const raw =
    typeof hash === 'string' && hash.startsWith('#/')
      ? hash.slice(1)
      : typeof pathname === 'string' && pathname.length > 0
        ? pathname
        : '/';
  const cleaned = raw.split('?')[0]?.replace(/\/+$/, '') || '/';
  return cleaned.startsWith('/') ? cleaned : `/${cleaned}`;
}

export function isNonAnalyticsRoutePath(pathname?: string, hash?: string): boolean {
  const path = normalizeLocationPath(pathname, hash);
  return NON_ANALYTICS_ROUTE_PREFIXES.some(
    (prefix) => path === prefix || path.startsWith(`${prefix}/`),
  );
}

export function resolveRouteIdFromLocation(pathname?: string, hash?: string): string {
  const path = normalizeLocationPath(pathname, hash);
  if (path === '/' || path === '/guest') {
    return 'overview-today';
  }
  const seg = path.slice(1).split('/')[0] ?? '';
  if (seg === 'calendar') {
    return 'activities';
  }
  if (seg === 'managers') {
    return 'manager-efficiency';
  }
  if (seg === 'analytics') {
    return 'pivot';
  }
  if (seg === 'people' && !path.includes('/people/')) {
    return 'people-table';
  }
  if (seg === 'projects' && path.includes('/projects/')) {
    return 'project-detail';
  }
  if (seg === 'people' && path.includes('/people/')) {
    return 'person-detail';
  }
  if (seg === 'departments' && path.includes('/departments/')) {
    return 'department-detail';
  }
  if (seg === 'clients' && path.includes('/clients/')) {
    return 'client-detail';
  }
  return seg || 'overview-today';
}

export function resolveRoutePrioritySlices(routeId: string): readonly string[] {
  switch (routeId) {
    case 'activities':
      return [
        NOVAPULSE_ANALYTICS_VIEWS.calendarMilestones,
        NOVAPULSE_ANALYTICS_VIEWS.latestDayDetail,
        NOVAPULSE_ANALYTICS_VIEWS.projects,
        NOVAPULSE_ANALYTICS_VIEWS.monthlyCube,
      ];
    case 'overview-today':
      return [
        NOVAPULSE_ANALYTICS_VIEWS.monthlyCube,
        NOVAPULSE_ANALYTICS_VIEWS.dailyCashflowSummary,
        NOVAPULSE_ANALYTICS_VIEWS.deptMonthlySummary,
        NOVAPULSE_ANALYTICS_VIEWS.latestDayDetail,
        NOVAPULSE_ANALYTICS_VIEWS.projects,
      ];
    case 'overview-month':
      return [
        NOVAPULSE_ANALYTICS_VIEWS.monthlyCube,
        NOVAPULSE_ANALYTICS_VIEWS.deptMonthlySummary,
        NOVAPULSE_ANALYTICS_VIEWS.dailyCashflowSummary,
        NOVAPULSE_ANALYTICS_VIEWS.currentMonthDaily,
        NOVAPULSE_ANALYTICS_VIEWS.projects,
      ];
    case 'projects':
    case 'clients':
    case 'project-detail':
    case 'client-detail':
      return [
        NOVAPULSE_ANALYTICS_VIEWS.projects,
        NOVAPULSE_ANALYTICS_VIEWS.projectBoard,
        NOVAPULSE_ANALYTICS_VIEWS.monthlyCube,
      ];
    case 'departments':
    case 'dept-table':
    case 'department-detail':
    case 'pivot':
      return [
        NOVAPULSE_ANALYTICS_VIEWS.monthlyCube,
        NOVAPULSE_ANALYTICS_VIEWS.deptMonthlySummary,
        NOVAPULSE_ANALYTICS_VIEWS.dailyCashflowSummary,
        NOVAPULSE_ANALYTICS_VIEWS.projects,
      ];
    case 'people-cost':
    case 'people-table':
    case 'manager-efficiency':
    case 'person-detail':
      return [
        NOVAPULSE_ANALYTICS_VIEWS.accountManagers,
        NOVAPULSE_ANALYTICS_VIEWS.dailyCashflowSummary,
        NOVAPULSE_ANALYTICS_VIEWS.expenses,
        NOVAPULSE_ANALYTICS_VIEWS.monthlyCube,
        NOVAPULSE_ANALYTICS_VIEWS.projects,
      ];
    case 'funnel':
      return [
        NOVAPULSE_ANALYTICS_VIEWS.projects,
        NOVAPULSE_ANALYTICS_VIEWS.projectBoard,
        NOVAPULSE_ANALYTICS_VIEWS.collections,
        NOVAPULSE_ANALYTICS_VIEWS.monthlyCube,
      ];
    case 'overview':
    default:
      return [
        NOVAPULSE_ANALYTICS_VIEWS.monthlyCube,
        NOVAPULSE_ANALYTICS_VIEWS.deptMonthlySummary,
        NOVAPULSE_ANALYTICS_VIEWS.dailyCashflowSummary,
        NOVAPULSE_ANALYTICS_VIEWS.projectBoard,
        NOVAPULSE_ANALYTICS_VIEWS.projects,
      ];
  }
}

function readBrowserLocationKey(): string {
  if (typeof window === 'undefined' || !window.location) {
    return '/';
  }
  return normalizeLocationPath(window.location.pathname, window.location.hash);
}

interface AnalyticsState {
  readonly status: NovaPulseAnalyticsStatus;
  readonly cacheTier: SliceCacheTier | null;
  readonly dataVersion: string | null;
  readonly wave1Ready: boolean;
  readonly wave2Ready: boolean;
  readonly dataset: BiDataset;
  readonly taxonomy: DatasetTaxonomyManifest | null;
  readonly datasetReady: boolean;
  readonly dataLoading: boolean;
  readonly dataError: string | null;
  readonly authz: TwoLayerAuthzSnapshot | null;
  readonly authzReady: boolean;
  readonly effectivePermissions: EffectivePermissionsResponse;
  readonly effectivePermissionsReady: boolean;
  readonly detailScope: DetailDrilldownScope;
  readonly canDrilldown: boolean;
  readonly allowedDetailDepts: readonly string[];
  readonly allowedDetailDeptKeys: readonly DepartmentKey[];
  readonly allowPeriodExpenseDetail: boolean;
  readonly loadedSlices: readonly string[];
  readonly cacheHits: readonly string[];
  readonly cacheMisses: readonly string[];
  readonly queryCount: number;
  readonly lastQueryLatencyMs: number | null;
  readonly errorMessage: string | null;
  readonly liveOverview: NovaPulseLiveOverviewSummary | null;
  readonly liveDeptRows: readonly NovaPulseLiveDeptSummaryRow[];
  readonly liveProjectSummary: readonly NovaPulseLiveProjectSummaryRow[];
  readonly wave1RowCounts: {
    readonly monthly_cube: number;
    readonly project_board: number;
  };
}

export const FALLBACK_EFFECTIVE_PERMISSIONS: EffectivePermissionsResponse = {
  ok: true,
  userId: '',
  isAdmin: false,
  isGuest: false,
  loginAllowed: false,
  permHash: '',
  policyRevision: 0,
  allowedPages: ['activities'],
  variables: {
    mode: 'manual',
    allowUnfilteredAll: false,
    allowedValues: [],
  },
  dataSources: Object.fromEntries(
    NOVAPULSE_DATA_SOURCE_KEYS.map((key) => [
      key,
      { allowed: false, mode: 'denied', allowedValues: [] },
    ]),
  ),
};

const INITIAL_STATE: AnalyticsState = {
  status: 'idle',
  cacheTier: null,
  dataVersion: null,
  wave1Ready: false,
  wave2Ready: false,
  dataset: EMPTY_BI_DATASET,
  taxonomy: null,
  datasetReady: false,
  dataLoading: false,
  dataError: null,
  authz: null,
  authzReady: false,
  effectivePermissions: FALLBACK_EFFECTIVE_PERMISSIONS,
  effectivePermissionsReady: false,
  detailScope: 'denied',
  canDrilldown: false,
  allowedDetailDepts: [],
  allowedDetailDeptKeys: [],
  allowPeriodExpenseDetail: false,
  loadedSlices: [],
  cacheHits: [],
  cacheMisses: [],
  queryCount: 0,
  lastQueryLatencyMs: null,
  errorMessage: null,
  liveOverview: null,
  liveDeptRows: [],
  liveProjectSummary: [],
  wave1RowCounts: {
    monthly_cube: 0,
    project_board: 0,
  },
};

function mapWavePhaseToStatus(phase: WaveLoaderPhase): NovaPulseAnalyticsStatus {
  switch (phase) {
    case 'loading_wave1':
      return 'loading_wave1';
    case 'wave1_ready':
      return 'wave1_ready';
    case 'loading_wave2':
      return 'loading_wave2';
    case 'ready':
      return 'ready';
    case 'purged':
      return 'purged';
    case 'error':
      return 'error';
    case 'idle':
    default:
      return 'idle';
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function isCompiledWhere(value: unknown): value is CompiledDuckDbWhere {
  return (
    isPlainObject(value) &&
    typeof value.allowed === 'boolean' &&
    typeof value.sql === 'string' &&
    value.sql.trim().length > 0 &&
    Array.isArray(value.params)
  );
}

const DENIED_WHERE: CompiledDuckDbWhere = {
  allowed: false,
  sql: '1 = 0',
  params: [],
};

function createDeniedLayer2Map(): Record<string, CompiledDuckDbWhere> {
  return {
    ledger_row: DENIED_WHERE,
    monthly_cube: DENIED_WHERE,
    project_board_row: DENIED_WHERE,
  };
}

function resolveSliceTargetKey(name: string, targetKind: string): string {
  if (
    name === 'monthly_cube' ||
    name === 'dept_monthly_summary' ||
    name === 'daily_cashflow_summary' ||
    name === 'account_managers' ||
    targetKind === 'monthly_cube'
  ) {
    return 'monthly_cube';
  }
  if (
    name === 'project_board' ||
    name === 'projects' ||
    name === 'budget_reviews' ||
    name === 'calendar_milestones' ||
    targetKind === 'project_board_row'
  ) {
    return 'project_board_row';
  }
  return targetKind;
}

function safeIntersectWhere(
  primary: CompiledDuckDbWhere,
  secondary: CompiledDuckDbWhere,
): CompiledDuckDbWhere {
  try {
    return intersectCompiledDuckDbWhere(primary, secondary);
  } catch {
    return DENIED_WHERE;
  }
}

function resolveEffectiveWhere(
  sliceWhere: CompiledDuckDbWhere | undefined,
  layer2Where: CompiledDuckDbWhere | undefined,
): CompiledDuckDbWhere {
  if (sliceWhere && !sliceWhere.allowed) {
    return DENIED_WHERE;
  }
  if (layer2Where && !layer2Where.allowed) {
    return DENIED_WHERE;
  }
  if (sliceWhere && layer2Where) {
    return safeIntersectWhere(layer2Where, sliceWhere);
  }
  if (layer2Where && layer2Where.allowed) {
    return layer2Where;
  }
  if (sliceWhere && sliceWhere.allowed) {
    return sliceWhere;
  }
  return DENIED_WHERE;
}

const LAYER1_SLICE_NAMES = new Set([
  'monthly_cube',
  'project_board',
  'calendar_milestones',
  'budget_reviews',
  'projects',
  'account_managers',
  'dept_monthly_summary',
  'daily_cashflow_summary',
]);

function dedupStrings(values: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const val of values) {
    if (typeof val === 'string' && val.length > 0 && !seen.has(val)) {
      seen.add(val);
      out.push(val);
    }
  }
  return out;
}

function toStringArray(value: unknown): string[] | null {
  if (!Array.isArray(value)) {
    return null;
  }
  const out: string[] = [];
  for (const item of value) {
    if (typeof item === 'string' && item.length > 0) {
      out.push(item);
    }
  }
  return dedupStrings(out);
}

export function mapDeptLabelsToKeys(
  depts: readonly string[],
  detailScope: DetailDrilldownScope,
  taxonomy?: DatasetTaxonomyManifest | null,
): DepartmentKey[] {
  if (detailScope === 'denied') {
    return [];
  }

  const businessUnits =
    taxonomy && taxonomy.departments.length > 0
      ? taxonomy.departments.filter(
          (d) =>
            d.kind !== 'rd_source_org' &&
            d.kind !== 'period_expense_pool' &&
            d.level !== 2,
        )
      : NOVAPULSE_BUSINESS_UNITS.map((bu) => ({
          key: bu.key,
          code: bu.canonicalId,
          canonicalId: bu.canonicalId,
          labelZh: bu.labelZh,
          labelEn: bu.labelEn,
          canonicalLabelZh: bu.labelZh,
          kind: 'business_unit',
          aliases: [bu.sandboxDeptId, bu.sandboxLabelZh, bu.sandboxLabelEn, ...bu.sourceAliases],
        }));

  const allKeys = businessUnits.map((d) => d.key);
  if (depts.includes('*') || (detailScope === 'all' && depts.length === 0)) {
    return allKeys;
  }

  const aliasToKey = new Map<string, DepartmentKey>();
  const registerAlias = (token: string | null | undefined, targetKey: DepartmentKey) => {
    if (!token) return;
    const trimmed = token.trim();
    if (!trimmed) return;
    aliasToKey.set(trimmed, targetKey);
    aliasToKey.set(trimmed.toLowerCase(), targetKey);
  };

  for (const d of businessUnits) {
    const candidates = [
      d.key,
      `dept_${d.key}`,
      d.code,
      d.canonicalId,
      d.labelZh,
      d.labelEn,
      d.canonicalLabelZh,
      ...(d.aliases ?? []),
    ];
    for (const c of candidates) {
      registerAlias(c, d.key);
    }
  }

  for (const l2 of NOVAPULSE_L2_DEPARTMENTS) {
    const parentKey = aliasToKey.get(l2.l1Key) ?? aliasToKey.get(l2.l1DeptId);
    if (!parentKey) continue;
    for (const c of [
      l2.key,
      l2.canonicalId,
      l2.labelZh,
      l2.labelEn,
      ...l2.sourceAliases,
      `${parentKey}::${l2.labelZh}`,
      `${parentKey}::${l2.labelEn}`,
    ]) {
      registerAlias(c, parentKey);
    }
  }

  if (taxonomy && taxonomy.departments.length > 0) {
    for (const d of taxonomy.departments) {
      if (d.level !== 2) continue;
      const parentKey =
        (d.parentDeptKey && aliasToKey.get(d.parentDeptKey)) ??
        (d.l1DeptId && aliasToKey.get(d.l1DeptId)) ??
        (d.l1DeptName && aliasToKey.get(d.l1DeptName)) ??
        (d.parentOrgZh && aliasToKey.get(d.parentOrgZh)) ??
        (d.parentOrgEn && aliasToKey.get(d.parentOrgEn));
      if (!parentKey) continue;
      for (const c of [
        d.key,
        d.code,
        d.canonicalId,
        d.labelZh,
        d.labelEn,
        d.canonicalLabelZh,
        ...(d.aliases ?? []),
        `${parentKey}::${d.labelZh}`,
        `${parentKey}::${d.labelEn}`,
      ]) {
        registerAlias(c, parentKey);
      }
    }
  }

  const matched = new Set<DepartmentKey>();
  for (const raw of depts) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    let hit = aliasToKey.get(trimmed) ?? aliasToKey.get(trimmed.toLowerCase());
    if (!hit && trimmed.includes('::')) {
      const [l1Part, l2Part] = trimmed.split('::', 2);
      const l1Trim = l1Part?.trim() ?? '';
      const l2Trim = l2Part?.trim() ?? '';
      hit =
        (l1Trim ? aliasToKey.get(l1Trim) ?? aliasToKey.get(l1Trim.toLowerCase()) : undefined) ??
        (l2Trim ? aliasToKey.get(l2Trim) ?? aliasToKey.get(l2Trim.toLowerCase()) : undefined);
    }
    if (hit) {
      matched.add(hit);
    }
  }

  const ordered = allKeys.filter((k) => matched.has(k));
  for (const k of matched) {
    if (!ordered.includes(k)) {
      ordered.push(k);
    }
  }
  return ordered;
}

function extractDeptConstraintsFromWhere(where: CompiledDuckDbWhere): string[] {
  if (!where.allowed) {
    return [];
  }
  const found: string[] = [];
  const listRe = /list_contains\(\$(\d+)::VARCHAR\[\],\s*attribution_dept\)/g;
  for (const match of where.sql.matchAll(listRe)) {
    const idx = Number(match[1]) - 1;
    const param = where.params[idx];
    if (Array.isArray(param)) {
      for (const item of param) {
        if (typeof item === 'string' && item.length > 0) {
          found.push(item);
        }
      }
    }
  }
  const eqRe = /\battribution_dept\s*=\s*\$(\d+)\b/g;
  for (const match of where.sql.matchAll(eqRe)) {
    const idx = Number(match[1]) - 1;
    const param = where.params[idx];
    if (typeof param === 'string' && param.length > 0) {
      found.push(param);
    }
  }
  return dedupStrings(found);
}

function isPeriodExpenseDeniedByWhere(where: CompiledDuckDbWhere): boolean {
  if (!where.allowed) {
    return true;
  }
  const notEqRe = /NOT\s*\(?\s*is_period_expense\s*=\s*\$(\d+)/gi;
  for (const match of where.sql.matchAll(notEqRe)) {
    const idx = Number(match[1]) - 1;
    if (where.params[idx] === true) {
      return true;
    }
  }
  const eqFalseRe = /\bis_period_expense\s*=\s*\$(\d+)\b/g;
  for (const match of where.sql.matchAll(eqFalseRe)) {
    const idx = Number(match[1]) - 1;
    if (where.params[idx] === false) {
      return true;
    }
  }
  const neTrueRe = /\bis_period_expense\s*<>\s*\$(\d+)\b/g;
  for (const match of where.sql.matchAll(neTrueRe)) {
    const idx = Number(match[1]) - 1;
    if (where.params[idx] === true) {
      return true;
    }
  }
  return false;
}

function isCashflowItemDeniedByWhere(where: CompiledDuckDbWhere): boolean {
  return /\bcashflow_item\b/.test(where.sql);
}

export interface ParsedTwoLayerAuthz {
  readonly effectiveWhere: Record<string, CompiledDuckDbWhere>;
  readonly sliceWhereMap: Record<string, CompiledDuckDbWhere>;
  readonly snapshot: TwoLayerAuthzSnapshot;
  readonly detailScope: DetailDrilldownScope;
  readonly canDrilldown: boolean;
  readonly allowedDetailDepts: readonly string[];
  readonly allowedDetailDeptKeys: readonly DepartmentKey[];
  readonly allowPeriodExpenseDetail: boolean;
}

const SHARED_LAYER1_FOLD_SLICES: Readonly<Record<string, ReadonlySet<string>>> = {
  monthly_cube: new Set(['monthly_cube']),
  project_board_row: new Set(['project_board']),
};

const SHARED_LAYER2_FOLD_SLICES: Readonly<Record<string, ReadonlySet<string>>> = {
  ledger_row: new Set(['latest_day_detail', 'entity_drilldown', 'current_month_daily']),
};

export function parseTwoLayerAuthz(
  raw: unknown,
  runtime: BiShellRuntimeContext,
  taxonomy?: DatasetTaxonomyManifest | null,
): ParsedTwoLayerAuthz | null {
  if (!isPlainObject(raw) || raw.ok !== true || !isPlainObject(raw.layer2)) {
    return null;
  }
  const layer2Map: Record<string, CompiledDuckDbWhere> = {};
  for (const [key, val] of Object.entries(raw.layer2)) {
    if (!isCompiledWhere(val)) {
      return null;
    }
    layer2Map[key] = val;
  }
  if (!layer2Map.ledger_row) {
    return null;
  }

  const layer1SliceMap: Record<string, CompiledDuckDbWhere> = {};
  const layer2SliceMap: Record<string, CompiledDuckDbWhere> = {};
  const sliceWhereMap: Record<string, CompiledDuckDbWhere> = {};
  const parsedSlices: SliceAuthzSummary[] = [];

  if (raw.slices !== undefined) {
    if (!Array.isArray(raw.slices)) {
      return null;
    }
    for (const item of raw.slices) {
      if (
        !isPlainObject(item) ||
        typeof item.name !== 'string' ||
        typeof item.targetKind !== 'string' ||
        typeof item.allowed !== 'boolean' ||
        !isCompiledWhere(item.compiledWhere)
      ) {
        return null;
      }

      const layer: 'layer1_summary' | 'layer2_row' =
        item.layer === 'layer1_summary' || item.layer === 'layer2_row'
          ? item.layer
          : LAYER1_SLICE_NAMES.has(item.name)
            ? 'layer1_summary'
            : 'layer2_row';
      const wave: 1 | 2 =
        item.wave === 1 || item.wave === 2 ? item.wave : layer === 'layer1_summary' ? 1 : 2;

      parsedSlices.push({
        name: item.name,
        wave,
        layer,
        targetKind: item.targetKind,
        allowed: item.allowed,
        compiledWhere: item.compiledWhere,
      });

      const key = resolveSliceTargetKey(item.name, item.targetKind);
      const effective: CompiledDuckDbWhere =
        item.allowed && item.compiledWhere.allowed ? item.compiledWhere : DENIED_WHERE;

      sliceWhereMap[item.name] = effective;

      if (layer === 'layer1_summary') {
        const foldSet = SHARED_LAYER1_FOLD_SLICES[key];
        if (foldSet && foldSet.has(item.name)) {
          const existing = layer1SliceMap[key];
          if (!existing) {
            layer1SliceMap[key] = effective;
          } else if (!existing.allowed || !effective.allowed) {
            layer1SliceMap[key] = DENIED_WHERE;
          } else {
            layer1SliceMap[key] = safeIntersectWhere(existing, effective);
          }
        }
      } else {
        const foldSet = SHARED_LAYER2_FOLD_SLICES[key];
        if (!foldSet || foldSet.has(item.name)) {
          const existing = layer2SliceMap[key];
          if (!existing) {
            layer2SliceMap[key] = effective;
          } else if (!existing.allowed || !effective.allowed) {
            layer2SliceMap[key] = DENIED_WHERE;
          } else {
            layer2SliceMap[key] = safeIntersectWhere(existing, effective);
          }
        }
      }
    }
  }

  const effectiveLedgerWhere = resolveEffectiveWhere(
    layer2SliceMap.ledger_row,
    layer2Map.ledger_row,
  );

  const effectiveMonthlyCubeWhere =
    layer1SliceMap.monthly_cube ??
    layer2Map.monthly_cube ?? { allowed: true, sql: '1 = 1', params: [] };
  const effectiveProjectBoardWhere =
    layer1SliceMap.project_board_row ??
    layer2Map.project_board_row ?? { allowed: true, sql: '1 = 1', params: [] };

  const effectiveWhere: Record<string, CompiledDuckDbWhere> = {
    ...createDeniedLayer2Map(),
    ...layer2Map,
    ledger_row: effectiveLedgerWhere,
    monthly_cube: effectiveMonthlyCubeWhere,
    project_board_row: effectiveProjectBoardWhere,
  };

  const rawLayer1 = isPlainObject(raw.layer1) ? raw.layer1 : null;
  const allowedMenus = toStringArray(rawLayer1?.allowedMenus) ?? ['*'];
  const allowedAggDeptIds = toStringArray(rawLayer1?.allowedAggDeptIds) ?? ['*'];
  const canDrilldownFromBoard =
    typeof rawLayer1?.canDrilldownFromBoard === 'boolean'
      ? rawLayer1.canDrilldownFromBoard
      : effectiveLedgerWhere.allowed;

  const anyLedgerSliceAllowed =
    effectiveLedgerWhere.allowed ||
    Boolean(sliceWhereMap.collections?.allowed) ||
    Boolean(sliceWhereMap.expenses?.allowed);
  const canDrilldown = canDrilldownFromBoard && anyLedgerSliceAllowed;
  const extractedDepts = extractDeptConstraintsFromWhere(effectiveLedgerWhere);
  const rawScope = rawLayer1?.detailDrilldownScope;
  const explicitScope: DetailDrilldownScope | null =
    rawScope === 'all' || rawScope === 'scoped' || rawScope === 'denied' ? rawScope : null;

  const detailScope: DetailDrilldownScope = !canDrilldown
    ? 'denied'
    : explicitScope === 'denied'
      ? 'denied'
      : explicitScope ??
        (extractedDepts.length > 0 ||
        isPeriodExpenseDeniedByWhere(effectiveLedgerWhere) ||
        isCashflowItemDeniedByWhere(effectiveLedgerWhere)
          ? 'scoped'
          : 'all');

  const finalCanDrilldown = canDrilldown && detailScope !== 'denied';

  const explicitDetailDepts = toStringArray(rawLayer1?.allowedDetailDeptIds);
  const allowedDetailDepts: readonly string[] = !finalCanDrilldown
    ? []
    : explicitDetailDepts ??
      (extractedDepts.length > 0 ? extractedDepts : detailScope === 'all' ? ['*'] : []);

  const allowedDetailDeptKeys = mapDeptLabelsToKeys(allowedDetailDepts, detailScope, taxonomy);
  const allowPeriodExpenseDetail =
    finalCanDrilldown && !isPeriodExpenseDeniedByWhere(effectiveLedgerWhere);

  const layer1Summary: UiPermissionsSummary = {
    allowedMenus,
    canDrilldownFromBoard,
    allowedAggDeptIds,
    detailDrilldownScope: detailScope,
    allowedDetailDeptIds: allowedDetailDepts,
  };

  const principalId =
    typeof raw.principalId === 'string' && raw.principalId.length > 0
      ? raw.principalId
      : (runtime.user?.userId ?? '');
  const roles: readonly PlatformRole[] = Array.isArray(raw.roles)
    ? raw.roles.filter((r): r is PlatformRole => r === 'platform_admin' || r === 'platform_user')
    : [...(runtime.user?.roles ?? [])];
  const permHash =
    typeof raw.permHash === 'string' ? raw.permHash : (runtime.session?.permHash ?? '');

  const snapshot: TwoLayerAuthzSnapshot = {
    principalId,
    roles,
    permHash,
    layer1: layer1Summary,
    layer2: { ...layer2Map, ledger_row: effectiveLedgerWhere },
    slices: parsedSlices,
    canDrilldown: finalCanDrilldown,
    detailScope,
  };

  return {
    effectiveWhere,
    sliceWhereMap,
    snapshot,
    detailScope,
    canDrilldown: finalCanDrilldown,
    allowedDetailDepts,
    allowedDetailDeptKeys,
    allowPeriodExpenseDetail,
  };
}

function publishAnalyticsTelemetry(state: AnalyticsState): void {
  const telemetry: NovaPulseAnalyticsTelemetry = {
    status: state.status,
    cacheTier: state.cacheTier,
    dataVersion: state.dataVersion,
    wave1Ready: state.wave1Ready,
    wave2Ready: state.wave2Ready,
    datasetReady: state.datasetReady,
    detailScope: state.detailScope,
    canDrilldown: state.canDrilldown,
    allowedDetailDepts: [...state.allowedDetailDepts],
    loadedSlices: [...state.loadedSlices],
    cacheHits: [...state.cacheHits],
    cacheMisses: [...state.cacheMisses],
    queryCount: state.queryCount,
    lastQueryLatencyMs: state.lastQueryLatencyMs,
    wave1RowCounts: { ...state.wave1RowCounts },
  };

  if (typeof window !== 'undefined') {
    window.__NOVAPULSE_ANALYTICS__ = telemetry;
  }

  if (typeof document !== 'undefined' && document.documentElement?.dataset) {
    document.documentElement.dataset.analyticsStatus = state.status;
    if (state.cacheTier) {
      document.documentElement.dataset.analyticsCacheTier = state.cacheTier;
    } else {
      delete document.documentElement.dataset.analyticsCacheTier;
    }
    if (state.dataVersion) {
      document.documentElement.dataset.analyticsVersion = state.dataVersion;
    } else {
      delete document.documentElement.dataset.analyticsVersion;
    }
  }
}

function sanitizeErrorMessage(err: unknown): string {
  if (err instanceof AnalyticsEngineError) {
    return `${err.code}: ${err.message}`;
  }
  if (err instanceof Error) {
    return err.message;
  }
  return 'Analytics engine unavailable';
}

function isViewColumnPrunedByEffectivePerms(
  viewName: NovaPulseAnalyticsViewName,
  eff: EffectivePermissionsResponse | null | undefined,
): boolean {
  const ds = eff?.dataSources;
  if (!ds) return false;
  const isCustom = (key: string) => {
    const perm = ds[key];
    return Boolean(
      perm && perm.allowed && perm.mode !== 'denied' && perm.fieldPermissions?.mode === 'custom',
    );
  };
  switch (viewName) {
    case NOVAPULSE_ANALYTICS_VIEWS.projects:
    case NOVAPULSE_ANALYTICS_VIEWS.projectBoard:
      return isCustom('contracts');
    case NOVAPULSE_ANALYTICS_VIEWS.budgetReviews:
      return isCustom('budget_reviews');
    case NOVAPULSE_ANALYTICS_VIEWS.collections:
      return isCustom('collections');
    case NOVAPULSE_ANALYTICS_VIEWS.expenses:
      return isCustom('expenses') || isCustom('labor_cost') || isCustom('period_expenses');
    case NOVAPULSE_ANALYTICS_VIEWS.latestDayDetail:
    case NOVAPULSE_ANALYTICS_VIEWS.currentMonthDaily:
      return (
        isCustom('collections') ||
        isCustom('expenses') ||
        isCustom('labor_cost') ||
        isCustom('period_expenses')
      );
    default:
      return false;
  }
}

async function readSliceRows<TRow>(
  engine: DuckDbWorkerEngine,
  viewName: NovaPulseAnalyticsViewName,
  cerbosWhere: CompiledDuckDbWhere | undefined,
  loadedSlices: readonly string[],
  signal?: AbortSignal,
  effectivePerms?: EffectivePermissionsResponse | null,
): Promise<TRow[]> {
  if (!loadedSlices.includes(viewName)) {
    return [];
  }
  if (cerbosWhere && !cerbosWhere.allowed) {
    return [];
  }
  let viewCols: readonly string[] = [];
  try {
    viewCols = await engine.getViewColumns(viewName);
  } catch (err) {
    if (err instanceof AnalyticsEngineError && err.code === 'ENGINE_TERMINATED') {
      throw err;
    }
    const msg = err instanceof Error ? err.message : String(err);
    if (/does not exist|not found|catalog error/i.test(msg)) {
      return [];
    }
    throw err;
  }
  const effectiveWhere = stripWhereIfColumnsPruned(cerbosWhere, viewCols, {
    serverColumnPruned: isViewColumnPrunedByEffectivePerms(viewName, effectivePerms),
  });
  const compiled = buildNovaPulseTableScanQuery(viewName, effectiveWhere, {
    availableColumns: viewCols,
    limit: 50000,
  });
  if (!compiled.allowed) {
    return [];
  }
  const guarded = wrapMissingUserIdColumnIfNeeded(compiled, viewName, viewCols);
  const res = await engine.query<TRow>(guarded.sql, guarded.params, {
    signal,
    queryKey: `novapulse-scan-${viewName}`,
  });
  const deltaDays = computeShowcaseDeltaDays(SHOWCASE_ANCHOR_DATE);
  const deltaMonths = computeShowcaseDeltaMonths(SHOWCASE_ANCHOR_DATE);
  return shiftLakehouseRows(
    res.rows as readonly (TRow & object)[],
    deltaDays,
    deltaMonths,
    SHOWCASE_ANCHOR_DATE,
  ) as TRow[];
}

function filterRowsByPredicate<TRow extends object>(
  rows: readonly TRow[],
  enabled: boolean,
  predicate: (row: Record<string, unknown>) => boolean,
): TRow[] {
  if (!enabled || rows.length === 0) {
    return [...rows];
  }
  return rows.filter((row) => predicate(row as Record<string, unknown>));
}

const DEFAULT_FALLBACK_CONTEXT: NovaPulseAnalyticsContextValue = {
  status: 'idle',
  cacheTier: null,
  dataVersion: null,
  wave1Ready: false,
  wave2Ready: false,
  dataset: EMPTY_BI_DATASET,
  taxonomy: null,
  datasetReady: false,
  dataLoading: false,
  dataError: null,
  authz: null,
  authzReady: false,
  effectivePermissions: FALLBACK_EFFECTIVE_PERMISSIONS,
  effectivePermissionsReady: false,
  refreshEffectivePermissions: async () => null,
  detailScope: 'denied',
  canDrilldown: false,
  allowedDetailDepts: [],
  allowedDetailDeptKeys: [],
  allowPeriodExpenseDetail: false,
  loadedSlices: [],
  cacheHits: [],
  cacheMisses: [],
  queryCount: 0,
  lastQueryLatencyMs: null,
  errorMessage: null,
  liveOverview: null,
  liveDeptRows: [],
  liveProjectSummary: [],
  runDrilldownSearch: async () => ({
    allowed: false,
    scopeMode: 'denied',
    deniedReason: 'policy_denied',
    rows: [],
    rowCount: 0,
    inflowCny: 0,
    outflowCny: 0,
    netCny: 0,
    latencyMs: 0,
  }),
  runPivotAggregation: async () => ({
    allowed: false,
    scopeMode: 'denied',
    rows: [],
    rowCount: 0,
    latencyMs: 0,
  }),
};

export const NovaPulseAnalyticsContext = createContext<NovaPulseAnalyticsContextValue>(
  DEFAULT_FALLBACK_CONTEXT,
);

const VALID_ORG_BINDING_MODES = new Set<OrgHierarchyBindingMode>([
  'l1',
  'l2',
  'self_and_descendants',
]);

const VALID_PAGE_VARIABLE_MODES = new Set<PageVariableModeV2>([
  'all',
  'dynamic',
  'manual',
]);

const VALID_DYNAMIC_BINDINGS = new Set<VariableDynamicBinding>([
  'user.l1Dept',
  'user.l2Dept',
  'user.orgSubtree',
  'user.self',
  'user.email',
  'user.region',
]);

const FORBIDDEN_PERM_KEYS = new Set<string>(['__proto__', 'constructor', 'prototype']);

function parsePageVariablesPayload(
  raw: unknown,
): Record<string, Record<string, EffectivePageVariablePermission>> | null {
  if (!isPlainObject(raw)) {
    return null;
  }
  const parsed: Record<string, Record<string, EffectivePageVariablePermission>> = {};
  for (const [pageId, pageEntry] of Object.entries(raw)) {
    if (pageId.trim().length === 0 || FORBIDDEN_PERM_KEYS.has(pageId)) {
      return null;
    }
    if (!isPlainObject(pageEntry)) {
      return null;
    }
    const parsedPageVars: Record<string, EffectivePageVariablePermission> = {};
    for (const [varKey, perm] of Object.entries(pageEntry)) {
      if (varKey.trim().length === 0 || FORBIDDEN_PERM_KEYS.has(varKey)) {
        return null;
      }
      if (!isPlainObject(perm)) {
        return null;
      }
      if (
        typeof perm.mode !== 'string' ||
        !VALID_PAGE_VARIABLE_MODES.has(perm.mode as PageVariableModeV2)
      ) {
        return null;
      }
      if (typeof perm.allowUnfilteredAll !== 'boolean') {
        return null;
      }
      if (
        !Array.isArray(perm.allowedValues) ||
        !perm.allowedValues.every((val) => typeof val === 'string' && val.trim().length > 0)
      ) {
        return null;
      }
      if (
        perm.dynamicBinding !== undefined &&
        (typeof perm.dynamicBinding !== 'string' ||
          !VALID_DYNAMIC_BINDINGS.has(perm.dynamicBinding as VariableDynamicBinding))
      ) {
        return null;
      }
      if (
        perm.orgBindingMode !== undefined &&
        (typeof perm.orgBindingMode !== 'string' ||
          !VALID_ORG_BINDING_MODES.has(perm.orgBindingMode as OrgHierarchyBindingMode))
      ) {
        return null;
      }
      if (
        perm.variantSource !== undefined &&
        perm.variantSource !== 'global_inherit' &&
        perm.variantSource !== 'page_override' &&
        perm.variantSource !== 'mixed'
      ) {
        return null;
      }
      parsedPageVars[varKey] = {
        mode: perm.mode as PageVariableModeV2,
        allowUnfilteredAll: perm.allowUnfilteredAll,
        allowedValues: [...perm.allowedValues],
        ...(perm.dynamicBinding !== undefined
          ? { dynamicBinding: perm.dynamicBinding as VariableDynamicBinding }
          : {}),
        ...(perm.orgBindingMode !== undefined
          ? { orgBindingMode: perm.orgBindingMode as OrgHierarchyBindingMode }
          : {}),
        ...(perm.variantSource !== undefined
          ? { variantSource: perm.variantSource }
          : {}),
      };
    }
    parsed[pageId] = parsedPageVars;
  }
  return parsed;
}

const VALID_EXPRESSION_OPERATORS = new Set<DataSourceExpressionOperator>([
  'eq',
  'neq',
  'in',
  'not_in',
  'contains',
  'not_contains',
  'gt',
  'gte',
  'lt',
  'lte',
  'is_empty',
  'is_not_empty',
  'org_subtree_of',
  'equals_user_l1',
  'equals_user_l2',
]);

const VALID_FIELD_TYPES = new Set<DataSourceFieldType>([
  'string',
  'org_hierarchy',
  'user_id',
  'enum',
  'number',
  'date',
  'boolean',
]);

function parseResolvedDataSourceExpressions(
  raw: unknown,
): ResolvedDataSourceExpressionClause[] | null {
  if (!Array.isArray(raw)) {
    return null;
  }
  const clauses: ResolvedDataSourceExpressionClause[] = [];
  for (const item of raw) {
    if (!isPlainObject(item)) {
      return null;
    }
    if (item.combinator !== 'all' && item.combinator !== 'any') {
      return null;
    }
    if (!Array.isArray(item.conditions)) {
      return null;
    }
    const conditions: ResolvedDataSourceCondition[] = [];
    for (const cond of item.conditions) {
      if (!isPlainObject(cond)) {
        return null;
      }
      if (typeof cond.field !== 'string' || cond.field.trim().length === 0) {
        return null;
      }
      if (
        typeof cond.operator !== 'string' ||
        !VALID_EXPRESSION_OPERATORS.has(cond.operator as DataSourceExpressionOperator)
      ) {
        return null;
      }
      if (
        !Array.isArray(cond.values) ||
        !cond.values.every((v) => typeof v === 'string')
      ) {
        return null;
      }
      if (
        cond.fieldType !== undefined &&
        (typeof cond.fieldType !== 'string' ||
          !VALID_FIELD_TYPES.has(cond.fieldType as DataSourceFieldType))
      ) {
        return null;
      }
      if (cond.emptyUserAttribute !== undefined && typeof cond.emptyUserAttribute !== 'boolean') {
        return null;
      }
      conditions.push({
        field: cond.field,
        operator: cond.operator as DataSourceExpressionOperator,
        values: [...cond.values],
        ...(cond.fieldType !== undefined
          ? { fieldType: cond.fieldType as DataSourceFieldType }
          : {}),
        ...(cond.emptyUserAttribute !== undefined
          ? { emptyUserAttribute: cond.emptyUserAttribute }
          : {}),
      });
    }
    if (
      item.sourceRoleIds !== undefined &&
      (!Array.isArray(item.sourceRoleIds) ||
        !item.sourceRoleIds.every((id) => typeof id === 'string'))
    ) {
      return null;
    }
    if (
      item.sourceRoleNames !== undefined &&
      (!Array.isArray(item.sourceRoleNames) ||
        !item.sourceRoleNames.every((name) => typeof name === 'string'))
    ) {
      return null;
    }
    clauses.push({
      combinator: item.combinator,
      conditions,
      ...(item.sourceRoleIds !== undefined ? { sourceRoleIds: [...item.sourceRoleIds] } : {}),
      ...(item.sourceRoleNames !== undefined
        ? { sourceRoleNames: [...item.sourceRoleNames] }
        : {}),
    });
  }
  return clauses;
}

export function parseEffectivePermissionsPayload(
  raw: unknown,
  rt: BiShellRuntimeContext,
): EffectivePermissionsResponse | null {
  if (!isPlainObject(raw) || raw.ok !== true) {
    return null;
  }
  if (typeof raw.userId !== 'string' || typeof raw.permHash !== 'string') {
    return null;
  }
  if (
    typeof raw.isAdmin !== 'boolean' ||
    typeof raw.isGuest !== 'boolean' ||
    typeof raw.loginAllowed !== 'boolean'
  ) {
    return null;
  }
  if (
    typeof raw.policyRevision !== 'number' ||
    !Number.isFinite(raw.policyRevision) ||
    raw.policyRevision < 0
  ) {
    return null;
  }
  if (
    !Array.isArray(raw.allowedPages) ||
    !raw.allowedPages.every((page) => typeof page === 'string' && page.trim().length > 0)
  ) {
    return null;
  }
  if (!isPlainObject(raw.variables)) {
    return null;
  }
  const vars = raw.variables;
  if (vars.mode !== 'all' && vars.mode !== 'org_bound' && vars.mode !== 'manual') {
    return null;
  }
  if (typeof vars.allowUnfilteredAll !== 'boolean') {
    return null;
  }
  if (
    !Array.isArray(vars.allowedValues) ||
    !vars.allowedValues.every((val) => typeof val === 'string' && val.trim().length > 0)
  ) {
    return null;
  }
  if (
    vars.orgBindingMode !== undefined &&
    (typeof vars.orgBindingMode !== 'string' ||
      !VALID_ORG_BINDING_MODES.has(vars.orgBindingMode as OrgHierarchyBindingMode))
  ) {
    return null;
  }
  let parsedPageVariables:
    | Record<string, Record<string, EffectivePageVariablePermission>>
    | undefined;
  if (raw.pageVariables !== undefined) {
    const checkedPageVars = parsePageVariablesPayload(raw.pageVariables);
    if (!checkedPageVars) {
      return null;
    }
    parsedPageVariables = checkedPageVars;
  }
  if (!isPlainObject(raw.dataSources)) {
    return null;
  }
  const parsedDataSources: Record<string, EffectivePermissionsResponse['dataSources'][string]> = {};
  for (const [key, val] of Object.entries(raw.dataSources)) {
    if (!isPlainObject(val) || typeof val.allowed !== 'boolean') {
      return null;
    }
    if (
      val.mode !== 'all' &&
      val.mode !== 'org_bound' &&
      val.mode !== 'manual' &&
      val.mode !== 'expression' &&
      val.mode !== 'denied'
    ) {
      return null;
    }
    if (
      !Array.isArray(val.allowedValues) ||
      !val.allowedValues.every((item) => typeof item === 'string' && item.trim().length > 0)
    ) {
      return null;
    }
    let parsedExpressions: ResolvedDataSourceExpressionClause[] | undefined;
    if (val.expressions !== undefined) {
      const checked = parseResolvedDataSourceExpressions(val.expressions);
      if (!checked) {
        return null;
      }
      parsedExpressions = checked;
    }
    if (
      val.relatedToMeCombinator !== undefined &&
      val.relatedToMeCombinator !== 'or' &&
      val.relatedToMeCombinator !== 'and'
    ) {
      return null;
    }
    parsedDataSources[key] = {
      allowed: val.allowed,
      mode: val.mode,
      allowedValues: [...val.allowedValues],
      ...(parsedExpressions !== undefined ? { expressions: parsedExpressions } : {}),
      ...(val.relatedToMeCombinator !== undefined
        ? { relatedToMeCombinator: val.relatedToMeCombinator }
        : {}),
    };
  }

  const isGuest = Boolean(rt.isGuest || rt.user?.isGuest || rt.session?.isGuest);
  const isAdmin = !isGuest && Boolean(rt.user?.roles.includes('platform_admin'));
  const resolvedGuest = isGuest || raw.isGuest;
  return {
    ok: true,
    userId: raw.userId,
    isGuest: resolvedGuest,
    isAdmin: !resolvedGuest && raw.isAdmin && isAdmin,
    loginAllowed: raw.loginAllowed,
    permHash: raw.permHash,
    policyRevision: raw.policyRevision,
    allowedPages: [...raw.allowedPages],
    variables: {
      mode: vars.mode,
      allowUnfilteredAll: vars.allowUnfilteredAll,
      allowedValues: [...vars.allowedValues],
      ...(vars.orgBindingMode !== undefined
        ? { orgBindingMode: vars.orgBindingMode as OrgHierarchyBindingMode }
        : {}),
    },
    ...(parsedPageVariables !== undefined ? { pageVariables: parsedPageVariables } : {}),
    dataSources: parsedDataSources,
  };
}

export function NovaPulseAnalyticsProvider({
  runtime,
  children,
  engineFactory,
  cacheFactory,
  activeRoute: explicitRoute,
}: NovaPulseAnalyticsProviderProps) {
  const [state, setState] = useState<AnalyticsState>(INITIAL_STATE);
  const [reloadSeq, setReloadSeq] = useState(0);
  const [locationPath, setLocationPath] = useState<string>(() =>
    explicitRoute ? normalizeLocationPath(explicitRoute) : readBrowserLocationKey(),
  );
  const stateRef = useRef<AnalyticsState>(state);
  stateRef.current = state;

  const runtimeRef = useRef(runtime);
  runtimeRef.current = runtime;

  const currentPath = explicitRoute ? normalizeLocationPath(explicitRoute) : locationPath;
  const isCurrentRouteNonAnalytics = isNonAnalyticsRoutePath(currentPath);
  const activeRouteId = resolveRouteIdFromLocation(currentPath);
  const activeRouteIdRef = useRef(activeRouteId);
  activeRouteIdRef.current = activeRouteId;

  const [analyticsActivated, setAnalyticsActivated] = useState<boolean>(
    () => !isNonAnalyticsRoutePath(currentPath),
  );

  useEffect(() => {
    if (explicitRoute || typeof window === 'undefined') {
      return undefined;
    }
    const syncPath = () => {
      const next = readBrowserLocationKey();
      setLocationPath((prev) => (prev === next ? prev : next));
    };
    window.addEventListener('popstate', syncPath);
    window.addEventListener('hashchange', syncPath);
    window.addEventListener('workbench:navigate', syncPath);
    return () => {
      window.removeEventListener('popstate', syncPath);
      window.removeEventListener('hashchange', syncPath);
      window.removeEventListener('workbench:navigate', syncPath);
    };
  }, [explicitRoute]);

  useEffect(() => {
    if (!isCurrentRouteNonAnalytics && !analyticsActivated) {
      setAnalyticsActivated(true);
    }
  }, [analyticsActivated, isCurrentRouteNonAnalytics]);

  const bootEpochRef = useRef(0);
  const wasAuthenticatedRef = useRef(false);
  const engineRef = useRef<DuckDbWorkerEngine | null>(null);
  const loaderRef = useRef<WaveSliceLoader | null>(null);
  const cacheRef = useRef<SliceCacheStore | null>(null);
  const cerbosLayer2Ref = useRef<Record<string, CompiledDuckDbWhere>>(createDeniedLayer2Map());
  const sliceWhereRef = useRef<Record<string, CompiledDuckDbWhere>>({});
  const activeAbortRef = useRef<AbortController | null>(null);
  const loadedPolicyRevisionRef = useRef<number | null>(null);
  const highestPolicyRevisionRef = useRef<number | null>(null);
  const stalePolicyRetryCountRef = useRef(0);
  const cachedAuthzBootRef = useRef<{
    readonly sessionKey: string;
    readonly parsedAuthz: NonNullable<ReturnType<typeof parseTwoLayerAuthz>>;
    readonly parsedEffective: EffectivePermissionsResponse;
  } | null>(null);
  const taxonomyCacheRef = useRef<{
    readonly sessionKey: string;
    readonly url: string;
    readonly etag: string;
    readonly taxonomy: DatasetTaxonomyManifest;
  } | null>(null);

  useEffect(() => {
    if (isCurrentRouteNonAnalytics) {
      return;
    }
    const loader = loaderRef.current;
    if (!loader || stateRef.current.status === 'ready' || stateRef.current.status === 'purged') {
      return;
    }
    const prioritySlices = resolveRoutePrioritySlices(activeRouteId);
    void loader.ensureSlices(prioritySlices).catch(() => undefined);
  }, [activeRouteId, isCurrentRouteNonAnalytics]);

  const updateState = useCallback((updater: (prev: AnalyticsState) => AnalyticsState) => {
    setState((prev) => {
      const next = updater(prev);
      publishAnalyticsTelemetry(next);
      return next;
    });
  }, []);

  const performPurge = useCallback(async () => {
    bootEpochRef.current += 1;
    activeAbortRef.current?.abort(new Error('Analytics cache purged'));
    activeAbortRef.current = null;

    const loader = loaderRef.current;
    const engine = engineRef.current;
    const cache = cacheRef.current;

    loaderRef.current = null;
    engineRef.current = null;
    cacheRef.current = null;
    cerbosLayer2Ref.current = createDeniedLayer2Map();
    sliceWhereRef.current = {};
    loadedPolicyRevisionRef.current = null;
    highestPolicyRevisionRef.current = null;
    stalePolicyRetryCountRef.current = 0;
    cachedAuthzBootRef.current = null;
    taxonomyCacheRef.current = null;
    setAnalyticsActivated(!isNonAnalyticsRoutePath(readBrowserLocationKey()));

    if (loader) {
      try {
        await loader.abortAndPurge();
      } catch {}
    }
    if (engine && !engine.isTerminated()) {
      try {
        await engine.terminate();
      } catch {}
    }
    if (cache) {
      try {
        await cache.close();
        await cache.purgeAll();
      } catch {}
    }

    updateState((prev) => ({
      ...INITIAL_STATE,
      status: 'purged',
      queryCount: prev.queryCount,
    }));
  }, [updateState]);

  useEffect(() => {
    if (!runtime.registerCachePurgeHook) {
      return undefined;
    }
    return runtime.registerCachePurgeHook(() => performPurge());
  }, [performPurge, runtime.registerCachePurgeHook]);

  const userId = runtime.user?.userId ?? '';
  const rolesKey = runtime.user?.roles.join(',') ?? '';
  const permHashKey = runtime.session?.permHash ?? '';
  const noticeKind = runtime.notice?.kind ?? '';

  useEffect(() => {
    const rt = runtimeRef.current;
    const isAuthenticated = rt.authPhase === 'authenticated';
    const hasProtectedFetch = typeof rt.fetchProtected === 'function';
    const hasWorkerRuntime = typeof Worker !== 'undefined' || typeof engineFactory === 'function';

    if (!isAuthenticated) {
      const hadSession = wasAuthenticatedRef.current;
      wasAuthenticatedRef.current = false;
      loadedPolicyRevisionRef.current = null;
      highestPolicyRevisionRef.current = null;
      stalePolicyRetryCountRef.current = 0;
      cachedAuthzBootRef.current = null;
      taxonomyCacheRef.current = null;
      if (hadSession || noticeKind === 'purged') {
        void performPurge();
      } else {
        updateState(() => INITIAL_STATE);
      }
      return undefined;
    }

    wasAuthenticatedRef.current = true;
    const shouldBootAnalytics = analyticsActivated;

    if (!hasProtectedFetch || (shouldBootAnalytics && !hasWorkerRuntime)) {
      const errMsg = !hasProtectedFetch
        ? 'Protected fetch client is unavailable'
        : 'Web Worker runtime is unavailable';
      updateState((prev) => ({
        ...INITIAL_STATE,
        status: 'error',
        dataLoading: false,
        dataError: errMsg,
        errorMessage: errMsg,
        queryCount: prev.queryCount,
      }));
      return undefined;
    }

    const epoch = ++bootEpochRef.current;
    const controller = new AbortController();
    activeAbortRef.current = controller;

    const sessionSignal = rt.getSessionAbortSignal?.() ?? null;
    let removeSessionListener: (() => void) | undefined;
    if (sessionSignal) {
      if (sessionSignal.aborted) {
        controller.abort(sessionSignal.reason);
      } else {
        const onSessionAbort = () => controller.abort(sessionSignal.reason);
        sessionSignal.addEventListener('abort', onSessionAbort, { once: true });
        removeSessionListener = () => sessionSignal.removeEventListener('abort', onSessionAbort);
      }
    }

    if (controller.signal.aborted) {
      updateState((prev) => ({
        ...INITIAL_STATE,
        status: prev.status === 'purged' ? 'purged' : 'error',
        dataLoading: false,
        dataError: 'Session aborted',
        errorMessage: 'Session aborted',
        queryCount: prev.queryCount,
      }));
      return () => {
        removeSessionListener?.();
      };
    }

    // Defer DuckDB-WASM & SliceCache instantiation completely until after instant JSON
    // bootstrap first paint (and never on non-analytics routes like /permissions, /login).
    let engine: DuckDbWorkerEngine | null = null;
    let cache: SliceCacheStore | null = null;
    let loader: WaveSliceLoader | null = null;
    let bgIdleHandle: number | null = null;
    let bgTimerHandle: ReturnType<typeof setTimeout> | null = null;
    const authzSessionKey = `${userId}|${rolesKey}|${permHashKey}|${reloadSeq}`;

    const applyProgress = (progress: SliceLoaderProgress) => {
      if (epoch !== bootEpochRef.current || controller.signal.aborted) {
        return;
      }
      const mappedStatus = mapWavePhaseToStatus(progress.phase);
      const wave1SlicesLoaded =
        progress.loadedSlices.includes(NOVAPULSE_ANALYTICS_VIEWS.monthlyCube) &&
        (progress.loadedSlices.includes(NOVAPULSE_ANALYTICS_VIEWS.projectBoard) ||
          progress.loadedSlices.includes(NOVAPULSE_ANALYTICS_VIEWS.projects));
      const wave2SlicesLoaded =
        progress.phase === 'ready' ||
        progress.loadedSlices.includes(NOVAPULSE_ANALYTICS_VIEWS.latestDayDetail);

      updateState((prev) => ({
        ...prev,
        status:
          prev.status === 'purged'
            ? 'purged'
            : prev.datasetReady
              ? prev.status
              : mappedStatus === 'idle'
                ? prev.status
                : mappedStatus,
        cacheTier: progress.cacheTier ?? prev.cacheTier,
        dataVersion: progress.dataVersion ?? prev.dataVersion,
        wave1Ready:
          prev.wave1Ready ||
          wave1SlicesLoaded ||
          progress.phase === 'wave1_ready' ||
          progress.phase === 'loading_wave2' ||
          progress.phase === 'ready',
        wave2Ready: prev.wave2Ready || wave2SlicesLoaded,
        loadedSlices: progress.loadedSlices,
        cacheHits: progress.cacheHits,
        cacheMisses: progress.cacheMisses,
      }));
    };

    const ensureDuckDbRuntime = () => {
      if (!engine) {
        engine = engineFactory ? engineFactory() : new DuckDbWorkerEngine();
        engineRef.current = engine;
      }
      if (!cache) {
        cache = cacheFactory ? cacheFactory() : createTieredSliceCache();
        cacheRef.current = cache;
      }
      if (!loader) {
        loader = new WaveSliceLoader({
          engine,
          cache,
          fetchImpl: rt.fetchProtected!,
          onProgress: applyProgress,
        });
        loaderRef.current = loader;
      }
      return { engine, cache, loader };
    };

    const boot = async () => {
      let permissionsSucceeded = false;

      const reusableAuthz =
        cachedAuthzBootRef.current &&
        cachedAuthzBootRef.current.sessionKey === authzSessionKey
          ? cachedAuthzBootRef.current
          : null;

      if (reusableAuthz) {
        cerbosLayer2Ref.current = reusableAuthz.parsedAuthz.effectiveWhere;
        sliceWhereRef.current = reusableAuthz.parsedAuthz.sliceWhereMap;
      } else {
        cerbosLayer2Ref.current = createDeniedLayer2Map();
        sliceWhereRef.current = {};
      }
      loadedPolicyRevisionRef.current = reusableAuthz
        ? reusableAuthz.parsedEffective.policyRevision
        : null;

      updateState((prev) => ({
        ...(reusableAuthz ? prev : INITIAL_STATE),
        status: shouldBootAnalytics ? 'loading_wave1' : 'idle',
        dataLoading: shouldBootAnalytics,
        queryCount: prev.queryCount,
      }));

      try {
        let parsedAuthz: NonNullable<ReturnType<typeof parseTwoLayerAuthz>>;
        let parsedEffective: EffectivePermissionsResponse;

        if (reusableAuthz) {
          parsedAuthz = reusableAuthz.parsedAuthz;
          parsedEffective = reusableAuthz.parsedEffective;
          permissionsSucceeded = true;
        } else {
          const permRes = await rt.fetchProtected!('/api/auth/permissions', {
            signal: controller.signal,
          });
          if (epoch !== bootEpochRef.current) {
            return;
          }
          if (controller.signal.aborted) {
            cerbosLayer2Ref.current = createDeniedLayer2Map();
            updateState((prev) => ({
              ...INITIAL_STATE,
              status: prev.status === 'purged' ? 'purged' : 'error',
              dataLoading: false,
              dataError: 'Session aborted',
              errorMessage: 'Session aborted',
              queryCount: prev.queryCount,
            }));
            return;
          }
          if (!permRes.ok) {
            throw new AnalyticsEngineError(
              'SLICE_FETCH_FAILED',
              `Permissions endpoint failed with HTTP ${permRes.status}`,
            );
          }

          const permPayload = (await permRes.json()) as unknown;
          const checkedAuthz = parseTwoLayerAuthz(permPayload, rt);
          if (!checkedAuthz || !checkedAuthz.effectiveWhere.ledger_row) {
            throw new AnalyticsEngineError(
              'SLICE_FETCH_FAILED',
              'Permissions payload missing required layer2 predicates',
            );
          }
          parsedAuthz = checkedAuthz;

          const hasEmbeddedEffective =
            isPlainObject(permPayload) && permPayload.effectivePermissions !== undefined;
          let effPayload: unknown;
          if (hasEmbeddedEffective) {
            effPayload = permPayload.effectivePermissions;
          } else {
            const effRes = await rt.fetchProtected!('/api/permissions/effective', {
              signal: controller.signal,
            });
            if (epoch !== bootEpochRef.current) {
              return;
            }
            if (controller.signal.aborted) {
              cerbosLayer2Ref.current = createDeniedLayer2Map();
              updateState((prev) => ({
                ...INITIAL_STATE,
                status: prev.status === 'purged' ? 'purged' : 'error',
                dataLoading: false,
                dataError: 'Session aborted',
                errorMessage: 'Session aborted',
                queryCount: prev.queryCount,
              }));
              return;
            }
            if (!effRes.ok) {
              throw new AnalyticsEngineError(
                'SLICE_FETCH_FAILED',
                `Effective permissions endpoint failed with HTTP ${effRes.status}`,
              );
            }
            try {
              effPayload = (await effRes.json()) as unknown;
            } catch (jsonErr) {
              throw new AnalyticsEngineError(
                'SLICE_FETCH_FAILED',
                'Effective permissions response is not valid JSON',
                jsonErr,
              );
            }
          }

          const checkedEffective = parseEffectivePermissionsPayload(effPayload, rt);
          if (!checkedEffective) {
            throw new AnalyticsEngineError(
              'SLICE_FETCH_FAILED',
              'Effective permissions payload failed schema validation',
            );
          }
          if (checkedEffective.loginAllowed === false) {
            if (typeof window !== 'undefined') {
              try {
                if (window.localStorage) {
                  const aiKeys: string[] = [];
                  for (let i = 0; i < window.localStorage.length; i += 1) {
                    const k = window.localStorage.key(i);
                    if (k && k.startsWith('novapulse_ai_chats_v1:')) aiKeys.push(k);
                  }
                  for (const k of aiKeys) window.localStorage.removeItem(k);
                }
              } catch {
                // ignore storage errors
              }
              if (typeof window.dispatchEvent === 'function') {
                window.dispatchEvent(new Event('bi:cache-purge'));
              }
            }
            throw new AnalyticsEngineError(
              'SLICE_FETCH_FAILED',
              'Account is not permitted to access this workspace',
            );
          }
          if (
            highestPolicyRevisionRef.current !== null &&
            checkedEffective.policyRevision < highestPolicyRevisionRef.current
          ) {
            if (stalePolicyRetryCountRef.current < 4 && !controller.signal.aborted) {
              stalePolicyRetryCountRef.current += 1;
              setReloadSeq((seq) => seq + 1);
            }
            return;
          }
          parsedEffective = checkedEffective;
          permissionsSucceeded = true;
          cerbosLayer2Ref.current = parsedAuthz.effectiveWhere;
          sliceWhereRef.current = parsedAuthz.sliceWhereMap;
          loadedPolicyRevisionRef.current = parsedEffective.policyRevision;
          highestPolicyRevisionRef.current = Math.max(
            highestPolicyRevisionRef.current ?? 0,
            parsedEffective.policyRevision,
          );
          cachedAuthzBootRef.current = {
            sessionKey: authzSessionKey,
            parsedAuthz,
            parsedEffective,
          };
          rt.syncPolicyRevision?.(parsedEffective.permHash, parsedEffective.policyRevision);

          updateState((prev) => ({
            ...prev,
            authz: parsedAuthz.snapshot,
            authzReady: true,
            effectivePermissions: parsedEffective,
            effectivePermissionsReady: true,
            detailScope: parsedAuthz.detailScope,
            canDrilldown: parsedAuthz.canDrilldown,
            allowedDetailDepts: parsedAuthz.allowedDetailDepts,
            allowedDetailDeptKeys: parsedAuthz.allowedDetailDeptKeys,
            allowPeriodExpenseDetail: parsedAuthz.allowPeriodExpenseDetail,
          }));
        }

        if (!shouldBootAnalytics) {
          updateState((prev) => ({
            ...prev,
            status: prev.status === 'purged' ? 'purged' : 'idle',
            dataLoading: false,
          }));
          return;
        }

        const prioritySlices = resolveRoutePrioritySlices(activeRouteIdRef.current);
        const fetchTaxonomy = async (taxUrl: string): Promise<DatasetTaxonomyManifest | null> => {
          try {
            const cachedTax =
              taxonomyCacheRef.current?.sessionKey === authzSessionKey &&
              taxonomyCacheRef.current.url === taxUrl
                ? taxonomyCacheRef.current
                : null;
            const taxRes = await rt.fetchProtected!(taxUrl, {
              signal: controller.signal,
              ...(cachedTax?.etag ? { headers: { 'If-None-Match': cachedTax.etag } } : {}),
            });
            if (taxRes.status === 304 && cachedTax) {
              return cachedTax.taxonomy;
            }
            if (taxRes.ok) {
              const nextTax = (await taxRes.json()) as DatasetTaxonomyManifest;
              const nextEtag = taxRes.headers?.get?.('etag');
              if (nextEtag) {
                taxonomyCacheRef.current = {
                  sessionKey: authzSessionKey,
                  url: taxUrl,
                  etag: nextEtag,
                  taxonomy: nextTax,
                };
              }
              return nextTax;
            }
          } catch {}
          return null;
        };

        const defaultTaxPromise = fetchTaxonomy('/api/datasets/taxonomy');
        const bootstrapPromise = loadShowcaseBootstrap(rt.fetchProtected!, controller.signal);

        // Instant Wave-0 JSON Bootstrap Hydration (<200ms first paint, 100% V3-permission enforced)
        const [bootstrapData, initialTaxonomy] = await Promise.all([
          bootstrapPromise,
          defaultTaxPromise,
        ]);
        if (epoch !== bootEpochRef.current || controller.signal.aborted) {
          return;
        }

        const hydrateViaDuckDb = async (silentBackground: boolean) => {
          const runtimeInst = ensureDuckDbRuntime();
          const activeEngine = runtimeInst.engine;
          const activeCache = runtimeInst.cache;
          const activeLoader = runtimeInst.loader;

          const wave1Progress = await activeLoader.loadManifestAndWaves({
            manifestUrl: '/api/datasets/manifest?format=parquet',
            signal: controller.signal,
            loadWave2InBackground: true,
            prioritySliceNames: prioritySlices,
            wave2DelayStrategy: 'idle',
          });

          if (
            typeof wave1Progress.manifest?.policyRevision === 'number' &&
            wave1Progress.manifest.permHash
          ) {
            loadedPolicyRevisionRef.current = Math.max(
              loadedPolicyRevisionRef.current ?? 0,
              wave1Progress.manifest.policyRevision,
            );
            rt.syncPolicyRevision?.(
              wave1Progress.manifest.permHash,
              wave1Progress.manifest.policyRevision,
            );
          }

          if (epoch !== bootEpochRef.current || controller.signal.aborted) {
            return;
          }

          const manifestTaxUrl = wave1Progress.manifest?.taxonomyUrl ?? '/api/datasets/taxonomy';
          const taxonomy: DatasetTaxonomyManifest | null =
            manifestTaxUrl === '/api/datasets/taxonomy'
              ? initialTaxonomy
              : await fetchTaxonomy(manifestTaxUrl);

          if (epoch !== bootEpochRef.current || controller.signal.aborted) {
            return;
          }

          if (silentBackground) {
            await activeLoader.waitForWave2();
            if (epoch !== bootEpochRef.current || controller.signal.aborted) {
              return;
            }
            const bgProgress = activeLoader.getProgress();
            updateState((prev) => ({
              ...prev,
              cacheTier: bgProgress.cacheTier ?? activeCache.activeTier(),
              loadedSlices: bgProgress.loadedSlices,
              cacheHits: bgProgress.cacheHits,
              cacheMisses: bgProgress.cacheMisses,
            }));
            return;
          }

          engine = activeEngine;
          cache = activeCache;
          loader = activeLoader;
          return { wave1Progress, taxonomy };
        };

        if (bootstrapData) {
          const { dataset: instantDataset } = buildAuthorizedBootstrapDataset({
            bootstrap: bootstrapData,
            effectivePermissions: parsedEffective,
            taxonomy: initialTaxonomy,
          });
          const resolvedDeptKeysWithTaxonomy = mapDeptLabelsToKeys(
            parsedAuthz.allowedDetailDepts,
            parsedAuthz.detailScope,
            initialTaxonomy,
          );
          const instantOverview: NovaPulseLiveOverviewSummary = {
            totalInflow: instantDataset.meta.reconciliation.channelYtdCollectionCny,
            totalOutflow: instantDataset.meta.reconciliation.channelYtdSpendCny,
            netCashflow: instantDataset.meta.reconciliation.channelYtdNetCashflowCny,
            rowCount: instantDataset.departments.reduce((s, d) => s + d.monthly.length, 0),
          };
          const instantDeptRows: NovaPulseLiveDeptSummaryRow[] = instantDataset.departments.map(
            (d) => ({
              attribution_dept: d.nameZh,
              total_inflow: d.ytdCollectionCny,
              total_outflow: d.ytdSpendCny,
              net_cashflow: d.ytdNetCashflowCny,
              month_count: d.monthly.length,
            }),
          );

          updateState((prev) => ({
            ...prev,
            status: prev.status === 'purged' ? 'purged' : 'ready',
            cacheTier: 'memory',
            dataVersion: bootstrapData.dataVersion,
            wave1Ready: true,
            wave2Ready: true,
            dataset: instantDataset,
            taxonomy: initialTaxonomy,
            datasetReady: true,
            dataLoading: false,
            dataError: null,
            allowedDetailDeptKeys: resolvedDeptKeysWithTaxonomy,
            errorMessage: null,
            liveOverview: instantOverview,
            liveDeptRows: instantDeptRows,
            wave1RowCounts: {
              monthly_cube: instantOverview.rowCount,
              project_board: instantDataset.projects.length,
            },
          }));

          // Wave-0 JSON bootstrap already hydrates the complete V3-authorized showcase dataset
          // in memory (and serves drilldown/pivot queries in <1ms). Only run eager DuckDB-WASM
          // background warmup when a custom engineFactory is explicitly injected (e.g. tests);
          // skipping the unconditional 18MB+ WASM + Parquet download avoids saturating mobile
          // bandwidth and WebContent memory.
          if (engineFactory && hasWorkerRuntime) {
            const triggerBgWarmup = () => {
              if (epoch !== bootEpochRef.current || controller.signal.aborted) return;
              void hydrateViaDuckDb(true).catch(() => undefined);
            };
            if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
              bgIdleHandle = window.requestIdleCallback(triggerBgWarmup, { timeout: 2500 });
            } else {
              bgTimerHandle = setTimeout(triggerBgWarmup, 1500);
            }
          }
          return;
        }

        const fallbackBoot = await hydrateViaDuckDb(false);
        if (!fallbackBoot || !engine || !cache || !loader) {
          return;
        }
        const { wave1Progress, taxonomy } = fallbackBoot;

        const resolvedDeptKeysWithTaxonomy = mapDeptLabelsToKeys(
          parsedAuthz.allowedDetailDepts,
          parsedAuthz.detailScope,
          taxonomy,
        );

        const monthlyWhere =
          parsedAuthz.sliceWhereMap.monthly_cube ?? cerbosLayer2Ref.current.monthly_cube ?? DENIED_WHERE;
        const deptMonthlyWhere =
          parsedAuthz.sliceWhereMap.dept_monthly_summary ?? monthlyWhere;
        const dailySummaryWhere =
          parsedAuthz.sliceWhereMap.daily_cashflow_summary ?? monthlyWhere;
        const projectBoardWhere =
          parsedAuthz.sliceWhereMap.project_board ?? cerbosLayer2Ref.current.project_board_row ?? DENIED_WHERE;
        const projectsWhere =
          parsedAuthz.sliceWhereMap.projects ?? projectBoardWhere;

        let liveOverview: NovaPulseLiveOverviewSummary | null = null;
        let liveDeptRows: NovaPulseLiveDeptSummaryRow[] = [];
        let liveProjectSummary: NovaPulseLiveProjectSummaryRow[] = [];
        let queriesExecuted = 0;
        let lastLatency: number | null = null;

        if (wave1Progress.loadedSlices.includes(NOVAPULSE_ANALYTICS_VIEWS.monthlyCube)) {
          const summarySpec = buildNovaPulseOverviewSummaryQuery({ cerbosWhere: monthlyWhere });
          if (summarySpec.allowed) {
            const summaryRes = await engine.query<{
              total_inflow?: number;
              total_outflow?: number;
              net_cashflow?: number;
              row_count?: number;
            }>(summarySpec.sql, summarySpec.params, {
              signal: controller.signal,
              queryKey: 'novapulse-overview-summary',
            });
            queriesExecuted += 1;
            lastLatency = summaryRes.latencyMs;
            const row = summaryRes.rows[0];
            liveOverview = {
              totalInflow: Number(row?.total_inflow ?? 0),
              totalOutflow: Number(row?.total_outflow ?? 0),
              netCashflow: Number(row?.net_cashflow ?? 0),
              rowCount: Number(row?.row_count ?? 0),
            };
          }

          const deptSpec = buildNovaPulseDeptBreakdownQuery({ cerbosWhere: monthlyWhere });
          if (deptSpec.allowed) {
            const deptRes = await engine.query<NovaPulseLiveDeptSummaryRow>(
              deptSpec.sql,
              deptSpec.params,
              {
                signal: controller.signal,
                queryKey: 'novapulse-overview-depts',
              },
            );
            queriesExecuted += 1;
            lastLatency = deptRes.latencyMs;
            liveDeptRows = deptRes.rows.map((r) => ({
              attribution_dept: String(r.attribution_dept ?? ''),
              total_inflow: Number(r.total_inflow ?? 0),
              total_outflow: Number(r.total_outflow ?? 0),
              net_cashflow: Number(r.net_cashflow ?? 0),
              month_count: Number(r.month_count ?? 0),
            }));
          }
        }

        if (wave1Progress.loadedSlices.includes(NOVAPULSE_ANALYTICS_VIEWS.projectBoard)) {
          const pbCols = await engine.getViewColumns(NOVAPULSE_ANALYTICS_VIEWS.projectBoard);
          const effectiveProjectBoardWhere = stripWhereIfColumnsPruned(projectBoardWhere, pbCols, {
            serverColumnPruned: isViewColumnPrunedByEffectivePerms(
              NOVAPULSE_ANALYTICS_VIEWS.projectBoard,
              parsedEffective,
            ),
          });
          const projectSpec = buildNovaPulseProjectBoardSummaryQuery({
            cerbosWhere: effectiveProjectBoardWhere,
          });
          if (projectSpec.allowed) {
            const guardedProjectSpec = wrapMissingUserIdColumnIfNeeded(
              projectSpec,
              NOVAPULSE_ANALYTICS_VIEWS.projectBoard,
              pbCols,
            );
            const projRes = await engine.query<NovaPulseLiveProjectSummaryRow>(
              guardedProjectSpec.sql,
              guardedProjectSpec.params,
              {
                signal: controller.signal,
                queryKey: 'novapulse-overview-projects',
              },
            );
            queriesExecuted += 1;
            lastLatency = projRes.latencyMs;
            liveProjectSummary = projRes.rows.map((r) => ({
              dept_name: String(r.dept_name ?? ''),
              stage: String(r.stage ?? ''),
              project_count: Number(r.project_count ?? 0),
              total_contract_amount: Number(r.total_contract_amount ?? 0),
            }));
          }
        }

        const w1LedgerWhere = cerbosLayer2Ref.current.ledger_row ?? DENIED_WHERE;
        const w1AccountManagersWhere =
          parsedAuthz.sliceWhereMap.account_managers ?? monthlyWhere;
        const w1MilestonesWhere =
          parsedAuthz.sliceWhereMap.calendar_milestones ?? projectBoardWhere;
        const w1CollectionsWhere = parsedAuthz.sliceWhereMap.collections ?? w1LedgerWhere;
        const w1ExpensesWhere = parsedAuthz.sliceWhereMap.expenses ?? w1LedgerWhere;
        const w1LatestDayWhere = parsedAuthz.sliceWhereMap.latest_day_detail ?? w1LedgerWhere;
        const w1CurrentMonthWhere = parsedAuthz.sliceWhereMap.current_month_daily ?? w1LedgerWhere;

        const [
          w1MonthlyCube,
          w1DeptSummary,
          w1DailySummary,
          w1Projects,
          w1ProjectBoard,
          w1Milestones,
          w1AccountManagers,
          w1Collections,
          w1Expenses,
          w1LatestDay,
          w1CurrentMonth,
        ] = await Promise.all([
          readSliceRows<LakehouseMonthlyCubeRow>(
            engine,
            NOVAPULSE_ANALYTICS_VIEWS.monthlyCube,
            monthlyWhere,
            wave1Progress.loadedSlices,
            controller.signal,
          ),
          readSliceRows<LakehouseDeptMonthlySummaryRow>(
            engine,
            NOVAPULSE_ANALYTICS_VIEWS.deptMonthlySummary,
            deptMonthlyWhere,
            wave1Progress.loadedSlices,
            controller.signal,
            parsedEffective,
          ),
          readSliceRows<LakehouseDailyCashflowSummaryRow>(
            engine,
            NOVAPULSE_ANALYTICS_VIEWS.dailyCashflowSummary,
            dailySummaryWhere,
            wave1Progress.loadedSlices,
            controller.signal,
            parsedEffective,
          ),
          readSliceRows<LakehouseProjectRow>(
            engine,
            NOVAPULSE_ANALYTICS_VIEWS.projects,
            projectsWhere,
            wave1Progress.loadedSlices,
            controller.signal,
            parsedEffective,
          ),
          readSliceRows<LakehouseProjectBoardRow>(
            engine,
            NOVAPULSE_ANALYTICS_VIEWS.projectBoard,
            projectBoardWhere,
            wave1Progress.loadedSlices,
            controller.signal,
            parsedEffective,
          ),
          readSliceRows<LakehouseCalendarMilestoneRow>(
            engine,
            NOVAPULSE_ANALYTICS_VIEWS.calendarMilestones,
            w1MilestonesWhere,
            wave1Progress.loadedSlices,
            controller.signal,
            parsedEffective,
          ),
          readSliceRows<LakehouseAccountManagerRow>(
            engine,
            NOVAPULSE_ANALYTICS_VIEWS.accountManagers,
            w1AccountManagersWhere,
            wave1Progress.loadedSlices,
            controller.signal,
            parsedEffective,
          ),
          readSliceRows<LakehouseCollectionRow>(
            engine,
            NOVAPULSE_ANALYTICS_VIEWS.collections,
            w1CollectionsWhere,
            wave1Progress.loadedSlices,
            controller.signal,
            parsedEffective,
          ),
          readSliceRows<LakehouseExpenseRow>(
            engine,
            NOVAPULSE_ANALYTICS_VIEWS.expenses,
            w1ExpensesWhere,
            wave1Progress.loadedSlices,
            controller.signal,
            parsedEffective,
          ),
          readSliceRows<LakehouseLedgerRow>(
            engine,
            NOVAPULSE_ANALYTICS_VIEWS.latestDayDetail,
            w1LatestDayWhere,
            wave1Progress.loadedSlices,
            controller.signal,
            parsedEffective,
          ),
          readSliceRows<LakehouseLedgerRow>(
            engine,
            NOVAPULSE_ANALYTICS_VIEWS.currentMonthDaily,
            w1CurrentMonthWhere,
            wave1Progress.loadedSlices,
            controller.signal,
            parsedEffective,
          ),
        ]);

        if (epoch !== bootEpochRef.current || controller.signal.aborted) {
          return;
        }

        const isUnrestrictedAll = (ds: { readonly allowed?: boolean; readonly mode?: string } | undefined) =>
          Boolean(ds?.allowed && ds.mode === 'all');
        const hasContractsExpr = parsedEffective.dataSources.contracts?.mode === 'expression';
        const hasCollectionsExprW1 =
          !parsedEffective.isAdmin && !isUnrestrictedAll(parsedEffective.dataSources.collections);
        const hasExpensesOrLedgerExprW1 =
          !parsedEffective.isAdmin &&
          (!isUnrestrictedAll(parsedEffective.dataSources.collections) ||
            !isUnrestrictedAll(parsedEffective.dataSources.expenses) ||
            !isUnrestrictedAll(parsedEffective.dataSources.labor_cost) ||
            !isUnrestrictedAll(parsedEffective.dataSources.period_expenses));
        const filteredW1Projects = filterRowsByPredicate(w1Projects, hasContractsExpr, (row) =>
          isLakehouseRawRowAllowedByDataSource(row, 'contracts', parsedEffective),
        );
        const filteredW1ProjectBoard = filterRowsByPredicate(
          w1ProjectBoard,
          hasContractsExpr,
          (row) => isLakehouseRawRowAllowedByDataSource(row, 'contracts', parsedEffective),
        );
        const filteredW1Milestones = filterRowsByPredicate(
          w1Milestones,
          hasContractsExpr,
          (row) => isLakehouseRawRowAllowedByDataSource(row, 'contracts', parsedEffective),
        );
        const filteredW1Collections = filterRowsByPredicate(
          w1Collections,
          hasCollectionsExprW1,
          (row) => isLakehouseRawRowAllowedByDataSource(row, 'collections', parsedEffective),
        );
        const filteredW1Expenses = filterRowsByPredicate(
          w1Expenses,
          hasExpensesOrLedgerExprW1,
          (row) => isLakehouseExpensesRawRowAllowedByDataSource(row, parsedEffective),
        );
        const filteredW1LatestDay = filterRowsByPredicate(
          w1LatestDay,
          hasExpensesOrLedgerExprW1,
          (row) => isLakehouseLedgerRawRowAllowedByDataSource(row, parsedEffective),
        );
        const filteredW1CurrentMonth = filterRowsByPredicate(
          w1CurrentMonth,
          hasExpensesOrLedgerExprW1,
          (row) => isLakehouseLedgerRawRowAllowedByDataSource(row, parsedEffective),
        );

        if (hasContractsExpr) {
          const summaryRows =
            filteredW1ProjectBoard.length > 0 ? filteredW1ProjectBoard : filteredW1Projects;
          const summaryMap = new Map<string, { dept_name: string; stage: string; project_count: number; total_contract_amount: number }>();
          for (const row of summaryRows) {
            const deptName = String(row.dept_name ?? '');
            const stage = String(row.stage ?? '');
            const key = `${deptName}::${stage}`;
            const existing = summaryMap.get(key) ?? {
              dept_name: deptName,
              stage,
              project_count: 0,
              total_contract_amount: 0,
            };
            existing.project_count += 1;
            existing.total_contract_amount += Number(row.contract_amount ?? 0);
            summaryMap.set(key, existing);
          }
          liveProjectSummary = Array.from(summaryMap.values()).sort(
            (a, b) => b.total_contract_amount - a.total_contract_amount,
          );
        }

        const w1HasDailySummarySlice = wave1Progress.loadedSlices.includes(
          NOVAPULSE_ANALYTICS_VIEWS.dailyCashflowSummary,
        );
        const wave1Dataset = buildDatasetFromLakehouse({
          dataVersion: wave1Progress.dataVersion,
          isDemoData: taxonomy?.isDemoData ?? wave1Progress.manifest?.isDemoData,
          publishedAt: wave1Progress.manifest?.generatedAt ?? taxonomy?.generatedAt ?? null,
          sourceMode: taxonomy?.sourceMode ?? wave1Progress.manifest?.sourceMode ?? null,
          taxonomy,
          monthlyCube: w1MonthlyCube,
          deptMonthlySummary: w1DeptSummary,
          hasDailyCashflowSummarySlice: w1HasDailySummarySlice,
          ...(w1HasDailySummarySlice || w1DailySummary.length > 0
            ? { dailyCashflowSummary: w1DailySummary }
            : {}),
          projects: filteredW1Projects,
          projectBoard: filteredW1ProjectBoard,
          ...(filteredW1Milestones.length > 0 ? { calendarMilestones: filteredW1Milestones } : {}),
          ...(w1AccountManagers.length > 0 ? { accountManagers: w1AccountManagers } : {}),
          ...(filteredW1Collections.length > 0 ? { collections: filteredW1Collections } : {}),
          ...(filteredW1Expenses.length > 0 ? { expenses: filteredW1Expenses } : {}),
          ...(filteredW1LatestDay.length > 0 ? { latestDayDetail: filteredW1LatestDay } : {}),
          ...(filteredW1CurrentMonth.length > 0 ? { currentMonthDaily: filteredW1CurrentMonth } : {}),
        });

        const latestProgress = loader.getProgress();
        const monthlyRowCount =
          liveOverview?.rowCount ??
          latestProgress.manifest?.slices.find(
            (s) => s.name === NOVAPULSE_ANALYTICS_VIEWS.monthlyCube,
          )?.rowCount ??
          w1MonthlyCube.length;
        const projectRowCount =
          liveProjectSummary.reduce((sum, r) => sum + r.project_count, 0) ||
          w1Projects.length ||
          latestProgress.manifest?.slices.find(
            (s) => s.name === NOVAPULSE_ANALYTICS_VIEWS.projectBoard,
          )?.rowCount ||
          0;

        updateState((prev) => ({
          ...prev,
          status: mapWavePhaseToStatus(latestProgress.phase),
          cacheTier: latestProgress.cacheTier ?? cache?.activeTier() ?? 'memory',
          dataVersion: latestProgress.dataVersion,
          wave1Ready: true,
          wave2Ready:
            latestProgress.phase === 'ready' ||
            latestProgress.loadedSlices.includes(NOVAPULSE_ANALYTICS_VIEWS.latestDayDetail),
          dataset: wave1Dataset,
          taxonomy,
          datasetReady: true,
          dataLoading: false,
          dataError: null,
          allowedDetailDeptKeys: resolvedDeptKeysWithTaxonomy,
          loadedSlices: latestProgress.loadedSlices,
          cacheHits: latestProgress.cacheHits,
          cacheMisses: latestProgress.cacheMisses,
          queryCount: prev.queryCount + queriesExecuted,
          lastQueryLatencyMs: lastLatency ?? prev.lastQueryLatencyMs,
          errorMessage: null,
          liveOverview,
          liveDeptRows,
          liveProjectSummary,
          wave1RowCounts: {
            monthly_cube: monthlyRowCount,
            project_board: projectRowCount,
          },
        }));

        await loader.waitForWave2();
        if (epoch !== bootEpochRef.current) {
          return;
        }
        if (controller.signal.aborted) {
          updateState((prev) => ({
            ...prev,
            status: prev.status === 'purged' ? 'purged' : 'error',
            dataLoading: false,
            dataError: 'Session aborted',
            errorMessage: 'Session aborted',
          }));
          return;
        }

        const finalProgress = loader.getProgress();
        if (
          finalProgress.policyRevisionStale &&
          stalePolicyRetryCountRef.current < 4 &&
          !controller.signal.aborted
        ) {
          stalePolicyRetryCountRef.current += 1;
          setReloadSeq((seq) => seq + 1);
          return;
        }
        if (finalProgress.phase === 'ready') {
          stalePolicyRetryCountRef.current = 0;
        }
        const ledgerWhere = cerbosLayer2Ref.current.ledger_row ?? DENIED_WHERE;
        const budgetReviewsWhere =
          parsedAuthz.sliceWhereMap.budget_reviews ?? projectBoardWhere;
        const accountManagersWhere =
          parsedAuthz.sliceWhereMap.account_managers ?? monthlyWhere;
        const milestonesWhere =
          parsedAuthz.sliceWhereMap.calendar_milestones ?? projectBoardWhere;
        const collectionsWhere = parsedAuthz.sliceWhereMap.collections ?? ledgerWhere;
        const expensesWhere = parsedAuthz.sliceWhereMap.expenses ?? ledgerWhere;
        const latestDayWhere = parsedAuthz.sliceWhereMap.latest_day_detail ?? ledgerWhere;
        const currentMonthWhere = parsedAuthz.sliceWhereMap.current_month_daily ?? ledgerWhere;

        const [
          w2MonthlyCube,
          w2DeptSummary,
          w2DailySummary,
          w2Projects,
          w2ProjectBoard,
          w2BudgetReviews,
          w2Collections,
          w2Expenses,
          w2AccountManagers,
          w2Milestones,
          w2LatestDay,
          w2CurrentMonth,
        ] = await Promise.all([
          w1MonthlyCube.length > 0
            ? Promise.resolve(w1MonthlyCube)
            : readSliceRows<LakehouseMonthlyCubeRow>(
                engine,
                NOVAPULSE_ANALYTICS_VIEWS.monthlyCube,
                monthlyWhere,
                finalProgress.loadedSlices,
                controller.signal,
              ),
          w1DeptSummary.length > 0
            ? Promise.resolve(w1DeptSummary)
            : readSliceRows<LakehouseDeptMonthlySummaryRow>(
                engine,
                NOVAPULSE_ANALYTICS_VIEWS.deptMonthlySummary,
                deptMonthlyWhere,
                finalProgress.loadedSlices,
                controller.signal,
              ),
          w1HasDailySummarySlice || w1DailySummary.length > 0
            ? Promise.resolve(w1DailySummary)
            : readSliceRows<LakehouseDailyCashflowSummaryRow>(
                engine,
                NOVAPULSE_ANALYTICS_VIEWS.dailyCashflowSummary,
                dailySummaryWhere,
                finalProgress.loadedSlices,
                controller.signal,
                parsedEffective,
              ),
          w1Projects.length > 0
            ? Promise.resolve(w1Projects)
            : readSliceRows<LakehouseProjectRow>(
                engine,
                NOVAPULSE_ANALYTICS_VIEWS.projects,
                projectsWhere,
                finalProgress.loadedSlices,
                controller.signal,
                parsedEffective,
              ),
          w1ProjectBoard.length > 0
            ? Promise.resolve(w1ProjectBoard)
            : readSliceRows<LakehouseProjectBoardRow>(
                engine,
                NOVAPULSE_ANALYTICS_VIEWS.projectBoard,
                projectBoardWhere,
                finalProgress.loadedSlices,
                controller.signal,
                parsedEffective,
              ),
          readSliceRows<LakehouseBudgetReviewRow>(
            engine,
            NOVAPULSE_ANALYTICS_VIEWS.budgetReviews,
            budgetReviewsWhere,
            finalProgress.loadedSlices,
            controller.signal,
            parsedEffective,
          ),
          readSliceRows<LakehouseCollectionRow>(
            engine,
            NOVAPULSE_ANALYTICS_VIEWS.collections,
            collectionsWhere,
            finalProgress.loadedSlices,
            controller.signal,
            parsedEffective,
          ),
          readSliceRows<LakehouseExpenseRow>(
            engine,
            NOVAPULSE_ANALYTICS_VIEWS.expenses,
            expensesWhere,
            finalProgress.loadedSlices,
            controller.signal,
            parsedEffective,
          ),
          readSliceRows<LakehouseAccountManagerRow>(
            engine,
            NOVAPULSE_ANALYTICS_VIEWS.accountManagers,
            accountManagersWhere,
            finalProgress.loadedSlices,
            controller.signal,
            parsedEffective,
          ),
          readSliceRows<LakehouseCalendarMilestoneRow>(
            engine,
            NOVAPULSE_ANALYTICS_VIEWS.calendarMilestones,
            milestonesWhere,
            finalProgress.loadedSlices,
            controller.signal,
            parsedEffective,
          ),
          readSliceRows<LakehouseLedgerRow>(
            engine,
            NOVAPULSE_ANALYTICS_VIEWS.latestDayDetail,
            latestDayWhere,
            finalProgress.loadedSlices,
            controller.signal,
            parsedEffective,
          ),
          readSliceRows<LakehouseLedgerRow>(
            engine,
            NOVAPULSE_ANALYTICS_VIEWS.currentMonthDaily,
            currentMonthWhere,
            finalProgress.loadedSlices,
            controller.signal,
            parsedEffective,
          ),
        ]);

        if (epoch !== bootEpochRef.current || controller.signal.aborted) {
          return;
        }

        const hasBudgetExpr = parsedEffective.dataSources.budget_reviews?.mode === 'expression';
        const hasCollectionsExpr =
          !parsedEffective.isAdmin && !isUnrestrictedAll(parsedEffective.dataSources.collections);
        const hasExpensesOrLedgerExpr =
          !parsedEffective.isAdmin &&
          (!isUnrestrictedAll(parsedEffective.dataSources.collections) ||
            !isUnrestrictedAll(parsedEffective.dataSources.expenses) ||
            !isUnrestrictedAll(parsedEffective.dataSources.labor_cost) ||
            !isUnrestrictedAll(parsedEffective.dataSources.period_expenses));

        const filteredW2Projects = filterRowsByPredicate(w2Projects, hasContractsExpr, (row) =>
          isLakehouseRawRowAllowedByDataSource(row, 'contracts', parsedEffective),
        );
        const filteredW2ProjectBoard = filterRowsByPredicate(
          w2ProjectBoard,
          hasContractsExpr,
          (row) => isLakehouseRawRowAllowedByDataSource(row, 'contracts', parsedEffective),
        );
        const filteredW2Milestones = filterRowsByPredicate(
          w2Milestones,
          hasContractsExpr,
          (row) => isLakehouseRawRowAllowedByDataSource(row, 'contracts', parsedEffective),
        );
        const filteredW2BudgetReviews = filterRowsByPredicate(
          w2BudgetReviews,
          hasBudgetExpr,
          (row) => isLakehouseRawRowAllowedByDataSource(row, 'budget_reviews', parsedEffective),
        );
        const filteredW2Collections = filterRowsByPredicate(
          w2Collections,
          hasCollectionsExpr,
          (row) => isLakehouseRawRowAllowedByDataSource(row, 'collections', parsedEffective),
        );
        const filteredW2Expenses = filterRowsByPredicate(
          w2Expenses,
          hasExpensesOrLedgerExpr,
          (row) => isLakehouseExpensesRawRowAllowedByDataSource(row, parsedEffective),
        );
        const filteredW2LatestDay = filterRowsByPredicate(
          w2LatestDay,
          hasExpensesOrLedgerExpr,
          (row) => isLakehouseLedgerRawRowAllowedByDataSource(row, parsedEffective),
        );
        const filteredW2CurrentMonth = filterRowsByPredicate(
          w2CurrentMonth,
          hasExpensesOrLedgerExpr,
          (row) => isLakehouseLedgerRawRowAllowedByDataSource(row, parsedEffective),
        );

        const fullDataset = buildDatasetFromLakehouse({
          dataVersion: finalProgress.dataVersion ?? wave1Progress.dataVersion,
          isDemoData: taxonomy?.isDemoData ?? finalProgress.manifest?.isDemoData,
          publishedAt:
            finalProgress.manifest?.generatedAt ??
            wave1Progress.manifest?.generatedAt ??
            taxonomy?.generatedAt ??
            null,
          sourceMode:
            taxonomy?.sourceMode ??
            finalProgress.manifest?.sourceMode ??
            wave1Progress.manifest?.sourceMode ??
            null,
          taxonomy,
          monthlyCube: w2MonthlyCube,
          deptMonthlySummary: w2DeptSummary,
          hasDailyCashflowSummarySlice:
            w1HasDailySummarySlice ||
            finalProgress.loadedSlices.includes(NOVAPULSE_ANALYTICS_VIEWS.dailyCashflowSummary),
          ...(w1HasDailySummarySlice ||
          finalProgress.loadedSlices.includes(NOVAPULSE_ANALYTICS_VIEWS.dailyCashflowSummary) ||
          w2DailySummary.length > 0
            ? { dailyCashflowSummary: w2DailySummary }
            : {}),
          projects: filteredW2Projects,
          projectBoard: filteredW2ProjectBoard,
          budgetReviews: filteredW2BudgetReviews,
          collections: filteredW2Collections,
          expenses: filteredW2Expenses,
          accountManagers: w2AccountManagers,
          calendarMilestones: filteredW2Milestones,
          latestDayDetail: filteredW2LatestDay,
          currentMonthDaily: filteredW2CurrentMonth,
        });

        updateState((prev) => ({
          ...prev,
          status: prev.status === 'purged' ? 'purged' : mapWavePhaseToStatus(finalProgress.phase),
          cacheTier: finalProgress.cacheTier ?? prev.cacheTier,
          wave2Ready:
            finalProgress.phase === 'ready' ||
            finalProgress.loadedSlices.includes(NOVAPULSE_ANALYTICS_VIEWS.latestDayDetail) ||
            finalProgress.loadedSlices.includes(NOVAPULSE_ANALYTICS_VIEWS.collections) ||
            finalProgress.loadedSlices.includes(NOVAPULSE_ANALYTICS_VIEWS.expenses),
          dataset: fullDataset,
          datasetReady: true,
          dataLoading: false,
          dataError:
            finalProgress.phase === 'error'
              ? `Failed to load slices: ${finalProgress.failedSlices.join(', ')}`
              : null,
          loadedSlices: finalProgress.loadedSlices,
          cacheHits: finalProgress.cacheHits,
          cacheMisses: finalProgress.cacheMisses,
        }));
      } catch (err) {
        if (epoch !== bootEpochRef.current) {
          return;
        }
        if (
          err instanceof AnalyticsEngineError &&
          err.code === 'POLICY_REVISION_STALE' &&
          stalePolicyRetryCountRef.current < 4 &&
          !controller.signal.aborted
        ) {
          stalePolicyRetryCountRef.current += 1;
          cachedAuthzBootRef.current = null;
          if (engine && !engine.isTerminated()) {
            void engine.terminate().catch(() => undefined);
          }
          setReloadSeq((seq) => seq + 1);
          return;
        }
        if (!permissionsSucceeded) {
          cerbosLayer2Ref.current = createDeniedLayer2Map();
        }
        if (engine && !engine.isTerminated()) {
          void engine.terminate().catch(() => undefined);
        }
        const sanitized = controller.signal.aborted
          ? 'Session aborted'
          : sanitizeErrorMessage(err);

        // CRITICAL: Never wipe authz fields back to INITIAL_STATE when slice loading or DuckDB fails
        // after /api/auth/permissions has already succeeded!
        updateState((prev) => ({
          ...(permissionsSucceeded ? prev : INITIAL_STATE),
          status: prev.status === 'purged' ? 'purged' : 'error',
          dataLoading: false,
          dataError: sanitized,
          errorMessage: sanitized,
          queryCount: prev.queryCount,
        }));
      }
    };

    void boot();

    return () => {
      if (bgIdleHandle !== null && typeof window !== 'undefined' && typeof window.cancelIdleCallback === 'function') {
        window.cancelIdleCallback(bgIdleHandle);
      }
      if (bgTimerHandle !== null) {
        clearTimeout(bgTimerHandle);
      }
      removeSessionListener?.();
      controller.abort(new Error('NovaPulseAnalyticsProvider unmounted'));
      if (bootEpochRef.current === epoch) {
        bootEpochRef.current += 1;
      }
      if (engine && engineRef.current === engine && !engine.isTerminated()) {
        void engine.terminate().catch(() => undefined);
      }
      if (cache && cacheRef.current === cache) {
        void cache.close().catch(() => undefined);
      }
    };
  }, [
    analyticsActivated,
    cacheFactory,
    engineFactory,
    noticeKind,
    performPurge,
    permHashKey,
    reloadSeq,
    rolesKey,
    runtime.authPhase,
    updateState,
    userId,
  ]);

  const refreshEffectivePermissions = useCallback(async (): Promise<EffectivePermissionsResponse | null> => {
    const rt = runtimeRef.current;
    if (rt.authPhase !== 'authenticated' || typeof rt.fetchProtected !== 'function') {
      return null;
    }
    try {
      const res = await rt.fetchProtected('/api/permissions/effective');
      if (!res.ok) {
        return null;
      }
      const raw = (await res.json()) as unknown;
      const parsed = parseEffectivePermissionsPayload(raw, rt);
      if (!parsed) {
        return null;
      }
      if (parsed.loginAllowed === false) {
        cachedAuthzBootRef.current = null;
        cerbosLayer2Ref.current = createDeniedLayer2Map();
        sliceWhereRef.current = {};
        if (typeof window !== 'undefined') {
          try {
            if (window.localStorage) {
              const aiKeys: string[] = [];
              for (let i = 0; i < window.localStorage.length; i += 1) {
                const k = window.localStorage.key(i);
                if (k && k.startsWith('novapulse_ai_chats_v1:')) aiKeys.push(k);
              }
              for (const k of aiKeys) window.localStorage.removeItem(k);
            }
          } catch {
            // ignore storage errors
          }
          if (typeof window.dispatchEvent === 'function') {
            window.dispatchEvent(new Event('bi:cache-purge'));
          }
        }
        updateState((s) => ({
          ...INITIAL_STATE,
          status: 'error',
          dataLoading: false,
          dataError: 'Account is not permitted to access this workspace',
          errorMessage: 'Account is not permitted to access this workspace',
          effectivePermissions: FALLBACK_EFFECTIVE_PERMISSIONS,
          effectivePermissionsReady: false,
          queryCount: s.queryCount,
        }));
        return null;
      }
      if (
        highestPolicyRevisionRef.current !== null &&
        parsed.policyRevision < highestPolicyRevisionRef.current
      ) {
        return stateRef.current.effectivePermissions;
      }
      const prevHighest = highestPolicyRevisionRef.current;
      highestPolicyRevisionRef.current = Math.max(
        prevHighest ?? 0,
        parsed.policyRevision,
      );
      rt.syncPolicyRevision?.(parsed.permHash, parsed.policyRevision);
      const prev = stateRef.current.effectivePermissions;
      const prevReady = stateRef.current.effectivePermissionsReady;
      const loadedRev = loadedPolicyRevisionRef.current;
      const advancedPastHighest =
        prevHighest !== null && parsed.policyRevision > prevHighest;
      const changed =
        advancedPastHighest ||
        (prevReady &&
          (prev.permHash !== parsed.permHash || prev.policyRevision !== parsed.policyRevision)) ||
        (loadedRev !== null && parsed.policyRevision > loadedRev);
      updateState((s) => ({
        ...s,
        effectivePermissions: parsed,
        effectivePermissionsReady: true,
      }));
      if (changed) {
        stalePolicyRetryCountRef.current = 0;
        setReloadSeq((seq) => seq + 1);
      }
      return parsed;
    } catch {
      return null;
    }
  }, [updateState]);

  useEffect(() => {
    if (typeof window === 'undefined') {
      return undefined;
    }
    const onPolicyRevision = () => {
      void refreshEffectivePermissions();
    };
    window.addEventListener('bi:policy-revision', onPolicyRevision);
    return () => {
      window.removeEventListener('bi:policy-revision', onPolicyRevision);
    };
  }, [refreshEffectivePermissions]);

  const runDrilldownSearch = useCallback<NovaPulseAnalyticsContextValue['runDrilldownSearch']>(
    async (options) => {
      if (runtimeRef.current.authPhase !== 'authenticated') {
        return {
          allowed: false,
          scopeMode: 'denied',
          deniedReason: 'unauthenticated',
          rows: [],
          rowCount: 0,
          inflowCny: 0,
          outflowCny: 0,
          netCny: 0,
          latencyMs: 0,
        };
      }

      const currentState = stateRef.current;
      const targetView = options.viewName ?? NOVAPULSE_ANALYTICS_VIEWS.latestDayDetail;
      const effectiveTargetWhere =
        sliceWhereRef.current[targetView] ?? cerbosLayer2Ref.current.ledger_row;
      if (
        !currentState.authzReady ||
        !currentState.canDrilldown ||
        currentState.detailScope === 'denied' ||
        !effectiveTargetWhere ||
        !effectiveTargetWhere.allowed
      ) {
        return {
          allowed: false,
          scopeMode: 'denied',
          deniedReason: 'policy_denied',
          rows: [],
          rowCount: 0,
          inflowCny: 0,
          outflowCny: 0,
          netCny: 0,
          latencyMs: 0,
        };
      }

      const engine = engineRef.current;
      const loader = loaderRef.current;
      if (!engine || !loader || engine.isTerminated()) {
        // Serve instantaneously from V3-filtered in-memory bootstrap dataset while DuckDB warms up
        const t0 = performance.now();
        const searchNeedle = options.searchRaw.trim().toLowerCase();
        const limit = Math.min(Math.max(1, options.limit ?? 200), 1000);
        const rows: NovaPulseLiveLedgerRow[] = [];
        for (const rec of currentState.dataset.records) {
          if (rec.direction === 'in_transit') continue;
          const dir = rec.direction === 'inflow' ? 'INFLOW' : 'OUTFLOW';
          if (options.direction && dir !== options.direction) continue;
          if (!options.includePeriodExpense && rec.isPeriodExpense) continue;
          if (options.dept && rec.attributionDept !== options.dept && rec.departmentKey !== options.dept) continue;
          if (options.contractNo && rec.contractNo !== options.contractNo) continue;
          if (searchNeedle) {
            const hay = `${rec.id} ${rec.projectName} ${rec.counterparty} ${rec.contractNo ?? ''} ${rec.attributionDept ?? ''} ${rec.subCategory} ${rec.owner}`.toLowerCase();
            if (!hay.includes(searchNeedle)) continue;
          }
          if (!isRecordAllowedByDataSource(rec, currentState.effectivePermissions)) continue;
          rows.push({
            source_id: rec.id,
            direction: dir,
            cashflow_item: rec.rawCashflowItem || rec.subCategory,
            outflow_bucket: rec.outflowBucket ?? null,
            biz_date: rec.date,
            biz_month: rec.month,
            raw_dept: rec.rawDept ?? rec.attributionDept ?? rec.departmentKey,
            attribution_dept: rec.attributionDept ?? rec.departmentKey,
            is_period_expense: rec.isPeriodExpense,
            period_rule: rec.periodRuleRaw ?? 'NONE',
            amount: rec.amountCny,
            signed_amount: dir === 'OUTFLOW' ? -rec.amountCny : rec.amountCny,
            contract_no: rec.contractNo,
            is_demo_data: rec.dataOrigin === 'simulated',
            l1_dept_id: rec.l1DeptId ?? null,
            l2_dept_id: rec.l2DeptId ?? null,
            l2_dept_name: rec.l2DeptName ?? null,
            region: rec.region ?? null,
            region_key: rec.regionKey ?? null,
            user_id: rec.userId ?? null,
          });
          if (rows.length >= limit) break;
        }
        let inflowCny = 0;
        let outflowCny = 0;
        for (const row of rows) {
          if (row.direction === 'INFLOW') inflowCny += row.amount;
          else outflowCny += row.amount;
        }
        const latencyMs = Math.max(0.1, Math.round((performance.now() - t0) * 10) / 10);
        return {
          allowed: true,
          scopeMode: currentState.detailScope,
          rows,
          rowCount: rows.length,
          inflowCny,
          outflowCny,
          netCny: inflowCny - outflowCny,
          latencyMs,
        };
      }

      let sliceReady = false;
      try {
        sliceReady = await loader.ensureSlice(targetView, activeAbortRef.current?.signal);
      } catch (err) {
        if (err instanceof AnalyticsEngineError && err.code === 'POLICY_REVISION_STALE') {
          if (stalePolicyRetryCountRef.current < 4) {
            stalePolicyRetryCountRef.current += 1;
            setReloadSeq((seq) => seq + 1);
          }
          return {
            allowed: false,
            scopeMode: currentState.detailScope,
            deniedReason: 'slice_unavailable',
            rows: [],
            rowCount: 0,
            inflowCny: 0,
            outflowCny: 0,
            netCny: 0,
            latencyMs: 0,
          };
        }
        throw err;
      }
      if (!sliceReady) {
        return {
          allowed: false,
          scopeMode: currentState.detailScope,
          deniedReason: 'slice_unavailable',
          rows: [],
          rowCount: 0,
          inflowCny: 0,
          outflowCny: 0,
          netCny: 0,
          latencyMs: 0,
        };
      }

      const viewCols = await engine.getViewColumns(targetView);
      const targetServerPruned = isViewColumnPrunedByEffectivePerms(
        targetView,
        currentState.effectivePermissions,
      );

      const deltaDaysForSearch = computeShowcaseDeltaDays(SHOWCASE_ANCHOR_DATE);
      const deltaMonthsForSearch = computeShowcaseDeltaMonths(SHOWCASE_ANCHOR_DATE);
      const unshiftedSearchRaw = unshiftSearchDslDates(
        options.searchRaw,
        deltaDaysForSearch,
        SHOWCASE_ANCHOR_DATE,
        deltaMonthsForSearch,
      );

      const compiled = buildNovaPulseDrilldownQuery({
        searchRaw: unshiftedSearchRaw,
        direction: options.direction,
        dept: options.dept,
        contractNo: options.contractNo,
        includePeriodExpense: options.includePeriodExpense,
        cerbosWhere: effectiveTargetWhere,
        limit: options.limit,
        viewName: targetView,
        availableColumns: viewCols,
        serverColumnPruned: targetServerPruned,
      });

      if (!compiled.allowed) {
        return {
          allowed: false,
          scopeMode: 'denied',
          deniedReason: 'policy_denied',
          rows: [],
          rowCount: 0,
          inflowCny: 0,
          outflowCny: 0,
          netCny: 0,
          latencyMs: 0,
        };
      }

      const guardedQuery = wrapMissingUserIdColumnIfNeeded(compiled, targetView, viewCols);

      const result = await engine.query<NovaPulseLiveLedgerRow>(
        guardedQuery.sql,
        guardedQuery.params,
        {
          signal: activeAbortRef.current?.signal,
          queryKey: 'novapulse-drilldown',
        },
      );

      const defaultDirection =
        targetView === NOVAPULSE_ANALYTICS_VIEWS.expenses
          ? 'OUTFLOW'
          : targetView === NOVAPULSE_ANALYTICS_VIEWS.collections
            ? 'INFLOW'
            : '';
      const optNullableString = (val: unknown): string | null | undefined => {
        if (val === null) return null;
        if (typeof val !== 'string') return undefined;
        const trimmed = val.trim();
        return trimmed.length > 0 ? trimmed : undefined;
      };
      const deltaDays = computeShowcaseDeltaDays(SHOWCASE_ANCHOR_DATE);
      const deltaMonths = computeShowcaseDeltaMonths(SHOWCASE_ANCHOR_DATE);
      const normalizedRows: NovaPulseLiveLedgerRow[] = result.rows.map((rawRow) => {
        const r = shiftLakehouseRowDates(rawRow, deltaDays, deltaMonths, SHOWCASE_ANCHOR_DATE);
        const amount = Number(r.amount ?? 0);
        const dir = String(r.direction ?? '').trim() || defaultDirection;
        return {
          source_id: String(r.source_id ?? ''),
          direction: dir,
          cashflow_item: String(r.cashflow_item ?? ''),
          outflow_bucket: r.outflow_bucket ? String(r.outflow_bucket) : null,
          biz_date: String(r.biz_date ?? ''),
          biz_month: String(r.biz_month ?? ''),
          raw_dept: String(r.raw_dept ?? ''),
          attribution_dept: String(r.attribution_dept ?? ''),
          is_period_expense: Boolean(r.is_period_expense),
          period_rule: String(r.period_rule ?? 'NONE'),
          amount,
          signed_amount: Number(r.signed_amount ?? 0),
          contract_no: r.contract_no ? String(r.contract_no) : null,
          is_demo_data: Boolean(r.is_demo_data),
          ...(r.l1_dept_id !== undefined ? { l1_dept_id: optNullableString(r.l1_dept_id) } : {}),
          ...(r.l2_dept_id !== undefined ? { l2_dept_id: optNullableString(r.l2_dept_id) } : {}),
          ...(r.l2_dept_name !== undefined ? { l2_dept_name: optNullableString(r.l2_dept_name) } : {}),
          ...(r.owner_l2_dept_id !== undefined
            ? { owner_l2_dept_id: optNullableString(r.owner_l2_dept_id) }
            : {}),
          ...(r.owner_l2_dept_name !== undefined
            ? { owner_l2_dept_name: optNullableString(r.owner_l2_dept_name) }
            : {}),
          ...(r.region !== undefined ? { region: optNullableString(r.region) } : {}),
          ...(r.region_key !== undefined ? { region_key: optNullableString(r.region_key) } : {}),
          ...(r.user_id !== undefined ? { user_id: optNullableString(r.user_id) } : {}),
          ...(r.account_manager_id !== undefined
            ? { account_manager_id: optNullableString(r.account_manager_id) }
            : {}),
          ...(r.account_manager_name !== undefined
            ? { account_manager_name: optNullableString(r.account_manager_name) }
            : {}),
          ...(r.operator_user_id !== undefined
            ? { operator_user_id: optNullableString(r.operator_user_id) }
            : {}),
          ...(r.operator_user_name !== undefined
            ? { operator_user_name: optNullableString(r.operator_user_name) }
            : {}),
        };
      });

      const skipClientLedgerRefilter = targetServerPruned && !viewCols.includes('direction');
      const filteredRows = skipClientLedgerRefilter
        ? normalizedRows
        : normalizedRows.filter((row) =>
            isRecordAllowedByDataSource(
              liveLedgerRowToCashflowRecord(row),
              currentState.effectivePermissions,
            ),
          );

      let inflowCny = 0;
      let outflowCny = 0;
      for (const row of filteredRows) {
        if (row.direction === 'INFLOW') {
          inflowCny += row.amount;
        } else if (row.direction === 'OUTFLOW') {
          outflowCny += row.amount;
        }
      }

      updateState((prev) => ({
        ...prev,
        queryCount: prev.queryCount + 1,
        lastQueryLatencyMs: result.latencyMs,
      }));

      return {
        allowed: true,
        scopeMode: currentState.detailScope,
        rows: filteredRows,
        rowCount: filteredRows.length,
        inflowCny,
        outflowCny,
        netCny: inflowCny - outflowCny,
        latencyMs: result.latencyMs,
      };
    },
    [updateState],
  );

  const runPivotAggregation = useCallback<NovaPulseAnalyticsContextValue['runPivotAggregation']>(
    async (options) => {
      const currentScope = stateRef.current.detailScope;
      const monthlyWhere = cerbosLayer2Ref.current.monthly_cube;
      if (!monthlyWhere || !monthlyWhere.allowed) {
        return {
          allowed: false,
          scopeMode: currentScope,
          rows: [],
          rowCount: 0,
          latencyMs: 0,
        };
      }

      const engine = engineRef.current;
      const loader = loaderRef.current;
      if (!engine || !loader || engine.isTerminated()) {
        // Serve instantaneously from V3-filtered in-memory dataset while DuckDB warms up
        const t0 = performance.now();
        const groupByDept = options.groupBy.includes('attribution_dept');
        const groupByMonth = options.groupBy.includes('biz_month');
        const accMap = new Map<string, {
          attribution_dept?: string;
          biz_month?: string;
          total_inflow: number;
          exp_labor: number;
          exp_reimb: number;
          exp_proc: number;
          exp_outsource: number;
          exp_tax_amort: number;
          total_outflow: number;
          net_cashflow: number;
          row_count: number;
        }>();
        for (const dept of stateRef.current.dataset.departments) {
          if (options.dept && dept.nameZh !== options.dept && dept.departmentKey !== options.dept) {
            continue;
          }
          for (const m of dept.monthly) {
            const key = `${groupByDept ? dept.nameZh : '*'}|${groupByMonth ? m.month : '*'}`;
            const slot = accMap.get(key) ?? {
              ...(groupByDept ? { attribution_dept: dept.nameZh } : {}),
              ...(groupByMonth ? { biz_month: m.month } : {}),
              total_inflow: 0,
              exp_labor: 0,
              exp_reimb: 0,
              exp_proc: 0,
              exp_outsource: 0,
              exp_tax_amort: 0,
              total_outflow: 0,
              net_cashflow: 0,
              row_count: 0,
            };
            slot.total_inflow += m.collectionCny;
            slot.exp_labor += m.byCategory.labor ?? 0;
            slot.exp_reimb += (m.byCategory.employee_reimb ?? 0) + (m.byCategory.direct_pay ?? 0);
            slot.exp_proc += m.byCategory.project_procurement ?? 0;
            slot.exp_outsource += m.byCategory.outsource_cn_q2plus ?? 0;
            slot.exp_tax_amort += (m.byCategory.rd_manhour ?? 0) + (m.byCategory.office_amort ?? 0) + (m.byCategory.output_vat ?? 0);
            slot.total_outflow += m.spendCny;
            slot.net_cashflow += m.netCashflowCny;
            slot.row_count += 1;
            accMap.set(key, slot);
          }
        }
        const rows = Array.from(accMap.values());
        return {
          allowed: true,
          scopeMode: currentScope,
          rows,
          rowCount: rows.length,
          latencyMs: Math.max(0.1, Math.round((performance.now() - t0) * 10) / 10),
        };
      }

      let sliceReady = false;
      try {
        sliceReady = await loader.ensureSlice(
          NOVAPULSE_ANALYTICS_VIEWS.monthlyCube,
          activeAbortRef.current?.signal,
        );
      } catch (err) {
        if (err instanceof AnalyticsEngineError && err.code === 'POLICY_REVISION_STALE') {
          if (stalePolicyRetryCountRef.current < 4) {
            stalePolicyRetryCountRef.current += 1;
            setReloadSeq((seq) => seq + 1);
          }
          return {
            allowed: false,
            scopeMode: currentScope,
            rows: [],
            rowCount: 0,
            latencyMs: 0,
          };
        }
        throw err;
      }
      if (!sliceReady) {
        return {
          allowed: false,
          scopeMode: currentScope,
          rows: [],
          rowCount: 0,
          latencyMs: 0,
        };
      }

      const compiled = buildNovaPulsePivotQuery({
        groupBy: options.groupBy,
        dept: options.dept,
        cerbosWhere: monthlyWhere,
      });

      if (!compiled.allowed) {
        return {
          allowed: false,
          scopeMode: currentScope,
          rows: [],
          rowCount: 0,
          latencyMs: 0,
        };
      }

      const monthlyCols = await engine.getViewColumns(NOVAPULSE_ANALYTICS_VIEWS.monthlyCube);
      const guardedPivot = wrapMissingUserIdColumnIfNeeded(
        compiled,
        NOVAPULSE_ANALYTICS_VIEWS.monthlyCube,
        monthlyCols,
      );
      const result = await engine.query<NovaPulseLivePivotRow>(
        guardedPivot.sql,
        guardedPivot.params,
        {
          signal: activeAbortRef.current?.signal,
          queryKey: 'novapulse-pivot',
        },
      );

      const deltaDays = computeShowcaseDeltaDays(SHOWCASE_ANCHOR_DATE);
      const deltaMonths = computeShowcaseDeltaMonths(SHOWCASE_ANCHOR_DATE);
      const normalizedRows: NovaPulseLivePivotRow[] = result.rows.map((rawRow) => {
        const r = shiftLakehouseRowDates(rawRow, deltaDays, deltaMonths, SHOWCASE_ANCHOR_DATE);
        return {
          ...(r.attribution_dept !== undefined
            ? { attribution_dept: String(r.attribution_dept) }
            : {}),
          ...(r.biz_month !== undefined ? { biz_month: String(r.biz_month) } : {}),
          total_inflow: Number(r.total_inflow ?? 0),
          exp_labor: Number(r.exp_labor ?? 0),
          exp_reimb: Number(r.exp_reimb ?? 0),
          exp_proc: Number(r.exp_proc ?? 0),
          exp_outsource: Number(r.exp_outsource ?? 0),
          exp_tax_amort: Number(r.exp_tax_amort ?? 0),
          total_outflow: Number(r.total_outflow ?? 0),
          net_cashflow: Number(r.net_cashflow ?? 0),
          row_count: Number(r.row_count ?? 0),
        };
      });

      updateState((prev) => ({
        ...prev,
        queryCount: prev.queryCount + 1,
        lastQueryLatencyMs: result.latencyMs,
      }));

      return {
        allowed: true,
        scopeMode: currentScope,
        rows: normalizedRows,
        rowCount: result.rowCount,
        latencyMs: result.latencyMs,
      };
    },
    [updateState],
  );

  const contextValue = useMemo<NovaPulseAnalyticsContextValue>(
    () => ({
      status: state.status,
      cacheTier: state.cacheTier,
      dataVersion: state.dataVersion,
      wave1Ready: state.wave1Ready,
      wave2Ready: state.wave2Ready,
      dataset: state.dataset,
      taxonomy: state.taxonomy,
      datasetReady: state.datasetReady,
      dataLoading: state.dataLoading,
      dataError: state.dataError,
      authz: state.authz,
      authzReady: state.authzReady,
      effectivePermissions: state.effectivePermissions,
      effectivePermissionsReady: state.effectivePermissionsReady,
      refreshEffectivePermissions,
      detailScope: state.detailScope,
      canDrilldown: state.canDrilldown,
      allowedDetailDepts: state.allowedDetailDepts,
      allowedDetailDeptKeys: state.allowedDetailDeptKeys,
      allowPeriodExpenseDetail: state.allowPeriodExpenseDetail,
      loadedSlices: state.loadedSlices,
      cacheHits: state.cacheHits,
      cacheMisses: state.cacheMisses,
      queryCount: state.queryCount,
      lastQueryLatencyMs: state.lastQueryLatencyMs,
      errorMessage: state.errorMessage,
      liveOverview: state.liveOverview,
      liveDeptRows: state.liveDeptRows,
      liveProjectSummary: state.liveProjectSummary,
      runDrilldownSearch,
      runPivotAggregation,
    }),
    [refreshEffectivePermissions, runDrilldownSearch, runPivotAggregation, state],
  );

  return (
    <NovaPulseAnalyticsContext.Provider value={contextValue}>
      {children}
    </NovaPulseAnalyticsContext.Provider>
  );
}

export function useNovaPulseAnalytics(): NovaPulseAnalyticsContextValue {
  return useContext(NovaPulseAnalyticsContext);
}
