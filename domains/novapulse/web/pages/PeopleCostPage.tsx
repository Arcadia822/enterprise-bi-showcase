import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight } from 'lucide-react';
import {
  evaluateFilterCondition,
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
  isRecordAllowedByDataSource,
} from '../lib/permissions-scope.ts';
import {
  getPeopleCostAnalysis,
  makeL2DepartmentKey,
  resolveDepartmentScope,
} from '../data/selectors.ts';
import { buildNovaPulseOrgHierarchyNodes } from '../data/table-registry.ts';
import type {
  DepartmentKey,
  PeopleCostCategoryKey,
  PeopleCostPersonBreakdown,
  PeopleCostProjectAllocation,
} from '../data/types.ts';
import {
  PeopleCostTrendChart,
  type PeopleCostTrendCategoryDef,
  type PeopleCostTrendView,
} from '../components/workbench/PeopleCostTrendChart.tsx';
import {
  computeCostTrendComparison,
  filterPeopleCostTrendPoints,
  getCostPointCategoryValue,
} from '../lib/people-cost-trend.ts';
import { Avatar } from '@local-bi/ui-kit/arc/avatar/avatar.tsx';
import { Badge, type BadgeColor } from '@local-bi/ui-kit/arc/badge/badge.tsx';
import { DonutChart, type DonutChartDatum } from '@local-bi/ui-kit/arc/donut-chart/donut-chart.tsx';
import {
  EntityRelationValue,
  useEntityRelationResolver,
} from '@local-bi/ui-kit/arc/entity-relation';
import { navigateViaEntityRelation } from '../lib/entity-relations.ts';
import {
  HorizontalBarChart,
  type HorizontalBarDatum,
} from '@local-bi/ui-kit/arc/horizontal-bar-chart';
import { optimizeFeishuAvatarUrl } from '../components/workbench/AvatarUrl.ts';
import SegmentedControl from '@local-bi/ui-kit/arc/segmented-control/segmented-control.tsx';
import { SortableDataTable, type DataColumn } from '@local-bi/ui-kit/arc/sortable-data-table/sortable-data-table.tsx';
import { Sunburst, type SunburstNode } from '@local-bi/ui-kit/arc/sunburst/sunburst.tsx';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@local-bi/ui-kit/arc/tabs/tabs.tsx';
import { DashboardGrid, GridPanel } from '../components/workbench/DashboardGrid.tsx';
import {
  ContractField,
  PersonField,
  ProjectField,
} from '../components/workbench/SensitiveValue.tsx';
import styles from './PeopleCostPage.module.css';

type BarCompareMode = 'department' | 'l2' | 'person';
type TableTabMode = 'byPerson' | 'byProject';

interface PersonTableRow extends Record<string, unknown>, PeopleCostPersonBreakdown {
  id: string;
  orgLabel: string;
  orgTargetKey: string;
  topProjectDisplay: string;
}

interface ProjectAllocRow extends Record<string, unknown>, PeopleCostProjectAllocation {
  id: string;
  deptLabel: string;
  contractDisplay: string;
}

function getPeopleCostPersonKey(p: Pick<PeopleCostPersonBreakdown, 'userId' | 'person'>): string {
  const uid = p.userId?.trim();
  return uid ? `person::${uid}::${p.person}` : `person::${p.person}`;
}

const CATEGORY_COLOR: Record<PeopleCostCategoryKey, string> = {
  labor: 'var(--series-1)',
  rd_manhour: 'var(--series-2)',
  direct_pay: 'var(--series-3)',
  employee_reimb: 'var(--series-4)',
};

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

function shortLabel(text: string, maxLen = 10): string {
  const clean = text.replace(/（.*?）/g, '').trim();
  return clean.length > maxLen ? `${clean.slice(0, maxLen)}…` : clean;
}

const ALL_PEOPLE_CATEGORIES: readonly PeopleCostCategoryKey[] = [
  'labor',
  'rd_manhour',
  'direct_pay',
  'employee_reimb',
];

const round2 = (n: number) => Math.round(n * 100) / 100;

function normalizeConditions(conds: ActiveFilterCondition[] | undefined): string {
  if (!conds || conds.length === 0) return '[]';
  return JSON.stringify(
    conds
      .filter((c) => c.values.length > 0)
      .map((c) => ({
        field: c.field,
        operator: c.operator,
        values: [...c.values].sort(),
      }))
      .sort((a, b) => a.field.localeCompare(b.field)),
  );
}

