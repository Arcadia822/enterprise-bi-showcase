import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Table2 } from 'lucide-react';
import { useReducedMotionConfig } from 'motion/react';
import {
  deleteSavedView,
  listSavedViews,
  migrateLegacySavedViews,
  reorderSavedViews,
  upsertSavedView,
} from '@local-bi/analytics-core';
import {
  PivotBuilder,
  type PivotExclusions,
  type PivotField,
  type PivotLayout,
} from '@local-bi/ui-kit/arc/blocks';
import { Button } from '@local-bi/ui-kit/arc/button/button.tsx';
import { EmptyState } from '@local-bi/ui-kit/arc/empty-state/empty-state.tsx';
import { SavedViewTabs } from '@local-bi/ui-kit/arc/saved-view-tabs';
import SegmentedControl from '@local-bi/ui-kit/arc/segmented-control/segmented-control.tsx';
import {
  buildFilterEvaluationContextFromSchema,
  buildFilterFieldsFromSchema,
  filterRowsByConditions,
  resolveViewerOrgNodeIds,
  type ActiveFilterCondition,
} from '@local-bi/ui-kit/filters';
import {
  derivePivotFieldsFromSchema,
  type TableColumnSchema,
  type TableDataset,
} from '@local-bi/ui-kit/table-schema';
import { useNovaPulseAnalytics } from '../analytics/novapulse-analytics-context.tsx';
import {
  FilterConditionsBar,
  SaveViewControls,
} from '../components/workbench/FilterBar.tsx';
import { GlobalDateRangePicker } from '../components/workbench/GlobalDateRangePicker.tsx';
import {
  decodeFilterConditionsParam,
  encodeFilterConditionsParam,
  pruneFilterConditionsByPermissions,
  useWorkbench,
} from '../context/workbench-context.tsx';
import { isTableIdAllowedByPermissions } from '../lib/route-state.ts';
import {
  EMPTY_PIVOT_LAYOUT,
  PIVOT_BUILTIN_VIEWS,
  clearUserPivotViews,
  cloneFilterConditions,
  clonePivotLayout,
  createUserPivotView,
  deleteUserPivotView,
  exclusionsToFilterConditions,
  generateCustomPivotViewId,
  getBuiltInViewsForTable,
  getPivotSavedViewScope,
  isBuiltInPivotViewId,
  isPivotLayoutEmpty,
  isPivotSavedViewScope,
  loadAllUserPivotViews,
  mergePivotFilterConditions,
  pivotCustomViewToSavedViewPayload,
  reorderPivotCustomViewsInList,
  reorderUserPivotViews,
  resolvePivotViewUserKey,
  sanitizeFilterConditions,
  savedViewRecordToPivotCustomView,
  serializePivotConditions,
  serializePivotLayout,
  updateUserPivotView,
  type PivotBuiltInView,
  type PivotCustomView,
} from '../data/pivot-views-store.ts';
import { buildNovaPulseTableDatasets, maskTableRowsForDisplay } from '../data/table-registry.ts';
import { useI18n } from '../i18n/context.tsx';
import {
  getAllowedL1KeysFromScope,
  projectEffectivePermissionsForPage,
} from '../lib/permissions-scope.ts';
import styles from './PivotPage.module.css';

export interface PivotPageProps {
  tables?: readonly TableDataset[];
  extraTables?: readonly TableDataset[];
  initialTableId?: string;
  initialViewId?: string;
}

function normalizeLayoutForUnifiedFilters(layout: PivotLayout): PivotLayout {
  const cloned = clonePivotLayout(layout);
  return {
    filters: [],
    columns: cloned.columns,
    rows: cloned.rows,
    values: cloned.values,
  };
}

function hasUnknownLayoutField(
  layout: PivotLayout,
  validFields: ReadonlySet<string>,
): boolean {
  for (const lane of ['columns', 'rows', 'values'] as const) {
    for (const chip of layout[lane]) {
      if (!validFields.has(chip.field)) {
        return true;
      }
    }
  }
  return false;
}

const VALID_PIVOT_AGGS = new Set(['sum', 'count', 'average', 'min', 'max', 'distinct']);

function encodePivotLayoutParam(layout: PivotLayout): string | null {
  const r = layout.rows.map((item) => item.field).filter(Boolean);
  const c = layout.columns.map((item) => item.field).filter(Boolean);
  const v = layout.values
    .filter((item) => Boolean(item.field))
    .map((item) =>
      item.heat ? [item.field, item.agg ?? 'sum', 1] : [item.field, item.agg ?? 'sum'],
    );
  if (r.length === 0 && c.length === 0 && v.length === 0) return null;
  return JSON.stringify({ r, c, v });
}

function decodePivotLayoutParam(
  raw: string | null | undefined,
  validFields?: ReadonlySet<string>,
): PivotLayout | null {
  if (!raw || !raw.trim() || raw.length > 4000) return null;
  try {
    const parsed = JSON.parse(raw) as {
      r?: unknown;
      c?: unknown;
      v?: unknown;
    };
    if (!parsed || typeof parsed !== 'object') return null;
    const rows = Array.isArray(parsed.r)
      ? parsed.r
          .filter(
            (f): f is string =>
              typeof f === 'string' && f.trim().length > 0 && (!validFields || validFields.has(f)),
          )
          .map((field, i) => ({ id: `r-url-${i}-${field}`, field }))
      : [];
    const columns = Array.isArray(parsed.c)
      ? parsed.c
          .filter(
            (f): f is string =>
              typeof f === 'string' && f.trim().length > 0 && (!validFields || validFields.has(f)),
          )
          .map((field, i) => ({ id: `c-url-${i}-${field}`, field }))
      : [];
    const values: PivotLayout['values'] = [];
    if (Array.isArray(parsed.v)) {
      for (let i = 0; i < parsed.v.length; i += 1) {
        const entry = parsed.v[i];
        if (!Array.isArray(entry) || typeof entry[0] !== 'string') continue;
        const field = entry[0].trim();
        if (!field || (validFields && !validFields.has(field))) continue;
        const rawAgg = typeof entry[1] === 'string' && VALID_PIVOT_AGGS.has(entry[1])
          ? entry[1]
          : 'sum';
        values.push({
          id: `v-url-${i}-${field}`,
          field,
          agg: rawAgg as PivotLayout['values'][number]['agg'],
          ...(entry[2] ? { heat: true } : {}),
        });
      }
    }
    if (rows.length === 0 && columns.length === 0 && values.length === 0) return null;
    return { filters: [], rows, columns, values };
  } catch {
    return null;
  }
}

function getTableLabel(table: TableDataset, isZh: boolean): string {
  return isZh
    ? table.labelZh || table.label || table.labelEn || table.id
    : table.labelEn || table.label || table.labelZh || table.id;
}

function getTableTitle(table: TableDataset, isZh: boolean): string {
  return isZh
    ? table.titleZh || table.title || table.labelZh || table.label || table.id
    : table.titleEn || table.title || table.labelEn || table.label || table.id;
}

function deriveStarterLayoutFromSchema(
  schema: readonly TableColumnSchema[],
  defaultValueField?: string,
): PivotLayout {
  const dimensions = schema.filter((col) => col.isDimension && !col.hiddenInDrilldown);
  const candidateDimensions =
    dimensions.length > 0 ? dimensions : schema.filter((col) => col.isDimension);
  const rowDim = candidateDimensions.find((col) => !col.isDateField) ?? candidateDimensions[0];
  const colDim = candidateDimensions.find((col) => col.id !== rowDim?.id);

  const numericMeasures = schema.filter((col) => !col.isDimension && col.isMeasure);
  const preferredValue =
    (defaultValueField
      ? schema.find((col) => col.id === defaultValueField && col.isMeasure)
      : undefined) ??
    numericMeasures[0] ??
    schema.find((col) => col.isMeasure);

  const values: PivotLayout['values'] = preferredValue
    ? [
        {
          id: `v-starter-${preferredValue.id}`,
          field: preferredValue.id,
          agg:
            preferredValue.type === 'number'
              ? preferredValue.format === 'percent'
                ? 'average'
                : 'sum'
              : 'count',
          heat: true,
        },
      ]
    : [];

  return {
    filters: [],
    columns: colDim ? [{ id: `c-starter-${colDim.id}`, field: colDim.id }] : [],
    rows: rowDim ? [{ id: `r-starter-${rowDim.id}`, field: rowDim.id }] : [],
    values,
  };
}

