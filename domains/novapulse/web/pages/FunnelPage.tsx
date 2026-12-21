import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ExternalLink,
  Filter,
  GripVertical,
  Lock,
  SlidersHorizontal,
} from 'lucide-react';
import {
  deleteSavedView,
  listSavedViews,
  migrateLegacySavedViews,
  reorderSavedViews,
  upsertSavedView,
} from '@local-bi/analytics-core';
import { Badge, type BadgeTone } from '@local-bi/ui-kit/arc/badge/badge.tsx';
import {
  buildStagesFromDimension,
  deriveDefaultFunnelConfig,
  evaluateFunnel,
  type FunnelConfig,
  type FunnelProgressionMode,
  type FunnelStageResult,
  type FunnelStageRule,
} from '@local-bi/ui-kit/arc/blocks';
import {
  DrilldownModal as PlatformDrilldownModal,
  type DrilldownColumn,
  type DrilldownExportPayload,
  type DrilldownModalLabels,
} from '@local-bi/ui-kit/arc/drilldown-modal';
import { EmptyState } from '@local-bi/ui-kit/arc/empty-state/empty-state.tsx';
import { EntityRelationValue } from '@local-bi/ui-kit/arc/entity-relation';
import {
  FunnelChart,
  type FunnelSegment,
  type FunnelStage,
} from '@local-bi/ui-kit/arc/funnel-chart';
import { SavedViewTabs } from '@local-bi/ui-kit/arc/saved-view-tabs';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@local-bi/ui-kit/arc/popover/popover.tsx';
import { ScrollArea } from '@local-bi/ui-kit/arc/scroll-area';
import SegmentedControl from '@local-bi/ui-kit/arc/segmented-control/segmented-control.tsx';
import {
  buildFilterEvaluationContextFromSchema,
  buildFilterFieldsFromSchema,
  normalizeFilterCellValues,
  resolveViewerOrgNodeIds,
} from '@local-bi/ui-kit/filters';
import {
  extractRowEntityRelation,
  getLocalizedColumnLabel,
  resolveColumnEntityRelation,
  type TableColumnSchema,
  type TableDataset,
} from '@local-bi/ui-kit/table-schema';
import { stripPiiSentinel } from '@local-bi/ui-kit/privacy';
import { FilterBar } from '../components/workbench/FilterBar.tsx';
import { GlobalDateRangePicker } from '../components/workbench/GlobalDateRangePicker.tsx';
import {
  ContractField,
  Money,
  PersonField,
  ProjectField,
} from '../components/workbench/SensitiveValue.tsx';
import {
  decodeFilterConditionsParam,
  encodeFilterConditionsParam,
  pruneFilterConditionsByPermissions,
  useOptionalWorkbench,
} from '../context/workbench-context.tsx';
import { isTableIdAllowedByPermissions } from '../lib/route-state.ts';
import {
  buildNovaPulseFunnelPresets,
  clearUserFunnelViews,
  cloneFunnelConfig,
  createUserFunnelView,
  deleteUserFunnelView,
  funnelCustomViewToSavedViewPayload,
  generateCustomFunnelViewId,
  getFunnelSavedViewScope,
  isFunnelSavedViewScope,
  loadUserFunnelViews,
  reorderFunnelCustomViewsInList,
  reorderUserFunnelViews,
  resolveFunnelViewUserKey,
  savedViewRecordToFunnelCustomView,
  serializeFunnelConfig,
  updateUserFunnelView,
  type FunnelBuiltInView,
  type FunnelCustomView,
} from '../data/funnel-views-store.ts';
import { buildNovaPulseTableRegistry } from '../data/table-registry.ts';
import type { DepartmentKey, Locale } from '../data/types.ts';
import { useI18n } from '../i18n/context.tsx';
import {
  clampDepartmentScope,
  getAllowedL1KeysFromScope,
  isPageAllowed,
  projectEffectivePermissionsForPage,
} from '../lib/permissions-scope.ts';
import styles from './FunnelPage.module.css';

export interface FunnelPageProps {
  tables?: readonly TableDataset[];
  extraTables?: readonly TableDataset[];
  presets?: readonly FunnelBuiltInView[];
  initialViewId?: string;
  initialTableId?: string;
}

type FunnelAggregationChoice = 'count' | 'sum' | 'avg';
const SEGMENT_KEY_PREFIX = 'seg:';

type DrilldownTarget =
  | { readonly kind: 'stage'; readonly stageId: string }
  | { readonly kind: 'breakdown'; readonly breakdownValue: string; readonly stageId: string };

interface StagePrivacyMaskers {
  readonly privacyMask: boolean;
  readonly maskName: (value: string | null | undefined) => string;
  readonly maskProject: (value: string | null | undefined) => string;
  readonly maskContract: (value: string | null | undefined) => string;
  readonly maskText: (value: string) => string;
  readonly formatCompactCurrency: (value: number) => string;
}

function mapStatusTone(rawTone: unknown): BadgeTone {
  switch (String(rawTone ?? '').trim().toLowerCase()) {
    case 'green':
    case 'teal':
    case 'success':
      return 'success';
    case 'amber':
    case 'warning':
      return 'warning';
    case 'rose':
    case 'danger':
      return 'danger';
    case 'sky':
    case 'violet':
    case 'info':
      return 'info';
    default:
      return 'neutral';
  }
}

