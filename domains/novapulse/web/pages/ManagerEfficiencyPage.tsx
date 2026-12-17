import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight } from 'lucide-react';
import type { EffectivePermissionsResponse } from '@local-bi/contracts';
import {
  evaluateFilterCondition,
  evaluateFilterConditions,
  isOrgFilterOperator,
  resolveViewerOrgNodeIds,
  type FilterEvaluationContext,
} from '@local-bi/ui-kit/filters';
import type { OrgFieldGroupMeta } from '@local-bi/ui-kit/table-schema';
import { FilterBar, type ActiveFilterCondition, type FilterFieldDef } from '../components/workbench/FilterBar.tsx';
import { GlobalDateRangePicker } from '../components/workbench/GlobalDateRangePicker.tsx';
import {
  ChartAiDrawer,
  ChartAiTrigger,
  useChartAiInsight,
  type ChartAiConfig,
} from '../components/workbench/ChartAiInsight.tsx';
import {
  buildSavedViewDatePayload,
  decodeFilterConditionsParam,
  encodeFilterConditionsParam,
  getSavedViewDateBaseline,
  isDateRangeDirtyAgainstBaseline,
  pruneFilterConditionsByPermissions,
  resolveSavedViewDateRangeSpec,
  useWorkbench,
} from '../context/workbench-context.tsx';
import { useI18n } from '../i18n/context.tsx';
import {
  clampDepartmentScope,
  getAllowedL1KeysFromScope,
  isBudgetReviewAllowedByDataSource,
  isProjectAllowedByDataSource,
  isRecordAllowedByDataSource,
} from '../lib/permissions-scope.ts';
import {
  ACTIVE_BITABLE_PROJECT_STATUSES,
  getFeishuProjectStatusCounts,
  getManagerEfficiencyAnalysis,
  getProjectStatusMeta,
  resolveDepartmentScope,
  makeL2DepartmentKey,
} from '../data/selectors.ts';
import { navigateViaEntityRelation } from '../lib/entity-relations.ts';
import { buildNovaPulseOrgHierarchyNodes } from '../data/table-registry.ts';
import type {
  BiDataset,
  DepartmentKey,
  ProjectItem,
  ProjectManagerEfficiencyRow,
} from '../data/types.ts';
import { Avatar } from '@local-bi/ui-kit/arc/avatar/avatar.tsx';
import { Badge, type BadgeColor } from '@local-bi/ui-kit/arc/badge/badge.tsx';
import { DonutChart, type DonutChartDatum } from '@local-bi/ui-kit/arc/donut-chart/donut-chart.tsx';
import {
  EntityRelationValue,
  useEntityRelationResolver,
} from '@local-bi/ui-kit/arc/entity-relation';
import {
  HorizontalBarChart,
  type HorizontalBarDatum,
} from '@local-bi/ui-kit/arc/horizontal-bar-chart';
import SegmentedControl from '@local-bi/ui-kit/arc/segmented-control/segmented-control.tsx';
import { Select } from '@local-bi/ui-kit/arc/select/select.tsx';
import { SortableDataTable, type DataColumn } from '@local-bi/ui-kit/arc/sortable-data-table/sortable-data-table.tsx';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@local-bi/ui-kit/arc/tabs/tabs.tsx';
import { optimizeFeishuAvatarUrl } from '../components/workbench/AvatarUrl.ts';
import { DashboardGrid, GridPanel } from '../components/workbench/DashboardGrid.tsx';
import {
  ContractField,
  PersonField,
  ProjectField,
} from '../components/workbench/SensitiveValue.tsx';
import styles from './ManagerEfficiencyPage.module.css';

function resolveCanonicalProjectStatusMeta(raw: string) {
  const base = getProjectStatusMeta(raw);
  return ACTIVE_BITABLE_PROJECT_STATUSES.find((s) => s.key === base.bucketKey) ?? base;
}

type ChartMetricMode = 'pm_collection_rate' | 'pm_collected' | 'pm_contract' | 'am_net_contribution';
type RiskDonutMode = 'risk' | 'status';
type ScoreboardTab = 'pm' | 'am';

interface PmTableRow extends Record<string, unknown>, ProjectManagerEfficiencyRow {
  id: string;
  deptLabel: string;
  deptEntityId: string;
  burnDisplay: number;
}

interface AmScopedMetric {
  id: string;
  rawId: string;
  userId?: string | null;
  name: string;
  departmentKey: DepartmentKey;
  departmentKeys?: DepartmentKey[];
  departmentName: string;
  orgUnitId?: string | null;
  orgPath?: string | null;
  projectCount: number;
  signedContractCny: number;
  actualCollectionCny: number;
  outflowCny: number;
  netContributionCny: number;
  highRiskProjects: number;
  latestMonth: string;
}

function getPmPersonKey(pm: Pick<ProjectManagerEfficiencyRow, 'pm' | 'pmUserId'>): string {
  const uid = pm.pmUserId?.trim();
  return uid ? `pm::${uid}::${pm.pm}` : `pm::${pm.pm}`;
}

function resolveExplicitAmId(am: { userId?: string | null; id?: string | null; rawId?: string | null; name: string }): string {
  if (am.userId !== undefined) return am.userId?.trim() ?? '';
  const candidate = (am.rawId ?? am.id ?? '').trim();
  if (!candidate) return '';
  const normName = am.name.trim().toLowerCase();
  if (normName && candidate.toLowerCase() === normName) return '';
  if (/^am_\d+$/.test(candidate)) return '';
  return candidate;
}

function getAmPersonKey(am: { userId?: string | null; id?: string | null; name: string }): string {
  const uid = resolveExplicitAmId(am) || am.id?.trim() || '';
  return uid ? `am::${uid}::${am.name}` : `am::${am.name}`;
}

function matchesPersonIdentity(
  rowUserId: string | null | undefined,
  rowName: string,
  candidates: ReadonlyArray<{ userId: string | null; normName: string }>,
): boolean {
  const rUid = rowUserId?.trim() || null;
  const rNorm = rowName.trim().toLowerCase();
  for (const c of candidates) {
    if (rUid && c.userId) {
      if (rUid === c.userId) return true;
      continue;
    }
    if (rNorm && c.normName && rNorm === c.normName) return true;
  }
  return false;
}

interface AmTableRow extends Record<string, unknown>, AmScopedMetric {
  deptLabel: string;
  deptEntityId: string;
}

interface LinkedProjectRow extends Record<string, unknown>, ProjectItem {
  statusText: string;
  burnSort: number;
}

const DEPT_BADGE_PALETTE: readonly BadgeColor[] = ['teal', 'sky', 'violet', 'amber', 'orchid', 'rose'];

function getDeptBadgeColor(deptKey: string, orderedKeys: readonly string[]): BadgeColor {
  const idx = orderedKeys.indexOf(deptKey);
  if (idx >= 0) {
    return DEPT_BADGE_PALETTE[idx % DEPT_BADGE_PALETTE.length]!;
  }
  let hash = 0;
  for (let i = 0; i < deptKey.length; i += 1) {
    hash = (hash * 31 + deptKey.charCodeAt(i)) >>> 0;
  }
  return DEPT_BADGE_PALETTE[hash % DEPT_BADGE_PALETTE.length]!;
}

function shortManagerName(name: string): string {
  const cnMatch = name.match(/（([^）]+)）/);
  if (cnMatch?.[1]) return cnMatch[1];
  return name.split(' ')[0] ?? name;
}

function isProjectAtRisk(p: ProjectItem): boolean {
  return (
    p.statusKey === 'on_hold' ||
    p.statusKey === 'terminated' ||
    (p.budgetBurnPct !== null && p.budgetBurnPct > 100)
  );
}

const SUPPORTED_PROJECT_FILTER_FIELDS = new Set(['department', 'riskStatus', 'status']);
const SUPPORTED_MANAGER_FILTER_FIELDS = new Set(['pm', 'am']);

function normalizeConditions(conds: ActiveFilterCondition[] | undefined): string {
  if (!conds || conds.length === 0) return '[]';
  return JSON.stringify(
    conds
      .filter((c) => c.values.length > 0 || isOrgFilterOperator(c.operator))
      .map((c) => ({
        field: c.field,
        operator: c.operator,
        values: [...c.values].sort(),
      }))
      .sort((a, b) => a.field.localeCompare(b.field)),
  );
}

export function scopeManagerEfficiencyDataset(
  dataset: BiDataset,
  effectivePermissions: EffectivePermissionsResponse | null | undefined,
): BiDataset {
  return {
    ...dataset,
    projects: dataset.projects.filter((p) =>
      isProjectAllowedByDataSource(p, effectivePermissions),
    ),
    budgetReviews: dataset.budgetReviews.filter((r) =>
      isBudgetReviewAllowedByDataSource(r, effectivePermissions),
    ),
    records: dataset.records.filter((r) =>
      isRecordAllowedByDataSource(r, effectivePermissions),
    ),
  };
}