export function PivotPage({
  tables: propTables,
  extraTables,
  initialTableId,
  initialViewId,
}: PivotPageProps = {}) {
  const wb = useWorkbench();
  const {
    role,
    departmentScope,
    resolvePageDateRange,
    datasetDateBounds,
    dataset,
    departmentOptions,
    projectPhaseOptions,
    getDepartmentLabel,
    effectivePermissions,
    resolveDirectoryUser,
    locationSearch,
    setRouteQueryParams,
  } = wb;
  const analytics = useNovaPulseAnalytics();
  const effectiveAuthzReady = analytics.authzReady || wb.authzReady;
  const detailScope = analytics.authzReady ? analytics.detailScope : wb.detailScope;
  const canDrilldown = analytics.authzReady ? analytics.canDrilldown : wb.canDrilldown;
  const allowedDetailDeptKeys = analytics.authzReady
    ? analytics.allowedDetailDeptKeys
    : wb.allowedDetailDeptKeys;
  const allowPeriodExpenseDetail = analytics.authzReady
    ? analytics.allowPeriodExpenseDetail
    : wb.allowPeriodExpenseDetail;

  const {
    locale,
    t,
    privacyMask,
    maskName,
    maskProject,
    maskContract,
    formatCurrency,
    formatMonth,
    getCategoryLabel,
  } = useI18n();
  const isZh = locale === 'zh';
  const reducedMotion = Boolean(useReducedMotionConfig());
  const txt = (zh: string, en: string) => (isZh ? zh : en);

  const userKey = useMemo(
    () => resolvePivotViewUserKey(wb.authUser, wb.currentUser),
    [wb.authUser, wb.currentUser],
  );
  const isDbBacked = Boolean(wb.isAuthenticated && !wb.isGuest);
  const savedViewsFetchImpl = wb.fetchProtected ?? wb.fetchImpl;
  const savedViewsApiBaseUrl = wb.fetchProtected ? undefined : wb.apiBaseUrl;
  const reorderSeqRef = useRef(0);
  const reorderRollbackBaseRef = useRef<PivotCustomView[] | null>(null);
  const mutationSeqRef = useRef(0);
  const mountedRef = useRef(true);
  const sessionScopeRef = useRef({ userKey, isDbBacked });
  sessionScopeRef.current = { userKey, isDbBacked };

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const { range } = resolvePageDateRange('ytd');
  const activeStartDate = range.startDate || '';
  const activeEndDate = range.endDate || '';

  const allowedL1Keys = useMemo(
    () => getAllowedL1KeysFromScope(departmentOptions, effectivePermissions, 'pivot'),
    [departmentOptions, effectivePermissions],
  );
  const pageScopedPermissions = useMemo(
    () => projectEffectivePermissionsForPage(effectivePermissions, 'pivot'),
    [effectivePermissions],
  );

  const tables = useMemo<readonly TableDataset[]>(() => {
    if (propTables) {
      if (!extraTables?.length) return propTables;
      const merged = [...propTables];
      for (const extra of extraTables) {
        if (!merged.some((tbl) => tbl.id === extra.id)) {
          merged.push(extra);
        }
      }
      return merged;
    }
    return buildNovaPulseTableDatasets({
      dataset,
      effectivePermissions: pageScopedPermissions,
      allowedL1Keys,
      departmentOptions,
      departmentScope,
      role,
      dateRange: { startDate: activeStartDate, endDate: activeEndDate },
      datasetDateBounds,
      locale,
      projectPhaseOptions,
      getDepartmentLabel,
      formatMonth,
      getCategoryLabel,
      directionsLabels: t.directions,
      riskLabels: t.risks,
      authz: {
        authzReady: effectiveAuthzReady,
        isAuthenticated: wb.isAuthenticated,
        detailScope,
        canDrilldown,
        allowedDetailDeptKeys,
        allowPeriodExpenseDetail,
      },
      extraTables,
    });
  }, [
    propTables,
    extraTables,
    dataset,
    pageScopedPermissions,
    allowedL1Keys,
    departmentOptions,
    departmentScope,
    role,
    activeStartDate,
    activeEndDate,
    datasetDateBounds,
    locale,
    projectPhaseOptions,
    getDepartmentLabel,
    formatMonth,
    getCategoryLabel,
    t.directions,
    t.risks,
    effectiveAuthzReady,
    wb.isAuthenticated,
    detailScope,
    canDrilldown,
    allowedDetailDeptKeys,
    allowPeriodExpenseDetail,
  ]);

  const allowedTableIdsKey = useMemo(
    () =>
      tables
        .map((tbl) => tbl.id)
        .sort()
        .join('\u0000'),
    [tables],
  );
  const allowedTableIds = useMemo(
    () => new Set(allowedTableIdsKey ? allowedTableIdsKey.split('\u0000') : []),
    [allowedTableIdsKey],
  );

  const [allCustomViews, setAllCustomViews] = useState<PivotCustomView[]>(() =>
    isDbBacked ? [] : loadAllUserPivotViews(userKey),
  );
  const [customViewsHydrated, setCustomViewsHydrated] = useState<boolean>(() => !isDbBacked);
  const userCustomViews = useMemo(
    () => allCustomViews.filter((view) => allowedTableIds.has(view.tableId)),
    [allCustomViews, allowedTableIds],
  );

  useEffect(() => {
    reorderSeqRef.current += 1;
    mutationSeqRef.current += 1;
    reorderRollbackBaseRef.current = null;
    if (!isDbBacked) {
      setAllCustomViews(loadAllUserPivotViews(userKey));
      setCustomViewsHydrated(true);
      return;
    }
    setCustomViewsHydrated(false);

    let cancelled = false;
    const syncStartMutationSeq = mutationSeqRef.current;
    const syncRemoteViews = async () => {
      try {
        const remoteRes = await listSavedViews({
          apiBaseUrl: savedViewsApiBaseUrl,
          fetchImpl: savedViewsFetchImpl,
        });
        if (cancelled || !remoteRes.ok || mutationSeqRef.current !== syncStartMutationSeq) {
          return;
        }

        const remotePivotRecords = remoteRes.data.filter((record) =>
          isPivotSavedViewScope(record.scope),
        );
        const legacyViews = loadAllUserPivotViews(userKey);

        let authoritativeRecords: readonly (typeof remotePivotRecords)[number][] =
          remotePivotRecords;
        if (legacyViews.length > 0) {
          const migrated = await migrateLegacySavedViews({
            legacyItems: legacyViews.map((view) => ({
              id: view.id,
              ...pivotCustomViewToSavedViewPayload(view),
            })),
            existingRemoteViews: remotePivotRecords,
            clearLegacy: () => clearUserPivotViews(userKey),
            apiBaseUrl: savedViewsApiBaseUrl,
            fetchImpl: savedViewsFetchImpl,
          });
          if (cancelled || mutationSeqRef.current !== syncStartMutationSeq) {
            return;
          }
          authoritativeRecords = migrated.views;
        }

        const parsedViews: PivotCustomView[] = [];
        for (const record of authoritativeRecords) {
          const parsed = savedViewRecordToPivotCustomView(record);
          if (parsed) {
            parsedViews.push(parsed);
          }
        }
        setAllCustomViews(parsedViews);
      } finally {
        if (!cancelled && mutationSeqRef.current === syncStartMutationSeq) {
          setCustomViewsHydrated(true);
        }
      }
    };

    void syncRemoteViews();
    return () => {
      cancelled = true;
    };
  }, [isDbBacked, userKey, savedViewsApiBaseUrl, savedViewsFetchImpl]);

  const builtInExclusionContext = useMemo(
    () => ({
      inflowLabel: t.directions.inflow,
      outflowLabel: t.directions.outflow,
      inTransitLabel: t.directions.in_transit,
    }),
    [t.directions.in_transit, t.directions.inflow, t.directions.outflow],
  );

  const resolveBuiltInConditions = useCallback(
    (preset: PivotBuiltInView): ActiveFilterCondition[] => {
      const exclusions: PivotExclusions = preset.getExclusions
        ? preset.getExclusions(builtInExclusionContext)
        : {};
      return mergePivotFilterConditions(preset.conditions, exclusionsToFilterConditions(exclusions));
    },
    [builtInExclusionContext],
  );

  const urlParams = useMemo(() => new URLSearchParams(locationSearch), [locationSearch]);
  const urlTableParam = urlParams.get('table')?.trim() || undefined;
  const urlViewParam = urlParams.get('view')?.trim() || undefined;
  const effectiveInitialViewId = urlViewParam ?? initialViewId;

  const defaultTableId = useMemo(() => {
    if (urlTableParam && tables.some((tbl) => tbl.id === urlTableParam)) {
      return urlTableParam;
    }
    if (initialTableId && tables.some((tbl) => tbl.id === initialTableId)) {
      return initialTableId;
    }
    return tables[0]?.id ?? '';
  }, [initialTableId, tables, urlTableParam]);

  const [initialState] = useState(() => {
    const initParams = new URLSearchParams(locationSearch);
    const rawLayoutParam = initParams.get('layout');
    const rawFiltersParam = initParams.get('filters');
    const resolveOverrides = (
      tableId: string,
      baseLayout: PivotLayout,
      baseConds: ActiveFilterCondition[],
    ) => {
      const tbl = tables.find((tItem) => tItem.id === tableId);
      const schemaFields = tbl?.schema.length
        ? new Set(tbl.schema.map((col) => col.id))
        : undefined;
      const layoutOverride = decodePivotLayoutParam(rawLayoutParam, schemaFields);
      let condsOverride: ActiveFilterCondition[] | null = null;
      if (rawFiltersParam) {
        const decoded = decodeFilterConditionsParam(rawFiltersParam);
        condsOverride = wb.effectivePermissionsReady
          ? pruneFilterConditionsByPermissions(decoded, {
              route: 'pivot',
              effectivePermissions,
              allowedL1Keys,
              supportedFields: schemaFields,
              visiblePersonKeys: wb.visibleEntityFilterSets?.visiblePersonKeys,
              visibleProjectContracts: wb.visibleEntityFilterSets?.visibleProjectContracts,
              visibleProjectNames: wb.visibleEntityFilterSets?.visibleProjectNames,
              visibleClientKeys: wb.visibleEntityFilterSets?.visibleClientKeys,
              visibleDepartmentKeys: wb.visibleEntityFilterSets?.visibleDepartmentKeys,
              allowPeriodExpenseDetail,
            }).conditions
          : decoded;
      }
      return {
        layout: layoutOverride ?? baseLayout,
        conditions: condsOverride ? cloneFilterConditions(condsOverride) : cloneFilterConditions(baseConds),
      };
    };

    if (effectiveInitialViewId) {
      const builtInMatch = PIVOT_BUILTIN_VIEWS.find(
        (preset) => preset.id === effectiveInitialViewId && allowedTableIds.has(preset.tableId),
      );
      if (builtInMatch) {
        const nextLayout = normalizeLayoutForUnifiedFilters(builtInMatch.layout);
        const nextConditions = resolveBuiltInConditions(builtInMatch);
        const applied = resolveOverrides(builtInMatch.tableId, nextLayout, nextConditions);
        return {
          tableId: builtInMatch.tableId,
          activeViewId: builtInMatch.id as string | null,
          layout: applied.layout,
          baseLayout: clonePivotLayout(nextLayout),
          conditions: applied.conditions,
          baseConditions: nextConditions,
          appliedInitialView: true,
        };
      }
      const customMatch = userCustomViews.find(
        (view) => view.id === effectiveInitialViewId && allowedTableIds.has(view.tableId),
      );
      if (customMatch) {
        const nextLayout = normalizeLayoutForUnifiedFilters(customMatch.layout);
        const nextConditions = mergePivotFilterConditions(
          customMatch.conditions,
          exclusionsToFilterConditions(customMatch.exclusions),
        );
        const applied = resolveOverrides(customMatch.tableId, nextLayout, nextConditions);
        return {
          tableId: customMatch.tableId,
          activeViewId: customMatch.id as string | null,
          layout: applied.layout,
          baseLayout: clonePivotLayout(nextLayout),
          conditions: applied.conditions,
          baseConditions: nextConditions,
          appliedInitialView: true,
        };
      }
    }

    const firstBuiltIn = defaultTableId ? (getBuiltInViewsForTable(defaultTableId)[0] ?? null) : null;
    if (firstBuiltIn) {
      const nextLayout = normalizeLayoutForUnifiedFilters(firstBuiltIn.layout);
      const nextConditions = resolveBuiltInConditions(firstBuiltIn);
      const applied = resolveOverrides(defaultTableId, nextLayout, nextConditions);
      return {
        tableId: defaultTableId,
        activeViewId: firstBuiltIn.id as string | null,
        layout: applied.layout,
        baseLayout: clonePivotLayout(nextLayout),
        conditions: applied.conditions,
        baseConditions: nextConditions,
        appliedInitialView: !effectiveInitialViewId,
      };
    }

    const emptyApplied = resolveOverrides(
      defaultTableId,
      clonePivotLayout(EMPTY_PIVOT_LAYOUT),
      [],
    );
    return {
      tableId: defaultTableId,
      activeViewId: null as string | null,
      layout: emptyApplied.layout,
      baseLayout: clonePivotLayout(EMPTY_PIVOT_LAYOUT),
      conditions: emptyApplied.conditions,
      baseConditions: [] as ActiveFilterCondition[],
      appliedInitialView: !effectiveInitialViewId,
    };
  });

  const [selectedTableId, setSelectedTableId] = useState<string>(() => initialState.tableId);
  const activeTable = useMemo(
    () => tables.find((tbl) => tbl.id === selectedTableId) ?? tables[0] ?? null,
    [selectedTableId, tables],
  );
  const effectiveTableId = activeTable?.id ?? '';

  const [activeViewId, setActiveViewId] = useState<string | null>(() => initialState.activeViewId);
  const [currentLayout, setCurrentLayout] = useState<PivotLayout>(() => initialState.layout);
  const [activeBaseLayout, setActiveBaseLayout] = useState<PivotLayout>(() => initialState.baseLayout);
  const [filterConditions, setFilterConditions] = useState<ActiveFilterCondition[]>(
    () => initialState.conditions,
  );
  const [activeBaseConditions, setActiveBaseConditions] = useState<ActiveFilterCondition[]>(
    () => initialState.baseConditions,
  );
  const [autoOpenFilterField, setAutoOpenFilterField] = useState<string | null>(null);
  const [canvasEpoch, setCanvasEpoch] = useState(0);
  const [hasSwitchedPanel, setHasSwitchedPanel] = useState(false);
  const initialViewAppliedRef = useRef<boolean>(initialState.appliedInitialView);
  const autoInitializedTableRef = useRef<boolean>(Boolean(initialState.tableId));

  const builtInViews = useMemo(
    () => getBuiltInViewsForTable(effectiveTableId),
    [effectiveTableId],
  );
  const activeBuiltInView = useMemo(
    () => (activeViewId ? builtInViews.find((v) => v.id === activeViewId) ?? null : null),
    [activeViewId, builtInViews],
  );
  const tableCustomViews = useMemo(
    () => userCustomViews.filter((v) => v.tableId === effectiveTableId),
    [effectiveTableId, userCustomViews],
  );
  const activeCustomView = useMemo(
    () => (activeViewId ? tableCustomViews.find((v) => v.id === activeViewId) ?? null : null),
    [activeViewId, tableCustomViews],
  );

  // Immediately prune unauthorized ?table= from URL if tables list excludes it
  useEffect(() => {
    if (tables.length === 0) return;
    if (urlTableParam && !allowedTableIds.has(urlTableParam)) {
      setSelectedTableId(defaultTableId);
      setActiveViewId(null);
      setFilterConditions([]);
      setRouteQueryParams(
        { table: null, view: null, filters: null, layout: null },
        { route: 'pivot' },
      );
    }
  }, [allowedTableIds, defaultTableId, setRouteQueryParams, tables.length, urlTableParam]);

  // Apply initial or URL-specified view & filters (and re-hydrate on popstate/favorite open)
  const lastAppliedPivotSearchRef = useRef<string | null>(null);
  useEffect(() => {
    if (!effectiveInitialViewId || initialViewAppliedRef.current) return;
    const builtInMatch = PIVOT_BUILTIN_VIEWS.find(
      (preset) => preset.id === effectiveInitialViewId && allowedTableIds.has(preset.tableId),
    );
    if (builtInMatch) {
      initialViewAppliedRef.current = true;
      autoInitializedTableRef.current = true;
      const nextLayout = normalizeLayoutForUnifiedFilters(builtInMatch.layout);
      const nextConditions = resolveBuiltInConditions(builtInMatch);
      setSelectedTableId(builtInMatch.tableId);
      setActiveViewId(builtInMatch.id);
      const urlParamsNow = new URLSearchParams(locationSearch);
      const tbl = tables.find((tItem) => tItem.id === builtInMatch.tableId);
      const schemaFields = tbl?.schema.length
        ? new Set(tbl.schema.map((col) => col.id))
        : undefined;
      const urlLayoutOverride = decodePivotLayoutParam(urlParamsNow.get('layout'), schemaFields);
      setCurrentLayout(urlLayoutOverride ?? nextLayout);
      setActiveBaseLayout(clonePivotLayout(nextLayout));
      const urlFiltersRaw = urlParamsNow.get('filters');
      if (urlFiltersRaw) {
        const decoded = decodeFilterConditionsParam(urlFiltersRaw);
        const pruned = wb.effectivePermissionsReady
          ? pruneFilterConditionsByPermissions(decoded, {
              route: 'pivot',
              effectivePermissions,
              allowedL1Keys,
              supportedFields: schemaFields,
              visiblePersonKeys: wb.visibleEntityFilterSets?.visiblePersonKeys,
              visibleProjectContracts: wb.visibleEntityFilterSets?.visibleProjectContracts,
              visibleProjectNames: wb.visibleEntityFilterSets?.visibleProjectNames,
              visibleClientKeys: wb.visibleEntityFilterSets?.visibleClientKeys,
              visibleDepartmentKeys: wb.visibleEntityFilterSets?.visibleDepartmentKeys,
              allowPeriodExpenseDetail,
            }).conditions
          : decoded;
        setFilterConditions(cloneFilterConditions(pruned));
      } else {
        setFilterConditions(cloneFilterConditions(nextConditions));
      }
      setActiveBaseConditions(nextConditions);
      setAutoOpenFilterField(null);
      setCanvasEpoch((n) => n + 1);
      return;
    }
    const customMatch = userCustomViews.find(
      (view) => view.id === effectiveInitialViewId && allowedTableIds.has(view.tableId),
    );
    if (customMatch) {
      initialViewAppliedRef.current = true;
      autoInitializedTableRef.current = true;
      const nextLayout = normalizeLayoutForUnifiedFilters(customMatch.layout);
      const nextConditions = mergePivotFilterConditions(
        customMatch.conditions,
        exclusionsToFilterConditions(customMatch.exclusions),
      );
      setSelectedTableId(customMatch.tableId);
      setActiveViewId(customMatch.id);
      const urlParamsNow = new URLSearchParams(locationSearch);
      const tbl = tables.find((tItem) => tItem.id === customMatch.tableId);
      const schemaFields = tbl?.schema.length
        ? new Set(tbl.schema.map((col) => col.id))
        : undefined;
      const urlLayoutOverride = decodePivotLayoutParam(urlParamsNow.get('layout'), schemaFields);
      setCurrentLayout(urlLayoutOverride ?? nextLayout);
      setActiveBaseLayout(clonePivotLayout(nextLayout));
      const urlFiltersRaw = urlParamsNow.get('filters');
      if (urlFiltersRaw) {
        const decoded = decodeFilterConditionsParam(urlFiltersRaw);
        const pruned = wb.effectivePermissionsReady
          ? pruneFilterConditionsByPermissions(decoded, {
              route: 'pivot',
              effectivePermissions,
              allowedL1Keys,
              supportedFields: schemaFields,
              visiblePersonKeys: wb.visibleEntityFilterSets?.visiblePersonKeys,
              visibleProjectContracts: wb.visibleEntityFilterSets?.visibleProjectContracts,
              visibleProjectNames: wb.visibleEntityFilterSets?.visibleProjectNames,
              visibleClientKeys: wb.visibleEntityFilterSets?.visibleClientKeys,
              visibleDepartmentKeys: wb.visibleEntityFilterSets?.visibleDepartmentKeys,
              allowPeriodExpenseDetail,
            }).conditions
          : decoded;
        setFilterConditions(cloneFilterConditions(pruned));
      } else {
        setFilterConditions(cloneFilterConditions(nextConditions));
      }
      setActiveBaseConditions(nextConditions);
      setAutoOpenFilterField(null);
      setCanvasEpoch((n) => n + 1);
    }
  }, [
    allowPeriodExpenseDetail,
    allowedL1Keys,
    allowedTableIds,
    effectiveInitialViewId,
    effectivePermissions,
    locationSearch,
    resolveBuiltInConditions,
    tables,
    userCustomViews,
    wb.effectivePermissionsReady,
    wb.visibleEntityFilterSets,
  ]);

  // Re-prune active Pivot filter conditions once permissions / visible entity sets become ready
  useEffect(() => {
    if (!wb.effectivePermissionsReady) return;
    const schemaFields = activeTable?.schema.length
      ? new Set(activeTable.schema.map((col) => col.id))
      : undefined;
    setFilterConditions((prev) => {
      if (prev.length === 0) return prev;
      const res = pruneFilterConditionsByPermissions(prev, {
        route: 'pivot',
        effectivePermissions,
        allowedL1Keys,
        supportedFields: schemaFields,
        visiblePersonKeys: wb.visibleEntityFilterSets?.visiblePersonKeys,
        visibleProjectContracts: wb.visibleEntityFilterSets?.visibleProjectContracts,
        visibleProjectNames: wb.visibleEntityFilterSets?.visibleProjectNames,
        visibleClientKeys: wb.visibleEntityFilterSets?.visibleClientKeys,
        visibleDepartmentKeys: wb.visibleEntityFilterSets?.visibleDepartmentKeys,
        allowPeriodExpenseDetail,
      });
      return res.pruned ? cloneFilterConditions(res.conditions) : prev;
    });
  }, [
    activeTable,
    allowPeriodExpenseDetail,
    allowedL1Keys,
    effectivePermissions,
    wb.effectivePermissionsReady,
    wb.visibleEntityFilterSets,
  ]);

  // Re-hydrate PivotPage on external URL change (popstate / sidebar favorite click)
  useEffect(() => {
    const params = new URLSearchParams(locationSearch);
    const sig = JSON.stringify([
      params.get('table') ?? '',
      params.get('view') ?? '',
      params.get('filters') ?? '',
      params.get('layout') ?? '',
    ]);
    if (lastAppliedPivotSearchRef.current === null) {
      lastAppliedPivotSearchRef.current = sig;
      return;
    }
    if (sig === lastAppliedPivotSearchRef.current) return;
    lastAppliedPivotSearchRef.current = sig;

    const nextTable = params.get('table')?.trim();
    const resolvedTableId =
      nextTable && allowedTableIds.has(nextTable) ? nextTable : (tables[0]?.id ?? effectiveTableId);
    if (resolvedTableId) {
      setSelectedTableId(resolvedTableId);
    }
    const targetTbl = tables.find((tItem) => tItem.id === resolvedTableId);
    const schemaFields = targetTbl?.schema.length
      ? new Set(targetTbl.schema.map((col) => col.id))
      : undefined;
    const urlLayout = decodePivotLayoutParam(params.get('layout'), schemaFields);

    const nextView = params.get('view')?.trim() || null;
    let matchedViewConditions: ActiveFilterCondition[] | null = null;
    if (nextView) {
      const builtInMatch = PIVOT_BUILTIN_VIEWS.find(
        (preset) => preset.id === nextView && allowedTableIds.has(preset.tableId),
      );
      const customMatch = userCustomViews.find(
        (view) => view.id === nextView && allowedTableIds.has(view.tableId),
      );
      if (builtInMatch) {
        const nextLayout = normalizeLayoutForUnifiedFilters(builtInMatch.layout);
        const nextConditions = resolveBuiltInConditions(builtInMatch);
        matchedViewConditions = nextConditions;
        setSelectedTableId(builtInMatch.tableId);
        setActiveViewId(builtInMatch.id);
        setCurrentLayout(urlLayout ?? nextLayout);
        setActiveBaseLayout(clonePivotLayout(nextLayout));
        setActiveBaseConditions(nextConditions);
        setCanvasEpoch((n) => n + 1);
      } else if (customMatch) {
        const nextLayout = normalizeLayoutForUnifiedFilters(customMatch.layout);
        const nextConditions = mergePivotFilterConditions(
          customMatch.conditions,
          exclusionsToFilterConditions(customMatch.exclusions),
        );
        matchedViewConditions = nextConditions;
        setSelectedTableId(customMatch.tableId);
        setActiveViewId(customMatch.id);
        setCurrentLayout(urlLayout ?? nextLayout);
        setActiveBaseLayout(clonePivotLayout(nextLayout));
        setActiveBaseConditions(nextConditions);
        setCanvasEpoch((n) => n + 1);
      }
    } else {
      const defaultFirstBuiltIn = resolvedTableId
        ? (getBuiltInViewsForTable(resolvedTableId)[0] ?? null)
        : null;
      if (defaultFirstBuiltIn) {
        const nextLayout = normalizeLayoutForUnifiedFilters(defaultFirstBuiltIn.layout);
        const nextConditions = resolveBuiltInConditions(defaultFirstBuiltIn);
        matchedViewConditions = nextConditions;
        setActiveViewId(defaultFirstBuiltIn.id);
        setActiveBaseLayout(clonePivotLayout(nextLayout));
        setActiveBaseConditions(nextConditions);
        setCurrentLayout(urlLayout ?? nextLayout);
        setCanvasEpoch((n) => n + 1);
      } else {
        setActiveViewId(null);
        setActiveBaseLayout(clonePivotLayout(EMPTY_PIVOT_LAYOUT));
        setActiveBaseConditions([]);
        setCurrentLayout(urlLayout ?? clonePivotLayout(EMPTY_PIVOT_LAYOUT));
        setCanvasEpoch((n) => n + 1);
      }
    }

    const rawConds = decodeFilterConditionsParam(params.get('filters'));
    if (params.has('filters')) {
      const prunedConds = wb.effectivePermissionsReady
        ? pruneFilterConditionsByPermissions(rawConds, {
            route: 'pivot',
            effectivePermissions,
            allowedL1Keys,
            supportedFields: schemaFields,
            visiblePersonKeys: wb.visibleEntityFilterSets?.visiblePersonKeys,
            visibleProjectContracts: wb.visibleEntityFilterSets?.visibleProjectContracts,
            visibleProjectNames: wb.visibleEntityFilterSets?.visibleProjectNames,
            visibleClientKeys: wb.visibleEntityFilterSets?.visibleClientKeys,
            visibleDepartmentKeys: wb.visibleEntityFilterSets?.visibleDepartmentKeys,
            allowPeriodExpenseDetail,
          }).conditions
        : rawConds;
      setFilterConditions(cloneFilterConditions(prunedConds));
    } else if (matchedViewConditions) {
      const prunedViewConds = wb.effectivePermissionsReady
        ? pruneFilterConditionsByPermissions(matchedViewConditions, {
            route: 'pivot',
            effectivePermissions,
            allowedL1Keys,
            supportedFields: schemaFields,
            visiblePersonKeys: wb.visibleEntityFilterSets?.visiblePersonKeys,
            visibleProjectContracts: wb.visibleEntityFilterSets?.visibleProjectContracts,
            visibleProjectNames: wb.visibleEntityFilterSets?.visibleProjectNames,
            visibleClientKeys: wb.visibleEntityFilterSets?.visibleClientKeys,
            visibleDepartmentKeys: wb.visibleEntityFilterSets?.visibleDepartmentKeys,
            allowPeriodExpenseDetail,
          }).conditions
        : matchedViewConditions;
      setFilterConditions(cloneFilterConditions(prunedViewConds));
    } else {
      setFilterConditions([]);
    }
  }, [
    allowPeriodExpenseDetail,
    allowedL1Keys,
    allowedTableIds,
    effectivePermissions,
    effectiveTableId,
    locationSearch,
    resolveBuiltInConditions,
    tables,
    userCustomViews,
    wb.effectivePermissionsReady,
    wb.visibleEntityFilterSets,
  ]);

  // Sync PivotPage state -> URL via replaceState
  useEffect(() => {
    if (!effectiveTableId || propTables) return;
    if (wb.isAuthenticated && !wb.effectivePermissionsReady) return;
    if (isDbBacked && !customViewsHydrated && Boolean(urlViewParam)) return;
    const defaultFirstTable = tables[0]?.id ?? '';
    const isSelectedTableAuthorized = isTableIdAllowedByPermissions(
      effectiveTableId,
      effectivePermissions,
    );
    const defaultBuiltInId = builtInViews[0]?.id ?? null;
    const tableParam =
      !isSelectedTableAuthorized || effectiveTableId === defaultFirstTable
        ? null
        : effectiveTableId;
    const viewParam =
      !isSelectedTableAuthorized || !activeViewId || activeViewId === defaultBuiltInId
        ? null
        : activeViewId;
    const baseFiltersEncoded = encodeFilterConditionsParam(activeBaseConditions);
    const curFiltersEncoded = encodeFilterConditionsParam(filterConditions);
    const filtersParam = !isSelectedTableAuthorized
      ? null
      : activeViewId && curFiltersEncoded === baseFiltersEncoded
        ? null
        : curFiltersEncoded;
    const baseLayoutEncoded = encodePivotLayoutParam(activeBaseLayout);
    const curLayoutEncoded = encodePivotLayoutParam(currentLayout);
    const layoutParam = !isSelectedTableAuthorized
      ? null
      : activeViewId && curLayoutEncoded === baseLayoutEncoded
        ? null
        : curLayoutEncoded;
    const nextSig = JSON.stringify([
      tableParam ?? '',
      viewParam ?? '',
      filtersParam ?? '',
      layoutParam ?? '',
    ]);
    if (nextSig === lastAppliedPivotSearchRef.current) return;
    lastAppliedPivotSearchRef.current = nextSig;
    setRouteQueryParams(
      {
        table: tableParam,
        view: viewParam,
        filters: filtersParam,
        layout: layoutParam,
      },
      { route: 'pivot' },
    );
  }, [
    activeBaseConditions,
    activeBaseLayout,
    activeViewId,
    builtInViews,
    currentLayout,
    customViewsHydrated,
    effectivePermissions,
    effectiveTableId,
    filterConditions,
    isDbBacked,
    propTables,
    setRouteQueryParams,
    tables,
    urlViewParam,
    wb.effectivePermissionsReady,
    wb.isAuthenticated,
  ]);

  const prevUserKeyRef = useRef(userKey);
  useEffect(() => {
    if (prevUserKeyRef.current === userKey) return;
    prevUserKeyRef.current = userKey;
    if (activeViewId && !isBuiltInPivotViewId(activeViewId)) {
      setActiveViewId(null);
      setCurrentLayout(clonePivotLayout(EMPTY_PIVOT_LAYOUT));
      setActiveBaseLayout(clonePivotLayout(EMPTY_PIVOT_LAYOUT));
      setFilterConditions([]);
      setActiveBaseConditions([]);
      setAutoOpenFilterField(null);
      setCanvasEpoch((n) => n + 1);
    }
  }, [activeViewId, userKey]);

  const prevLocaleRef = useRef(locale);
  useEffect(() => {
    if (prevLocaleRef.current === locale) return;
    prevLocaleRef.current = locale;
    if (!activeBuiltInView?.getExclusions) return;
    const isUnmodifiedConditions =
      serializePivotConditions(filterConditions) ===
      serializePivotConditions(activeBaseConditions);
    const localized = resolveBuiltInConditions(activeBuiltInView);
    setActiveBaseConditions(localized);
    if (isUnmodifiedConditions) {
      setFilterConditions(cloneFilterConditions(localized));
    }
  }, [
    activeBaseConditions,
    activeBuiltInView,
    filterConditions,
    locale,
    resolveBuiltInConditions,
  ]);

  const isCanvasEmpty = useMemo(() => isPivotLayoutEmpty(currentLayout), [currentLayout]);

  const sanitizedActiveConditions = useMemo(
    () => sanitizeFilterConditions(filterConditions) ?? [],
    [filterConditions],
  );

  const isActiveViewDirty = useMemo(() => {
    if (!activeViewId) {
      return !isCanvasEmpty || sanitizedActiveConditions.length > 0;
    }
    return (
      serializePivotLayout(currentLayout) !== serializePivotLayout(activeBaseLayout) ||
      serializePivotConditions(filterConditions) !== serializePivotConditions(activeBaseConditions)
    );
  }, [
    activeBaseConditions,
    activeBaseLayout,
    activeViewId,
    currentLayout,
    filterConditions,
    isCanvasEmpty,
    sanitizedActiveConditions.length,
  ]);

  const isActiveCustomDirty = Boolean(activeCustomView) && isActiveViewDirty;

  const rawRows = activeTable?.rows ?? [];
  const tableSchema = activeTable?.schema ?? [];

  const filterFields = useMemo(
    () =>
      buildFilterFieldsFromSchema(tableSchema, rawRows, {
        locale,
        includeNumeric: true,
        resolveOptionAvatar: (col, rawValue) =>
          col.sensitive === 'name'
            ? {
                name: rawValue,
                src: resolveDirectoryUser({ name: rawValue })?.avatarUrl,
              }
            : undefined,
      }),
    [locale, rawRows, resolveDirectoryUser, tableSchema],
  );

  const filterFieldMap = useMemo(
    () => new Map(filterFields.map((field) => [field.id, field])),
    [filterFields],
  );
  const filterFieldIdSet = useMemo(
    () => new Set(filterFields.map((field) => field.id)),
    [filterFields],
  );
  const activeFilterFieldIdSet = useMemo(
    () => new Set(filterConditions.map((cond) => cond.field)),
    [filterConditions],
  );

  const filterEvalContext = useMemo(() => {
    const schemaCtx = buildFilterEvaluationContextFromSchema(tableSchema);
    const rawDeptId = wb.authUser?.departmentId?.trim() ?? '';
    const isRealDeptId =
      Boolean(rawDeptId) && rawDeptId !== 'dept_root' && rawDeptId !== 'dept_external';
    const viewerOrgNodeIds = resolveViewerOrgNodeIds(
      {
        nodeId: isRealDeptId ? rawDeptId : undefined,
        label: wb.authUser?.departmentName,
        ancestorIds: wb.authUser?.ancestorDeptIds,
      },
      schemaCtx.orgNodes ?? [],
    );
    return buildFilterEvaluationContextFromSchema(tableSchema, { viewerOrgNodeIds });
  }, [
    tableSchema,
    wb.authUser?.ancestorDeptIds,
    wb.authUser?.departmentId,
    wb.authUser?.departmentName,
  ]);

  const filteredRows = useMemo(
    () => filterRowsByConditions(rawRows, filterConditions, undefined, filterEvalContext),
    [filterConditions, filterEvalContext, rawRows],
  );

  const displayRows = useMemo(
    () =>
      maskTableRowsForDisplay(filteredRows, tableSchema, {
        maskName,
        maskProject,
        maskContract,
      }),
    [filteredRows, maskContract, maskName, maskProject, tableSchema],
  );

  const activeFields = useMemo(
    () =>
      derivePivotFieldsFromSchema(tableSchema, displayRows, {
        locale,
        formatCurrency,
      }),
    [displayRows, formatCurrency, locale, tableSchema],
  );

  const activeFieldIdSet = useMemo(
    () => new Set(activeFields.map((field) => field.id)),
    [activeFields],
  );

  const starterLayout = useMemo(() => {
    if (builtInViews[0]) {
      return normalizeLayoutForUnifiedFilters(builtInViews[0].layout);
    }
    return deriveStarterLayoutFromSchema(tableSchema, activeTable?.defaultValueField);
  }, [activeTable?.defaultValueField, builtInViews, tableSchema]);

  const resetToBlank = useCallback(() => {
    setActiveViewId(null);
    setCurrentLayout(clonePivotLayout(EMPTY_PIVOT_LAYOUT));
    setActiveBaseLayout(clonePivotLayout(EMPTY_PIVOT_LAYOUT));
    setFilterConditions([]);
    setActiveBaseConditions([]);
    setAutoOpenFilterField(null);
    setCanvasEpoch((n) => n + 1);
  }, []);

  const applyDefaultViewForTable = useCallback(
    (tableId: string) => {
      const firstBuiltIn = tableId ? (getBuiltInViewsForTable(tableId)[0] ?? null) : null;
      if (firstBuiltIn) {
        const nextLayout = normalizeLayoutForUnifiedFilters(firstBuiltIn.layout);
        const nextConditions = resolveBuiltInConditions(firstBuiltIn);
        setActiveViewId(firstBuiltIn.id);
        setCurrentLayout(nextLayout);
        setActiveBaseLayout(clonePivotLayout(nextLayout));
        setFilterConditions(cloneFilterConditions(nextConditions));
        setActiveBaseConditions(nextConditions);
        setAutoOpenFilterField(null);
        setCanvasEpoch((n) => n + 1);
        return;
      }
      resetToBlank();
    },
    [resetToBlank, resolveBuiltInConditions],
  );

  useEffect(() => {
    if (!effectiveTableId || autoInitializedTableRef.current) return;
    if (initialViewId && initialViewAppliedRef.current) {
      autoInitializedTableRef.current = true;
      return;
    }
    autoInitializedTableRef.current = true;
    if (activeViewId !== null || !isPivotLayoutEmpty(currentLayout)) return;
    applyDefaultViewForTable(effectiveTableId);
  }, [activeViewId, applyDefaultViewForTable, currentLayout, effectiveTableId, initialViewId]);

  const handleSelectTable = (nextTableId: string) => {
    initialViewAppliedRef.current = true;
    autoInitializedTableRef.current = true;
    if (nextTableId !== effectiveTableId) {
      setHasSwitchedPanel(true);
    }
    setSelectedTableId(nextTableId);
    applyDefaultViewForTable(nextTableId);
  };

  const handleSelectBuiltInView = (preset: PivotBuiltInView) => {
    setHasSwitchedPanel(true);
    const nextLayout = normalizeLayoutForUnifiedFilters(preset.layout);
    const nextConditions = resolveBuiltInConditions(preset);
    setActiveViewId(preset.id);
    setCurrentLayout(nextLayout);
    setActiveBaseLayout(clonePivotLayout(nextLayout));
    setFilterConditions(cloneFilterConditions(nextConditions));
    setActiveBaseConditions(nextConditions);
    setAutoOpenFilterField(null);
    setCanvasEpoch((n) => n + 1);
  };

  const handleSelectCustomView = (view: PivotCustomView) => {
    setHasSwitchedPanel(true);
    const nextLayout = normalizeLayoutForUnifiedFilters(view.layout);
    const nextConditions = mergePivotFilterConditions(
      view.conditions,
      exclusionsToFilterConditions(view.exclusions),
    );
    setActiveViewId(view.id);
    setCurrentLayout(nextLayout);
    setActiveBaseLayout(clonePivotLayout(nextLayout));
    setFilterConditions(cloneFilterConditions(nextConditions));
    setActiveBaseConditions(nextConditions);
    setAutoOpenFilterField(null);
    setCanvasEpoch((n) => n + 1);
  };

  const handleResetView = () => {
    if (activeBuiltInView) {
      handleSelectBuiltInView(activeBuiltInView);
      return;
    }
    if (activeCustomView) {
      handleSelectCustomView(activeCustomView);
      return;
    }
    resetToBlank();
  };

  const handleSaveViewByName = (rawName: string) => {
    const trimmed = rawName.trim();
    if (!trimmed || isCanvasEmpty || !effectiveTableId) return;

    const cleanLayout = normalizeLayoutForUnifiedFilters(currentLayout);
    const cleanConditions = cloneFilterConditions(filterConditions);
    const existingMatch = tableCustomViews.find(
      (view) => view.name.trim().toLowerCase() === trimmed.toLowerCase(),
    );

    if (!isDbBacked) {
      const saved = existingMatch
        ? updateUserPivotView(
            userKey,
            existingMatch.id,
            {
              name: trimmed,
              layout: cleanLayout,
              exclusions: {},
              conditions: cleanConditions,
            },
            undefined,
            allowedTableIds,
          )
        : createUserPivotView(
            userKey,
            {
              tableId: effectiveTableId,
              name: trimmed,
              layout: cleanLayout,
              ...(cleanConditions.length > 0 ? { conditions: cleanConditions } : {}),
            },
            undefined,
            allowedTableIds,
          );
      if (!saved) return;
      setAllCustomViews(loadAllUserPivotViews(userKey));
      setActiveViewId(saved.id);
      setCurrentLayout(normalizeLayoutForUnifiedFilters(saved.layout));
      setActiveBaseLayout(normalizeLayoutForUnifiedFilters(saved.layout));
      setFilterConditions(cloneFilterConditions(saved.conditions));
      setActiveBaseConditions(cloneFilterConditions(saved.conditions));
      return;
    }

    const now = new Date().toISOString();
    const existingIds = new Set(allCustomViews.map((v) => v.id));
    const optimisticView: PivotCustomView = existingMatch
      ? {
          ...existingMatch,
          name: trimmed,
          tableId: effectiveTableId,
          layout: cleanLayout,
          ...(cleanConditions.length > 0 ? { conditions: cleanConditions } : {}),
          exclusions: undefined,
          updatedAt: now,
          builtIn: false,
        }
      : {
          id: generateCustomPivotViewId(existingIds),
          name: trimmed,
          tableId: effectiveTableId,
          layout: cleanLayout,
          ...(cleanConditions.length > 0 ? { conditions: cleanConditions } : {}),
          createdAt: now,
          updatedAt: now,
          builtIn: false,
        };

    const opSeq = ++mutationSeqRef.current;
    const opUserKey = userKey;
    const opDbBacked = isDbBacked;
    const prevViews = allCustomViews;
    const prevActiveViewId = activeViewId;
    const prevBaseLayout = activeBaseLayout;
    const prevBaseConditions = activeBaseConditions;

    const nextViews = existingMatch
      ? allCustomViews.map((v) => (v.id === existingMatch.id ? optimisticView : v))
      : [...allCustomViews, optimisticView];
    setAllCustomViews(nextViews);
    setActiveViewId(optimisticView.id);
    setCurrentLayout(cleanLayout);
    setActiveBaseLayout(clonePivotLayout(cleanLayout));
    setFilterConditions(cloneFilterConditions(cleanConditions));
    setActiveBaseConditions(cloneFilterConditions(cleanConditions));

    void upsertSavedView(
      optimisticView.id,
      pivotCustomViewToSavedViewPayload(optimisticView),
      {
        apiBaseUrl: savedViewsApiBaseUrl,
        fetchImpl: savedViewsFetchImpl,
      },
    ).then((res) => {
      if (
        !mountedRef.current ||
        sessionScopeRef.current.userKey !== opUserKey ||
        sessionScopeRef.current.isDbBacked !== opDbBacked
      ) {
        return;
      }
      if (!res.ok) {
        if (mutationSeqRef.current === opSeq) {
          setAllCustomViews(prevViews);
          setActiveViewId(prevActiveViewId);
          setActiveBaseLayout(prevBaseLayout);
          setActiveBaseConditions(prevBaseConditions);
        } else if (existingMatch) {
          setAllCustomViews((current) =>
            current.map((v) => (v.id === existingMatch.id ? existingMatch : v)),
          );
        } else {
          setAllCustomViews((current) => current.filter((v) => v.id !== optimisticView.id));
        }
        return;
      }
      const persisted = savedViewRecordToPivotCustomView(res.data);
      if (persisted) {
        setAllCustomViews((current) =>
          current.map((v) => (v.id === persisted.id ? persisted : v)),
        );
      }
    });
  };

  const handleDeleteCustomView = (viewId: string) => {
    if (isBuiltInPivotViewId(viewId)) return;

    if (!isDbBacked) {
      deleteUserPivotView(userKey, viewId, undefined, allowedTableIds);
      setAllCustomViews(loadAllUserPivotViews(userKey));
      if (activeViewId === viewId) {
        resetToBlank();
      }
      return;
    }

    const opSeq = ++mutationSeqRef.current;
    const opUserKey = userKey;
    const opDbBacked = isDbBacked;
    const deletedView = allCustomViews.find((view) => view.id === viewId) ?? null;
    const deletedIndex = allCustomViews.findIndex((view) => view.id === viewId);
    const prevViews = allCustomViews;
    const prevActiveViewId = activeViewId;
    const prevLayout = currentLayout;
    const prevBaseLayout = activeBaseLayout;
    const prevConditions = filterConditions;
    const prevBaseConditions = activeBaseConditions;

    setAllCustomViews((current) => current.filter((view) => view.id !== viewId));
    if (activeViewId === viewId) {
      resetToBlank();
    }

    void deleteSavedView(viewId, {
      apiBaseUrl: savedViewsApiBaseUrl,
      fetchImpl: savedViewsFetchImpl,
    }).then((res) => {
      if (
        !mountedRef.current ||
        sessionScopeRef.current.userKey !== opUserKey ||
        sessionScopeRef.current.isDbBacked !== opDbBacked
      ) {
        return;
      }
      if (!res.ok && res.status !== 404) {
        if (mutationSeqRef.current === opSeq) {
          setAllCustomViews(prevViews);
          setActiveViewId(prevActiveViewId);
          setCurrentLayout(prevLayout);
          setActiveBaseLayout(prevBaseLayout);
          setFilterConditions(prevConditions);
          setActiveBaseConditions(prevBaseConditions);
          setCanvasEpoch((n) => n + 1);
        } else if (deletedView) {
          setAllCustomViews((current) => {
            if (current.some((v) => v.id === deletedView.id)) return current;
            const next = [...current];
            const insertAt = deletedIndex >= 0 && deletedIndex <= next.length ? deletedIndex : next.length;
            next.splice(insertAt, 0, deletedView);
            return next;
          });
        }
      }
    });
  };

  const handleReorderCustomViews = (orderedIds: readonly string[]) => {
    if (!effectiveTableId || orderedIds.length === 0) return;

    if (!isDbBacked) {
      reorderUserPivotViews(userKey, effectiveTableId, orderedIds);
      setAllCustomViews(loadAllUserPivotViews(userKey));
      return;
    }

    if (reorderRollbackBaseRef.current === null) {
      reorderRollbackBaseRef.current = allCustomViews;
    }
    mutationSeqRef.current += 1;
    const seq = ++reorderSeqRef.current;
    const opUserKey = userKey;
    const opDbBacked = isDbBacked;
    const targetTableId = effectiveTableId;
    setAllCustomViews((current) =>
      reorderPivotCustomViewsInList(current, targetTableId, orderedIds),
    );

    void reorderSavedViews(getPivotSavedViewScope(targetTableId), orderedIds, {
      apiBaseUrl: savedViewsApiBaseUrl,
      fetchImpl: savedViewsFetchImpl,
    }).then((res) => {
      if (
        !mountedRef.current ||
        sessionScopeRef.current.userKey !== opUserKey ||
        sessionScopeRef.current.isDbBacked !== opDbBacked ||
        seq !== reorderSeqRef.current
      ) {
        return;
      }
      const baseline = reorderRollbackBaseRef.current;
      reorderRollbackBaseRef.current = null;
      if (!res.ok) {
        if (baseline) {
          setAllCustomViews(baseline);
        }
        return;
      }
      const serverIds = res.data.map((record) => record.id);
      setAllCustomViews((current) =>
        reorderPivotCustomViewsInList(current, targetTableId, serverIds),
      );
    });
  };

  const handleStarterLayout = () => {
    if (builtInViews[0]) {
      handleSelectBuiltInView(builtInViews[0]);
      return;
    }
    const nextLayout = normalizeLayoutForUnifiedFilters(starterLayout);
    setActiveViewId(null);
    setCurrentLayout(nextLayout);
    setActiveBaseLayout(clonePivotLayout(EMPTY_PIVOT_LAYOUT));
    setCanvasEpoch((n) => n + 1);
  };

  const handleLayoutChange = (nextLayout: PivotLayout) => {
    if (hasUnknownLayoutField(nextLayout, activeFieldIdSet)) {
      if (activeCustomView) {
        handleSelectCustomView(activeCustomView);
      } else if (activeBuiltInView) {
        handleSelectBuiltInView(activeBuiltInView);
      } else {
        handleStarterLayout();
      }
      return;
    }
    const normalized = normalizeLayoutForUnifiedFilters(nextLayout);
    setCurrentLayout(normalized);
    if (isPivotLayoutEmpty(normalized)) {
      setActiveViewId(null);
      setActiveBaseLayout(clonePivotLayout(EMPTY_PIVOT_LAYOUT));
      setActiveBaseConditions([]);
    }
  };

  const handleDropFieldToFilter = useCallback(
    (field: PivotField) => {
      const fieldDef = filterFieldMap.get(field.id);
      if (!fieldDef) return;
      setFilterConditions((prev) => {
        if (prev.some((c) => c.field === field.id)) {
          return prev;
        }
        const defaultOp: ActiveFilterCondition['operator'] =
          fieldDef.kind === 'org_hierarchy'
            ? 'org_self_and_descendants'
            : fieldDef.kind === 'number' || fieldDef.kind === 'date'
              ? 'gte'
              : 'in';
        return [...prev, { field: field.id, operator: defaultOp, values: [] }];
      });
      setAutoOpenFilterField(field.id);
    },
    [filterFieldMap],
  );

  const handleConsumeAutoOpen = useCallback(() => {
    setAutoOpenFilterField(null);
  }, []);

  const builtInViewNames = useMemo(
    () => builtInViews.flatMap((preset) => [preset.labelZh, preset.labelEn]),
    [builtInViews],
  );
  const existingCustomViewNames = useMemo(
    () => tableCustomViews.map((view) => view.name),
    [tableCustomViews],
  );

  const builderTitle = activeTable ? getTableTitle(activeTable, isZh) : '';
  const exportFileName = `${effectiveTableId || 'pivot'}-${activeViewId ?? 'custom'}.csv`;
  const fallbackTable = useMemo(() => {
    if (tables.length <= 1) return null;
    return (
      tables.find((tbl) => tbl.id !== effectiveTableId && tbl.rows.length > 0 && !tbl.accessDenied) ??
      tables.find((tbl) => tbl.id !== effectiveTableId) ??
      null
    );
  }, [effectiveTableId, tables]);

  const isScopeEmpty = !activeTable || Boolean(activeTable.accessDenied) || rawRows.length === 0;

  return (
    <div className={styles.page} data-testid="pivot-page" data-viewport-locked="true">
      {tables.length > 0 ? (
        <div className={styles.tableTabsRow} data-testid="pivot-table-row">
          <SegmentedControl
            label={t.pivotPage.tableSelectorLabel}
            testId="pivot-table-switcher"
            value={effectiveTableId}
            onValueChange={handleSelectTable}
            options={tables.map((table) => ({
              value: table.id,
              label: getTableLabel(table, isZh),
              testId: `pivot-table-${table.id}`,
            }))}
          />
          <div className={styles.tableTabsRight}>
            <GlobalDateRangePicker pageDefault="ytd" data-testid="global-date-range-picker" />
          </div>
        </div>
      ) : null}

      {tables.length > 0 ? (
        <SavedViewTabs
          className={styles.viewsRow}
          rowTestId="pivot-views-row"
          testIdPrefix="pivot-view"
          ariaLabel={t.pivotPage.viewsLabel}
          activeViewId={activeViewId}
          builtInViews={builtInViews.map((preset) => ({
            id: preset.id,
            label: isZh ? preset.labelZh : preset.labelEn,
          }))}
          customViews={tableCustomViews.map((view) => ({
            id: view.id,
            label: view.name,
            isDirty: activeViewId === view.id && isActiveCustomDirty,
          }))}
          onSelectBuiltIn={(presetId) => {
            const preset = builtInViews.find((p) => p.id === presetId);
            if (preset) handleSelectBuiltInView(preset);
          }}
          onSelectCustom={(viewId) => {
            const view = tableCustomViews.find((v) => v.id === viewId);
            if (view) handleSelectCustomView(view);
          }}
          onDeleteCustom={handleDeleteCustomView}
          onReorderCustom={handleReorderCustomViews}
          deleteLabel={(name) => txt(`删除视图 ${name}`, `Delete view ${name}`)}
          dragHandleLabel={(name) => txt(`拖拽排序 ${name}`, `Drag to reorder ${name}`)}
          actions={
            <SaveViewControls
              saveView={{
                isDirty: isActiveViewDirty,
                canSave: !isCanvasEmpty && Boolean(effectiveTableId),
                showSaveWhenClean: !isCanvasEmpty && !activeCustomView,
                onReset: handleResetView,
                onSave: handleSaveViewByName,
                activeCustomViewName: activeCustomView?.name,
                existingCustomNames: existingCustomViewNames,
                builtInNames: builtInViewNames,
                defaultName: txt('自定义透视视图', 'Custom Pivot View'),
              }}
            />
          }
        />
      ) : null}

      {isScopeEmpty ? (
        <div className={styles.emptySurface}>
          <EmptyState
            icon={<Table2 size={24} strokeWidth={1.75} />}
            title={txt('当前筛选范围暂无可透视数据', 'No records in current scope')}
            description={
              activeTable?.deniedReason ||
              txt(
                '请调整全局部门或日期筛选范围，或切换至其他数据表。',
                'Adjust the department or date filter, or switch to another data table.',
              )
            }
            action={
              fallbackTable ? (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => handleSelectTable(fallbackTable.id)}
                >
                  {txt(
                    `切换至${getTableLabel(fallbackTable, true)}`,
                    `Switch to ${getTableLabel(fallbackTable, false)}`,
                  )}
                </Button>
              ) : undefined
            }
          />
        </div>
      ) : (
        <PivotBuilder
          key={`${effectiveTableId}-${canvasEpoch}-${locale}-${privacyMask ? 'masked' : 'raw'}`}
          viewportLocked
          className={
            hasSwitchedPanel && !reducedMotion
              ? `${styles.builder} ${styles.panelFade}`
              : styles.builder
          }
          locale={locale}
          masked={privacyMask}
          records={displayRows}
          totalRecordCount={rawRows.length}
          hasActiveFilters={filterConditions.length > 0}
          onClearFilters={() => {
            setFilterConditions([]);
            setAutoOpenFilterField(null);
          }}
          fields={activeFields}
          defaultLayout={currentLayout}
          starterLayout={starterLayout}
          onStarterLayout={handleStarterLayout}
          title={builderTitle}
          description=""
          fileName={exportFileName}
          onLayoutChange={handleLayoutChange}
          acceptsFilterField={(field) => filterFieldIdSet.has(field.id)}
          onFilterFieldDrop={handleDropFieldToFilter}
          activeFilterFieldIds={activeFilterFieldIdSet}
          renderFilterLane={() => (
            <FilterConditionsBar
              fields={filterFields}
              conditions={filterConditions}
              onConditionsChange={setFilterConditions}
              includeDraftConditions
              autoOpenField={autoOpenFilterField}
              onAutoOpenConsumed={handleConsumeAutoOpen}
              emptyHint={txt(
                '拖入字段或点击「+ 筛选」添加条件',
                'Drag a field here or click + Filter',
              )}
            />
          )}
        />
      )}
    </div>
  );
}

export default PivotPage;