function toFiniteNumber(raw: unknown): number {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : 0;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return 0;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

function isCurrencyColumn(col?: TableColumnSchema | null): boolean {
  return col?.sensitive === 'money' || col?.format === 'currency';
}

function formatNumericMetric(value: number, col?: TableColumnSchema | null): string {
  if (!Number.isFinite(value)) return '0';
  if (col?.format === 'percent') return `${value.toFixed(1)}%`;
  return value.toLocaleString(undefined, { maximumFractionDigits: 2 });
}

function getLocalizedTableLabel(table: TableDataset, locale: Locale): string {
  if (locale === 'zh') return table.labelZh || table.label || table.labelEn || table.id;
  return table.labelEn || table.label || table.labelZh || table.id;
}

function getLocalizedTableTitle(table: TableDataset, locale: Locale): string {
  if (locale === 'zh') {
    return table.titleZh || table.title || table.labelZh || table.label || table.id;
  }
  return table.titleEn || table.title || table.labelEn || table.label || table.id;
}

function isUnassignedContractPlaceholder(raw: string): boolean {
  const trimmed = raw.trim();
  return trimmed === '' || trimmed === '—' || trimmed === '无合同编号' || trimmed === 'None';
}

function parseObfuscatedCompactMoney(masked: string): number {
  const clean = stripPiiSentinel(masked).replace(/[¥,\s]/g, '');
  const mult = clean.endsWith('亿')
    ? 1e8
    : clean.endsWith('万')
      ? 1e4
      : clean.endsWith('M')
        ? 1e6
        : clean.endsWith('k')
          ? 1e3
          : 1;
  const numPart = mult === 1 ? clean : clean.slice(0, -1);
  const parsed = Number(numPart);
  return Number.isFinite(parsed) ? parsed * mult : 0;
}

function maskConditionValue(
  val: string,
  col: TableColumnSchema | undefined,
  maskers: StagePrivacyMaskers,
): string {
  if (!maskers.privacyMask) return val;
  if (col?.sensitive === 'name') return maskers.maskName(val);
  if (col?.sensitive === 'project') return maskers.maskProject(val);
  if (col?.sensitive === 'contract') {
    return isUnassignedContractPlaceholder(val) ? val : maskers.maskContract(val);
  }
  if (isCurrencyColumn(col)) {
    const parsed = Number(val);
    return Number.isFinite(parsed) ? maskers.formatCompactCurrency(parsed) : maskers.maskText(val);
  }
  return maskers.maskText(val);
}

function resolveSensitivePiiKind(
  col: TableColumnSchema | null | undefined,
  rawText: string,
  privacyMask: boolean,
): 'person' | 'project' | 'contract' | undefined {
  if (!privacyMask || !col?.sensitive || !rawText) return undefined;
  if (col.sensitive === 'name') return 'person';
  if (col.sensitive === 'project') return 'project';
  if (col.sensitive === 'contract') {
    return isUnassignedContractPlaceholder(rawText) ? undefined : 'contract';
  }
  return undefined;
}

function resolveStageLabelPiiKind(
  rawLabel: string,
  stage: FunnelStageRule,
  schemaMap: ReadonlyMap<string, TableColumnSchema>,
  locale: Locale,
  privacyMask: boolean,
): 'person' | 'project' | 'contract' | undefined {
  if (!privacyMask || !rawLabel) return undefined;
  for (const cond of stage.conditions) {
    const col = schemaMap.get(cond.field);
    const kind = resolveSensitivePiiKind(col, rawLabel, privacyMask);
    if (!kind || !col) continue;
    const matchesValue = cond.values.some(
      (v) => v === rawLabel || (col.formatValue ? col.formatValue(v, locale) === rawLabel : false),
    );
    if (matchesValue) return kind;
  }
  return undefined;
}

function maskStageLabelText(
  rawLabel: string,
  stage: FunnelStageRule,
  schemaMap: ReadonlyMap<string, TableColumnSchema>,
  locale: Locale,
  maskers: StagePrivacyMaskers,
): string {
  if (!maskers.privacyMask || !rawLabel) return rawLabel;
  for (const cond of stage.conditions) {
    const col = schemaMap.get(cond.field);
    if (
      col?.sensitive !== 'name' &&
      col?.sensitive !== 'project' &&
      col?.sensitive !== 'contract'
    ) {
      continue;
    }
    const matchesValue = cond.values.some(
      (v) => v === rawLabel || (col.formatValue ? col.formatValue(v, locale) === rawLabel : false),
    );
    if (matchesValue) {
      return maskConditionValue(rawLabel, col, maskers);
    }
  }
  return maskers.maskText(rawLabel);
}

function getLocalizedStageLabel(stage: FunnelStageRule, locale: Locale): string {
  if (locale === 'zh') return stage.labelZh || stage.label || stage.labelEn || stage.id;
  return stage.labelEn || stage.label || stage.labelZh || stage.id;
}

function inferStageField(config: FunnelConfig): string | null {
  if (config.stageField) return config.stageField;
  for (const stage of config.stages) {
    const firstField = stage.conditions[0]?.field;
    if (firstField) return firstField;
  }
  return null;
}

function normalizeGenericFunnelConfig(config: FunnelConfig): FunnelConfig {
  const cloned = cloneFunnelConfig(config);
  const isValueAgg = (cloned.valueAgg === 'sum' || cloned.valueAgg === 'avg') && Boolean(cloned.valueField);
  return {
    ...cloned,
    stageField: inferStageField(cloned),
    entityKeyField: null,
    countMode: 'row_count',
    valueAgg: isValueAgg ? cloned.valueAgg : 'none',
    valueField: isValueAgg ? cloned.valueField : null,
    metricBasis: isValueAgg ? 'value' : 'count',
  };
}

function normalizeConfigForSchema(
  config: FunnelConfig,
  schemaMap: ReadonlyMap<string, TableColumnSchema>,
): FunnelConfig {
  const normalized = normalizeGenericFunnelConfig(config);
  const rawStageField = inferStageField(normalized);
  const validStageField =
    rawStageField && (schemaMap.size === 0 || schemaMap.has(rawStageField))
      ? rawStageField
      : null;
  const statCol =
    normalized.valueField && (schemaMap.size === 0 || schemaMap.has(normalized.valueField))
      ? (schemaMap.get(normalized.valueField) ?? null)
      : null;
  const hasValidStatField =
    (normalized.valueAgg === 'sum' || normalized.valueAgg === 'avg') &&
    Boolean(normalized.valueField) &&
    (schemaMap.size === 0 || Boolean(statCol && statCol.type === 'number'));
  return {
    ...normalized,
    stageField: validStageField,
    entityKeyField: null,
    countMode: 'row_count',
    valueAgg: hasValidStatField ? normalized.valueAgg : 'none',
    valueField: hasValidStatField ? normalized.valueField : null,
    metricBasis: hasValidStatField ? 'value' : 'count',
  };
}

function reorderStages(stages: readonly FunnelStageRule[], fromIdx: number, toIdx: number): FunnelStageRule[] {
  if (
    fromIdx === toIdx ||
    fromIdx < 0 ||
    toIdx < 0 ||
    fromIdx >= stages.length ||
    toIdx >= stages.length
  ) {
    return [...stages];
  }
  const next = [...stages];
  const [moved] = next.splice(fromIdx, 1);
  if (!moved) return [...stages];
  next.splice(toIdx, 0, moved);
  return next;
}

function getOwnTable(
  tablesById: Readonly<Record<string, TableDataset>>,
  id: string | null | undefined,
): TableDataset | undefined {
  if (!id || !Object.prototype.hasOwnProperty.call(tablesById, id)) {
    return undefined;
  }
  return tablesById[id];
}

function buildNullProtoTablesById(
  entries: readonly TableDataset[],
): Record<string, TableDataset> {
  const map: Record<string, TableDataset> = Object.create(null);
  for (const tbl of entries) {
    map[tbl.id] = tbl;
  }
  return map;
}

function resolveInitialViewState(params: {
  tables: readonly TableDataset[];
  tablesById: Readonly<Record<string, TableDataset>>;
  presets: readonly FunnelBuiltInView[];
  customViews: readonly FunnelCustomView[];
  initialViewId?: string;
  initialTableId?: string;
  hasCustomTablesProp: boolean;
  locale: Locale;
}): {
  activeViewId: string | null;
  config: FunnelConfig;
  baseConfig: FunnelConfig;
} {
  const {
    tables,
    tablesById,
    presets,
    customViews,
    initialViewId,
    initialTableId,
    hasCustomTablesProp,
    locale,
  } = params;

  if (initialViewId) {
    const presetMatch = presets.find((p) => p.id === initialViewId && getOwnTable(tablesById, p.tableId));
    if (presetMatch) {
      const normalized = normalizeGenericFunnelConfig(presetMatch.config);
      return {
        activeViewId: presetMatch.id,
        config: normalized,
        baseConfig: cloneFunnelConfig(normalized),
      };
    }
    const customMatch = customViews.find((v) => v.id === initialViewId && getOwnTable(tablesById, v.tableId));
    if (customMatch) {
      const normalized = normalizeGenericFunnelConfig(customMatch.config);
      return {
        activeViewId: customMatch.id,
        config: normalized,
        baseConfig: cloneFunnelConfig(normalized),
      };
    }
  }

  const matchedInitialTable = getOwnTable(tablesById, initialTableId);
  if (initialTableId && matchedInitialTable) {
    const presetForTable = presets.find((p) => p.tableId === initialTableId);
    if (presetForTable) {
      const normalized = normalizeGenericFunnelConfig(presetForTable.config);
      return {
        activeViewId: presetForTable.id,
        config: normalized,
        baseConfig: cloneFunnelConfig(normalized),
      };
    }
    const derived = normalizeGenericFunnelConfig(
      deriveDefaultFunnelConfig(matchedInitialTable, locale),
    );
    return { activeViewId: null, config: derived, baseConfig: cloneFunnelConfig(derived) };
  }

  if (!hasCustomTablesProp) {
    const firstPreset = presets.find((p) => getOwnTable(tablesById, p.tableId));
    if (firstPreset) {
      const normalized = normalizeGenericFunnelConfig(firstPreset.config);
      return {
        activeViewId: firstPreset.id,
        config: normalized,
        baseConfig: cloneFunnelConfig(normalized),
      };
    }
  }

  const firstTable = tables[0];
  if (firstTable) {
    const presetForFirst = presets.find((p) => p.tableId === firstTable.id);
    if (presetForFirst) {
      const normalized = normalizeGenericFunnelConfig(presetForFirst.config);
      return {
        activeViewId: presetForFirst.id,
        config: normalized,
        baseConfig: cloneFunnelConfig(normalized),
      };
    }
    const derived = normalizeGenericFunnelConfig(deriveDefaultFunnelConfig(firstTable, locale));
    return { activeViewId: null, config: derived, baseConfig: cloneFunnelConfig(derived) };
  }

  const fallback: FunnelConfig = {
    tableId: '',
    stageField: null,
    entityKeyField: null,
    countMode: 'row_count',
    valueField: null,
    valueAgg: 'none',
    progressionMode: 'cumulative_from_previous',
    stages: [],
    breakdownDimension: null,
    globalFilters: [],
    metricBasis: 'count',
  };
  return { activeViewId: null, config: fallback, baseConfig: cloneFunnelConfig(fallback) };
}

export function FunnelPage({
  tables: propTables,
  extraTables,
  presets: propPresets,
  initialViewId,
  initialTableId,
}: FunnelPageProps = {}) {
  const wb = useOptionalWorkbench();
  const {
    locale,
    t,
    privacyMask,
    maskContract,
    maskProject,
    maskName,
    maskText,
    formatCompactCurrency,
    formatDate,
    maskTooltip,
  } = useI18n();
  const isZh = locale === 'zh';

  const resolvedDateRange = wb ? wb.resolvePageDateRange('ytd') : null;
  const activeStartDate = resolvedDateRange?.range.startDate || '';
  const activeEndDate = resolvedDateRange?.range.endDate || '';

  const wbDepartmentOptions = wb?.departmentOptions;
  const wbEffectivePermissions = wb?.effectivePermissions;
  const wbDepartmentScope = wb?.departmentScope;
  const wbDataset = wb?.dataset;
  const wbRole = wb?.role;
  const wbDatasetDateBounds = wb?.datasetDateBounds;
  const wbProjectPhaseOptions = wb?.projectPhaseOptions;
  const wbGetDepartmentLabel = wb?.getDepartmentLabel;
  const wbAuthzReady = wb?.authzReady;
  const wbIsAuthenticated = wb?.isAuthenticated;
  const wbDetailScope = wb?.detailScope;
  const wbCanDrilldown = wb?.canDrilldown;
  const wbAllowedDetailDeptKeys = wb?.allowedDetailDeptKeys;
  const wbAllowPeriodExpenseDetail = wb?.allowPeriodExpenseDetail;

  const departmentOptions = useMemo(
    () => (wbDepartmentOptions ? [...wbDepartmentOptions] : []),
    [wbDepartmentOptions],
  );
  const allowedL1Keys = useMemo(
    () =>
      wbEffectivePermissions
        ? getAllowedL1KeysFromScope(departmentOptions, wbEffectivePermissions, 'funnel')
        : [],
    [wbEffectivePermissions, departmentOptions],
  );
  const effectiveDept: DepartmentKey | 'all' = useMemo(
    () =>
      wbDepartmentScope !== undefined && wbEffectivePermissions
        ? clampDepartmentScope(
            wbDepartmentScope,
            departmentOptions,
            wbEffectivePermissions,
            'funnel',
          )
        : 'all',
    [wbDepartmentScope, wbEffectivePermissions, departmentOptions],
  );
  const pageScopedPermissions = useMemo(
    () =>
      wbEffectivePermissions
        ? projectEffectivePermissionsForPage(wbEffectivePermissions, 'funnel')
        : undefined,
    [wbEffectivePermissions],
  );

  const registry = useMemo(() => {
    if (propTables) {
      const merged: TableDataset[] = [...propTables];
      for (const extra of extraTables ?? []) {
        if (!merged.some((tbl) => tbl.id === extra.id)) {
          merged.push(extra);
        }
      }
      return {
        tables: merged,
        tablesById: buildNullProtoTablesById(merged),
      };
    }
    if (
      !wbDataset ||
      !wbRole ||
      !wbDatasetDateBounds ||
      !wbProjectPhaseOptions ||
      !wbGetDepartmentLabel
    ) {
      return {
        tables: [] as TableDataset[],
        tablesById: Object.create(null) as Record<string, TableDataset>,
      };
    }
    return buildNovaPulseTableRegistry({
      dataset: wbDataset,
      effectivePermissions: pageScopedPermissions,
      allowedL1Keys,
      departmentOptions,
      departmentScope: effectiveDept,
      role: wbRole,
      dateRange: { startDate: activeStartDate, endDate: activeEndDate },
      datasetDateBounds: wbDatasetDateBounds,
      locale,
      projectPhaseOptions: wbProjectPhaseOptions,
      getDepartmentLabel: wbGetDepartmentLabel,
      authz: {
        authzReady: wbAuthzReady ?? false,
        isAuthenticated: wbIsAuthenticated ?? false,
        detailScope: wbDetailScope ?? 'denied',
        canDrilldown: wbCanDrilldown ?? false,
        allowedDetailDeptKeys: wbAllowedDetailDeptKeys ?? [],
        allowPeriodExpenseDetail: wbAllowPeriodExpenseDetail ?? false,
      },
      includeLifecycleDataset: true,
      extraTables,
    });
  }, [
    propTables,
    extraTables,
    wbDataset,
    wbRole,
    wbDatasetDateBounds,
    wbProjectPhaseOptions,
    wbGetDepartmentLabel,
    wbAuthzReady,
    wbIsAuthenticated,
    wbDetailScope,
    wbCanDrilldown,
    wbAllowedDetailDeptKeys,
    wbAllowPeriodExpenseDetail,
    pageScopedPermissions,
    allowedL1Keys,
    departmentOptions,
    effectiveDept,
    activeStartDate,
    activeEndDate,
    locale,
  ]);

  const allTables = registry.tables;
  const tablesById = registry.tablesById;
  const allowedTableIdsKey = useMemo(
    () =>
      allTables
        .map((tbl) => tbl.id)
        .sort()
        .join('\u0000'),
    [allTables],
  );
  const allowedTableIds = useMemo(
    () => new Set(allowedTableIdsKey ? allowedTableIdsKey.split('\u0000') : []),
    [allowedTableIdsKey],
  );

  const allPresets = useMemo(() => {
    const raw = propPresets
      ? propPresets
      : !propTables
        ? buildNovaPulseFunnelPresets({ includeLifecycle: true })
        : [];
    return raw.filter((preset) => Boolean(getOwnTable(tablesById, preset.tableId)));
  }, [propPresets, propTables, tablesById]);

  const userKey = useMemo(
    () => resolveFunnelViewUserKey(wb?.authUser, wb?.currentUser),
    [wb?.authUser, wb?.currentUser],
  );
  const isDbBacked = Boolean(wb?.isAuthenticated && !wb?.isGuest);
  const savedViewsFetchImpl = wb?.fetchProtected ?? wb?.fetchImpl;
  const savedViewsApiBaseUrl = wb?.fetchProtected ? undefined : wb?.apiBaseUrl;
  const reorderSeqRef = useRef(0);
  const reorderRollbackBaseRef = useRef<FunnelCustomView[] | null>(null);
  const mutationSeqRef = useRef(0);

  const [allCustomViews, setAllCustomViews] = useState<FunnelCustomView[]>(() =>
    isDbBacked ? [] : loadUserFunnelViews(userKey),
  );
  const [customViewsHydrated, setCustomViewsHydrated] = useState<boolean>(() => !isDbBacked);
  const customViews = useMemo(
    () => allCustomViews.filter((view) => allowedTableIds.has(view.tableId)),
    [allCustomViews, allowedTableIds],
  );

  useEffect(() => {
    reorderRollbackBaseRef.current = null;
    if (!isDbBacked) {
      setAllCustomViews(loadUserFunnelViews(userKey));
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

        const remoteFunnelRecords = remoteRes.data.filter((record) =>
          isFunnelSavedViewScope(record.scope),
        );
        const legacyViews = loadUserFunnelViews(userKey);

        let authoritativeRecords: readonly (typeof remoteFunnelRecords)[number][] =
          remoteFunnelRecords;
        if (legacyViews.length > 0) {
          const migrated = await migrateLegacySavedViews({
            legacyItems: legacyViews.map((view) => ({
              id: view.id,
              ...funnelCustomViewToSavedViewPayload(view),
            })),
            existingRemoteViews: remoteFunnelRecords,
            clearLegacy: () => clearUserFunnelViews(userKey),
            apiBaseUrl: savedViewsApiBaseUrl,
            fetchImpl: savedViewsFetchImpl,
          });
          if (cancelled || mutationSeqRef.current !== syncStartMutationSeq) {
            return;
          }
          authoritativeRecords = migrated.views;
        }

        const parsedViews: FunnelCustomView[] = [];
        for (const record of authoritativeRecords) {
          const parsed = savedViewRecordToFunnelCustomView(record);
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

  const funnelLocationSearch = wb?.locationSearch ?? '';
  const setFunnelRouteQueryParams = wb?.setRouteQueryParams;
  const funnelUrlParams = useMemo(
    () => new URLSearchParams(funnelLocationSearch),
    [funnelLocationSearch],
  );
  const urlTableIdParam = funnelUrlParams.get('table')?.trim() || undefined;
  const urlViewIdParam = funnelUrlParams.get('view')?.trim() || undefined;
  const effectiveInitialTableId =
    urlTableIdParam && getOwnTable(tablesById, urlTableIdParam) ? urlTableIdParam : initialTableId;
  const effectiveInitialViewId = urlViewIdParam ?? initialViewId;

  const [initialResolved] = useState(() => {
    const resolved = resolveInitialViewState({
      tables: allTables,
      tablesById,
      presets: allPresets,
      customViews,
      initialViewId: effectiveInitialViewId,
      initialTableId: effectiveInitialTableId,
      hasCustomTablesProp: Boolean(propTables),
      locale,
    });
    if (!wb || propTables) return resolved;
    const params = new URLSearchParams(funnelLocationSearch);
    let nextConfig: FunnelConfig = cloneFunnelConfig(resolved.config);
    const modeParam = params.get('mode')?.trim();
    if (
      modeParam === 'cumulative_from_previous' ||
      modeParam === 'independent'
    ) {
      nextConfig = { ...nextConfig, progressionMode: modeParam };
    }
    const breakdownParam = params.get('breakdown')?.trim();
    if (breakdownParam) {
      const tbl = getOwnTable(tablesById, nextConfig.tableId);
      if (!tbl || tbl.schema.some((c) => c.id === breakdownParam)) {
        nextConfig = { ...nextConfig, breakdownDimension: breakdownParam };
      }
    }
    const aggParam = params.get('agg')?.trim();
    const valFieldParam = params.get('valField')?.trim();
    if (aggParam === 'sum' || aggParam === 'avg') {
      nextConfig = {
        ...nextConfig,
        valueAgg: aggParam,
        valueField: valFieldParam || nextConfig.valueField,
        metricBasis: 'value',
      };
    } else if (aggParam === 'count') {
      nextConfig = {
        ...nextConfig,
        valueAgg: 'none',
        valueField: null,
        metricBasis: 'count',
      };
    }
    const rawFilters = decodeFilterConditionsParam(params.get('filters'));
    if (rawFilters.length > 0) {
      const tbl = getOwnTable(tablesById, nextConfig.tableId);
      const schemaFields = tbl?.schema.length
        ? new Set(tbl.schema.map((col) => col.id))
        : undefined;
      nextConfig = {
        ...nextConfig,
        globalFilters: wb.effectivePermissionsReady
          ? pruneFilterConditionsByPermissions(rawFilters, {
              route: 'funnel',
              effectivePermissions: wbEffectivePermissions,
              allowedL1Keys,
              supportedFields: schemaFields,
              visiblePersonKeys: wb.visibleEntityFilterSets?.visiblePersonKeys,
              visibleProjectContracts: wb.visibleEntityFilterSets?.visibleProjectContracts,
              visibleProjectNames: wb.visibleEntityFilterSets?.visibleProjectNames,
              visibleClientKeys: wb.visibleEntityFilterSets?.visibleClientKeys,
              visibleDepartmentKeys: wb.visibleEntityFilterSets?.visibleDepartmentKeys,
              allowPeriodExpenseDetail: wb.allowPeriodExpenseDetail,
            }).conditions
          : rawFilters,
      };
    }
    return {
      activeViewId: resolved.activeViewId,
      config: nextConfig,
      baseConfig: resolved.baseConfig,
    };
  });

  const [activeViewId, setActiveViewId] = useState<string | null>(initialResolved.activeViewId);
  const [config, setConfig] = useState<FunnelConfig>(initialResolved.config);
  const [baseConfig, setBaseConfig] = useState<FunnelConfig>(initialResolved.baseConfig);
  const initialCustomViewAppliedRef = useRef<boolean>(
    !effectiveInitialViewId || initialResolved.activeViewId === effectiveInitialViewId,
  );
  const [chartView, setChartView] = useState<string>(() => {
    const rawChart = funnelUrlParams.get('chartView')?.trim();
    if (rawChart === 'split' || rawChart === 'total') return rawChart;
    return initialResolved.config.breakdownDimension ? 'split' : 'total';
  });
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [draggingStageIdx, setDraggingStageIdx] = useState<number | null>(null);
  const [dropTargetIdx, setDropTargetIdx] = useState<number | null>(null);
  const [searchQuery, setSearchQuery] = useState(() => funnelUrlParams.get('q') ?? '');
  const [drilldownTarget, setDrilldownTarget] = useState<DrilldownTarget | null>(null);
  const [modalSearchQuery, setModalSearchQuery] = useState('');

  // Immediately scrub unauthorized ?table= from URL
  useEffect(() => {
    if (!wb || propTables || allTables.length === 0 || !setFunnelRouteQueryParams) return;
    if (urlTableIdParam && !allowedTableIds.has(urlTableIdParam)) {
      setFunnelRouteQueryParams(
        {
          table: null,
          view: null,
          filters: null,
          stageField: null,
          breakdown: null,
          valField: null,
        },
        { route: 'funnel' },
      );
    }
  }, [allTables.length, allowedTableIds, propTables, setFunnelRouteQueryParams, urlTableIdParam, wb]);

  const lastFunnelUrlSigRef = useRef<string | null>(null);

  useEffect(() => {
    if (!wb || propTables || allTables.length === 0) return;
    const params = new URLSearchParams(funnelLocationSearch);
    const sig = JSON.stringify([
      params.get('table') ?? '',
      params.get('view') ?? '',
      params.get('mode') ?? '',
      params.get('breakdown') ?? '',
      params.get('agg') ?? '',
      params.get('valField') ?? '',
      params.get('chartView') ?? '',
      params.get('q') ?? '',
      params.get('filters') ?? '',
    ]);
    if (lastFunnelUrlSigRef.current === null) {
      lastFunnelUrlSigRef.current = sig;
      return;
    }
    if (sig === lastFunnelUrlSigRef.current) return;
    lastFunnelUrlSigRef.current = sig;

    const reqTable = params.get('table')?.trim() || undefined;
    const reqView = params.get('view')?.trim() || undefined;
    const resolved = resolveInitialViewState({
      tables: allTables,
      tablesById,
      presets: allPresets,
      customViews,
      initialViewId: reqView,
      initialTableId: reqTable && getOwnTable(tablesById, reqTable) ? reqTable : undefined,
      hasCustomTablesProp: false,
      locale,
    });
    let nextConfig: FunnelConfig = cloneFunnelConfig(resolved.config);
    const modeParam = params.get('mode')?.trim();
    if (
      modeParam === 'cumulative_from_previous' ||
      modeParam === 'independent'
    ) {
      nextConfig = { ...nextConfig, progressionMode: modeParam };
    }
    const breakdownParam = params.get('breakdown')?.trim();
    if (breakdownParam) {
      const tbl = getOwnTable(tablesById, nextConfig.tableId);
      if (!tbl || tbl.schema.some((c) => c.id === breakdownParam)) {
        nextConfig = { ...nextConfig, breakdownDimension: breakdownParam };
      }
    }
    const aggParam = params.get('agg')?.trim();
    const valFieldParam = params.get('valField')?.trim();
    if (aggParam === 'sum' || aggParam === 'avg') {
      nextConfig = {
        ...nextConfig,
        valueAgg: aggParam,
        valueField: valFieldParam || nextConfig.valueField,
        metricBasis: 'value',
      };
    } else if (aggParam === 'count') {
      nextConfig = {
        ...nextConfig,
        valueAgg: 'none',
        valueField: null,
        metricBasis: 'count',
      };
    }
    const rawFilters = decodeFilterConditionsParam(params.get('filters'));
    if (rawFilters.length > 0) {
      const tbl = getOwnTable(tablesById, nextConfig.tableId);
      const schemaFields = tbl?.schema.length
        ? new Set(tbl.schema.map((col) => col.id))
        : undefined;
      nextConfig = {
        ...nextConfig,
        globalFilters: wb.effectivePermissionsReady
          ? pruneFilterConditionsByPermissions(rawFilters, {
              route: 'funnel',
              effectivePermissions: wbEffectivePermissions,
              allowedL1Keys,
              supportedFields: schemaFields,
              visiblePersonKeys: wb.visibleEntityFilterSets?.visiblePersonKeys,
              visibleProjectContracts: wb.visibleEntityFilterSets?.visibleProjectContracts,
              visibleProjectNames: wb.visibleEntityFilterSets?.visibleProjectNames,
              visibleClientKeys: wb.visibleEntityFilterSets?.visibleClientKeys,
              visibleDepartmentKeys: wb.visibleEntityFilterSets?.visibleDepartmentKeys,
              allowPeriodExpenseDetail: wb.allowPeriodExpenseDetail,
            }).conditions
          : rawFilters,
      };
    }
    setActiveViewId(resolved.activeViewId);
    setConfig(nextConfig);
    setBaseConfig(resolved.baseConfig);
    const rawChart = params.get('chartView')?.trim();
    setChartView(
      rawChart === 'split' || rawChart === 'total'
        ? rawChart
        : nextConfig.breakdownDimension
          ? 'split'
          : 'total',
    );
    setSearchQuery(params.get('q') ?? '');
  }, [
    allPresets,
    allTables,
    allowedL1Keys,
    customViews,
    funnelLocationSearch,
    locale,
    propTables,
    tablesById,
    wb,
    wbEffectivePermissions,
  ]);

  // Re-prune active Funnel filter conditions once permissions / visible entity sets become ready
  useEffect(() => {
    if (!wb || propTables || !wb.effectivePermissionsReady) return;
    const tbl = getOwnTable(tablesById, config.tableId);
    const schemaFields = tbl?.schema.length
      ? new Set(tbl.schema.map((col) => col.id))
      : undefined;
    setConfig((prev) => {
      if (prev.globalFilters.length === 0) return prev;
      const res = pruneFilterConditionsByPermissions(prev.globalFilters, {
        route: 'funnel',
        effectivePermissions: wbEffectivePermissions,
        allowedL1Keys,
        supportedFields: schemaFields,
        visiblePersonKeys: wb.visibleEntityFilterSets?.visiblePersonKeys,
        visibleProjectContracts: wb.visibleEntityFilterSets?.visibleProjectContracts,
        visibleProjectNames: wb.visibleEntityFilterSets?.visibleProjectNames,
        visibleClientKeys: wb.visibleEntityFilterSets?.visibleClientKeys,
        visibleDepartmentKeys: wb.visibleEntityFilterSets?.visibleDepartmentKeys,
        allowPeriodExpenseDetail: wb.allowPeriodExpenseDetail,
      });
      return res.pruned ? { ...prev, globalFilters: res.conditions } : prev;
    });
  }, [
    allowedL1Keys,
    config.tableId,
    propTables,
    tablesById,
    wb,
    wbEffectivePermissions,
  ]);

  useEffect(() => {
    if (!wb || propTables || !setFunnelRouteQueryParams || !config.tableId) return;
    if (wb.isAuthenticated && !wb.effectivePermissionsReady) return;
    if (isDbBacked && !customViewsHydrated && Boolean(urlViewIdParam)) return;
    const defaultView = resolveInitialViewState({
      tables: allTables,
      tablesById,
      presets: allPresets,
      customViews,
      hasCustomTablesProp: false,
      locale,
    });
    const isSelectedTableAuthorized = isTableIdAllowedByPermissions(
      config.tableId,
      wbEffectivePermissions,
    );
    const tableParam =
      !isSelectedTableAuthorized || config.tableId === defaultView.config.tableId
        ? null
        : config.tableId;
    const viewParam =
      !isSelectedTableAuthorized || activeViewId === defaultView.activeViewId
        ? null
        : activeViewId;
    const modeParam = !isSelectedTableAuthorized
      ? null
      : config.progressionMode === baseConfig.progressionMode
        ? null
        : config.progressionMode;
    const breakdownParam = !isSelectedTableAuthorized
      ? null
      : (config.breakdownDimension ?? null) === (baseConfig.breakdownDimension ?? null)
        ? null
        : (config.breakdownDimension ?? null);
    const curAgg =
      config.valueAgg === 'sum' || config.valueAgg === 'avg' ? config.valueAgg : 'count';
    const baseAgg =
      baseConfig.valueAgg === 'sum' || baseConfig.valueAgg === 'avg'
        ? baseConfig.valueAgg
        : 'count';
    const aggParam = !isSelectedTableAuthorized ? null : curAgg === baseAgg ? null : curAgg;
    const valFieldParam =
      !isSelectedTableAuthorized
        ? null
        : curAgg !== 'count' && config.valueField !== baseConfig.valueField
          ? (config.valueField ?? null)
          : null;
    const defaultChartView = config.breakdownDimension ? 'split' : 'total';
    const chartViewParam = !isSelectedTableAuthorized
      ? null
      : chartView === defaultChartView
        ? null
        : chartView;
    const qParam = searchQuery.trim() ? searchQuery : null;
    const baseFiltersEncoded = encodeFilterConditionsParam(baseConfig.globalFilters);
    const curFiltersEncoded = encodeFilterConditionsParam(config.globalFilters);
    const filtersParam = !isSelectedTableAuthorized
      ? null
      : curFiltersEncoded === baseFiltersEncoded
        ? null
        : curFiltersEncoded;

    const nextSig = JSON.stringify([
      tableParam ?? '',
      viewParam ?? '',
      modeParam ?? '',
      breakdownParam ?? '',
      aggParam ?? '',
      valFieldParam ?? '',
      chartViewParam ?? '',
      qParam ?? '',
      filtersParam ?? '',
    ]);
    if (nextSig === lastFunnelUrlSigRef.current) return;
    lastFunnelUrlSigRef.current = nextSig;
    setFunnelRouteQueryParams(
      {
        table: tableParam,
        view: viewParam,
        mode: modeParam,
        breakdown: breakdownParam,
        agg: aggParam,
        valField: valFieldParam,
        chartView: chartViewParam,
        q: qParam,
        filters: filtersParam,
      },
      { route: 'funnel' },
    );
  }, [
    activeViewId,
    allPresets,
    allTables,
    baseConfig,
    chartView,
    config,
    customViews,
    customViewsHydrated,
    isDbBacked,
    locale,
    propTables,
    searchQuery,
    setFunnelRouteQueryParams,
    tablesById,
    urlViewIdParam,
    wb,
    wbEffectivePermissions,
  ]);

  useEffect(() => {
    if (!effectiveInitialViewId || initialCustomViewAppliedRef.current) return;
    const customMatch = customViews.find(
      (v) => v.id === effectiveInitialViewId && Boolean(getOwnTable(tablesById, v.tableId)),
    );
    if (!customMatch) return;
    initialCustomViewAppliedRef.current = true;
    const normalized = normalizeGenericFunnelConfig(customMatch.config);
    setActiveViewId(customMatch.id);
    setConfig(normalized);
    setBaseConfig(cloneFunnelConfig(normalized));
    setChartView(normalized.breakdownDimension ? 'split' : 'total');
  }, [effectiveInitialViewId, customViews, tablesById]);

  useEffect(() => {
    if (!allTables.length) return;
    if (config.tableId && getOwnTable(tablesById, config.tableId)) return;
    const next = resolveInitialViewState({
      tables: allTables,
      tablesById,
      presets: allPresets,
      customViews,
      initialViewId,
      initialTableId,
      hasCustomTablesProp: Boolean(propTables),
      locale,
    });
    setActiveViewId(next.activeViewId);
    setConfig(next.config);
    setBaseConfig(next.baseConfig);
    setChartView(next.config.breakdownDimension ? 'split' : 'total');
  }, [
    allTables,
    tablesById,
    config.tableId,
    allPresets,
    customViews,
    initialViewId,
    initialTableId,
    propTables,
    locale,
  ]);

  const activeTable = getOwnTable(tablesById, config.tableId) ?? allTables[0] ?? null;

  const activePreset = useMemo(
    () => (activeViewId ? allPresets.find((p) => p.id === activeViewId) ?? null : null),
    [activeViewId, allPresets],
  );
  const activeCustomView = useMemo(
    () => (activeViewId ? customViews.find((v) => v.id === activeViewId) ?? null : null),
    [activeViewId, customViews],
  );

  const presetsForActiveTable = useMemo(
    () => (activeTable ? allPresets.filter((p) => p.tableId === activeTable.id) : []),
    [allPresets, activeTable],
  );
  const customViewsForActiveTable = useMemo(
    () => (activeTable ? customViews.filter((v) => v.tableId === activeTable.id) : []),
    [customViews, activeTable],
  );

  const activeSchemaMap = useMemo(() => {
    const map = new Map<string, TableColumnSchema>();
    for (const col of activeTable?.schema ?? []) {
      map.set(col.id, col);
    }
    return map;
  }, [activeTable]);

  const schemaMapsByTableId = useMemo(() => {
    const outer = new Map<string, ReadonlyMap<string, TableColumnSchema>>();
    for (const tbl of allTables) {
      outer.set(tbl.id, new Map(tbl.schema.map((col) => [col.id, col])));
    }
    return outer;
  }, [allTables]);

  const getSchemaMapForStage = (stageTableId?: string): ReadonlyMap<string, TableColumnSchema> =>
    (stageTableId ? schemaMapsByTableId.get(stageTableId) : undefined) ?? activeSchemaMap;

  const stagePrivacyMaskers = useMemo<StagePrivacyMaskers>(
    () => ({
      privacyMask,
      maskName,
      maskProject,
      maskContract,
      maskText,
      formatCompactCurrency,
    }),
    [privacyMask, maskName, maskProject, maskContract, maskText, formatCompactCurrency],
  );

  const schemaFilterFields = useMemo(
    () =>
      activeTable
        ? buildFilterFieldsFromSchema(activeTable.schema, activeTable.rows, { locale })
        : [],
    [activeTable, locale],
  );

  const stageDimensionColumns = useMemo(
    () => (activeTable?.schema ?? []).filter((col) => col.isDimension && !col.isDateField),
    [activeTable],
  );
  const numericMeasureColumns = useMemo(
    () => (activeTable?.schema ?? []).filter((col) => col.type === 'number'),
    [activeTable],
  );

  const effectiveConfig = useMemo<FunnelConfig>(
    () => normalizeConfigForSchema(config, activeSchemaMap),
    [config, activeSchemaMap],
  );
  const normalizedBaseConfig = useMemo<FunnelConfig>(
    () => normalizeConfigForSchema(baseConfig, activeSchemaMap),
    [baseConfig, activeSchemaMap],
  );
  const activeStageField = effectiveConfig.stageField ?? '';
  const activeAggChoice: FunnelAggregationChoice =
    effectiveConfig.valueAgg === 'sum' || effectiveConfig.valueAgg === 'avg'
      ? effectiveConfig.valueAgg
      : 'count';
  const statCol =
    activeAggChoice !== 'count' && effectiveConfig.valueField
      ? activeSchemaMap.get(effectiveConfig.valueField) ?? null
      : null;
  const isValueAgg = activeAggChoice !== 'count' && Boolean(statCol);

  const formatRawCellForSearchAndSort = (
    row: Record<string, unknown>,
    col: TableColumnSchema,
  ): string => {
    const raw = row[col.id];
    if (raw === null || raw === undefined) return '';
    if (col.sensitive === 'contract') {
      const text = String(raw);
      if (isUnassignedContractPlaceholder(text)) return text;
      return privacyMask ? maskContract(text) : text;
    }
    if (col.sensitive === 'project') {
      const text = String(raw);
      return privacyMask ? maskProject(text) : text;
    }
    if (col.sensitive === 'name') {
      const text = String(raw);
      return privacyMask ? maskName(text) : text;
    }
    if (isCurrencyColumn(col)) {
      const num = toFiniteNumber(raw);
      return privacyMask ? formatCompactCurrency(num) : String(num);
    }
    if (col.format === 'date' || col.type === 'date') {
      const text = String(raw);
      return text ? formatDate(text) : '';
    }
    if (col.formatValue) {
      const formatted = col.formatValue(raw, locale);
      return privacyMask ? maskText(formatted) : formatted;
    }
    if (Array.isArray(raw)) {
      const joined = normalizeFilterCellValues(raw).join(', ');
      return privacyMask ? maskText(joined) : joined;
    }
    const text = String(raw);
    return privacyMask ? maskText(text) : text;
  };

  const searchScopedTablesById = useMemo<Readonly<Record<string, TableDataset>>>(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query || !activeTable) return tablesById;
    const searchableCols = activeTable.schema.filter((col) => !col.hiddenInDrilldown);
    const cols = searchableCols.length > 0 ? searchableCols : activeTable.schema;
    const filteredRows = activeTable.rows.filter((row) =>
      cols.some((col) => formatRawCellForSearchAndSort(row, col).toLowerCase().includes(query)),
    );
    const nextMap: Record<string, TableDataset> = Object.assign(
      Object.create(null) as Record<string, TableDataset>,
      tablesById,
    );
    nextMap[activeTable.id] = {
      ...activeTable,
      rows: filteredRows,
    };
    return nextMap;
  }, [
    tablesById,
    activeTable,
    searchQuery,
    privacyMask,
    locale,
    formatCompactCurrency,
    formatDate,
    maskContract,
    maskProject,
    maskName,
    maskText,
  ]);

  const stageAccessDeniedById = activeTable?.stageAccessDeniedById;

  const viewerOrgNodeIds = useMemo(() => {
    const rawDeptId = wb?.authUser?.departmentId?.trim() ?? '';
    const isRealDeptId =
      Boolean(rawDeptId) && rawDeptId !== 'dept_root' && rawDeptId !== 'dept_external';
    const activeOrgNodes = activeTable
      ? (buildFilterEvaluationContextFromSchema(activeTable.schema).orgNodes ?? [])
      : [];
    return resolveViewerOrgNodeIds(
      {
        nodeId: isRealDeptId ? rawDeptId : undefined,
        label: wb?.authUser?.departmentName,
        ancestorIds: wb?.authUser?.ancestorDeptIds,
      },
      activeOrgNodes,
    );
  }, [
    activeTable,
    wb?.authUser?.ancestorDeptIds,
    wb?.authUser?.departmentId,
    wb?.authUser?.departmentName,
  ]);

  const evaluation = useMemo(
    () =>
      evaluateFunnel(searchScopedTablesById, effectiveConfig, {
        stageAccessDeniedById,
        locale,
        viewerOrgNodeIds,
      }),
    [searchScopedTablesById, effectiveConfig, stageAccessDeniedById, locale, viewerOrgNodeIds],
  );

  const stageById = useMemo(() => {
    const map = new Map<string, FunnelStageResult>();
    for (const stage of evaluation.stages) {
      map.set(stage.stageId, stage);
    }
    return map;
  }, [evaluation.stages]);

  const hasAnyAccessDenied = evaluation.stages.some((s) => s.accessDenied);
  const isAllEmpty =
    evaluation.stages.length === 0 ||
    (!hasAnyAccessDenied && evaluation.stages.every((s) => s.count === 0 && s.rows.length === 0));

  const renderAutoFormattedMetric = (
    countVal: number,
    aggVal: number,
  ): ReactNode => {
    if (!isValueAgg || !statCol) {
      return Math.round(countVal).toLocaleString();
    }
    if (isCurrencyColumn(statCol)) {
      return <Money value={aggVal} compact />;
    }
    return formatNumericMetric(aggVal, statCol);
  };

  const prevBreakdownRef = useRef<string | null>(effectiveConfig.breakdownDimension);
  useEffect(() => {
    const nextDim = effectiveConfig.breakdownDimension;
    if (prevBreakdownRef.current !== nextDim) {
      prevBreakdownRef.current = nextDim;
      setChartView(nextDim ? 'split' : 'total');
    }
  }, [effectiveConfig.breakdownDimension]);

  const breakdownCol = effectiveConfig.breakdownDimension
    ? activeSchemaMap.get(effectiveConfig.breakdownDimension) ?? null
    : null;

  const maskBreakdownLabel = useCallback(
    (rawGroupLabel: string): string => {
      if (breakdownCol?.sensitive === 'contract') {
        return isUnassignedContractPlaceholder(rawGroupLabel)
          ? rawGroupLabel
          : maskContract(rawGroupLabel);
      }
      if (breakdownCol?.sensitive === 'project') return maskProject(rawGroupLabel);
      if (breakdownCol?.sensitive === 'name') return maskName(rawGroupLabel);
      return privacyMask ? maskText(rawGroupLabel) : rawGroupLabel;
    },
    [breakdownCol, maskContract, maskProject, maskName, maskText, privacyMask],
  );

  const chartSegments = useMemo<FunnelSegment[]>(() => {
    if (!effectiveConfig.breakdownDimension || evaluation.breakdown.length === 0) {
      return [];
    }
    return evaluation.breakdown.map((row) => ({
      key: `${SEGMENT_KEY_PREFIX}${row.value}`,
      label: maskBreakdownLabel(row.label),
      piiKind: resolveSensitivePiiKind(breakdownCol, row.label, privacyMask),
    }));
  }, [
    effectiveConfig.breakdownDimension,
    evaluation.breakdown,
    maskBreakdownLabel,
    breakdownCol,
    privacyMask,
  ]);

  const hasSegments = Boolean(effectiveConfig.breakdownDimension && chartSegments.length > 0);

  const activeChartView = useMemo(() => {
    if (!hasSegments) return 'total';
    if (chartView === 'total' || chartView === 'split') return chartView;
    return chartSegments.some((seg) => seg.key === chartView) ? chartView : 'split';
  }, [hasSegments, chartView, chartSegments]);

  const chartFormatValue = useCallback(
    (value: number): string => {
      if (!isValueAgg || !statCol) {
        return Math.round(value).toLocaleString(locale === 'zh' ? 'zh-CN' : 'en-US');
      }
      if (isCurrencyColumn(statCol)) {
        return formatCompactCurrency(value);
      }
      return formatNumericMetric(value, statCol);
    },
    [isValueAgg, statCol, locale, formatCompactCurrency],
  );

  const chartValuePiiKind =
    privacyMask && isValueAgg && isCurrencyColumn(statCol) ? 'money' : undefined;

  const chartStages = useMemo<FunnelStage[]>(
    () =>
      evaluation.stages.map((stage) => {
        const stageSchemaMap = getSchemaMapForStage(stage.tableId);
        const displayLabel = maskStageLabelText(
          stage.label,
          stage.stage,
          stageSchemaMap,
          locale,
          stagePrivacyMaskers,
        );
        const statusBadge = stage.accessDenied ? (
          <Badge size="sm" tone="warning" icon={<Lock size={11} />}>
            {t.funnel.dataSourceDeniedBadge}
          </Badge>
        ) : undefined;

        const stagePiiKind = resolveStageLabelPiiKind(
          stage.label,
          stage.stage,
          stageSchemaMap,
          locale,
          privacyMask,
        );
        const authoritativeValue = isValueAgg ? stage.value : stage.count;

        if (hasSegments) {
          const values: Record<string, number> = {};
          for (const row of evaluation.breakdown) {
            const cell = row.stages.find((c) => c.stageId === stage.stageId);
            values[`${SEGMENT_KEY_PREFIX}${row.value}`] = isValueAgg
              ? (cell?.value ?? 0)
              : (cell?.count ?? 0);
          }
          return {
            key: stage.stageId,
            label: displayLabel,
            value: authoritativeValue,
            values,
            statusBadge,
            piiKind: stagePiiKind,
          };
        }

        return {
          key: stage.stageId,
          label: displayLabel,
          value: authoritativeValue,
          statusBadge,
          piiKind: stagePiiKind,
        };
      }),
    [
      evaluation.stages,
      schemaMapsByTableId,
      activeSchemaMap,
      evaluation.breakdown,
      hasSegments,
      isValueAgg,
      locale,
      privacyMask,
      stagePrivacyMaskers,
      t.funnel.dataSourceDeniedBadge,
    ],
  );

  const resolvedDrilldown = useMemo(() => {
    if (!drilldownTarget) return null;
    const stage = stageById.get(drilldownTarget.stageId) ?? null;
    if (!stage) return null;
    const stageSchemaMap = getSchemaMapForStage(stage.tableId);
    const stageLabel = maskStageLabelText(
      stage.label,
      stage.stage,
      stageSchemaMap,
      locale,
      stagePrivacyMaskers,
    );

    if (drilldownTarget.kind === 'stage') {
      return {
        title: stageLabel,
        tableId: stage.tableId,
        rows: stage.rows,
        count: stage.count,
        value: stage.value,
        accessDenied: stage.accessDenied,
      };
    }

    const breakdownRow = evaluation.breakdown.find(
      (r) => r.value === drilldownTarget.breakdownValue,
    );
    const cell = breakdownRow?.stages.find((c) => c.stageId === drilldownTarget.stageId);
    const rawGroupLabel = breakdownRow?.label ?? drilldownTarget.breakdownValue;
    const displayGroupLabel = maskBreakdownLabel(rawGroupLabel);

    return {
      title: `${displayGroupLabel} · ${stageLabel}`,
      tableId: stage.tableId,
      rows: cell?.rows ?? [],
      count: cell?.count ?? 0,
      value: cell?.value ?? 0,
      accessDenied: cell?.accessDenied ?? stage.accessDenied,
    };
  }, [
    drilldownTarget,
    stageById,
    schemaMapsByTableId,
    activeSchemaMap,
    evaluation.breakdown,
    locale,
    stagePrivacyMaskers,
    maskBreakdownLabel,
  ]);

  const drilldownColumns = useMemo<TableColumnSchema[]>(() => {
    const targetTable =
      (resolvedDrilldown ? getOwnTable(tablesById, resolvedDrilldown.tableId) : undefined) ?? activeTable;
    if (!targetTable) return [];
    const byId = new Map(targetTable.schema.map((col) => [col.id, col]));
    if (effectiveConfig.drilldownColumns?.length) {
      const picked: TableColumnSchema[] = [];
      for (const colId of effectiveConfig.drilldownColumns) {
        const col = byId.get(colId);
        if (col) picked.push(col);
      }
      if (picked.length > 0) return picked;
    }
    return targetTable.schema.filter((col) => !col.hiddenInDrilldown);
  }, [resolvedDrilldown, tablesById, activeTable, effectiveConfig.drilldownColumns]);

  const filteredModalRows = useMemo(() => {
    const rows = resolvedDrilldown?.rows ?? [];
    const query = modalSearchQuery.trim().toLowerCase();
    if (!query) return rows;
    return rows.filter((row) =>
      drilldownColumns.some((col) =>
        formatRawCellForSearchAndSort(row, col).toLowerCase().includes(query),
      ),
    );
  }, [
    resolvedDrilldown,
    modalSearchQuery,
    drilldownColumns,
    privacyMask,
    locale,
    formatCompactCurrency,
    formatDate,
    maskContract,
    maskProject,
    maskName,
    maskText,
  ]);

  const modalRowKeyMap = useMemo(() => {
    const map = new WeakMap<Record<string, unknown>, string>();
    const rows = resolvedDrilldown?.rows ?? [];
    rows.forEach((row, idx) => {
      map.set(row, `funnel-row-${idx}`);
    });
    return map;
  }, [resolvedDrilldown]);

  const isDirty = useMemo(
    () =>
      serializeFunnelConfig(effectiveConfig) !==
      serializeFunnelConfig(normalizedBaseConfig),
    [effectiveConfig, normalizedBaseConfig],
  );
  const isActiveCustomDirty = Boolean(activeCustomView && isDirty);

  const updateConfig = (updater: (prev: FunnelConfig) => FunnelConfig) => {
    setConfig((prev) => normalizeGenericFunnelConfig(updater(prev)));
  };

  const resetTransientControls = () => {
    setDrilldownTarget(null);
    setModalSearchQuery('');
    setSearchQuery('');
    setDraggingStageIdx(null);
    setDropTargetIdx(null);
  };

  const handleSelectTable = (tableId: string) => {
    const table = getOwnTable(tablesById, tableId);
    if (!table) return;
    const presetForTable = allPresets.find((p) => p.tableId === tableId);
    if (presetForTable) {
      const normalized = normalizeGenericFunnelConfig(presetForTable.config);
      setActiveViewId(presetForTable.id);
      setConfig(normalized);
      setBaseConfig(cloneFunnelConfig(normalized));
      setChartView(normalized.breakdownDimension ? 'split' : 'total');
    } else {
      const derived = normalizeGenericFunnelConfig(deriveDefaultFunnelConfig(table, locale));
      setActiveViewId(null);
      setConfig(derived);
      setBaseConfig(cloneFunnelConfig(derived));
      setChartView(derived.breakdownDimension ? 'split' : 'total');
    }
    resetTransientControls();
  };

  const handleSelectPreset = (preset: FunnelBuiltInView) => {
    const normalized = normalizeGenericFunnelConfig(preset.config);
    setActiveViewId(preset.id);
    setConfig(normalized);
    setBaseConfig(cloneFunnelConfig(normalized));
    setChartView(normalized.breakdownDimension ? 'split' : 'total');
    resetTransientControls();
  };

  const handleSelectCustomView = (view: FunnelCustomView) => {
    const normalized = normalizeGenericFunnelConfig(view.config);
    setActiveViewId(view.id);
    setConfig(normalized);
    setBaseConfig(cloneFunnelConfig(normalized));
    setChartView(normalized.breakdownDimension ? 'split' : 'total');
    resetTransientControls();
  };

  const handleSaveViewByName = (rawName: string) => {
    const trimmed = rawName.trim();
    if (!trimmed || !activeTable || effectiveConfig.stages.length === 0) return;

    const existingMatch = customViewsForActiveTable.find(
      (v) => v.name.trim().toLowerCase() === trimmed.toLowerCase(),
    );

    if (!isDbBacked) {
      const saved = existingMatch
        ? updateUserFunnelView(
            userKey,
            existingMatch.id,
            {
              name: trimmed,
              tableId: activeTable.id,
              config: effectiveConfig,
            },
            undefined,
            allowedTableIds,
          )
        : createUserFunnelView(
            userKey,
            {
              name: trimmed,
              tableId: activeTable.id,
              config: effectiveConfig,
            },
            undefined,
            allowedTableIds,
          );
      if (!saved) return;
      setAllCustomViews(loadUserFunnelViews(userKey));
      setActiveViewId(saved.id);
      const normalizedSaved = normalizeGenericFunnelConfig(saved.config);
      setConfig(normalizedSaved);
      setBaseConfig(cloneFunnelConfig(normalizedSaved));
      return;
    }

    const now = new Date().toISOString();
    const existingIds = new Set(allCustomViews.map((v) => v.id));
    const normalizedConfig = normalizeGenericFunnelConfig(effectiveConfig);
    const optimisticView: FunnelCustomView = existingMatch
      ? {
          ...existingMatch,
          name: trimmed,
          tableId: activeTable.id,
          config: cloneFunnelConfig(normalizedConfig),
          updatedAt: now,
          isBuiltIn: false,
        }
      : {
          id: generateCustomFunnelViewId(existingIds),
          name: trimmed,
          tableId: activeTable.id,
          config: cloneFunnelConfig(normalizedConfig),
          createdAt: now,
          updatedAt: now,
          isBuiltIn: false,
        };

    mutationSeqRef.current += 1;
    const prevViews = allCustomViews;
    const prevActiveViewId = activeViewId;
    const prevConfig = config;
    const prevBaseConfig = baseConfig;

    const nextViews = existingMatch
      ? allCustomViews.map((v) => (v.id === existingMatch.id ? optimisticView : v))
      : [...allCustomViews, optimisticView];
    setAllCustomViews(nextViews);
    setActiveViewId(optimisticView.id);
    setConfig(normalizedConfig);
    setBaseConfig(cloneFunnelConfig(normalizedConfig));

    void upsertSavedView(
      optimisticView.id,
      funnelCustomViewToSavedViewPayload(optimisticView),
      {
        apiBaseUrl: savedViewsApiBaseUrl,
        fetchImpl: savedViewsFetchImpl,
      },
    ).then((res) => {
      if (!res.ok) {
        setAllCustomViews(prevViews);
        setActiveViewId(prevActiveViewId);
        setConfig(prevConfig);
        setBaseConfig(prevBaseConfig);
        return;
      }
      const persisted = savedViewRecordToFunnelCustomView(res.data);
      if (persisted) {
        setAllCustomViews((current) =>
          current.map((v) => (v.id === persisted.id ? persisted : v)),
        );
      }
    });
  };

  const handleDeleteCustomView = (viewId: string) => {
    if (!isDbBacked) {
      deleteUserFunnelView(userKey, viewId);
      setAllCustomViews(loadUserFunnelViews(userKey));
      if (activeViewId === viewId && activeTable) {
        handleSelectTable(activeTable.id);
      }
      return;
    }

    mutationSeqRef.current += 1;
    const prevViews = allCustomViews;
    const prevActiveViewId = activeViewId;
    const prevConfig = config;
    const prevBaseConfig = baseConfig;

    setAllCustomViews((current) => current.filter((view) => view.id !== viewId));
    if (activeViewId === viewId && activeTable) {
      handleSelectTable(activeTable.id);
    }

    void deleteSavedView(viewId, {
      apiBaseUrl: savedViewsApiBaseUrl,
      fetchImpl: savedViewsFetchImpl,
    }).then((res) => {
      if (!res.ok && res.status !== 404) {
        setAllCustomViews(prevViews);
        setActiveViewId(prevActiveViewId);
        setConfig(prevConfig);
        setBaseConfig(prevBaseConfig);
      }
    });
  };

  const handleReorderCustomViews = (orderedIds: readonly string[]) => {
    if (!activeTable || orderedIds.length === 0) return;

    if (!isDbBacked) {
      const reordered = reorderUserFunnelViews(userKey, activeTable.id, orderedIds);
      setAllCustomViews(reordered);
      return;
    }

    if (reorderRollbackBaseRef.current === null) {
      reorderRollbackBaseRef.current = allCustomViews;
    }
    mutationSeqRef.current += 1;
    const seq = ++reorderSeqRef.current;
    const targetTableId = activeTable.id;
    setAllCustomViews((current) =>
      reorderFunnelCustomViewsInList(current, targetTableId, orderedIds),
    );

    void reorderSavedViews(getFunnelSavedViewScope(targetTableId), orderedIds, {
      apiBaseUrl: savedViewsApiBaseUrl,
      fetchImpl: savedViewsFetchImpl,
    }).then((res) => {
      if (seq !== reorderSeqRef.current) {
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
        reorderFunnelCustomViewsInList(current, targetTableId, serverIds),
      );
    });
  };

  const handleResetToDefault = () => {
    if (activePreset) {
      handleSelectPreset(activePreset);
      return;
    }
    if (activeCustomView) {
      handleSelectCustomView(activeCustomView);
      return;
    }
    if (activeTable) {
      handleSelectTable(activeTable.id);
    }
  };

  const handleStageFieldChange = (nextFieldId: string) => {
    if (!activeTable || !nextFieldId) return;
    const generated = buildStagesFromDimension(activeTable, nextFieldId, {
      maxStages: 12,
      locale,
    });
    updateConfig((prev) => ({
      ...prev,
      stageField: nextFieldId,
      stages: generated.length > 0 ? generated : prev.stages,
    }));
    setDrilldownTarget(null);
  };

  const handleAggregationChange = (nextAgg: FunnelAggregationChoice) => {
    if (nextAgg === 'count') {
      updateConfig((prev) => ({
        ...prev,
        valueAgg: 'none',
        valueField: null,
        metricBasis: 'count',
      }));
      return;
    }
    const fallbackNumericField =
      (activeTable?.defaultValueField &&
      numericMeasureColumns.some((c) => c.id === activeTable.defaultValueField)
        ? activeTable.defaultValueField
        : null) ??
      numericMeasureColumns[0]?.id ??
      null;
    if (!fallbackNumericField) return;
    updateConfig((prev) => ({
      ...prev,
      valueAgg: nextAgg,
      valueField:
        prev.valueField && numericMeasureColumns.some((c) => c.id === prev.valueField)
          ? prev.valueField
          : fallbackNumericField,
      metricBasis: 'value',
    }));
  };

  const handleStatFieldChange = (nextFieldId: string) => {
    if (!nextFieldId) return;
    updateConfig((prev) => ({
      ...prev,
      valueField: nextFieldId,
      valueAgg: prev.valueAgg === 'avg' ? 'avg' : 'sum',
      metricBasis: 'value',
    }));
  };

  const handleToggleStageEnabled = (idx: number) => {
    const enabledCount = config.stages.filter((s) => s.enabled !== false).length;
    const target = config.stages[idx];
    if (!target) return;
    const currentlyEnabled = target.enabled !== false;
    if (currentlyEnabled && enabledCount <= 1) return;
    updateConfig((prev) => ({
      ...prev,
      stages: prev.stages.map((s, sIdx) =>
        sIdx === idx ? { ...s, enabled: !currentlyEnabled } : s,
      ),
    }));
  };

  const handleMoveStage = (fromIdx: number, toIdx: number) => {
    updateConfig((prev) => ({
      ...prev,
      stages: reorderStages(prev.stages, fromIdx, toIdx),
    }));
  };

  const openStageModal = (stageId: string) => {
    setDrilldownTarget({ kind: 'stage', stageId });
    setModalSearchQuery('');
  };

  const openBreakdownCellModal = (breakdownValue: string, stageId: string) => {
    setDrilldownTarget({ kind: 'breakdown', breakdownValue, stageId });
    setModalSearchQuery('');
  };

  const funnelChartTitle = activeCustomView
    ? activeCustomView.name
    : activePreset
      ? isZh
        ? activePreset.nameZh
        : activePreset.nameEn
      : activeTable
        ? getLocalizedTableTitle(activeTable, locale)
        : t.funnel.funnelChartTitle;

  const funnelChartSubtitle = activePreset
    ? isZh
      ? activePreset.descriptionZh ?? t.funnelPage.clickStageHint
      : activePreset.descriptionEn ?? t.funnelPage.clickStageHint
    : t.funnelPage.clickStageHint;

  const renderDrilldownCell = (row: Record<string, unknown>, col: TableColumnSchema) => {
    const raw = row[col.id];
    const strVal = raw === null || raw === undefined ? '' : String(raw);
    const extractedRelation = extractRowEntityRelation(row, col);

    if (extractedRelation) {
      const { relation, entityType, entityId } = extractedRelation;
      const isContractCol = col.sensitive === 'contract';
      const isProjectSensitiveCol = col.sensitive === 'project';
      const isPersonCol = col.sensitive === 'name';
      const displayText = col.formatValue ? col.formatValue(raw, locale) : strVal;

      if (isContractCol && isUnassignedContractPlaceholder(strVal)) {
        return <span className={styles.monoCell}>{strVal || '—'}</span>;
      }

      const contentNode = isContractCol ? (
        <ContractField code={strVal} />
      ) : isProjectSensitiveCol ? (
        <ProjectField name={strVal} />
      ) : isPersonCol ? (
        <PersonField name={strVal} showAvatar />
      ) : (
        displayText || '—'
      );

      const cellLinkClass =
        entityType === 'project'
          ? isContractCol
            ? styles.monoCell
            : styles.projectLink
          : entityType === 'department'
            ? styles.deptLink
            : styles.projectLink;

      const cellPlainClass = isContractCol
        ? styles.monoCell
        : isProjectSensitiveCol
          ? styles.projectCell
          : styles.mutedCell;

      const trailingIcon =
        entityType === 'project' && !isContractCol ? (
          <ExternalLink size={11} strokeWidth={1.75} aria-hidden="true" />
        ) : undefined;

      return (
        <EntityRelationValue
          entityType={entityType}
          entityId={entityId}
          relation={relation}
          row={row}
          label={displayText}
          sourceContext="funnel"
          linkClassName={cellLinkClass}
          plainClassName={cellPlainClass}
          trailing={trailingIcon}
        >
          {contentNode}
        </EntityRelationValue>
      );
    }

    if (col.sensitive === 'contract') {
      if (isUnassignedContractPlaceholder(strVal)) {
        return <span className={styles.monoCell}>{strVal || '—'}</span>;
      }
      return <ContractField code={strVal} className={styles.monoCell} />;
    }
    if (col.sensitive === 'project') {
      return <ProjectField name={strVal} className={styles.mutedCell} />;
    }
    if (col.sensitive === 'name') {
      return <PersonField name={strVal} showAvatar />;
    }
    if (isCurrencyColumn(col)) {
      return <Money value={toFiniteNumber(raw)} compact />;
    }
    if (col.type === 'number') {
      return <span>{formatNumericMetric(toFiniteNumber(raw), col)}</span>;
    }
    if (col.type === 'date' || col.format === 'date') {
      return <span className={styles.dateCell}>{strVal ? formatDate(strVal) : '—'}</span>;
    }
    if (col.type === 'boolean' || col.format === 'boolean') {
      const truthy = raw === true || strVal === 'true';
      return (
        <Badge size="sm" tone={truthy ? 'success' : 'neutral'}>
          {col.formatValue ? col.formatValue(raw, locale) : truthy ? 'Yes' : 'No'}
        </Badge>
      );
    }
    if (row.statusTone !== undefined && col.id.toLowerCase().includes('status')) {
      return (
        <Badge size="sm" tone={mapStatusTone(row.statusTone)}>
          {col.formatValue ? col.formatValue(raw, locale) : strVal || '—'}
        </Badge>
      );
    }
    if (Array.isArray(raw)) {
      const tokens = normalizeFilterCellValues(raw);
      const joined = tokens.length ? tokens.join(', ') : '—';
      return <span className={styles.mutedCell}>{privacyMask ? maskText(joined) : joined}</span>;
    }
    const fallbackText = col.formatValue ? col.formatValue(raw, locale) : strVal || '—';
    return (
      <span className={styles.mutedCell}>
        {privacyMask ? maskText(fallbackText) : fallbackText}
      </span>
    );
  };

  const enabledStageCount = config.stages.filter((s) => s.enabled !== false).length;

  const closeFunnelDrilldown = useCallback(() => {
    setDrilldownTarget(null);
    setModalSearchQuery('');
  }, []);

  // Dismiss open Funnel drilldown modal on any Browser Back/Forward (popstate) transition.
  useEffect(() => {
    if (!drilldownTarget || typeof window === 'undefined') return undefined;
    const onPopState = () => {
      closeFunnelDrilldown();
    };
    window.addEventListener('popstate', onPopState);
    return () => {
      window.removeEventListener('popstate', onPopState);
    };
  }, [closeFunnelDrilldown, drilldownTarget]);

  const funnelDrilldownColumns = useMemo<DrilldownColumn<Record<string, unknown>>[]>(
    () =>
      drilldownColumns.map((col, idx) => ({
        key: col.id,
        label: getLocalizedColumnLabel(col, locale),
        primary: idx === 0,
        sortable: true,
        numeric: col.type === 'number',
        defaultSortDirection:
          col.type === 'number' || col.type === 'date' || col.format === 'date' ? 'desc' : 'asc',
        entityRelation: resolveColumnEntityRelation(col),
        entitySourceContext: 'funnel',
        getSearchValue: (row) =>
          stripPiiSentinel(formatRawCellForSearchAndSort(row, col)),
        sortCompare: (a, b) => {
          if (col.type === 'number' || isCurrencyColumn(col)) {
            if (privacyMask && isCurrencyColumn(col)) {
              const maskedA = parseObfuscatedCompactMoney(
                formatCompactCurrency(toFiniteNumber(a[col.id])),
              );
              const maskedB = parseObfuscatedCompactMoney(
                formatCompactCurrency(toFiniteNumber(b[col.id])),
              );
              return maskedA - maskedB;
            }
            return toFiniteNumber(a[col.id]) - toFiniteNumber(b[col.id]);
          }
          if (col.type === 'date' || col.format === 'date') {
            return String(a[col.id] ?? '').localeCompare(String(b[col.id] ?? ''));
          }
          return formatRawCellForSearchAndSort(a, col).localeCompare(
            formatRawCellForSearchAndSort(b, col),
          );
        },
        render: (_, row) => renderDrilldownCell(row, col),
      })),
    [
      drilldownColumns,
      formatCompactCurrency,
      formatDate,
      locale,
      maskContract,
      maskName,
      maskProject,
      maskText,
      privacyMask,
    ],
  );

  const handleExportFunnelCsv = useCallback(
    ({ rows, visibleColumns }: DrilldownExportPayload<Record<string, unknown>>) => {
      if (!resolvedDrilldown || resolvedDrilldown.accessDenied || rows.length === 0) return;
      const colById = new Map(drilldownColumns.map((c) => [c.id, c]));
      const escapeCell = (val: unknown) => {
        const str = String(val ?? '');
        return /[",\n\r]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
      };
      const headers = visibleColumns.map((c) => c.label);
      const lines = [
        headers.map(escapeCell).join(','),
        ...rows.map((row) =>
          visibleColumns
            .map((vc) => {
              const schemaCol = colById.get(vc.key);
              const text = schemaCol
                ? stripPiiSentinel(formatRawCellForSearchAndSort(row, schemaCol))
                : String(row[vc.key] ?? '');
              return escapeCell(text);
            })
            .join(','),
        ),
      ];
      const blob = new Blob([`\uFEFF${lines.join('\n')}`], {
        type: 'text/csv;charset=utf-8;',
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `funnel-drilldown-${resolvedDrilldown.tableId || 'stage'}.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    },
    [
      drilldownColumns,
      formatCompactCurrency,
      formatDate,
      locale,
      maskContract,
      maskName,
      maskProject,
      maskText,
      privacyMask,
      resolvedDrilldown,
    ],
  );

  const funnelDrilldownLabels = useMemo<DrilldownModalLabels>(
    () => ({
      close: t.funnelPage.modalCloseLabel,
      searchLabel: t.funnelPage.modalSearchPlaceholder,
      searchPlaceholder: t.funnelPage.modalSearchPlaceholder,
      sortButton: t.displayMenu.sortBy,
      sortDirectionLabel: t.displayMenu.sortBy,
      sortAscending: t.displayMenu.sortAsc,
      sortDescending: t.displayMenu.sortDesc,
      columnsButton: t.displayMenu.columns,
      columnsMenuTitle: t.displayMenu.columns,
      showAllColumns: t.displayMenu.showAllFields,
      exportCsv: t.drilldown.exportCsv,
      clearSearch: locale === 'zh' ? '清空搜索' : 'Clear search',
      emptyTitle: t.funnel.drilldownEmpty,
      emptyDescription: t.funnel.drilldownHint,
      emptySearchDescription: t.funnel.drilldownHint,
      paginationSummary: (shown, total) =>
        locale === 'zh'
          ? `当前显示前 ${shown} 条，共匹配 ${total} 条记录`
          : `Showing ${shown} of ${total} matching records`,
      loadMore: (batch) =>
        locale === 'zh' ? `再加载 ${batch} 条` : `Load ${batch} more`,
      showAll: t.drilldown.showAll,
    }),
    [locale, t],
  );

  const funnelDrilldownResetKey = drilldownTarget
    ? drilldownTarget.kind === 'stage'
      ? `stage:${drilldownTarget.stageId}`
      : `breakdown:${drilldownTarget.breakdownValue}:${drilldownTarget.stageId}`
    : null;

  const funnelDrilldownHeader = resolvedDrilldown ? (
    <div className={styles.modalBadges} data-testid="funnel-drilldown-header">
      <Badge size="sm" tone={resolvedDrilldown.accessDenied ? 'warning' : 'info'}>
        {filteredModalRows.length.toLocaleString()} {t.funnel.stageCountUnit}
      </Badge>
      {isValueAgg && statCol ? (
        <Badge size="sm" tone="neutral">
          {getLocalizedColumnLabel(statCol, locale)}:{' '}
          {renderAutoFormattedMetric(resolvedDrilldown.count, resolvedDrilldown.value)}
        </Badge>
      ) : null}
    </div>
  ) : null;
  const builtInViewNames = useMemo(
    () => presetsForActiveTable.flatMap((p) => [p.nameZh, p.nameEn]),
    [presetsForActiveTable],
  );
  const existingCustomViewNames = useMemo(
    () => customViewsForActiveTable.map((v) => v.name),
    [customViewsForActiveTable],
  );

  const settingsMenuNode = activeTable ? (
    <Popover open={settingsOpen} onOpenChange={setSettingsOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={styles.settingsTrigger}
          data-testid="funnel-settings-trigger"
          data-open={settingsOpen ? 'true' : undefined}
          aria-expanded={settingsOpen}
        >
          <SlidersHorizontal size={13} strokeWidth={1.75} aria-hidden="true" />
          <span>{t.funnelPage.settingsToggle}</span>
          <ChevronDown size={12} strokeWidth={1.75} aria-hidden="true" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        sideOffset={6}
        className={styles.settingsPopover}
        data-testid="funnel-settings-popover"
      >
        <ScrollArea axis="vertical" overscroll="contain" className={styles.settingsScroll}>
          <div className={styles.settingsBody}>
            <div className={styles.settingRow}>
              <label className={styles.settingLabel} htmlFor="funnel-stage-field">
                {t.funnelPage.stageFieldLabel}
              </label>
              <span className={styles.selectWrap}>
                <select
                  id="funnel-stage-field"
                  className={styles.settingSelect}
                  data-testid="funnel-stage-field-select"
                  value={activeStageField}
                  onChange={(e) => handleStageFieldChange(e.target.value)}
                >
                  {!activeStageField ? (
                    <option value="" disabled>
                      {t.funnelPage.selectDimensionPlaceholder}
                    </option>
                  ) : null}
                  {stageDimensionColumns.map((col) => (
                    <option key={col.id} value={col.id}>
                      {getLocalizedColumnLabel(col, locale)}
                    </option>
                  ))}
                </select>
                <ChevronDown
                  size={12}
                  strokeWidth={1.75}
                  className={styles.selectChevron}
                  aria-hidden="true"
                />
              </span>
            </div>

            <div className={styles.settingRow}>
              <label className={styles.settingLabel} htmlFor="funnel-agg">
                {t.funnelPage.aggregationLabel}
              </label>
              <span className={styles.selectWrap}>
                <select
                  id="funnel-agg"
                  className={styles.settingSelect}
                  data-testid="funnel-agg-select"
                  value={activeAggChoice}
                  onChange={(e) =>
                    handleAggregationChange(e.target.value as FunnelAggregationChoice)
                  }
                >
                  <option value="count">{t.funnelPage.aggCount}</option>
                  <option value="sum" disabled={numericMeasureColumns.length === 0}>
                    {t.funnelPage.aggSum}
                  </option>
                  <option value="avg" disabled={numericMeasureColumns.length === 0}>
                    {t.funnelPage.aggAvg}
                  </option>
                </select>
                <ChevronDown
                  size={12}
                  strokeWidth={1.75}
                  className={styles.selectChevron}
                  aria-hidden="true"
                />
              </span>
            </div>

            {activeAggChoice !== 'count' ? (
              <div className={styles.settingRow} data-testid="funnel-stat-field-row">
                <label className={styles.settingLabel} htmlFor="funnel-stat-field">
                  {t.funnelPage.statFieldLabel}
                </label>
                <span className={styles.selectWrap}>
                  <select
                    id="funnel-stat-field"
                    className={styles.settingSelect}
                    data-testid="funnel-stat-field-select"
                    value={statCol?.id ?? ''}
                    onChange={(e) => handleStatFieldChange(e.target.value)}
                  >
                    {numericMeasureColumns.map((col) => (
                      <option key={col.id} value={col.id}>
                        {getLocalizedColumnLabel(col, locale)}
                      </option>
                    ))}
                  </select>
                  <ChevronDown
                    size={12}
                    strokeWidth={1.75}
                    className={styles.selectChevron}
                    aria-hidden="true"
                  />
                </span>
              </div>
            ) : null}

            <div className={styles.settingRow} data-testid="funnel-conversion-mode">
              <span className={styles.settingLabel}>{t.funnelPage.conversionModeLabel}</span>
              <SegmentedControl
                label={t.funnelPage.conversionModeLabel}
                value={effectiveConfig.progressionMode}
                onValueChange={(next) =>
                  updateConfig((prev) => ({
                    ...prev,
                    progressionMode: next as FunnelProgressionMode,
                  }))
                }
                options={[
                  {
                    value: 'cumulative_from_previous',
                    label: t.funnelPage.conversionCumulative,
                  },
                  {
                    value: 'independent',
                    label: t.funnelPage.conversionIndependent,
                  },
                ]}
              />
            </div>

            <div className={styles.settingRow}>
              <label className={styles.settingLabel} htmlFor="funnel-breakdown">
                {t.funnelPage.groupBreakdownLabel}
              </label>
              <span className={styles.selectWrap}>
                <select
                  id="funnel-breakdown"
                  className={styles.settingSelect}
                  data-testid="funnel-breakdown-select"
                  value={effectiveConfig.breakdownDimension ?? '__none__'}
                  onChange={(e) => {
                    const val = e.target.value;
                    const nextDim = val === '__none__' ? null : val;
                    updateConfig((prev) => ({
                      ...prev,
                      breakdownDimension: nextDim,
                    }));
                    setChartView(nextDim ? 'split' : 'total');
                  }}
                >
                  <option value="__none__">{t.funnelPage.groupBreakdownNone}</option>
                  {stageDimensionColumns.map((col) => (
                    <option key={col.id} value={col.id}>
                      {getLocalizedColumnLabel(col, locale)}
                    </option>
                  ))}
                </select>
                <ChevronDown
                  size={12}
                  strokeWidth={1.75}
                  className={styles.selectChevron}
                  aria-hidden="true"
                />
              </span>
            </div>

            <div className={styles.settingDivider} />

            <div className={styles.settingRow}>
              <div className={styles.stageOrderHeader}>
                <span className={styles.settingLabel}>{t.funnelPage.stageOrderLabel}</span>
                <span className={styles.stageOrderCount}>
                  {enabledStageCount}/{config.stages.length}
                </span>
              </div>
              <div className={styles.stageOrderList} data-testid="funnel-stage-order-list">
                {config.stages.map((stage, idx) => {
                  const stageEnabled = stage.enabled !== false;
                  const stageSchemaMap = getSchemaMapForStage(stage.tableId);
                  const displayLabel = maskStageLabelText(
                    getLocalizedStageLabel(stage, locale),
                    stage,
                    stageSchemaMap,
                    locale,
                    stagePrivacyMaskers,
                  );

                  return (
                    <div
                      key={stage.id}
                      className={styles.stageOrderItem}
                      draggable
                      data-testid={`funnel-stage-order-item-${idx}`}
                      data-stage-id={stage.id}
                      data-dragging={draggingStageIdx === idx ? 'true' : undefined}
                      data-drop-target={
                        dropTargetIdx === idx && draggingStageIdx !== idx ? 'true' : undefined
                      }
                      data-disabled-stage={!stageEnabled ? 'true' : undefined}
                      onDragStart={(e) => {
                        setDraggingStageIdx(idx);
                        e.dataTransfer?.setData('text/plain', String(idx));
                      }}
                      onDragOver={(e) => {
                        e.preventDefault();
                        if (dropTargetIdx !== idx) setDropTargetIdx(idx);
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        const from =
                          draggingStageIdx !== null
                            ? draggingStageIdx
                            : Number(e.dataTransfer?.getData('text/plain'));
                        if (Number.isInteger(from) && from >= 0 && from < config.stages.length) {
                          handleMoveStage(from, idx);
                        }
                        setDraggingStageIdx(null);
                        setDropTargetIdx(null);
                      }}
                      onDragEnd={() => {
                        setDraggingStageIdx(null);
                        setDropTargetIdx(null);
                      }}
                    >
                      <span className={styles.dragHandle} aria-hidden="true">
                        <GripVertical size={13} strokeWidth={1.75} />
                      </span>
                      <input
                        type="checkbox"
                        className={styles.stageCheckbox}
                        data-testid={`funnel-stage-toggle-${idx}`}
                        checked={stageEnabled}
                        disabled={stageEnabled && enabledStageCount <= 1}
                        aria-label={`${t.funnelPage.stageVisibleToggle}: ${displayLabel}`}
                        onChange={() => handleToggleStageEnabled(idx)}
                      />
                      <span className={styles.stageOrderLabel}>{displayLabel}</span>
                      <span className={styles.stageOrderActions}>
                        <button
                          type="button"
                          className={styles.stageMoveBtn}
                          data-testid={`funnel-stage-move-up-${idx}`}
                          disabled={idx === 0}
                          aria-label={`${t.funnelPage.moveStageUp} ${displayLabel}`}
                          title={t.funnelPage.moveStageUp}
                          onClick={() => handleMoveStage(idx, idx - 1)}
                        >
                          <ArrowUp size={12} strokeWidth={1.75} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          className={styles.stageMoveBtn}
                          data-testid={`funnel-stage-move-down-${idx}`}
                          disabled={idx === config.stages.length - 1}
                          aria-label={`${t.funnelPage.moveStageDown} ${displayLabel}`}
                          title={t.funnelPage.moveStageDown}
                          onClick={() => handleMoveStage(idx, idx + 1)}
                        >
                          <ArrowDown size={12} strokeWidth={1.75} aria-hidden="true" />
                        </button>
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </ScrollArea>
      </PopoverContent>
    </Popover>
  ) : null;

  return (
    <div className={styles.page} data-testid="funnel-page">
      {allTables.length > 0 ? (
        <div className={styles.tableTabsRow} data-testid="funnel-table-row">
          <SegmentedControl
            label={t.funnelPage.tableLabel}
            testId="funnel-table-switcher"
            value={activeTable?.id ?? ''}
            onValueChange={handleSelectTable}
            options={allTables.map((table) => ({
              value: table.id,
              label: getLocalizedTableLabel(table, locale),
              testId: `funnel-table-${table.id}`,
            }))}
          />
        </div>
      ) : null}

      {allTables.length > 0 ? (
        <SavedViewTabs
          rowTestId="funnel-views-row"
          testIdPrefix="funnel-view"
          ariaLabel={t.funnelPage.presetsLabel}
          activeViewId={activeViewId}
          builtInViews={presetsForActiveTable.map((preset) => ({
            id: preset.id,
            label: isZh ? preset.nameZh : preset.nameEn,
          }))}
          customViews={customViewsForActiveTable.map((view) => ({
            id: view.id,
            label: view.name,
            isDirty: activeViewId === view.id && isActiveCustomDirty,
          }))}
          onSelectBuiltIn={(presetId) => {
            const preset = presetsForActiveTable.find((p) => p.id === presetId);
            if (preset) handleSelectPreset(preset);
          }}
          onSelectCustom={(viewId) => {
            const view = customViewsForActiveTable.find((v) => v.id === viewId);
            if (view) handleSelectCustomView(view);
          }}
          onDeleteCustom={handleDeleteCustomView}
          onReorderCustom={handleReorderCustomViews}
          deleteLabel={(name) => `${t.funnelPage.deleteView} ${name}`}
          dragHandleLabel={(name) =>
            isZh ? `拖拽排序 ${name}` : `Drag to reorder ${name}`
          }
        />
      ) : null}

      <FilterBar
        fields={schemaFilterFields}
        conditions={[...effectiveConfig.globalFilters]}
        onConditionsChange={(next) =>
          updateConfig((prev) => ({
            ...prev,
            globalFilters: next,
          }))
        }
        search={{
          value: searchQuery,
          onChange: setSearchQuery,
          placeholder: t.filterBar.searchPlaceholder,
        }}
        saveView={{
          isDirty,
          canSave: Boolean(activeTable && effectiveConfig.stages.length > 0),
          onReset: handleResetToDefault,
          onSave: handleSaveViewByName,
          activeCustomViewName: activeCustomView?.name,
          existingCustomNames: existingCustomViewNames,
          builtInNames: builtInViewNames,
          defaultName: isZh ? '自定义漏斗视图' : 'Custom Funnel View',
        }}
        right={
          <div className={styles.toolbarRight}>
            {settingsMenuNode}
            {wb ? (
              <GlobalDateRangePicker pageDefault="ytd" data-testid="global-date-range-picker" />
            ) : null}
          </div>
        }
      />

      <section className={styles.panelCard} data-bi-panel="true" data-testid="funnel-stages-card">
        <div className={styles.cardHeader}>
          <div className={styles.cardTitleGroup}>
            <div className={styles.cardTitleRow}>
              <h2 className={styles.cardTitle}>{funnelChartTitle}</h2>
              <Badge size="sm" tone="neutral">
                {effectiveConfig.progressionMode === 'cumulative_from_previous'
                  ? t.funnelPage.conversionCumulative
                  : t.funnelPage.conversionIndependent}
              </Badge>
              <Badge size="sm" tone="info">
                {isValueAgg && statCol
                  ? `${getLocalizedColumnLabel(statCol, locale)} · ${
                      activeAggChoice === 'avg' ? t.funnelPage.aggAvg : t.funnelPage.aggSum
                    }`
                  : t.funnelPage.aggCount}
              </Badge>
            </div>
            <p className={styles.cardSubtitle}>{funnelChartSubtitle}</p>
          </div>

          {hasSegments ? (
            <div
              className={styles.viewSwitcher}
              role="group"
              aria-label={t.funnelPage.viewModeLabel}
              data-testid="funnel-view-switcher"
            >
              <div className={styles.viewModeTabs}>
                <button
                  type="button"
                  className={styles.viewModeBtn}
                  data-testid="funnel-view-mode-total"
                  data-active={activeChartView === 'total' ? 'true' : undefined}
                  aria-pressed={activeChartView === 'total'}
                  onClick={() => setChartView('total')}
                >
                  {t.funnelPage.viewTotal}
                </button>
                <button
                  type="button"
                  className={styles.viewModeBtn}
                  data-testid="funnel-view-mode-split"
                  data-active={activeChartView === 'split' ? 'true' : undefined}
                  aria-pressed={activeChartView === 'split'}
                  onClick={() => setChartView('split')}
                >
                  {t.funnelPage.viewSplit}
                </button>
              </div>
              <span className={styles.viewSwitcherDivider} aria-hidden="true" />
              <div className={styles.segmentPills}>
                {chartSegments.map((seg, idx) => {
                  const isIsolated = activeChartView === seg.key;
                  return (
                    <button
                      key={seg.key}
                      type="button"
                      className={styles.segmentPill}
                      data-testid={`funnel-view-segment-${idx}`}
                      data-segment-index={idx}
                      data-active={isIsolated ? 'true' : undefined}
                      aria-pressed={isIsolated}
                      onClick={() => setChartView(seg.key)}
                    >
                      <span
                        className={styles.segmentSwatch}
                        data-index={idx}
                        aria-hidden="true"
                      />
                      <span
                        className={styles.segmentPillLabel}
                        data-pii={seg.piiKind || undefined}
                      >
                        {seg.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}
        </div>

        {isAllEmpty ? (
          <div className={styles.emptyWrap}>
            <EmptyState
              icon={<Filter size={22} strokeWidth={1.75} />}
              title={t.funnel.emptyTitle}
              description={t.funnel.emptyDesc}
            />
          </div>
        ) : (
          <FunnelChart
            stages={chartStages}
            segments={hasSegments ? chartSegments : undefined}
            view={activeChartView}
            label={funnelChartTitle}
            locale={locale}
            formatValue={chartFormatValue}
            valuePiiKind={chartValuePiiKind}
            emptyLabel={t.funnel.emptyTitle}
            onStageClick={(_stageIndex, stageKey, segmentKey) => {
              if (segmentKey) {
                const rawBreakdownValue = segmentKey.startsWith(SEGMENT_KEY_PREFIX)
                  ? segmentKey.slice(SEGMENT_KEY_PREFIX.length)
                  : segmentKey;
                openBreakdownCellModal(rawBreakdownValue, stageKey);
              } else {
                openStageModal(stageKey);
              }
            }}
          />
        )}
      </section>

      <PlatformDrilldownModal<Record<string, unknown>>
        open={Boolean(resolvedDrilldown)}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) {
            closeFunnelDrilldown();
          }
        }}
        title={
          resolvedDrilldown
            ? `${t.funnel.drilldownTitle} · ${resolvedDrilldown.title}`
            : t.funnel.drilldownTitle
        }
        size="xl"
        customHeader={funnelDrilldownHeader}
        rows={resolvedDrilldown && !resolvedDrilldown.accessDenied ? filteredModalRows : []}
        columns={funnelDrilldownColumns}
        rowKey={(row) => modalRowKeyMap.get(row) ?? String(row.id ?? row.contractNo ?? '')}
        defaultSort={null}
        searchQuery={modalSearchQuery}
        onSearchQueryChange={setModalSearchQuery}
        disableClientSearch
        resetKey={funnelDrilldownResetKey}
        disabled={Boolean(resolvedDrilldown?.accessDenied)}
        emptyState={
          resolvedDrilldown?.accessDenied
            ? {
                icon: <Lock size={22} strokeWidth={1.75} />,
                title: t.funnel.dataSourceDeniedBadge,
                description: t.funnel.drilldownHint,
              }
            : !modalSearchQuery.trim()
              ? {
                  icon: <Filter size={22} strokeWidth={1.75} />,
                  title: t.funnel.drilldownEmpty,
                  description: t.funnel.drilldownHint,
                }
              : undefined
        }
        onExport={handleExportFunnelCsv}
        onBeforeEntityNavigate={closeFunnelDrilldown}
        itemName={{
          one: t.funnel.stageCountUnit,
          other: t.funnel.stageCountUnit,
        }}
        labels={funnelDrilldownLabels}
        modalTestId="funnel-drilldown-modal"
        searchTestId="funnel-modal-search"
        tableTestId="funnel-drilldown-table"
        getRowTestId={(_, idx) => `funnel-drilldown-row-${idx}`}
      />
    </div>
  );
}

export default FunnelPage;