export function PeopleCostPage() {
  const {
    role,
    departmentScope,
    setDepartmentScope,
    resolvePageDateRange,
    setDateRange,
    setDateRangePreset,
    resetDateRange,
    datasetDateBounds,
    includePeriodExpense,
    setIncludePeriodExpense,
    openPersonDetail,
    openDepartmentDetail,
    savedViews,
    savedViewApplySeq,
    savedViewApplyFromUrl,
    activeSavedViewId,
    saveCustomView,
    dataset,
    authUser,
    resolveDirectoryUser,
    departmentOptions,
    getDepartmentLabel,
    isAuthenticated,
    authzReady,
    detailScope,
    canDrilldown,
    allowedDetailDeptKeys,
    allowPeriodExpenseDetail,
    effectivePermissions,
    visibleEntityFilterSets,
    locationSearch,
    setRouteQueryParams,
  } = useWorkbench();
  const activeViewId = activeSavedViewId('people-cost');
  const {
    locale,
    t,
    privacyMask,
    maskName,
    maskProject,
    maskTooltip,
    formatCompactCurrency,
    formatDate,
    formatMonth,
  } = useI18n();
  const relationResolver = useEntityRelationResolver();
  const isZh = locale === 'zh';
  const txt = (zh: string, en: string) => (isZh ? zh : en);

  const { range, preset: activeDatePreset } = resolvePageDateRange('ytd');
  const activeStartDate = range.startDate || '';
  const activeEndDate = range.endDate || '';

  const allowedL1KeysForUrl = useMemo(
    () => getAllowedL1KeysFromScope(departmentOptions, effectivePermissions, 'people-cost'),
    [departmentOptions, effectivePermissions],
  );

  const parsePeopleCostQuery = (search: string) => {
    const params = new URLSearchParams(search);
    const rawBar = params.get('barMode')?.trim();
    const nextBarMode: BarCompareMode =
      rawBar === 'l2' || rawBar === 'person' ? rawBar : 'department';
    const rawTrend = params.get('trendView')?.trim();
    const nextTrendView: PeopleCostTrendView = rawTrend === 'trend' ? 'trend' : 'stacked';
    const rawTab = params.get('tab')?.trim();
    const nextTableTab: TableTabMode = rawTab === 'byProject' ? 'byProject' : 'byPerson';
    const nextSearch = params.get('q') ?? '';
    const rawConds = decodeFilterConditionsParam(params.get('filters'));
    const prunedConds = pruneFilterConditionsByPermissions(rawConds, {
      route: 'people-cost',
      effectivePermissions,
      allowedL1Keys: allowedL1KeysForUrl,
      supportedFields: new Set(['department', 'subDept', 'costCategory']),
      visibleDepartmentKeys: visibleEntityFilterSets?.visibleDepartmentKeys,
    }).conditions;
    const nextCostCat = prunedConds.find((c) => c.field === 'costCategory') ?? null;
    const nextOrg =
      prunedConds.find((c) => c.field === 'department' || c.field === 'subDept') ?? null;
    return {
      barMode: nextBarMode,
      trendView: nextTrendView,
      tableTab: nextTableTab,
      searchQuery: nextSearch,
      costCategoryCond: nextCostCat,
      orgCond: nextOrg,
    };
  };

  const buildPeopleCostQuerySig = (st: {
    barMode: BarCompareMode;
    trendView: PeopleCostTrendView;
    tableTab: TableTabMode;
    searchQuery: string;
    costCategoryCond: ActiveFilterCondition | null;
    orgCond: ActiveFilterCondition | null;
  }) => {
    const conds: ActiveFilterCondition[] = [];
    if (st.orgCond) conds.push(st.orgCond);
    if (st.costCategoryCond) conds.push(st.costCategoryCond);
    return JSON.stringify([
      st.barMode === 'department' ? '' : st.barMode,
      st.trendView === 'stacked' ? '' : st.trendView,
      st.tableTab === 'byPerson' ? '' : st.tableTab,
      st.searchQuery,
      encodeFilterConditionsParam(conds) ?? '',
    ]);
  };

  const initialPcQuery = parsePeopleCostQuery(locationSearch);

  const [costCategoryCond, setCostCategoryCond] = useState<ActiveFilterCondition | null>(
    initialPcQuery.costCategoryCond,
  );
  const [orgCond, setOrgCond] = useState<ActiveFilterCondition | null>(initialPcQuery.orgCond);
  const [periodChip, setPeriodChip] = useState<{
    operator: 'in' | 'not';
    value: 'include' | 'exclude';
  } | null>(null);
  const [barMode, setBarMode] = useState<BarCompareMode>(initialPcQuery.barMode);
  const [trendView, setTrendView] = useState<PeopleCostTrendView>(initialPcQuery.trendView);
  const [tableTab, setTableTab] = useState<TableTabMode>(initialPcQuery.tableTab);
  const [searchQuery, setSearchQuery] = useState<string>(initialPcQuery.searchQuery);
  const lastApplySeqRef = useRef(savedViewApplySeq);
  const lastAppliedViewIdRef = useRef<string | null>(null);
  const lastUrlSigRef = useRef<string>(buildPeopleCostQuerySig(initialPcQuery));

  useEffect(() => {
    const parsed = parsePeopleCostQuery(locationSearch);
    const sig = buildPeopleCostQuerySig(parsed);
    if (sig === lastUrlSigRef.current) return;
    lastUrlSigRef.current = sig;
    setBarMode(parsed.barMode);
    setTrendView(parsed.trendView);
    setTableTab(parsed.tableTab);
    setSearchQuery(parsed.searchQuery);
    setCostCategoryCond(parsed.costCategoryCond);
    setOrgCond(parsed.orgCond);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allowedL1KeysForUrl, effectivePermissions, locationSearch]);

  useEffect(() => {
    const currentSt = {
      barMode,
      trendView,
      tableTab,
      searchQuery,
      costCategoryCond,
      orgCond,
    };
    const sig = buildPeopleCostQuerySig(currentSt);
    if (sig === lastUrlSigRef.current) return;
    lastUrlSigRef.current = sig;
    const conds: ActiveFilterCondition[] = [];
    if (orgCond) conds.push(orgCond);
    if (costCategoryCond) conds.push(costCategoryCond);
    setRouteQueryParams(
      {
        barMode: barMode === 'department' ? null : barMode,
        trendView: trendView === 'stacked' ? null : trendView,
        tab: tableTab === 'byPerson' ? null : tableTab,
        q: searchQuery.trim() ? searchQuery : null,
        filters: encodeFilterConditionsParam(conds),
      },
      { route: 'people-cost' },
    );
  }, [
    barMode,
    costCategoryCond,
    orgCond,
    searchQuery,
    setRouteQueryParams,
    tableTab,
    trendView,
  ]);

  const isRecordsDenied =
    (isAuthenticated && !authzReady) ||
    (authzReady && (detailScope === 'denied' || !canDrilldown));
  const recordsAllowedSet = useMemo(
    () => new Set(allowedDetailDeptKeys),
    [allowedDetailDeptKeys],
  );
  const effectiveIncludePeriodExpense =
    allowPeriodExpenseDetail ? includePeriodExpense : false;

  const authorizedDataset = useMemo(() => {
    if (isRecordsDenied) {
      return { ...dataset, records: [] };
    }
    if (authzReady || effectivePermissions) {
      return {
        ...dataset,
        records: dataset.records.filter((r) => {
          if (
            authzReady &&
            detailScope === 'scoped' &&
            r.departmentKey !== 'rd_period_pool' &&
            recordsAllowedSet.size > 0 &&
            !recordsAllowedSet.has(r.departmentKey)
          ) {
            return false;
          }
          if (authzReady && !allowPeriodExpenseDetail && r.isPeriodExpense) {
            return false;
          }
          if (!isRecordAllowedByDataSource(r, effectivePermissions)) {
            return false;
          }
          return true;
        }),
      };
    }
    return dataset;
  }, [allowPeriodExpenseDetail, authzReady, dataset, detailScope, effectivePermissions, isRecordsDenied, recordsAllowedSet]);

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

  const allowedL1Keys = useMemo(
    () => getAllowedL1KeysFromScope(departmentOptions, effectivePermissions, 'people-cost'),
    [departmentOptions, effectivePermissions],
  );
  const effectiveDept: DepartmentKey | 'all' = useMemo(
    () =>
      clampDepartmentScope(
        departmentScope,
        departmentOptions,
        effectivePermissions,
        'people-cost',
      ),
    [departmentOptions, departmentScope, effectivePermissions],
  );
  const allowedDepts = useMemo(
    () => resolveDepartmentScope(role, effectiveDept, dataset, allowedL1Keys),
    [allowedL1Keys, dataset, effectiveDept, role],
  );

  const orgTreeNodes = useMemo(
    () =>
      buildNovaPulseOrgHierarchyNodes(
        authorizedDataset,
        isZh ? 'zh' : 'en',
        getDepartmentLabel,
        allowedDepts.length > 0 ? allowedDepts : undefined,
      ),
    [allowedDepts, authorizedDataset, getDepartmentLabel, isZh],
  );

  const orgFieldGroup = useMemo<OrgFieldGroupMeta>(
    () => ({
      nodeIdField: 'departmentKey',
      labelField: 'departmentName',
      subNodeField: 'l2DeptName',
      backingFields: ['departmentKey', 'l2DeptName', 'ownerL2DeptName'],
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

  const hasActiveOrgCond = Boolean(
    orgCond && (orgCond.values.length > 0 || isOrgFilterOperator(orgCond.operator)),
  );

  const subDeptFilteredDataset = useMemo(() => {
    if (!hasActiveOrgCond || !orgCond) {
      return authorizedDataset;
    }
    const matchesOrgRow = (r: {
      departmentKey: DepartmentKey;
      ownerL2DeptName?: string | null;
      l2DeptName?: string | null;
      orgUnitId?: string | null;
      orgNodeIds?: readonly string[];
    }) => {
      const subName = (r.ownerL2DeptName || r.l2DeptName || '').trim();
      if (isOrgFilterOperator(orgCond.operator)) {
        const baseLabel = getDepartmentLabel(r.departmentKey);
        const hasDistinctSub = Boolean(
          subName &&
            subName !== '未标注' &&
            subName.toLowerCase() !== baseLabel.toLowerCase() &&
            subName.toLowerCase() !== r.departmentKey.toLowerCase(),
        );
        const token = hasDistinctSub ? `l2:${r.departmentKey}:${subName}` : r.departmentKey;
        return evaluateFilterCondition(r, orgCond, () => token, filterEvalContext);
      }
      if (orgCond.field === 'subDept') {
        const normalized = subName || '未标注';
        const hit = orgCond.values.includes(normalized);
        return orgCond.operator === 'not' ? !hit : hit;
      }
      const tokens = [
        r.departmentKey,
        r.orgUnitId ?? '',
        ...(r.orgNodeIds ?? []),
        subName || '未标注',
      ].filter(Boolean);
      return evaluateFilterCondition(r, orgCond, () => tokens, filterEvalContext);
    };
    return {
      ...authorizedDataset,
      records: authorizedDataset.records.filter(matchesOrgRow),
      dailyCashflowSummary: authorizedDataset.dailyCashflowSummary?.filter(matchesOrgRow),
    };
  }, [authorizedDataset, filterEvalContext, getDepartmentLabel, hasActiveOrgCond, orgCond]);

  const filterFields = useMemo<FilterFieldDef[]>(() => {
    const fields: FilterFieldDef[] = [];
    if (orgTreeNodes.length > 0) {
      fields.push({
        id: 'department',
        label: txt('组织', 'Organization'),
        kind: 'org_hierarchy',
        orgFieldGroup,
        orgNodes: orgTreeNodes,
        options: orgTreeNodes.map((n) => ({
          value: n.id,
          label: n.fullLabel ?? n.label,
        })),
      });
    }
    fields.push(
      {
        id: 'costCategory',
        label: txt('成本类别', 'Cost Category'),
        options: [
          { value: 'labor', label: t.peopleCostPage.laborCost },
          { value: 'rd_manhour', label: t.peopleCostPage.rdManhourCost },
          { value: 'direct_pay', label: t.peopleCostPage.directTravelCost },
          { value: 'employee_reimb', label: t.peopleCostPage.employeeReimbCost },
        ],
      },
      {
        id: 'periodExpense',
        label: txt('期间费用', 'Period Expense'),
        options: [
          { value: 'include', label: txt('含期间费用', 'Incl. Period Exp.') },
          { value: 'exclude', label: txt('不含期间费用', 'Excl. Period Exp.') },
        ],
      },
    );
    return fields;
  }, [isZh, orgFieldGroup, orgTreeNodes, t.peopleCostPage]);

  const filterConditions = useMemo<ActiveFilterCondition[]>(() => {
    const list: ActiveFilterCondition[] = [];
    if (costCategoryCond && costCategoryCond.values.length > 0) {
      list.push(costCategoryCond);
    }
    if (hasActiveOrgCond && orgCond) {
      list.push(orgCond);
    }
    if (periodChip) {
      const chipMeansInclude =
        periodChip.operator === 'in'
          ? periodChip.value === 'include'
          : periodChip.value === 'exclude';
      if (chipMeansInclude === includePeriodExpense) {
        list.push({
          field: 'periodExpense',
          operator: periodChip.operator,
          values: [periodChip.value],
        });
      } else if (includePeriodExpense) {
        list.push({ field: 'periodExpense', operator: 'in', values: ['include'] });
      }
    } else if (includePeriodExpense) {
      list.push({ field: 'periodExpense', operator: 'in', values: ['include'] });
    }
    return list;
  }, [costCategoryCond, hasActiveOrgCond, includePeriodExpense, orgCond, periodChip]);

  const handleConditionsChange = (next: ActiveFilterCondition[]) => {
    const nextCat = next.find((c) => c.field === 'costCategory');
    setCostCategoryCond(nextCat && nextCat.values.length > 0 ? nextCat : null);

    const nextOrg = next.find((c) => c.field === 'department' || c.field === 'subDept');
    setOrgCond(
      nextOrg && (nextOrg.values.length > 0 || isOrgFilterOperator(nextOrg.operator))
        ? nextOrg
        : null,
    );

    const nextPeriod = next.find((c) => c.field === 'periodExpense');
    if (!nextPeriod || nextPeriod.values.length === 0) {
      setPeriodChip(null);
      setIncludePeriodExpense(false);
    } else {
      const prevPValues = filterConditions.find((c) => c.field === 'periodExpense')?.values ?? [];
      const pickedP =
        nextPeriod.values.length === 1
          ? nextPeriod.values[0]!
          : (nextPeriod.values.find((v) => !prevPValues.includes(v)) ??
            nextPeriod.values[nextPeriod.values.length - 1]!);
      const value: 'include' | 'exclude' = pickedP === 'include' ? 'include' : 'exclude';
      const periodOp: 'in' | 'not' =
        nextPeriod.operator === 'not' || nextPeriod.operator === 'not_in' ? 'not' : 'in';
      const nextInclude =
        periodOp === 'in' ? value === 'include' : value === 'exclude';
      setPeriodChip({ operator: periodOp, value });
      setIncludePeriodExpense(nextInclude);
    }
  };

  const applySavedConditions = useCallback(
    (nextConds: ActiveFilterCondition[]) => {
      const nextCat = nextConds.find((c) => c.field === 'costCategory');
      setCostCategoryCond(nextCat && nextCat.values.length > 0 ? nextCat : null);
      const nextOrg = nextConds.find((c) => c.field === 'department' || c.field === 'subDept');
      setOrgCond(
        nextOrg && (nextOrg.values.length > 0 || isOrgFilterOperator(nextOrg.operator))
          ? nextOrg
          : null,
      );
      const nextP = nextConds.find((c) => c.field === 'periodExpense');
      if (nextP && nextP.values.length > 0) {
        const val: 'include' | 'exclude' =
          nextP.values[0] === 'include' ? 'include' : 'exclude';
        const periodOp: 'in' | 'not' =
          nextP.operator === 'not' || nextP.operator === 'not_in' ? 'not' : 'in';
        setPeriodChip({ operator: periodOp, value: val });
        setIncludePeriodExpense(
          periodOp === 'in' ? val === 'include' : val === 'exclude',
        );
      } else {
        setPeriodChip(null);
        setIncludePeriodExpense(false);
      }
    },
    [setIncludePeriodExpense],
  );

  const routeViews = useMemo(
    () => savedViews.filter((v) => v.route === 'people-cost'),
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
        'people-cost',
      ),
      search: activeView?.search ?? '',
      conditions: (activeView?.conditions ?? ([] as ActiveFilterCondition[])).filter(
        (c) => c.field !== 'horizon',
      ),
      dateRange: getSavedViewDateBaseline(activeView, 'ytd'),
    }),
    [activeView, departmentOptions, effectivePermissions],
  );
  const isViewDirty = useMemo(
    () =>
      departmentScope !== viewBaseline.departmentScope ||
      searchQuery !== viewBaseline.search ||
      normalizeConditions(filterConditions) !== normalizeConditions(viewBaseline.conditions) ||
      isDateRangeDirtyAgainstBaseline(
        { preset: activeDatePreset, range },
        viewBaseline.dateRange,
        datasetDateBounds,
      ),
    [
      activeDatePreset,
      datasetDateBounds,
      departmentScope,
      filterConditions,
      range,
      searchQuery,
      viewBaseline,
    ],
  );
  const handleResetView = useCallback(() => {
    setDepartmentScope(viewBaseline.departmentScope);
    setSearchQuery(viewBaseline.search);
    applySavedConditions(viewBaseline.conditions);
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
    applySavedConditions,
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
        setCostCategoryCond(null);
        setOrgCond(null);
        setPeriodChip(null);
        setIncludePeriodExpense(false);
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
        const nextConds = matched.conditions ?? [];
        const nextCat = nextConds.find((c) => c.field === 'costCategory');
        setCostCategoryCond(nextCat && nextCat.values.length > 0 ? nextCat : null);
        const nextOrg = nextConds.find((c) => c.field === 'department' || c.field === 'subDept');
        setOrgCond(
          nextOrg && (nextOrg.values.length > 0 || isOrgFilterOperator(nextOrg.operator))
            ? nextOrg
            : null,
        );
      }
      if (!params.has('period')) {
        const nextP = (matched.conditions ?? []).find((c) => c.field === 'periodExpense');
        if (nextP && nextP.values.length > 0) {
          const val: 'include' | 'exclude' = nextP.values[0] === 'include' ? 'include' : 'exclude';
          const periodOp: 'in' | 'not' =
            nextP.operator === 'not' || nextP.operator === 'not_in' ? 'not' : 'in';
          setPeriodChip({ operator: periodOp, value: val });
          setIncludePeriodExpense(periodOp === 'in' ? val === 'include' : val === 'exclude');
        }
      }
      return;
    }
    setSearchQuery(matched.search ?? '');
    applySavedConditions(matched.conditions ?? []);
  }, [
    activeViewId,
    applySavedConditions,
    locationSearch,
    routeViews,
    savedViewApplySeq,
    setIncludePeriodExpense,
  ]);

  const analysis = useMemo(
    () =>
      getPeopleCostAnalysis({
        departmentKey: effectiveDept,
        role,
        timeRange: 'ytd',
        startDate: activeStartDate || undefined,
        endDate: activeEndDate || undefined,
        includePeriodExpense: effectiveIncludePeriodExpense,
        dataset: subDeptFilteredDataset,
      }),
    [activeEndDate, activeStartDate, effectiveDept, effectiveIncludePeriodExpense, role, subDeptFilteredDataset],
  );

  const fullHistoryAnalysis = useMemo(
    () =>
      getPeopleCostAnalysis({
        departmentKey: effectiveDept,
        role,
        timeRange: 'ytd',
        startDate: datasetDateBounds.minDate || undefined,
        endDate: datasetDateBounds.maxDate || undefined,
        includePeriodExpense: effectiveIncludePeriodExpense,
        dataset: subDeptFilteredDataset,
      }),
    [
      datasetDateBounds.maxDate,
      datasetDateBounds.minDate,
      effectiveDept,
      effectiveIncludePeriodExpense,
      role,
      subDeptFilteredDataset,
    ],
  );

  const monthlySeriesSnapshot = analysis;

  const activeCategorySet = useMemo(() => {
    if (!costCategoryCond || costCategoryCond.values.length === 0) {
      return new Set<PeopleCostCategoryKey>(ALL_PEOPLE_CATEGORIES);
    }
    return new Set(
      ALL_PEOPLE_CATEGORIES.filter((cat) => {
        const hit = costCategoryCond.values.includes(cat);
        return costCategoryCond.operator === 'not' ? !hit : hit;
      }),
    );
  }, [costCategoryCond]);

  const hasLabor = activeCategorySet.has('labor');
  const hasRd = activeCategorySet.has('rd_manhour');
  const hasDirect = activeCategorySet.has('direct_pay');
  const hasReimb = activeCategorySet.has('employee_reimb');

  const byPerson = useMemo(() => {
    return analysis.byPerson
      .map((p) => {
        const laborCny = hasLabor ? p.laborCny : 0;
        const rdManhourCny = hasRd ? p.rdManhourCny : 0;
        const directTravelCny = hasDirect ? p.directTravelCny : 0;
        const employeeReimbCny = hasReimb ? p.employeeReimbCny : 0;
        const totalCny = round2(laborCny + rdManhourCny + directTravelCny + employeeReimbCny);
        const departmentBreakdowns = p.departmentBreakdowns?.map((b) => {
          const bLabor = hasLabor ? b.laborCny : 0;
          const bRd = hasRd ? b.rdManhourCny : 0;
          const bDirect = hasDirect ? b.directTravelCny : 0;
          const bReimb = hasReimb ? b.employeeReimbCny : 0;
          return {
            ...b,
            laborCny: bLabor,
            rdManhourCny: bRd,
            directTravelCny: bDirect,
            employeeReimbCny: bReimb,
            totalCny: round2(bLabor + bRd + bDirect + bReimb),
          };
        });
        return {
          ...p,
          laborCny,
          rdManhourCny,
          directTravelCny,
          employeeReimbCny,
          totalCny,
          departmentBreakdowns,
        };
      })
      .filter((p) => p.totalCny > 0)
      .sort((a, b) => b.totalCny - a.totalCny);
  }, [analysis.byPerson, hasDirect, hasLabor, hasRd, hasReimb]);

  const byProject = useMemo(() => {
    return analysis.byProject
      .map((p) => {
        const rdManhourCny = hasRd ? p.rdManhourCny : 0;
        const directTravelCny = hasDirect ? p.directTravelCny : 0;
        const employeeReimbCny = hasReimb ? p.employeeReimbCny : 0;
        const totalCny = round2(rdManhourCny + directTravelCny + employeeReimbCny);
        return {
          ...p,
          rdManhourCny,
          directTravelCny,
          employeeReimbCny,
          totalCny,
        };
      })
      .filter((p) => p.totalCny > 0)
      .sort((a, b) => b.totalCny - a.totalCny);
  }, [analysis.byProject, hasDirect, hasRd, hasReimb]);

  const byDepartment = useMemo(() => {
    const raw = analysis.byDepartment.map((d) => {
      const laborCny = hasLabor ? d.laborCny : 0;
      const rdManhourCny = hasRd ? d.rdManhourCny : 0;
      const directTravelCny = hasDirect ? d.directTravelCny : 0;
      const employeeReimbCny = hasReimb ? d.employeeReimbCny : 0;
      const totalCny = round2(laborCny + rdManhourCny + directTravelCny + employeeReimbCny);
      return { ...d, laborCny, rdManhourCny, directTravelCny, employeeReimbCny, totalCny };
    });
    const grandTotal = raw.reduce((s, d) => s + d.totalCny, 0);
    return raw.map((d) => ({
      ...d,
      sharePct: grandTotal > 0 ? round2((d.totalCny / grandTotal) * 100) : 0,
    }));
  }, [analysis.byDepartment, hasDirect, hasLabor, hasRd, hasReimb]);

  const byL2Department = useMemo(() => {
    const raw = (analysis.byL2Department ?? []).map((d) => {
      const laborCny = hasLabor ? d.laborCny : 0;
      const rdManhourCny = hasRd ? d.rdManhourCny : 0;
      const directTravelCny = hasDirect ? d.directTravelCny : 0;
      const employeeReimbCny = hasReimb ? d.employeeReimbCny : 0;
      const totalCny = round2(laborCny + rdManhourCny + directTravelCny + employeeReimbCny);
      return { ...d, laborCny, rdManhourCny, directTravelCny, employeeReimbCny, totalCny };
    });
    const grandTotal = raw.reduce((s, d) => s + d.totalCny, 0);
    return raw
      .filter((d) => d.totalCny > 0)
      .map((d) => ({
        ...d,
        sharePct: grandTotal > 0 ? round2((d.totalCny / grandTotal) * 100) : 0,
      }))
      .sort((a, b) => b.totalCny - a.totalCny);
  }, [analysis.byL2Department, hasDirect, hasLabor, hasRd, hasReimb]);

  const byCategory = useMemo(() => {
    const filtered = analysis.byCategory.filter((c) => activeCategorySet.has(c.categoryKey));
    const total = filtered.reduce((s, c) => s + c.amountCny, 0);
    return filtered.map((c) => ({
      ...c,
      sharePct: total > 0 ? round2((c.amountCny / total) * 100) : 0,
    }));
  }, [activeCategorySet, analysis.byCategory]);

  const kpis = useMemo(() => {
    const laborCostCny = hasLabor ? analysis.kpis.laborCostCny : 0;
    const severanceCostCny = hasLabor ? analysis.kpis.severanceCostCny : 0;
    const rdManhourCostCny = hasRd ? analysis.kpis.rdManhourCostCny : 0;
    const directTravelCostCny = hasDirect ? analysis.kpis.directTravelCostCny : 0;
    const employeeReimbCostCny = hasReimb ? analysis.kpis.employeeReimbCostCny : 0;
    const totalPeopleCostCny = round2(
      laborCostCny + rdManhourCostCny + directTravelCostCny + employeeReimbCostCny,
    );
    const activeCatCount = byCategory.reduce((s, c) => s + c.txCount, 0);
    return {
      ...analysis.kpis,
      totalPeopleCostCny,
      laborCostCny,
      severanceCostCny,
      rdManhourCostCny,
      directTravelCostCny,
      employeeReimbCostCny,
      uniquePersonCount: byPerson.length,
      recordCount: activeCatCount,
    };
  }, [analysis.kpis, byCategory, byPerson.length, hasDirect, hasLabor, hasRd, hasReimb]);

  const travelReimbTotal = kpis.directTravelCostCny + kpis.employeeReimbCostCny;
  const laborSharePct =
    kpis.totalPeopleCostCny > 0 ? ((kpis.laborCostCny / kpis.totalPeopleCostCny) * 100).toFixed(1) : '0.0';
  const rdSharePct =
    kpis.totalPeopleCostCny > 0 ? ((kpis.rdManhourCostCny / kpis.totalPeopleCostCny) * 100).toFixed(1) : '0.0';
  const travelSharePct =
    kpis.totalPeopleCostCny > 0 ? ((travelReimbTotal / kpis.totalPeopleCostCny) * 100).toFixed(1) : '0.0';

  const barData = useMemo<HorizontalBarDatum[]>(() => {
    if (barMode === 'department') {
      return [...byDepartment]
        .sort((a, b) => b.totalCny - a.totalCny)
        .map((d) => {
          const canOpen = Boolean(d.departmentKey && d.departmentKey !== 'rd_period_pool');
          return {
            key: d.departmentKey,
            label: getDepartmentLabel(d.departmentKey),
            value: d.totalCny,
            formattedValue: formatCompactCurrency(d.totalCny),
            meta: `${txt('占比', 'Share')} ${d.sharePct.toFixed(1)}%`,
            interactive: canOpen,
            dataEntityLink: canOpen ? 'department' : undefined,
          };
        });
    }
    if (barMode === 'l2') {
      return byL2Department.slice(0, 10).map((d) => {
        const canOpen = Boolean(
          (d.l2DeptName && d.l2DeptName !== '未标注') ||
            (d.departmentKey && d.departmentKey !== 'rd_period_pool'),
        );
        return {
          key: d.l2DeptKey,
          label: `${d.l2DeptName} · ${getDepartmentLabel(d.departmentKey)}`,
          value: d.totalCny,
          formattedValue: formatCompactCurrency(d.totalCny),
          meta: `${txt('占比', 'Share')} ${d.sharePct.toFixed(1)}%`,
          interactive: canOpen,
          dataEntityLink: canOpen ? 'department' : undefined,
        };
      });
    }
    return byPerson.slice(0, 10).map((p) => {
      const displayPerson = maskName(p.person);
      const sharePct =
        kpis.totalPeopleCostCny > 0 ? (p.totalCny / kpis.totalPeopleCostCny) * 100 : 0;
      const dir = resolveDirectoryUser({ userId: p.userId, name: p.person });
      const avatarSrc = optimizeFeishuAvatarUrl(dir?.avatarUrl, 72);
      return {
        key: getPeopleCostPersonKey(p),
        label: displayPerson,
        leading: (
          <Avatar
            name={p.person}
            src={avatarSrc}
            size="sm"
            masked={privacyMask}
            style={{ width: 22, height: 22, fontSize: 10 }}
          />
        ),
        value: p.totalCny,
        formattedValue: formatCompactCurrency(p.totalCny),
        meta: `${txt('占比', 'Share')} ${sharePct.toFixed(1)}%`,
        interactive: true,
      };
    });
  }, [
    barMode,
    byDepartment,
    byL2Department,
    byPerson,
    formatCompactCurrency,
    getDepartmentLabel,
    isZh,
    kpis.totalPeopleCostCny,
    maskName,
    privacyMask,
    resolveDirectoryUser,
  ]);

  const handleRow2BarClick = useCallback(
    (datum: HorizontalBarDatum) => {
      if (barMode === 'department') {
        if (datum.key && datum.key !== 'rd_period_pool') {
          navigateViaEntityRelation(relationResolver, {
            entityType: 'department',
            entityId: datum.key,
            sourceContext: 'people-cost',
          });
        }
        return;
      }
      if (barMode === 'l2') {
        const matched = byL2Department.find((d) => d.l2DeptKey === datum.key);
        if (!matched) return;
        const targetDeptKey =
          matched.l2DeptName && matched.l2DeptName !== '未标注'
            ? makeL2DepartmentKey(matched.l2DeptName, matched.departmentKey)
            : matched.departmentKey;
        if (targetDeptKey && targetDeptKey !== 'rd_period_pool') {
          navigateViaEntityRelation(relationResolver, {
            entityType: 'department',
            entityId: targetDeptKey,
            sourceContext: 'people-cost',
          });
        }
        return;
      }
      const matchedPerson = byPerson.find((p) => getPeopleCostPersonKey(p) === datum.key);
      if (matchedPerson) {
        navigateViaEntityRelation(relationResolver, {
          entityType: 'person',
          entityId: matchedPerson.person,
          displayLabel: matchedPerson.person,
          sourceContext: 'people-cost',
        });
      }
    },
    [barMode, byL2Department, byPerson, relationResolver],
  );

  const categoryDonutData = useMemo<DonutChartDatum[]>(() => {
    return byCategory
      .filter((c) => c.amountCny > 0)
      .map((c) => ({
        key: c.categoryKey,
        label: isZh ? c.labelZh : c.labelEn,
        value: c.amountCny,
        color: CATEGORY_COLOR[c.categoryKey],
      }));
  }, [byCategory, isZh]);

  const trendCategories = useMemo<PeopleCostTrendCategoryDef[]>(() => {
    const all: PeopleCostTrendCategoryDef[] = [
      { key: 'labor', label: t.peopleCostPage.laborCost, color: CATEGORY_COLOR.labor },
      { key: 'rd_manhour', label: t.peopleCostPage.rdManhourCost, color: CATEGORY_COLOR.rd_manhour },
      { key: 'employee_reimb', label: t.peopleCostPage.employeeReimbCost, color: CATEGORY_COLOR.employee_reimb },
      { key: 'direct_pay', label: t.peopleCostPage.directTravelCost, color: CATEGORY_COLOR.direct_pay },
    ];
    return all.filter((entry) => activeCategorySet.has(entry.key));
  }, [activeCategorySet, t.peopleCostPage]);

  const trendPoints = useMemo(
    () => filterPeopleCostTrendPoints(monthlySeriesSnapshot.byMonth, activeCategorySet),
    [activeCategorySet, monthlySeriesSnapshot.byMonth],
  );

  const historicalTrendPoints = useMemo(
    () => filterPeopleCostTrendPoints(fullHistoryAnalysis.byMonth, activeCategorySet),
    [activeCategorySet, fullHistoryAnalysis.byMonth],
  );

  const trendComparison = useMemo(
    () => computeCostTrendComparison(trendPoints, historicalTrendPoints),
    [historicalTrendPoints, trendPoints],
  );

  const filteredPersons = useMemo<PersonTableRow[]>(() => {
    const q = searchQuery.trim().toLowerCase();
    return byPerson
      .map((p) => {
        const dir = resolveDirectoryUser({ userId: p.userId, name: p.person });
        const baseDeptLabel = getDepartmentLabel(p.departmentKey);
        const dirPath = (dir?.departmentPath ?? [])
          .map((s) => s.trim())
          .filter(Boolean)
          .join(' / ');
        const dirL1 = dir?.l1DeptName?.trim();
        const dirL2 = dir?.l2DeptName?.trim();
        const fallbackL2 = p.l2DeptName?.trim();
        const orgLabel = dirPath
          ? dirPath
          : dirL1 && dirL2 && dirL2 !== dirL1
            ? `${dirL1} / ${dirL2}`
            : dirL1
              ? dirL1
              : fallbackL2 && fallbackL2 !== '未标注' && fallbackL2 !== baseDeptLabel
                ? `${baseDeptLabel} / ${fallbackL2}`
                : baseDeptLabel;
        const effectiveL2 = dirL2 || fallbackL2 || '';
        const orgTargetKey =
          effectiveL2 &&
          effectiveL2 !== '未标注' &&
          effectiveL2 !== baseDeptLabel &&
          p.departmentKey &&
          p.departmentKey !== 'rd_period_pool'
            ? makeL2DepartmentKey(effectiveL2, p.departmentKey)
            : p.departmentKey;
        return {
          ...p,
          id: getPeopleCostPersonKey(p),
          orgLabel,
          orgTargetKey,
          topProjectDisplay: p.topProjectName ?? '—',
        };
      })
      .filter((p) => {
        if (!q) return true;
        return (
          p.person.toLowerCase().includes(q) ||
          p.costCenter.toLowerCase().includes(q) ||
          p.orgLabel.toLowerCase().includes(q) ||
          (p.l2DeptName ?? '').toLowerCase().includes(q) ||
          (p.topProjectName ?? '').toLowerCase().includes(q) ||
          getDepartmentLabel(p.departmentKey).toLowerCase().includes(q) ||
          (p.departmentKeys ?? []).some((dk) => getDepartmentLabel(dk).toLowerCase().includes(q))
        );
      });
  }, [byPerson, getDepartmentLabel, resolveDirectoryUser, searchQuery]);

  const filteredProjects = useMemo<ProjectAllocRow[]>(() => {
    const q = searchQuery.trim().toLowerCase();
    return byProject
      .filter((p) => {
        if (!q) return true;
        return (
          p.projectName.toLowerCase().includes(q) ||
          (p.contractNo ?? '').toLowerCase().includes(q) ||
          getDepartmentLabel(p.departmentKey).toLowerCase().includes(q)
        );
      })
      .map((p) => ({
        ...p,
        id: `${p.departmentKey}::${p.contractNo ?? p.projectName}`,
        deptLabel: getDepartmentLabel(p.departmentKey),
        contractDisplay: p.contractNo ?? txt('未归集', 'Unassigned'),
      }));
  }, [byProject, getDepartmentLabel, isZh, searchQuery]);

  const projectNameToContract = useMemo(() => {
    const map = new Map<string, string | null>();
    for (const p of dataset.projects) {
      const name = p.name?.trim();
      const cn = p.contractNo?.trim();
      if (!name || !cn) continue;
      if (relationResolver) {
        const res = relationResolver.resolve({
          entityType: 'project',
          entityId: cn,
          displayLabel: name,
          sourceContext: 'people-cost',
        });
        if (!res.navigable) continue;
      }
      const existing = map.get(name);
      if (existing === undefined) {
        map.set(name, cn);
      } else if (existing !== null && existing !== cn) {
        // Ambiguous duplicate project name across distinct contracts -> degrade cleanly instead of misrouting
        map.set(name, null);
      }
    }
    return map;
  }, [dataset.projects, relationResolver]);

  const personColumns = useMemo<DataColumn<PersonTableRow>[]>(
    () => [
      {
        key: 'person',
        label: t.peopleCostPage.personColumn,
        sortable: true,
        render: (_v, row) => (
          <EntityRelationValue
            entityType="person"
            entityId={row.person}
            label={row.person}
            sourceContext="people-cost"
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
            <PersonField name={row.person} userId={row.userId} showAvatar className={styles.personLinkText} />
          </EntityRelationValue>
        ),
      },
      {
        key: 'costCenter',
        label: t.peopleCostPage.costCenterColumn,
        sortable: true,
        render: (v) => {
          const text = String(v || '—');
          return (
            <span className={styles.cellSub} title={text}>
              {text}
            </span>
          );
        },
      },
      {
        key: 'orgLabel',
        label: txt('组织', 'Organization'),
        sortable: true,
        render: (_v, row) => (
          <EntityRelationValue
            entityType="department"
            entityId={row.departmentKey && row.departmentKey !== 'rd_period_pool' ? row.orgTargetKey : ''}
            label={row.orgLabel}
            sourceContext="people-cost"
            variant="unstyled"
          >
            <Badge color={getDeptBadgeColor(row.departmentKey, orderedDeptKeys)} size="sm">
              {row.orgLabel}
            </Badge>
          </EntityRelationValue>
        ),
      },
      {
        key: 'laborCny',
        label: t.peopleCostPage.laborCost,
        sortable: true,
        numeric: true,
        render: (v) => formatCompactCurrency(Number(v)),
      },
      {
        key: 'rdManhourCny',
        label: t.peopleCostPage.rdManhourCost,
        sortable: true,
        numeric: true,
        render: (v) => formatCompactCurrency(Number(v)),
      },
      {
        key: 'directTravelCny',
        label: t.peopleCostPage.directTravelCost,
        sortable: true,
        numeric: true,
        render: (v) => formatCompactCurrency(Number(v)),
      },
      {
        key: 'employeeReimbCny',
        label: t.peopleCostPage.employeeReimbCost,
        sortable: true,
        numeric: true,
        render: (v) => formatCompactCurrency(Number(v)),
      },
      {
        key: 'totalCny',
        label: txt('人员成本合计', 'Total'),
        sortable: true,
        numeric: true,
        render: (v) => <span className={styles.cellNumStrong}>{formatCompactCurrency(Number(v))}</span>,
      },
      {
        key: 'projectCount',
        label: t.peopleCostPage.projectCountColumn,
        sortable: true,
        numeric: true,
      },
      {
        key: 'topProjectDisplay',
        label: t.peopleCostPage.topProjectColumn,
        sortable: true,
        render: (_v, row) => {
          if (!row.topProjectName) {
            return <span className={styles.cellSub}>—</span>;
          }
          const topContractNo = projectNameToContract.get(row.topProjectName.trim()) ?? '';
          return (
            <EntityRelationValue
              entityType="project"
              entityId={topContractNo}
              label={row.topProjectName}
              sourceContext="people-cost"
              plainClassName={styles.cellSub}
            >
              <ProjectField name={row.topProjectName} className={styles.cellSub} />
            </EntityRelationValue>
          );
        },
      },
      {
        key: 'txCount',
        label: t.peopleCostPage.txCountColumn,
        sortable: true,
        numeric: true,
      },
    ],
    [
      formatCompactCurrency,
      isZh,
      orderedDeptKeys,
      projectNameToContract,
      t.peopleCostPage,
    ],
  );

  const projectColumns = useMemo<DataColumn<ProjectAllocRow>[]>(
    () => [
      {
        key: 'contractDisplay',
        label: txt('合同号', 'Contract'),
        sortable: true,
        render: (_v, row) =>
          row.contractNo ? (
            <EntityRelationValue
              entityType="project"
              entityId={row.contractNo}
              label={row.contractNo}
              className={styles.cellSub}
            >
              <ContractField code={row.contractNo} />
            </EntityRelationValue>
          ) : (
            <span className={styles.cellSub}>{row.contractDisplay}</span>
          ),
      },
      {
        key: 'projectName',
        label: txt('项目名称', 'Project'),
        sortable: true,
        render: (_v, row) => (
          <EntityRelationValue
            entityType="project"
            entityId={row.contractNo}
            label={row.projectName}
            className={styles.cellName}
          >
            <ProjectField name={row.projectName} />
          </EntityRelationValue>
        ),
      },
      {
        key: 'deptLabel',
        label: txt('组织', 'Organization'),
        sortable: true,
        render: (_v, row) => (
          <EntityRelationValue
            entityType="department"
            entityId={row.departmentKey}
            label={row.deptLabel}
            sourceContext="people-cost"
            variant="unstyled"
          >
            <Badge color={getDeptBadgeColor(row.departmentKey, orderedDeptKeys)} size="sm">
              {row.deptLabel}
            </Badge>
          </EntityRelationValue>
        ),
      },
      {
        key: 'rdManhourCny',
        label: t.peopleCostPage.rdManhourCost,
        sortable: true,
        numeric: true,
        render: (v) => formatCompactCurrency(Number(v)),
      },
      {
        key: 'directTravelCny',
        label: t.peopleCostPage.directTravelCost,
        sortable: true,
        numeric: true,
        render: (v) => formatCompactCurrency(Number(v)),
      },
      {
        key: 'employeeReimbCny',
        label: t.peopleCostPage.employeeReimbCost,
        sortable: true,
        numeric: true,
        render: (v) => formatCompactCurrency(Number(v)),
      },
      {
        key: 'totalCny',
        label: txt('归集成本合计', 'Allocated Total'),
        sortable: true,
        numeric: true,
        render: (v) => <span className={styles.cellNumStrong}>{formatCompactCurrency(Number(v))}</span>,
      },
      {
        key: 'personCount',
        label: txt('投入人数', 'People'),
        sortable: true,
        numeric: true,
      },
      {
        key: 'txCount',
        label: t.peopleCostPage.txCountColumn,
        sortable: true,
        numeric: true,
      },
    ],
    [formatCompactCurrency, isZh, orderedDeptKeys, t.peopleCostPage],
  );

  const horizonLabel = useMemo(() => {
    if (activeStartDate && activeEndDate) {
      return activeStartDate === activeEndDate
        ? activeStartDate
        : `${activeStartDate} ~ ${activeEndDate}`;
    }
    return 'YTD';
  }, [activeEndDate, activeStartDate]);

  const trendChartTitle = txt(
    '月度人力与差旅成本趋势',
    'Monthly Personnel & Travel Cost Trend',
  );

  const peopleBarAiConfig = useMemo<ChartAiConfig>(() => {
    const topDept = byDepartment[0];
    const topPerson = byPerson[0];
    const secondPerson = byPerson[1];
    const avgDept =
      byDepartment.length > 0
        ? byDepartment.reduce((s, d) => s + d.totalCny, 0) / byDepartment.length
        : 0;
    const top10Sum = byPerson.slice(0, 10).reduce((s, p) => s + p.totalCny, 0);
    const top10Share =
      kpis.totalPeopleCostCny > 0 ? (top10Sum / kpis.totalPeopleCostCny) * 100 : 0;

    return {
      chartTitle:
        barMode === 'department'
          ? txt('部门人力与差旅成本对比', 'Department People Cost Comparison')
          : txt('人员 / 成本中心支出 TOP 10', 'Top 10 Staff & Cost Centers'),
      answer: {
        segments:
          barMode === 'department'
            ? [
                {
                  text: txt('人力及差旅支出最高部门为 ', 'Highest people & T&E spend sits in '),
                },
                {
                  text: topDept
                    ? `${isZh ? topDept.nameZh : topDept.nameEn} (${formatCompactCurrency(topDept.totalCny)})`
                    : '—',
                  driver: 'top-d',
                },
                {
                  text: txt('，占当前范围总人力成本的 ', ', accounting for '),
                },
                {
                  text: topDept ? `${topDept.sharePct.toFixed(1)}%` : '0%',
                  driver: 'top-share',
                },
                {
                  text: txt('；单部门均值约 ', '; department average is '),
                },
                {
                  text: formatCompactCurrency(avgDept),
                  driver: 'avg-d',
                },
                { text: '。' },
              ]
            : [
                {
                  text: txt('TOP 1 支出主体为 ', 'Top cost owner is '),
                },
                {
                  text: topPerson ? `${maskName(topPerson.person)} (${formatCompactCurrency(topPerson.totalCny)})` : '—',
                  driver: 'top-d',
                },
                {
                  text: txt('，其次为 ', ', followed by '),
                },
                {
                  text: secondPerson ? `${maskName(secondPerson.person)} (${formatCompactCurrency(secondPerson.totalCny)})` : '—',
                  driver: 'avg-d',
                },
                {
                  text: txt('；前 10 名合占总成本的 ', '; top 10 owners concentrate '),
                },
                {
                  text: `${top10Share.toFixed(1)}%`,
                  driver: 'top-share',
                },
                { text: '。' },
              ],
        drivers:
          barMode === 'department'
            ? [
                {
                  id: 'top-d',
                  label: topDept ? (isZh ? topDept.nameZh : topDept.nameEn) : txt('首位部门', 'Top BU'),
                  value: topDept?.totalCny ?? 0,
                  formatted: formatCompactCurrency(topDept?.totalCny ?? 0),
                  tone: 'bad',
                },
                {
                  id: 'top-share',
                  label: txt('头部集中度', 'Top Share'),
                  value: topDept?.sharePct ?? 0,
                  formatted: `${(topDept?.sharePct ?? 0).toFixed(1)}%`,
                  tone: 'neutral',
                },
                {
                  id: 'avg-d',
                  label: txt('部门均值', 'BU Average'),
                  value: avgDept,
                  formatted: formatCompactCurrency(avgDept),
                  tone: 'good',
                },
              ]
            : [
                {
                  id: 'top-d',
                  label: topPerson ? maskName(topPerson.person) : txt('首位人员', 'Top Owner'),
                  value: topPerson?.totalCny ?? 0,
                  formatted: formatCompactCurrency(topPerson?.totalCny ?? 0),
                  tone: 'bad',
                },
                {
                  id: 'avg-d',
                  label: secondPerson ? maskName(secondPerson.person) : txt('次位人员', 'Runner-Up'),
                  value: secondPerson?.totalCny ?? 0,
                  formatted: formatCompactCurrency(secondPerson?.totalCny ?? 0),
                  tone: 'neutral',
                },
                {
                  id: 'top-share',
                  label: txt('TOP 10 集中度', 'Top-10 Share'),
                  value: top10Share,
                  formatted: `${top10Share.toFixed(1)}%`,
                  tone: 'neutral',
                },
              ],
      },
      followUps: [
        {
          id: 'headcount',
          label: txt('人员体量与补偿明细拆解', 'Staff count & severance check'),
          answer: {
            segments: [
              {
                text: txt('当前共统计 ', 'Tracking '),
              },
              {
                text: txt(`${kpis.uniquePersonCount} 位人员/成本中心`, `${kpis.uniquePersonCount} staff/centers`),
                driver: 'cnt',
              },
              {
                text: txt('，核心用工与补偿合计 ', ' with core labor & severance at '),
              },
              {
                text: formatCompactCurrency(kpis.laborCostCny),
                driver: 'lab',
              },
              { text: '。' },
            ],
            drivers: [
              {
                id: 'cnt',
                label: txt('活跃人数/中心', 'People / Centers'),
                value: kpis.uniquePersonCount,
                formatted: String(kpis.uniquePersonCount),
                tone: 'good',
              },
              {
                id: 'lab',
                label: txt('核心用工与补偿', 'Labor & Severance'),
                value: kpis.laborCostCny,
                formatted: formatCompactCurrency(kpis.laborCostCny),
                tone: 'neutral',
              },
              {
                id: 'sev',
                label: txt('离职补偿项', 'Severance'),
                value: kpis.severanceCostCny,
                formatted: formatCompactCurrency(kpis.severanceCostCny),
                tone: kpis.severanceCostCny > 0 ? 'bad' : 'good',
              },
            ],
          },
        },
        {
          id: 'top-proj',
          label: txt('产研工时最高投入项目关联', 'Top R&D / project allocation'),
          answer: {
            segments: [
              {
                text: txt('人员工时共归集至 ', 'Labor hours & T&E allocate across '),
              },
              {
                text: txt(`${byProject.length} 个交付项目`, `${byProject.length} active projects`),
                driver: 'p-cnt',
              },
              {
                text: txt('，首位归集项目为 ', ', led by '),
              },
              {
                text: byProject[0]
                  ? `${shortLabel(maskProject(byProject[0].projectName), 16)} (${formatCompactCurrency(byProject[0].totalCny)})`
                  : '—',
                driver: 'p-top',
              },
              { text: '。' },
            ],
            drivers: [
              {
                id: 'p-top',
                label: byProject[0]
                  ? shortLabel(maskProject(byProject[0].projectName), 14)
                  : txt('首位项目', 'Top Project'),
                value: byProject[0]?.totalCny ?? 0,
                formatted: formatCompactCurrency(byProject[0]?.totalCny ?? 0),
                tone: 'neutral',
              },
              {
                id: 'p-cnt',
                label: txt('归集项目数', 'Allocated Projects'),
                value: byProject.length,
                formatted: String(byProject.length),
                tone: 'good',
              },
              {
                id: 'rd',
                label: t.peopleCostPage.rdManhourCost,
                value: kpis.rdManhourCostCny,
                formatted: formatCompactCurrency(kpis.rdManhourCostCny),
                tone: 'neutral',
              },
            ],
          },
        },
      ],
      askAiPrompt: txt(
        '对比各部门人员与成本中心的费用集中度，评估前 10 大人员支出结构及项目产出效率。',
        'Compare people cost concentration across departments and evaluate the top 10 staff/cost centers against project delivery.',
      ),
    };
  }, [barMode, byDepartment, byPerson, byProject, formatCompactCurrency, isZh, kpis, t.peopleCostPage.rdManhourCost]);
  const peopleBarAi = useChartAiInsight(peopleBarAiConfig);

  const peopleCategoryDonutAiConfig = useMemo<ChartAiConfig>(() => {
    const sorted = [...categoryDonutData].sort((a, b) => b.value - a.value);
    const total = sorted.reduce((s, d) => s + d.value, 0);
    const c1 = sorted[0];
    const c2 = sorted[1];
    const pct = (v: number) => (total > 0 ? ((v / total) * 100).toFixed(1) : '0.0');

    return {
      chartTitle: txt('人力成本类别构成', 'Cost Category Composition'),
      answer: {
        segments: [
          {
            text: txt('人力相关支出中，主导分项为 ', 'Within personnel spend, the dominant driver is '),
          },
          {
            text: c1 ? `${c1.label} (${pct(c1.value)}%)` : '—',
            driver: 'c1',
          },
          {
            text: txt('，第二大构成是 ', ', followed by '),
          },
          {
            text: c2 ? `${c2.label} (${pct(c2.value)}%)` : '—',
            driver: 'c2',
          },
          {
            text: txt('，差旅与员工报销合计占比 ', '; travel & reimbursements share sits at '),
          },
          {
            text: `${travelSharePct}%`,
            driver: 'trv',
          },
          { text: '。' },
        ],
        drivers: [
          {
            id: 'c1',
            label: c1?.label ?? txt('第一大分项', 'Top Category'),
            value: c1?.value ?? 0,
            formatted: c1 ? `${formatCompactCurrency(c1.value)} (${pct(c1.value)}%)` : '—',
            tone: 'bad',
          },
          {
            id: 'c2',
            label: c2?.label ?? txt('第二大分项', 'Second Category'),
            value: c2?.value ?? 0,
            formatted: c2 ? `${formatCompactCurrency(c2.value)} (${pct(c2.value)}%)` : '—',
            tone: 'neutral',
          },
          {
            id: 'trv',
            label: txt('差旅与员工报销', 'Travel & Reimb'),
            value: travelReimbTotal,
            formatted: `${formatCompactCurrency(travelReimbTotal)} (${travelSharePct}%)`,
            tone: 'good',
          },
        ],
      },
      followUps: [
        {
          id: 'te-split',
          label: txt('直付差旅 vs 员工报销结构对比', 'Direct travel vs. employee reimb.'),
          answer: {
            segments: [
              {
                text: txt('商旅直付录得 ', 'Direct travel spend is '),
              },
              {
                text: formatCompactCurrency(kpis.directTravelCostCny),
                driver: 'dir',
              },
              {
                text: txt('，个人日常报销录得 ', ' while employee reimbursements total '),
              },
              {
                text: formatCompactCurrency(kpis.employeeReimbCostCny),
                driver: 'rei',
              },
              { text: '。' },
            ],
            drivers: [
              {
                id: 'dir',
                label: t.peopleCostPage.directTravelCost,
                value: kpis.directTravelCostCny,
                formatted: formatCompactCurrency(kpis.directTravelCostCny),
                tone: 'neutral',
              },
              {
                id: 'rei',
                label: t.peopleCostPage.employeeReimbCost,
                value: kpis.employeeReimbCostCny,
                formatted: formatCompactCurrency(kpis.employeeReimbCostCny),
                tone: 'neutral',
              },
              {
                id: 'tot',
                label: txt('差旅报销合计', 'Combined T&E'),
                value: travelReimbTotal,
                formatted: formatCompactCurrency(travelReimbTotal),
                tone: 'good',
              },
            ],
          },
        },
        {
          id: 'rd-vs-labor',
          label: txt('固定薪酬 vs 产研项目工时比重', 'Fixed labor vs. R&D manhours'),
          answer: {
            segments: [
              {
                text: txt('基本用工与补偿占比 ', 'Core labor & severance share is '),
              },
              {
                text: `${laborSharePct}%`,
                driver: 'lab',
              },
              {
                text: txt('，产研研发工时分摊占比 ', ', compared to R&D manhour allocation at '),
              },
              {
                text: `${rdSharePct}%`,
                driver: 'rd',
              },
              { text: '。' },
            ],
            drivers: [
              {
                id: 'lab',
                label: txt('用工成本占比', 'Labor Share'),
                value: kpis.laborCostCny,
                formatted: `${formatCompactCurrency(kpis.laborCostCny)} (${laborSharePct}%)`,
                tone: 'neutral',
              },
              {
                id: 'rd',
                label: t.peopleCostPage.rdManhourCost,
                value: kpis.rdManhourCostCny,
                formatted: `${formatCompactCurrency(kpis.rdManhourCostCny)} (${rdSharePct}%)`,
                tone: 'good',
              },
              {
                id: 'pe',
                label: t.peopleCostPage.periodExpenseExcluded,
                value: kpis.periodExpenseExcludedCny,
                formatted: formatCompactCurrency(kpis.periodExpenseExcludedCny),
                tone: 'neutral',
              },
            ],
          },
        },
      ],
      askAiPrompt: txt(
        '剖析用工成本、产研工时与差旅报销的四象限比例，识别可优化的弹性差旅及报销项。',
        'Analyze the 4-category personnel cost mix and pinpoint flexible travel or reimbursement levers.',
      ),
    };
  }, [
    categoryDonutData,
    formatCompactCurrency,
    kpis,
    laborSharePct,
    rdSharePct,
    t.peopleCostPage,
    travelReimbTotal,
    travelSharePct,
  ]);
  const peopleCategoryDonutAi = useChartAiInsight(peopleCategoryDonutAiConfig);

  const peopleTrendAiConfig = useMemo<ChartAiConfig>(() => {
    const formatLong = (key: string) => (key.length === 10 ? formatDate(key) : formatMonth(key));
    const latestPt = trendComparison.latestPoint;
    const latestPeriodLabel = latestPt ? formatLong(latestPt.month) : txt('最新期', 'Latest');
    const latestShortLabel = latestPt ? (isZh ? latestPt.labelZh : latestPt.labelEn) : txt('最新期', 'Latest');

    const categoryStats = trendCategories.map((cat) => {
      const latest = latestPt ? getCostPointCategoryValue(latestPt, cat.key) : 0;
      const share = latestPt && latestPt.totalCny > 0 ? (latest / latestPt.totalCny) * 100 : 0;
      return { name: cat.label, latest, share };
    });
    const topCategory = [...categoryStats].sort((a, b) => b.latest - a.latest)[0];
    const peakPoint = trendPoints.reduce<(typeof trendPoints)[number] | null>(
      (best, pt) => (!best || pt.totalCny > best.totalCny ? pt : best),
      null,
    );
    const peakLabel = peakPoint ? (isZh ? peakPoint.labelZh : peakPoint.labelEn) : '—';
    const cmpLabel =
      trendComparison.comparisonMode === 'yoy'
        ? txt('同比', 'YoY')
        : trendComparison.comparisonMode === 'mom'
          ? txt('较上月环比', 'MoM')
          : txt('较区间均值', 'vs Period Avg');
    const cmpPct =
      trendComparison.comparisonMode === 'yoy' || trendComparison.comparisonMode === 'mom'
        ? trendComparison.comparisonPct
        : trendComparison.vsAveragePct;
    const cmpFormatted =
      cmpPct !== null ? `${cmpPct >= 0 ? '+' : ''}${cmpPct.toFixed(1)}%` : '—';

    return {
      chartTitle: trendChartTitle,
      answer: {
        segments: [
          {
            text: txt(
              `${latestPeriodLabel} 人力与差旅成本合计 `,
              `In ${latestPeriodLabel}, combined personnel and travel cost reached `,
            ),
          },
          {
            text: formatCompactCurrency(latestPt?.totalCny ?? 0),
            driver: 'latest-tot',
          },
          {
            text: txt(`，最大构成项为 `, `, led by `),
          },
          {
            text: topCategory
              ? `${topCategory.name} (${formatCompactCurrency(topCategory.latest)} / ${topCategory.share.toFixed(1)}%)`
              : '—',
            driver: 'top-cat',
          },
          {
            text: txt(`；${cmpLabel}变化 `, `; ${cmpLabel} change is `),
          },
          {
            text: cmpFormatted,
            driver: 'cmp',
          },
          {
            text: txt('，区间最高单期出现在 ', ' with peak period in '),
          },
          {
            text: peakPoint ? `${peakLabel} (${formatCompactCurrency(peakPoint.totalCny)})` : '—',
            driver: 'pk',
          },
          { text: '。' },
        ],
        drivers: [
          {
            id: 'latest-tot',
            label: txt(`${latestShortLabel}合计`, `${latestShortLabel} Total`),
            value: latestPt?.totalCny ?? 0,
            formatted: formatCompactCurrency(latestPt?.totalCny ?? 0),
            tone: 'neutral',
          },
          {
            id: 'top-cat',
            label: topCategory?.name ?? txt('主导科目', 'Top Category'),
            value: topCategory?.latest ?? 0,
            formatted: topCategory ? `${formatCompactCurrency(topCategory.latest)} (${topCategory.share.toFixed(1)}%)` : '—',
            tone: 'neutral',
          },
          {
            id: 'cmp',
            label: cmpLabel,
            value: cmpPct ?? 0,
            formatted: cmpFormatted,
            tone: (cmpPct ?? 0) > 10 ? 'bad' : 'good',
          },
          {
            id: 'pk',
            label: peakPoint ? txt(`峰值 (${peakLabel})`, `Peak (${peakLabel})`) : txt('峰值期', 'Peak'),
            value: peakPoint?.totalCny ?? 0,
            formatted: formatCompactCurrency(peakPoint?.totalCny ?? 0),
            tone: 'bad',
          },
        ],
      },
      followUps: [
        {
          id: 'latest-vs-avg',
          label: txt(`${latestShortLabel} 支出对比区间月均水平`, `${latestShortLabel} spend vs. period average`),
          answer: {
            segments: [
              {
                text: txt(
                  `${latestPeriodLabel} 总支出 `,
                  `${latestPeriodLabel} total spend is `,
                ),
              },
              {
                text: formatCompactCurrency(latestPt?.totalCny ?? 0),
                driver: 'latest-s',
              },
              {
                text: txt('，对比区间均值 ', ', against the period average of '),
              },
              {
                text: formatCompactCurrency(trendComparison.periodAverageCny),
                driver: 'avg-s',
              },
              { text: '。' },
            ],
            drivers: [
              {
                id: 'latest-s',
                label: txt(`${latestShortLabel}合计`, `${latestShortLabel} Total`),
                value: latestPt?.totalCny ?? 0,
                formatted: formatCompactCurrency(latestPt?.totalCny ?? 0),
                tone: 'neutral',
              },
              {
                id: 'avg-s',
                label: txt('区间均值', 'Period Avg'),
                value: trendComparison.periodAverageCny,
                formatted: formatCompactCurrency(trendComparison.periodAverageCny),
                tone: 'good',
              },
              {
                id: 'tot-k',
                label: t.peopleCostPage.totalPeopleCost,
                value: kpis.totalPeopleCostCny,
                formatted: formatCompactCurrency(kpis.totalPeopleCostCny),
                tone: 'neutral',
              },
            ],
          },
        },
        {
          id: 'mix-note',
          label: txt('堆叠构成 vs 分项趋势解读', 'Stacked mix vs. category trend'),
          answer: {
            segments: [
              {
                text: txt(
                  '堆叠构成视图直观呈现各月总成本水位与四项占比变化；切换分项趋势可独立对比用工、产研工时、报销与直付差旅的波动节奏。',
                  'Stacked view highlights total monthly cost and composition shift; switch to Trend to compare individual category trajectories.',
                ),
              },
            ],
            drivers: [
              {
                id: 'lab',
                label: t.peopleCostPage.laborCost,
                value: kpis.laborCostCny,
                formatted: formatCompactCurrency(kpis.laborCostCny),
                tone: 'neutral',
              },
              {
                id: 'rd',
                label: t.peopleCostPage.rdManhourCost,
                value: kpis.rdManhourCostCny,
                formatted: formatCompactCurrency(kpis.rdManhourCostCny),
                tone: 'neutral',
              },
              {
                id: 'trv',
                label: txt('差旅报销', 'T&E Total'),
                value: travelReimbTotal,
                formatted: formatCompactCurrency(travelReimbTotal),
                tone: 'good',
              },
            ],
          },
        },
      ],
      askAiPrompt: txt(
        '分析月度人力与差旅成本堆叠走势、同环比变化与四项占比迁移原因。',
        'Analyze the monthly personnel and travel stacked trend, period-over-period shifts, and category mix changes.',
      ),
    };
  }, [
    formatCompactCurrency,
    formatDate,
    formatMonth,
    isZh,
    kpis,
    t.peopleCostPage,
    travelReimbTotal,
    trendCategories,
    trendChartTitle,
    trendComparison,
    trendPoints,
  ]);
  const peopleTrendAi = useChartAiInsight(peopleTrendAiConfig);

  const peopleSunburstData = useMemo<SunburstNode>(() => {
    const catDefs: Array<{
      key: PeopleCostCategoryKey;
      zh: string;
      en: string;
      pickDept: (d: (typeof byDepartment)[number]) => number;
      pickBreakdown: (b: {
        laborCny: number;
        rdManhourCny: number;
        directTravelCny: number;
        employeeReimbCny: number;
      }) => number;
    }> = [
      {
        key: 'labor',
        zh: '核心用工薪酬',
        en: 'Core Labor',
        pickDept: (d) => d.laborCny,
        pickBreakdown: (b) => b.laborCny,
      },
      {
        key: 'rd_manhour',
        zh: '产研工时分摊',
        en: 'R&D Manhour',
        pickDept: (d) => d.rdManhourCny,
        pickBreakdown: (b) => b.rdManhourCny,
      },
      {
        key: 'direct_pay',
        zh: '美团/慧通直付',
        en: 'Direct Travel',
        pickDept: (d) => d.directTravelCny,
        pickBreakdown: (b) => b.directTravelCny,
      },
      {
        key: 'employee_reimb',
        zh: '员工差旅报销',
        en: 'Employee Reimb',
        pickDept: (d) => d.employeeReimbCny,
        pickBreakdown: (b) => b.employeeReimbCny,
      },
    ];

    const deptChildren: SunburstNode[] = byDepartment
      .filter((d) => d.totalCny > 0)
      .map((dept) => {
        const deptPeople = byPerson
          .map((p) => {
            const slice = p.departmentBreakdowns
              ? p.departmentBreakdowns.find((b) => b.departmentKey === dept.departmentKey)
              : p.departmentKey === dept.departmentKey
                ? p
                : undefined;
            if (!slice) return null;
            return { person: p.person, slice };
          })
          .filter((entry): entry is NonNullable<typeof entry> => entry !== null);
        const catNodes: SunburstNode[] = catDefs
          .map<SunburstNode | null>((cat) => {
            const deptCatVal = Math.round(cat.pickDept(dept));
            if (deptCatVal <= 0) return null;
            const ranked = deptPeople
              .map((p) => ({ name: p.person, val: Math.round(cat.pickBreakdown(p.slice)) }))
              .filter((p) => p.val > 0)
              .sort((a, b) => b.val - a.val);
            const topPeople = ranked.slice(0, 4);
            const topSum = topPeople.reduce((s, x) => s + x.val, 0);
            const remainder = Math.max(0, deptCatVal - topSum);
            const leafNodes: SunburstNode[] = topPeople.map((p, idx) => ({
              id: `sb-${dept.departmentKey}-${cat.key}-p-${idx}`,
              label: maskName(p.name),
              value: p.val,
            }));
            if (remainder > 100) {
              leafNodes.push({
                id: `sb-${dept.departmentKey}-${cat.key}-other`,
                label: txt('其他人员/中心', 'Other Staff'),
                value: remainder,
              });
            }
            const node: SunburstNode = {
              id: `sb-${dept.departmentKey}-${cat.key}`,
              label: isZh ? cat.zh : cat.en,
              ...(leafNodes.length > 0 ? { children: leafNodes } : { value: deptCatVal }),
            };
            return node;
          })
          .filter((x): x is SunburstNode => x !== null);

        return {
          id: `sb-${dept.departmentKey}`,
          label: isZh ? dept.nameZh : dept.nameEn,
          children: catNodes,
        };
      });

    return {
      id: 'sb-people-root',
      label: txt('人力与差旅总成本', 'People & Travel Cost'),
      children: deptChildren,
    };
  }, [byDepartment, byPerson, isZh, maskName]);

  const sunburstAiConfig = useMemo<ChartAiConfig>(() => {
    const topDept = [...byDepartment].sort((a, b) => b.totalCny - a.totalCny)[0];
    const drivers: ChartAiConfig['answer']['drivers'] = byDepartment.slice(0, 3).map((d, i) => ({
      id: `sb-drv-${d.departmentKey}`,
      label: isZh ? d.nameZh : d.nameEn,
      value: d.totalCny,
      formatted: formatCompactCurrency(d.totalCny),
      tone: i === 0 ? 'bad' : 'neutral',
    }));
    return {
      chartTitle: txt('人力与差旅成本多级旭日图', 'People Cost Multi-Level Sunburst'),
      answer: {
        segments: [
          { text: txt('旭日图从内到外依次展示部门、4 类人员科目及核心人员分布，其中 ', 'Radial rings drill from BU to cost bucket and top individuals; ') },
          { text: topDept ? (isZh ? topDept.nameZh : topDept.nameEn) : txt('核心部门', 'Top BU'), driver: topDept ? `sb-drv-${topDept.departmentKey}` : undefined },
          { text: txt(' 人力资源成本体量最高。点击任意扇区可将圆心聚焦至该分支。', ' accounts for the largest footprint. Click any arc to focus.') },
        ],
        drivers,
      },
      followUps: [],
      askAiPrompt: txt(
        '基于各部门核心用工、产研工时与差旅占比层级结构，分析人力成本集中度与人员优化空间。',
        'Analyze personnel cost concentration across departments and categories from the radial hierarchy.',
      ),
    };
  }, [byDepartment, formatCompactCurrency, isZh]);
  const sunburstAi = useChartAiInsight(sunburstAiConfig);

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
          placeholder: txt('搜索姓名、成本中心', 'Search person, cost center'),
          ariaLabel: txt('检索人员或项目', 'Search staff or project'),
        }}
        fields={filterFields}
        conditions={filterConditions}
        onConditionsChange={handleConditionsChange}
        saveView={{
          isDirty: isViewDirty,
          onReset: handleResetView,
          onSave: (name) =>
            saveCustomView({
              route: 'people-cost',
              name,
              departmentScope,
              search: searchQuery,
              conditions: filterConditions,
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
          <p className={styles.kpiLabel}>{t.peopleCostPage.totalPeopleCost}</p>
          <div className={styles.kpiValue}>{formatCompactCurrency(kpis.totalPeopleCostCny)}</div>
          <div className={styles.kpiMeta}>
            {kpis.uniquePersonCount} {txt('人员/成本中心', 'people/centers')} · {kpis.recordCount}{' '}
            {txt('笔流水', 'txns')}
          </div>
        </GridPanel>

        <GridPanel span={3} as="article" surface="card" className={styles.kpiPanel}>
          <p className={styles.kpiLabel}>
            {txt('核心用工与补偿', 'Core Labor & Severance')}
          </p>
          <div className={styles.kpiValue}>{formatCompactCurrency(kpis.laborCostCny)}</div>
          <div className={styles.kpiMeta}>
            {txt('占比', 'Share')} {laborSharePct}%
            {kpis.severanceCostCny > 0
              ? ` · ${txt('含补偿', 'Sev.')} ${formatCompactCurrency(kpis.severanceCostCny)}`
              : ''}
          </div>
        </GridPanel>

        <GridPanel span={3} as="article" surface="card" className={styles.kpiPanel}>
          <p className={styles.kpiLabel}>{t.peopleCostPage.rdManhourCost}</p>
          <div className={styles.kpiValue}>{formatCompactCurrency(kpis.rdManhourCostCny)}</div>
          <div className={styles.kpiMeta}>
            {txt('占比', 'Share')} {rdSharePct}% ·{' '}
            {includePeriodExpense
              ? txt('含期间费用', 'Incl. period exp.')
              : `${t.peopleCostPage.periodExpenseExcluded} ${formatCompactCurrency(kpis.periodExpenseExcludedCny)}`}
          </div>
        </GridPanel>

        <GridPanel span={3} as="article" surface="card" className={styles.kpiPanel}>
          <p className={styles.kpiLabel}>
            {txt('差旅与员工报销', 'Travel & Reimbursements')}
          </p>
          <div className={styles.kpiValue}>{formatCompactCurrency(travelReimbTotal)}</div>
          <div className={styles.kpiMeta}>
            {txt('占比', 'Share')} {travelSharePct}% · {txt('直付', 'Direct')}{' '}
            {formatCompactCurrency(kpis.directTravelCostCny)} / {txt('报销', 'Reimb')}{' '}
            {formatCompactCurrency(kpis.employeeReimbCostCny)}
          </div>
        </GridPanel>

        <GridPanel span={7} as="section" surface="card" className={styles.cardPanel}>
          <div className={styles.cardHeader}>
            <h2 className={styles.cardTitle}>
              {barMode === 'department'
                ? txt('部门人力与差旅成本对比', 'Department People Cost Comparison')
                : barMode === 'l2'
                  ? txt('二级部门人力成本对比', 'Sub-Dept People Cost Comparison')
                  : txt('人员 / 成本中心支出 TOP 10', 'Top 10 Staff & Cost Centers')}
            </h2>
            <div className={styles.cardControls}>
              <SegmentedControl
                label={txt('柱图维度', 'Bar Dimension')}
                value={barMode}
                onValueChange={(v) => setBarMode(v as BarCompareMode)}
                options={[
                  { value: 'department', label: txt('按部门', 'By Dept') },
                  { value: 'l2', label: txt('按二级部门', 'By Sub-Dept') },
                  { value: 'person', label: txt('TOP 10 人员', 'Top 10 Staff') },
                ]}
              />
              <ChartAiTrigger {...peopleBarAi.triggerProps} />
            </div>
          </div>

          <div className={styles.chartWrap}>
            <HorizontalBarChart
              data={barData}
              label={
                barMode === 'department'
                  ? txt('部门人力成本对比', 'Department People Cost')
                  : barMode === 'l2'
                    ? txt('二级部门人力成本对比', 'Sub-Dept People Cost')
                    : txt('人员成本排行', 'Top Personnel Cost')
              }
              period={horizonLabel}
              averageLabel={txt('均值', 'Average')}
              valueLabel={txt('人力成本', 'People Cost')}
              categoryLabel={
                barMode === 'department' || barMode === 'l2'
                  ? txt('组织', 'Organization')
                  : txt('人员', 'Staff')
              }
              showAverage
              emptyLabel={txt('当前范围内暂无人力成本记录', 'No personnel cost records')}
              formatValue={(v) => formatCompactCurrency(v)}
              onBarClick={handleRow2BarClick}
            />
          </div>
          <ChartAiDrawer
            {...peopleBarAi.drawerProps}
            renderChart={() => (
              <div className={styles.chartWrap}>
                <HorizontalBarChart
                  data={barData}
                  label={
                    barMode === 'department'
                      ? txt('部门人力成本对比', 'Department People Cost')
                      : barMode === 'l2'
                        ? txt('二级部门人力成本对比', 'Sub-Dept People Cost')
                        : txt('人员成本排行', 'Top Personnel Cost')
                  }
                  period={horizonLabel}
                  averageLabel={txt('均值', 'Average')}
                  valueLabel={txt('人力成本', 'People Cost')}
                  categoryLabel={barMode === 'department' || barMode === 'l2' ? txt('组织', 'Organization') : txt('人员', 'Staff')}
                  showAverage
                  emptyLabel={txt('当前范围内暂无人力成本记录', 'No personnel cost records')}
                  formatValue={(v) => formatCompactCurrency(v)}
                />
              </div>
            )}
          />
        </GridPanel>

        <GridPanel span={5} as="section" surface="card" className={styles.cardPanel}>
          <div className={styles.cardHeader}>
            <h2 className={styles.cardTitle}>{txt('人力成本类别构成', 'Cost Category Composition')}</h2>
            <ChartAiTrigger {...peopleCategoryDonutAi.triggerProps} />
          </div>

          <div className={styles.donutChartWrap}>
            <DonutChart
              data={categoryDonutData}
              label={txt('人力成本类别构成', 'Personnel Cost Composition')}
              totalLabel={t.peopleCostPage.totalPeopleCost}
              size={168}
              thickness={22}
              maxSegments={5}
              legend={categoryDonutData.length > 1}
              legendAction="toggle"
              formatValue={(v) => formatCompactCurrency(v)}
            />
          </div>
          <ChartAiDrawer
            {...peopleCategoryDonutAi.drawerProps}
            renderChart={() => (
              <div className={styles.chartWrap}>
                <DonutChart
                  data={categoryDonutData}
                  label={txt('人力成本类别构成', 'Personnel Cost Composition')}
                  totalLabel={t.peopleCostPage.totalPeopleCost}
                  size={168}
                  thickness={22}
                  maxSegments={5}
                  legend={categoryDonutData.length > 1}
                  legendAction="toggle"
                  formatValue={(v) => formatCompactCurrency(v)}
                />
              </div>
            )}
          />
        </GridPanel>

        <GridPanel span={12} as="section" surface="card" className={styles.cardPanel}>
          <div className={styles.cardHeader}>
            <h2 className={styles.cardTitle}>{trendChartTitle}</h2>
            <div className={styles.cardControls}>
              <SegmentedControl
                label={txt('趋势视图', 'Trend View')}
                value={trendView}
                onValueChange={(v) => setTrendView(v as PeopleCostTrendView)}
                options={[
                  { value: 'stacked', label: txt('堆叠构成', 'Stacked') },
                  { value: 'trend', label: txt('分项趋势', 'Trend') },
                ]}
              />
              <ChartAiTrigger {...peopleTrendAi.triggerProps} />
            </div>
          </div>

          <PeopleCostTrendChart
            points={trendPoints}
            historicalPoints={historicalTrendPoints}
            categories={trendCategories}
            view={trendView}
            locale={locale}
            formatValue={(v) => formatCompactCurrency(v)}
            formatMonth={formatMonth}
            formatDate={formatDate}
            emptyLabel={txt('当前范围内暂无人力成本记录', 'No personnel cost records')}
            height={240}
          />
          <ChartAiDrawer
            {...peopleTrendAi.drawerProps}
            renderChart={() => (
              <PeopleCostTrendChart
                points={trendPoints}
                historicalPoints={historicalTrendPoints}
                categories={trendCategories}
                view={trendView}
                locale={locale}
                formatValue={(v) => formatCompactCurrency(v)}
                formatMonth={formatMonth}
                formatDate={formatDate}
                emptyLabel={txt('当前范围内暂无人力成本记录', 'No personnel cost records')}
                height={216}
                compact
              />
            )}
          />
        </GridPanel>

        <GridPanel span={12} as="section" surface="card" className={styles.cardPanel}>
          <div className={styles.cardHeader}>
            <h2 className={styles.cardTitle}>
              {txt('人力与差旅成本构成', 'People Cost Sunburst')}
            </h2>
            <ChartAiTrigger {...sunburstAi.triggerProps} />
          </div>
          <Sunburst
            data={peopleSunburstData}
            label={txt('人力成本多级旭日图', 'People Cost Sunburst')}
            formatValue={(v) => formatCompactCurrency(v)}
            depth={3}
            size={340}
            legend
            locale={locale}
            emptyLabel={txt('当前范围内暂无人力成本记录', 'No personnel cost records')}
          />
          <ChartAiDrawer
            {...sunburstAi.drawerProps}
            renderChart={() => (
              <Sunburst
                data={peopleSunburstData}
                label={txt('人力成本多级旭日图', 'People Cost Sunburst')}
                formatValue={(v) => formatCompactCurrency(v)}
                depth={3}
                size={280}
                legend
                locale={locale}
                emptyLabel={txt('当前范围内暂无人力成本记录', 'No personnel cost records')}
              />
            )}
          />
        </GridPanel>

        <GridPanel span={12} as="section" surface="plain" className={styles.tableSection}>
          <Tabs value={tableTab} onValueChange={(v) => setTableTab(v as TableTabMode)}>
            <div className={styles.tableControls}>
              <div>
                <h2 className={`${styles.cardTitle} ${styles.tableHeading}`}>
                  {txt('人员成本与项目工时归集明细', 'Personnel Cost & Project Allocation')}
                </h2>
                <TabsList>
                  <TabsTrigger value="byPerson">
                    {t.peopleCostPage.byPersonTab} ({filteredPersons.length})
                  </TabsTrigger>
                  <TabsTrigger value="byProject">
                    {t.peopleCostPage.byProjectTab} ({filteredProjects.length})
                  </TabsTrigger>
                </TabsList>
              </div>
            </div>

            <TabsContent value="byPerson">
              <div className={styles.tableScroll}>
                <SortableDataTable
                  key={`people-person-${effectiveDept}-${activeStartDate}-${activeEndDate}-${includePeriodExpense}`}
                  rows={filteredPersons}
                  columns={personColumns}
                  rowKey="id"
                  caption={t.peopleCostPage.byPersonTab}
                  defaultSort={{ key: 'totalCny', direction: 'desc' }}
                  emptyMessage={txt('暂无关联人员成本明细', 'No personnel cost records')}
                  itemName={{ one: txt('名人员/中心', 'person'), other: txt('名人员/中心', 'people') }}
                  onRowClick={(row, e) => {
                    navigateViaEntityRelation(
                      relationResolver,
                      {
                        entityType: 'person',
                        entityId: row.person,
                        displayLabel: row.person,
                        sourceContext: 'people-cost',
                      },
                      e,
                    );
                  }}
                />
              </div>
            </TabsContent>

            <TabsContent value="byProject">
              <div className={styles.tableScroll}>
                <SortableDataTable
                  key={`people-project-${effectiveDept}-${activeStartDate}-${activeEndDate}-${includePeriodExpense}`}
                  rows={filteredProjects}
                  columns={projectColumns}
                  rowKey="id"
                  caption={t.peopleCostPage.byProjectTab}
                  defaultSort={{ key: 'totalCny', direction: 'desc' }}
                  emptyMessage={txt('暂无关联人员成本明细', 'No personnel cost records')}
                  itemName={{ one: txt('个项目', 'project'), other: txt('个项目', 'projects') }}
                />
              </div>
            </TabsContent>
          </Tabs>
        </GridPanel>
      </DashboardGrid>
    </div>
  );
}

export default PeopleCostPage;