export function ManagerEfficiencyPage() {
  const {
    role,
    authUser,
    departmentScope,
    setDepartmentScope,
    resolvePageDateRange,
    setDateRange,
    setDateRangePreset,
    resetDateRange,
    datasetDateBounds,
    openProjectDetail,
    openPersonDetail,
    savedViews,
    savedViewApplySeq,
    savedViewApplyFromUrl,
    activeSavedViewId,
    saveCustomView,
    dataset,
    departmentOptions,
    getDepartmentLabel,
    resolveDirectoryUser,
    effectivePermissions,
    datasetReady,
    locationSearch,
    setRouteQueryParams,
  } = useWorkbench();
  const activeViewId = activeSavedViewId('manager-efficiency');
  const { locale, t, privacyMask, maskName, formatCompactCurrency, formatMonth } = useI18n();
  const relationResolver = useEntityRelationResolver();
  const isZh = locale === 'zh';
  const txt = (zh: string, en: string) => (isZh ? zh : en);

  const { range, preset: activeDatePreset } = resolvePageDateRange('ytd');
  const activeStartDate = range.startDate || '';
  const activeEndDate = range.endDate || '';

  const allowedL1KeysForUrl = useMemo(
    () => getAllowedL1KeysFromScope(departmentOptions, effectivePermissions, 'manager-efficiency'),
    [departmentOptions, effectivePermissions],
  );

  const visibleManagerNameSet = useMemo(() => {
    const names = new Set<string>();
    for (const p of dataset.projects) {
      if (!isProjectAllowedByDataSource(p, effectivePermissions)) continue;
      if (p.pm?.trim()) names.add(p.pm.trim());
      if (p.salesOwner?.trim()) names.add(p.salesOwner.trim());
    }
    return names;
  }, [dataset.projects, effectivePermissions]);

  const parseManagerEffQuery = (search: string) => {
    const params = new URLSearchParams(search);
    const rawChart = params.get('chartMode')?.trim();
    const nextChartMode: ChartMetricMode =
      rawChart === 'pm_collected' ||
      rawChart === 'pm_contract' ||
      rawChart === 'am_net_contribution'
        ? rawChart
        : 'pm_collection_rate';
    const rawDonut = params.get('donutMode')?.trim();
    const nextDonutMode: RiskDonutMode = rawDonut === 'status' ? 'status' : 'risk';
    const rawTab = params.get('tab')?.trim();
    const nextTab: ScoreboardTab = rawTab === 'am' ? 'am' : 'pm';
    const nextAmMonth = params.get('amMonth')?.trim() || 'all';
    const nextSearch = params.get('q') ?? '';
    const rawConds = decodeFilterConditionsParam(params.get('filters'));
    const nextConditions = pruneFilterConditionsByPermissions(rawConds, {
      route: 'manager-efficiency',
      effectivePermissions,
      allowedL1Keys: allowedL1KeysForUrl,
      supportedFields: SUPPORTED_PROJECT_FILTER_FIELDS,
    }).conditions;
    const rawMgrConds = decodeFilterConditionsParam(params.get('mgrFilters'));
    const nextMgrConditions = pruneFilterConditionsByPermissions(rawMgrConds, {
      route: 'manager-efficiency',
      effectivePermissions,
      allowedL1Keys: allowedL1KeysForUrl,
      supportedFields: SUPPORTED_MANAGER_FILTER_FIELDS,
      visiblePersonKeys: datasetReady ? visibleManagerNameSet : undefined,
    }).conditions;
    return {
      chartMode: nextChartMode,
      donutMode: nextDonutMode,
      scoreboardTab: nextTab,
      selectedAmMonth: nextAmMonth,
      searchQuery: nextSearch,
      conditions: nextConditions,
      linkedManagerConditions: nextMgrConditions,
    };
  };

  const buildManagerEffQuerySig = (st: {
    chartMode: ChartMetricMode;
    donutMode: RiskDonutMode;
    scoreboardTab: ScoreboardTab;
    selectedAmMonth: string;
    searchQuery: string;
    conditions: ActiveFilterCondition[];
    linkedManagerConditions: ActiveFilterCondition[];
  }) =>
    JSON.stringify([
      st.chartMode === 'pm_collection_rate' ? '' : st.chartMode,
      st.donutMode === 'risk' ? '' : st.donutMode,
      st.scoreboardTab === 'pm' ? '' : st.scoreboardTab,
      st.selectedAmMonth === 'all' ? '' : st.selectedAmMonth,
      st.searchQuery,
      encodeFilterConditionsParam(st.conditions) ?? '',
      encodeFilterConditionsParam(st.linkedManagerConditions) ?? '',
    ]);

  const initialMgrQuery = parseManagerEffQuery(locationSearch);

  const [chartMode, setChartMode] = useState<ChartMetricMode>(initialMgrQuery.chartMode);
  const [donutMode, setDonutMode] = useState<RiskDonutMode>(initialMgrQuery.donutMode);
  const [scoreboardTab, setScoreboardTab] = useState<ScoreboardTab>(initialMgrQuery.scoreboardTab);
  const [selectedAmMonth, setSelectedAmMonth] = useState<string>(initialMgrQuery.selectedAmMonth);
  const [searchQuery, setSearchQuery] = useState<string>(initialMgrQuery.searchQuery);
  const [conditions, setConditions] = useState<ActiveFilterCondition[]>(initialMgrQuery.conditions);
  const [linkedManagerConditions, setLinkedManagerConditions] = useState<ActiveFilterCondition[]>(
    initialMgrQuery.linkedManagerConditions,
  );
  const lastApplySeqRef = useRef(savedViewApplySeq);
  const lastAppliedViewIdRef = useRef<string | null>(null);
  const lastUrlSigRef = useRef<string>(buildManagerEffQuerySig(initialMgrQuery));

  useEffect(() => {
    const parsed = parseManagerEffQuery(locationSearch);
    const sig = buildManagerEffQuerySig(parsed);
    if (sig === lastUrlSigRef.current) return;
    lastUrlSigRef.current = sig;
    setChartMode(parsed.chartMode);
    setDonutMode(parsed.donutMode);
    setScoreboardTab(parsed.scoreboardTab);
    setSelectedAmMonth(parsed.selectedAmMonth);
    setSearchQuery(parsed.searchQuery);
    setConditions(parsed.conditions);
    setLinkedManagerConditions(parsed.linkedManagerConditions);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allowedL1KeysForUrl, datasetReady, effectivePermissions, locationSearch, visibleManagerNameSet]);

  useEffect(() => {
    const currentSt = {
      chartMode,
      donutMode,
      scoreboardTab,
      selectedAmMonth,
      searchQuery,
      conditions,
      linkedManagerConditions,
    };
    const sig = buildManagerEffQuerySig(currentSt);
    if (sig === lastUrlSigRef.current) return;
    lastUrlSigRef.current = sig;
    setRouteQueryParams(
      {
        chartMode: chartMode === 'pm_collection_rate' ? null : chartMode,
        donutMode: donutMode === 'risk' ? null : donutMode,
        tab: scoreboardTab === 'pm' ? null : scoreboardTab,
        amMonth: selectedAmMonth === 'all' ? null : selectedAmMonth,
        q: searchQuery.trim() ? searchQuery : null,
        filters: encodeFilterConditionsParam(conditions),
        mgrFilters: encodeFilterConditionsParam(linkedManagerConditions),
      },
      { route: 'manager-efficiency' },
    );
  }, [
    chartMode,
    conditions,
    donutMode,
    linkedManagerConditions,
    scoreboardTab,
    searchQuery,
    selectedAmMonth,
    setRouteQueryParams,
  ]);

  const routeViews = useMemo(
    () => savedViews.filter((v) => v.route === 'manager-efficiency'),
    [savedViews],
  );
  const activeView = useMemo(
    () => (activeViewId ? routeViews.find((v) => v.id === activeViewId) : undefined),
    [activeViewId, routeViews],
  );
  const viewBaseline = useMemo(
    () => ({
      departmentScope: clampDepartmentScope(
        (activeView?.departmentScope ?? 'all') as DepartmentKey | 'all',
        departmentOptions,
        effectivePermissions,
        'manager-efficiency',
      ),
      search: activeView?.search ?? '',
      conditions: activeView?.conditions ?? ([] as ActiveFilterCondition[]),
      dateRange: getSavedViewDateBaseline(activeView, 'ytd'),
    }),
    [activeView, departmentOptions, effectivePermissions],
  );
  const isViewDirty = useMemo(
    () =>
      departmentScope !== viewBaseline.departmentScope ||
      searchQuery !== viewBaseline.search ||
      normalizeConditions(conditions) !== normalizeConditions(viewBaseline.conditions) ||
      isDateRangeDirtyAgainstBaseline(
        { preset: activeDatePreset, range },
        viewBaseline.dateRange,
        datasetDateBounds,
      ),
    [
      activeDatePreset,
      conditions,
      datasetDateBounds,
      departmentScope,
      range,
      searchQuery,
      viewBaseline,
    ],
  );
  const handleResetView = useCallback(() => {
    setDepartmentScope(viewBaseline.departmentScope);
    setSearchQuery(viewBaseline.search);
    setConditions(viewBaseline.conditions);
    const savedSpec = resolveSavedViewDateRangeSpec(activeView);
    if (!savedSpec) {
      resetDateRange();
    } else if (savedSpec.preset === 'custom' && savedSpec.range) {
      setDateRange(savedSpec.range, 'custom');
    } else if (savedSpec.preset !== 'custom') {
      setDateRangePreset(savedSpec.preset);
    } else {
      resetDateRange();
    }
  }, [
    activeView,
    resetDateRange,
    setDateRange,
    setDateRangePreset,
    setDepartmentScope,
    viewBaseline,
  ]);

  const builtInNames = useMemo(
    () => [
      '默认视图',
      'Default',
      ...routeViews
        .filter((v) => v.builtIn)
        .flatMap((v) => [v.name, v.nameEn].filter(Boolean) as string[]),
    ],
    [routeViews],
  );
  const existingCustomNames = useMemo(
    () => routeViews.filter((v) => !v.builtIn).map((v) => v.name),
    [routeViews],
  );
  const activeCustomViewName = activeView && !activeView.builtIn ? activeView.name : undefined;

  useEffect(() => {
    const seqChanged = savedViewApplySeq !== lastApplySeqRef.current;
    const viewIdChanged = activeViewId !== lastAppliedViewIdRef.current;
    if (!seqChanged && !viewIdChanged) return;
    if (!activeViewId) {
      lastApplySeqRef.current = savedViewApplySeq;
      lastAppliedViewIdRef.current = null;
      if (seqChanged && !savedViewApplyFromUrl) {
        setSearchQuery('');
        setConditions([]);
      }
      return;
    }
    const matched = routeViews.find((v) => v.id === activeViewId);
    if (!matched) return;
    lastApplySeqRef.current = savedViewApplySeq;
    lastAppliedViewIdRef.current = activeViewId;
    if (!seqChanged || savedViewApplyFromUrl) {
      const params = new URLSearchParams(locationSearch);
      if (!params.has('q')) {
        setSearchQuery(matched.search ?? '');
      }
      if (!params.has('filters')) {
        setConditions(matched.conditions ?? []);
      }
      return;
    }
    setSearchQuery(matched.search ?? '');
    setConditions(matched.conditions ?? []);
  }, [activeViewId, locationSearch, routeViews, savedViewApplySeq]);

  const allowedL1Keys = useMemo(
    () => getAllowedL1KeysFromScope(departmentOptions, effectivePermissions, 'manager-efficiency'),
    [departmentOptions, effectivePermissions],
  );
  const effectiveDept: DepartmentKey | 'all' = useMemo(
    () =>
      clampDepartmentScope(
        departmentScope,
        departmentOptions,
        effectivePermissions,
        'manager-efficiency',
      ),
    [departmentOptions, departmentScope, effectivePermissions],
  );
  const tab3Dataset = useMemo(
    () => scopeManagerEfficiencyDataset(dataset, effectivePermissions),
    [dataset, effectivePermissions],
  );
  const allowedDepts = useMemo(
    () => resolveDepartmentScope(role, effectiveDept, tab3Dataset, allowedL1Keys),
    [allowedL1Keys, effectiveDept, role, tab3Dataset],
  );

  const orderedDeptKeys = useMemo(
    () => departmentOptions.filter((opt) => opt.value !== 'all').map((opt) => opt.value),
    [departmentOptions],
  );

  const deptSegmentOptions = useMemo(
    () =>
      departmentOptions.map((opt) => ({
        value: opt.value,
        label: opt.value === 'all' ? txt('全部', 'All') : opt.label,
      })),
    [departmentOptions, isZh],
  );

  const efficiency = useMemo(
    () =>
      getManagerEfficiencyAnalysis({
        departmentKey: effectiveDept,
        role,
        startDate: activeStartDate || undefined,
        endDate: activeEndDate || undefined,
        dataset: tab3Dataset,
      }),
    [activeEndDate, activeStartDate, effectiveDept, role, tab3Dataset],
  );

  const { accountManagers, projectManagers, pmTotals } = efficiency;

  const amAvailableMonths = useMemo(() => {
    const months = new Set<string>();
    for (const am of accountManagers) {
      for (const m of am.bizMonths) {
        if (m) months.add(m);
      }
    }
    if (months.size === 0) {
      for (const m of dataset.meta.availableMonths) {
        if (m) months.add(m);
      }
    }
    return Array.from(months).sort((a, b) => a.localeCompare(b));
  }, [accountManagers, dataset.meta.availableMonths]);

  const effectiveAmMonth =
    selectedAmMonth !== 'all' && amAvailableMonths.includes(selectedAmMonth)
      ? selectedAmMonth
      : 'all';

  const amScopedMetrics = useMemo<AmScopedMetric[]>(() => {
    if (effectiveAmMonth === 'all') {
      return accountManagers.map((am) => ({
        id: getAmPersonKey(am),
        rawId: am.id,
        userId: am.userId,
        name: am.name,
        departmentKey: am.departmentKey,
        departmentKeys: am.departmentKeys,
        departmentName: am.departmentName,
        orgUnitId: am.orgUnitId,
        orgPath: am.orgPath,
        projectCount: am.projectCount,
        signedContractCny: am.signedContractCny,
        actualCollectionCny: am.actualCollectionCny,
        outflowCny: am.outflowCny,
        netContributionCny: am.netContributionCny,
        highRiskProjects: am.highRiskProjects,
        latestMonth: am.latestMonth,
      }));
    }
    return accountManagers
      .map((am): AmScopedMetric | null => {
        const monthly = am.monthlyMetrics.find((m) => m.month === effectiveAmMonth);
        if (!monthly) return null;
        return {
          id: `${getAmPersonKey(am)}::${effectiveAmMonth}`,
          rawId: am.id,
          userId: am.userId,
          name: am.name,
          departmentKey: am.departmentKey,
          departmentKeys: am.departmentKeys,
          departmentName: am.departmentName,
          orgUnitId: am.orgUnitId ?? null,
          orgPath: am.orgPath ?? null,
          projectCount: monthly.projectCount,
          signedContractCny: monthly.signedContractCny,
          actualCollectionCny: monthly.actualCollectionCny,
          outflowCny: monthly.outflowCny,
          netContributionCny: monthly.netContributionCny,
          highRiskProjects: monthly.highRiskProjects,
          latestMonth: monthly.month,
        };
      })
      .filter((row): row is AmScopedMetric => row !== null);
  }, [accountManagers, effectiveAmMonth]);

  const amScopedTotals = useMemo(() => {
    const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
    return {
      headcount: amScopedMetrics.length,
      totalProjects: amScopedMetrics.reduce((s, a) => s + a.projectCount, 0),
      totalSignedContractCny: round2(amScopedMetrics.reduce((s, a) => s + a.signedContractCny, 0)),
      totalActualCollectionCny: round2(amScopedMetrics.reduce((s, a) => s + a.actualCollectionCny, 0)),
      totalOutflowCny: round2(amScopedMetrics.reduce((s, a) => s + a.outflowCny, 0)),
      totalNetContributionCny: round2(amScopedMetrics.reduce((s, a) => s + a.netContributionCny, 0)),
      totalHighRiskProjects: amScopedMetrics.reduce((s, a) => s + a.highRiskProjects, 0),
    };
  }, [amScopedMetrics]);

  const pmTotalBudgetCny = useMemo(
    () =>
      Math.round(
        (projectManagers.reduce((s, p) => s + p.totalBudgetCny, 0) + Number.EPSILON) * 100,
      ) / 100,
    [projectManagers],
  );

  const scopedProjects = useMemo(() => {
    const allowedSet = new Set(allowedDepts);
    const hasBounds = Boolean(activeStartDate && activeEndDate);
    const isNarrower = Boolean(
      hasBounds &&
        ((datasetDateBounds.minDate && activeStartDate > datasetDateBounds.minDate) ||
          (datasetDateBounds.maxDate && activeEndDate < datasetDateBounds.maxDate)),
    );
    const periodByContract = new Map<string, { coll: number; spend: number }>();
    if (hasBounds && tab3Dataset.records.length > 0) {
      for (const r of tab3Dataset.records) {
        if (r.isPeriodExpense || !r.contractNo) continue;
        if (!r.date || r.date < activeStartDate || r.date > activeEndDate) continue;
        if (allowedSet.size > 0 && !allowedSet.has(r.departmentKey)) continue;
        const slot = periodByContract.get(r.contractNo) ?? { coll: 0, spend: 0 };
        if (r.direction === 'inflow') slot.coll += r.amountCny;
        else if (r.direction === 'outflow') slot.spend += r.amountCny;
        periodByContract.set(r.contractNo, slot);
      }
    }
    return tab3Dataset.projects
      .filter((p) => {
        if (allowedSet.size > 0 && !allowedSet.has(p.departmentKey)) return false;
        if (!hasBounds) return true;
        const overlaps =
          (!p.ganttStart || p.ganttStart <= activeEndDate) &&
          (!p.ganttEnd || p.ganttEnd >= activeStartDate);
        return overlaps || periodByContract.has(p.contractNo);
      })
      .map((p) => {
        if (!isNarrower || tab3Dataset.records.length === 0) return p;
        const period = periodByContract.get(p.contractNo) ?? { coll: 0, spend: 0 };
        const coll = Math.round(period.coll * 100) / 100;
        const spend = Math.round(period.spend * 100) / 100;
        return {
          ...p,
          actualCollectionCny: coll,
          actualSpendCny: spend,
          advanceGapCny: Math.round((spend - coll) * 100) / 100,
        };
      });
  }, [
    activeEndDate,
    activeStartDate,
    allowedDepts,
    datasetDateBounds.maxDate,
    datasetDateBounds.minDate,
    tab3Dataset.projects,
    tab3Dataset.records,
  ]);

  const orgTreeNodes = useMemo(
    () =>
      buildNovaPulseOrgHierarchyNodes(
        tab3Dataset,
        isZh ? 'zh' : 'en',
        getDepartmentLabel,
        allowedDepts.length > 0 ? allowedDepts : undefined,
      ),
    [allowedDepts, getDepartmentLabel, isZh, tab3Dataset],
  );

  const orgFieldGroup = useMemo<OrgFieldGroupMeta>(
    () => ({
      nodeIdField: 'departmentKey',
      labelField: 'departmentName',
      subNodeField: 'salesSubDept',
      backingFields: ['departmentKey', 'salesSubDept'],
      nodes: orgTreeNodes,
    }),
    [orgTreeNodes],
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
      },
    }),
    [orgFieldGroup, orgTreeNodes, viewerOrgNodeIds],
  );

  const filterFields = useMemo<FilterFieldDef[]>(() => {
    const atRiskCount = scopedProjects.filter(isProjectAtRisk).length;
    const healthyCount = scopedProjects.length - atRiskCount;
    const statusCounts = getFeishuProjectStatusCounts(effectiveDept, role, tab3Dataset);
    return [
      {
        id: 'department',
        label: txt('组织', 'Organization'),
        kind: 'org_hierarchy',
        orgFieldGroup,
        orgNodes: orgTreeNodes,
        options: orgTreeNodes.map((n) => ({
          value: n.id,
          label: n.fullLabel ?? n.label,
        })),
      },
      {
        id: 'riskStatus',
        label: txt('风险状态', 'Risk Status'),
        options: [
          { value: 'at_risk', label: txt('存在风险', 'At Risk'), count: atRiskCount },
          { value: 'healthy', label: txt('正常履约', 'Healthy'), count: healthyCount },
        ],
      },
      {
        id: 'status',
        label: txt('项目状态', 'Project Status'),
        options: statusCounts.map(({ meta, count }) => ({
          value: meta.key,
          label: isZh ? meta.labelZh : meta.labelEn,
          count,
        })),
      },
    ];
  }, [effectiveDept, isZh, orgFieldGroup, orgTreeNodes, role, scopedProjects, tab3Dataset]);

  const filteredProjectsByConditions = useMemo(() => {
    const supportedConditions = conditions.filter((c) =>
      SUPPORTED_PROJECT_FILTER_FIELDS.has(c.field),
    );
    return scopedProjects.filter((p) => {
      for (const cond of supportedConditions) {
        if (cond.field === 'department' && isOrgFilterOperator(cond.operator)) {
          const baseDeptLabel = p.departmentName || getDepartmentLabel(p.departmentKey);
          const subTrim = p.salesSubDept?.trim() ?? '';
          const hasDistinctSub = Boolean(
            subTrim &&
              subTrim !== '未标注' &&
              subTrim.toLowerCase() !== baseDeptLabel.toLowerCase() &&
              subTrim.toLowerCase() !== p.departmentKey.toLowerCase(),
          );
          const projectOrgToken = hasDistinctSub
            ? `l2:${p.departmentKey}:${subTrim}`
            : p.departmentKey;
          if (!evaluateFilterCondition(p, cond, () => projectOrgToken, filterEvalContext)) {
            return false;
          }
          continue;
        }
        const ok = evaluateFilterCondition(
          p,
          cond,
          (row, field) => {
            if (field === 'department') {
              return [row.departmentKey, row.orgUnitId ?? '', ...(row.orgNodeIds ?? [])].filter(Boolean);
            }
            if (field === 'riskStatus') return isProjectAtRisk(row) ? 'at_risk' : 'healthy';
            if (field === 'status') {
              return resolveCanonicalProjectStatusMeta(row.statusLabelZh || row.statusKey).key;
            }
            return undefined;
          },
          filterEvalContext,
        );
        if (!ok) return false;
      }
      return true;
    });
  }, [conditions, filterEvalContext, getDepartmentLabel, scopedProjects]);

  const hasProjectConditions = conditions.some(
    (c) => c.values.length > 0 || isOrgFilterOperator(c.operator),
  );

  const barData = useMemo<HorizontalBarDatum[]>(() => {
    if (chartMode === 'am_net_contribution') {
      return [...amScopedMetrics]
        .sort((a, b) => b.netContributionCny - a.netContributionCny)
        .map((am) => {
          const maskedName = maskName(shortManagerName(am.name));
          const dir = resolveDirectoryUser({ userId: am.rawId, name: am.name });
          const avatarSrc = optimizeFeishuAvatarUrl(dir?.avatarUrl, 72);
          return {
            key: am.id,
            label: maskedName,
            leading: (
              <Avatar
                name={am.name}
                src={avatarSrc}
                size="sm"
                masked={privacyMask}
                style={{ width: 22, height: 22, fontSize: 10 }}
              />
            ),
            value: am.netContributionCny,
            formattedValue: formatCompactCurrency(am.netContributionCny, {
              signed: am.netContributionCny < 0,
            }),
            meta: `${txt('回款', 'Coll')} ${formatCompactCurrency(am.actualCollectionCny)} / ${txt('支出', 'Spend')} ${formatCompactCurrency(am.outflowCny)}`,
            tone: am.netContributionCny < 0 ? 'danger' : 'default',
            interactive: true,
          };
        });
    }

    const sortedPms = [...projectManagers].sort((a, b) => {
      if (chartMode === 'pm_collection_rate') return b.collectionRatePct - a.collectionRatePct;
      if (chartMode === 'pm_collected') return b.totalCollectedCny - a.totalCollectedCny;
      return b.totalContractCny - a.totalContractCny;
    });

    return sortedPms.map((pm) => {
      const maskedPm = maskName(shortManagerName(pm.pm));
      const dir = resolveDirectoryUser({ userId: pm.pmUserId ?? undefined, name: pm.pm });
      const avatarSrc = optimizeFeishuAvatarUrl(dir?.avatarUrl, 72);
      const pmKey = getPmPersonKey(pm);
      const leading = (
        <Avatar
          name={pm.pm}
          src={avatarSrc}
          size="sm"
          masked={privacyMask}
          style={{ width: 22, height: 22, fontSize: 10 }}
        />
      );

      if (chartMode === 'pm_collection_rate') {
        return {
          key: pmKey,
          label: maskedPm,
          leading,
          value: pm.collectionRatePct,
          formattedValue: `${pm.collectionRatePct.toFixed(1)}%`,
          meta: `${formatCompactCurrency(pm.totalCollectedCny)} / ${formatCompactCurrency(pm.totalContractCny)}`,
          interactive: true,
        };
      }
      if (chartMode === 'pm_collected') {
        return {
          key: pmKey,
          label: maskedPm,
          leading,
          value: pm.totalCollectedCny,
          formattedValue: formatCompactCurrency(pm.totalCollectedCny),
          meta: `${pm.collectionRatePct.toFixed(1)}% · ${txt('合同', 'Contract')} ${formatCompactCurrency(pm.totalContractCny)}`,
          interactive: true,
        };
      }
      return {
        key: pmKey,
        label: maskedPm,
        leading,
        value: pm.totalContractCny,
        formattedValue: formatCompactCurrency(pm.totalContractCny),
        meta: `${txt('已回款', 'Coll')} ${formatCompactCurrency(pm.totalCollectedCny)} (${pm.collectionRatePct.toFixed(1)}%)`,
        interactive: true,
      };
    });
  }, [
    amScopedMetrics,
    chartMode,
    formatCompactCurrency,
    isZh,
    maskName,
    privacyMask,
    projectManagers,
    resolveDirectoryUser,
  ]);

  const handleManagerBarClick = useCallback(
    (datum: HorizontalBarDatum) => {
      if (datum.key.startsWith('am::')) {
        const am = amScopedMetrics.find((item) => item.id === datum.key);
        if (am) {
          navigateViaEntityRelation(relationResolver, {
            entityType: 'person',
            entityId: am.name,
            displayLabel: am.name,
            sourceContext: 'manager-efficiency',
          });
        }
        return;
      }
      const pm = projectManagers.find((item) => getPmPersonKey(item) === datum.key);
      if (pm) {
        navigateViaEntityRelation(relationResolver, {
          entityType: 'person',
          entityId: pm.pm,
          displayLabel: pm.pm,
          sourceContext: 'manager-efficiency',
        });
      }
    },
    [amScopedMetrics, projectManagers, relationResolver],
  );

  const riskDonutData = useMemo<DonutChartDatum[]>(() => {
    if (donutMode === 'status') {
      const counts = new Map<string, { label: string; count: number; color?: string }>();
      for (const p of filteredProjectsByConditions) {
        const meta = getProjectStatusMeta(p.statusLabelZh);
        const label = isZh ? meta.labelZh : meta.labelEn;
        const slot = counts.get(meta.key) ?? {
          label,
          count: 0,
          color:
            meta.key === 'in_progress'
              ? 'var(--series-1)'
              : meta.key === 'ongoing_service'
                ? 'var(--series-4)'
                : meta.key === 'not_started'
                  ? 'var(--series-3)'
                  : meta.key === 'on_hold'
                    ? 'var(--warning)'
                    : 'var(--danger)',
        };
        slot.count += 1;
        counts.set(meta.key, slot);
      }
      return Array.from(counts.entries())
        .map(([key, v]) => ({
          key,
          label: v.label,
          value: v.count,
          color: v.color,
        }))
        .sort((a, b) => b.value - a.value);
    }

    let healthy = 0;
    let overBudget = 0;
    let atRisk = 0;
    let notStarted = 0;

    for (const p of filteredProjectsByConditions) {
      if (p.statusKey === 'on_hold' || p.statusKey === 'terminated') {
        atRisk += 1;
      } else if (p.budgetBurnPct !== null && p.budgetBurnPct > 100) {
        overBudget += 1;
      } else if (p.statusKey === 'not_started') {
        notStarted += 1;
      } else {
        healthy += 1;
      }
    }

    return [
      { key: 'healthy', label: txt('正常交付/运维', 'Healthy Delivery'), value: healthy, color: 'var(--series-1)' },
      { key: 'over_budget', label: txt('预算超支 (>100%)', 'Over Budget (>100%)'), value: overBudget, color: 'var(--warning)' },
      { key: 'at_risk', label: txt('已搁置或已终止', 'On Hold / Terminated'), value: atRisk, color: 'var(--danger)' },
      { key: 'not_started', label: txt('未启动待入场', 'Not Started'), value: notStarted, color: 'var(--series-3)' },
    ].filter((d) => d.value > 0);
  }, [donutMode, filteredProjectsByConditions, isZh]);

  const matchingPmIdentities = useMemo(
    () =>
      filteredProjectsByConditions.map((p) => ({
        userId: p.pmUserId?.trim() || null,
        normName: (p.pm.trim() || '未分配 PM').toLowerCase(),
      })),
    [filteredProjectsByConditions],
  );
  const matchingAmIdentities = useMemo(
    () =>
      filteredProjectsByConditions.map((p) => ({
        userId: p.salesOwnerUserId?.trim() || null,
        normName: p.salesOwner.trim().toLowerCase(),
      })),
    [filteredProjectsByConditions],
  );

  const resolveManagerOrgInfo = useCallback(
    (
      userId: string | undefined,
      name: string,
      departmentKey: DepartmentKey,
      fallbackOrgPath?: string | null,
    ): { label: string; entityId: string } => {
      const dir = resolveDirectoryUser({ userId, name });
      const l1Name = dir?.l1DeptName?.trim() || getDepartmentLabel(departmentKey);
      const explicitL2 = dir?.l2DeptName?.trim() || '';
      const dirPathParts = (dir?.departmentPath ?? [])
        .map((s) => s.trim())
        .filter(Boolean);
      const extractL2FromParts = (parts: string[]): string | null => {
        if (parts.length < 2) return null;
        const tail = parts[parts.length - 1] ?? '';
        return tail && tail !== '未标注' && tail !== l1Name ? tail : null;
      };

      let label: string;
      let l2Name: string | null =
        explicitL2 && explicitL2 !== '未标注' && explicitL2 !== l1Name ? explicitL2 : null;

      if (dirPathParts.length > 0) {
        label = dirPathParts.join(' / ');
        l2Name = l2Name ?? extractL2FromParts(dirPathParts);
      } else if (dir?.l1DeptName?.trim() && explicitL2 && explicitL2 !== dir.l1DeptName.trim()) {
        label = `${dir.l1DeptName.trim()} / ${explicitL2}`;
      } else if (dir?.l1DeptName?.trim()) {
        label = dir.l1DeptName.trim();
      } else if (fallbackOrgPath?.trim()) {
        label = fallbackOrgPath.trim();
        l2Name =
          l2Name ??
          extractL2FromParts(
            fallbackOrgPath
              .split('/')
              .map((s) => s.trim())
              .filter(Boolean),
          );
      } else {
        label = getDepartmentLabel(departmentKey);
      }

      const entityId = l2Name ? makeL2DepartmentKey(l2Name, departmentKey) : departmentKey;
      return { label, entityId };
    },
    [getDepartmentLabel, resolveDirectoryUser],
  );

  const pmRows = useMemo<PmTableRow[]>(() => {
    const q = searchQuery.trim().toLowerCase();
    return projectManagers
      .map((pm) => {
        const orgInfo = resolveManagerOrgInfo(pm.pmUserId ?? undefined, pm.pm, pm.departmentKey);
        return {
          ...pm,
          id: getPmPersonKey(pm),
          deptLabel: orgInfo.label,
          deptEntityId: orgInfo.entityId,
          burnDisplay: pm.avgBudgetBurnPct ?? -1,
        };
      })
      .filter((pm) => {
        if (
          hasProjectConditions &&
          !matchesPersonIdentity(pm.pmUserId, pm.pm, matchingPmIdentities)
        ) {
          return false;
        }
        if (!q) return true;
        return (
          pm.pm.toLowerCase().includes(q) ||
          pm.deptLabel.toLowerCase().includes(q) ||
          getDepartmentLabel(pm.departmentKey).toLowerCase().includes(q) ||
          (pm.departmentKeys ?? []).some((dk) => getDepartmentLabel(dk).toLowerCase().includes(q))
        );
      });
  }, [
    getDepartmentLabel,
    hasProjectConditions,
    matchingPmIdentities,
    projectManagers,
    resolveManagerOrgInfo,
    searchQuery,
  ]);

  const amRows = useMemo<AmTableRow[]>(() => {
    const q = searchQuery.trim().toLowerCase();
    return amScopedMetrics
      .map((am) => {
        const orgInfo = resolveManagerOrgInfo(am.rawId, am.name, am.departmentKey, am.orgPath);
        return {
          ...am,
          deptLabel: orgInfo.label,
          deptEntityId: orgInfo.entityId,
        };
      })
      .filter((am) => {
        if (
          hasProjectConditions &&
          !matchesPersonIdentity(resolveExplicitAmId(am) || null, am.name, matchingAmIdentities)
        ) {
          return false;
        }
        if (!q) return true;
        return (
          am.name.toLowerCase().includes(q) ||
          am.deptLabel.toLowerCase().includes(q) ||
          getDepartmentLabel(am.departmentKey).toLowerCase().includes(q) ||
          (am.departmentKeys ?? []).some((dk) => getDepartmentLabel(dk).toLowerCase().includes(q))
        );
      });
  }, [
    amScopedMetrics,
    getDepartmentLabel,
    hasProjectConditions,
    matchingAmIdentities,
    resolveManagerOrgInfo,
    searchQuery,
  ]);

  const amMonthOptions = useMemo(
    () => [
      { value: 'all', label: isZh ? '全部月份累计' : 'All Months' },
      ...amAvailableMonths.map((ym) => ({ value: ym, label: formatMonth(ym) })),
    ],
    [amAvailableMonths, formatMonth, isZh],
  );

  const linkedManagerFields = useMemo<FilterFieldDef[]>(() => {
    const pmCounts = new Map<string, number>();
    const amCounts = new Map<string, number>();
    for (const p of filteredProjectsByConditions) {
      if (!isProjectAllowedByDataSource(p, effectivePermissions)) continue;
      const pmName = p.pm.trim() || '未分配 PM';
      pmCounts.set(pmName, (pmCounts.get(pmName) ?? 0) + 1);
      if (p.salesOwner) amCounts.set(p.salesOwner, (amCounts.get(p.salesOwner) ?? 0) + 1);
    }
    for (const cond of linkedManagerConditions) {
      const targetMap = cond.field === 'pm' ? pmCounts : cond.field === 'am' ? amCounts : null;
      if (!targetMap) continue;
      for (const val of cond.values) {
        if (val && !targetMap.has(val)) targetMap.set(val, 0);
      }
    }
    const buildOptions = (counts: Map<string, number>) =>
      Array.from(counts.entries())
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], isZh ? 'zh-CN' : 'en'))
        .map(([name, count]) => ({
          value: name,
          label: shortManagerName(name),
          count,
          avatar: {
            name,
            src: resolveDirectoryUser({ name })?.avatarUrl,
          },
        }));

    const fields: FilterFieldDef[] = [];
    if (pmCounts.size > 0) {
      fields.push({
        id: 'pm',
        label: isZh ? '交付经理 (PM)' : 'Delivery PM',
        mask: 'name',
        options: buildOptions(pmCounts),
      });
    }
    if (amCounts.size > 0) {
      fields.push({
        id: 'am',
        label: isZh ? '客户经理 (AM)' : 'Account Manager',
        mask: 'name',
        options: buildOptions(amCounts),
      });
    }
    return fields;
  }, [
    effectivePermissions,
    filteredProjectsByConditions,
    isZh,
    linkedManagerConditions,
    resolveDirectoryUser,
  ]);

  const toggleLinkedManager = useCallback((roleType: 'pm' | 'am', name: string) => {
    setLinkedManagerConditions((prev) => {
      const isExact =
        prev.length === 1 &&
        prev[0]?.field === roleType &&
        prev[0]?.operator === 'in' &&
        prev[0]?.values.length === 1 &&
        prev[0]?.values[0] === name;
      return isExact ? [] : [{ field: roleType, operator: 'in', values: [name] }];
    });
  }, []);

  const linkedProjects = useMemo<LinkedProjectRow[]>(() => {
    const q = searchQuery.trim().toLowerCase();
    const activeManagerConds = linkedManagerConditions.filter((c) =>
      SUPPORTED_MANAGER_FILTER_FIELDS.has(c.field),
    );
    return filteredProjectsByConditions
      .filter((p) => isProjectAllowedByDataSource(p, effectivePermissions))
      .filter((p) => {
        if (
          !evaluateFilterConditions(p, activeManagerConds, (row, field) =>
            field === 'am' ? row.salesOwner : row.pm.trim() || '未分配 PM',
          )
        ) {
          return false;
        }
        if (!q) return true;
        return (
          p.name.toLowerCase().includes(q) ||
          p.contractNo.toLowerCase().includes(q) ||
          p.client.toLowerCase().includes(q) ||
          (p.pm.trim() || '未分配 PM').toLowerCase().includes(q) ||
          p.salesOwner.toLowerCase().includes(q)
        );
      })
      .map((p) => {
        const meta = resolveCanonicalProjectStatusMeta(p.statusLabelZh || p.statusKey);
        const allowBudget = isBudgetReviewAllowedByDataSource(p, effectivePermissions);
        return {
          ...p,
          budgetReviewStatus: allowBudget ? p.budgetReviewStatus : null,
          statusText: isZh ? meta.labelZh : meta.labelEn,
          burnSort: p.budgetBurnPct ?? -1,
        };
      });
  }, [effectivePermissions, filteredProjectsByConditions, isZh, linkedManagerConditions, searchQuery]);

  const pmColumns = useMemo<DataColumn<PmTableRow>[]>(
    () => [
      {
        key: 'pm',
        label: txt('交付经理 (PM)', 'Delivery PM'),
        sortable: true,
        render: (_v, row) => {
          const isSelected = linkedManagerConditions.some(
            (c) => c.field === 'pm' && c.operator === 'in' && c.values.includes(row.pm),
          );
          return (
            <span className={styles.personCellInline}>
              <EntityRelationValue
                entityType="person"
                entityId={row.pm}
                label={row.pm}
                sourceContext="manager-efficiency"
                linkClassName={styles.personLinkBtn}
                trailing={
                  <ArrowUpRight
                    size={13}
                    strokeWidth={1.75}
                    className={styles.personLinkIcon}
                    aria-hidden="true"
                  />
                }
              >
                <PersonField name={row.pm} userId={row.pmUserId ?? undefined} showAvatar className={styles.personLinkText} />
              </EntityRelationValue>
              {isSelected && (
                <span className={styles.activeTag}>· {txt('已筛选', 'Filtered')}</span>
              )}
            </span>
          );
        },
      },
      {
        key: 'deptLabel',
        label: txt('组织', 'Organization'),
        sortable: true,
        render: (_v, row) => (
          <EntityRelationValue
            entityType="department"
            entityId={row.deptEntityId}
            label={row.deptLabel}
            sourceContext="manager-efficiency"
            variant="unstyled"
          >
            <Badge color={getDeptBadgeColor(row.departmentKey, orderedDeptKeys)} size="sm">
              {row.deptLabel}
            </Badge>
          </EntityRelationValue>
        ),
      },
      {
        key: 'projectCount',
        label: txt('负责项目数', 'Projects'),
        sortable: true,
        numeric: true,
        render: (_v, row) => (
          <span className={styles.inlineNumMeta}>
            {row.projectCount}{' '}
            <span className={styles.cellSubInline}>
              ({row.activeProjectCount} {txt('活跃', 'act')} / {row.onHoldOrTerminatedCount}{' '}
              {txt('风险', 'risk')})
            </span>
          </span>
        ),
      },
      {
        key: 'totalContractCny',
        label: txt('合同总额', 'Contract Total'),
        sortable: true,
        numeric: true,
        render: (v) => <span className={styles.cellNumStrong}>{formatCompactCurrency(Number(v))}</span>,
      },
      {
        key: 'totalBudgetCny',
        label: txt('核定预算', 'Approved Budget'),
        sortable: true,
        numeric: true,
        render: (v) => formatCompactCurrency(Number(v)),
      },
      {
        key: 'totalCollectedCny',
        label: txt('已回款', 'Collected'),
        sortable: true,
        numeric: true,
        render: (v) => formatCompactCurrency(Number(v)),
      },
      {
        key: 'totalSpendCny',
        label: txt('已支出', 'Spend'),
        sortable: true,
        numeric: true,
        render: (v) => formatCompactCurrency(Number(v)),
      },
      {
        key: 'netAdvanceGapCny',
        label: t.managerEfficiencyPage.netAdvanceGap,
        sortable: true,
        numeric: true,
        render: (v) => {
          const gap = Number(v);
          return (
            <span className={gap > 0 ? styles.toneNegative : styles.tonePositive}>
              {formatCompactCurrency(gap, { signed: true })}
            </span>
          );
        },
      },
      {
        key: 'collectionRatePct',
        label: t.managerEfficiencyPage.collectionRate,
        sortable: true,
        numeric: true,
        render: (v) => {
          const pct = Number(v);
          return (
            <Badge tone={pct >= 50 ? 'success' : pct > 0 ? 'warning' : 'neutral'} size="sm">
              {pct.toFixed(1)}%
            </Badge>
          );
        },
      },
      {
        key: 'burnDisplay',
        label: t.managerEfficiencyPage.avgBudgetBurn,
        sortable: true,
        numeric: true,
        render: (_v, row) => {
          if (row.avgBudgetBurnPct === null) return <span className={styles.cellSub}>—</span>;
          const tone =
            row.avgBudgetBurnPct > 100
              ? 'danger'
              : row.avgBudgetBurnPct > 80
                ? 'warning'
                : 'success';
          return (
            <Badge tone={tone} size="sm">
              {row.avgBudgetBurnPct.toFixed(1)}%
            </Badge>
          );
        },
      },
    ],
    [formatCompactCurrency, isZh, linkedManagerConditions, orderedDeptKeys, t.managerEfficiencyPage],
  );

  const amColumns = useMemo<DataColumn<AmTableRow>[]>(
    () => [
      {
        key: 'name',
        label: txt('客户经理', 'Account Manager'),
        sortable: true,
        render: (_v, row) => {
          const isSelected = linkedManagerConditions.some(
            (c) => c.field === 'am' && c.operator === 'in' && c.values.includes(row.name),
          );
          return (
            <span className={styles.personCellInline}>
              <EntityRelationValue
                entityType="person"
                entityId={row.name}
                label={row.name}
                sourceContext="manager-efficiency"
                linkClassName={styles.personLinkBtn}
                trailing={
                  <ArrowUpRight
                    size={13}
                    strokeWidth={1.75}
                    className={styles.personLinkIcon}
                    aria-hidden="true"
                  />
                }
              >
                <PersonField name={row.name} userId={row.rawId} showAvatar className={styles.personLinkText} />
              </EntityRelationValue>
              {isSelected && (
                <span className={styles.activeTag}>· {txt('已筛选', 'Filtered')}</span>
              )}
            </span>
          );
        },
      },
      {
        key: 'deptLabel',
        label: txt('组织', 'Organization'),
        sortable: true,
        render: (_v, row) => (
          <EntityRelationValue
            entityType="department"
            entityId={row.deptEntityId}
            label={row.deptLabel}
            sourceContext="manager-efficiency"
            variant="unstyled"
          >
            <Badge color={getDeptBadgeColor(row.departmentKey, orderedDeptKeys)} size="sm">
              {row.deptLabel}
            </Badge>
          </EntityRelationValue>
        ),
      },
      {
        key: 'projectCount',
        label: txt('在管项目数', 'Projects'),
        sortable: true,
        numeric: true,
      },
      {
        key: 'signedContractCny',
        label: txt('签约总额', 'Signed Contract'),
        sortable: true,
        numeric: true,
        render: (v) => (Number(v) > 0 ? formatCompactCurrency(Number(v)) : '—'),
      },
      {
        key: 'actualCollectionCny',
        label: effectiveAmMonth === 'all' ? txt('累计回款', 'Total Collected') : txt('当月回款', 'Month Collected'),
        sortable: true,
        numeric: true,
        render: (v) => <span className={styles.cellNumStrong}>{formatCompactCurrency(Number(v))}</span>,
      },
      {
        key: 'outflowCny',
        label: effectiveAmMonth === 'all' ? txt('累计支出', 'Total Spend') : txt('当月支出', 'Month Spend'),
        sortable: true,
        numeric: true,
        render: (v) => formatCompactCurrency(Number(v)),
      },
      {
        key: 'netContributionCny',
        label: txt('净贡献', 'Net Contribution'),
        sortable: true,
        numeric: true,
        render: (v) => {
          const val = Number(v);
          return (
            <span className={val < 0 ? styles.toneNegative : styles.tonePositive}>
              {formatCompactCurrency(val, { signed: true })}
            </span>
          );
        },
      },
      {
        key: 'highRiskProjects',
        label: txt('高风险项目数', 'High-Risk Projects'),
        sortable: true,
        numeric: true,
        render: (v) => {
          const count = Number(v);
          return count > 0 ? (
            <Badge tone="danger" size="sm">
              {count}
            </Badge>
          ) : (
            <span className={styles.cellSub}>0</span>
          );
        },
      },
    ],
    [
      effectiveAmMonth,
      formatCompactCurrency,
      isZh,
      orderedDeptKeys,
      linkedManagerConditions,
    ],
  );

  const projectColumns = useMemo<DataColumn<LinkedProjectRow>[]>(
    () => [
      {
        key: 'contractNo',
        label: txt('合同号', 'Contract'),
        sortable: true,
        render: (v) => (
          <EntityRelationValue
            entityType="project"
            entityId={String(v || '')}
            label={String(v || '')}
            className={styles.cellSub}
          >
            <ContractField code={String(v)} />
          </EntityRelationValue>
        ),
      },
      {
        key: 'name',
        label: txt('合同项目', 'Project'),
        sortable: true,
        render: (_v, row) => (
          <EntityRelationValue
            entityType="project"
            entityId={row.contractNo}
            label={row.name}
            className={styles.cellNameRow}
            trailing={
              <ArrowUpRight size={14} strokeWidth={1.75} className={styles.projectIcon} aria-hidden="true" />
            }
          >
            <ProjectField name={row.name} className={styles.cellName} />
          </EntityRelationValue>
        ),
      },
      {
        key: 'client',
        label: txt('客户', 'Client'),
        sortable: true,
        render: (v) => (
          <EntityRelationValue
            entityType="client"
            entityId={String(v || '')}
            label={String(v || '')}
            sourceContext="manager-efficiency"
            className={styles.cellSub}
          >
            <ProjectField name={String(v || '')} />
          </EntityRelationValue>
        ),
      },
      {
        key: 'pm',
        label: txt('交付 PM', 'PM'),
        sortable: true,
        render: (v, row) => (
          <EntityRelationValue
            entityType="person"
            entityId={String(v || '')}
            label={String(v || '')}
            sourceContext="manager-efficiency"
          >
            <PersonField
              name={String(v || '')}
              userId={row.pmUserId}
              displayText={shortManagerName(String(v || ''))}
              showAvatar
            />
          </EntityRelationValue>
        ),
      },
      {
        key: 'salesOwner',
        label: txt('客户经理', 'AM'),
        sortable: true,
        render: (v, row) => (
          <EntityRelationValue
            entityType="person"
            entityId={String(v || '')}
            label={String(v || '')}
            sourceContext="manager-efficiency"
          >
            <PersonField
              name={String(v || '')}
              userId={row.salesOwnerUserId}
              displayText={shortManagerName(String(v || ''))}
              showAvatar
            />
          </EntityRelationValue>
        ),
      },
      {
        key: 'statusText',
        label: txt('项目状态', 'Status'),
        sortable: true,
        render: (_v, row) => {
          const meta = resolveCanonicalProjectStatusMeta(row.statusLabelZh || row.statusKey);
          const tone =
            meta.tone === 'green' || meta.tone === 'teal'
              ? 'success'
              : meta.tone === 'rose'
                ? 'danger'
                : meta.tone === 'amber'
                  ? 'warning'
                  : meta.tone === 'sky'
                    ? 'info'
                    : 'neutral';
          return (
            <Badge tone={tone} size="sm">
              {row.statusText}
            </Badge>
          );
        },
      },
      {
        key: 'contractAmountCny',
        label: txt('合同额', 'Contract'),
        sortable: true,
        numeric: true,
        render: (v) => <span className={styles.cellNumStrong}>{formatCompactCurrency(Number(v))}</span>,
      },
      {
        key: 'actualCollectionCny',
        label: txt('已回款', 'Collected'),
        sortable: true,
        numeric: true,
        render: (v) => formatCompactCurrency(Number(v)),
      },
      {
        key: 'burnSort',
        label: t.kpi.budgetBurn,
        sortable: true,
        numeric: true,
        render: (_v, row) => {
          if (row.budgetBurnPct === null) return <span className={styles.cellSub}>—</span>;
          const tone =
            row.budgetBurnPct > 100
              ? 'danger'
              : row.budgetBurnPct > 80
                ? 'warning'
                : 'success';
          return (
            <Badge tone={tone} size="sm">
              {row.budgetBurnPct.toFixed(1)}%
            </Badge>
          );
        },
      },
      {
        key: 'advanceGapCny',
        label: t.kpi.advanceGap,
        sortable: true,
        numeric: true,
        render: (v) => {
          const gap = Number(v);
          return (
            <span className={gap > 0 ? styles.toneNegative : styles.tonePositive}>
              {formatCompactCurrency(gap, { signed: true })}
            </span>
          );
        },
      },
    ],
    [formatCompactCurrency, isZh, t.kpi],
  );

  const pmNetGap = pmTotals.totalSpendCny - pmTotals.totalCollectedCny;
  const atRiskProjectCount = scopedProjects.filter(
    (p) =>
      p.statusKey === 'on_hold' ||
      p.statusKey === 'terminated' ||
      (p.budgetBurnPct !== null && p.budgetBurnPct > 100),
  ).length;
  const activeProjectCount = scopedProjects.filter(
    (p) => p.statusKey === 'in_progress' || p.statusKey === 'ongoing_service',
  ).length;

  const conversionBarAiConfig = useMemo<ChartAiConfig>(() => {
    const topPmByRate = [...projectManagers].sort((a, b) => b.collectionRatePct - a.collectionRatePct)[0];
    const lagPmByRate = [...projectManagers].sort((a, b) => a.collectionRatePct - b.collectionRatePct)[0];
    const topAm = [...amScopedMetrics].sort((a, b) => b.netContributionCny - a.netContributionCny)[0];
    const topBar = barData[0];

    return {
      chartTitle: txt('签约与回款转化排行', 'Contract & Collection Conversion'),
      answer: {
        segments:
          chartMode === 'am_net_contribution'
            ? [
                {
                  text: txt('客户经理中净贡献最高为 ', 'Top AM net contribution belongs to '),
                },
                {
                  text: topAm
                    ? `${maskName(shortManagerName(topAm.name))} (${formatCompactCurrency(topAm.netContributionCny, { signed: true })})`
                    : '—',
                  driver: 'top-m',
                },
                {
                  text: txt('；当前范围客户经理回款合计 ', '; scoped AM collections total '),
                },
                {
                  text: formatCompactCurrency(amScopedTotals.totalActualCollectionCny),
                  driver: 'am-coll',
                },
                {
                  text: txt('，签约总额 ', ' against signed contracts of '),
                },
                {
                  text: formatCompactCurrency(amScopedTotals.totalSignedContractCny),
                  driver: 'am-signed',
                },
                { text: '。' },
              ]
            : [
                {
                  text: txt('PM 总体合同回款率为 ', 'Portfolio PM collection rate stands at '),
                },
                {
                  text: `${pmTotals.avgCollectionRatePct.toFixed(1)}%`,
                  driver: 'avg-r',
                },
                {
                  text: txt('；当前视图首位经理为 ', '; current leader is '),
                },
                {
                  text: topBar
                    ? `${topBar.label} (${chartMode === 'pm_collection_rate' ? `${topBar.value.toFixed(1)}%` : formatCompactCurrency(topBar.value)})`
                    : '—',
                  driver: 'top-m',
                },
                {
                  text: txt('，回款滞后垫资需关注 ', ', while lowest conversion is '),
                },
                {
                  text: lagPmByRate
                    ? `${maskName(shortManagerName(lagPmByRate.pm))} (${lagPmByRate.collectionRatePct.toFixed(1)}%)`
                    : '—',
                  driver: 'lag-m',
                },
                { text: '。' },
              ],
        drivers:
          chartMode === 'am_net_contribution'
            ? [
                {
                  id: 'top-m',
                  label: topAm ? maskName(shortManagerName(topAm.name)) : txt('首位 AM', 'Top AM'),
                  value: topAm ? topAm.netContributionCny : 0,
                  formatted: topAm
                    ? formatCompactCurrency(topAm.netContributionCny, { signed: true })
                    : '—',
                  tone: 'good',
                },
                {
                  id: 'am-coll',
                  label: txt('客户经理回款', 'AM Collected'),
                  value: amScopedTotals.totalActualCollectionCny,
                  formatted: formatCompactCurrency(amScopedTotals.totalActualCollectionCny),
                  tone: 'neutral',
                },
                {
                  id: 'am-signed',
                  label: txt('签约总额', 'Signed Contract'),
                  value: amScopedTotals.totalSignedContractCny,
                  formatted: formatCompactCurrency(amScopedTotals.totalSignedContractCny),
                  tone: 'good',
                },
              ]
            : [
                {
                  id: 'top-m',
                  label: topBar?.label ?? txt('首位 PM', 'Top PM'),
                  value: topBar?.value ?? 0,
                  formatted: topBar
                    ? chartMode === 'pm_collection_rate'
                      ? `${topBar.value.toFixed(1)}%`
                      : formatCompactCurrency(topBar.value)
                    : '—',
                  tone: 'good',
                },
                {
                  id: 'avg-r',
                  label: txt('整体回款率', 'Portfolio Rate'),
                  value: pmTotals.avgCollectionRatePct,
                  formatted: `${pmTotals.avgCollectionRatePct.toFixed(1)}%`,
                  tone: pmTotals.avgCollectionRatePct >= 65 ? 'good' : 'neutral',
                },
                {
                  id: 'lag-m',
                  label: lagPmByRate
                    ? txt(`${maskName(shortManagerName(lagPmByRate.pm))} 回款率`, `${maskName(shortManagerName(lagPmByRate.pm))} Rate`)
                    : txt('末位 PM', 'Lagging PM'),
                  value: lagPmByRate?.collectionRatePct ?? 0,
                  formatted: `${(lagPmByRate?.collectionRatePct ?? 0).toFixed(1)}%`,
                  tone: 'bad',
                },
              ],
      },
      followUps: [
        {
          id: 'net-gap',
          label: txt('交付净垫资与待审预算缺口', 'Net advance gap & pending reviews'),
          answer: {
            segments: [
              {
                text: txt('PM 在管合同净垫资敞口为 ', 'PM net advance-funding gap totals '),
              },
              {
                text: formatCompactCurrency(pmNetGap, { signed: true }),
                driver: 'gap',
              },
              {
                text: txt('，尚有 ', ' with '),
              },
              {
                text: txt(`${pmTotals.totalPendingReviews} 项待审预算`, `${pmTotals.totalPendingReviews} pending reviews`),
                driver: 'rev',
              },
              { text: '。' },
            ],
            drivers: [
              {
                id: 'gap',
                label: t.managerEfficiencyPage.netAdvanceGap,
                value: pmNetGap,
                formatted: formatCompactCurrency(pmNetGap, { signed: true }),
                tone: pmNetGap > 0 ? 'bad' : 'good',
              },
              {
                id: 'rev',
                label: txt('待审预算变更', 'Pending Reviews'),
                value: pmTotals.totalPendingReviews,
                formatted: String(pmTotals.totalPendingReviews),
                tone: pmTotals.totalPendingReviews > 0 ? 'bad' : 'good',
              },
              {
                id: 'top-rate',
                label: topPmByRate
                  ? txt(`${maskName(shortManagerName(topPmByRate.pm))} 最高回款率`, `${maskName(shortManagerName(topPmByRate.pm))} Best`)
                  : txt('最高回款率', 'Best Rate'),
                value: topPmByRate?.collectionRatePct ?? 0,
                formatted: `${(topPmByRate?.collectionRatePct ?? 0).toFixed(1)}%`,
                tone: 'good',
              },
            ],
          },
        },
        {
          id: 'am-overview',
          label: txt('切换客户经理签约与净贡献视角', 'AM signed contract & net contribution'),
          answer: {
            segments: [
              {
                text: txt('合计在管 ', 'Managing '),
              },
              {
                text: txt(`${amScopedTotals.totalProjects} 个项目`, `${amScopedTotals.totalProjects} projects`),
                driver: 'cli',
              },
              {
                text: txt('，回款合计 ', ' with collections of '),
              },
              {
                text: formatCompactCurrency(amScopedTotals.totalActualCollectionCny),
                driver: 'ar',
              },
              {
                text: txt(' 与净贡献 ', ' and net contribution of '),
              },
              {
                text: formatCompactCurrency(amScopedTotals.totalNetContributionCny, { signed: true }),
                driver: 'net',
              },
              { text: '。' },
            ],
            drivers: [
              {
                id: 'ar',
                label: txt('累计回款', 'Collected'),
                value: amScopedTotals.totalActualCollectionCny,
                formatted: formatCompactCurrency(amScopedTotals.totalActualCollectionCny),
                tone: 'neutral',
              },
              {
                id: 'net',
                label: txt('净贡献', 'Net Contribution'),
                value: amScopedTotals.totalNetContributionCny,
                formatted: formatCompactCurrency(amScopedTotals.totalNetContributionCny, {
                  signed: true,
                }),
                tone: amScopedTotals.totalNetContributionCny >= 0 ? 'good' : 'bad',
              },
              {
                id: 'cli',
                label: txt('在管项目数', 'Managed Projects'),
                value: amScopedTotals.totalProjects,
                formatted: String(amScopedTotals.totalProjects),
                tone: 'neutral',
              },
            ],
          },
        },
      ],
      askAiPrompt: txt(
        '对比各交付经理 (PM) 的合同回款率、垫资敞口及客户经理 (AM) 签约与净贡献，提出催款优先排序。',
        'Compare PM collection rates and advance gaps alongside AM signed contracts and net contribution to prioritize cash collection.',
      ),
    };
  }, [amScopedMetrics, amScopedTotals, barData, chartMode, formatCompactCurrency, isZh, maskName, pmNetGap, pmTotals, projectManagers, t.managerEfficiencyPage.netAdvanceGap]);
  const conversionBarAi = useChartAiInsight(conversionBarAiConfig);

  const riskDonutAiConfig = useMemo<ChartAiConfig>(() => {
    const totalScoped = filteredProjectsByConditions.length;
    const sorted = [...riskDonutData].sort((a, b) => b.value - a.value);
    const primary = sorted[0];
    const secondary = sorted[1];
    const riskShare = totalScoped > 0 ? (atRiskProjectCount / totalScoped) * 100 : 0;

    return {
      chartTitle: txt('交付风险与项目状态分布', 'Delivery Risk & Portfolio Status'),
      answer: {
        segments: [
          {
            text: txt('当前筛选范围内的 ', 'Across the '),
          },
          {
            text: txt(`${totalScoped} 个项目`, `${totalScoped} filtered projects`),
            driver: 'tot-p',
          },
          {
            text: txt(' 中，最大群体为 ', ', the largest segment is '),
          },
          {
            text: primary ? `${primary.label} (${primary.value})` : '—',
            driver: 'p1',
          },
          {
            text: txt('；存在风险/超支项目共 ', '; flagged at-risk / over-budget projects total '),
          },
          {
            text: txt(`${atRiskProjectCount} 个 (${riskShare.toFixed(1)}%)`, `${atRiskProjectCount} (${riskShare.toFixed(1)}%)`),
            driver: 'risk-c',
          },
          { text: '。' },
        ],
        drivers: [
          {
            id: 'p1',
            label: primary?.label ?? txt('主力分布', 'Primary Tier'),
            value: primary?.value ?? 0,
            formatted: primary ? txt(`${primary.value} 个`, `${primary.value}`) : 'good',
            tone: 'good',
          },
          {
            id: 'risk-c',
            label: txt('风险/超支项目', 'At-Risk / Overrun'),
            value: atRiskProjectCount,
            formatted: txt(`${atRiskProjectCount} 个 (${riskShare.toFixed(1)}%)`, `${atRiskProjectCount} (${riskShare.toFixed(1)}%)`),
            tone: atRiskProjectCount > 0 ? 'bad' : 'good',
          },
          {
            id: 'tot-p',
            label: txt('在管项目数', 'Filtered Projects'),
            value: totalScoped,
            formatted: String(totalScoped),
            tone: 'neutral',
          },
        ],
      },
      followUps: [
        {
          id: 'secondary-tier',
          label: txt('次大分布与活跃履约盘子', 'Runner-up tier & active delivery'),
          answer: {
            segments: [
              {
                text: txt('第二大项目群体为 ', 'The runner-up tier is '),
              },
              {
                text: secondary ? `${secondary.label} (${secondary.value})` : '—',
                driver: 'sec',
              },
              {
                text: txt('，全局在手活跃交付/运维项目为 ', ', with active delivery/service projects totaling '),
              },
              {
                text: txt(`${activeProjectCount} 个`, `${activeProjectCount}`),
                driver: 'act',
              },
              { text: '。' },
            ],
            drivers: [
              {
                id: 'sec',
                label: secondary?.label ?? txt('次大分布', 'Runner-Up'),
                value: secondary?.value ?? 0,
                formatted: secondary ? String(secondary.value) : '0',
                tone: 'neutral',
              },
              {
                id: 'act',
                label: txt('在手活跃项目', 'Active Portfolio'),
                value: activeProjectCount,
                formatted: String(activeProjectCount),
                tone: 'good',
              },
              {
                id: 'pm-cnt',
                label: txt('负责 PM 数', 'Assigned PMs'),
                value: pmTotals.pmCount,
                formatted: String(pmTotals.pmCount),
                tone: 'neutral',
              },
            ],
          },
        },
        {
          id: 'budget-burn-check',
          label: txt('预算待审与垫资敞口关联', 'Budget reviews & advance risk'),
          answer: {
            segments: [
              {
                text: txt('当前仍有 ', 'Currently '),
              },
              {
                text: txt(`${pmTotals.totalPendingReviews} 笔待审预算`, `${pmTotals.totalPendingReviews} pending budget reviews`),
                driver: 'rev',
              },
              {
                text: txt(' 与净垫资敞口 ', ' alongside a net advance gap of '),
              },
              {
                text: formatCompactCurrency(pmNetGap, { signed: true }),
                driver: 'gap',
              },
              { text: '。' },
            ],
            drivers: [
              {
                id: 'rev',
                label: txt('待审预算项', 'Pending Reviews'),
                value: pmTotals.totalPendingReviews,
                formatted: String(pmTotals.totalPendingReviews),
                tone: pmTotals.totalPendingReviews > 0 ? 'bad' : 'good',
              },
              {
                id: 'gap',
                label: t.managerEfficiencyPage.netAdvanceGap,
                value: pmNetGap,
                formatted: formatCompactCurrency(pmNetGap, { signed: true }),
                tone: pmNetGap > 0 ? 'bad' : 'good',
              },
              {
                id: 'coll-r',
                label: t.managerEfficiencyPage.collectionRate,
                value: pmTotals.avgCollectionRatePct,
                formatted: `${pmTotals.avgCollectionRatePct.toFixed(1)}%`,
                tone: 'neutral',
              },
            ],
          },
        },
      ],
      askAiPrompt: txt(
        '梳理交付风险分层及超支/搁置项目清单，提出 PM 预算纠偏与里程碑验收建议。',
        'Review delivery risk tiers and flagged over-budget/on-hold projects to suggest PM corrective actions.',
      ),
    };
  }, [activeProjectCount, atRiskProjectCount, filteredProjectsByConditions.length, formatCompactCurrency, isZh, pmNetGap, pmTotals, riskDonutData, t.managerEfficiencyPage]);
  const riskDonutAi = useChartAiInsight(riskDonutAiConfig);

  return (
    <div className={styles.page}>
      <FilterBar
        primary={
          <SegmentedControl
            label={t.drilldown.columns.department}
            value={effectiveDept}
            onValueChange={(next) => setDepartmentScope(next as DepartmentKey | 'all')}
            options={deptSegmentOptions}
          />
        }
        search={{
          value: searchQuery,
          onChange: setSearchQuery,
          placeholder: txt('搜索经理、合同、项目', 'Search manager, contract'),
          ariaLabel: txt('搜索经理或项目', 'Search managers or projects'),
        }}
        fields={filterFields}
        conditions={conditions}
        onConditionsChange={setConditions}
        saveView={{
          isDirty: isViewDirty,
          onReset: handleResetView,
          onSave: (name) =>
            saveCustomView({
              route: 'manager-efficiency',
              name,
              departmentScope,
              search: searchQuery,
              conditions,
              ...buildSavedViewDatePayload({ preset: activeDatePreset, range }),
            }),
          activeCustomViewName,
          existingCustomNames,
          builtInNames,
        }}
        right={<GlobalDateRangePicker pageDefault="ytd" />}
      />
      <DashboardGrid>
        <GridPanel span={3} as="article" surface="card" className={styles.kpiPanel}>
          <p className={styles.kpiLabel}>{txt('PM 合同与核定预算', 'PM Contracts & Budget')}</p>
          <div className={styles.kpiValue}>{formatCompactCurrency(pmTotals.totalContractCny)}</div>
          <div className={styles.kpiMeta}>
            {pmTotals.projectCount} {txt('个项目', 'projects')} · {pmTotals.pmCount}{' '}
            {txt('位 PM', 'PMs')} · {txt('核定预算', 'Budget')} {formatCompactCurrency(pmTotalBudgetCny)}
          </div>
        </GridPanel>

        <GridPanel span={3} as="article" surface="card" className={styles.kpiPanel}>
          <p className={styles.kpiLabel}>{txt('交付合同已回款与回款率', 'Collected Cash & Rate')}</p>
          <div className={styles.kpiValue}>{formatCompactCurrency(pmTotals.totalCollectedCny)}</div>
          <div className={styles.kpiMeta}>
            {t.managerEfficiencyPage.collectionRate}: {pmTotals.avgCollectionRatePct.toFixed(1)}% ·{' '}
            {atRiskProjectCount} {txt('个风险/超支项目', 'at-risk/overrun')}
          </div>
        </GridPanel>

        <GridPanel span={3} as="article" surface="card" className={styles.kpiPanel}>
          <p className={styles.kpiLabel}>{txt('项目支出与净垫资敞口', 'Spend & Net Advance Gap')}</p>
          <div className={styles.kpiValue}>{formatCompactCurrency(pmTotals.totalSpendCny)}</div>
          <div className={styles.kpiMeta}>
            {t.managerEfficiencyPage.netAdvanceGap}:{' '}
            <span className={pmNetGap > 0 ? styles.toneNegative : styles.tonePositive}>
              {formatCompactCurrency(pmNetGap, { signed: true })}
            </span>{' '}
            · {pmTotals.totalPendingReviews} {txt('待审预算', 'reviews')}
          </div>
        </GridPanel>

        <GridPanel span={3} as="article" surface="card" className={styles.kpiPanel}>
          <p className={styles.kpiLabel}>{txt('客户经理回款与净贡献', 'AM Collection & Net Contrib')}</p>
          <div className={styles.kpiValue}>
            {formatCompactCurrency(amScopedTotals.totalActualCollectionCny)}
          </div>
          <div className={styles.kpiMeta}>
            {txt('签约', 'Signed')} {formatCompactCurrency(amScopedTotals.totalSignedContractCny)} ·{' '}
            {txt('净贡献', 'Net')}{' '}
            <span
              className={
                amScopedTotals.totalNetContributionCny < 0
                  ? styles.toneNegative
                  : styles.tonePositive
              }
            >
              {formatCompactCurrency(amScopedTotals.totalNetContributionCny, { signed: true })}
            </span>{' '}
            · {amScopedTotals.totalHighRiskProjects} {txt('高风险', 'high-risk')}
          </div>
        </GridPanel>

        <GridPanel span={7} as="section" surface="card" className={styles.cardPanel}>
          <div className={styles.cardHeader}>
            <h2 className={styles.cardTitle}>
              {txt('签约与回款转化排行', 'Contract & Collection Conversion')}
            </h2>
            <div className={styles.cardControls}>
              <SegmentedControl
                label={txt('排行指标', 'Ranking Metric')}
                value={chartMode}
                onValueChange={(v) => setChartMode(v as ChartMetricMode)}
                options={[
                  { value: 'pm_collection_rate', label: txt('回款率%', 'Coll %') },
                  { value: 'pm_collected', label: txt('已回款', 'Collected') },
                  { value: 'pm_contract', label: txt('合同额', 'Contract') },
                  { value: 'am_net_contribution', label: txt('AM 净贡献', 'AM Net') },
                ]}
              />
              <ChartAiTrigger {...conversionBarAi.triggerProps} />
            </div>
          </div>

          <div className={styles.chartWrap}>
            <HorizontalBarChart
              data={barData}
              label={
                chartMode === 'pm_collection_rate'
                  ? txt('交付经理回款率排行', 'PM Collection Rate Ranking')
                  : chartMode === 'pm_collected'
                    ? txt('交付经理已回款排行', 'PM Collected Cash Ranking')
                    : chartMode === 'pm_contract'
                      ? txt('交付经理合同额排行', 'PM Contract Volume Ranking')
                      : txt('客户经理净贡献排行', 'AM Net Contribution Ranking')
              }
              period={
                chartMode === 'am_net_contribution' && effectiveAmMonth !== 'all'
                  ? formatMonth(effectiveAmMonth)
                  : txt('当前全周期项目', 'Managed Portfolio')
              }
              averageLabel={txt('均值', 'Average')}
              valueLabel={
                chartMode === 'pm_collection_rate'
                  ? t.managerEfficiencyPage.collectionRate
                  : chartMode === 'pm_collected'
                    ? txt('已回款', 'Collected')
                    : chartMode === 'pm_contract'
                      ? txt('合同额', 'Contract')
                      : txt('净贡献', 'Net Contribution')
              }
              categoryLabel={
                chartMode === 'am_net_contribution' ? txt('客户经理', 'AM') : txt('交付经理', 'PM')
              }
              showAverage
              emptyLabel={t.drilldown.noRecords}
              formatValue={(v) =>
                chartMode === 'pm_collection_rate'
                  ? `${v.toFixed(1)}%`
                  : formatCompactCurrency(v, { signed: v < 0 })
              }
              onBarClick={handleManagerBarClick}
            />
          </div>
          <ChartAiDrawer
            {...conversionBarAi.drawerProps}
            renderChart={() => (
              <div className={styles.chartWrap}>
                <HorizontalBarChart
                  data={barData}
                  label={
                    chartMode === 'pm_collection_rate'
                      ? txt('交付经理回款率排行', 'PM Collection Rate Ranking')
                      : chartMode === 'pm_collected'
                        ? txt('交付经理已回款排行', 'PM Collected Cash Ranking')
                        : chartMode === 'pm_contract'
                          ? txt('交付经理合同额排行', 'PM Contract Volume Ranking')
                          : txt('客户经理净贡献排行', 'AM Net Contribution Ranking')
                  }
                  period={
                    chartMode === 'am_net_contribution' && effectiveAmMonth !== 'all'
                      ? formatMonth(effectiveAmMonth)
                      : txt('当前全周期项目', 'Managed Portfolio')
                  }
                  averageLabel={txt('均值', 'Average')}
                  valueLabel={
                    chartMode === 'pm_collection_rate'
                      ? t.managerEfficiencyPage.collectionRate
                      : chartMode === 'pm_collected'
                        ? txt('已回款', 'Collected')
                        : chartMode === 'pm_contract'
                          ? txt('合同额', 'Contract')
                          : txt('净贡献', 'Net Contribution')
                  }
                  categoryLabel={
                    chartMode === 'am_net_contribution' ? txt('客户经理', 'AM') : txt('交付经理', 'PM')
                  }
                  showAverage
                  emptyLabel={t.drilldown.noRecords}
                  formatValue={(v) =>
                    chartMode === 'pm_collection_rate'
                      ? `${v.toFixed(1)}%`
                      : formatCompactCurrency(v, { signed: v < 0 })
                  }
                />
              </div>
            )}
          />
        </GridPanel>

        <GridPanel span={5} as="section" surface="card" className={styles.cardPanel}>
          <div className={styles.cardHeader}>
            <h2 className={styles.cardTitle}>
              {txt('交付风险与项目状态分布', 'Delivery Risk & Portfolio Status')}
            </h2>
            <div className={styles.cardControls}>
              <SegmentedControl
                label={txt('分布维度', 'Donut View')}
                value={donutMode}
                onValueChange={(v) => setDonutMode(v as RiskDonutMode)}
                options={[
                  { value: 'risk', label: txt('风险分层', 'Risk Tier') },
                  { value: 'status', label: txt('项目状态', 'Status') },
                ]}
              />
              <ChartAiTrigger {...riskDonutAi.triggerProps} />
            </div>
          </div>

          <div className={styles.donutChartWrap}>
            <DonutChart
              data={riskDonutData}
              label={
                donutMode === 'risk'
                  ? txt('交付风险分层', 'Delivery Risk Breakdown')
                  : txt('飞书项目状态分布', 'Feishu Project Status Mix')
              }
              unit={txt('个项目', 'projects')}
              totalLabel={txt('在管项目', 'Projects')}
              size={168}
              thickness={22}
              maxSegments={6}
              legend={riskDonutData.length > 1}
              legendAction="toggle"
              formatValue={(v) => `${Math.round(v)}`}
            />
          </div>
          <ChartAiDrawer
            {...riskDonutAi.drawerProps}
            renderChart={() => (
              <div className={styles.chartWrap}>
                <DonutChart
                  data={riskDonutData}
                  label={
                    donutMode === 'risk'
                      ? txt('交付风险分层', 'Delivery Risk Breakdown')
                      : txt('飞书项目状态分布', 'Feishu Project Status Mix')
                  }
                  unit={txt('个项目', 'projects')}
                  totalLabel={txt('在管项目', 'Projects')}
                  size={168}
                  thickness={22}
                  maxSegments={6}
                  legend={riskDonutData.length > 1}
                  legendAction="toggle"
                  formatValue={(v) => `${Math.round(v)}`}
                />
              </div>
            )}
          />
        </GridPanel>

        <GridPanel span={12} as="section" surface="plain" className={styles.tableSection}>
          <Tabs value={scoreboardTab} onValueChange={(v) => setScoreboardTab(v as ScoreboardTab)}>
            <div className={styles.tableControls}>
              <div>
                <h2 className={`${styles.cardTitle} ${styles.tableHeading}`}>
                  {txt('交付经理与客户经理人效榜', 'Manager Efficiency Scoreboard')}
                </h2>
                <TabsList>
                  <TabsTrigger value="pm">
                    {t.managerEfficiencyPage.projectManagersTab} ({pmRows.length})
                  </TabsTrigger>
                  <TabsTrigger value="am">
                    {t.managerEfficiencyPage.accountManagersTab} ({amRows.length})
                  </TabsTrigger>
                </TabsList>
              </div>
              {scoreboardTab === 'am' && amAvailableMonths.length > 0 && (
                <div className={styles.cardControls}>
                  <div className={styles.amMonthSelectWrap}>
                    <Select
                      label={txt('统计月份', 'Statistics Month')}
                      value={effectiveAmMonth}
                      onValueChange={setSelectedAmMonth}
                      options={amMonthOptions}
                      className={styles.amMonthSelectTrigger}
                    />
                  </div>
                </div>
              )}
            </div>

            <TabsContent value="pm">
              <div className={styles.tableScroll}>
                <SortableDataTable
                  key={`pm-scoreboard-${effectiveDept}`}
                  rows={pmRows}
                  columns={pmColumns}
                  rowKey="id"
                  caption={t.managerEfficiencyPage.projectManagersTab}
                  defaultSort={{ key: 'totalContractCny', direction: 'desc' }}
                  emptyMessage={txt('暂无匹配记录', 'No matching records')}
                  itemName={{ one: txt('位 PM', 'PM'), other: txt('位 PM', 'PMs') }}
                  onRowClick={(row) => toggleLinkedManager('pm', row.pm)}
                />
              </div>
            </TabsContent>

            <TabsContent value="am">
              <div className={styles.tableScroll}>
                <SortableDataTable
                  key={`am-scoreboard-${effectiveDept}-${effectiveAmMonth}`}
                  rows={amRows}
                  columns={amColumns}
                  rowKey="id"
                  caption={t.managerEfficiencyPage.accountManagersTab}
                  defaultSort={{ key: 'actualCollectionCny', direction: 'desc' }}
                  emptyMessage={txt('暂无匹配记录', 'No matching records')}
                  itemName={{ one: txt('位客户经理', 'AM'), other: txt('位客户经理', 'AMs') }}
                  onRowClick={(row) => toggleLinkedManager('am', row.name)}
                />
              </div>
            </TabsContent>
          </Tabs>
        </GridPanel>

        <GridPanel span={12} as="section" surface="plain" className={styles.tableSection}>
          <div className={styles.tableControls}>
            <h2 className={styles.cardTitle}>
              {txt('关联交付项目清单', 'Linked Managed Projects')}
            </h2>
          </div>

          {linkedManagerFields.length > 0 && (
            <FilterBar
              flush
              sticky={false}
              className={styles.linkedFilterBar}
              fields={linkedManagerFields}
              conditions={linkedManagerConditions}
              onConditionsChange={setLinkedManagerConditions}
            />
          )}

          <div className={styles.tableScroll}>
            <SortableDataTable
              key={`linked-projects-${normalizeConditions(linkedManagerConditions)}`}
              rows={linkedProjects}
              columns={projectColumns}
              rowKey="contractNo"
              caption={txt('关联交付项目清单', 'Linked Managed Projects')}
              defaultSort={{ key: 'contractAmountCny', direction: 'desc' }}
              emptyMessage={txt('暂无匹配记录', 'No matching records')}
              itemName={{ one: txt('个项目', 'project'), other: txt('个项目', 'projects') }}
              onRowClick={(row, e) => {
                navigateViaEntityRelation(
                  relationResolver,
                  {
                    entityType: 'project',
                    entityId: row.contractNo,
                    displayLabel: row.name,
                    sourceContext: 'manager-efficiency',
                  },
                  e,
                );
              }}
            />
          </div>
        </GridPanel>
      </DashboardGrid>
    </div>
  );
}

export default ManagerEfficiencyPage;
