import {
  Fragment,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { ArrowDown, ArrowUp, FolderKanban, ReceiptText } from 'lucide-react';
import { useNovaPulseAnalytics } from '../analytics/novapulse-analytics-context.tsx';
import {
  decodeFilterConditionsParam,
  encodeFilterConditionsParam,
  pruneFilterConditionsByPermissions,
  useWorkbench,
  type ProjectDetailTab,
} from '../context/workbench-context.tsx';
import { useI18n } from '../i18n/context.tsx';
import {
  isBudgetReviewAllowedByDataSource,
  isL2SubDeptAllowed,
  isRecordAllowedByDataSource,
} from '../lib/permissions-scope.ts';
import { formatTaxonomyEnumLabel } from '../../contracts/domain-taxonomy.ts';
import {
  filterRecords,
  getProjectDetail,
  makeSubOrgDepartmentKey,
} from '../data/selectors.ts';
import type {
  CashflowDirection,
  CashflowRecord,
  DepartmentKey,
  SpendCategoryKey,
} from '../data/types.ts';
import { ActivityFeed, type Activity } from '@local-bi/ui-kit/arc/blocks';
import { Button } from '@local-bi/ui-kit/arc/button/button.tsx';
import { EmptyState } from '@local-bi/ui-kit/arc/empty-state/empty-state.tsx';
import { EntityRelationValue } from '@local-bi/ui-kit/arc/entity-relation';
import { ScrollArea } from '@local-bi/ui-kit/arc/scroll-area';
import SegmentedControl, { type Segment } from '@local-bi/ui-kit/arc/segmented-control/segmented-control.tsx';
import {
  SortableDataTable,
  type DataColumn,
} from '@local-bi/ui-kit/arc/sortable-data-table/sortable-data-table.tsx';
import { SplitBar, type SplitSegment } from '@local-bi/ui-kit/arc/split-bar/split-bar.tsx';
import {
  ContractField,
  PersonField,
  ProjectField,
} from '../components/workbench/SensitiveValue.tsx';
import {
  ChartAiDrawer,
  ChartAiTrigger,
  useChartAiInsight,
  type ChartAiConfig,
  type ChartAiDriver,
  type ChartAiSegment,
} from '../components/workbench/ChartAiInsight.tsx';
import { evaluateFilterConditions } from '@local-bi/ui-kit/filters';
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
import styles from './ProjectDetailPage.module.css';

const SUPPORTED_LEDGER_FILTER_FIELDS = new Set(['category', 'direction', 'month', 'owner']);

type LedgerDirFilter = 'all' | CashflowDirection;
type LedgerGroupBy = 'none' | 'category' | 'direction' | 'month';
type LedgerSortKey = 'date' | 'amount' | 'subCategory';
type LedgerColId =
  | 'docNo'
  | 'date'
  | 'direction'
  | 'subCategory'
  | 'owner'
  | 'amount'
  | 'notes';

type ActivityKindFilter = 'all' | 'receipt' | 'spend' | 'milestone' | 'budget';
type ActivityTone = 'positive' | 'rose' | 'amber' | 'sky' | 'violet' | 'neutral';

interface ProjectActivityItem {
  id: string;
  date: string;
  kind: Exclude<ActivityKindFilter, 'all'>;
  tone: ActivityTone;
  title: string;
  meta: string;
  tag: string;
  amountText?: string;
  actorName?: string;
  actorUserId?: string | null;
}

type BudgetReviewTableRow = {
  id: string;
  contractNo: string;
  projectName: string;
  departmentKey: DepartmentKey;
  departmentName: string;
  orgPath?: string | null;
  status: string;
  approvedBudgetCny: number;
  reviewedDate: string;
  reviewer: string;
  reviewerId?: string | null;
};

const DEFAULT_LEDGER_COLS: LedgerColId[] = [
  'docNo',
  'date',
  'direction',
  'subCategory',
  'owner',
  'amount',
  'notes',
];

const DEFAULT_LEDGER_VISIBLE: Record<LedgerColId, boolean> = {
  docNo: true,
  date: true,
  direction: true,
  subCategory: true,
  owner: true,
  amount: true,
  notes: true,
};

const LEDGER_COL_WIDTHS_KEY = 'novapulse_bi:ledger-col-widths-v2';

const DEFAULT_LEDGER_COL_WIDTHS: Record<LedgerColId, number> = {
  docNo: 132,
  date: 108,
  direction: 96,
  subCategory: 168,
  owner: 120,
  amount: 128,
  notes: 196,
};

function loadLedgerColWidths(): Record<LedgerColId, number> {
  if (typeof window === 'undefined') return { ...DEFAULT_LEDGER_COL_WIDTHS };
  try {
    const raw = window.localStorage.getItem(LEDGER_COL_WIDTHS_KEY);
    if (!raw) return { ...DEFAULT_LEDGER_COL_WIDTHS };
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const next = { ...DEFAULT_LEDGER_COL_WIDTHS };
    for (const key of DEFAULT_LEDGER_COLS) {
      const val = parsed[key];
      if (typeof val === 'number' && Number.isFinite(val) && val >= 84 && val <= 640) {
        next[key] = Math.round(val);
      }
    }
    return next;
  } catch {
    return { ...DEFAULT_LEDGER_COL_WIDTHS };
  }
}

function saveLedgerColWidths(widths: Record<LedgerColId, number>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LEDGER_COL_WIDTHS_KEY, JSON.stringify(widths));
  } catch {}
}

