import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  evaluateFilterCondition,
  isOrgFilterOperator,
  resolveViewerOrgNodeIds,
  type FilterEvaluationContext,
} from '@local-bi/ui-kit/filters';
import type { OrgFieldGroupMeta } from '@local-bi/ui-kit/table-schema';
import { resolveCashflowItem } from '../../contracts/domain-taxonomy.ts';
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
  getDepartmentCostCharts,
  getMonthlySeries,
  makeL2DepartmentKey,
  resolveDepartmentScope,
} from '../data/selectors.ts';
import { buildNovaPulseOrgHierarchyNodes } from '../data/table-registry.ts';
import type {
  CashflowRecord,
  DailyCashflowSummaryRow,
  DepartmentKey,
  DepartmentSummary,
  SpendCategoryKey,
} from '../data/types.ts';
import { Badge } from '@local-bi/ui-kit/arc/badge/badge.tsx';
import {
  BudgetVariance,
  type BudgetDepartment,
  type BudgetPeriod,
  type BudgetVarianceLabels,
} from '@local-bi/ui-kit/arc/blocks';
import { DonutChart, type DonutChartDatum } from '@local-bi/ui-kit/arc/donut-chart/donut-chart.tsx';
import { EmptyState } from '@local-bi/ui-kit/arc/empty-state/empty-state.tsx';
import {
  EntityRelationValue,
  useEntityRelationResolver,
} from '@local-bi/ui-kit/arc/entity-relation';
import { navigateViaEntityRelation } from '../lib/entity-relations.ts';
import {
  HorizontalBarChart,
  type HorizontalBarDatum,
} from '@local-bi/ui-kit/arc/horizontal-bar-chart';
import { LineChart, type LineChartDatum, type LineChartSeries } from '@local-bi/ui-kit/arc/line-chart/line-chart.tsx';
import { ScrollArea } from '@local-bi/ui-kit/arc/scroll-area';
import SegmentedControl from '@local-bi/ui-kit/arc/segmented-control/segmented-control.tsx';
import { SortableDataTable, type DataColumn } from '@local-bi/ui-kit/arc/sortable-data-table/sortable-data-table.tsx';
import { Treemap, type TreemapNode } from '@local-bi/ui-kit/arc/treemap/treemap.tsx';
import { DashboardGrid, GridPanel } from '../components/workbench/DashboardGrid.tsx';
import { Money } from '../components/workbench/SensitiveValue.tsx';
import styles from './DepartmentsPage.module.css';

type DeptBarMetric = 'spend' | 'utilization';
type MatrixViewMode = 'stacked' | 'grouped';
type TrendViewMode = 'department' | 'bucket';
type DeptTableLevel = 'l1' | 'l2';
type CostBucket5Key = 'labor' | 'rd_manhour' | 'project_direct' | 'travel_reimb' | 'period_expense';

interface L2DeptCostRow extends Record<string, unknown> {
  id: string;
  departmentKey: DepartmentKey;
  deptName: string;
  subDeptName: string;
  laborCny: number;
  rdManhourCny: number;
  projectDirectCny: number;
  travelReimbCny: number;
  periodExpenseCny: number;
  totalSpendCny: number;
  collectionCny: number;
  netCashflowCny: number;
}

interface DeptCost5Row extends Record<string, unknown> {
  departmentKey: DepartmentKey;
  deptName: string;
  laborCny: number;
  rdManhourCny: number;
  projectDirectCny: number;
  travelReimbCny: number;
  periodExpenseCny: number;
  totalSpendCny: number;
  collectionCny: number;
  netCashflowCny: number;
  utilizationPct: number;
  projectBudgetCny: number | null;
  projectSpendCny: number | null;
}

const BUCKET_META: Array<{
  key: CostBucket5Key;
  zh: string;
  en: string;
  color: string;
  dotClass: string;
}> = [
  { key: 'labor', zh: '用工成本', en: 'Labor', color: 'var(--series-1)', dotClass: styles.catLabor },
  { key: 'rd_manhour', zh: '产研工时', en: 'R&D Manhour', color: 'var(--series-2)', dotClass: styles.catRd },
  { key: 'project_direct', zh: '项目采购外包', en: 'Project Direct', color: 'var(--series-3)', dotClass: styles.catDirect },
  { key: 'travel_reimb', zh: '差旅报销', en: 'Travel & Reimb', color: 'var(--series-4)', dotClass: styles.catTravel },
  { key: 'period_expense', zh: '期间费用', en: 'Period Expense', color: 'var(--tone-amber)', dotClass: styles.catPeriod },
];

const SERIES_COLORS = [
  'var(--series-1)',
  'var(--series-2)',
  'var(--series-3)',
  'var(--series-4)',
  'var(--tone-amber)',
  'var(--accent)',
] as const;

type CategoryGroup = 'labor' | 'rd_manhour' | 'procurement_outsource' | 'travel_reimb' | 'tax_amort' | 'ignore';

function classifyCategoryGroup(rawKey: string): CategoryGroup {
  if (rawKey === 'actual_collection' || rawKey === 'planned_collection' || rawKey === 'corp_reserved') {
    return 'ignore';
  }
  if (rawKey === 'rd_manhour') return 'rd_manhour';
  try {
    const spec = resolveCashflowItem(rawKey);
    if (spec.outflowBucket === 'exp_labor') return 'labor';
    if (spec.outflowBucket === 'exp_reimb') return 'travel_reimb';
    if (spec.outflowBucket === 'exp_tax_amort') return 'tax_amort';
    return 'procurement_outsource';
  } catch {
    return 'procurement_outsource';
  }
}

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

function getMonthEndIso(ym: string): string {
  const year = Number(ym.slice(0, 4));
  const month = Number(ym.slice(5, 7));
  const d = new Date(Date.UTC(year, month, 0));
  const y = String(d.getUTCFullYear()).padStart(4, '0');
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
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
  return endDate >= getMonthEndIso(ym);
}

function extractBucketsForRange(
  dept: DepartmentSummary,
  records: readonly CashflowRecord[],
  startDate: string,
  endDate: string,
  referenceDate: string,
  includePeriodExpense: boolean,
  dailySummary: readonly DailyCashflowSummaryRow[] = [],
): {
  laborCny: number;
  rdManhourCny: number;
  projectDirectCny: number;
  travelReimbCny: number;
  periodExpenseCny: number;
  totalSpendCny: number;
  collectionCny: number;
  netCashflowCny: number;
} {
  const hasRange = Boolean(startDate && endDate);
  const startMonth = hasRange ? startDate.slice(0, 7) : '';
  const endMonth = hasRange ? endDate.slice(0, 7) : '';
  const months = hasRange
    ? dept.monthly.filter((m) => m.month >= startMonth && m.month <= endMonth)
    : dept.monthly;
  const hasDeptSummary = dailySummary.some(
    (r) => r.departmentKey === dept.departmentKey && (includePeriodExpense || !r.isPeriodExpense),
  );
  const hasDeptRecords = records.some(
    (r) => r.departmentKey === dept.departmentKey && (includePeriodExpense || !r.isPeriodExpense),
  );

  let laborCny = 0;
  let rdManhourCny = 0;
  let projectDirectCny = 0;
  let travelReimbCny = 0;
  let periodExpenseCny = 0;
  let collectionCny = 0;

  for (const m of months) {
    const full = !hasRange || isFullMonthInBounds(m.month, startDate, endDate, referenceDate);
    if (full || (!hasDeptSummary && !hasDeptRecords)) {
      for (const [rawKey, rawVal] of Object.entries(m.byCategory)) {
        const val = Number(rawVal ?? 0);
        if (val === 0) continue;
        const group = classifyCategoryGroup(rawKey);
        if (group === 'labor') laborCny += val;
        else if (group === 'rd_manhour') rdManhourCny += val;
        else if (group === 'travel_reimb') travelReimbCny += val;
        else if (group === 'procurement_outsource' || group === 'tax_amort') projectDirectCny += val;
      }
      periodExpenseCny += m.periodExpenseExcludedCny ?? 0;
      collectionCny += m.collectionCny ?? 0;
    } else if (hasDeptSummary) {
      const monthEnd = getMonthEndIso(m.month);
      const boundStart = startDate > `${m.month}-01` ? startDate : `${m.month}-01`;
      const boundEnd = endDate < monthEnd ? endDate : monthEnd;
      for (const row of dailySummary) {
        if (row.departmentKey !== dept.departmentKey) continue;
        if (!row.bizDate || row.bizDate < boundStart || row.bizDate > boundEnd) continue;
        if (row.direction === 'inflow' && !row.isPeriodExpense) {
          collectionCny = round2(collectionCny + row.amountCny);
        } else if (row.direction === 'outflow') {
          if (row.isPeriodExpense) {
            periodExpenseCny = round2(periodExpenseCny + row.amountCny);
          } else {
            const group = classifyCategoryGroup(row.categoryKey);
            if (group === 'labor') laborCny = round2(laborCny + row.amountCny);
            else if (group === 'rd_manhour') rdManhourCny = round2(rdManhourCny + row.amountCny);
            else if (group === 'travel_reimb') travelReimbCny = round2(travelReimbCny + row.amountCny);
            else if (group === 'procurement_outsource' || group === 'tax_amort') {
              projectDirectCny = round2(projectDirectCny + row.amountCny);
            }
          }
        }
      }
    } else {
      const monthEnd = getMonthEndIso(m.month);
      const boundStart = startDate > `${m.month}-01` ? startDate : `${m.month}-01`;
      const boundEnd = endDate < monthEnd ? endDate : monthEnd;
      for (const rec of records) {
        if (rec.departmentKey !== dept.departmentKey) continue;
        if (!rec.date || rec.date < boundStart || rec.date > boundEnd) continue;
        if (rec.direction === 'inflow' && !rec.isPeriodExpense) {
          collectionCny += rec.amountCny;
        } else if (rec.direction === 'outflow') {
          if (rec.isPeriodExpense) {
            periodExpenseCny += rec.amountCny;
          } else {
            const group = classifyCategoryGroup(rec.categoryKey);
            if (group === 'labor') laborCny += rec.amountCny;
            else if (group === 'rd_manhour') rdManhourCny += rec.amountCny;
            else if (group === 'travel_reimb') travelReimbCny += rec.amountCny;
            else if (group === 'procurement_outsource' || group === 'tax_amort') {
              projectDirectCny += rec.amountCny;
            }
          }
        }
      }
    }
  }

  const totalSpendCny = round2(
    laborCny +
      rdManhourCny +
      projectDirectCny +
      travelReimbCny +
      (includePeriodExpense ? periodExpenseCny : 0),
  );
  return {
    laborCny: round2(laborCny),
    rdManhourCny: round2(rdManhourCny),
    projectDirectCny: round2(projectDirectCny),
    travelReimbCny: round2(travelReimbCny),
    periodExpenseCny: round2(periodExpenseCny),
    totalSpendCny,
    collectionCny: round2(collectionCny),
    netCashflowCny: round2(collectionCny - totalSpendCny),
  };
}

