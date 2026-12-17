import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Building2, Star } from 'lucide-react';
import {
  deleteSavedView,
  listSavedViews,
  migrateLegacySavedViews,
  reorderSavedViews,
  upsertSavedView,
} from '@local-bi/analytics-core';
import { Badge, type BadgeTone } from '@local-bi/ui-kit/arc/badge/badge.tsx';
import { Button } from '@local-bi/ui-kit/arc/button/button.tsx';
import { EmptyState } from '@local-bi/ui-kit/arc/empty-state/empty-state.tsx';
import { SavedViewTabs } from '@local-bi/ui-kit/arc/saved-view-tabs';
import { ScrollArea } from '@local-bi/ui-kit/arc/scroll-area';
import {
  SortableDataTable,
  type DataColumn,
  type SortState,
} from '@local-bi/ui-kit/arc/sortable-data-table/sortable-data-table.tsx';
import {
  evaluateFilterCondition,
  isOrgFilterOperator,
  resolveViewerOrgNodeIds,
  type FilterEvaluationContext,
} from '@local-bi/ui-kit/filters';
import type { OrgFieldGroupMeta } from '@local-bi/ui-kit/table-schema';
import {
  DisplayMenu,
  type DisplayColumnItem,
  type TableDensity,
} from '../components/workbench/DisplayMenu.tsx';
import {
  FilterBar,
  type ActiveFilterCondition,
  type FilterFieldDef,
} from '../components/workbench/FilterBar.tsx';
import {
  Money,
  PersonField,
  ProjectField,
} from '../components/workbench/SensitiveValue.tsx';
import {
  decodeFilterConditionsParam,
  encodeFilterConditionsParam,
  pruneFilterConditionsByPermissions,
  useWorkbench,
} from '../context/workbench-context.tsx';
import {
  buildClientsOrgTreeNodes,
  buildClientsTableRows,
  type ClientRiskStatus,
  type ClientTableRow,
} from '../data/clients-table-selector.ts';
import {
  CLIENTS_BUILTIN_VIEWS,
  CLIENTS_SAVED_VIEW_SCOPE,
  DEFAULT_CLIENTS_BUILTIN_VIEW_ID,
  DEFAULT_CLIENTS_COLUMN_ORDER,
  DEFAULT_CLIENTS_VISIBLE_COLUMNS,
  clearLocalClientsViews,
  clientsCustomViewToSavedViewPayload,
  cloneClientsViewConfig,
  createDefaultClientsViewConfig,
  generateCustomClientsViewId,
  isBuiltInClientsViewId,
  loadLocalClientsViews,
  normalizeClientsColumnOrder,
  normalizeClientsGroupBy,
  normalizeClientsSortKey,
  normalizeClientsVisibleColumns,
  resolveClientsViewUserKey,
  saveLocalClientsViews,
  savedViewRecordToClientsCustomView,
  type ClientsBuiltInView,
  type ClientsCustomView,
  type ClientsTableColId,
  type ClientsTableGroupByKey,
  type ClientsTableSortKey,
  type ClientsTableViewConfig,
} from '../data/clients-views-store.ts';
import { makeL2DepartmentKey } from '../data/selectors.ts';
import { useI18n } from '../i18n/context.tsx';
import {
  enforceRequiredDeptConditions,
  getAllowedL1KeysFromScope,
  isPageAllowed,
  projectEffectivePermissionsForPage,
} from '../lib/permissions-scope.ts';
import styles from './ClientsTablePage.module.css';

const r2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

const SUPPORTED_CLIENTS_FILTER_FIELDS = new Set([
  'department',
  'org',
  'subDept',
  'accountManager',
  'region',
  'riskStatus',
  'inTransitStatus',
]);

const RISK_SORT_RANK: Record<ClientRiskStatus, number> = {
  high: 3,
  watch: 2,
  healthy: 1,
};

function normalizeConditions(conds: readonly ActiveFilterCondition[] = []): string {
  return JSON.stringify(
    [...conds]
      .filter((c) => c.values.length > 0 || isOrgFilterOperator(c.operator))
      .map((c) => ({
        field: c.field,
        operator: c.operator,
        values: [...c.values].sort(),
      }))
      .sort((a, b) => a.field.localeCompare(b.field) || a.operator.localeCompare(b.operator)),
  );
}

function compareNullableNumbers(
  a: number | null,
  b: number | null,
  dir: 1 | -1,
): number {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return (a - b) * dir;
}

function getRiskLabel(status: ClientRiskStatus, isZh: boolean): string {
  if (status === 'high') return isZh ? '高风险' : 'High Risk';
  if (status === 'watch') return isZh ? '关注' : 'Watch';
  return isZh ? '正常' : 'Healthy';
}

function getRiskBadgeTone(status: ClientRiskStatus): BadgeTone {
  if (status === 'high') return 'danger';
  if (status === 'watch') return 'warning';
  return 'success';
}