export function ProjectDetailPage() {
  const wb = useWorkbench();
  const {
    selectedProjectContract,
    projectDetailTab,
    setProjectDetailTab,
    closeProjectDetail,
    role,
    dataset,
    getDepartmentLabel,
    resolveDirectoryUser,
    effectivePermissions,
    locationSearch,
    setRouteQueryParams,
  } = wb;
  const analytics = useNovaPulseAnalytics();
  const colResizeCleanupRef = useRef<(() => void) | null>(null);
  useEffect(
    () => () => {
      colResizeCleanupRef.current?.();
      colResizeCleanupRef.current = null;
    },
    [],
  );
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
    maskTooltip,
    formatCurrency,
    formatCompactCurrency,
    formatDate,
    getCategoryLabel,
  } = useI18n();
  const isZh = locale === 'zh';

  const parseProjectDetailQuery = (search: string) => {
    const params = new URLSearchParams(search);
    const rawDir = params.get('dir')?.trim();
    const dir: LedgerDirFilter =
      rawDir === 'inflow' || rawDir === 'outflow' || rawDir === 'in_transit' ? rawDir : 'all';
    const q = params.get('q') ?? '';
    const rawGroup = params.get('group')?.trim();
    const group: LedgerGroupBy =
      rawGroup === 'category' || rawGroup === 'direction' || rawGroup === 'month'
        ? rawGroup
        : 'none';
    const rawSort = params.get('sort')?.trim();
    const sortKey: LedgerSortKey =
      rawSort === 'amount' || rawSort === 'subCategory' ? rawSort : 'date';
    const sortDir: 1 | -1 = params.get('sortDir') === '1' ? 1 : -1;
    const rawAct = params.get('actKind')?.trim();
    const actKind: ActivityKindFilter =
      rawAct === 'receipt' || rawAct === 'spend' || rawAct === 'milestone' || rawAct === 'budget'
        ? rawAct
        : 'all';
    const rawConds = decodeFilterConditionsParam(params.get('filters'));
    const prunedConds = wb.effectivePermissionsReady
      ? pruneFilterConditionsByPermissions(rawConds, {
          route: 'project-detail',
          effectivePermissions,
          allowedL1Keys: [],
          supportedFields: SUPPORTED_LEDGER_FILTER_FIELDS,
          visiblePersonKeys: wb.visibleEntityFilterSets?.visiblePersonKeys,
          visibleProjectContracts: wb.visibleEntityFilterSets?.visibleProjectContracts,
          visibleProjectNames: wb.visibleEntityFilterSets?.visibleProjectNames,
          visibleClientKeys: wb.visibleEntityFilterSets?.visibleClientKeys,
          visibleDepartmentKeys: wb.visibleEntityFilterSets?.visibleDepartmentKeys,
          allowPeriodExpenseDetail,
        }).conditions
      : rawConds;
    return { dir, q, group, sort: { key: sortKey, dir: sortDir }, actKind, conditions: prunedConds };
  };

  const buildProjectDetailQuerySig = (state: {
    dir: LedgerDirFilter;
    q: string;
    group: LedgerGroupBy;
    sort: { key: LedgerSortKey; dir: 1 | -1 };
    actKind: ActivityKindFilter;
    conditions: ActiveFilterCondition[];
  }) => {
    const filtersStr = encodeFilterConditionsParam(state.conditions) ?? '';
    return JSON.stringify([
      state.dir === 'all' ? '' : state.dir,
      state.q,
      state.group === 'none' ? '' : state.group,
      state.sort.key === 'date' ? '' : state.sort.key,
      state.sort.dir === -1 ? '' : String(state.sort.dir),
      state.actKind === 'all' ? '' : state.actKind,
      filtersStr,
    ]);
  };

  const initialUrlState = parseProjectDetailQuery(locationSearch);
  const [ledgerDir, setLedgerDir] = useState<LedgerDirFilter>(initialUrlState.dir);
  const [ledgerSearch, setLedgerSearch] = useState(initialUrlState.q);
  const [ledgerConditions, setLedgerConditions] = useState<ActiveFilterCondition[]>(
    initialUrlState.conditions,
  );
  const [ledgerGroupBy, setLedgerGroupBy] = useState<LedgerGroupBy>(initialUrlState.group);
  const [ledgerSort, setLedgerSort] = useState<{ key: LedgerSortKey; dir: 1 | -1 }>(
    initialUrlState.sort,
  );
  const [ledgerColOrder, setLedgerColOrder] = useState<LedgerColId[]>(DEFAULT_LEDGER_COLS);
  const [ledgerVisibleCols, setLedgerVisibleCols] = useState<Record<LedgerColId, boolean>>(
    DEFAULT_LEDGER_VISIBLE,
  );
  const [ledgerColWidths, setLedgerColWidths] = useState<Record<LedgerColId, number>>(() =>
    loadLedgerColWidths(),
  );
  const [ledgerDensity, setLedgerDensity] = useState<TableDensity>('standard');
  const [ledgerGridlines, setLedgerGridlines] = useState(false);
  const [activityFilter, setActivityFilter] = useState<ActivityKindFilter>(initialUrlState.actKind);

  const lastUrlSigRef = useRef<string>(buildProjectDetailQuerySig(initialUrlState));

  useEffect(() => {
    const parsed = parseProjectDetailQuery(locationSearch);
    const sig = buildProjectDetailQuerySig(parsed);
    if (sig === lastUrlSigRef.current) return;
    lastUrlSigRef.current = sig;
    setLedgerDir(parsed.dir);
    setLedgerSearch(parsed.q);
    setLedgerConditions(parsed.conditions);
    setLedgerGroupBy(parsed.group);
    setLedgerSort(parsed.sort);
    setActivityFilter(parsed.actKind);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locationSearch, effectivePermissions]);

  useEffect(() => {
    const currentState = {
      dir: ledgerDir,
      q: ledgerSearch,
      group: ledgerGroupBy,
      sort: ledgerSort,
      actKind: activityFilter,
      conditions: ledgerConditions,
    };
    const sig = buildProjectDetailQuerySig(currentState);
    if (sig === lastUrlSigRef.current) return;
    lastUrlSigRef.current = sig;
    setRouteQueryParams(
      {
        dir: ledgerDir === 'all' ? null : ledgerDir,
        q: ledgerSearch.trim() ? ledgerSearch : null,
        group: ledgerGroupBy === 'none' ? null : ledgerGroupBy,
        sort: ledgerSort.key === 'date' ? null : ledgerSort.key,
        sortDir: ledgerSort.dir === -1 ? null : String(ledgerSort.dir),
        actKind: activityFilter === 'all' ? null : activityFilter,
        filters: encodeFilterConditionsParam(ledgerConditions),
      },
      { route: 'project-detail' },
    );
  }, [
    activityFilter,
    ledgerConditions,
    ledgerDir,
    ledgerGroupBy,
    ledgerSearch,
    ledgerSort,
    setRouteQueryParams,
  ]);

  const referenceDate = useMemo(
    () =>
      dataset.meta.latestBusinessDay ||
      dataset.meta.snapshotDate ||
      dataset.meta.availableDates[dataset.meta.availableDates.length - 1] ||
      '',
    [dataset.meta.availableDates, dataset.meta.latestBusinessDay, dataset.meta.snapshotDate],
  );

  const detail = useMemo(() => {
    if (!selectedProjectContract) return null;
    return getProjectDetail(selectedProjectContract, { role, dataset });
  }, [dataset, role, selectedProjectContract]);

  const isAuthzPending = wb.isAuthenticated && !effectiveAuthzReady;
  const isLedgerDenied =
    isAuthzPending || (effectiveAuthzReady && (detailScope === 'denied' || !canDrilldown));
  const ledgerAllowedSet = useMemo(
    () => new Set(allowedDetailDeptKeys),
    [allowedDetailDeptKeys],
  );

  const fullLedgerRecords = useMemo<CashflowRecord[]>(() => {
    if (!detail || isLedgerDenied) return [];
    return filterRecords(
      { contractNo: detail.project.contractNo, includePeriodExpense: false },
      { role, dataset },
    )
      .filter((rec) => {
        if (effectiveAuthzReady) {
          if (rec.departmentKey === 'rd_period_pool') {
            if (
              !allowPeriodExpenseDetail ||
              !isL2SubDeptAllowed(
                rec.ownerL2DeptName || rec.l2DeptName || '',
                'rd_period_pool',
                effectivePermissions,
                { pageId: 'project-detail' },
              )
            ) {
              return false;
            }
          } else if (
            detailScope === 'scoped' &&
            ledgerAllowedSet.size > 0 &&
            !ledgerAllowedSet.has(rec.departmentKey)
          ) {
            return false;
          }
          if (!allowPeriodExpenseDetail && rec.isPeriodExpense) return false;
        }
        return isRecordAllowedByDataSource(rec, effectivePermissions);
      })
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [
    allowPeriodExpenseDetail,
    dataset,
    detail,
    detailScope,
    effectiveAuthzReady,
    effectivePermissions,
    isLedgerDenied,
    ledgerAllowedSet,
    role,
  ]);

  const costItems = useMemo<Array<{ key: string; label: string; value: number }>>(() => {
    const sb = detail?.project.spendBreakdown;
    const base = [
      {
        key: 'procurement',
        label: isZh ? '项目采购' : 'Procurement',
        value: sb?.procurement ?? 0,
      },
      {
        key: 'outsource',
        label: isZh ? '外包工时' : 'Outsource',
        value: sb?.outsource ?? 0,
      },
      {
        key: 'rdManhour',
        label: isZh ? '产研工时' : 'R&D Man-Hours',
        value: sb?.rdManhour ?? 0,
      },
      {
        key: 'labor',
        label: isZh ? '用工成本' : 'Labor Cost',
        value: sb?.labor ?? 0,
      },
      {
        key: 'outputVat',
        label: isZh ? '销项增值税' : 'Output VAT',
        value: sb?.outputVat ?? 0,
      },
      {
        key: 'reimbursement',
        label: isZh ? '差旅与报销' : 'Travel & Reimb',
        value: sb?.reimbursement ?? 0,
      },
    ];
    if ((sb?.officeAmort ?? 0) > 0) {
      base.push({
        key: 'officeAmort',
        label: isZh ? '办公摊销' : 'Office Overhead',
        value: sb?.officeAmort ?? 0,
      });
    }
    if ((sb?.other ?? 0) > 0) {
      base.push({
        key: 'other',
        label: isZh ? '其他支出' : 'Other Spend',
        value: sb?.other ?? 0,
      });
    }
    return base;
  }, [detail?.project.spendBreakdown, isZh]);

  const totalCostBreakdown = useMemo(
    () => costItems.reduce((s, item) => s + item.value, 0),
    [costItems],
  );

  const costAiConfig = useMemo<ChartAiConfig>(() => {
    const chartTitle = isZh ? '成本分项构成' : 'Cost Breakdown';
    const project = detail?.project;
    const hm = detail?.headerMetrics;
    if (!project || !hm || totalCostBreakdown <= 0) {
      return {
        chartTitle,
        answer: {
          segments: [
            {
              text: isZh
                ? '该项目当前尚未发生已确认支出成本，资金占用保持零压力。'
                : 'No operating spend has been recorded on this contract yet.',
            },
          ],
          drivers: [],
        },
      };
    }

    const sorted = [...costItems]
      .filter((item) => item.value > 0)
      .sort((a, b) => b.value - a.value);
    const top3 = sorted.slice(0, 3);
    const top1 = top3[0];
    const top2 = top3[1];
    const top3Item = top3[2];

    const drivers: ChartAiDriver[] = top3.map((item, idx) => {
      const sharePct = (item.value / totalCostBreakdown) * 100;
      const isOverBurn = idx === 0 && hm.budgetBurnPct !== null && hm.budgetBurnPct > 100;
      return {
        id: item.key,
        label: item.label,
        value: item.value,
        formatted: `${formatCompactCurrency(item.value)} (${sharePct.toFixed(1)}%)`,
        tone: isOverBurn ? 'bad' : 'neutral',
      };
    });

    const segments: ChartAiSegment[] = [];
    if (top1) {
      const p1 = ((top1.value / totalCostBreakdown) * 100).toFixed(1);
      segments.push({
        text: isZh
          ? `累计支出 ${formatCompactCurrency(totalCostBreakdown)}，最大占用项为 `
          : `Total spend is ${formatCompactCurrency(totalCostBreakdown)}, led by `,
      });
      segments.push({ text: top1.label, driver: top1.key });
      segments.push({ text: isZh ? `（占比 ${p1}%` : ` (${p1}%` });
      if (top2) {
        const p2 = ((top2.value / totalCostBreakdown) * 100).toFixed(1);
        segments.push({ text: isZh ? '），其次为 ' : '), followed by ' });
        segments.push({ text: top2.label, driver: top2.key });
        segments.push({ text: isZh ? `（${p2}%` : ` (${p2}%` });
        if (top3Item) {
          const p3 = ((top3Item.value / totalCostBreakdown) * 100).toFixed(1);
          segments.push({ text: isZh ? '）及 ' : ') and ' });
          segments.push({ text: top3Item.label, driver: top3Item.key });
          segments.push({ text: isZh ? `（${p3}%）。` : ` (${p3}%).` });
        } else {
          segments.push({ text: isZh ? '）。' : ').' });
        }
      } else {
        segments.push({ text: isZh ? '）。' : ').' });
      }
    }

    const laborPlusRd =
      project.spendBreakdown.outsource +
      project.spendBreakdown.rdManhour +
      (project.spendBreakdown.labor ?? 0) +
      project.spendBreakdown.reimbursement;
    const directOut =
      project.spendBreakdown.procurement +
      project.spendBreakdown.outputVat +
      (project.spendBreakdown.officeAmort ?? 0) +
      (project.spendBreakdown.other ?? 0);
    const burnText =
      hm.budgetBurnPct !== null ? `${hm.budgetBurnPct.toFixed(1)}%` : '—';

    return {
      chartTitle,
      answer: { segments, drivers },
      followUps: [
        {
          id: 'budget-gap',
          label: isZh ? '预算与垫资匹配度' : 'Budget & Advance Gap',
          answer: {
            segments: [
              {
                text: isZh
                  ? `项目预算消耗率为 ${burnText}，已回款 ${formatCompactCurrency(hm.actualCollectionCny)} vs 支出 ${formatCompactCurrency(hm.actualSpendCny)}，`
                  : `Budget burn stands at ${burnText} with ${formatCompactCurrency(hm.actualCollectionCny)} collected against ${formatCompactCurrency(hm.actualSpendCny)} spend, `,
              },
              {
                text:
                  hm.advanceGapCny > 0
                    ? isZh
                      ? `净垫资敞口 ${formatCompactCurrency(hm.advanceGapCny)}。`
                      : `leaving a ${formatCompactCurrency(hm.advanceGapCny)} advance gap.`
                    : isZh
                      ? `当前保持正向自持现金流 ${formatCompactCurrency(Math.abs(hm.advanceGapCny))}。`
                      : `maintaining ${formatCompactCurrency(Math.abs(hm.advanceGapCny))} self-funded headroom.`,
              },
            ],
            drivers,
          },
        },
        {
          id: 'mix-split',
          label: isZh ? '人力差旅 vs 采购税费' : 'Labor/Travel vs Procurement/VAT',
          answer: {
            segments: [
              {
                text: isZh
                  ? `人力及差旅报销合计 ${formatCompactCurrency(laborPlusRd)}（占比 ${((laborPlusRd / totalCostBreakdown) * 100).toFixed(1)}%），项目采购与销项税费合计 ${formatCompactCurrency(directOut)}（占比 ${((directOut / totalCostBreakdown) * 100).toFixed(1)}%）。`
                  : `Labor, R&D, and travel total ${formatCompactCurrency(laborPlusRd)} (${((laborPlusRd / totalCostBreakdown) * 100).toFixed(1)}%), while procurement and VAT account for ${formatCompactCurrency(directOut)} (${((directOut / totalCostBreakdown) * 100).toFixed(1)}%).`,
              },
            ],
            drivers,
          },
        },
      ],
      askAiPrompt: isZh
        ? `分析项目 ${maskProject(project.name)} (${maskContract(project.contractNo)}) 的成本分项构成、预算消耗与垫资敞口`
        : `Analyze cost breakdown, budget burn, and advance gap for ${maskProject(project.name)} (${maskContract(project.contractNo)})`,
    };
  }, [costItems, detail, formatCompactCurrency, isZh, maskContract, maskProject, totalCostBreakdown]);

  const costAi = useChartAiInsight(costAiConfig);

  const projectActivities = useMemo<ProjectActivityItem[]>(() => {
    const project = detail?.project;
    if (!project) return [];
    const items: ProjectActivityItem[] = [];
    const doneLabel = t.projectsPage.milestoneStatusDone;
    const plannedLabel = t.projectsPage.milestoneStatusPlanned;
    const isCompletedDate = (iso: string) => Boolean(referenceDate && iso <= referenceDate);

    if (project.kickoffDate) {
      const done = isCompletedDate(project.kickoffDate);
      items.push({
        id: `date-kickoff-${project.id}`,
        date: project.kickoffDate,
        kind: 'milestone',
        tone: done ? 'positive' : 'sky',
        title: isZh ? '项目入场日期' : 'Project Entry Date',
        meta: project.isEarlyEntry
          ? isZh
            ? '提前入场交付'
            : 'Early-entry kickoff'
          : isZh
            ? '项目台账节点'
            : 'Project ledger milestone',
        tag: done ? doneLabel : plannedLabel,
      });
    }

    if (project.archiveDate) {
      const done = isCompletedDate(project.archiveDate);
      items.push({
        id: `date-archive-${project.id}`,
        date: project.archiveDate,
        kind: 'milestone',
        tone: done ? 'positive' : 'sky',
        title: isZh ? '合同归档日期' : 'Contract Archived',
        meta: `${maskContract(project.contractNo)} · ${
          project.contractStatus
            ? formatTaxonomyEnumLabel('contract_status', project.contractStatus, locale)
            : isZh
              ? '已归档'
              : 'Archived'
        }`,
        tag: done ? doneLabel : plannedLabel,
      });
    }

    if (project.milestoneDate) {
      const done = isCompletedDate(project.milestoneDate);
      items.push({
        id: `date-milestone-${project.id}`,
        date: project.milestoneDate,
        kind: 'milestone',
        tone: done ? 'positive' : 'sky',
        title: project.milestoneName || (isZh ? '当前里程碑' : 'Current Milestone'),
        meta: isZh ? '最近里程碑日期' : 'Latest milestone date',
        tag: done ? doneLabel : plannedLabel,
      });
    } else if (project.milestoneName) {
      items.push({
        id: `date-milestone-name-${project.id}`,
        date: referenceDate || project.archiveDate || project.kickoffDate || '',
        kind: 'milestone',
        tone: 'sky',
        title: project.milestoneName,
        meta: isZh ? '当前里程碑' : 'Current milestone',
        tag: isZh ? statusLabelOrDefault(project.statusLabelZh, project.statusLabelEn, isZh) : project.statusLabelEn,
      });
    }

    if (project.acceptanceDate) {
      const done = isCompletedDate(project.acceptanceDate);
      items.push({
        id: `date-acceptance-${project.id}`,
        date: project.acceptanceDate,
        kind: 'milestone',
        tone: done ? 'positive' : 'amber',
        title: isZh ? '预计验收日期' : 'Expected Acceptance Date',
        meta: isZh ? '交付验收节点' : 'Project acceptance node',
        tag: done ? doneLabel : plannedLabel,
      });
    }

    for (const br of (detail.linkedBudgetReviews ?? []).filter((item) =>
      isBudgetReviewAllowedByDataSource(item, effectivePermissions),
    )) {
      const brDate = br.reviewedDate || br.initiatedDate || referenceDate;
      items.push({
        id: `br-${br.id}`,
        date: brDate,
        kind: 'budget',
        tone: 'violet',
        title: maskProject(br.projectName || br.title),
        meta: [br.departmentName || getDepartmentLabel(br.departmentKey), br.reviewer ? maskName(br.reviewer) : '']
          .filter(Boolean)
          .join(' · ') || '—',
        tag: br.status || (isZh ? '预算评审' : 'Budget Review'),
        amountText: br.approvedBudgetCny > 0 ? formatCompactCurrency(br.approvedBudgetCny) : undefined,
        actorName: br.reviewer || undefined,
        actorUserId: br.reviewerId ?? null,
      });
    }

    for (const r of fullLedgerRecords) {
      const catLabel = getCategoryLabel(r.categoryKey);
      const title = r.subCategory?.trim() ? `${catLabel} · ${r.subCategory}` : catLabel;
      const meta = [r.docNo || r.id, maskName(r.owner), r.notes].filter(Boolean).join(' · ') || '—';
      if (r.direction === 'inflow') {
        items.push({
          id: `tx-${r.id}`,
          date: r.date,
          kind: 'receipt',
          tone: 'positive',
          title,
          meta,
          tag: t.directions.inflow,
          amountText: `+${formatCompactCurrency(r.amountCny)}`,
          actorName: r.owner || undefined,
          actorUserId: r.userId ?? null,
        });
      } else if (r.direction === 'in_transit') {
        items.push({
          id: `tx-${r.id}`,
          date: r.date,
          kind: 'receipt',
          tone: 'amber',
          title,
          meta,
          tag: t.directions.in_transit,
          amountText: formatCompactCurrency(r.amountCny),
          actorName: r.owner || undefined,
          actorUserId: r.userId ?? null,
        });
      } else {
        items.push({
          id: `tx-${r.id}`,
          date: r.date,
          kind: 'spend',
          tone: 'rose',
          title,
          meta,
          tag: t.directions.outflow,
          amountText: `-${formatCompactCurrency(r.amountCny)}`,
          actorName: r.owner || undefined,
          actorUserId: r.userId ?? null,
        });
      }
    }

    return items
      .filter((item) => Boolean(item.date))
      .sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));
  }, [
    detail,
    effectivePermissions,
    formatCompactCurrency,
    fullLedgerRecords,
    getCategoryLabel,
    getDepartmentLabel,
    isZh,
    maskContract,
    maskName,
    maskProject,
    referenceDate,
    t.directions,
    t.projectsPage.milestoneStatusDone,
    t.projectsPage.milestoneStatusPlanned,
  ]);

  const filteredActivities = useMemo(
    () =>
      activityFilter === 'all'
        ? projectActivities
        : projectActivities.filter((item) => item.kind === activityFilter),
    [activityFilter, projectActivities],
  );

  const activitySegments: Segment[] = useMemo(
    () => [
      { value: 'all', label: isZh ? '全部' : 'All' },
      { value: 'milestone', label: isZh ? '里程碑' : 'Milestones' },
      { value: 'budget', label: isZh ? '预算评审' : 'Budget' },
      { value: 'receipt', label: isZh ? '回款' : 'Receipts' },
      { value: 'spend', label: isZh ? '支出' : 'Spend' },
    ],
    [isZh],
  );

  const arcActivities = useMemo<Activity[]>(() => {
    const project = detail?.project;
    if (!project) return [];
    const baseMs = referenceDate ? Date.parse(`${referenceDate}T12:00:00Z`) : Date.now();
    const dayOffset = (iso: string) => {
      const ms = Date.parse(`${iso}T12:00:00Z`);
      if (!Number.isFinite(ms)) return 0;
      return Math.max(0, Math.round((baseMs - ms) / 86_400_000));
    };

    return filteredActivities.slice(0, 50).map((act, idx) => {
      const isMilestone = act.kind === 'milestone';
      const isReceipt = act.kind === 'receipt';
      const isBudget = act.kind === 'budget';
      const type: Activity['type'] = isMilestone || isReceipt ? 'deploy' : isBudget ? 'comment' : 'change';
      const action = isReceipt
        ? isZh
          ? '登记资金回款'
          : 'recorded receipt'
        : isMilestone
          ? isZh
            ? '更新项目节点'
            : 'updated milestone'
          : isBudget
            ? isZh
              ? '记录预算评审'
              : 'logged budget review'
            : isZh
              ? '登记支出占用'
              : 'booked spend';

      const detailBlock: Activity['detail'] =
        type === 'deploy'
          ? {
              kind: 'deploy',
              environment: isZh ? '项目台账' : 'Project Ledger',
              commit: act.amountText ? `${act.tag} · ${act.amountText}` : act.tag,
              duration: `${act.date} · ${act.meta}`,
              status: act.tone === 'amber' || act.tone === 'rose' ? 'failed' : 'ready',
            }
          : type === 'comment'
            ? {
                kind: 'comment',
                text: `${act.tag} · ${act.meta}${act.amountText ? ` (${act.amountText})` : ''}`,
              }
            : {
                kind: 'diff',
                file: `${act.tag} · ${act.title}`,
                additions: act.amountText ? 1 : 0,
                deletions: 0,
                lines: [
                  { kind: 'context', text: `${isZh ? '明细摘要' : 'Details'}: ${act.meta}` },
                  ...(act.amountText
                    ? [{ kind: 'add' as const, text: `${isZh ? '金额' : 'Amount'}: ${act.amountText}` }]
                    : []),
                ],
              };

      const rawActor = act.actorName || project.pm || project.salesOwner;
      const actorUserId = act.actorUserId ?? (act.actorName ? null : project.pmUserId ?? project.salesOwnerUserId ?? null);
      const resolvedActor = rawActor ? resolveDirectoryUser({ userId: actorUserId, name: rawActor }) : undefined;
      const maskedActor = maskName(rawActor) || (isZh ? '项目团队' : 'Project Team');
      return {
        id: act.id,
        type,
        actor: maskedActor,
        actorName: maskedActor,
        actorAvatarUrl: resolvedActor?.avatarUrl,
        action,
        target: act.title,
        project: maskContract(project.contractNo),
        day: dayOffset(act.date),
        time: act.date,
        unread: idx < 2,
        detail: detailBlock,
      };
    });
  }, [detail?.project, filteredActivities, isZh, maskContract, maskName, referenceDate, resolveDirectoryUser]);

  const dirCounts = useMemo(() => {
    let inflow = 0;
    let outflow = 0;
    let inTransit = 0;
    for (const r of fullLedgerRecords) {
      if (r.direction === 'inflow') inflow += 1;
      else if (r.direction === 'outflow') outflow += 1;
      else inTransit += 1;
    }
    return {
      all: fullLedgerRecords.length,
      inflow,
      outflow,
      in_transit: inTransit,
    };
  }, [fullLedgerRecords]);

  const ledgerFilterFields: FilterFieldDef[] = useMemo(() => {
    const catMap = new Map<SpendCategoryKey, number>();
    const monthMap = new Map<string, number>();
    const ownerMap = new Map<string, { count: number; userId: string | null }>();
    const unassignedLabel = isZh ? '未指定' : 'Unassigned';

    for (const r of fullLedgerRecords) {
      catMap.set(r.categoryKey, (catMap.get(r.categoryKey) ?? 0) + 1);
      if (r.month) monthMap.set(r.month, (monthMap.get(r.month) ?? 0) + 1);
      const ownerVal = r.owner?.trim() || unassignedLabel;
      const prev = ownerMap.get(ownerVal);
      if (prev) {
        prev.count += 1;
        if (!prev.userId && r.userId) prev.userId = r.userId;
      } else {
        ownerMap.set(ownerVal, { count: 1, userId: r.userId ?? null });
      }
    }

    return [
      {
        id: 'category',
        label: isZh ? '科目分类' : 'Category',
        options: Array.from(catMap.entries())
          .sort((a, b) => b[1] - a[1])
          .map(([cat, count]) => ({
            value: cat,
            label: getCategoryLabel(cat),
            count,
          })),
      },
      {
        id: 'direction',
        label: isZh ? '方向' : 'Direction',
        options: (['inflow', 'outflow', 'in_transit'] as CashflowDirection[]).map((dir) => ({
          value: dir,
          label: t.directions[dir],
          count: dirCounts[dir],
        })),
      },
      {
        id: 'month',
        label: isZh ? '月份' : 'Month',
        options: Array.from(monthMap.entries())
          .sort((a, b) => b[0].localeCompare(a[0]))
          .map(([month, count]) => ({
            value: month,
            label: month,
            count,
          })),
      },
      {
        id: 'owner',
        label: isZh ? '经办人/客户经理' : 'Owner',
        options: Array.from(ownerMap.entries())
          .sort((a, b) => b[1].count - a[1].count || a[0].localeCompare(b[0]))
          .map(([owner, info]) => {
            const resolved =
              owner !== unassignedLabel
                ? resolveDirectoryUser({ userId: info.userId, name: owner })
                : undefined;
            return {
              value: owner,
              label: owner,
              count: info.count,
              avatar: { name: owner, src: resolved?.avatarUrl },
            };
          }),
      },
    ];
  }, [dirCounts, fullLedgerRecords, getCategoryLabel, isZh, resolveDirectoryUser, t.directions]);

  const filteredLedger = useMemo(() => {
    const q = ledgerSearch.trim().toLowerCase();
    const unassignedLabel = isZh ? '未指定' : 'Unassigned';
    const supportedConditions = ledgerConditions.filter((c) =>
      SUPPORTED_LEDGER_FILTER_FIELDS.has(c.field),
    );

    const list = fullLedgerRecords.filter((r) => {
      if (ledgerDir !== 'all' && r.direction !== ledgerDir) return false;

      if (
        !evaluateFilterConditions(r, supportedConditions, (row, field) => {
          switch (field) {
            case 'category':
              return row.categoryKey;
            case 'direction':
              return row.direction;
            case 'month':
              return row.month;
            case 'owner':
              return row.owner?.trim() || unassignedLabel;
            default:
              return undefined;
          }
        })
      ) {
        return false;
      }

      if (q) {
        const catLabel = getCategoryLabel(r.categoryKey);
        const hay =
          `${r.docNo ?? r.id} ${r.date} ${catLabel} ${r.subCategory} ${r.statusKey} ${r.owner} ${r.notes ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      let cmp = 0;
      if (ledgerSort.key === 'amount') {
        cmp = a.amountCny - b.amountCny;
      } else if (ledgerSort.key === 'subCategory') {
        cmp = (a.subCategory || getCategoryLabel(a.categoryKey)).localeCompare(
          b.subCategory || getCategoryLabel(b.categoryKey),
        );
      } else {
        cmp = a.date.localeCompare(b.date);
      }
      if (cmp === 0) cmp = a.id.localeCompare(b.id);
      return cmp * ledgerSort.dir;
    });
  }, [
    fullLedgerRecords,
    getCategoryLabel,
    isZh,
    ledgerConditions,
    ledgerDir,
    ledgerSearch,
    ledgerSort,
  ]);

  const ledgerGroups = useMemo(() => {
    if (ledgerGroupBy === 'none') {
      return [{ key: '__all__', label: '', items: filteredLedger, netSum: 0 }];
    }
    const buckets = new Map<
      string,
      { key: string; label: string; items: CashflowRecord[]; netSum: number }
    >();
    for (const r of filteredLedger) {
      let key = '';
      let label = '';
      if (ledgerGroupBy === 'category') {
        key = r.categoryKey;
        label = getCategoryLabel(r.categoryKey);
      } else if (ledgerGroupBy === 'direction') {
        key = r.direction;
        label = t.directions[r.direction];
      } else {
        key = r.month || '—';
        label = r.month || '—';
      }
      const delta =
        r.direction === 'inflow' ? r.amountCny : r.direction === 'outflow' ? -r.amountCny : 0;
      const existing = buckets.get(key);
      if (existing) {
        existing.items.push(r);
        existing.netSum += delta;
      } else {
        buckets.set(key, { key, label, items: [r], netSum: delta });
      }
    }
    return Array.from(buckets.values()).sort((a, b) => {
      if (ledgerGroupBy === 'month') return b.key.localeCompare(a.key);
      return b.items.length - a.items.length;
    });
  }, [filteredLedger, getCategoryLabel, ledgerGroupBy, t.directions]);

  const ledgerTotals = useMemo(() => {
    let inflow = 0;
    let outflow = 0;
    let inTransit = 0;
    for (const r of filteredLedger) {
      if (r.direction === 'inflow') inflow += r.amountCny;
      else if (r.direction === 'outflow') outflow += r.amountCny;
      else inTransit += r.amountCny;
    }
    return { inflow, outflow, inTransit, net: inflow - outflow };
  }, [filteredLedger]);

  const ledgerDirSegments: Segment[] = useMemo(
    () => [
      {
        value: 'all',
        label: isZh ? '全部' : 'All',
        accessory: <span className={styles.segCount}>{dirCounts.all}</span>,
      },
      {
        value: 'inflow',
        label: isZh ? '回款' : 'Inflow',
        accessory: <span className={styles.segCount}>{dirCounts.inflow}</span>,
      },
      {
        value: 'outflow',
        label: isZh ? '支出' : 'Outflow',
        accessory: <span className={styles.segCount}>{dirCounts.outflow}</span>,
      },
      {
        value: 'in_transit',
        label: isZh ? '在途' : 'In-Transit',
        accessory: <span className={styles.segCount}>{dirCounts.in_transit}</span>,
      },
    ],
    [dirCounts, isZh],
  );

  const ledgerDisplayColumns: DisplayColumnItem[] = useMemo(
    () => [
      { id: 'docNo', label: isZh ? '单据号' : 'Doc No', primary: true, pinned: true },
      { id: 'date', label: isZh ? '业务日期' : 'Business Date' },
      { id: 'direction', label: isZh ? '方向' : 'Direction' },
      { id: 'subCategory', label: isZh ? '科目/状态' : 'Category / Status' },
      { id: 'owner', label: isZh ? '经办人/客户经理' : 'Owner' },
      { id: 'amount', label: isZh ? '金额' : 'Amount' },
      { id: 'notes', label: isZh ? '说明' : 'Notes' },
    ],
    [isZh],
  );

  const visibleLedgerCols = useMemo(() => {
    const rest = ledgerColOrder.filter((id) => id !== 'docNo' && ledgerVisibleCols[id]);
    return ['docNo' as LedgerColId, ...rest];
  }, [ledgerColOrder, ledgerVisibleCols]);

  const totalLedgerWidth = useMemo(
    () => visibleLedgerCols.reduce((sum, id) => sum + ledgerColWidths[id], 0),
    [ledgerColWidths, visibleLedgerCols],
  );

  const budgetReviewRows = useMemo<BudgetReviewTableRow[]>(
    () =>
      (detail?.linkedBudgetReviews ?? [])
        .filter((br) => isBudgetReviewAllowedByDataSource(br, effectivePermissions))
        .map((br) => ({
          id: br.id,
          contractNo: br.contractNo,
          projectName: br.projectName || br.title,
          departmentKey: br.departmentKey,
          departmentName: br.departmentName || getDepartmentLabel(br.departmentKey),
          status: br.status
            ? formatTaxonomyEnumLabel('budget_review_status', br.status, locale)
            : '—',
          approvedBudgetCny: br.approvedBudgetCny,
          reviewedDate: br.reviewedDate ?? '',
          reviewer: br.reviewer,
          reviewerId: br.reviewerId ?? null,
        })),
    [detail?.linkedBudgetReviews, effectivePermissions, getDepartmentLabel, locale],
  );

  const budgetReviewColumns = useMemo<DataColumn<BudgetReviewTableRow>[]>(
    () => [
      {
        key: 'contractNo',
        label: isZh ? '合同编号' : 'Contract No',
        sortable: true,
        render: (val) => (
          <span className={styles.numCell}>
            <ContractField code={String(val)} />
          </span>
        ),
      },
      {
        key: 'projectName',
        label: isZh ? '项目名称' : 'Project Name',
        sortable: true,
        render: (val) => (
          <span className={styles.ellipsisCell}>
            <ProjectField name={String(val)} />
          </span>
        ),
      },
      {
        key: 'departmentName',
        label: isZh ? '组织' : 'Organization',
        sortable: true,
        render: (val, row) => {
          const orgText =
            row.orgPath ||
            String(val || getDepartmentLabel(row.departmentKey) || '—');
          return (
            <EntityRelationValue
              entityType="department"
              entityId={row.departmentKey}
              label={orgText}
              sourceContext="projects"
              className={styles.singleCell}
            />
          );
        },
      },
      {
        key: 'status',
        label: isZh ? '预算评审状态' : 'Review Status',
        sortable: true,
        render: (val) => <span className={styles.singleCell}>{String(val || '—')}</span>,
      },
      {
        key: 'approvedBudgetCny',
        label: isZh ? '核定预算' : 'Approved Budget',
        numeric: true,
        sortable: true,
        render: (val) => {
          const numVal = Number(val);
          return (
            <span className={styles.numCell}>
              {numVal > 0 ? formatCurrency(numVal) : '—'}
            </span>
          );
        },
      },
      {
        key: 'reviewedDate',
        label: isZh ? '评审日期' : 'Reviewed Date',
        sortable: true,
        render: (val) => (
          <span className={styles.numCell}>
            {val ? formatDate(String(val)) : '—'}
          </span>
        ),
      },
      {
        key: 'reviewer',
        label: isZh ? '评审人' : 'Reviewer',
        sortable: true,
        render: (val, row) =>
          val ? (
            <EntityRelationValue
              entityType="person"
              entityId={String(val)}
              label={String(val)}
              className={styles.singleCell}
            >
              <PersonField name={String(val)} userId={row.reviewerId} showAvatar />
            </EntityRelationValue>
          ) : (
            <span className={styles.singleCell}>—</span>
          ),
      },
    ],
    [formatCurrency, formatDate, getDepartmentLabel, isZh],
  );

  const subViewTabs = useMemo<Segment[]>(
    () => [
      {
        value: 'ledger',
        label: isZh ? '收支流水' : 'Ledger',
        accessory: !isLedgerDenied ? (
          <span className={styles.segCount}>{fullLedgerRecords.length}</span>
        ) : undefined,
      },
      {
        value: 'budget',
        label: isZh ? '预算评审' : 'Budget Reviews',
        accessory: <span className={styles.segCount}>{budgetReviewRows.length}</span>,
      },
      {
        value: 'activity',
        label: isZh ? '动态' : 'Activity',
        accessory: <span className={styles.segCount}>{projectActivities.length}</span>,
      },
    ],
    [
      budgetReviewRows.length,
      fullLedgerRecords.length,
      isLedgerDenied,
      isZh,
      projectActivities.length,
    ],
  );

  if (!detail) {
    return (
      <div className={styles.pageOverview}>
        <div className={styles.notFoundWrap}>
          <EmptyState
            icon={<FolderKanban size={22} strokeWidth={1.75} />}
            title={t.projectDetailPage.notFoundTitle}
            action={
              <Button variant="primary" size="sm" onClick={closeProjectDetail}>
                {t.projectDetailPage.notFoundAction}
              </Button>
            }
          />
        </div>
      </div>
    );
  }

  const { project, statusMeta, headerMetrics } = detail;

  const splitSegments: SplitSegment[] = costItems
    .filter((item) => item.value > 0)
    .map((item) => ({
      id: item.key,
      label: item.label,
      value: item.value,
    }));

  const renderCostBreakdownBlock = () => (
    <div className={styles.costBlock} data-bi-panel="true">
      {splitSegments.length > 0 && (
        <SplitBar
          segments={splitSegments}
          totalLabel={isZh ? '累计支出' : 'Total Spend'}
          locale={isZh ? 'zh-CN' : 'en-US'}
          format={{ style: 'currency', currency: 'CNY', maximumFractionDigits: 0 }}
          legend={false}
          masked={privacyMask}
        />
      )}
      <div className={styles.costRows}>
        {costItems.map((item, idx) => {
          const sharePct =
            totalCostBreakdown > 0 ? (item.value / totalCostBreakdown) * 100 : 0;
          return (
            <div key={item.key} className={styles.costRow}>
              <span className={styles.costName}>{item.label}</span>
              <div className={styles.costTrack} aria-hidden="true">
                <div
                  className={styles.costFill}
                  data-idx={idx}
                  style={{ width: `${Math.min(100, sharePct)}%` }}
                />
              </div>
              <span className={styles.costAmount}>{formatCurrency(item.value)}</span>
              <span className={styles.costShare}>{sharePct.toFixed(1)}%</span>
            </div>
          );
        })}
      </div>
    </div>
  );

  const resetLedgerFilters = () => {
    setLedgerDir('all');
    setLedgerSearch('');
    setLedgerConditions([]);
  };

  const resetLedgerDisplay = () => {
    setLedgerGroupBy('none');
    setLedgerSort({ key: 'date', dir: -1 });
    setLedgerColOrder(DEFAULT_LEDGER_COLS);
    setLedgerVisibleCols(DEFAULT_LEDGER_VISIBLE);
    setLedgerColWidths(DEFAULT_LEDGER_COL_WIDTHS);
    saveLedgerColWidths(DEFAULT_LEDGER_COL_WIDTHS);
    setLedgerDensity('standard');
    setLedgerGridlines(false);
  };

  const startLedgerColResize = (
    colId: LedgerColId,
    e: ReactPointerEvent<HTMLDivElement>,
  ) => {
    e.preventDefault();
    e.stopPropagation();
    colResizeCleanupRef.current?.();
    const startX = e.clientX;
    const startWidth = ledgerColWidths[colId];
    const minW = colId === 'docNo' ? 104 : 84;
    const maxW = 420;
    const initialWidths = ledgerColWidths;
    let latestWidths = initialWidths;

    const onMove = (ev: PointerEvent) => {
      const nextW = Math.round(
        Math.min(maxW, Math.max(minW, startWidth + (ev.clientX - startX))),
      );
      latestWidths = { ...initialWidths, [colId]: nextW };
      setLedgerColWidths(latestWidths);
    };

    const detach = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      if (colResizeCleanupRef.current === detach) {
        colResizeCleanupRef.current = null;
      }
    };

    const onUp = () => {
      detach();
      saveLedgerColWidths(latestWidths);
    };

    colResizeCleanupRef.current = detach;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const resetLedgerColWidth = (
    colId: LedgerColId,
    e: ReactMouseEvent<HTMLDivElement>,
  ) => {
    e.stopPropagation();
    const next = { ...ledgerColWidths, [colId]: DEFAULT_LEDGER_COL_WIDTHS[colId] };
    setLedgerColWidths(next);
    saveLedgerColWidths(next);
  };

  const handleLedgerResizeKeyDown = (
    colId: LedgerColId,
    e: ReactKeyboardEvent<HTMLDivElement>,
  ) => {
    const minW = colId === 'docNo' ? 104 : 84;
    const maxW = 420;
    const step = e.shiftKey ? 32 : 16;
    let nextW: number | null = null;
    if (e.key === 'ArrowRight') {
      nextW = Math.min(maxW, ledgerColWidths[colId] + step);
    } else if (e.key === 'ArrowLeft') {
      nextW = Math.max(minW, ledgerColWidths[colId] - step);
    } else if (e.key === 'Home') {
      nextW = DEFAULT_LEDGER_COL_WIDTHS[colId];
    }
    if (nextW === null) return;
    e.preventDefault();
    e.stopPropagation();
    const next = { ...ledgerColWidths, [colId]: nextW };
    setLedgerColWidths(next);
    saveLedgerColWidths(next);
  };

  const renderLedgerResizeHandle = (colId: LedgerColId) => {
    const minW = colId === 'docNo' ? 104 : 84;
    const maxW = 420;
    return (
      <div
        className={styles.colResizeHandle}
        role="separator"
        tabIndex={0}
        aria-orientation="vertical"
        aria-valuenow={ledgerColWidths[colId]}
        aria-valuemin={minW}
        aria-valuemax={maxW}
        aria-label={isZh ? '调整列宽（左右方向键调整，Home 重置）' : 'Resize column (Left/Right arrows, Home to reset)'}
        onPointerDown={(e) => startLedgerColResize(colId, e)}
        onDoubleClick={(e) => resetLedgerColWidth(colId, e)}
        onKeyDown={(e) => handleLedgerResizeKeyDown(colId, e)}
        onClick={(e) => e.stopPropagation()}
      />
    );
  };

  const toggleLedgerSort = (key: LedgerSortKey) => {
    setLedgerSort((prev) =>
      prev.key === key ? { key, dir: prev.dir === 1 ? -1 : 1 } : { key, dir: -1 },
    );
  };

  const ledgerSortIcon = (key: LedgerSortKey) => {
    if (ledgerSort.key !== key) {
      return <ArrowDown size={12} strokeWidth={2} className={styles.sortGhost} aria-hidden="true" />;
    }
    return ledgerSort.dir === 1 ? (
      <ArrowUp size={12} strokeWidth={2} aria-hidden="true" />
    ) : (
      <ArrowDown size={12} strokeWidth={2} aria-hidden="true" />
    );
  };

  const activeStageLabel = isZh ? statusMeta.labelZh : statusMeta.labelEn;

  return (
    <div className={styles.pageOverview}>
      <div className={styles.layout}>
        <div className={styles.mainCol}>
          <header className={styles.docHeader}>
            <h1 className={styles.projectTitle}>
              <ProjectField name={project.name} />
            </h1>
            <div className={styles.metaStrip}>
              {project.projectId && (
                <span className={styles.metaCodeWrap}>
                  <span className={styles.metaKey}>{isZh ? '项目编号' : 'ID'}</span>
                  <ContractField code={project.projectId} className={styles.metaCode} />
                </span>
              )}
              <span className={styles.statusPill} data-tone={statusMeta.tone}>
                <span className={styles.statusDot} aria-hidden="true" />
                <span>{activeStageLabel}</span>
              </span>
              {project.isEarlyEntry && (
                <span className={styles.earlyEntryBadge}>
                  {isZh ? '提前入场' : 'Early Entry'}
                </span>
              )}
              {project.tags.map((tag) => (
                <span key={tag} className={styles.tagChip}>
                  {tag}
                </span>
              ))}
              {project.client && (
                <>
                  <span className={styles.metaSep} aria-hidden="true">·</span>
                  <EntityRelationValue
                    entityType="client"
                    entityId={project.client}
                    label={project.client}
                    sourceContext="clients"
                    className={styles.metaText}
                  >
                    <ProjectField name={project.client} />
                  </EntityRelationValue>
                </>
              )}
            </div>
          </header>

          <section className={styles.metricsBand} aria-label={isZh ? '核心经营指标' : 'Financial overview'}>
            <div className={styles.metricCell}>
              <span className={styles.metricLabel}>{isZh ? '合同金额' : 'Contract Amount'}</span>
              <span className={styles.metricValue}>
                {formatCompactCurrency(headerMetrics.contractAmountCny)}
              </span>
              <span className={styles.metricSub}>
                {formatCurrency(headerMetrics.contractAmountCny)}
              </span>
            </div>

            <div className={styles.metricCell}>
              <span className={styles.metricLabel}>{isZh ? '核定预算' : 'Approved Budget'}</span>
              <span className={styles.metricValue}>
                {headerMetrics.budgetCny > 0 ? formatCompactCurrency(headerMetrics.budgetCny) : '—'}
              </span>
              <span className={styles.metricSub}>
                {t.projectDetailPage.budgetBurn}{' '}
                {headerMetrics.budgetBurnPct !== null ? `${headerMetrics.budgetBurnPct.toFixed(1)}%` : '—'}
              </span>
            </div>

            <div className={styles.metricCell}>
              <span className={styles.metricLabel}>{isZh ? '已回款' : 'Collected'}</span>
              <span
                className={styles.metricValue}
                data-tone={headerMetrics.collectionProgressPct >= 100 ? 'success' : undefined}
              >
                {formatCompactCurrency(headerMetrics.actualCollectionCny)}
              </span>
              <span className={styles.metricSub}>
                {t.projectDetailPage.collectionProgress} {headerMetrics.collectionProgressPct.toFixed(1)}%
              </span>
            </div>

            <div className={styles.metricCell}>
              <span className={styles.metricLabel}>{isZh ? '在途/计划回款' : 'In-Transit / Planned'}</span>
              <span className={styles.metricValue}>
                {formatCompactCurrency(headerMetrics.inTransitCollectionCny)}
              </span>
              <span className={styles.metricSub}>
                {formatCurrency(headerMetrics.inTransitCollectionCny)}
              </span>
            </div>

            <div className={styles.metricCell}>
              <span className={styles.metricLabel}>{isZh ? '已支出' : 'Actual Spend'}</span>
              <span className={styles.metricValue}>
                {formatCompactCurrency(headerMetrics.actualSpendCny)}
              </span>
              <span className={styles.metricSub}>
                {headerMetrics.transactionCount} {t.drilldown.recordsCount}
              </span>
            </div>

            <div className={styles.metricCell}>
              <span className={styles.metricLabel}>{isZh ? '垫资敞口' : 'Advance Gap'}</span>
              <span
                className={styles.metricValue}
                data-tone={
                  headerMetrics.advanceGapCny > 0
                    ? 'danger'
                    : headerMetrics.advanceGapCny < 0
                      ? 'success'
                      : undefined
                }
              >
                {formatCompactCurrency(headerMetrics.advanceGapCny, { signed: true })}
              </span>
              <span className={styles.metricSub}>
                {headerMetrics.advanceGapCny > 0 ? t.overview.advancingCash : t.overview.selfFunding}
              </span>
            </div>
          </section>

          <section className={styles.section}>
            <div className={styles.sectionHead}>
              <h2 className={styles.sectionTitle}>
                {isZh ? '成本分项构成' : 'Cost Breakdown'}
              </h2>
              <div className={styles.sectionHeadRight}>
                <span className={styles.sectionMeta}>{formatCurrency(totalCostBreakdown)}</span>
                <ChartAiTrigger {...costAi.triggerProps} />
              </div>
            </div>

            {totalCostBreakdown <= 0 ? (
              <div className={styles.emptyInline}>
                {isZh ? '暂无已发生支出成本记录' : 'No operating spend recorded'}
              </div>
            ) : (
              renderCostBreakdownBlock()
            )}
            <ChartAiDrawer
              {...costAi.drawerProps}
              renderChart={() => (totalCostBreakdown > 0 ? renderCostBreakdownBlock() : null)}
            />
          </section>

          <section className={styles.subViewSection} aria-label={isZh ? '项目明细视图' : 'Project details'}>
            <div className={styles.subViewTabsBar}>
              <SegmentedControl
                label={isZh ? '项目子视图' : 'Project sub-view'}
                options={subViewTabs}
                value={projectDetailTab}
                onValueChange={(next) => setProjectDetailTab(next as ProjectDetailTab)}
              />
            </div>

            {projectDetailTab === 'ledger' && (
              <div className={styles.tabPanel}>
                {isLedgerDenied ? (
                  <div className={styles.ledgerEmpty}>
                    <EmptyState
                      icon={<ReceiptText size={20} strokeWidth={1.75} />}
                      title={
                        isZh
                          ? '当前账号暂无该项目的收支流水明细'
                          : 'No cashflow ledger records available'
                      }
                    />
                  </div>
                ) : (
                  <>
                    <FilterBar
                      sticky={false}
                      custom={
                        <SegmentedControl
                          label={isZh ? '收支方向' : 'Cashflow direction'}
                          options={ledgerDirSegments}
                          value={ledgerDir}
                          onValueChange={(next) => setLedgerDir(next as LedgerDirFilter)}
                        />
                      }
                      search={{
                        value: ledgerSearch,
                        onChange: setLedgerSearch,
                        placeholder: isZh
                          ? '搜索单据、日期、科目'
                          : 'Search doc, date, category',
                        ariaLabel: isZh ? '搜索项目流水' : 'Search project ledger',
                      }}
                      fields={ledgerFilterFields}
                      conditions={ledgerConditions}
                      onConditionsChange={setLedgerConditions}
                      right={
                        <DisplayMenu
                          groupOptions={[
                            { value: 'none', label: t.displayMenu.groupNone },
                            { value: 'category', label: isZh ? '科目分类' : 'Category' },
                            { value: 'direction', label: isZh ? '方向' : 'Direction' },
                            { value: 'month', label: isZh ? '月份' : 'Month' },
                          ]}
                          groupBy={ledgerGroupBy}
                          onGroupByChange={(next) => setLedgerGroupBy(next as LedgerGroupBy)}
                          sortOptions={[
                            { value: 'date', label: isZh ? '业务日期' : 'Business Date' },
                            { value: 'amount', label: isZh ? '金额' : 'Amount' },
                            { value: 'subCategory', label: isZh ? '科目/状态' : 'Category' },
                          ]}
                          sortBy={ledgerSort.key}
                          sortDirection={ledgerSort.dir === 1 ? 'asc' : 'desc'}
                          onSortByChange={(next) =>
                            setLedgerSort((prev) => ({ ...prev, key: next as LedgerSortKey }))
                          }
                          onSortDirectionChange={(dir) =>
                            setLedgerSort((prev) => ({ ...prev, dir: dir === 'asc' ? 1 : -1 }))
                          }
                          columns={ledgerDisplayColumns}
                          columnOrder={ledgerColOrder}
                          visibleColumns={ledgerVisibleCols}
                          onColumnOrderChange={(nextOrder) =>
                            setLedgerColOrder(nextOrder as LedgerColId[])
                          }
                          onColumnVisibilityChange={(colId, visible) =>
                            setLedgerVisibleCols((prev) => ({
                              ...prev,
                              [colId as LedgerColId]: colId === 'docNo' ? true : visible,
                            }))
                          }
                          density={ledgerDensity}
                          onDensityChange={setLedgerDensity}
                          showGridlines={ledgerGridlines}
                          onShowGridlinesChange={setLedgerGridlines}
                          onReset={resetLedgerDisplay}
                        />
                      }
                    />

                    {filteredLedger.length === 0 ? (
                      <div className={styles.ledgerEmpty}>
                        <EmptyState
                          icon={<ReceiptText size={20} strokeWidth={1.75} />}
                          title={
                            fullLedgerRecords.length === 0
                              ? isZh
                                ? '该项目暂无收支流水记录'
                                : 'No cashflow ledger records for this project'
                              : isZh
                                ? '当前筛选条件下无匹配流水'
                                : 'No ledger records match current filters'
                          }
                          action={
                            fullLedgerRecords.length > 0 ? (
                              <Button variant="secondary" size="sm" onClick={resetLedgerFilters}>
                                {isZh ? '清除筛选' : 'Clear filters'}
                              </Button>
                            ) : undefined
                          }
                        />
                      </div>
                    ) : (
                      <div className={styles.ledgerFrame} data-bi-panel="true">
                        <ScrollArea
                          axis="both"
                          className={styles.ledgerScrollWrap}
                          viewportClassName={styles.ledgerScroll}
                        >
                          <table
                            className={styles.ledgerTable}
                            style={{ width: `${totalLedgerWidth}px`, minWidth: '100%' }}
                            data-density={ledgerDensity}
                            data-gridlines={ledgerGridlines ? 'true' : undefined}
                          >
                              <colgroup>
                                {visibleLedgerCols.map((colId) => (
                                  <col key={colId} style={{ width: `${ledgerColWidths[colId]}px` }} />
                                ))}
                              </colgroup>
                              <thead>
                                <tr>
                                  {visibleLedgerCols.map((colId) => {
                                    if (colId === 'docNo') {
                                      return (
                                        <th
                                          key={colId}
                                          scope="col"
                                          className={styles.ledgerStickyCol}
                                        >
                                          {isZh ? '单据号' : 'Doc No'}
                                          {renderLedgerResizeHandle(colId)}
                                        </th>
                                      );
                                    }
                                    if (colId === 'date') {
                                      return (
                                        <th
                                          key={colId}
                                          scope="col"
                                          aria-sort={
                                            ledgerSort.key === 'date'
                                              ? ledgerSort.dir === 1
                                                ? 'ascending'
                                                : 'descending'
                                              : undefined
                                          }
                                        >
                                          <button
                                            type="button"
                                            className={styles.sortBtn}
                                            data-active={ledgerSort.key === 'date' ? 'true' : undefined}
                                            onClick={() => toggleLedgerSort('date')}
                                          >
                                            <span>{isZh ? '业务日期' : 'Date'}</span>
                                            {ledgerSortIcon('date')}
                                          </button>
                                          {renderLedgerResizeHandle(colId)}
                                        </th>
                                      );
                                    }
                                    if (colId === 'subCategory') {
                                      return (
                                        <th
                                          key={colId}
                                          scope="col"
                                          aria-sort={
                                            ledgerSort.key === 'subCategory'
                                              ? ledgerSort.dir === 1
                                                ? 'ascending'
                                                : 'descending'
                                              : undefined
                                          }
                                        >
                                          <button
                                            type="button"
                                            className={styles.sortBtn}
                                            data-active={ledgerSort.key === 'subCategory' ? 'true' : undefined}
                                            onClick={() => toggleLedgerSort('subCategory')}
                                          >
                                            <span>{isZh ? '科目/状态' : 'Category / Status'}</span>
                                            {ledgerSortIcon('subCategory')}
                                          </button>
                                          {renderLedgerResizeHandle(colId)}
                                        </th>
                                      );
                                    }
                                    if (colId === 'amount') {
                                      return (
                                        <th
                                          key={colId}
                                          scope="col"
                                          data-align="end"
                                          aria-sort={
                                            ledgerSort.key === 'amount'
                                              ? ledgerSort.dir === 1
                                                ? 'ascending'
                                                : 'descending'
                                              : undefined
                                          }
                                        >
                                          <button
                                            type="button"
                                            className={styles.sortBtn}
                                            data-active={ledgerSort.key === 'amount' ? 'true' : undefined}
                                            onClick={() => toggleLedgerSort('amount')}
                                          >
                                            <span>{isZh ? '金额' : 'Amount'}</span>
                                            {ledgerSortIcon('amount')}
                                          </button>
                                          {renderLedgerResizeHandle(colId)}
                                        </th>
                                      );
                                    }
                                    const labelMap: Record<
                                      Exclude<LedgerColId, 'docNo' | 'date' | 'subCategory' | 'amount'>,
                                      string
                                    > = {
                                      direction: isZh ? '方向' : 'Direction',
                                      owner: isZh ? '经办人/客户经理' : 'Owner',
                                      notes: isZh ? '说明' : 'Notes',
                                    };
                                    return (
                                      <th key={colId} scope="col">
                                        {labelMap[colId]}
                                        {renderLedgerResizeHandle(colId)}
                                      </th>
                                    );
                                  })}
                                </tr>
                              </thead>
                              <tbody>
                                {ledgerGroups.map((group) => (
                                  <Fragment key={group.key}>
                                    {ledgerGroupBy !== 'none' && (
                                      <tr className={styles.groupRow}>
                                        <td colSpan={visibleLedgerCols.length}>
                                          <div className={styles.groupHeaderInner}>
                                            <span className={styles.groupHeaderLabel}>{group.label}</span>
                                            <span className={styles.groupHeaderCount}>
                                              {group.items.length}
                                            </span>
                                            <span className={styles.groupHeaderSum}>
                                              {formatCompactCurrency(group.netSum, { signed: true })}
                                            </span>
                                          </div>
                                        </td>
                                      </tr>
                                    )}
                                    {group.items.map((tx) => (
                                      <tr key={tx.id}>
                                        {visibleLedgerCols.map((colId) => {
                                          switch (colId) {
                                            case 'docNo':
                                              return (
                                                <td
                                                  key={colId}
                                                  className={`${styles.numCell} ${styles.ledgerStickyCol}`}
                                                  title={tx.docNo || tx.id}
                                                >
                                                  {tx.docNo || tx.id}
                                                </td>
                                              );
                                            case 'date':
                                              return (
                                                <td key={colId} className={styles.numCell}>
                                                  {tx.date}
                                                </td>
                                              );
                                            case 'direction':
                                              return (
                                                <td key={colId}>
                                                  <span
                                                    className={styles.dirPill}
                                                    data-dir={tx.direction}
                                                  >
                                                    {t.directions[tx.direction]}
                                                  </span>
                                                </td>
                                              );
                                            case 'subCategory': {
                                              const itemText = tx.subCategory || getCategoryLabel(tx.categoryKey);
                                              const statusText =
                                                t.drilldown.statuses[tx.statusKey] ?? tx.statusKey;
                                              return (
                                                <td
                                                  key={colId}
                                                  className={styles.ellipsisCell}
                                                  title={`${itemText}${statusText ? ` · ${statusText}` : ''}`}
                                                >
                                                  <span>{itemText}</span>
                                                  {statusText && statusText !== itemText && (
                                                    <span className={styles.subStatusText}>
                                                      {' · '}
                                                      {statusText}
                                                    </span>
                                                  )}
                                                </td>
                                              );
                                            }
                                            case 'owner':
                                              return (
                                                <td
                                                  key={colId}
                                                  className={styles.singleCell}
                                                >
                                                  {tx.owner ? (
                                                    <EntityRelationValue
                                                      entityType="person"
                                                      entityId={tx.owner}
                                                      label={tx.owner}
                                                    >
                                                      <PersonField name={tx.owner} userId={tx.userId} showAvatar />
                                                    </EntityRelationValue>
                                                  ) : (
                                                    '—'
                                                  )}
                                                </td>
                                              );
                                            case 'amount':
                                              return (
                                                <td
                                                  key={colId}
                                                  data-align="end"
                                                  className={`${styles.numCell} ${
                                                    tx.direction === 'inflow'
                                                      ? styles.numInflow
                                                      : tx.direction === 'in_transit'
                                                        ? styles.numTransit
                                                        : styles.numOutflow
                                                  }`}
                                                >
                                                  {tx.direction === 'inflow'
                                                    ? '+'
                                                    : tx.direction === 'outflow'
                                                      ? '-'
                                                      : ''}
                                                  {formatCurrency(tx.amountCny)}
                                                </td>
                                              );
                                            case 'notes':
                                              return (
                                                <td
                                                  key={colId}
                                                  className={styles.ellipsisCell}
                                                  title={tx.notes || '—'}
                                                >
                                                  {tx.notes || '—'}
                                                </td>
                                              );
                                          }
                                        })}
                                      </tr>
                                    ))}
                                  </Fragment>
                                ))}
                              </tbody>
                            </table>
                        </ScrollArea>

                        <div className={styles.tableFooterBar}>
                          <span className={styles.tableFooterCount}>
                            {filteredLedger.length} {t.drilldown.recordsCount}
                          </span>
                          <div className={styles.tableFooterMetrics}>
                            <span className={styles.tableFooterItem}>
                              <span className={styles.tableFooterLabel}>{isZh ? '已回款' : 'Collected'}</span>
                              <span className={`${styles.tableFooterVal} ${styles.numInflow}`}>
                                +{formatCompactCurrency(ledgerTotals.inflow)}
                              </span>
                            </span>
                            <span className={styles.tableFooterItem}>
                              <span className={styles.tableFooterLabel}>{isZh ? '已支出' : 'Spend'}</span>
                              <span className={styles.tableFooterVal}>
                                -{formatCompactCurrency(ledgerTotals.outflow)}
                              </span>
                            </span>
                            <span className={styles.tableFooterItem}>
                              <span className={styles.tableFooterLabel}>{isZh ? '在途' : 'In-Transit'}</span>
                              <span className={`${styles.tableFooterVal} ${styles.numTransit}`}>
                                {formatCompactCurrency(ledgerTotals.inTransit)}
                              </span>
                            </span>
                            <span className={styles.tableFooterItem}>
                              <span className={styles.tableFooterLabel}>{t.kpi.netCashflow}</span>
                              <span className={styles.tableFooterVal}>
                                {formatCompactCurrency(ledgerTotals.net, { signed: true })}
                              </span>
                            </span>
                          </div>
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            {projectDetailTab === 'budget' && (
              <div className={styles.tabPanel}>
                {budgetReviewRows.length === 0 ? (
                  <div className={styles.emptyInline}>
                    {isZh ? '暂无关联预算评审记录' : 'No linked budget reviews'}
                  </div>
                ) : (
                  <SortableDataTable<BudgetReviewTableRow>
                    rows={budgetReviewRows}
                    columns={budgetReviewColumns}
                    rowKey="id"
                    caption={isZh ? '预算评审记录' : 'Budget reviews'}
                    defaultSort={{ key: 'reviewedDate', direction: 'desc' }}
                    itemName={{ one: isZh ? '条评审记录' : 'review', other: isZh ? '条评审记录' : 'reviews' }}
                  />
                )}
              </div>
            )}

            {projectDetailTab === 'activity' && (
              <div className={styles.tabPanel}>
                <div className={styles.activityToolbar}>
                  <SegmentedControl
                    label={isZh ? '动态类型' : 'Activity type'}
                    options={activitySegments}
                    value={activityFilter}
                    onValueChange={(next) => setActivityFilter(next as ActivityKindFilter)}
                  />
                </div>
                {arcActivities.length === 0 ? (
                  <div className={styles.emptyInline}>
                    {isZh ? '暂无里程碑或业务动态记录' : 'No milestones or activity recorded'}
                  </div>
                ) : (
                  <ActivityFeed
                    items={arcActivities}
                    incoming={[]}
                    today={referenceDate}
                    defaultRange="all"
                    locale={locale}
                    masked={privacyMask}
                    title={isZh ? '项目动态与关键日期' : 'Project Milestones & Activity'}
                  />
                )}
              </div>
            )}
          </section>
        </div>

        <aside className={styles.aside} aria-label={isZh ? '项目属性' : 'Project properties'}>
          <div className={styles.asideGroup}>
            <h2 className={styles.asideTitle}>{isZh ? '项目属性' : 'Properties'}</h2>
            <dl className={styles.attrs}>
              <div className={styles.attr}>
                <dt>{isZh ? '项目编号' : 'Project ID'}</dt>
                <dd className={styles.numCell}>
                  {project.projectId ? <ContractField code={project.projectId} /> : '—'}
                </dd>
              </div>
              <div className={styles.attr}>
                <dt>{isZh ? '合同编号' : 'Contract No'}</dt>
                <dd className={styles.numCell}>
                  <ContractField code={project.contractNo} />
                </dd>
              </div>
              <div className={styles.attr}>
                <dt>{isZh ? '项目阶段' : 'Project Stage'}</dt>
                <dd>
                  <span className={styles.statusPill} data-tone={statusMeta.tone}>
                    <span className={styles.statusDot} aria-hidden="true" />
                    <span>{activeStageLabel}</span>
                  </span>
                </dd>
              </div>
              <div className={styles.attr}>
                <dt>{isZh ? '商机状态' : 'Opportunity Status'}</dt>
                <dd>
                  {project.opportunityStatus
                    ? formatTaxonomyEnumLabel('opportunity_status', project.opportunityStatus, locale)
                    : '—'}
                </dd>
              </div>
              <div className={styles.attr}>
                <dt>{isZh ? '合同状态' : 'Contract Status'}</dt>
                <dd>
                  {project.contractStatus
                    ? formatTaxonomyEnumLabel('contract_status', project.contractStatus, locale)
                    : '—'}
                </dd>
              </div>
              <div className={styles.attr}>
                <dt>{isZh ? '预算评审状态' : 'Budget Review Status'}</dt>
                <dd>
                  {project.budgetReviewStatus
                    ? formatTaxonomyEnumLabel('budget_review_status', project.budgetReviewStatus, locale)
                    : '—'}
                </dd>
              </div>
              <div className={styles.attr}>
                <dt>{isZh ? '组织' : 'Organization'}</dt>
                <dd>
                  {(() => {
                    const baseLabel =
                      project.departmentName || getDepartmentLabel(project.departmentKey);
                    const sub = project.salesSubDept?.trim();
                    const unifiedLabel =
                      project.orgPath ||
                      (sub && sub !== '未标注' && sub !== baseLabel
                        ? `${baseLabel} / ${sub}`
                        : baseLabel);
                    const subSegs =
                      project.orgPath && project.orgPath.includes('/')
                        ? project.orgPath
                            .split('/')
                            .map((s) => s.trim())
                            .filter(Boolean)
                            .slice(1)
                        : sub && sub !== '未标注' && sub !== baseLabel
                          ? sub
                              .split('/')
                              .map((s) => s.trim())
                              .filter(Boolean)
                          : [];
                    const targetKey =
                      subSegs.length > 0 &&
                      project.departmentKey &&
                      project.departmentKey !== 'rd_period_pool'
                        ? makeSubOrgDepartmentKey(subSegs, project.departmentKey)
                        : project.departmentKey;
                    return (
                      <EntityRelationValue
                        entityType="department"
                        entityId={targetKey}
                        label={unifiedLabel}
                        sourceContext="projects"
                      />
                    );
                  })()}
                </dd>
              </div>
              <div className={styles.attr}>
                <dt>{isZh ? '交付经理' : 'Delivery PM'}</dt>
                <dd>
                  {project.pm ? (
                    <EntityRelationValue
                      entityType="person"
                      entityId={project.pm}
                      label={project.pm}
                      sourceContext="people-cost"
                    >
                      <PersonField name={project.pm} userId={project.pmUserId} showAvatar />
                    </EntityRelationValue>
                  ) : (
                    '—'
                  )}
                </dd>
              </div>
              <div className={styles.attr}>
                <dt>{isZh ? '客户经理' : 'Account Manager'}</dt>
                <dd>
                  {project.salesOwner ? (
                    <EntityRelationValue
                      entityType="person"
                      entityId={project.salesOwner}
                      label={project.salesOwner}
                      sourceContext="manager-efficiency"
                    >
                      <PersonField
                        name={project.salesOwner}
                        userId={project.salesOwnerUserId}
                        showAvatar
                      />
                    </EntityRelationValue>
                  ) : (
                    '—'
                  )}
                </dd>
              </div>
              <div className={styles.attr}>
                <dt>{isZh ? '标签' : 'Tags'}</dt>
                <dd>
                  {project.tags.length > 0 ? (
                    <div className={styles.asideTags}>
                      {project.tags.map((tag) => (
                        <span key={tag} className={styles.tagChip}>
                          {formatTaxonomyEnumLabel('project_tag', tag, locale)}
                        </span>
                      ))}
                    </div>
                  ) : (
                    '—'
                  )}
                </dd>
              </div>
              <div className={styles.attr}>
                <dt>{isZh ? '合同归档日' : 'Archive Date'}</dt>
                <dd className={styles.numCell}>
                  {project.archiveDate ? formatDate(project.archiveDate) : '—'}
                </dd>
              </div>
              <div className={styles.attr}>
                <dt>{isZh ? '合同金额' : 'Contract Amount'}</dt>
                <dd className={styles.numCell}>{formatCurrency(project.contractAmountCny)}</dd>
              </div>
              <div className={styles.attr}>
                <dt>{isZh ? '核定预算' : 'Approved Budget'}</dt>
                <dd className={styles.numCell}>
                  {project.budgetCny > 0 ? formatCurrency(project.budgetCny) : '—'}
                </dd>
              </div>
              <div className={styles.attr}>
                <dt>{isZh ? '已回款' : 'Collected'}</dt>
                <dd className={styles.numCell}>{formatCurrency(project.actualCollectionCny)}</dd>
              </div>
              <div className={styles.attr}>
                <dt>{isZh ? '已支出' : 'Actual Spend'}</dt>
                <dd className={styles.numCell}>{formatCurrency(project.actualSpendCny)}</dd>
              </div>
              <div className={styles.attr}>
                <dt>{isZh ? '垫资敞口' : 'Advance Gap'}</dt>
                <dd
                  className={`${styles.numCell} ${
                    project.advanceGapCny > 0
                      ? styles.numDanger
                      : project.advanceGapCny < 0
                        ? styles.numInflow
                        : ''
                  }`}
                >
                  {formatCurrency(project.advanceGapCny, { signed: true })}
                </dd>
              </div>
            </dl>
          </div>
        </aside>
      </div>
    </div>
  );
}

function statusLabelOrDefault(labelZh: string, labelEn: string, isZh: boolean): string {
  return isZh ? labelZh : labelEn;
}