export function DepartmentsPage() {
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
    savedViews,
    savedViewApplySeq,
    savedViewApplyFromUrl,
    activeSavedViewId,
    saveCustomView,
    openDrilldown,
    openDepartmentDetail,
    dataset,
    authUser,
    departmentOptions,
    getDepartmentLabel,
    canDrilldown,
    authzReady,
    isAuthenticated,
    effectivePermissions,
    visibleEntityFilterSets,
    locationSearch,
    setRouteQueryParams,
  } = useWorkbench();
  const activeViewId = activeSavedViewId('departments');
  const {
    locale,
    t,
    privacyMask,
    formatCompactCurrency,
    formatCurrency,
    formatDate,
    formatMonth,
    getCategoryLabel,
  } = useI18n();
  const relationResolver = useEntityRelationResolver();
  const isZh = locale === 'zh';
  const txt = (zh: string, en: string) => (isZh ? zh : en);

  const canOpenRowDrilldown = (!isAuthenticated || authzReady) && canDrilldown;

  const currentMonth =
    dataset.meta.currentMonth ||
    dataset.meta.availableMonths[dataset.meta.availableMonths.length - 1] ||
    '';
  const latestBusinessDay =
    dataset.meta.latestBusinessDay ||
    dataset.meta.snapshotDate ||
    dataset.meta.availableDates[dataset.meta.availableDates.length - 1] ||
    '';
  const firstMonth = dataset.meta.availableMonths[0] ?? '';
  const lastMonth =
    dataset.meta.availableMonths[dataset.meta.availableMonths.length - 1] ?? currentMonth;
  const ytdRangeLabel = useMemo(() => {
    if (firstMonth && lastMonth && firstMonth !== lastMonth) {
      return `${firstMonth} ~ ${lastMonth}`;
    }
    return lastMonth || txt('本年至今', 'YTD');
  }, [firstMonth, lastMonth, isZh]);
  const currentMonthLabel = currentMonth
    ? formatMonth(currentMonth)
    : txt('当月', 'Current Month');
  const currentMonthShort = currentMonth
    ? isZh
      ? `${Number(currentMonth.slice(5, 7))}月`
      : formatMonth(currentMonth)
    : txt('当月', 'Monthly');
  const isDatasetEmpty =
    dataset.departments.length === 0 &&
    (dataset.dailyCashflowSummary?.length ?? 0) === 0 &&
    dataset.records.length === 0;

  const { range, preset: activeDatePreset } = resolvePageDateRange('ytd');
  const activeStartDate = range.startDate || '';
  const activeEndDate = range.endDate || '';
  const referenceDate = datasetDateBounds.referenceDate || latestBusinessDay;

  const allowedL1Keys = useMemo(
    () => getAllowedL1KeysFromScope(departmentOptions, effectivePermissions, 'departments'),
    [departmentOptions, effectivePermissions],
  );

  const parseDepartmentsQuery = (search: string) => {
    const params = new URLSearchParams(search);
    const rawBar = params.get('barMetric')?.trim();
    const nextBarMetric: DeptBarMetric = rawBar === 'utilization' ? 'utilization' : 'spend';
    const rawMatrix = params.get('matrixMode')?.trim();
    const nextMatrixMode: MatrixViewMode = rawMatrix === 'grouped' ? 'grouped' : 'stacked';
    const rawTrend = params.get('trendMode')?.trim();
    const nextTrendMode: TrendViewMode = rawTrend === 'bucket' ? 'bucket' : 'department';
    const rawLevel = params.get('level')?.trim();
    const nextTableLevel: DeptTableLevel = rawLevel === 'l2' ? 'l2' : 'l1';
    const validBuckets = new Set<CostBucket5Key>([
      'labor',
      'rd_manhour',
      'project_direct',
      'travel_reimb',
      'period_expense',
    ]);
    const nextHiddenBuckets = (params.get('hiddenBuckets') ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter((s): s is CostBucket5Key => validBuckets.has(s as CostBucket5Key));
    const rawConds = decodeFilterConditionsParam(params.get('filters'));
    const prunedConds = pruneFilterConditionsByPermissions(rawConds, {
      route: 'departments',
      effectivePermissions,
      allowedL1Keys,
      supportedFields: new Set(['department', 'subDept']),
      visibleDepartmentKeys: visibleEntityFilterSets?.visibleDepartmentKeys,
    }).conditions;
    const nextOrgCond =
      prunedConds.find((c) => c.field === 'department' || c.field === 'subDept') ?? null;
    return {
      barMetric: nextBarMetric,
      matrixMode: nextMatrixMode,
      trendMode: nextTrendMode,
      tableLevel: nextTableLevel,
      hiddenBuckets: nextHiddenBuckets,
      orgCond: nextOrgCond,
    };
  };

  const buildDepartmentsQuerySig = (st: {
    barMetric: DeptBarMetric;
    matrixMode: MatrixViewMode;
    trendMode: TrendViewMode;
    tableLevel: DeptTableLevel;
    hiddenBuckets: readonly CostBucket5Key[];
    orgCond: ActiveFilterCondition | null;
  }) =>
    JSON.stringify([
      st.barMetric === 'spend' ? '' : st.barMetric,
      st.matrixMode === 'stacked' ? '' : st.matrixMode,
      st.trendMode === 'department' ? '' : st.trendMode,
      st.tableLevel === 'l1' ? '' : st.tableLevel,
      [...st.hiddenBuckets].sort().join(','),
      encodeFilterConditionsParam(st.orgCond ? [st.orgCond] : []) ?? '',
    ]);

  const initialDeptQuery = parseDepartmentsQuery(locationSearch);

  const [periodChip, setPeriodChip] = useState<{
    operator: 'in' | 'not';
    value: 'include' | 'exclude';
  } | null>(null);
  const [barMetric, setBarMetric] = useState<DeptBarMetric>(initialDeptQuery.barMetric);
  const [matrixMode, setMatrixMode] = useState<MatrixViewMode>(initialDeptQuery.matrixMode);
  const [hiddenBuckets, setHiddenBuckets] = useState<CostBucket5Key[]>(
    initialDeptQuery.hiddenBuckets,
  );
  const [trendMode, setTrendMode] = useState<TrendViewMode>(initialDeptQuery.trendMode);
  const [orgCond, setOrgCond] = useState<ActiveFilterCondition | null>(initialDeptQuery.orgCond);
  const [tableLevel, setTableLevel] = useState<DeptTableLevel>(initialDeptQuery.tableLevel);
  const lastApplySeqRef = useRef(savedViewApplySeq);
  const lastAppliedViewIdRef = useRef<string | null>(null);
  const lastUrlSigRef = useRef<string>(buildDepartmentsQuerySig(initialDeptQuery));

  useEffect(() => {
    const parsed = parseDepartmentsQuery(locationSearch);
    const sig = buildDepartmentsQuerySig(parsed);
    if (sig === lastUrlSigRef.current) return;
    lastUrlSigRef.current = sig;
    setBarMetric(parsed.barMetric);
    setMatrixMode(parsed.matrixMode);
    setTrendMode(parsed.trendMode);
    setTableLevel(parsed.tableLevel);
    setHiddenBuckets(parsed.hiddenBuckets);
    setOrgCond(parsed.orgCond);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allowedL1Keys, effectivePermissions, locationSearch]);

  useEffect(() => {
    const currentSt = {
      barMetric,
      matrixMode,
      trendMode,
      tableLevel,
      hiddenBuckets,
      orgCond,
    };
    const sig = buildDepartmentsQuerySig(currentSt);
    if (sig === lastUrlSigRef.current) return;
    lastUrlSigRef.current = sig;
    const sortedBuckets = [...hiddenBuckets].sort();
    setRouteQueryParams(
      {
        barMetric: barMetric === 'spend' ? null : barMetric,
        matrixMode: matrixMode === 'stacked' ? null : matrixMode,
        trendMode: trendMode === 'department' ? null : trendMode,
        level: tableLevel === 'l1' ? null : tableLevel,
        hiddenBuckets: sortedBuckets.length > 0 ? sortedBuckets.join(',') : null,
        filters: encodeFilterConditionsParam(orgCond ? [orgCond] : []),
      },
      { route: 'departments' },
    );
  }, [barMetric, hiddenBuckets, matrixMode, orgCond, setRouteQueryParams, tableLevel, trendMode]);

  const deptSegmentOptions = useMemo(() => [...departmentOptions], [departmentOptions]);
  const effectiveDept: DepartmentKey | 'all' = useMemo(
    () =>
      clampDepartmentScope(
        departmentScope,
        departmentOptions,
        effectivePermissions,
        'departments',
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
        dataset,
        isZh ? 'zh' : 'en',
        getDepartmentLabel,
        allowedDepts.length > 0 ? allowedDepts : undefined,
      ),
    [allowedDepts, dataset, getDepartmentLabel, isZh],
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
    fields.push({
      id: 'periodExpense',
      label: txt('期间费用', 'Period Expense'),
      options: [
        { value: 'include', label: txt('含期间费用', 'Incl. Period Exp.') },
        { value: 'exclude', label: txt('不含期间费用', 'Excl. Period Exp.') },
      ],
    });
    return fields;
  }, [isZh, orgFieldGroup, orgTreeNodes]);

  const filterConditions = useMemo<ActiveFilterCondition[]>(() => {
    const list: ActiveFilterCondition[] = [];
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
  }, [hasActiveOrgCond, includePeriodExpense, orgCond, periodChip]);

  const handleConditionsChange = useCallback(
    (next: ActiveFilterCondition[]) => {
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
        const prevPValues =
          filterConditions.find((c) => c.field === 'periodExpense')?.values ?? [];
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
    },
    [filterConditions, setIncludePeriodExpense],
  );

  const applySavedConditions = useCallback(
    (nextConds: ActiveFilterCondition[]) => {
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
    () => savedViews.filter((v) => v.route === 'departments'),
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
        'departments',
      ),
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
      normalizeConditions(filterConditions) !== normalizeConditions(viewBaseline.conditions) ||
      isDateRangeDirtyAgainstBaseline(
        { preset: activeDatePreset, range },
        viewBaseline.dateRange,
        datasetDateBounds,
      ),
    [activeDatePreset, datasetDateBounds, departmentScope, filterConditions, range, viewBaseline],
  );
  const handleResetView = useCallback(() => {
    setDepartmentScope(viewBaseline.departmentScope);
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
      const nextConds = (matched.conditions ?? []).filter((c) => {
        if ((c.field === 'department' || c.field === 'subDept') && params.has('filters')) {
          return false;
        }
        if (c.field === 'periodExpense' && params.has('period')) {
          return false;
        }
        return true;
      });
      if (!params.has('filters')) {
        const nextOrg = nextConds.find((c) => c.field === 'department' || c.field === 'subDept');
        setOrgCond(
          nextOrg && (nextOrg.values.length > 0 || isOrgFilterOperator(nextOrg.operator))
            ? nextOrg
            : null,
        );
      }
      if (!params.has('period')) {
        const nextP = nextConds.find((c) => c.field === 'periodExpense');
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
    applySavedConditions(matched.conditions ?? []);
  }, [
    activeViewId,
    applySavedConditions,
    locationSearch,
    routeViews,
    savedViewApplySeq,
    setIncludePeriodExpense,
  ]);

  const projectBudgetByDept = useMemo(() => {
    const map = new Map<DepartmentKey, { budgetCny: number; spendCny: number }>();
    for (const p of dataset.projects) {
      const slot = map.get(p.departmentKey) ?? { budgetCny: 0, spendCny: 0 };
      slot.budgetCny = round2(slot.budgetCny + p.budgetCny);
      slot.spendCny = round2(slot.spendCny + p.actualSpendCny);
      map.set(p.departmentKey, slot);
    }
    return map;
  }, [dataset.projects]);

  const matchesOrgFilter = useCallback(
    (rec: {
      departmentKey: DepartmentKey;
      ownerL2DeptName?: string | null;
      l2DeptName?: string | null;
      orgUnitId?: string | null;
      orgNodeIds?: readonly string[];
    }) => {
      if (!hasActiveOrgCond || !orgCond) return true;
      const subName = (rec.ownerL2DeptName || rec.l2DeptName || '').trim();
      if (isOrgFilterOperator(orgCond.operator)) {
        const baseLabel = getDepartmentLabel(rec.departmentKey);
        const hasDistinctSub = Boolean(
          subName &&
            subName !== '未标注' &&
            subName.toLowerCase() !== baseLabel.toLowerCase() &&
            subName.toLowerCase() !== rec.departmentKey.toLowerCase(),
        );
        const token = hasDistinctSub ? `l2:${rec.departmentKey}:${subName}` : rec.departmentKey;
        return evaluateFilterCondition(rec, orgCond, () => token, filterEvalContext);
      }
      if (orgCond.field === 'subDept') {
        const normalized = subName || '未标注';
        const hit = orgCond.values.includes(normalized);
        return orgCond.operator === 'not' ? !hit : hit;
      }
      const tokens = [
        rec.departmentKey,
        rec.orgUnitId ?? '',
        ...(rec.orgNodeIds ?? []),
        subName || '未标注',
      ].filter(Boolean);
      return evaluateFilterCondition(rec, orgCond, () => tokens, filterEvalContext);
    },
    [filterEvalContext, getDepartmentLabel, hasActiveOrgCond, orgCond],
  );

  const hasDailySummary =
    dataset.meta.hasDailyCashflowSummarySlice === true ||
    (dataset.dailyCashflowSummary?.length ?? 0) > 0;
  const hasAnyL2Records = useMemo(
    () =>
      hasDailySummary
        ? (dataset.dailyCashflowSummary ?? []).some((r) => Boolean((r.l2DeptName || '').trim()))
        : dataset.records.some((r) => Boolean((r.ownerL2DeptName || r.l2DeptName || '').trim())),
    [dataset.dailyCashflowSummary, dataset.records, hasDailySummary],
  );

  const l2DeptRows = useMemo<L2DeptCostRow[]>(() => {
    if (!hasAnyL2Records && !hasActiveOrgCond) {
      return [];
    }
    const allowedSet = new Set(allowedDepts);
    const includeRdPeriodPool =
      includePeriodExpense &&
      (effectiveDept === 'all' || effectiveDept === 'rd_period_pool') &&
      role !== 'dept_head';
    const map = new Map<
      string,
      {
        departmentKey: DepartmentKey;
        subDeptName: string;
        laborCny: number;
        rdManhourCny: number;
        projectDirectCny: number;
        travelReimbCny: number;
        periodExpenseCny: number;
        collectionCny: number;
      }
    >();
    const accumulateRow = (row: {
      departmentKey: DepartmentKey;
      subDeptName: string;
      direction: 'inflow' | 'outflow' | 'in_transit';
      isPeriodExpense: boolean;
      categoryKey: SpendCategoryKey;
      amountCny: number;
    }) => {
      const k = `${row.departmentKey}::${row.subDeptName}`;
      const slot = map.get(k) ?? {
        departmentKey: row.departmentKey,
        subDeptName: row.subDeptName,
        laborCny: 0,
        rdManhourCny: 0,
        projectDirectCny: 0,
        travelReimbCny: 0,
        periodExpenseCny: 0,
        collectionCny: 0,
      };
      if (row.direction === 'inflow' && !row.isPeriodExpense) {
        slot.collectionCny = round2(slot.collectionCny + row.amountCny);
      } else if (row.direction === 'outflow') {
        if (row.isPeriodExpense) {
          slot.periodExpenseCny = round2(slot.periodExpenseCny + row.amountCny);
        } else {
          const group = classifyCategoryGroup(row.categoryKey);
          if (group === 'labor') slot.laborCny = round2(slot.laborCny + row.amountCny);
          else if (group === 'rd_manhour') slot.rdManhourCny = round2(slot.rdManhourCny + row.amountCny);
          else if (group === 'travel_reimb') slot.travelReimbCny = round2(slot.travelReimbCny + row.amountCny);
          else if (group === 'procurement_outsource' || group === 'tax_amort') {
            slot.projectDirectCny = round2(slot.projectDirectCny + row.amountCny);
          }
        }
      }
      map.set(k, slot);
    };

    if (hasDailySummary) {
      for (const row of dataset.dailyCashflowSummary ?? []) {
        const isRdPool = row.departmentKey === 'rd_period_pool';
        if (isRdPool) {
          if (!includeRdPeriodPool) continue;
        } else if (!allowedSet.has(row.departmentKey)) {
          continue;
        }
        if (activeStartDate && (!row.bizDate || row.bizDate < activeStartDate)) continue;
        if (activeEndDate && (!row.bizDate || row.bizDate > activeEndDate)) continue;
        if (!matchesOrgFilter(row)) continue;
        const subDeptName = (row.l2DeptName || '').trim() || '未标注';
        accumulateRow({
          departmentKey: row.departmentKey,
          subDeptName,
          direction: row.direction,
          isPeriodExpense: row.isPeriodExpense,
          categoryKey: row.categoryKey,
          amountCny: row.amountCny,
        });
      }
    } else {
      for (const rec of dataset.records) {
        const isRdPool = rec.departmentKey === 'rd_period_pool';
        if (isRdPool) {
          if (!includeRdPeriodPool) continue;
        } else if (!allowedSet.has(rec.departmentKey)) {
          continue;
        }
        if (activeStartDate && (!rec.date || rec.date < activeStartDate)) continue;
        if (activeEndDate && (!rec.date || rec.date > activeEndDate)) continue;
        if (!isRecordAllowedByDataSource(rec, effectivePermissions)) continue;
        if (!matchesOrgFilter(rec)) continue;
        const subDeptName = (rec.ownerL2DeptName || rec.l2DeptName || '').trim() || '未标注';
        accumulateRow({
          departmentKey: rec.departmentKey,
          subDeptName,
          direction: rec.direction,
          isPeriodExpense: rec.isPeriodExpense,
          categoryKey: rec.categoryKey,
          amountCny: rec.amountCny,
        });
      }
    }
    return Array.from(map.entries())
      .map(([id, slot]) => {
        const totalSpendCny = round2(
          slot.laborCny +
            slot.rdManhourCny +
            slot.projectDirectCny +
            slot.travelReimbCny +
            (includePeriodExpense ? slot.periodExpenseCny : 0),
        );
        return {
          id,
          departmentKey: slot.departmentKey,
          deptName: getDepartmentLabel(slot.departmentKey),
          subDeptName: slot.subDeptName,
          laborCny: slot.laborCny,
          rdManhourCny: slot.rdManhourCny,
          projectDirectCny: slot.projectDirectCny,
          travelReimbCny: slot.travelReimbCny,
          periodExpenseCny: slot.periodExpenseCny,
          totalSpendCny,
          collectionCny: slot.collectionCny,
          netCashflowCny: round2(slot.collectionCny - totalSpendCny),
        };
      })
      .sort((a, b) => b.totalSpendCny - a.totalSpendCny || b.collectionCny - a.collectionCny);
  }, [activeEndDate, activeStartDate, allowedDepts, dataset.dailyCashflowSummary, dataset.records, effectiveDept, effectivePermissions, getDepartmentLabel, hasActiveOrgCond, hasAnyL2Records, hasDailySummary, includePeriodExpense, matchesOrgFilter, role]);

  const deptRows = useMemo<DeptCost5Row[]>(() => {
    const allowedSet = new Set(allowedDepts);
    if (hasActiveOrgCond) {
      const byDept = new Map<DepartmentKey, DeptCost5Row>();
      for (const row of l2DeptRows) {
        const prev = byDept.get(row.departmentKey) ?? {
          departmentKey: row.departmentKey,
          deptName: row.deptName,
          laborCny: 0,
          rdManhourCny: 0,
          projectDirectCny: 0,
          travelReimbCny: 0,
          periodExpenseCny: 0,
          totalSpendCny: 0,
          collectionCny: 0,
          netCashflowCny: 0,
          utilizationPct: 0,
          projectBudgetCny: null,
          projectSpendCny: null,
        };
        prev.laborCny = round2(prev.laborCny + row.laborCny);
        prev.rdManhourCny = round2(prev.rdManhourCny + row.rdManhourCny);
        prev.projectDirectCny = round2(prev.projectDirectCny + row.projectDirectCny);
        prev.travelReimbCny = round2(prev.travelReimbCny + row.travelReimbCny);
        prev.periodExpenseCny = round2(prev.periodExpenseCny + row.periodExpenseCny);
        prev.totalSpendCny = round2(prev.totalSpendCny + row.totalSpendCny);
        prev.collectionCny = round2(prev.collectionCny + row.collectionCny);
        prev.netCashflowCny = round2(prev.collectionCny - prev.totalSpendCny);
        prev.utilizationPct =
          prev.collectionCny > 0 ? round2((prev.totalSpendCny / prev.collectionCny) * 100) : 0;
        byDept.set(row.departmentKey, prev);
      }
      return Array.from(byDept.values()).sort((a, b) => b.totalSpendCny - a.totalSpendCny);
    }
    return dataset.departments
      .filter((d) => allowedSet.has(d.departmentKey))
      .map((d) => {
        const b = extractBucketsForRange(
          d,
          dataset.records,
          activeStartDate,
          activeEndDate,
          referenceDate,
          includePeriodExpense,
          dataset.dailyCashflowSummary ?? [],
        );
        const pb = projectBudgetByDept.get(d.departmentKey);
        const utilizationPct =
          b.collectionCny > 0 ? round2((b.totalSpendCny / b.collectionCny) * 100) : 0;
        return {
          departmentKey: d.departmentKey,
          deptName: isZh ? d.nameZh : d.nameEn,
          ...b,
          utilizationPct,
          projectBudgetCny: pb && pb.budgetCny > 0 ? pb.budgetCny : null,
          projectSpendCny: pb && pb.budgetCny > 0 ? pb.spendCny : null,
        };
      })
      .sort((a, b) => b.totalSpendCny - a.totalSpendCny);
  }, [activeEndDate, activeStartDate, allowedDepts, dataset.dailyCashflowSummary, dataset.departments, dataset.records, hasActiveOrgCond, includePeriodExpense, isZh, l2DeptRows, projectBudgetByDept, referenceDate]);

  const totals = useMemo(() => {
    return deptRows.reduce(
      (acc, r) => ({
        totalSpendCny: round2(acc.totalSpendCny + r.totalSpendCny),
        laborCny: round2(acc.laborCny + r.laborCny),
        rdManhourCny: round2(acc.rdManhourCny + r.rdManhourCny),
        projectDirectCny: round2(acc.projectDirectCny + r.projectDirectCny),
        travelReimbCny: round2(acc.travelReimbCny + r.travelReimbCny),
        periodExpenseCny: round2(acc.periodExpenseCny + r.periodExpenseCny),
        collectionCny: round2(acc.collectionCny + r.collectionCny),
      }),
      {
        totalSpendCny: 0,
        laborCny: 0,
        rdManhourCny: 0,
        projectDirectCny: 0,
        travelReimbCny: 0,
        periodExpenseCny: 0,
        collectionCny: 0,
      },
    );
  }, [deptRows]);

  const deptBarData = useMemo<HorizontalBarDatum[]>(() => {
    const sorted = [...deptRows].sort((a, b) =>
      barMetric === 'spend' ? b.totalSpendCny - a.totalSpendCny : b.utilizationPct - a.utilizationPct,
    );
    return sorted.map((d) => {
      const canOpen = Boolean(d.departmentKey && d.departmentKey !== 'rd_period_pool');
      if (barMetric === 'spend') {
        return {
          key: d.departmentKey,
          label: d.deptName,
          value: d.totalSpendCny,
          formattedValue: formatCompactCurrency(d.totalSpendCny),
          meta: `${txt('支出/回款', 'Spend/Coll')} ${d.utilizationPct.toFixed(1)}%`,
          interactive: canOpen,
          dataEntityLink: canOpen ? 'department' : undefined,
        };
      }
      return {
        key: d.departmentKey,
        label: d.deptName,
        value: d.utilizationPct,
        formattedValue: `${d.utilizationPct.toFixed(1)}%`,
        meta: `${formatCompactCurrency(d.totalSpendCny)} / ${formatCompactCurrency(d.collectionCny)}`,
        tone: d.utilizationPct > 100 ? 'danger' : d.utilizationPct > 85 ? 'warning' : 'default',
        interactive: canOpen,
        dataEntityLink: canOpen ? 'department' : undefined,
      };
    });
  }, [barMetric, deptRows, formatCompactCurrency, isZh]);

  const costDonutData = useMemo<DonutChartDatum[]>(() => {
    const sums: Record<CostBucket5Key, number> = {
      labor: 0,
      rd_manhour: 0,
      project_direct: 0,
      travel_reimb: 0,
      period_expense: 0,
    };

    for (const r of deptRows) {
      sums.labor = round2(sums.labor + r.laborCny);
      sums.rd_manhour = round2(sums.rd_manhour + r.rdManhourCny);
      sums.project_direct = round2(sums.project_direct + r.projectDirectCny);
      sums.travel_reimb = round2(sums.travel_reimb + r.travelReimbCny);
      sums.period_expense = round2(sums.period_expense + r.periodExpenseCny);
    }

    return BUCKET_META.map((b) => ({
      key: b.key,
      label: isZh ? b.zh : b.en,
      value: sums[b.key],
      color: b.color,
    })).filter((item) => item.value > 0);
  }, [deptRows, isZh]);

  const visibleBucketSet = useMemo(() => {
    const hidden = new Set(hiddenBuckets);
    return new Set(BUCKET_META.map((b) => b.key).filter((k) => !hidden.has(k)));
  }, [hiddenBuckets]);

  const toggleBucket = (key: CostBucket5Key) => {
    setHiddenBuckets((prev) => {
      if (prev.includes(key)) return prev.filter((k) => k !== key);
      if (prev.length >= BUCKET_META.length - 1) return prev;
      return [...prev, key];
    });
  };

  const bucketValue = (row: DeptCost5Row, key: CostBucket5Key): number => {
    switch (key) {
      case 'labor':
        return row.laborCny;
      case 'rd_manhour':
        return row.rdManhourCny;
      case 'project_direct':
        return row.projectDirectCny;
      case 'travel_reimb':
        return row.travelReimbCny;
      case 'period_expense':
        return row.periodExpenseCny;
    }
  };

  const maxSingleBucketVal = useMemo(() => {
    let max = 1;
    for (const row of deptRows) {
      for (const b of BUCKET_META) {
        if (!visibleBucketSet.has(b.key)) continue;
        max = Math.max(max, bucketValue(row, b.key));
      }
    }
    return max;
  }, [deptRows, visibleBucketSet]);

  const horizonPeriodLabel =
    activeStartDate && activeEndDate
      ? activeStartDate === activeEndDate
        ? activeStartDate
        : `${activeStartDate} ~ ${activeEndDate}`
      : ytdRangeLabel;

  const budgetPeriods = useMemo<BudgetPeriod[]>(
    () => [
      {
        id: 'selected',
        label: horizonPeriodLabel,
        description: txt(`${horizonPeriodLabel} 回款基准与成本占用`, `${horizonPeriodLabel} collection benchmark vs spend`),
        phrase: horizonPeriodLabel,
      },
      {
        id: 'monthly',
        label: txt(`${currentMonthShort}当月`, `${currentMonthShort} Monthly`),
        description: txt(`${currentMonthLabel}回款基准与成本占用`, `${currentMonthLabel} collection benchmark vs spend`),
        phrase: txt(`${currentMonthShort}当月`, currentMonthLabel),
      },
    ],
    [currentMonthLabel, currentMonthShort, horizonPeriodLabel, isZh],
  );

  const budgetLabels = useMemo<BudgetVarianceLabels>(
    () => ({
      reportingPeriodLabel: txt('统计周期', 'Reporting period'),
      colDepartment: txt('部门 / 成本分项', 'Department'),
      colActual: txt('实际支出', 'Actual'),
      colBudget: txt('回款基准', 'Collection Plan'),
      colVariance: txt('收支差额', 'Variance'),
      totalLabel: txt('在管部门合计', 'Total BU Spend'),
      departmentsSuffix: txt('个核算部门', 'departments'),
      ofWord: txt('/', 'of'),
      legendActual: txt('实际支出', 'Actual'),
      legendBudget: txt('回款基准 (100%)', 'Collection Plan'),
      legendOver: txt('超支部分', 'Over plan'),
      legendBandSuffix: txt('% 合理区间', '% target band'),
      toneOver: txt('超支', 'over'),
      toneUnder: txt('节余', 'under'),
      tonePlan: txt('持平', 'on plan'),
      emptyMessage: txt('当前范围暂无部门预算数据', 'No department data in scope'),
    }),
    [isZh],
  );

  const budgetDepartmentsData = useMemo<BudgetDepartment[]>(() => {
    const allowedSet = new Set(allowedDepts);
    const LINE_WEIGHTS = [0.42, 0.28, 0.12, 0.13, 0.05] as const;

    const extractLinesForRange = (
      dept: DepartmentSummary,
      rangeStart: string,
      rangeEnd: string,
    ) => {
      const hasRange = Boolean(rangeStart && rangeEnd);
      const startMonth = hasRange ? rangeStart.slice(0, 7) : '';
      const endMonth = hasRange ? rangeEnd.slice(0, 7) : '';
      const months = hasRange
        ? dept.monthly.filter((m) => m.month >= startMonth && m.month <= endMonth)
        : dept.monthly;
      const dailySummaryRows = dataset.dailyCashflowSummary ?? [];
      const hasDeptSummary = dailySummaryRows.some(
        (r) => r.departmentKey === dept.departmentKey && (includePeriodExpense || !r.isPeriodExpense),
      );
      const hasDeptRecords = dataset.records.some(
        (r) => r.departmentKey === dept.departmentKey && (includePeriodExpense || !r.isPeriodExpense),
      );

      let labor = 0;
      let procOutsource = 0;
      let rdManhour = 0;
      let travelReimb = 0;
      let taxPeriod = 0;
      let collection = 0;

      for (const m of months) {
        const full =
          !hasRange ||
          isFullMonthInBounds(m.month, rangeStart, rangeEnd, referenceDate);
        if (full || (!hasDeptSummary && !hasDeptRecords)) {
          for (const [rawKey, rawVal] of Object.entries(m.byCategory)) {
            const val = Number(rawVal ?? 0);
            if (val === 0) continue;
            const group = classifyCategoryGroup(rawKey);
            if (group === 'labor') labor += val;
            else if (group === 'procurement_outsource') procOutsource += val;
            else if (group === 'rd_manhour') rdManhour += val;
            else if (group === 'travel_reimb') travelReimb += val;
            else if (group === 'tax_amort') taxPeriod += val;
          }
          taxPeriod += includePeriodExpense ? m.periodExpenseExcludedCny ?? 0 : 0;
          collection += m.collectionCny ?? 0;
        } else if (hasDeptSummary) {
          const monthEnd = getMonthEndIso(m.month);
          const boundStart = rangeStart > `${m.month}-01` ? rangeStart : `${m.month}-01`;
          const boundEnd = rangeEnd < monthEnd ? rangeEnd : monthEnd;
          for (const row of dailySummaryRows) {
            if (row.departmentKey !== dept.departmentKey) continue;
            if (!row.bizDate || row.bizDate < boundStart || row.bizDate > boundEnd) continue;
            if (row.direction === 'inflow' && !row.isPeriodExpense) {
              collection += row.amountCny;
            } else if (row.direction === 'outflow') {
              if (row.isPeriodExpense) {
                if (includePeriodExpense) taxPeriod += row.amountCny;
              } else {
                const group = classifyCategoryGroup(row.categoryKey);
                if (group === 'labor') labor += row.amountCny;
                else if (group === 'procurement_outsource') procOutsource += row.amountCny;
                else if (group === 'rd_manhour') rdManhour += row.amountCny;
                else if (group === 'travel_reimb') travelReimb += row.amountCny;
                else if (group === 'tax_amort') taxPeriod += row.amountCny;
              }
            }
          }
        } else {
          const monthEnd = getMonthEndIso(m.month);
          const boundStart = rangeStart > `${m.month}-01` ? rangeStart : `${m.month}-01`;
          const boundEnd = rangeEnd < monthEnd ? rangeEnd : monthEnd;
          for (const rec of dataset.records) {
            if (rec.departmentKey !== dept.departmentKey) continue;
            if (!rec.date || rec.date < boundStart || rec.date > boundEnd) continue;
            if (rec.direction === 'inflow' && !rec.isPeriodExpense) {
              collection += rec.amountCny;
            } else if (rec.direction === 'outflow') {
              if (rec.isPeriodExpense) {
                if (includePeriodExpense) taxPeriod += rec.amountCny;
              } else {
                const group = classifyCategoryGroup(rec.categoryKey);
                if (group === 'labor') labor += rec.amountCny;
                else if (group === 'procurement_outsource') procOutsource += rec.amountCny;
                else if (group === 'rd_manhour') rdManhour += rec.amountCny;
                else if (group === 'travel_reimb') travelReimb += rec.amountCny;
                else if (group === 'tax_amort') taxPeriod += rec.amountCny;
              }
            }
          }
        }
      }

      const actuals = [
        round2(labor),
        round2(procOutsource),
        round2(rdManhour),
        round2(travelReimb),
        round2(taxPeriod),
      ];
      const totalActual = round2(actuals.reduce((s, v) => s + v, 0));
      const planTotal = collection > 0 ? round2(collection) : totalActual;
      const budgets = LINE_WEIGHTS.map((w, idx) =>
        idx === LINE_WEIGHTS.length - 1
          ? round2(
              planTotal -
                LINE_WEIGHTS.slice(0, -1).reduce((s, lw) => s + round2(planTotal * lw), 0),
            )
          : round2(planTotal * w),
      );
      return { actuals, budgets };
    };

    const lineMeta = [
      { id: 'labor', name: txt('用工成本', 'Labor & Severance') },
      { id: 'procurement_outsource', name: txt('采购与外包', 'Procurement & Outsource') },
      { id: 'rd_manhour', name: txt('产研工时', 'R&D Manhour') },
      { id: 'travel_reimb', name: txt('差旅报销', 'Travel & Reimb') },
      { id: 'tax_period', name: txt('税费与期间', 'Tax & Period Exp.') },
    ];

    const monthStart = currentMonth ? `${currentMonth}-01` : '';
    const monthEnd = currentMonth ? getMonthEndIso(currentMonth) : '';

    return dataset.departments
      .filter((d) => allowedSet.has(d.departmentKey))
      .map((d) => {
        const selectedData = extractLinesForRange(d, activeStartDate, activeEndDate);
        const monthlyData = extractLinesForRange(d, monthStart, monthEnd);
        return {
          id: d.departmentKey,
          name: isZh ? d.nameZh : d.nameEn,
          owner: { name: isZh ? d.parentOrgZh : d.parentOrgEn },
          lines: lineMeta.map((lm, idx) => ({
            id: lm.id,
            name: lm.name,
            budget: {
              selected: selectedData.budgets[idx]!,
              monthly: monthlyData.budgets[idx]!,
            },
            actual: {
              selected: selectedData.actuals[idx]!,
              monthly: monthlyData.actuals[idx]!,
            },
          })),
        };
      });
  }, [activeEndDate, activeStartDate, allowedDepts, currentMonth, dataset.dailyCashflowSummary, dataset.departments, dataset.records, includePeriodExpense, isZh, referenceDate]);

  const deptCostCharts = useMemo(
    () =>
      getDepartmentCostCharts({
        departmentKey: effectiveDept,
        role,
        timeRange: 'ytd',
        startDate: activeStartDate || undefined,
        endDate: activeEndDate || undefined,
        includePeriodExpense,
        locale,
        dataset,
      }),
    [activeEndDate, activeStartDate, dataset, effectiveDept, includePeriodExpense, locale, role],
  );

  const monthlyDeptTrend = useMemo<{
    series: LineChartSeries[];
    data: LineChartDatum[];
  }>(() => {
    if (trendMode === 'department') {
      const series: LineChartSeries[] = deptCostCharts.monthlySpendTrendByDept.map((d, idx) => ({
        key: d.departmentKey,
        label: isZh ? d.nameZh : d.nameEn,
        color: SERIES_COLORS[idx % SERIES_COLORS.length]!,
        area: deptCostCharts.monthlySpendTrendByDept.length === 1,
      }));
      const basePoints = deptCostCharts.monthlySpendTrendByDept[0]?.points ?? [];
      const data: LineChartDatum[] = basePoints.map((pt, idx) => {
        const values: Record<string, number> = {};
        for (const dept of deptCostCharts.monthlySpendTrendByDept) {
          values[dept.departmentKey] = dept.points[idx]?.spendCny ?? 0;
        }
        return {
          key: pt.month,
          label: pt.month.length === 10 ? formatDate(pt.month) : formatMonth(pt.month),
          axisLabel: isZh ? pt.labelZh : pt.labelEn,
          values,
        };
      });
      return { series, data };
    }

    const monthlySeries = getMonthlySeries(
      effectiveDept,
      role,
      'ytd',
      dataset,
      activeStartDate && activeEndDate
        ? { startDate: activeStartDate, endDate: activeEndDate, includePeriodExpense }
        : undefined,
    );
    const series: LineChartSeries[] = [
      { key: 'labor', label: txt('用工成本', 'Labor'), color: 'var(--series-1)', area: true },
      { key: 'rd_manhour', label: txt('产研工时', 'R&D Manhour'), color: 'var(--series-2)', area: false },
      { key: 'project_direct', label: txt('项目采购外包', 'Project Direct'), color: 'var(--series-3)', area: false },
      { key: 'travel_reimb', label: txt('差旅报销', 'Travel & Reimb'), color: 'var(--series-4)', area: false },
      ...(includePeriodExpense
        ? [{ key: 'period_expense', label: txt('期间费用', 'Period Expense'), color: 'var(--tone-amber)', area: false }]
        : []),
    ];
    const data: LineChartDatum[] = monthlySeries.map((m) => {
      let labor = 0;
      let rdManhour = 0;
      let projectDirect = 0;
      let travelReimb = 0;
      for (const [rawKey, rawVal] of Object.entries(m.byCategory)) {
        const val = Number(rawVal ?? 0);
        if (val === 0) continue;
        const group = classifyCategoryGroup(rawKey);
        if (group === 'labor') labor += val;
        else if (group === 'rd_manhour') rdManhour += val;
        else if (group === 'travel_reimb') travelReimb += val;
        else if (group === 'procurement_outsource' || group === 'tax_amort') projectDirect += val;
      }
      return {
        key: m.month,
        label: m.month.length === 10 ? formatDate(m.month) : formatMonth(m.month),
        axisLabel: isZh ? m.labelZh : m.labelEn,
        values: {
          labor: round2(labor),
          rd_manhour: round2(rdManhour),
          project_direct: round2(projectDirect),
          travel_reimb: round2(travelReimb),
          ...(includePeriodExpense
            ? { period_expense: round2(m.periodExpenseExcludedCny ?? 0) }
            : {}),
        },
      };
    });
    return { series, data };
  }, [activeEndDate, activeStartDate, dataset, deptCostCharts, effectiveDept, formatDate, formatMonth, includePeriodExpense, isZh, role, trendMode]);

  const summaryColumns = useMemo<DataColumn<DeptCost5Row>[]>(
    () => [
      {
        key: 'deptName',
        label: txt('部门', 'Department'),
        sortable: true,
        render: (_v, row) => (
          <EntityRelationValue
            entityType="department"
            entityId={row.departmentKey}
            label={row.deptName}
            sourceContext="departments"
            className={styles.cellPrimary}
          />
        ),
      },
      {
        key: 'totalSpendCny',
        label: txt('BU 总支出', 'BU Total Spend'),
        sortable: true,
        numeric: true,
        render: (v) => formatCompactCurrency(Number(v)),
      },
      {
        key: 'laborCny',
        label: txt('用工成本', 'Labor'),
        sortable: true,
        numeric: true,
        render: (v) => formatCompactCurrency(Number(v)),
      },
      {
        key: 'rdManhourCny',
        label: txt('产研工时', 'R&D Manhour'),
        sortable: true,
        numeric: true,
        render: (v) => formatCompactCurrency(Number(v)),
      },
      {
        key: 'projectDirectCny',
        label: txt('项目采购外包', 'Project Direct'),
        sortable: true,
        numeric: true,
        render: (v) => formatCompactCurrency(Number(v)),
      },
      {
        key: 'travelReimbCny',
        label: txt('差旅报销', 'Travel & Reimb'),
        sortable: true,
        numeric: true,
        render: (v) => formatCompactCurrency(Number(v)),
      },
      {
        key: 'periodExpenseCny',
        label: txt('期间费用', 'Period Exp.'),
        sortable: true,
        numeric: true,
        render: (v) => formatCompactCurrency(Number(v)),
      },
      {
        key: 'collectionCny',
        label: txt('实际回款', 'Collection'),
        sortable: true,
        numeric: true,
        render: (v) => formatCompactCurrency(Number(v)),
      },
      {
        key: 'netCashflowCny',
        label: txt('净现金流', 'Net Cashflow'),
        sortable: true,
        numeric: true,
        render: (v) => {
          const num = Number(v);
          return (
            <span className={num >= 0 ? styles.cellPositive : styles.cellNegative}>
              {formatCompactCurrency(num, { signed: true })}
            </span>
          );
        },
      },
      {
        key: 'utilizationPct',
        label: txt('支出/回款比', 'Spend / Coll'),
        sortable: true,
        numeric: true,
        render: (v) => (
          <Badge tone={Number(v) > 100 ? 'warning' : 'success'} size="sm">
            {Number(v).toFixed(1)}%
          </Badge>
        ),
      },
    ],
    [formatCompactCurrency, isZh],
  );

  const l2SummaryColumns = useMemo<DataColumn<L2DeptCostRow>[]>(
    () => [
      {
        key: 'subDeptName',
        label: txt('组织', 'Organization'),
        sortable: true,
        render: (_v, row) => {
          const hasSub = Boolean(row.subDeptName && row.subDeptName !== '未标注');
          const unifiedLabel = hasSub ? `${row.deptName} / ${row.subDeptName}` : row.deptName;
          const canOpen =
            hasSub || (Boolean(row.departmentKey) && row.departmentKey !== 'rd_period_pool');
          const targetKey = hasSub
            ? makeL2DepartmentKey(row.subDeptName, row.departmentKey)
            : row.departmentKey;
          return (
            <EntityRelationValue
              entityType="department"
              entityId={canOpen ? targetKey : ''}
              label={unifiedLabel}
              sourceContext="departments"
              className={styles.cellPrimary}
            />
          );
        },
      },
      {
        key: 'totalSpendCny',
        label: txt('总支出', 'Total Spend'),
        sortable: true,
        numeric: true,
        render: (v) => formatCompactCurrency(Number(v)),
      },
      {
        key: 'laborCny',
        label: txt('用工成本', 'Labor'),
        sortable: true,
        numeric: true,
        render: (v) => formatCompactCurrency(Number(v)),
      },
      {
        key: 'rdManhourCny',
        label: txt('产研工时', 'R&D Manhour'),
        sortable: true,
        numeric: true,
        render: (v) => formatCompactCurrency(Number(v)),
      },
      {
        key: 'projectDirectCny',
        label: txt('项目采购外包', 'Project Direct'),
        sortable: true,
        numeric: true,
        render: (v) => formatCompactCurrency(Number(v)),
      },
      {
        key: 'travelReimbCny',
        label: txt('差旅报销', 'Travel & Reimb'),
        sortable: true,
        numeric: true,
        render: (v) => formatCompactCurrency(Number(v)),
      },
      {
        key: 'collectionCny',
        label: txt('实际回款', 'Collection'),
        sortable: true,
        numeric: true,
        render: (v) => formatCompactCurrency(Number(v)),
      },
      {
        key: 'netCashflowCny',
        label: txt('净现金流', 'Net Cashflow'),
        sortable: true,
        numeric: true,
        render: (v) => {
          const num = Number(v);
          return (
            <span className={num >= 0 ? styles.cellPositive : styles.cellNegative}>
              {formatCompactCurrency(num, { signed: true })}
            </span>
          );
        },
      },
    ],
    [formatCompactCurrency, isZh],
  );

  const laborPlusRd = round2(totals.laborCny + totals.rdManhourCny);
  const laborRdShare =
    totals.totalSpendCny > 0 ? ((laborPlusRd / totals.totalSpendCny) * 100).toFixed(1) : '0.0';
  const directShare =
    totals.totalSpendCny > 0
      ? ((totals.projectDirectCny / totals.totalSpendCny) * 100).toFixed(1)
      : '0.0';

  const deptBarAiConfig = useMemo<ChartAiConfig>(() => {
    const topSpendDept = deptRows[0];
    const highestUtil = [...deptRows].sort((a, b) => b.utilizationPct - a.utilizationPct)[0];
    const lowestUtil = [...deptRows].sort((a, b) => a.utilizationPct - b.utilizationPct)[0];
    return {
      chartTitle: txt('部门支出与预算/回款消化', 'Department Spend & Utilization'),
      answer: {
        segments: [
          {
            text: txt('当前支出体量最大部门为 ', 'Largest BU spend sits in '),
          },
          {
            text: topSpendDept
              ? `${topSpendDept.deptName} (${formatCompactCurrency(topSpendDept.totalSpendCny)})`
              : '—',
            driver: 'top-bu',
          },
          {
            text: txt('；支出/回款消耗比最高为 ', '; highest spend-to-collection pressure is '),
          },
          {
            text: highestUtil
              ? `${highestUtil.deptName} (${highestUtil.utilizationPct.toFixed(1)}%)`
              : '—',
            driver: 'hi-util',
          },
          {
            text: txt('，表现最稳健为 ', ' while healthiest efficiency is '),
          },
          {
            text: lowestUtil
              ? `${lowestUtil.deptName} (${lowestUtil.utilizationPct.toFixed(1)}%)`
              : '—',
            driver: 'lo-util',
          },
          { text: '。' },
        ],
        drivers: [
          {
            id: 'top-bu',
            label: topSpendDept ? `${topSpendDept.deptName}` : txt('最高支出部门', 'Top Spend BU'),
            value: topSpendDept?.totalSpendCny ?? 0,
            formatted: formatCompactCurrency(topSpendDept?.totalSpendCny ?? 0),
            tone: 'neutral',
          },
          {
            id: 'hi-util',
            label: highestUtil
              ? txt(`${highestUtil.deptName} 消耗比`, `${highestUtil.deptName} Ratio`)
              : txt('最高消耗比', 'Peak Ratio'),
            value: highestUtil?.utilizationPct ?? 0,
            formatted: `${(highestUtil?.utilizationPct ?? 0).toFixed(1)}%`,
            tone: (highestUtil?.utilizationPct ?? 0) > 100 ? 'bad' : 'neutral',
          },
          {
            id: 'lo-util',
            label: lowestUtil
              ? txt(`${lowestUtil.deptName} 消耗比`, `${lowestUtil.deptName} Ratio`)
              : txt('最低消耗比', 'Lowest Ratio'),
            value: lowestUtil?.utilizationPct ?? 0,
            formatted: `${(lowestUtil?.utilizationPct ?? 0).toFixed(1)}%`,
            tone: 'good',
          },
        ],
      },
      followUps: [
        {
          id: 'bu-net',
          label: txt('各部门回款消化净差额', 'Net collection vs spend gap'),
          answer: {
            segments: [
              {
                text: txt('合计 BU 支出 ', 'Scoped BU spend totals '),
              },
              {
                text: formatCompactCurrency(totals.totalSpendCny),
                driver: 'bu-spend',
              },
              {
                text: txt('，对应回款 ', ' vs collections of '),
              },
              {
                text: formatCompactCurrency(totals.collectionCny),
                driver: 'bu-coll',
              },
              { text: '。' },
            ],
            drivers: [
              {
                id: 'bu-spend',
                label: txt('BU 支出合计', 'Total BU Spend'),
                value: totals.totalSpendCny,
                formatted: formatCompactCurrency(totals.totalSpendCny),
                tone: 'bad',
              },
              {
                id: 'bu-coll',
                label: txt('实际回款', 'Collections'),
                value: totals.collectionCny,
                formatted: formatCompactCurrency(totals.collectionCny),
                tone: 'good',
              },
              {
                id: 'bu-net',
                label: txt('部门净现金流', 'BU Net Cashflow'),
                value: totals.collectionCny - totals.totalSpendCny,
                formatted: formatCompactCurrency(totals.collectionCny - totals.totalSpendCny, {
                  signed: true,
                }),
                tone: totals.collectionCny - totals.totalSpendCny >= 0 ? 'good' : 'bad',
              },
            ],
          },
        },
        {
          id: 'period-exp',
          label: txt('期间费用分摊口径提示', 'Period expense scope impact'),
          answer: {
            segments: [
              {
                text: txt('当前口径独立记录集团期间费用 ', 'Group period expense in this horizon is '),
              },
              {
                text: formatCompactCurrency(totals.periodExpenseCny),
                driver: 'pe',
              },
              {
                text: includePeriodExpense
                  ? txt('，当前已纳入各部门支出计价。', ' and is included in BU spend.')
                  : txt('，当前暂未计入部门直接支出。', ' and is currently excluded from BU occupancy.'),
              },
            ],
            drivers: [
              {
                id: 'pe',
                label: txt('集团期间费用', 'Period Expense'),
                value: totals.periodExpenseCny,
                formatted: formatCompactCurrency(totals.periodExpenseCny),
                tone: 'neutral',
              },
              {
                id: 'labor-rd',
                label: txt('用工+产研占比', 'Labor+R&D Share'),
                value: Number(laborRdShare),
                formatted: `${laborRdShare}%`,
                tone: 'neutral',
              },
              {
                id: 'dir',
                label: txt('采购外包占比', 'Direct Share'),
                value: Number(directShare),
                formatted: `${directShare}%`,
                tone: 'good',
              },
            ],
          },
        },
      ],
      askAiPrompt: txt(
        '对比各部门总支出与回款消化比例，指出预算或回款消耗最紧张的业务单元。',
        'Compare department spend vs. collection utilization and flag BUs under the tightest funding pressure.',
      ),
    };
  }, [
    deptRows,
    directShare,
    formatCompactCurrency,
    includePeriodExpense,
    isZh,
    laborRdShare,
    totals,
  ]);
  const deptBarAi = useChartAiInsight(deptBarAiConfig);

  const costDonutAiConfig = useMemo<ChartAiConfig>(() => {
    const sortedBuckets = [...costDonutData].sort((a, b) => b.value - a.value);
    const totalBucketVal = sortedBuckets.reduce((s, d) => s + d.value, 0);
    const b1 = sortedBuckets[0];
    const b2 = sortedBuckets[1];
    const b3 = sortedBuckets[2];
    const pct = (v: number) => (totalBucketVal > 0 ? ((v / totalBucketVal) * 100).toFixed(1) : '0.0');

    return {
      chartTitle: txt('成本结构分布（5 大分项）', 'Cost Structure (5 Categories)'),
      answer: {
        segments: [
          {
            text: txt('5 大分项总成本中，最大占比为 ', 'Across the 5 cost buckets, the top share is '),
          },
          {
            text: b1 ? `${b1.label} (${pct(b1.value)}%)` : '—',
            driver: 'b1',
          },
          {
            text: txt('，第二大为 ', ', followed by '),
          },
          {
            text: b2 ? `${b2.label} (${pct(b2.value)}%)` : '—',
            driver: 'b2',
          },
          {
            text: txt('，第三项为 ', ' and '),
          },
          {
            text: b3 ? `${b3.label} (${pct(b3.value)}%)` : '—',
            driver: 'b3',
          },
          { text: '。' },
        ],
        drivers: [
          {
            id: 'b1',
            label: b1?.label ?? txt('首位分项', 'Top Bucket'),
            value: b1?.value ?? 0,
            formatted: b1 ? `${formatCompactCurrency(b1.value)} (${pct(b1.value)}%)` : '—',
            tone: 'bad',
          },
          {
            id: 'b2',
            label: b2?.label ?? txt('次位分项', 'Second Bucket'),
            value: b2?.value ?? 0,
            formatted: b2 ? `${formatCompactCurrency(b2.value)} (${pct(b2.value)}%)` : '—',
            tone: 'neutral',
          },
          {
            id: 'b3',
            label: b3?.label ?? txt('第三分项', 'Third Bucket'),
            value: b3?.value ?? 0,
            formatted: b3 ? `${formatCompactCurrency(b3.value)} (${pct(b3.value)}%)` : '—',
            tone: 'good',
          },
        ],
      },
      followUps: [
        {
          id: 'fixed-vs-var',
          label: txt('人力刚性成本 vs 项目变动支出', 'Fixed labor vs. variable delivery'),
          answer: {
            segments: [
              {
                text: txt('用工+产研工时合占 BU 支出的 ', 'Labor + R&D Manhour together make up '),
              },
              {
                text: `${laborRdShare}% (${formatCompactCurrency(laborPlusRd)})`,
                driver: 'fix',
              },
              {
                text: txt('，项目采购外包占 ', ', while direct project procurement/outsourcing accounts for '),
              },
              {
                text: `${directShare}% (${formatCompactCurrency(totals.projectDirectCny)})`,
                driver: 'var',
              },
              { text: '。' },
            ],
            drivers: [
              {
                id: 'fix',
                label: txt('用工与产研工时', 'Labor & R&D'),
                value: laborPlusRd,
                formatted: `${formatCompactCurrency(laborPlusRd)} (${laborRdShare}%)`,
                tone: 'neutral',
              },
              {
                id: 'var',
                label: txt('项目采购外包', 'Project Direct'),
                value: totals.projectDirectCny,
                formatted: `${formatCompactCurrency(totals.projectDirectCny)} (${directShare}%)`,
                tone: 'good',
              },
              {
                id: 'trv',
                label: txt('差旅报销', 'Travel & Reimb'),
                value: totals.travelReimbCny,
                formatted: formatCompactCurrency(totals.travelReimbCny),
                tone: 'neutral',
              },
            ],
          },
        },
        {
          id: 'pe-note',
          label: txt('查看期间费用与整体分摊比例', 'Group period expense share'),
          answer: {
            segments: [
              {
                text: txt('五大项全口径金额为 ', 'Full 5-bucket volume totals '),
              },
              {
                text: formatCompactCurrency(totalBucketVal),
                driver: 'all5',
              },
              {
                text: txt('，其中期间费用录得 ', ', including period expenses of '),
              },
              {
                text: formatCompactCurrency(totals.periodExpenseCny),
                driver: 'pe',
              },
              { text: '。' },
            ],
            drivers: [
              {
                id: 'all5',
                label: txt('五大项全口径合计', '5-Bucket Gross'),
                value: totalBucketVal,
                formatted: formatCompactCurrency(totalBucketVal),
                tone: 'neutral',
              },
              {
                id: 'pe',
                label: txt('期间费用', 'Period Expense'),
                value: totals.periodExpenseCny,
                formatted: formatCompactCurrency(totals.periodExpenseCny),
                tone: 'bad',
              },
              {
                id: 'cnt',
                label: txt('活跃分项数', 'Active Buckets'),
                value: sortedBuckets.length,
                formatted: String(sortedBuckets.length),
                tone: 'good',
              },
            ],
          },
        },
      ],
      askAiPrompt: txt(
        '剖析五大成本分项的结构比例，解释刚性人力工时与交付采购成本的权衡关系。',
        'Explain the 5-bucket cost structure and the trade-off between fixed labor/R&D hours and variable procurement.',
      ),
    };
  }, [
    costDonutData,
    directShare,
    formatCompactCurrency,
    isZh,
    laborPlusRd,
    laborRdShare,
    totals.periodExpenseCny,
    totals.projectDirectCny,
    totals.travelReimbCny,
  ]);
  const costDonutAi = useChartAiInsight(costDonutAiConfig);

  const budgetVarianceAiConfig = useMemo<ChartAiConfig>(() => {
    const deptVariances = budgetDepartmentsData.map((d) => {
      const budget = d.lines.reduce(
        (s, l) => s + (l.budget.selected ?? l.budget.monthly ?? 0),
        0,
      );
      const actual = d.lines.reduce(
        (s, l) => s + (l.actual.selected ?? l.actual.monthly ?? 0),
        0,
      );
      return { name: d.name, budget, actual, variance: actual - budget };
    });
    const worstOver = [...deptVariances].sort((a, b) => b.variance - a.variance)[0];
    const bestUnder = [...deptVariances].sort((a, b) => a.variance - b.variance)[0];
    const sumActual = deptVariances.reduce((s, d) => s + d.actual, 0);
    const sumBudget = deptVariances.reduce((s, d) => s + d.budget, 0);

    return {
      chartTitle: txt('部门支出与回款额度偏离分析', 'Department Spend vs Collection Benchmark'),
      answer: {
        segments: [
          {
            text: txt('对照回款基准额度 ', 'Against collection benchmark '),
          },
          {
            text: formatCompactCurrency(sumBudget),
            driver: 'bench',
          },
          {
            text: txt('，实际支出 ', ', actual spend reached '),
          },
          {
            text: formatCompactCurrency(sumActual),
            driver: 'act',
          },
          {
            text: txt('；超支/偏离最高部门为 ', '; widest overrun belongs to '),
          },
          {
            text: worstOver
              ? `${worstOver.name} (${formatCompactCurrency(worstOver.variance, { signed: true })})`
              : '—',
            driver: 'worst',
          },
          { text: '。' },
        ],
        drivers: [
          {
            id: 'bench',
            label: txt('回款基准额度', 'Collection Benchmark'),
            value: sumBudget,
            formatted: formatCompactCurrency(sumBudget),
            tone: 'good',
          },
          {
            id: 'act',
            label: txt('实际成本支出', 'Actual Spend'),
            value: sumActual,
            formatted: formatCompactCurrency(sumActual),
            tone: sumActual > sumBudget ? 'bad' : 'neutral',
          },
          {
            id: 'worst',
            label: worstOver ? `${worstOver.name}` : txt('最大偏离', 'Largest Variance'),
            value: worstOver?.variance ?? 0,
            formatted: formatCompactCurrency(worstOver?.variance ?? 0, { signed: true }),
            tone: (worstOver?.variance ?? 0) > 0 ? 'bad' : 'good',
          },
        ],
      },
      followUps: [
        {
          id: 'best-bu',
          label: txt('额度结余表现最佳部门', 'Most favorable variance BU'),
          answer: {
            segments: [
              {
                text: txt('偏离最健康（结余最大）的部门为 ', 'Best variance discipline is seen in '),
              },
              {
                text: bestUnder
                  ? `${bestUnder.name} (${formatCompactCurrency(bestUnder.variance, { signed: true })})`
                  : '—',
                driver: 'best',
              },
              {
                text: txt('，而整体汇总偏离为 ', ' while scoped net variance is '),
              },
              {
                text: formatCompactCurrency(sumActual - sumBudget, { signed: true }),
                driver: 'tot-v',
              },
              { text: '。' },
            ],
            drivers: [
              {
                id: 'best',
                label: bestUnder?.name ?? txt('最佳部门', 'Best BU'),
                value: bestUnder?.variance ?? 0,
                formatted: formatCompactCurrency(bestUnder?.variance ?? 0, { signed: true }),
                tone: (bestUnder?.variance ?? 0) <= 0 ? 'good' : 'neutral',
              },
              {
                id: 'tot-v',
                label: txt('汇总偏离额', 'Net Variance'),
                value: sumActual - sumBudget,
                formatted: formatCompactCurrency(sumActual - sumBudget, { signed: true }),
                tone: sumActual - sumBudget <= 0 ? 'good' : 'bad',
              },
              {
                id: 'cnt',
                label: txt('分析部门数', 'Scoped BUs'),
                value: deptVariances.length,
                formatted: String(deptVariances.length),
                tone: 'neutral',
              },
            ],
          },
        },
        {
          id: 'period-cmp',
          label: txt('统计口径提示', 'Horizon comparison'),
          answer: {
            segments: [
              {
                text: txt('当前偏离面板处于 ', 'Currently inspecting '),
              },
              {
                text: horizonPeriodLabel,
                driver: 'per',
              },
              {
                text: txt(' 口径，展开上方各部门行可查看 4 大分项预算与实际差异。', ' scope; expand any department row to inspect line-item deltas.'),
              },
            ],
            drivers: [
              {
                id: 'per',
                label: txt('统计周期', 'Horizon'),
                value: Math.max(1, dataset.meta.availableMonths.length),
                formatted: horizonPeriodLabel,
                tone: 'neutral',
              },
              {
                id: 'act2',
                label: txt('实际合计', 'Total Actual'),
                value: sumActual,
                formatted: formatCompactCurrency(sumActual),
                tone: 'neutral',
              },
              {
                id: 'bgt2',
                label: txt('基准合计', 'Total Benchmark'),
                value: sumBudget,
                formatted: formatCompactCurrency(sumBudget),
                tone: 'good',
              },
            ],
          },
        },
      ],
      askAiPrompt: txt(
        '逐一核查各部门的回款基准与实际成本偏离，找出超支风险最大的细项科目。',
        'Inspect each BU variance vs. collection benchmark and pinpoint which line items drive overruns.',
      ),
    };
  }, [budgetDepartmentsData, formatCompactCurrency, horizonPeriodLabel, isZh]);
  const budgetVarianceAi = useChartAiInsight(budgetVarianceAiConfig);

  const matrixAiConfig = useMemo<ChartAiConfig>(() => {
    const activeCount = visibleBucketSet.size;
    const topDept = deptRows[0];
    const bucketSums = BUCKET_META.filter((b) => visibleBucketSet.has(b.key)).map((b) => ({
      label: isZh ? b.zh : b.en,
      total: deptRows.reduce((s, r) => s + bucketValue(r, b.key), 0),
    }));
    const sortedBucketSums = [...bucketSums].sort((a, b) => b.total - a.total);
    const topBucket = sortedBucketSums[0];
    const runnerUpBucket = sortedBucketSums[1];

    return {
      chartTitle: txt('部门 × 成本类别对比', 'Department × Cost Category Comparison'),
      answer: {
        segments: [
          {
            text: txt('在已选的 ', 'Across the '),
          },
          {
            text: txt(`${activeCount} 项成本类别`, `${activeCount} visible buckets`),
            driver: 'bk-cnt',
          },
          {
            text: txt('中，绝对体量最大科目为 ', ', the largest cost pool is '),
          },
          {
            text: topBucket ? `${topBucket.label} (${formatCompactCurrency(topBucket.total)})` : '—',
            driver: 'top-bk',
          },
          {
            text: txt('，支出重心部门为 ', ', concentrated in '),
          },
          {
            text: topDept ? `${topDept.deptName} (${formatCompactCurrency(topDept.totalSpendCny)})` : '—',
            driver: 'top-dp',
          },
          { text: '。' },
        ],
        drivers: [
          {
            id: 'top-bk',
            label: topBucket?.label ?? txt('首位类别', 'Top Category'),
            value: topBucket?.total ?? 0,
            formatted: formatCompactCurrency(topBucket?.total ?? 0),
            tone: 'bad',
          },
          {
            id: 'top-dp',
            label: topDept?.deptName ?? txt('首位部门', 'Top Dept'),
            value: topDept?.totalSpendCny ?? 0,
            formatted: formatCompactCurrency(topDept?.totalSpendCny ?? 0),
            tone: 'neutral',
          },
          {
            id: 'bk-cnt',
            label: txt('启用分项数', 'Visible Buckets'),
            value: activeCount,
            formatted: `${activeCount} / ${BUCKET_META.length}`,
            tone: 'good',
          },
        ],
      },
      followUps: [
        {
          id: 'mode-tip',
          label: txt('堆叠占比 vs 分组对比解读', 'Stacked vs. grouped view tip'),
          answer: {
            segments: [
              {
                text: txt('当前展示为 ', 'Currently in '),
              },
              {
                text: matrixMode === 'stacked' ? txt('堆叠占比模式', 'Stacked share mode') : txt('分组绝对值模式', 'Grouped comparison mode'),
                driver: 'mode',
              },
              {
                text: txt('，全作用域五项成本跨部门合计量为 ', '; total visible cross-dept spend is '),
              },
              {
                text: formatCompactCurrency(bucketSums.reduce((s, b) => s + b.total, 0)),
                driver: 'vis-sum',
              },
              { text: '。' },
            ],
            drivers: [
              {
                id: 'vis-sum',
                label: txt('矩阵可见总额', 'Visible Matrix Total'),
                value: bucketSums.reduce((s, b) => s + b.total, 0),
                formatted: formatCompactCurrency(bucketSums.reduce((s, b) => s + b.total, 0)),
                tone: 'neutral',
              },
              {
                id: 'mode',
                label: txt('视图模式', 'View Mode'),
                value: 1,
                formatted: matrixMode === 'stacked' ? txt('堆叠', 'Stacked') : txt('分组', 'Grouped'),
                tone: 'good',
              },
              {
                id: 'depts',
                label: txt('对比部门数', 'Departments'),
                value: deptRows.length,
                formatted: String(deptRows.length),
                tone: 'neutral',
              },
            ],
          },
        },
        {
          id: 'runner-up',
          label: txt('第二大成本矩阵分布', 'Second-largest cost pool'),
          answer: {
            segments: [
              {
                text: txt('矩阵第二大支出项为 ', 'The runner-up cost bucket is '),
              },
              {
                text: runnerUpBucket
                  ? `${runnerUpBucket.label} (${formatCompactCurrency(runnerUpBucket.total)})`
                  : '—',
                driver: 'run-bk',
              },
              { text: '。' },
            ],
            drivers: [
              {
                id: 'run-bk',
                label: runnerUpBucket?.label ?? txt('次位类别', 'Runner-Up'),
                value: runnerUpBucket?.total ?? 0,
                formatted: formatCompactCurrency(runnerUpBucket?.total ?? 0),
                tone: 'neutral',
              },
              {
                id: 'tot',
                label: txt('BU 支出合计', 'Total BU Spend'),
                value: totals.totalSpendCny,
                formatted: formatCompactCurrency(totals.totalSpendCny),
                tone: 'neutral',
              },
              {
                id: 'col',
                label: txt('实际回款', 'Collections'),
                value: totals.collectionCny,
                formatted: formatCompactCurrency(totals.collectionCny),
                tone: 'good',
              },
            ],
          },
        },
      ],
      askAiPrompt: txt(
        '分析部门与成本类别交叉矩阵，对比各业务部门对人力、产研工时和项目采购的依赖差异。',
        'Analyze the Department × Cost Category matrix and highlight differences in labor, R&D hours, and procurement intensity.',
      ),
    };
  }, [deptRows, formatCompactCurrency, isZh, matrixMode, totals.collectionCny, totals.totalSpendCny, visibleBucketSet]);
  const matrixAi = useChartAiInsight(matrixAiConfig);

  const deptTrendAiConfig = useMemo<ChartAiConfig>(() => {
    const sumPtValues = (vals: Record<string, number | undefined>): number =>
      Object.values(vals).reduce<number>((acc, v) => acc + Number(v ?? 0), 0);
    const dataPts = monthlyDeptTrend.data;
    const latest = dataPts[dataPts.length - 1];
    const peakPt = dataPts.length
      ? dataPts.reduce(
          (best, pt) => (sumPtValues(pt.values) > sumPtValues(best.values) ? pt : best),
          dataPts[0]!,
        )
      : null;
    const latestSum = latest ? sumPtValues(latest.values) : 0;
    const peakSum = peakPt ? sumPtValues(peakPt.values) : 0;
    const avgMonthlySum = dataPts.length
      ? dataPts.reduce<number>((s, pt) => s + sumPtValues(pt.values), 0) / dataPts.length
      : 0;
    const leadSeries = monthlyDeptTrend.series[0];
    const leadLatest = leadSeries && latest ? (latest.values[leadSeries.key] ?? 0) : 0;

    return {
      chartTitle: t.departmentsPage.monthlySpendTrendTitle,
      answer: {
        segments: [
          {
            text: txt(`${currentMonthShort}当月序列汇总支出为 `, `${currentMonthShort} series spend totaled `),
          },
          {
            text: formatCompactCurrency(latestSum),
            driver: 'latest-sum',
          },
          {
            text: txt('；年内高点出现在 ', '; annual peak landed in '),
          },
          {
            text: peakPt ? `${peakPt.axisLabel} (${formatCompactCurrency(peakSum)})` : '—',
            driver: 'peak-m',
          },
          {
            text: txt(`，首条主序列${currentMonthShort}值为 `, ', with lead series at '),
          },
          {
            text: leadSeries ? `${leadSeries.label} (${formatCompactCurrency(leadLatest)})` : '—',
            driver: 'lead-s',
          },
          { text: '。' },
        ],
        drivers: [
          {
            id: 'latest-sum',
            label: txt(`${currentMonthShort}汇总支出`, `${currentMonthShort} Total Spend`),
            value: latestSum,
            formatted: formatCompactCurrency(latestSum),
            tone: 'neutral',
          },
          {
            id: 'peak-m',
            label: txt(`峰值月 (${peakPt?.axisLabel ?? '—'})`, `Peak (${peakPt?.axisLabel ?? '—'})`),
            value: peakSum,
            formatted: formatCompactCurrency(peakSum),
            tone: 'bad',
          },
          {
            id: 'lead-s',
            label: leadSeries?.label ?? txt('首位序列', 'Lead Series'),
            value: leadLatest,
            formatted: formatCompactCurrency(leadLatest),
            tone: 'good',
          },
        ],
      },
      followUps: [
        {
          id: 'series-cnt',
          label: txt('查看序列均值与波动对比', 'Monthly average & series breakdown'),
          answer: {
            segments: [
              {
                text: txt('全周期共跟踪 ', 'Tracking '),
              },
              {
                text: txt(`${monthlyDeptTrend.series.length} 条曲线`, `${monthlyDeptTrend.series.length} series`),
                driver: 'scnt',
              },
              {
                text: txt('，单月均摊支出约 ', ', averaging '),
              },
              {
                text: formatCompactCurrency(avgMonthlySum),
                driver: 'mavg',
              },
              { text: txt('。', ' per month.') },
            ],
            drivers: [
              {
                id: 'mavg',
                label: txt('月均支出规模', 'Monthly Avg Spend'),
                value: avgMonthlySum,
                formatted: formatCompactCurrency(avgMonthlySum),
                tone: 'neutral',
              },
              {
                id: 'scnt',
                label: txt('趋势维度数', 'Active Series'),
                value: monthlyDeptTrend.series.length,
                formatted: String(monthlyDeptTrend.series.length),
                tone: 'good',
              },
              {
                id: 'latest2',
                label: txt(`${currentMonthShort}最新值`, `${currentMonthShort} Latest`),
                value: latestSum,
                formatted: formatCompactCurrency(latestSum),
                tone: 'neutral',
              },
            ],
          },
        },
        {
          id: 'mode-toggle',
          label: txt('按部门 vs 按成本类别视角', 'Department vs. category lens'),
          answer: {
            segments: [
              {
                text: txt('当前折线按 ', 'Lines are grouped '),
              },
              {
                text: trendMode === 'department' ? txt('部门维度', 'by department') : txt('成本类别维度', 'by cost category'),
                driver: 'tmode',
              },
              {
                text: txt(' 绘制，建议切换对比波峰是否为单一项目采购集中付款所致。', '; toggle lens to see whether spikes stem from one department or procurement batches.'),
              },
            ],
            drivers: [
              {
                id: 'tmode',
                label: txt('当前维度', 'Current Lens'),
                value: 1,
                formatted: trendMode === 'department' ? txt('按部门', 'By Dept') : txt('按类别', 'By Category'),
                tone: 'good',
              },
              {
                id: 'pk',
                label: txt('峰值月支出', 'Peak Month'),
                value: peakSum,
                formatted: formatCompactCurrency(peakSum),
                tone: 'bad',
              },
              {
                id: 'lt',
                label: txt(`${currentMonthShort}支出`, `${currentMonthShort} Spend`),
                value: latestSum,
                formatted: formatCompactCurrency(latestSum),
                tone: 'neutral',
              },
            ],
          },
        },
      ],
      askAiPrompt: txt(
        `分析 ${ytdRangeLabel} 各部门/各类别支出月度曲线的波峰成因，并评估后续收尾预算压力。`,
        `Explain the monthly spend peaks across departments and categories over ${ytdRangeLabel} and assess closing budget pressure.`,
      ),
    };
  }, [currentMonthShort, formatCompactCurrency, isZh, monthlyDeptTrend, t.departmentsPage.monthlySpendTrendTitle, trendMode, ytdRangeLabel]);
  const deptTrendAi = useChartAiInsight(deptTrendAiConfig);

  const costTreemapData = useMemo<TreemapNode>(() => {
    const allowedSet = new Set(allowedDepts);
    const scopedSummaries = dataset.departments.filter((d) => allowedSet.has(d.departmentKey));
    const hasSubDeptFilter = hasActiveOrgCond;

    const buildBucketNodes = (
      idPrefix: string,
      bucketKeys: Record<CostBucket5Key, Map<string, number>>,
      safeTotal: number,
    ): TreemapNode[] => {
      const leaf = (k: string, val: number): TreemapNode | null =>
        val > 100
          ? {
              id: `${idPrefix}-leaf-${k}`,
              label:
                k === 'period_expense'
                  ? txt('集团期间费用', 'Period Expense')
                  : getCategoryLabel(k as SpendCategoryKey),
              value: Math.round(val),
              color: Math.round((val / safeTotal) * 1000) / 10,
            }
          : null;

      const buckets: Array<{ id: CostBucket5Key; zh: string; en: string }> = [
        { id: 'labor', zh: '用工成本', en: 'Labor' },
        { id: 'rd_manhour', zh: '产研工时', en: 'R&D Manhour' },
        { id: 'project_direct', zh: '项目采购外包', en: 'Project Direct & Tax' },
        { id: 'travel_reimb', zh: '差旅报销', en: 'Travel & Reimb' },
        ...(includePeriodExpense
          ? [{ id: 'period_expense' as const, zh: '期间费用', en: 'Period Expense' }]
          : []),
      ];

      return buckets
        .map((b) => {
          const kids = Array.from(bucketKeys[b.id].entries())
            .map(([k, val]) => leaf(k, val))
            .filter((x): x is TreemapNode => x !== null);
          if (!kids.length) return null;
          if (kids.length === 1) {
            return { ...kids[0]!, label: isZh ? b.zh : b.en };
          }
          return {
            id: `${idPrefix}-bucket-${b.id}`,
            label: isZh ? b.zh : b.en,
            children: kids,
          };
        })
        .filter((x): x is TreemapNode => x !== null);
    };

    const children: TreemapNode[] = scopedSummaries
      .map((dept) => {
        const deptRowsForTreemap: Array<{
          date: string;
          subName: string;
          isPeriodExpense: boolean;
          categoryKey: SpendCategoryKey;
          amountCny: number;
        }> = hasDailySummary
          ? (dataset.dailyCashflowSummary ?? [])
              .filter(
                (r) =>
                  r.departmentKey === dept.departmentKey &&
                  r.direction === 'outflow' &&
                  (!activeStartDate || (r.bizDate && r.bizDate >= activeStartDate)) &&
                  (!activeEndDate || (r.bizDate && r.bizDate <= activeEndDate)) &&
                  (includePeriodExpense || !r.isPeriodExpense) &&
                  matchesOrgFilter(r),
              )
              .map((r) => ({
                date: r.bizDate,
                subName: (r.l2DeptName || '').trim(),
                isPeriodExpense: r.isPeriodExpense,
                categoryKey: r.categoryKey,
                amountCny: r.amountCny,
              }))
          : dataset.records
              .filter(
                (r) =>
                  r.departmentKey === dept.departmentKey &&
                  r.direction === 'outflow' &&
                  (!activeStartDate || (r.date && r.date >= activeStartDate)) &&
                  (!activeEndDate || (r.date && r.date <= activeEndDate)) &&
                  (includePeriodExpense || !r.isPeriodExpense) &&
                  matchesOrgFilter(r),
              )
              .map((r) => ({
                date: r.date,
                subName: (r.ownerL2DeptName || r.l2DeptName || '').trim(),
                isPeriodExpense: r.isPeriodExpense,
                categoryKey: r.categoryKey,
                amountCny: r.amountCny,
              }));
        const deptHasLabeledL2 = deptRowsForTreemap.some((r) => Boolean(r.subName));

        if (deptHasLabeledL2 || hasSubDeptFilter) {
          const l2Buckets = new Map<string, { buckets: Record<CostBucket5Key, Map<string, number>>; total: number }>();
          for (const r of deptRowsForTreemap) {
            const subName = r.subName || '未标注';
            const entry = l2Buckets.get(subName) ?? {
              buckets: {
                labor: new Map(),
                rd_manhour: new Map(),
                project_direct: new Map(),
                travel_reimb: new Map(),
                period_expense: new Map(),
              },
              total: 0,
            };
            if (r.isPeriodExpense) {
              entry.buckets.period_expense.set(
                'period_expense',
                (entry.buckets.period_expense.get('period_expense') ?? 0) + r.amountCny,
              );
              entry.total += r.amountCny;
            } else {
              const group = classifyCategoryGroup(r.categoryKey);
              if (group !== 'ignore') {
                const bucketId: CostBucket5Key =
                  group === 'labor'
                    ? 'labor'
                    : group === 'rd_manhour'
                      ? 'rd_manhour'
                      : group === 'travel_reimb'
                        ? 'travel_reimb'
                        : 'project_direct';
                entry.buckets[bucketId].set(
                  r.categoryKey,
                  (entry.buckets[bucketId].get(r.categoryKey) ?? 0) + r.amountCny,
                );
                entry.total += r.amountCny;
              }
            }
            l2Buckets.set(subName, entry);
          }

          const l2Nodes: TreemapNode[] = Array.from(l2Buckets.entries())
            .map(([subName, entry]) => ({
              id: `tm-${dept.departmentKey}-l2-${subName}`,
              label: subName === '未标注' ? txt('未标注', 'Unassigned') : subName,
              children: buildBucketNodes(`${dept.departmentKey}-${subName}`, entry.buckets, entry.total || 1),
            }))
            .filter((n) => (n.children?.length ?? 0) > 0);

          return {
            id: `tm-${dept.departmentKey}`,
            label: isZh ? dept.nameZh : dept.nameEn,
            children: l2Nodes,
          };
        }

        const hasRange = Boolean(activeStartDate && activeEndDate);
        const startMonth = hasRange ? activeStartDate.slice(0, 7) : '';
        const endMonth = hasRange ? activeEndDate.slice(0, 7) : '';
        const months = hasRange
          ? dept.monthly.filter((m) => m.month >= startMonth && m.month <= endMonth)
          : dept.monthly;

        const bucketKeys: Record<CostBucket5Key, Map<string, number>> = {
          labor: new Map(),
          rd_manhour: new Map(),
          project_direct: new Map(),
          travel_reimb: new Map(),
          period_expense: new Map(),
        };
        let deptTotal = 0;

        for (const m of months) {
          const full =
            !hasRange ||
            isFullMonthInBounds(m.month, activeStartDate, activeEndDate, referenceDate);
          if (full || (!hasDailySummary && dataset.records.length === 0)) {
            for (const [rawKey, rawVal] of Object.entries(m.byCategory)) {
              const val = Number(rawVal ?? 0);
              if (val <= 0) continue;
              const group = classifyCategoryGroup(rawKey);
              if (group === 'ignore') continue;
              const bucketId: CostBucket5Key =
                group === 'labor'
                  ? 'labor'
                  : group === 'rd_manhour'
                    ? 'rd_manhour'
                    : group === 'travel_reimb'
                      ? 'travel_reimb'
                      : 'project_direct';
              bucketKeys[bucketId].set(rawKey, (bucketKeys[bucketId].get(rawKey) ?? 0) + val);
              deptTotal += val;
            }
            const pe = m.periodExpenseExcludedCny ?? 0;
            if (pe > 0) {
              bucketKeys.period_expense.set(
                'period_expense',
                (bucketKeys.period_expense.get('period_expense') ?? 0) + pe,
              );
              if (includePeriodExpense) deptTotal += pe;
            }
          } else {
            const monthEnd = getMonthEndIso(m.month);
            const boundStart = activeStartDate > `${m.month}-01` ? activeStartDate : `${m.month}-01`;
            const boundEnd = activeEndDate < monthEnd ? activeEndDate : monthEnd;
            for (const r of deptRowsForTreemap) {
              if (!r.date || r.date < boundStart || r.date > boundEnd) continue;
              if (r.isPeriodExpense) {
                bucketKeys.period_expense.set(
                  'period_expense',
                  (bucketKeys.period_expense.get('period_expense') ?? 0) + r.amountCny,
                );
                if (includePeriodExpense) deptTotal += r.amountCny;
              } else {
                const group = classifyCategoryGroup(r.categoryKey);
                if (group === 'ignore') continue;
                const bucketId: CostBucket5Key =
                  group === 'labor'
                    ? 'labor'
                    : group === 'rd_manhour'
                      ? 'rd_manhour'
                      : group === 'travel_reimb'
                        ? 'travel_reimb'
                        : 'project_direct';
                bucketKeys[bucketId].set(
                  r.categoryKey,
                  (bucketKeys[bucketId].get(r.categoryKey) ?? 0) + r.amountCny,
                );
                deptTotal += r.amountCny;
              }
            }
          }
        }
        return {
          id: `tm-${dept.departmentKey}`,
          label: isZh ? dept.nameZh : dept.nameEn,
          children: buildBucketNodes(dept.departmentKey, bucketKeys, deptTotal || 1),
        };
      })
      .filter((n) => (n.children?.length ?? 0) > 0);

    return {
      id: 'tm-root',
      label: txt('全部部门成本结构', 'All Department Spend'),
      children,
    };
  }, [activeEndDate, activeStartDate, allowedDepts, dataset.dailyCashflowSummary, dataset.departments, dataset.records, getCategoryLabel, hasActiveOrgCond, hasDailySummary, includePeriodExpense, isZh, matchesOrgFilter, referenceDate]);

  const treemapAiConfig = useMemo<ChartAiConfig>(() => {
    const topNode = [...deptRows].sort((a, b) => b.totalSpendCny - a.totalSpendCny)[0];
    const drivers: ChartAiConfig['answer']['drivers'] = deptRows.slice(0, 3).map((d, i) => ({
      id: `tm-drv-${d.departmentKey}`,
      label: d.deptName,
      value: d.totalSpendCny,
      formatted: formatCompactCurrency(d.totalSpendCny),
      tone: i === 0 ? 'bad' : 'neutral',
    }));
    return {
      chartTitle: txt('部门成本层级矩形树图', 'Hierarchical Department Cost Treemap'),
      answer: {
        segments: [
          { text: txt('矩形树图按金额面积映射各部门与细项占用规模，其中 ', 'Tile area encodes spend volume; ') },
          { text: topNode?.deptName ?? txt('主力部门', 'Top BU'), driver: topNode ? `tm-drv-${topNode.departmentKey}` : undefined },
          { text: txt(' 占据最大体量；点击任意矩形块可逐级下钻至 10 余个细项科目。', ' holds the largest share. Click any block to drill down.') },
        ],
        drivers,
      },
      followUps: [],
      askAiPrompt: txt(
        '基于各部门细分科目成本树状占比，指出最值得压缩的非刚性支出子科目。',
        'Identify the highest-leverage discretionary spend subcategories across the BU cost hierarchy.',
      ),
    };
  }, [deptRows, formatCompactCurrency, isZh]);
  const treemapAi = useChartAiInsight(treemapAiConfig);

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
        fields={filterFields}
        conditions={filterConditions}
        onConditionsChange={handleConditionsChange}
        saveView={{
          isDirty: isViewDirty,
          onReset: handleResetView,
          onSave: (name) =>
            saveCustomView({
              route: 'departments',
              name,
              departmentScope,
              conditions: filterConditions,
              ...buildSavedViewDatePayload({ preset: activeDatePreset, range }),
            }),
          activeCustomViewName,
          existingCustomNames,
          builtInNames,
        }}
        right={<GlobalDateRangePicker pageDefault="ytd" />}
      />

      {isDatasetEmpty ? (
        <DashboardGrid>
          <GridPanel span={12} as="section" surface="card">
            <EmptyState title={t.app.lakeEmptyTitle} description={t.drilldown.noRecords} />
          </GridPanel>
        </DashboardGrid>
      ) : (
      <DashboardGrid>
        <GridPanel span={3} as="article" surface="card" className={styles.kpiPanel}>
          <p className={styles.kpiLabel}>{txt('部门支出占用合计', 'Total BU Spend')}</p>
          <div className={styles.kpiValue}>{formatCompactCurrency(totals.totalSpendCny)}</div>
          <div className={styles.kpiMeta}>
            {txt('实际回款', 'Collections')}: {formatCompactCurrency(totals.collectionCny)}
          </div>
        </GridPanel>

        <GridPanel span={3} as="article" surface="card" className={styles.kpiPanel}>
          <p className={styles.kpiLabel}>{txt('用工与产研工时', 'Labor & R&D Manhour')}</p>
          <div className={styles.kpiValue}>{formatCompactCurrency(laborPlusRd)}</div>
          <div className={styles.kpiMeta}>
            {txt('占 BU 支出', 'Share of BU Spend')}: {laborRdShare}%
          </div>
        </GridPanel>

        <GridPanel span={3} as="article" surface="card" className={styles.kpiPanel}>
          <p className={styles.kpiLabel}>{txt('项目采购外包与税费', 'Project Direct & Tax')}</p>
          <div className={styles.kpiValue}>{formatCompactCurrency(totals.projectDirectCny)}</div>
          <div className={styles.kpiMeta}>
            {txt('占 BU 支出', 'Share of BU Spend')}: {directShare}%
          </div>
        </GridPanel>

        <GridPanel span={3} as="article" surface="card" className={styles.kpiPanel}>
          <p className={styles.kpiLabel}>{txt('集团承担期间费用', 'Group Period Expense')}</p>
          <div className={styles.kpiValue}>{formatCompactCurrency(totals.periodExpenseCny)}</div>
          <div className={styles.kpiMeta}>
            {includePeriodExpense
              ? txt('已纳入部门支出统计', 'Included in BU spend')
              : txt('独立于部门支出占用之外', 'Excluded from BU occupancy')}
          </div>
        </GridPanel>

        <GridPanel span={7} as="section" surface="card" className={styles.cardPanel}>
          <div className={styles.cardHeader}>
            <h2 className={styles.cardTitle}>
              {txt('部门支出与预算/回款消化', 'Department Spend & Utilization')}
            </h2>
            <div className={styles.cardControls}>
              <SegmentedControl
                label={txt('对比指标', 'Comparison Metric')}
                value={barMetric}
                onValueChange={(v) => setBarMetric(v as DeptBarMetric)}
                options={[
                  { value: 'spend', label: txt('总支出', 'Total Spend') },
                  { value: 'utilization', label: txt('支出/回款%', 'Spend/Coll %') },
                ]}
              />
              <ChartAiTrigger {...deptBarAi.triggerProps} />
            </div>
          </div>

          <div className={styles.chartWrap}>
            <HorizontalBarChart
              data={deptBarData}
              label={
                barMetric === 'spend'
                  ? txt('部门支出对比', 'Department Spend Comparison')
                  : txt('部门支出占回款比例', 'Department Spend-to-Collection Ratio')
              }
              period={horizonPeriodLabel}
              averageLabel={txt('部门均值', 'BU Average')}
              valueLabel={
                barMetric === 'spend' ? txt('部门支出', 'BU Spend') : txt('支出/回款比', 'Spend / Coll')
              }
              categoryLabel={txt('部门', 'Department')}
              showAverage
              emptyLabel={t.drilldown.noRecords}
              formatValue={(v) =>
                barMetric === 'spend' ? formatCompactCurrency(v) : `${v.toFixed(1)}%`
              }
              onBarClick={(datum) => {
                if (datum.key && datum.key !== 'rd_period_pool') {
                  navigateViaEntityRelation(relationResolver, {
                    entityType: 'department',
                    entityId: datum.key,
                    sourceContext: 'departments',
                  });
                }
              }}
            />
          </div>
          <ChartAiDrawer
            {...deptBarAi.drawerProps}
            renderChart={() => (
              <div className={styles.chartWrap}>
                <HorizontalBarChart
                  data={deptBarData}
                  label={
                    barMetric === 'spend'
                      ? txt('部门支出对比', 'Department Spend Comparison')
                      : txt('部门支出占回款比例', 'Department Spend-to-Collection Ratio')
                  }
                  period={horizonPeriodLabel}
                  averageLabel={txt('部门均值', 'BU Average')}
                  valueLabel={
                    barMetric === 'spend' ? txt('部门支出', 'BU Spend') : txt('支出/回款比', 'Spend / Coll')
                  }
                  categoryLabel={txt('部门', 'Department')}
                  showAverage
                  emptyLabel={t.drilldown.noRecords}
                  formatValue={(v) =>
                    barMetric === 'spend' ? formatCompactCurrency(v) : `${v.toFixed(1)}%`
                  }
                />
              </div>
            )}
          />
        </GridPanel>

        <GridPanel span={5} as="section" surface="card" className={styles.cardPanel}>
          <div className={styles.cardHeader}>
            <h2 className={styles.cardTitle}>
              {txt('成本结构分布（5 大分项）', 'Cost Structure (5 Categories)')}
            </h2>
            <ChartAiTrigger {...costDonutAi.triggerProps} />
          </div>

          <div className={styles.donutChartWrap}>
            {costDonutData.length === 0 ? (
              <EmptyState title={t.drilldown.noRecords} />
            ) : (
              <DonutChart
                data={costDonutData}
                label={
                  effectiveDept === 'all'
                    ? txt('成本结构分布', 'Cost Structure')
                    : `${getDepartmentLabel(effectiveDept)} ${txt('成本结构', 'Cost Structure')}`
                }
                totalLabel={
                  includePeriodExpense
                    ? txt('总成本含期间', 'Total Incl. Period')
                    : txt('5 大分项合计', '5-Bucket Total')
                }
                size={168}
                thickness={22}
                maxSegments={6}
                legend={costDonutData.length > 1}
                legendAction="toggle"
                formatValue={(v) => formatCompactCurrency(v)}
              />
            )}
          </div>
          <ChartAiDrawer
            {...costDonutAi.drawerProps}
            renderChart={() =>
              costDonutData.length === 0 ? (
                <EmptyState title={t.drilldown.noRecords} />
              ) : (
                <div className={styles.chartWrap}>
                  <DonutChart
                    data={costDonutData}
                    label={
                      effectiveDept === 'all'
                        ? txt('成本结构分布', 'Cost Structure')
                        : `${getDepartmentLabel(effectiveDept)} ${txt('成本结构', 'Cost Structure')}`
                    }
                    totalLabel={
                      includePeriodExpense
                        ? txt('总成本含期间', 'Total Incl. Period')
                        : txt('5 大分项合计', '5-Bucket Total')
                    }
                    size={168}
                    thickness={22}
                    maxSegments={6}
                    legend={costDonutData.length > 1}
                    legendAction="toggle"
                    formatValue={(v) => formatCompactCurrency(v)}
                  />
                </div>
              )
            }
          />
        </GridPanel>

        <GridPanel span={12} as="div" surface="plain">
          <BudgetVariance
            key={`bv-${activeStartDate}-${activeEndDate}-${includePeriodExpense}`}
            departments={budgetDepartmentsData}
            periods={budgetPeriods}
            defaultPeriod="selected"
            defaultExpanded={budgetDepartmentsData[0]?.id ?? null}
            currency="¥"
            masked={privacyMask}
            formatValue={(v) => formatCompactCurrency(v)}
            labels={budgetLabels}
            title={txt('部门支出与回款额度偏离分析', 'Department Spend vs Collection Benchmark')}
            description=""
            headerExtra={<ChartAiTrigger {...budgetVarianceAi.triggerProps} />}
          />
          <ChartAiDrawer
            {...budgetVarianceAi.drawerProps}
            renderChart={() => (
              <BudgetVariance
                key={`bv-modal-${activeStartDate}-${activeEndDate}-${includePeriodExpense}`}
                departments={budgetDepartmentsData}
                periods={budgetPeriods}
                defaultPeriod="selected"
                defaultExpanded={budgetDepartmentsData[0]?.id ?? null}
                currency="¥"
                masked={privacyMask}
                formatValue={(v) => formatCompactCurrency(v)}
                labels={budgetLabels}
                title={txt('部门支出与回款额度偏离分析', 'Department Spend vs Collection Benchmark')}
                description=""
              />
            )}
          />
        </GridPanel>

        <GridPanel span={12} as="section" surface="card" className={styles.cardPanel}>
          <div className={styles.cardHeader}>
            <h2 className={styles.cardTitle}>
              {txt('部门成本结构分布', 'Department Cost Treemap')}
            </h2>
            <ChartAiTrigger {...treemapAi.triggerProps} />
          </div>
          <Treemap
            data={costTreemapData}
            label={txt('部门成本结构矩形树图', 'Department Cost Treemap')}
            formatValue={(v) => formatCompactCurrency(v)}
            colorLabel={txt('占本部门比重', 'Share of BU')}
            formatColor={(v) => `${v.toFixed(1)}%`}
            height={360}
          />
          <ChartAiDrawer
            {...treemapAi.drawerProps}
            renderChart={() => (
              <Treemap
                data={costTreemapData}
                label={txt('部门成本结构矩形树图', 'Department Cost Treemap')}
                formatValue={(v) => formatCompactCurrency(v)}
                colorLabel={txt('占本部门比重', 'Share of BU')}
                formatColor={(v) => `${v.toFixed(1)}%`}
                height={300}
              />
            )}
          />
        </GridPanel>

        <GridPanel span={12} as="section" surface="card" className={styles.cardPanel}>
          <div className={styles.cardHeader}>
            <h2 className={styles.cardTitle}>
              {txt('部门 × 成本类别对比', 'Department × Cost Category Comparison')}
            </h2>
            <div className={styles.cardControls}>
              <SegmentedControl
                label={txt('展示方式', 'Chart Layout')}
                value={matrixMode}
                onValueChange={(v) => setMatrixMode(v as MatrixViewMode)}
                options={[
                  { value: 'stacked', label: txt('堆叠占比', 'Stacked') },
                  { value: 'grouped', label: txt('分组对比', 'Grouped') },
                ]}
              />
              <ChartAiTrigger {...matrixAi.triggerProps} />
            </div>
          </div>

          <div className={styles.matrixLegend} role="group" aria-label={txt('成本类别图例', 'Cost categories')}>
            {BUCKET_META.map((b) => {
              const isOff = !visibleBucketSet.has(b.key);
              return (
                <button
                  key={b.key}
                  type="button"
                  className={styles.legendPill}
                  data-off={isOff || undefined}
                  aria-pressed={!isOff}
                  onClick={() => toggleBucket(b.key)}
                >
                  <span className={`${styles.legendDot} ${b.dotClass}`} aria-hidden="true" />
                  <span>{isZh ? b.zh : b.en}</span>
                </button>
              );
            })}
          </div>

          <ScrollArea axis="vertical" className={styles.cappedMatrixArea}>
            <div className={styles.matrixRows}>
              {deptRows.map((row) => {
                const visibleTotal = BUCKET_META.reduce(
                  (s, b) => (visibleBucketSet.has(b.key) ? s + bucketValue(row, b.key) : s),
                  0,
                );
                return (
                  <div key={row.departmentKey} className={styles.matrixDeptRow}>
                    <div className={styles.matrixDeptHead}>
                      <h3 className={styles.matrixDeptTitle}>
                        <EntityRelationValue
                          entityType="department"
                          entityId={row.departmentKey}
                          label={row.deptName}
                          sourceContext="departments"
                        />
                      </h3>
                      <span className={styles.matrixDeptTotal}>{formatCurrency(visibleTotal)}</span>
                    </div>

                    {matrixMode === 'stacked' ? (
                      <>
                        <div className={styles.stackedTrack} aria-hidden="true">
                          {BUCKET_META.map((b) => {
                            if (!visibleBucketSet.has(b.key)) return null;
                            const val = bucketValue(row, b.key);
                            if (val <= 0 || visibleTotal <= 0) return null;
                            const pct = (val / visibleTotal) * 100;
                            return (
                              <div
                                key={b.key}
                                className={styles.stackedSeg}
                                style={{ width: `${pct}%`, background: b.color }}
                                title={`${isZh ? b.zh : b.en}: ${formatCompactCurrency(val)} (${pct.toFixed(1)}%)`}
                              />
                            );
                          })}
                        </div>
                        <div className={styles.matrixMiniMetrics}>
                          {BUCKET_META.map((b) => {
                            if (!visibleBucketSet.has(b.key)) return null;
                            const val = bucketValue(row, b.key);
                            const pct = visibleTotal > 0 ? (val / visibleTotal) * 100 : 0;
                            return (
                              <span key={b.key} className={styles.matrixMiniItem}>
                                <span className={`${styles.legendDot} ${b.dotClass}`} aria-hidden="true" />
                                <span>
                                  {isZh ? b.zh : b.en} <Money value={val} compact /> ({pct.toFixed(0)}%)
                                </span>
                              </span>
                            );
                          })}
                        </div>
                      </>
                    ) : (
                      <div className={styles.groupedGrid}>
                        {BUCKET_META.map((b) => {
                          if (!visibleBucketSet.has(b.key)) return null;
                          const val = bucketValue(row, b.key);
                          const widthPct = maxSingleBucketVal > 0 ? (val / maxSingleBucketVal) * 100 : 0;
                          return (
                            <div key={b.key} className={styles.groupedRow}>
                              <span className={styles.groupedCatLabel}>{isZh ? b.zh : b.en}</span>
                              <div className={styles.groupedTrack} aria-hidden="true">
                                <div
                                  className={styles.groupedFill}
                                  style={{ width: `${Math.max(widthPct, val > 0 ? 1.5 : 0)}%`, background: b.color }}
                                />
                              </div>
                              <span className={styles.groupedVal}>{formatCompactCurrency(val)}</span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </ScrollArea>
          <ChartAiDrawer
            {...matrixAi.drawerProps}
            renderChart={() => (
              <div className={styles.matrixRows}>
                {deptRows.map((row) => {
                  const visibleTotal = BUCKET_META.reduce(
                    (s, b) => (visibleBucketSet.has(b.key) ? s + bucketValue(row, b.key) : s),
                    0,
                  );
                  return (
                    <div key={row.departmentKey} className={styles.matrixDeptRow}>
                      <div className={styles.matrixDeptHead}>
                        <h3 className={styles.matrixDeptTitle}>{row.deptName}</h3>
                        <span className={styles.matrixDeptTotal}>{formatCurrency(visibleTotal)}</span>
                      </div>
                      <div className={styles.stackedTrack} aria-hidden="true">
                        {BUCKET_META.map((b) => {
                          if (!visibleBucketSet.has(b.key)) return null;
                          const val = bucketValue(row, b.key);
                          if (val <= 0 || visibleTotal <= 0) return null;
                          const pct = (val / visibleTotal) * 100;
                          return (
                            <div
                              key={b.key}
                              className={styles.stackedSeg}
                              style={{ width: `${pct}%`, background: b.color }}
                              title={`${isZh ? b.zh : b.en}: ${formatCompactCurrency(val)} (${pct.toFixed(1)}%)`}
                            />
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          />
        </GridPanel>

        <GridPanel span={12} as="section" surface="card" className={styles.cardPanel}>
          <div className={styles.cardHeader}>
            <h2 className={styles.cardTitle}>
              {t.departmentsPage.monthlySpendTrendTitle}
            </h2>
            <div className={styles.cardControls}>
              <SegmentedControl
                label={txt('趋势维度', 'Trend Series')}
                value={trendMode}
                onValueChange={(v) => setTrendMode(v as TrendViewMode)}
                options={[
                  { value: 'department', label: txt('按部门', 'By Dept') },
                  { value: 'bucket', label: txt('按成本类别', 'By Category') },
                ]}
              />
              <ChartAiTrigger {...deptTrendAi.triggerProps} />
            </div>
          </div>

          <div className={styles.chartWrap}>
            <LineChart
              data={monthlyDeptTrend.data}
              series={monthlyDeptTrend.series}
              label={t.departmentsPage.monthlySpendTrendTitle}
              categoryLabel={txt('月份', 'Month')}
              height={236}
              curve="smooth"
              legend={monthlyDeptTrend.series.length > 1}
              formatTick={(v) => formatCompactCurrency(v)}
              formatValue={(v) => formatCompactCurrency(v)}
            />
          </div>
          <ChartAiDrawer
            {...deptTrendAi.drawerProps}
            renderChart={() => (
              <div className={styles.chartWrap}>
                <LineChart
                  data={monthlyDeptTrend.data}
                  series={monthlyDeptTrend.series}
                  label={t.departmentsPage.monthlySpendTrendTitle}
                  categoryLabel={txt('月份', 'Month')}
                  height={236}
                  curve="smooth"
                  legend={monthlyDeptTrend.series.length > 1}
                  formatTick={(v) => formatCompactCurrency(v)}
                  formatValue={(v) => formatCompactCurrency(v)}
                />
              </div>
            )}
          />
        </GridPanel>

        <GridPanel span={12} as="section" surface="plain" className={styles.tableSection}>
          <div className={styles.cardHeader}>
            <h2 className={styles.cardTitle}>
              {tableLevel === 'l2'
                ? txt('二级部门成本汇总明细表', 'Sub-Department Cost Summary')
                : txt('部门成本汇总明细表', 'Department Cost Summary')}
            </h2>
            {l2DeptRows.length > 0 && (
              <div className={styles.cardControls}>
                <SegmentedControl
                  label={txt('汇总层级', 'Summary Level')}
                  value={tableLevel}
                  onValueChange={(v) => setTableLevel(v as DeptTableLevel)}
                  options={[
                    { value: 'l1', label: txt('成本中心', 'Cost Centers') },
                    { value: 'l2', label: txt('二级部门', 'Sub-Depts') },
                  ]}
                />
              </div>
            )}
          </div>

          <div className={styles.tableScroll}>
            {tableLevel === 'l2' && l2DeptRows.length > 0 ? (
              <SortableDataTable
                key={`l2-dept-summary-${activeStartDate}-${activeEndDate}`}
                rows={l2DeptRows}
                columns={l2SummaryColumns}
                rowKey="id"
                caption={txt('二级部门成本汇总明细表', 'Sub-Department Cost Summary')}
                emptyMessage={t.drilldown.noRecords}
                defaultSort={{ key: 'totalSpendCny', direction: 'desc' }}
                itemName={{ one: txt('个二级部门', 'sub-department'), other: txt('个二级部门', 'sub-departments') }}
                onRowClick={
                  canOpenRowDrilldown
                    ? (row) =>
                        openDrilldown({
                          titleZh: `${horizonPeriodLabel} · ${row.deptName} · ${row.subDeptName}`,
                          titleEn: `${horizonPeriodLabel} · ${row.deptName} · ${row.subDeptName === '未标注' ? 'Unassigned' : row.subDeptName}`,
                          filters: {
                            ...(activeStartDate && activeEndDate
                              ? activeStartDate === activeEndDate
                                ? { date: activeStartDate }
                                : { startDate: activeStartDate, endDate: activeEndDate }
                              : null),
                            departmentKey: row.departmentKey,
                            subDept: row.subDeptName,
                            includePeriodExpense,
                          },
                        })
                    : undefined
                }
              />
            ) : (
              <SortableDataTable
                key={`dept-summary-${activeStartDate}-${activeEndDate}`}
                rows={deptRows}
                columns={summaryColumns}
                rowKey="departmentKey"
                caption={txt('部门成本汇总明细表', 'Department Cost Summary')}
                emptyMessage={t.drilldown.noRecords}
                defaultSort={{ key: 'totalSpendCny', direction: 'desc' }}
                itemName={{ one: txt('个部门', 'department'), other: txt('个部门', 'departments') }}
                onRowClick={
                  canOpenRowDrilldown
                    ? (row) =>
                        openDrilldown({
                          titleZh: `${horizonPeriodLabel} · ${row.deptName}`,
                          titleEn: `${horizonPeriodLabel} · ${row.deptName}`,
                          filters: {
                            ...(activeStartDate && activeEndDate
                              ? activeStartDate === activeEndDate
                                ? { date: activeStartDate }
                                : { startDate: activeStartDate, endDate: activeEndDate }
                              : { date: latestBusinessDay || undefined }),
                            departmentKey: row.departmentKey,
                            includePeriodExpense,
                          },
                        })
                    : undefined
                }
              />
            )}
          </div>
        </GridPanel>
      </DashboardGrid>
      )}
    </div>
  );
}

export default DepartmentsPage;