export function ClientsTablePage() {
  const wb = useWorkbench();
  const {
    dataset,
    authUser,
    isAuthenticated,
    departmentOptions,
    effectivePermissions,
    openClientDetail,
    openDepartmentDetail,
    openPersonDetail,
    getDepartmentLabel,
    toggleFavoriteClient,
    isClientFavorited,
    visibleEntityFilterSets,
    locationSearch,
    setRouteQueryParams,
  } = wb;
  const { locale, t, privacyMask, maskName, maskProject, maskTooltip } = useI18n();
  const isZh = locale === 'zh';

  const pageScopedPermissions = useMemo(
    () => projectEffectivePermissionsForPage(effectivePermissions, 'clients'),
    [effectivePermissions],
  );

  const allowedL1Keys = useMemo(
    () => getAllowedL1KeysFromScope(departmentOptions, effectivePermissions, 'clients'),
    [departmentOptions, effectivePermissions],
  );

  const allRows = useMemo(
    () => buildClientsTableRows(dataset, pageScopedPermissions, getDepartmentLabel),
    [dataset, getDepartmentLabel, pageScopedPermissions],
  );

  const canOpenDepartmentDetail = useMemo(
    () => isPageAllowed('department-detail', effectivePermissions),
    [effectivePermissions],
  );
  const canOpenPersonDetail = useMemo(
    () => isPageAllowed('person-detail', effectivePermissions),
    [effectivePermissions],
  );

  const userKey = useMemo(
    () => resolveClientsViewUserKey(authUser, wb.currentUser),
    [authUser, wb.currentUser],
  );
  const savedViewsFetchImpl = wb.fetchProtected ?? wb.fetchImpl;
  const savedViewsApiBaseUrl = wb.fetchProtected ? undefined : wb.apiBaseUrl;
  const isDbBacked = Boolean(
    isAuthenticated && !authUser?.isGuest && authUser?.userId && savedViewsFetchImpl,
  );

  const [customViews, setCustomViews] = useState<ClientsCustomView[]>(() =>
    isDbBacked ? [] : loadLocalClientsViews(userKey),
  );
  const [customViewsHydrated, setCustomViewsHydrated] = useState<boolean>(() => !isDbBacked);
  const remoteModeRef = useRef<'db' | 'local'>(isDbBacked ? 'db' : 'local');

  const parseClientsQuery = useCallback(
    (searchStr: string) => {
      const params = new URLSearchParams(searchStr);
      const viewId = params.get('view')?.trim() || DEFAULT_CLIENTS_BUILTIN_VIEW_ID;
      const hasClearedQ = params.get('qClear') === '1';
      const q = hasClearedQ ? '' : (params.get('q') ?? '').trim();
      const group = normalizeClientsGroupBy(params.get('group'));
      const sortKey = normalizeClientsSortKey(params.get('sort'));
      const sortDir: 1 | -1 = params.get('dir') === '1' ? 1 : -1;
      const rawConds = decodeFilterConditionsParam(params.get('filters'));
      const prunedConds = pruneFilterConditionsByPermissions(rawConds, {
        route: 'clients',
        effectivePermissions,
        allowedL1Keys,
        supportedFields: SUPPORTED_CLIENTS_FILTER_FIELDS,
        visiblePersonKeys: visibleEntityFilterSets?.visiblePersonKeys,
        visibleDepartmentKeys: visibleEntityFilterSets?.visibleDepartmentKeys,
        enforceRequiredDept: true,
      }).conditions;
      return {
        viewId,
        hasExplicitView: params.has('view'),
        hasExplicitQ: params.has('q') || hasClearedQ,
        hasExplicitGroup: params.has('group'),
        hasExplicitSort: params.has('sort'),
        hasExplicitDir: params.has('dir'),
        hasExplicitFilters: params.has('filters'),
        search: q,
        groupBy: group,
        sort: { key: sortKey, dir: sortDir },
        conditions: prunedConds,
      };
    },
    [allowedL1Keys, effectivePermissions, visibleEntityFilterSets?.visibleDepartmentKeys, visibleEntityFilterSets?.visiblePersonKeys],
  );

  const buildQuerySig = (st: {
    activeViewId: string;
    search: string;
    groupBy: ClientsTableGroupByKey;
    sort: { key: ClientsTableSortKey; dir: 1 | -1 };
    conditions: ActiveFilterCondition[];
  }) =>
    JSON.stringify([
      st.activeViewId === DEFAULT_CLIENTS_BUILTIN_VIEW_ID ? '' : st.activeViewId,
      st.search.trim(),
      st.groupBy === 'none' ? '' : st.groupBy,
      st.sort.key === 'contractTotalCny' ? '' : st.sort.key,
      st.sort.dir === -1 ? '' : String(st.sort.dir),
      encodeFilterConditionsParam(st.conditions) ?? '',
    ]);

  const initialQuery = parseClientsQuery(locationSearch);
  const initialBuiltIn = CLIENTS_BUILTIN_VIEWS.find((v) => v.id === initialQuery.viewId);
  const initialSeedConfig = initialBuiltIn
    ? cloneClientsViewConfig(initialBuiltIn.config)
    : createDefaultClientsViewConfig();

  const [activeViewId, setActiveViewId] = useState<string>(initialQuery.viewId);
  const [search, setSearch] = useState<string>(
    initialQuery.hasExplicitQ ? initialQuery.search : initialSeedConfig.search,
  );
  const [conditions, setConditions] = useState<ActiveFilterCondition[]>(() =>
    enforceRequiredDeptConditions(
      initialQuery.hasExplicitFilters ? initialQuery.conditions : initialSeedConfig.conditions,
      allowedL1Keys,
      effectivePermissions,
      'clients',
    ),
  );
  const [groupBy, setGroupBy] = useState<ClientsTableGroupByKey>(
    initialQuery.hasExplicitGroup ? initialQuery.groupBy : initialSeedConfig.groupBy,
  );
  const [sort, setSort] = useState<{ key: ClientsTableSortKey; dir: 1 | -1 }>({
    key: initialQuery.hasExplicitSort ? initialQuery.sort.key : initialSeedConfig.sortKey,
    dir: initialQuery.hasExplicitDir ? initialQuery.sort.dir : initialSeedConfig.sortDir,
  });
  const [columnOrder, setColumnOrder] = useState<ClientsTableColId[]>(
    initialSeedConfig.columnOrder,
  );
  const [visibleColumns, setVisibleColumns] = useState<Record<ClientsTableColId, boolean>>(
    initialSeedConfig.visibleColumns,
  );
  const [density, setDensity] = useState<TableDensity>(initialSeedConfig.density);
  const [showGridlines, setShowGridlines] = useState<boolean>(initialSeedConfig.showGridlines);
  const [sortSyncEpoch, setSortSyncEpoch] = useState<number>(0);

  const activeViewIdRef = useRef<string>(activeViewId);
  activeViewIdRef.current = activeViewId;
  const searchRef = useRef<string>(search);
  searchRef.current = search;

  const lastUrlSigRef = useRef<string>(
    buildQuerySig({
      activeViewId,
      search,
      groupBy,
      sort,
      conditions,
    }),
  );

  // Hydrate DB-backed saved views via /api/saved-views?scope=clients (CBI-88)
  useEffect(() => {
    let cancelled = false;
    if (!isDbBacked) {
      remoteModeRef.current = 'local';
      setCustomViews(loadLocalClientsViews(userKey));
      setCustomViewsHydrated(true);
      return;
    }

    setCustomViewsHydrated(false);
    const hydrate = async () => {
      try {
        const res = await listSavedViews({
          scope: CLIENTS_SAVED_VIEW_SCOPE,
          apiBaseUrl: savedViewsApiBaseUrl,
          fetchImpl: savedViewsFetchImpl,
        });
        if (cancelled) return;
        if (!res.ok) {
          remoteModeRef.current = 'local';
          setCustomViews(loadLocalClientsViews(userKey));
          setCustomViewsHydrated(true);
          return;
        }
        remoteModeRef.current = 'db';
        let records = res.data;
        const legacyLocal = loadLocalClientsViews(userKey);
        if (legacyLocal.length > 0) {
          const existingIds = new Set(records.map((r) => r.id));
          const toMigrate = legacyLocal.filter((v) => !existingIds.has(v.id));
          if (toMigrate.length > 0) {
            const migrated = await migrateLegacySavedViews({
              legacyItems: toMigrate.map((v) => ({
                id: v.id,
                ...clientsCustomViewToSavedViewPayload(v),
              })),
              existingRemoteViews: records,
              clearLegacy: () => clearLocalClientsViews(userKey),
              apiBaseUrl: savedViewsApiBaseUrl,
              fetchImpl: savedViewsFetchImpl,
            });
            if (cancelled) return;
            records = migrated.views;
          } else {
            clearLocalClientsViews(userKey);
          }
        }
        const parsed: ClientsCustomView[] = [];
        for (const rec of records) {
          const item = savedViewRecordToClientsCustomView(rec);
          if (item) parsed.push(item);
        }
        setCustomViews(parsed);
        setCustomViewsHydrated(true);
      } catch {
        if (cancelled) return;
        remoteModeRef.current = 'local';
        setCustomViews(loadLocalClientsViews(userKey));
        setCustomViewsHydrated(true);
      }
    };

    void hydrate();
    return () => {
      cancelled = true;
    };
  }, [isDbBacked, savedViewsApiBaseUrl, savedViewsFetchImpl, userKey]);

  const applyViewConfig = useCallback(
    (
      config: ClientsTableViewConfig,
      opts?: { preserveUrlParams?: URLSearchParams | null },
    ) => {
      const cloned = cloneClientsViewConfig(config);
      const params = opts?.preserveUrlParams ?? null;
      if (!params?.has('q') && params?.get('qClear') !== '1') {
        setSearch(cloned.search);
      }
      if (!params?.has('filters')) {
        setConditions(
          enforceRequiredDeptConditions(
            cloned.conditions,
            allowedL1Keys,
            effectivePermissions,
            'clients',
          ),
        );
      }
      if (!params?.has('group')) {
        setGroupBy(cloned.groupBy);
      }
      if (!params?.has('sort') && !params?.has('dir')) {
        setSort({ key: cloned.sortKey, dir: cloned.sortDir });
        setSortSyncEpoch((n) => n + 1);
      }
      setColumnOrder(cloned.columnOrder);
      setVisibleColumns(cloned.visibleColumns);
      setDensity(cloned.density);
      setShowGridlines(cloned.showGridlines);
    },
    [allowedL1Keys, effectivePermissions],
  );

  // If URL had ?view=<customViewId>, hydrate its config once custom views load
  const hydratedCustomViewAppliedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!customViewsHydrated) return;
    const urlViewId = new URLSearchParams(locationSearch).get('view')?.trim();
    if (!urlViewId || isBuiltInClientsViewId(urlViewId)) return;
    if (hydratedCustomViewAppliedRef.current === urlViewId) return;
    const found = customViews.find((v) => v.id === urlViewId);
    if (!found) return;
    hydratedCustomViewAppliedRef.current = urlViewId;
    setActiveViewId(found.id);
    applyViewConfig(found.config, {
      preserveUrlParams: new URLSearchParams(locationSearch),
    });
  }, [applyViewConfig, customViews, customViewsHydrated, locationSearch]);

  // Enforce required dept conditions when permissions change
  useEffect(() => {
    setConditions((prev) => {
      const next = enforceRequiredDeptConditions(
        prev,
        allowedL1Keys,
        effectivePermissions,
        'clients',
      );
      return normalizeConditions(prev) === normalizeConditions(next) ? prev : next;
    });
  }, [allowedL1Keys, effectivePermissions]);

  // Re-hydrate from external URL changes (Back/Forward, Favorite clicks)
  useEffect(() => {
    const parsed = parseClientsQuery(locationSearch);
    const matchedBuiltIn = CLIENTS_BUILTIN_VIEWS.find((v) => v.id === parsed.viewId);
    const matchedCustom = customViews.find((v) => v.id === parsed.viewId);
    const baseConfig = matchedBuiltIn?.config ?? matchedCustom?.config ?? createDefaultClientsViewConfig();

    const nextViewId = matchedBuiltIn?.id ?? matchedCustom?.id ?? parsed.viewId;
    const nextSearch = parsed.hasExplicitQ ? parsed.search : baseConfig.search;
    const nextGroupBy = parsed.hasExplicitGroup ? parsed.groupBy : baseConfig.groupBy;
    const nextSort = {
      key: parsed.hasExplicitSort ? parsed.sort.key : baseConfig.sortKey,
      dir: parsed.hasExplicitDir ? parsed.sort.dir : baseConfig.sortDir,
    };
    const nextConditions = enforceRequiredDeptConditions(
      parsed.hasExplicitFilters ? parsed.conditions : baseConfig.conditions,
      allowedL1Keys,
      effectivePermissions,
      'clients',
    );

    const sig = buildQuerySig({
      activeViewId: nextViewId,
      search: nextSearch,
      groupBy: nextGroupBy,
      sort: nextSort,
      conditions: nextConditions,
    });
    if (sig === lastUrlSigRef.current) return;
    lastUrlSigRef.current = sig;

    const viewChanged = nextViewId !== activeViewIdRef.current;
    setActiveViewId(nextViewId);
    if (searchRef.current.trim() !== nextSearch) {
      setSearch(nextSearch);
    }
    setGroupBy(nextGroupBy);
    setSort(nextSort);
    setConditions(nextConditions);
    if (viewChanged) {
      setColumnOrder(normalizeClientsColumnOrder(baseConfig.columnOrder));
      setVisibleColumns(normalizeClientsVisibleColumns(baseConfig.visibleColumns));
      setDensity(baseConfig.density);
      setShowGridlines(baseConfig.showGridlines);
    }
    setSortSyncEpoch((n) => n + 1);
  }, [allowedL1Keys, customViews, effectivePermissions, locationSearch, parseClientsQuery]);

  // Sync page state -> URL query params
  useEffect(() => {
    if (isDbBacked && !customViewsHydrated && Boolean(new URLSearchParams(locationSearch).get('view'))) {
      return;
    }
    const sig = buildQuerySig({ activeViewId, search, groupBy, sort, conditions });
    if (sig === lastUrlSigRef.current) return;
    lastUrlSigRef.current = sig;

    const activePreset =
      CLIENTS_BUILTIN_VIEWS.find((v) => v.id === activeViewId) ??
      customViews.find((v) => v.id === activeViewId);
    const presetConfig = activePreset?.config ?? createDefaultClientsViewConfig();

    const defaultEnforced = encodeFilterConditionsParam(
      enforceRequiredDeptConditions(
        presetConfig.conditions,
        allowedL1Keys,
        effectivePermissions,
        'clients',
      ),
    );
    const encodedFilters = encodeFilterConditionsParam(conditions);
    const trimmedSearch = search.trim();
    const presetTrimmedSearch = presetConfig.search.trim();

    setRouteQueryParams(
      {
        view: activeViewId === DEFAULT_CLIENTS_BUILTIN_VIEW_ID ? null : activeViewId,
        q: trimmedSearch && trimmedSearch !== presetTrimmedSearch ? trimmedSearch : null,
        qClear: !trimmedSearch && presetTrimmedSearch ? '1' : null,
        group: groupBy === presetConfig.groupBy ? null : groupBy,
        sort: sort.key === presetConfig.sortKey ? null : sort.key,
        dir: sort.dir === presetConfig.sortDir ? null : String(sort.dir),
        filters:
          encodedFilters === defaultEnforced
            ? null
            : (encodedFilters ?? (defaultEnforced ? '[]' : null)),
      },
      { route: 'clients' },
    );
  }, [
    activeViewId,
    allowedL1Keys,
    conditions,
    customViews,
    customViewsHydrated,
    effectivePermissions,
    groupBy,
    isDbBacked,
    locationSearch,
    search,
    setRouteQueryParams,
    sort,
  ]);

  const activeBuiltInView: ClientsBuiltInView | null = useMemo(
    () => CLIENTS_BUILTIN_VIEWS.find((v) => v.id === activeViewId) ?? null,
    [activeViewId],
  );
  const activeCustomView: ClientsCustomView | null = useMemo(
    () => customViews.find((v) => v.id === activeViewId) ?? null,
    [activeViewId, customViews],
  );

  const viewBaseline = useMemo<ClientsTableViewConfig>(() => {
    const rawBase =
      activeCustomView?.config ??
      activeBuiltInView?.config ??
      createDefaultClientsViewConfig();
    return {
      ...cloneClientsViewConfig(rawBase),
      conditions: enforceRequiredDeptConditions(
        rawBase.conditions,
        allowedL1Keys,
        effectivePermissions,
        'clients',
      ),
    };
  }, [activeBuiltInView, activeCustomView, allowedL1Keys, effectivePermissions]);

  const isDirty = useMemo(() => {
    if (search !== viewBaseline.search) return true;
    if (groupBy !== viewBaseline.groupBy) return true;
    if (sort.key !== viewBaseline.sortKey || sort.dir !== viewBaseline.sortDir) return true;
    if (density !== viewBaseline.density) return true;
    if (showGridlines !== viewBaseline.showGridlines) return true;
    if (
      columnOrder.length !== viewBaseline.columnOrder.length ||
      columnOrder.some((id, idx) => id !== viewBaseline.columnOrder[idx])
    ) {
      return true;
    }
    for (const col of DEFAULT_CLIENTS_COLUMN_ORDER) {
      if (Boolean(visibleColumns[col]) !== Boolean(viewBaseline.visibleColumns[col])) {
        return true;
      }
    }
    return normalizeConditions(conditions) !== normalizeConditions(viewBaseline.conditions);
  }, [
    columnOrder,
    conditions,
    density,
    groupBy,
    search,
    showGridlines,
    sort.dir,
    sort.key,
    viewBaseline,
    visibleColumns,
  ]);

  const handleSelectBuiltInView = useCallback(
    (presetId: string) => {
      const preset = CLIENTS_BUILTIN_VIEWS.find((v) => v.id === presetId);
      if (!preset) return;
      setActiveViewId(preset.id);
      applyViewConfig(preset.config);
    },
    [applyViewConfig],
  );

  const handleSelectCustomView = useCallback(
    (viewId: string) => {
      const view = customViews.find((v) => v.id === viewId);
      if (!view) return;
      setActiveViewId(view.id);
      applyViewConfig(view.config);
    },
    [applyViewConfig, customViews],
  );

  const handleResetView = useCallback(() => {
    applyViewConfig(viewBaseline);
  }, [applyViewConfig, viewBaseline]);

  const handleSaveView = useCallback(
    (rawName: string) => {
      const trimmed = rawName.trim();
      if (!trimmed) return;
      const configSnapshot: ClientsTableViewConfig = cloneClientsViewConfig({
        search,
        conditions,
        groupBy,
        sortKey: sort.key,
        sortDir: sort.dir,
        columnOrder,
        visibleColumns,
        density,
        showGridlines,
      });

      const norm = trimmed.toLowerCase();
      const existing = customViews.find((v) => v.name.trim().toLowerCase() === norm);
      const now = new Date().toISOString();
      const targetView: ClientsCustomView = existing
        ? {
            ...existing,
            name: trimmed,
            config: configSnapshot,
            updatedAt: now,
          }
        : {
            id: generateCustomClientsViewId(new Set(customViews.map((v) => v.id))),
            name: trimmed,
            isBuiltIn: false,
            config: configSnapshot,
            createdAt: now,
            updatedAt: now,
          };

      const nextViews = existing
        ? customViews.map((v) => (v.id === existing.id ? targetView : v))
        : [...customViews, targetView];

      setCustomViews(nextViews);
      setActiveViewId(targetView.id);

      if (remoteModeRef.current === 'db' && isDbBacked) {
        const orderIndex = nextViews.findIndex((v) => v.id === targetView.id);
        void upsertSavedView(
          targetView.id,
          clientsCustomViewToSavedViewPayload(targetView, orderIndex >= 0 ? orderIndex : undefined),
          {
            apiBaseUrl: savedViewsApiBaseUrl,
            fetchImpl: savedViewsFetchImpl,
          },
        ).then((res) => {
          if (!res.ok) return;
          const persisted = savedViewRecordToClientsCustomView(res.data);
          if (persisted) {
            setCustomViews((prev) => prev.map((v) => (v.id === persisted.id ? persisted : v)));
          }
        });
      } else {
        saveLocalClientsViews(userKey, nextViews);
      }
    },
    [
      columnOrder,
      conditions,
      customViews,
      density,
      groupBy,
      isDbBacked,
      savedViewsApiBaseUrl,
      savedViewsFetchImpl,
      search,
      showGridlines,
      sort.dir,
      sort.key,
      userKey,
      visibleColumns,
    ],
  );

  const handleDeleteCustomView = useCallback(
    (viewId: string) => {
      const target = customViews.find((v) => v.id === viewId);
      if (!target) return;
      const nextViews = customViews.filter((v) => v.id !== viewId);
      setCustomViews(nextViews);
      if (activeViewId === viewId) {
        const fallback = CLIENTS_BUILTIN_VIEWS[0]!;
        setActiveViewId(fallback.id);
        applyViewConfig(fallback.config);
      }

      if (remoteModeRef.current === 'db' && isDbBacked) {
        void deleteSavedView(viewId, {
          apiBaseUrl: savedViewsApiBaseUrl,
          fetchImpl: savedViewsFetchImpl,
        });
      } else {
        saveLocalClientsViews(userKey, nextViews);
      }
    },
    [
      activeViewId,
      applyViewConfig,
      customViews,
      isDbBacked,
      savedViewsApiBaseUrl,
      savedViewsFetchImpl,
      userKey,
    ],
  );

  const handleReorderCustomViews = useCallback(
    (orderedIds: readonly string[]) => {
      const byId = new Map(customViews.map((v) => [v.id, v]));
      const reordered: ClientsCustomView[] = [];
      const seen = new Set<string>();
      for (const id of orderedIds) {
        const item = byId.get(id);
        if (item && !seen.has(id)) {
          seen.add(id);
          reordered.push(item);
        }
      }
      for (const item of customViews) {
        if (!seen.has(item.id)) reordered.push(item);
      }
      setCustomViews(reordered);

      if (remoteModeRef.current === 'db' && isDbBacked) {
        void reorderSavedViews(
          CLIENTS_SAVED_VIEW_SCOPE,
          reordered.map((v) => v.id),
          {
            apiBaseUrl: savedViewsApiBaseUrl,
            fetchImpl: savedViewsFetchImpl,
          },
        );
      } else {
        saveLocalClientsViews(userKey, reordered);
      }
    },
    [customViews, isDbBacked, savedViewsApiBaseUrl, savedViewsFetchImpl, userKey],
  );

  const builtInNames = useMemo(
    () => [
      '默认视图',
      'Default',
      ...CLIENTS_BUILTIN_VIEWS.flatMap((v) => [v.nameZh, v.nameEn]),
    ],
    [],
  );

  const existingCustomNames = useMemo(
    () => customViews.map((v) => v.name),
    [customViews],
  );

  const orgTreeNodes = useMemo(
    () =>
      buildClientsOrgTreeNodes(
        allRows,
        dataset,
        isZh ? 'zh' : 'en',
        getDepartmentLabel,
        allowedL1Keys.length > 0 ? allowedL1Keys : undefined,
      ),
    [allRows, allowedL1Keys, dataset, getDepartmentLabel, isZh],
  );

  const orgFieldGroup = useMemo<OrgFieldGroupMeta>(
    () => ({
      nodeIdField: 'orgUnitId',
      labelField: isZh ? 'orgDisplayZh' : 'orgDisplayEn',
      parentField: 'departmentKey',
      subNodeField: 'l2DeptName',
      pathField: 'orgPathIds',
      backingFields: ['departmentKey', 'l2DeptName', 'orgUnitId', 'orgNodeIds'],
      nodes: orgTreeNodes,
    }),
    [isZh, orgTreeNodes],
  );

  const viewerOrgNodeIds = useMemo(() => {
    const rawDeptId = authUser?.departmentId?.trim() ?? '';
    const isRealDeptId =
      Boolean(rawDeptId) && rawDeptId !== 'dept_root' && rawDeptId !== 'dept_external';
    return resolveViewerOrgNodeIds(
      {
        nodeId: isRealDeptId ? rawDeptId : undefined,
        label: authUser?.departmentName,
        ancestorIds: authUser?.ancestorDeptIds,
      },
      orgTreeNodes,
    );
  }, [authUser?.ancestorDeptIds, authUser?.departmentId, authUser?.departmentName, orgTreeNodes]);

  const filterEvalContext = useMemo<FilterEvaluationContext>(
    () => ({
      viewerOrgNodeIds,
      orgNodes: orgTreeNodes,
      orgFieldGroupsByField: {
        department: orgFieldGroup,
        org: orgFieldGroup,
      },
    }),
    [orgFieldGroup, orgTreeNodes, viewerOrgNodeIds],
  );

  const toMaskedToken = useCallback(
    (rawName: string) => `masked:${maskName(rawName).replace(/[\u2060\u2061]/g, '')}`,
    [maskName],
  );

  const toOpaqueAmToken = useCallback(
    (entry: { name: string; userId: string | null }) =>
      entry.userId ? `uid:${entry.userId}` : toMaskedToken(entry.name),
    [toMaskedToken],
  );

  const amRawNameToOpaqueToken = useMemo(() => {
    const map = new Map<string, string>();
    for (const row of allRows) {
      for (const entry of row.accountManagerEntries) {
        const token = toOpaqueAmToken(entry);
        if (!map.has(entry.name)) {
          map.set(entry.name, token);
        }
        const maskedTok = toMaskedToken(entry.name);
        if (!map.has(maskedTok)) {
          map.set(maskedTok, token);
        }
      }
    }
    return map;
  }, [allRows, toMaskedToken, toOpaqueAmToken]);

  // Under privacyMask=true, scrub any raw cleartext AM names in active filter conditions into opaque tokens
  useEffect(() => {
    if (!privacyMask) return;
    setConditions((prev) => {
      let changed = false;
      const next = prev.map((cond) => {
        if (cond.field !== 'accountManager') return cond;
        const mapped = cond.values.map((v) => {
          if (v.startsWith('uid:')) return v;
          if (v.startsWith('masked:')) {
            const upgraded = amRawNameToOpaqueToken.get(v);
            if (upgraded && upgraded !== v) {
              changed = true;
              return upgraded;
            }
            return v;
          }
          const token = amRawNameToOpaqueToken.get(v) ?? toMaskedToken(v);
          if (token !== v) changed = true;
          return token;
        });
        return { ...cond, values: Array.from(new Set(mapped)) };
      });
      return changed ? next : prev;
    });
  }, [amRawNameToOpaqueToken, privacyMask, toMaskedToken]);

  const accountManagerFilterOptions = useMemo(() => {
    const entries = new Map<string, { label: string; count: number }>();
    for (const row of allRows) {
      const seenInRow = new Set<string>();
      for (const entry of row.accountManagerEntries) {
        const value = privacyMask ? toOpaqueAmToken(entry) : entry.name;
        if (seenInRow.has(value)) continue;
        seenInRow.add(value);
        const label = privacyMask ? maskName(entry.name) : entry.name;
        const prev = entries.get(value);
        if (prev) prev.count += 1;
        else entries.set(value, { label, count: 1 });
      }
    }
    return Array.from(entries.entries())
      .sort(
        (a, b) =>
          b[1].count - a[1].count ||
          a[1].label.localeCompare(b[1].label, isZh ? 'zh-Hans-CN' : 'en'),
      )
      .map(([value, item]) => ({
        value,
        label: item.label,
        count: item.count,
      }));
  }, [allRows, isZh, maskName, privacyMask, toOpaqueAmToken]);

  const regionFilterOptions = useMemo(() => {
    const map = new Map<string, { label: string; count: number }>();
    for (const row of allRows) {
      if (!row.regionKey) continue;
      const label = (isZh ? row.regionZh : row.regionEn) ?? row.regionKey;
      const prev = map.get(row.regionKey);
      if (prev) prev.count += 1;
      else map.set(row.regionKey, { label, count: 1 });
    }
    return Array.from(map.entries())
      .sort((a, b) => b[1].count - a[1].count || a[1].label.localeCompare(b[1].label))
      .map(([value, entry]) => ({ value, label: entry.label, count: entry.count }));
  }, [allRows, isZh]);

  const riskFilterOptions = useMemo(() => {
    const counts: Record<ClientRiskStatus, number> = { high: 0, watch: 0, healthy: 0 };
    for (const row of allRows) {
      counts[row.riskStatus] += 1;
    }
    return (['high', 'watch', 'healthy'] as const).map((status) => ({
      value: status,
      label: getRiskLabel(status, isZh),
      count: counts[status],
    }));
  }, [allRows, isZh]);

  const inTransitFilterOptions = useMemo(() => {
    let hasCount = 0;
    let noneCount = 0;
    for (const row of allRows) {
      if (row.inTransitStatus === 'has_in_transit') hasCount += 1;
      else noneCount += 1;
    }
    return [
      {
        value: 'has_in_transit',
        label: isZh ? '有在途回款' : 'Has In-Transit AR',
        count: hasCount,
      },
      {
        value: 'none',
        label: isZh ? '无在途回款' : 'No In-Transit AR',
        count: noneCount,
      },
    ];
  }, [allRows, isZh]);

  const filterFields = useMemo<FilterFieldDef[]>(() => {
    const fields: FilterFieldDef[] = [
      {
        id: 'department',
        label: isZh ? '组织' : 'Organization',
        kind: 'org_hierarchy',
        orgFieldGroup,
        orgNodes: orgTreeNodes,
        options: orgTreeNodes.map((n) => ({
          value: n.id,
          label: n.fullLabel ?? n.label,
        })),
      },
      {
        id: 'accountManager',
        label: isZh ? '客户经理' : 'Account Manager',
        options: accountManagerFilterOptions,
      },
      {
        id: 'riskStatus',
        label: isZh ? '风险状态' : 'Risk Status',
        options: riskFilterOptions,
      },
      {
        id: 'inTransitStatus',
        label: isZh ? '在途状态' : 'In-Transit Status',
        options: inTransitFilterOptions,
      },
    ];
    if (regionFilterOptions.length > 0) {
      fields.push({
        id: 'region',
        label: isZh ? '区域' : 'Region',
        options: regionFilterOptions,
      });
    }
    return fields;
  }, [
    accountManagerFilterOptions,
    inTransitFilterOptions,
    isZh,
    orgFieldGroup,
    orgTreeNodes,
    regionFilterOptions,
    riskFilterOptions,
  ]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const supported = conditions.filter((c) => SUPPORTED_CLIENTS_FILTER_FIELDS.has(c.field));

    const list = allRows.filter((row) => {
      for (const cond of supported) {
        if (isOrgFilterOperator(cond.operator)) {
          const matched = evaluateFilterCondition(
            row,
            cond,
            (r) => r.orgUnitId || r.departmentKey,
            filterEvalContext,
          );
          if (!matched) return false;
          continue;
        }
        const matched = evaluateFilterCondition(row, cond, (r, field) => {
          if (field === 'department' || field === 'org') {
            return Array.from(
              new Set(
                [
                  r.departmentKey,
                  ...r.departmentKeys,
                  r.orgUnitId,
                  ...r.orgNodeIds,
                  r.l2DeptName?.trim() ?? '',
                ].filter(Boolean),
              ),
            );
          }
          if (field === 'subDept') return r.l2DeptName?.trim() ?? '';
          if (field === 'accountManager') {
            if (privacyMask) {
              return Array.from(
                new Set(
                  r.accountManagerEntries.flatMap((entry) => [
                    toOpaqueAmToken(entry),
                    toMaskedToken(entry.name),
                  ]),
                ),
              );
            }
            return [
              ...r.accountManagers,
              ...r.accountManagerEntries.flatMap((entry) =>
                entry.userId ? [`uid:${entry.userId}`] : [],
              ),
            ];
          }
          if (field === 'region') return r.regionKey ?? '';
          if (field === 'riskStatus') return r.riskStatus;
          if (field === 'inTransitStatus') return r.inTransitStatus;
          return undefined;
        });
        if (!matched) return false;
      }

      if (q) {
        const searchableClient = privacyMask ? maskProject(row.clientName) : row.clientName;
        const searchableAms = row.accountManagers
          .map((am) => (privacyMask ? maskName(am) : am))
          .join(' ');
        const hay = [
          searchableClient,
          row.orgDisplayZh,
          row.orgDisplayEn,
          row.departmentNameZh,
          row.departmentNameEn,
          row.l2DeptName ?? '',
          searchableAms,
          row.regionZh ?? '',
          row.regionEn ?? '',
          row.cityZh ?? '',
          row.cityEn ?? '',
          getRiskLabel(row.riskStatus, true),
          getRiskLabel(row.riskStatus, false),
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    });

    return [...list].sort((a, b) => {
      let cmp = 0;
      switch (sort.key) {
        case 'clientName': {
          const aName = privacyMask ? maskProject(a.clientName) : a.clientName;
          const bName = privacyMask ? maskProject(b.clientName) : b.clientName;
          cmp = aName.localeCompare(bName, isZh ? 'zh-Hans-CN' : 'en') * sort.dir;
          break;
        }
        case 'org': {
          const aOrg = isZh ? a.orgDisplayZh : a.orgDisplayEn;
          const bOrg = isZh ? b.orgDisplayZh : b.orgDisplayEn;
          cmp = aOrg.localeCompare(bOrg, isZh ? 'zh-Hans-CN' : 'en') * sort.dir;
          break;
        }
        case 'accountManager': {
          const aAm = a.primaryAccountManager
            ? privacyMask
              ? maskName(a.primaryAccountManager)
              : a.primaryAccountManager
            : '';
          const bAm = b.primaryAccountManager
            ? privacyMask
              ? maskName(b.primaryAccountManager)
              : b.primaryAccountManager
            : '';
          cmp = aAm.localeCompare(bAm, isZh ? 'zh-Hans-CN' : 'en') * sort.dir;
          break;
        }
        case 'region': {
          const aReg = (isZh ? a.regionZh : a.regionEn) ?? '';
          const bReg = (isZh ? b.regionZh : b.regionEn) ?? '';
          cmp = aReg.localeCompare(bReg, isZh ? 'zh-Hans-CN' : 'en') * sort.dir;
          break;
        }
        case 'totalProjectCount':
          cmp = (a.totalProjectCount - b.totalProjectCount) * sort.dir;
          break;
        case 'activeProjectCount':
          cmp = (a.activeProjectCount - b.activeProjectCount) * sort.dir;
          break;
        case 'collectedCny':
          cmp = compareNullableNumbers(a.collectedCny, b.collectedCny, sort.dir);
          break;
        case 'collectionRatePct':
          cmp = compareNullableNumbers(a.collectionRatePct, b.collectionRatePct, sort.dir);
          break;
        case 'arCny':
          cmp = compareNullableNumbers(a.arCny, b.arCny, sort.dir);
          break;
        case 'inTransitCny':
          cmp = compareNullableNumbers(a.inTransitCny, b.inTransitCny, sort.dir);
          break;
        case 'riskStatus':
          cmp = (RISK_SORT_RANK[a.riskStatus] - RISK_SORT_RANK[b.riskStatus]) * sort.dir;
          break;
        case 'contractTotalCny':
        default:
          cmp = (a.contractTotalCny - b.contractTotalCny) * sort.dir;
          break;
      }
      if (cmp !== 0) return cmp;
      if (b.contractTotalCny !== a.contractTotalCny) {
        return b.contractTotalCny - a.contractTotalCny;
      }
      const aTie = privacyMask ? maskProject(a.clientName) : a.clientName;
      const bTie = privacyMask ? maskProject(b.clientName) : b.clientName;
      return aTie.localeCompare(bTie, isZh ? 'zh-Hans-CN' : 'en');
    });
  }, [
    allRows,
    conditions,
    filterEvalContext,
    isZh,
    maskName,
    maskProject,
    privacyMask,
    search,
    sort,
    toMaskedToken,
    toOpaqueAmToken,
  ]);

  type DisplayClientTableRow = ClientTableRow & {
    readonly displayClientName: string;
    readonly displayAccountManager: string;
    readonly riskSortRank: number;
  };

  const displayRows = useMemo<DisplayClientTableRow[]>(
    () =>
      filteredRows.map((row) => ({
        ...row,
        displayClientName: privacyMask ? maskProject(row.clientName) : row.clientName,
        displayAccountManager: row.primaryAccountManager
          ? privacyMask
            ? maskName(row.primaryAccountManager)
            : row.primaryAccountManager
          : '',
        riskSortRank: RISK_SORT_RANK[row.riskStatus],
      })),
    [filteredRows, maskName, maskProject, privacyMask],
  );

  const groupedRows = useMemo(() => {
    if (groupBy === 'none') {
      return [{ key: '__all__', label: '', rows: displayRows, subtotalContractCny: 0 }];
    }
    const groups = new Map<
      string,
      { label: string; rows: DisplayClientTableRow[]; subtotalContractCny: number }
    >();
    for (const row of displayRows) {
      let key = '__other__';
      let label = isZh ? '未分配' : 'Unassigned';
      if (groupBy === 'org') {
        key = row.orgUnitId || row.departmentKey;
        label = isZh ? row.orgDisplayZh : row.orgDisplayEn;
      } else if (groupBy === 'accountManager') {
        key = row.primaryAccountManager ?? '__unassigned__';
        label = row.primaryAccountManager
          ? privacyMask
            ? maskName(row.primaryAccountManager)
            : row.primaryAccountManager
          : isZh
            ? '未分配客户经理'
            : 'Unassigned AM';
      } else if (groupBy === 'region') {
        key = row.regionKey ?? '__unassigned__';
        label = (isZh ? row.regionZh : row.regionEn) ?? (isZh ? '未标注区域' : 'Unspecified Region');
      } else if (groupBy === 'riskStatus') {
        key = row.riskStatus;
        label = getRiskLabel(row.riskStatus, isZh);
      }
      const existing = groups.get(key);
      if (existing) {
        existing.rows.push(row);
        existing.subtotalContractCny = r2(existing.subtotalContractCny + row.contractTotalCny);
      } else {
        groups.set(key, {
          label,
          rows: [row],
          subtotalContractCny: r2(row.contractTotalCny),
        });
      }
    }
    return Array.from(groups.entries()).map(([key, g]) => ({
      key,
      label: g.label,
      rows: g.rows,
      subtotalContractCny: r2(g.subtotalContractCny),
    }));
  }, [displayRows, groupBy, isZh, maskName, privacyMask]);

  const tableTotals = useMemo(() => {
    let contractTotal = 0;
    let collectedTotal = 0;
    let hasVisibleCollected = false;
    let inTransitTotal = 0;
    let hasVisibleInTransit = false;
    let arTotal = 0;
    let hasVisibleAr = false;
    let activeProjects = 0;
    let totalProjects = 0;

    for (const row of filteredRows) {
      contractTotal = r2(contractTotal + row.contractTotalCny);
      activeProjects += row.activeProjectCount;
      totalProjects += row.totalProjectCount;
      if (!row.collectionsHidden && row.collectedCny !== null) {
        collectedTotal = r2(collectedTotal + row.collectedCny);
        hasVisibleCollected = true;
      }
      if (!row.collectionsHidden && row.inTransitCny !== null) {
        inTransitTotal = r2(inTransitTotal + row.inTransitCny);
        hasVisibleInTransit = true;
      }
      if (!row.collectionsHidden && row.arCny !== null) {
        arTotal = r2(arTotal + row.arCny);
        hasVisibleAr = true;
      }
    }

    return {
      contractTotal: r2(contractTotal),
      collectedTotal: hasVisibleCollected ? r2(collectedTotal) : null,
      inTransitTotal: hasVisibleInTransit ? r2(inTransitTotal) : null,
      arTotal: hasVisibleAr ? r2(arTotal) : null,
      activeProjects,
      totalProjects,
    };
  }, [filteredRows]);

  const clearFilters = () => {
    setConditions(
      enforceRequiredDeptConditions([], allowedL1Keys, effectivePermissions, 'clients'),
    );
    setSearch('');
  };

  const resetDisplay = () => {
    setSort({ key: 'contractTotalCny', dir: -1 });
    setGroupBy('none');
    setColumnOrder([...DEFAULT_CLIENTS_COLUMN_ORDER]);
    setVisibleColumns({ ...DEFAULT_CLIENTS_VISIBLE_COLUMNS });
    setDensity('compact');
    setShowGridlines(false);
    setSortSyncEpoch((n) => n + 1);
  };

  const displayColumns: DisplayColumnItem[] = useMemo(
    () => [
      { id: 'clientName', label: isZh ? '客户名称' : 'Client', primary: true, pinned: true },
      { id: 'org', label: isZh ? '归属组织' : 'Organization' },
      { id: 'accountManager', label: isZh ? '客户经理' : 'Account Manager' },
      { id: 'region', label: isZh ? '区域' : 'Region' },
      { id: 'activeProjectCount', label: isZh ? '在手项目' : 'Active Projects' },
      { id: 'totalProjectCount', label: isZh ? '项目总数' : 'Total Projects' },
      { id: 'contractTotalCny', label: isZh ? '合同总额' : 'Contract Total' },
      { id: 'collectedCny', label: isZh ? '已回款' : 'Collected' },
      { id: 'collectionRatePct', label: isZh ? '回款率' : 'Collection Rate' },
      { id: 'inTransitCny', label: isZh ? '在途回款' : 'In-Transit AR' },
      { id: 'arCny', label: isZh ? '待收余额' : 'Receivable' },
      { id: 'riskStatus', label: isZh ? '风险状态' : 'Risk Status' },
    ],
    [isZh],
  );

  const visibleOrderedColumns = useMemo<ClientsTableColId[]>(() => {
    const rest = columnOrder.filter((id) => id !== 'clientName' && visibleColumns[id]);
    return ['clientName', ...rest];
  }, [columnOrder, visibleColumns]);

  const tableColumns = useMemo<DataColumn<DisplayClientTableRow>[]>(() => {
    const colMap: Record<ClientsTableColId, DataColumn<DisplayClientTableRow>> = {
      clientName: {
        key: 'displayClientName',
        label: isZh ? '客户名称' : 'Client',
        sortable: true,
        width: 240,
        render: (_, row) => {
          const favorited = isClientFavorited(row.key);
          return (
            <div className={styles.nameCellInner} data-client-key={row.key}>
              <a
                href={`/clients/${encodeURIComponent(row.key)}`}
                className={styles.clientLink}
                data-testid="clients-table-name-link"
                title={maskTooltip(row.clientName)}
                onClick={(e) => {
                  if (!e.metaKey && !e.ctrlKey && !e.shiftKey && e.button === 0) {
                    e.preventDefault();
                    e.stopPropagation();
                    openClientDetail(row.key, 'clients');
                  }
                }}
              >
                <ProjectField name={row.clientName} />
              </a>
              <button
                type="button"
                className={styles.rowStarBtn}
                data-testid="clients-table-row-star"
                data-favorited={favorited ? 'true' : undefined}
                aria-pressed={favorited}
                aria-label={
                  favorited
                    ? `${t.detailActions.unfavorite}: ${maskTooltip(row.clientName)}`
                    : `${t.detailActions.favorite}: ${maskTooltip(row.clientName)}`
                }
                title={favorited ? t.detailActions.unfavorite : t.detailActions.favorite}
                onClick={(e) => {
                  e.stopPropagation();
                  toggleFavoriteClient({
                    key: row.key,
                    name: row.clientName,
                  });
                }}
              >
                <Star
                  size={13}
                  strokeWidth={1.75}
                  fill={favorited ? 'currentColor' : 'none'}
                  aria-hidden="true"
                />
              </button>
            </div>
          );
        },
      },
      org: {
        key: isZh ? 'orgDisplayZh' : 'orgDisplayEn',
        label: isZh ? '归属组织' : 'Organization',
        sortable: true,
        width: 190,
        render: (_, row) => {
          const orgLabel = isZh ? row.orgDisplayZh : row.orgDisplayEn;
          const canOpenDept =
            canOpenDepartmentDetail &&
            Boolean(row.departmentKey) &&
            row.departmentKey !== 'rd_period_pool' &&
            row.departmentKey !== 'unknown';
          const targetOrgKey =
            row.l2DeptName && canOpenDept
              ? makeL2DepartmentKey(row.l2DeptName, row.departmentKey)
              : row.departmentKey;
          return canOpenDept ? (
            <button
              type="button"
              className={styles.entityLinkBtn}
              data-entity-link="department"
              data-org-unit-id={row.orgUnitId}
              title={orgLabel}
              onClick={(e) => {
                e.stopPropagation();
                openDepartmentDetail(targetOrgKey, 'dept-table');
              }}
            >
              {orgLabel}
            </button>
          ) : (
            <span className={styles.textCell} title={orgLabel}>
              {orgLabel}
            </span>
          );
        },
      },
      accountManager: {
        key: 'displayAccountManager',
        label: isZh ? '客户经理' : 'Account Manager',
        sortable: true,
        width: 156,
        render: (_, row) => {
          if (!row.primaryAccountManager) {
            return <span className={styles.mutedDash}>—</span>;
          }
          const amName = row.primaryAccountManager;
          return canOpenPersonDetail ? (
            <button
              type="button"
              className={styles.entityLinkBtn}
              data-entity-link="person"
              title={maskTooltip(amName)}
              onClick={(e) => {
                e.stopPropagation();
                openPersonDetail(amName);
              }}
            >
              <PersonField
                name={amName}
                userId={row.primaryAccountManagerUserId}
                showAvatar
              />
            </button>
          ) : (
            <PersonField
              name={amName}
              userId={row.primaryAccountManagerUserId}
              showAvatar
            />
          );
        },
      },
      region: {
        key: isZh ? 'regionZh' : 'regionEn',
        label: isZh ? '区域' : 'Region',
        sortable: true,
        width: 112,
        render: (_, row) => {
          const reg = isZh ? row.regionZh : row.regionEn;
          return reg ? (
            <span className={styles.textCell} title={reg}>
              {reg}
            </span>
          ) : (
            <span className={styles.mutedDash}>—</span>
          );
        },
      },
      activeProjectCount: {
        key: 'activeProjectCount',
        label: isZh ? '在手项目' : 'Active',
        sortable: true,
        numeric: true,
        width: 96,
        render: (_, row) => (
          <span className={styles.countCell}>{row.activeProjectCount}</span>
        ),
      },
      totalProjectCount: {
        key: 'totalProjectCount',
        label: isZh ? '项目总数' : 'Projects',
        sortable: true,
        numeric: true,
        width: 96,
        render: (_, row) => (
          <span className={styles.countCell}>{row.totalProjectCount}</span>
        ),
      },
      contractTotalCny: {
        key: 'contractTotalCny',
        label: isZh ? '合同总额' : 'Contract Total',
        sortable: true,
        numeric: true,
        width: 130,
        render: (_, row) => (
          <span className={styles.numCell}>
            <Money value={row.contractTotalCny} compact />
          </span>
        ),
      },
      collectedCny: {
        key: 'collectedCny',
        label: isZh ? '已回款' : 'Collected',
        sortable: true,
        numeric: true,
        width: 124,
        render: (_, row) =>
          !row.collectionsHidden && row.collectedCny !== null ? (
            <span className={styles.numCell}>
              <Money value={row.collectedCny} compact />
            </span>
          ) : (
            <span className={styles.mutedDash} data-testid="clients-collection-masked">
              —
            </span>
          ),
      },
      collectionRatePct: {
        key: 'collectionRatePct',
        label: isZh ? '回款率' : 'Collection %',
        sortable: true,
        numeric: true,
        width: 108,
        render: (_, row) => {
          if (row.collectionsHidden || row.collectionRatePct === null) {
            return <span className={styles.mutedDash}>—</span>;
          }
          const tone =
            row.collectionRatePct >= 80
              ? 'success'
              : row.collectionRatePct < 40 && row.riskProjectCount > 0
                ? 'danger'
                : row.collectionRatePct < 40
                  ? 'warning'
                  : undefined;
          return (
            <span className={styles.rateCell} data-tone={tone}>
              {row.collectionRatePct.toFixed(1)}%
            </span>
          );
        },
      },
      inTransitCny: {
        key: 'inTransitCny',
        label: isZh ? '在途回款' : 'In-Transit AR',
        sortable: true,
        numeric: true,
        width: 124,
        render: (_, row) =>
          !row.collectionsHidden && row.inTransitCny !== null ? (
            <span className={styles.numCell}>
              <Money value={row.inTransitCny} compact />
            </span>
          ) : (
            <span className={styles.mutedDash}>—</span>
          ),
      },
      arCny: {
        key: 'arCny',
        label: isZh ? '待收余额' : 'Receivable',
        sortable: true,
        numeric: true,
        width: 124,
        render: (_, row) =>
          !row.collectionsHidden && row.arCny !== null ? (
            <span className={styles.numCell}>
              <Money value={row.arCny} compact />
            </span>
          ) : (
            <span className={styles.mutedDash}>—</span>
          ),
      },
      riskStatus: {
        key: 'riskSortRank',
        label: isZh ? '风险状态' : 'Risk Status',
        sortable: true,
        numeric: false,
        width: 112,
        render: (_, row) => (
          <Badge size="sm" pill dot tone={getRiskBadgeTone(row.riskStatus)}>
            {getRiskLabel(row.riskStatus, isZh)}
          </Badge>
        ),
      },
    };

    return visibleOrderedColumns.map((colId) => colMap[colId]);
  }, [
    canOpenDepartmentDetail,
    canOpenPersonDetail,
    isClientFavorited,
    isZh,
    maskTooltip,
    openClientDetail,
    openDepartmentDetail,
    openPersonDetail,
    t.detailActions.favorite,
    t.detailActions.unfavorite,
    toggleFavoriteClient,
    visibleOrderedColumns,
  ]);

  const handleTableSortChange = useCallback((nextSort: SortState) => {
    const keyMap: Record<string, ClientsTableSortKey> = {
      displayClientName: 'clientName',
      clientName: 'clientName',
      orgDisplayZh: 'org',
      orgDisplayEn: 'org',
      displayAccountManager: 'accountManager',
      primaryAccountManager: 'accountManager',
      regionZh: 'region',
      regionEn: 'region',
      region: 'region',
      totalProjectCount: 'totalProjectCount',
      activeProjectCount: 'activeProjectCount',
      contractTotalCny: 'contractTotalCny',
      collectedCny: 'collectedCny',
      collectionRatePct: 'collectionRatePct',
      arCny: 'arCny',
      inTransitCny: 'inTransitCny',
      riskSortRank: 'riskStatus',
      riskStatus: 'riskStatus',
    };
    const mappedKey = keyMap[nextSort.key];
    if (!mappedKey) return;
    setSort({
      key: mappedKey,
      dir: nextSort.direction === 'asc' ? 1 : -1,
    });
  }, []);

  const sortableDefaultSort = useMemo<SortState>(() => {
    const keyMap: Record<ClientsTableSortKey, string> = {
      clientName: 'displayClientName',
      org: isZh ? 'orgDisplayZh' : 'orgDisplayEn',
      accountManager: 'displayAccountManager',
      region: isZh ? 'regionZh' : 'regionEn',
      totalProjectCount: 'totalProjectCount',
      activeProjectCount: 'activeProjectCount',
      contractTotalCny: 'contractTotalCny',
      collectedCny: 'collectedCny',
      collectionRatePct: 'collectionRatePct',
      arCny: 'arCny',
      inTransitCny: 'inTransitCny',
      riskStatus: 'riskSortRank',
    };
    return {
      key: keyMap[sort.key],
      direction: sort.dir === 1 ? 'asc' : 'desc',
    };
  }, [isZh, sort.dir, sort.key]);

  const displayMenuNode = (
    <DisplayMenu
      groupOptions={[
        { value: 'none', label: isZh ? '无分组' : 'No grouping' },
        { value: 'org', label: isZh ? '归属组织' : 'Organization' },
        { value: 'accountManager', label: isZh ? '客户经理' : 'Account Manager' },
        { value: 'region', label: isZh ? '区域' : 'Region' },
        { value: 'riskStatus', label: isZh ? '风险状态' : 'Risk Status' },
      ]}
      groupBy={groupBy}
      onGroupByChange={(next) => setGroupBy(normalizeClientsGroupBy(next))}
      sortOptions={[
        { value: 'contractTotalCny', label: isZh ? '合同总额' : 'Contract Total' },
        { value: 'collectedCny', label: isZh ? '已回款' : 'Collected' },
        { value: 'collectionRatePct', label: isZh ? '回款率' : 'Collection Rate' },
        { value: 'inTransitCny', label: isZh ? '在途回款' : 'In-Transit AR' },
        { value: 'arCny', label: isZh ? '待收余额' : 'Receivable' },
        { value: 'activeProjectCount', label: isZh ? '在手项目数' : 'Active Projects' },
        { value: 'totalProjectCount', label: isZh ? '项目总数' : 'Total Projects' },
        { value: 'riskStatus', label: isZh ? '风险状态' : 'Risk Status' },
        { value: 'org', label: isZh ? '归属组织' : 'Organization' },
        { value: 'accountManager', label: isZh ? '客户经理' : 'Account Manager' },
        { value: 'region', label: isZh ? '区域' : 'Region' },
        { value: 'clientName', label: isZh ? '客户名称' : 'Client Name' },
      ]}
      sortBy={sort.key}
      sortDirection={sort.dir === 1 ? 'asc' : 'desc'}
      onSortByChange={(next) => {
        setSort((prev) => ({ ...prev, key: normalizeClientsSortKey(next) }));
        setSortSyncEpoch((n) => n + 1);
      }}
      onSortDirectionChange={(dir) => {
        setSort((prev) => ({ ...prev, dir: dir === 'asc' ? 1 : -1 }));
        setSortSyncEpoch((n) => n + 1);
      }}
      columns={displayColumns}
      columnOrder={columnOrder}
      visibleColumns={visibleColumns}
      onColumnOrderChange={(nextOrder) =>
        setColumnOrder(normalizeClientsColumnOrder(nextOrder))
      }
      onColumnVisibilityChange={(colId, visible) =>
        setVisibleColumns((prev) => ({
          ...prev,
          [colId as ClientsTableColId]: colId === 'clientName' ? true : visible,
        }))
      }
      density={density}
      onDensityChange={setDensity}
      showGridlines={showGridlines}
      onShowGridlinesChange={setShowGridlines}
      onReset={resetDisplay}
    />
  );

  return (
    <div className={styles.page} data-testid="clients-table-page">
      <div className={styles.viewsStrip}>
        <SavedViewTabs
          rowTestId="clients-views-row"
          testIdPrefix="clients-view"
          ariaLabel={isZh ? '客户数据表视图' : 'Clients table views'}
          activeViewId={activeViewId}
          builtInViews={CLIENTS_BUILTIN_VIEWS.map((preset) => ({
            id: preset.id,
            label: isZh ? preset.nameZh : preset.nameEn,
          }))}
          customViews={customViews.map((view) => ({
            id: view.id,
            label: view.name,
            isDirty: activeViewId === view.id && isDirty,
          }))}
          onSelectBuiltIn={handleSelectBuiltInView}
          onSelectCustom={handleSelectCustomView}
          onDeleteCustom={handleDeleteCustomView}
          onReorderCustom={handleReorderCustomViews}
          deleteLabel={(name) => (isZh ? `删除视图 ${name}` : `Delete view ${name}`)}
          dragHandleLabel={(name) => (isZh ? `拖拽排序 ${name}` : `Drag to reorder ${name}`)}
        />
      </div>

      <FilterBar
        flush
        search={{
          value: search,
          onChange: setSearch,
          placeholder: isZh
            ? '搜索客户名称、组织、客户经理、区域'
            : 'Search client, org, account manager, region',
          ariaLabel: isZh ? '搜索客户' : 'Search clients',
        }}
        fields={filterFields}
        conditions={conditions}
        onConditionsChange={(next) =>
          setConditions(
            enforceRequiredDeptConditions(
              next,
              allowedL1Keys,
              effectivePermissions,
              'clients',
            ),
          )
        }
        saveView={{
          isDirty,
          onReset: handleResetView,
          onSave: handleSaveView,
          activeCustomViewName: activeCustomView?.name,
          existingCustomNames,
          builtInNames,
          defaultName: isZh ? '自定义客户视图' : 'Custom Clients View',
        }}
        right={displayMenuNode}
      />

      {filteredRows.length === 0 ? (
        <div className={styles.emptyWrap}>
          <EmptyState
            icon={<Building2 size={20} strokeWidth={1.75} />}
            title={isZh ? '无匹配客户' : 'No clients match'}
            action={
              conditions.length > 0 || search.trim() !== '' ? (
                <Button variant="secondary" size="sm" onClick={clearFilters}>
                  {isZh ? '清除筛选' : 'Clear filters'}
                </Button>
              ) : undefined
            }
          />
        </div>
      ) : (
        <div className={styles.tableFrame}>
          <ScrollArea
            axis="vertical"
            className={styles.tableScrollWrap}
            viewportClassName={styles.tableScroll}
          >
            <div
              className={styles.tableHost}
              data-testid="clients-table-grid"
              data-density={density}
              data-gridlines={showGridlines ? 'true' : undefined}
            >
              {groupBy === 'none' ? (
                <SortableDataTable<DisplayClientTableRow>
                  key={`flat:${sortSyncEpoch}`}
                  rows={displayRows}
                  columns={tableColumns}
                  rowKey="key"
                  caption={isZh ? '客户数据表' : 'Clients Data Table'}
                  emptyMessage={isZh ? '无匹配客户' : 'No clients match'}
                  defaultSort={sortableDefaultSort}
                  onSortChange={handleTableSortChange}
                  onRowClick={(row) => openClientDetail(row.key, 'clients')}
                  itemName={{ one: isZh ? '位客户' : 'client', other: isZh ? '位客户' : 'clients' }}
                />
              ) : (
                groupedRows.map((group) => (
                  <section
                    key={group.key}
                    className={styles.groupSection}
                    data-testid="clients-table-group-row"
                    aria-label={group.label}
                  >
                    <div className={styles.groupHeader}>
                      <div className={styles.groupHeaderLeft}>
                        <span className={styles.groupTitle}>{group.label}</span>
                        <span className={styles.groupCount}>{group.rows.length}</span>
                      </div>
                      <span className={styles.groupSubtotal}>
                        {isZh ? '合同额 ' : 'Contracts '}
                        <Money value={group.subtotalContractCny} compact />
                      </span>
                    </div>
                    <SortableDataTable<DisplayClientTableRow>
                      key={`grp:${group.key}:${sortSyncEpoch}`}
                      rows={group.rows}
                      columns={tableColumns}
                      rowKey="key"
                      caption={group.label}
                      defaultSort={sortableDefaultSort}
                      onSortChange={handleTableSortChange}
                      onRowClick={(row) => openClientDetail(row.key, 'clients')}
                    />
                  </section>
                ))
              )}
            </div>
          </ScrollArea>

          <div className={styles.tableFooterBar} data-testid="clients-table-footer">
            <span className={styles.tableFooterCount}>
              {filteredRows.length} {isZh ? '家客户' : 'clients'} · {tableTotals.activeProjects}/
              {tableTotals.totalProjects} {isZh ? '在手/总项目' : 'active/total projects'}
            </span>
            <div className={styles.tableFooterMetrics}>
              <span className={styles.tableFooterItem}>
                <span className={styles.tableFooterLabel}>
                  {isZh ? '合同总额' : 'Contracts'}
                </span>
                <span className={styles.tableFooterVal}>
                  <Money value={tableTotals.contractTotal} compact />
                </span>
              </span>
              <span className={styles.tableFooterItem}>
                <span className={styles.tableFooterLabel}>
                  {isZh ? '已回款' : 'Collected'}
                </span>
                <span className={styles.tableFooterVal}>
                  {tableTotals.collectedTotal !== null ? (
                    <Money value={tableTotals.collectedTotal} compact />
                  ) : (
                    '—'
                  )}
                </span>
              </span>
              <span className={styles.tableFooterItem}>
                <span className={styles.tableFooterLabel}>
                  {isZh ? '在途回款' : 'In-Transit'}
                </span>
                <span className={styles.tableFooterVal}>
                  {tableTotals.inTransitTotal !== null ? (
                    <Money value={tableTotals.inTransitTotal} compact />
                  ) : (
                    '—'
                  )}
                </span>
              </span>
              <span className={styles.tableFooterItem}>
                <span className={styles.tableFooterLabel}>
                  {isZh ? '待收余额' : 'Receivable'}
                </span>
                <span className={styles.tableFooterVal}>
                  {tableTotals.arTotal !== null ? (
                    <Money value={tableTotals.arTotal} compact />
                  ) : (
                    '—'
                  )}
                </span>
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default ClientsTablePage;
