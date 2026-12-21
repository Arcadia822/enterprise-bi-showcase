import { useEffect, useMemo, useState } from 'react';
import { Users } from 'lucide-react';
import { useNovaPulseAnalytics } from '../analytics/novapulse-analytics-context.tsx';
import { useWorkbench } from '../context/workbench-context.tsx';
import { useI18n } from '../i18n/context.tsx';
import {
  isProjectAllowedByDataSource,
  isRecordAllowedByDataSource,
  scopeDatasetByVariableScope,
} from '../lib/permissions-scope.ts';
import { getPersonDetail, getProjectStatusMeta, makeL2DepartmentKey } from '../data/selectors.ts';
import { Avatar } from '@local-bi/ui-kit/arc/avatar/avatar.tsx';
import { Badge, type BadgeColor, type BadgeTone } from '@local-bi/ui-kit/arc/badge/badge.tsx';
import { Button } from '@local-bi/ui-kit/arc/button/button.tsx';
import { EmptyState } from '@local-bi/ui-kit/arc/empty-state/empty-state.tsx';
import { EntityRelationValue } from '@local-bi/ui-kit/arc/entity-relation';
import {
  LineChart,
  type LineChartDatum,
  type LineChartSeries,
} from '@local-bi/ui-kit/arc/line-chart/line-chart.tsx';
import { ScrollArea } from '@local-bi/ui-kit/arc/scroll-area';
import SegmentedControl, { type Segment } from '@local-bi/ui-kit/arc/segmented-control/segmented-control.tsx';
import {
  SortableDataTable,
  type DataColumn,
} from '@local-bi/ui-kit/arc/sortable-data-table/sortable-data-table.tsx';
import { SplitBar, type SplitSegment } from '@local-bi/ui-kit/arc/split-bar/split-bar.tsx';
import {
  ChartAiDrawer,
  ChartAiTrigger,
  useChartAiInsight,
  type ChartAiConfig,
} from '../components/workbench/ChartAiInsight.tsx';
import {
  ContractField,
  Money,
  PersonField,
  ProjectField,
} from '../components/workbench/SensitiveValue.tsx';
import styles from './PersonDetailPage.module.css';

type PersonDetailTab = 'cost' | 'projects' | 'expenses';
type PersonDetailData = NonNullable<ReturnType<typeof getPersonDetail>>;
type AllocatedProjectRow = PersonDetailData['allocatedProjects'][number] &
  Record<string, unknown> & {
    statusLabel: string;
    roleLabel: string;
    departmentLabel: string;
  };
type RecentRecordRow = PersonDetailData['recentRecords'][number] &
  Record<string, unknown> & {
    categoryLabel: string;
    costCenterLabel: string;
    summaryText: string;
  };

function getRoleBadgeColor(role: string): BadgeColor | undefined {
  if (role === 'delivery_pm') return 'sky';
  if (role === 'account_manager') return 'teal';
  if (role === 'rd_staff') return 'violet';
  return undefined;
}

function getStatusBadgeProps(tone: string): { color?: BadgeColor; tone?: BadgeTone } {
  if (tone === 'sky' || tone === 'teal' || tone === 'violet' || tone === 'rose') {
    return { color: tone };
  }
  if (tone === 'green') return { tone: 'success' };
  if (tone === 'amber') return { tone: 'warning' };
  return { tone: 'neutral' };
}

export function PersonDetailPage() {
  const wb = useWorkbench();
  const {
    selectedPersonKey,
    personDetailReturnRoute,
    closePersonDetail,
    dataset,
    getDepartmentLabel,
    effectivePermissions,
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
    maskText,
    maskTooltip,
    formatCurrency,
    formatCompactCurrency,
    formatMonth,
    getCategoryLabel,
  } = useI18n();
  const isZh = locale === 'zh';

  const parsePersonDetailTab = (search: string): PersonDetailTab => {
    const raw = new URLSearchParams(search).get('tab')?.trim().toLowerCase();
    if (raw === 'projects' || raw === 'expenses' || raw === 'cost') {
      return raw;
    }
    return 'cost';
  };

  const [tabState, setTabState] = useState<{ key: string | null; tab: PersonDetailTab }>(() => ({
    key: selectedPersonKey,
    tab: parsePersonDetailTab(locationSearch),
  }));
  const activeTab =
    tabState.key === selectedPersonKey ? tabState.tab : parsePersonDetailTab(locationSearch);

  useEffect(() => {
    const urlTab = parsePersonDetailTab(locationSearch);
    setTabState((prev) =>
      prev.key === selectedPersonKey && prev.tab === urlTab
        ? prev
        : { key: selectedPersonKey, tab: urlTab },
    );
  }, [locationSearch, selectedPersonKey]);

  const isAuthzPending = wb.isAuthenticated && !effectiveAuthzReady;
  const isRecordsDenied =
    isAuthzPending || (effectiveAuthzReady && (detailScope === 'denied' || !canDrilldown));
  const recordsAllowedSet = useMemo(
    () => new Set(allowedDetailDeptKeys),
    [allowedDetailDeptKeys],
  );

  const authorizedDataset = useMemo(() => {
    const base =
      dataset.records.length > 0 || dataset.projects.length > 0
        ? dataset
        : scopeDatasetByVariableScope(analytics.dataset, effectivePermissions, 'person-detail');
    if (isRecordsDenied) {
      return { ...base, records: [] };
    }
    if (effectiveAuthzReady || effectivePermissions) {
      return {
        ...base,
        records: base.records.filter((rec) => {
          if (
            effectiveAuthzReady &&
            detailScope === 'scoped' &&
            rec.departmentKey !== 'rd_period_pool' &&
            recordsAllowedSet.size > 0 &&
            !recordsAllowedSet.has(rec.departmentKey)
          ) {
            return false;
          }
          if (effectiveAuthzReady && !allowPeriodExpenseDetail && rec.isPeriodExpense) {
            return false;
          }
          return isRecordAllowedByDataSource(rec, effectivePermissions);
        }),
      };
    }
    return base;
  }, [
    allowPeriodExpenseDetail,
    analytics.dataset,
    dataset,
    detailScope,
    effectiveAuthzReady,
    effectivePermissions,
    isRecordsDenied,
    recordsAllowedSet,
  ]);

  const detail = useMemo(() => {
    if (!selectedPersonKey) return null;
    return getPersonDetail(selectedPersonKey, authorizedDataset);
  }, [authorizedDataset, selectedPersonKey]);

  const monthlyChart = useMemo<{
    series: LineChartSeries[];
    data: LineChartDatum[];
    hasData: boolean;
  }>(() => {
    if (!detail) return { series: [], data: [], hasData: false };

    const candidates: Array<{
      key: 'labor' | 'rdManhour' | 'travel' | 'reimb';
      label: string;
      color: string;
    }> = [
      { key: 'labor', label: t.personDetailPage.laborLabel, color: 'var(--series-1)' },
      { key: 'rdManhour', label: t.personDetailPage.rdManhourLabel, color: 'var(--series-2)' },
      { key: 'travel', label: t.personDetailPage.travelLabel, color: 'var(--series-3)' },
      { key: 'reimb', label: t.personDetailPage.reimbLabel, color: 'var(--series-4)' },
    ];

    const activeKeys = candidates.filter((item) =>
      detail.monthlyCostSeries.some((pt) => pt[item.key] > 0),
    );
    const hasData = activeKeys.length > 0;

    const series: LineChartSeries[] = (activeKeys.length > 0 ? activeKeys : candidates.slice(0, 1)).map(
      (item, idx) => ({
        key: item.key,
        label: item.label,
        color: item.color,
        area: idx === 0,
      }),
    );

    const data: LineChartDatum[] = detail.monthlyCostSeries.map((pt) => ({
      key: pt.month,
      label: formatMonth(pt.month),
      axisLabel: isZh ? pt.labelZh : pt.labelEn,
      values: {
        labor: pt.labor,
        rdManhour: pt.rdManhour,
        travel: pt.travel,
        reimb: pt.reimb,
      },
    }));

    return { series, data, hasData };
  }, [detail, formatMonth, isZh, t.personDetailPage]);

  const costCompositionAiConfig = useMemo<ChartAiConfig>(() => {
    const txt = (zh: string, en: string) => (isZh ? zh : en);
    if (!detail) {
      return {
        chartTitle: t.personDetailPage.costBreakdownTitle,
        answer: { segments: [{ text: '—' }], drivers: [] },
      };
    }
    const items = [
      { id: 'labor', label: t.personDetailPage.laborLabel, value: detail.laborCostCny },
      { id: 'rd', label: t.personDetailPage.rdManhourLabel, value: detail.rdManhourCostCny },
      { id: 'trv', label: t.personDetailPage.travelLabel, value: detail.travelCostCny },
      { id: 'rei', label: t.personDetailPage.reimbLabel, value: detail.reimbCostCny },
    ].sort((a, b) => b.value - a.value);
    const top1 = items[0]!;
    const top2 = items[1]!;
    const pct = (v: number) =>
      detail.totalCostCny > 0 ? ((v / detail.totalCostCny) * 100).toFixed(1) : '0.0';
    const teTotal = detail.travelCostCny + detail.reimbCostCny;

    return {
      chartTitle: t.personDetailPage.costBreakdownTitle,
      answer: {
        segments: [
          {
            text: txt(
              `${maskName(detail.displayName)} YTD 总成本为 `,
              `${maskName(detail.displayName)} YTD total cost is `,
            ),
          },
          {
            text: formatCompactCurrency(detail.totalCostCny),
            driver: 'tot',
          },
          {
            text: txt('，最核心支出项为 ', ', led primarily by '),
          },
          {
            text: `${top1.label} (${pct(top1.value)}%)`,
            driver: 'top1',
          },
          {
            text: txt('，其次为 ', ' and followed by '),
          },
          {
            text: `${top2.label} (${pct(top2.value)}%)`,
            driver: 'top2',
          },
          { text: '。' },
        ],
        drivers: [
          {
            id: 'top1',
            label: top1.label,
            value: top1.value,
            formatted: `${formatCompactCurrency(top1.value)} (${pct(top1.value)}%)`,
            tone: 'bad',
          },
          {
            id: 'top2',
            label: top2.label,
            value: top2.value,
            formatted: `${formatCompactCurrency(top2.value)} (${pct(top2.value)}%)`,
            tone: 'neutral',
          },
          {
            id: 'tot',
            label: t.personDetailPage.totalCost,
            value: detail.totalCostCny,
            formatted: formatCompactCurrency(detail.totalCostCny),
            tone: 'good',
          },
        ],
      },
      followUps: [
        {
          id: 'te-share',
          label: txt('商旅与报销弹性支出核查', 'Travel & reimbursement flexibility'),
          answer: {
            segments: [
              {
                text: txt('直付差旅与个人报销合占总成本 ', 'Direct travel + reimbursements account for '),
              },
              {
                text: `${pct(teTotal)}% (${formatCompactCurrency(teTotal)})`,
                driver: 'te',
              },
              {
                text: txt('，涉及流水共 ', ' across '),
              },
              {
                text: txt(`${detail.recentRecords.length} 笔`, `${detail.recentRecords.length} entries`),
                driver: 'tx',
              },
              { text: '。' },
            ],
            drivers: [
              {
                id: 'te',
                label: txt('差旅与报销合计', 'Combined T&E'),
                value: teTotal,
                formatted: `${formatCompactCurrency(teTotal)} (${pct(teTotal)}%)`,
                tone: 'neutral',
              },
              {
                id: 'trv-only',
                label: t.personDetailPage.travelLabel,
                value: detail.travelCostCny,
                formatted: formatCompactCurrency(detail.travelCostCny),
                tone: 'neutral',
              },
              {
                id: 'tx',
                label: txt('关联流水数', 'Ledger Entries'),
                value: detail.recentRecords.length,
                formatted: String(detail.recentRecords.length),
                tone: 'good',
              },
            ],
          },
        },
        {
          id: 'proj-link',
          label: txt('成本投向项目与管理盘子关联', 'Project allocation & managed portfolio'),
          answer: {
            segments: [
              {
                text: txt('成本共归集关联至 ', 'Costs trace across '),
              },
              {
                text: txt(`${detail.allocatedProjects.length} 个项目`, `${detail.allocatedProjects.length} related projects`),
                driver: 'pcnt',
              },
              {
                text:
                  detail.managedContractCny > 0
                    ? txt(
                        `，同时名下承担合同盘子 ${formatCompactCurrency(detail.managedContractCny)}。`,
                        ` alongside managed contract portfolio of ${formatCompactCurrency(detail.managedContractCny)}.`,
                      )
                    : txt('。', '.'),
              },
            ],
            drivers: [
              {
                id: 'pcnt',
                label: txt('关联项目数', 'Related Projects'),
                value: detail.allocatedProjects.length,
                formatted: String(detail.allocatedProjects.length),
                tone: 'good',
              },
              {
                id: 'rd2',
                label: t.personDetailPage.rdManhourLabel,
                value: detail.rdManhourCostCny,
                formatted: formatCompactCurrency(detail.rdManhourCostCny),
                tone: 'neutral',
              },
              {
                id: 'mng',
                label: txt('在管合同总额', 'Managed Contracts'),
                value: detail.managedContractCny,
                formatted: formatCompactCurrency(detail.managedContractCny),
                tone: detail.managedContractCny > 0 ? 'good' : 'neutral',
              },
            ],
          },
        },
      ],
      askAiPrompt: txt(
        `请分析 ${maskName(detail.displayName)} 的四大成本分项比例及关联项目工时产出比。`,
        `Analyze ${maskName(detail.displayName)}'s cost breakdown across labor, R&D hours, travel, and reimbursements vs. project impact.`,
      ),
    };
  }, [detail, formatCompactCurrency, isZh, maskName, t.personDetailPage]);
  const costCompositionAi = useChartAiInsight(costCompositionAiConfig);

  const monthlyTrendAiConfig = useMemo<ChartAiConfig>(() => {
    const txt = (zh: string, en: string) => (isZh ? zh : en);
    if (!detail) {
      return {
        chartTitle: t.personDetailPage.monthlyCostTrend,
        answer: { segments: [{ text: '—' }], drivers: [] },
      };
    }
    const pts = detail.monthlyCostSeries.map((pt) => ({
      month: pt.month,
      label: formatMonth(pt.month),
      shortLabel: isZh ? pt.labelZh : pt.labelEn,
      total: pt.labor + pt.rdManhour + pt.travel + pt.reimb,
      te: pt.travel + pt.reimb,
      laborRd: pt.labor + pt.rdManhour,
    }));
    const peakPt = pts.reduce(
      (best, p) => (p.total > best.total ? p : best),
      pts[0] ?? { month: '', label: '—', shortLabel: '—', total: 0, te: 0, laborRd: 0 },
    );
    const firstPt = pts[0];
    const latestPt = pts[pts.length - 1] ?? {
      month: '',
      label: '—',
      shortLabel: '—',
      total: 0,
      te: 0,
      laborRd: 0,
    };
    const spanText =
      firstPt && latestPt.month && firstPt.month !== latestPt.month
        ? `${firstPt.label}–${latestPt.label}`
        : latestPt.label;
    const activeMonths = pts.filter((p) => p.total > 0).length;
    const activeAvg = activeMonths > 0 ? detail.totalCostCny / activeMonths : 0;

    return {
      chartTitle: t.personDetailPage.monthlyCostTrend,
      answer: {
        segments: [
          {
            text: txt(`${spanText} 间共 `, `Across ${spanText}, `),
          },
          {
            text: txt(`${activeMonths} 个活跃产生月份`, `${activeMonths} active spend months`),
            driver: 'am',
          },
          {
            text: txt('，单月支出峰值落在 ', ' peaked in '),
          },
          {
            text: `${peakPt.label} (${formatCompactCurrency(peakPt.total)})`,
            driver: 'pk',
          },
          {
            text: txt(
              `，${latestPt.label} 最新单月支出 `,
              `, with ${latestPt.label} latest at `,
            ),
          },
          {
            text: formatCompactCurrency(latestPt.total),
            driver: 'lt',
          },
          { text: '。' },
        ],
        drivers: [
          {
            id: 'pk',
            label: txt(`峰值月 (${peakPt.shortLabel})`, `Peak (${peakPt.shortLabel})`),
            value: peakPt.total,
            formatted: formatCompactCurrency(peakPt.total),
            tone: 'bad',
          },
          {
            id: 'lt',
            label: txt(`${latestPt.shortLabel}单月成本`, `${latestPt.shortLabel} Cost`),
            value: latestPt.total,
            formatted: formatCompactCurrency(latestPt.total),
            tone: 'neutral',
          },
          {
            id: 'am',
            label: txt('活跃月均摊', 'Active Mo. Avg'),
            value: activeAvg,
            formatted: formatCompactCurrency(activeAvg),
            tone: 'good',
          },
        ],
      },
      followUps: [
        {
          id: 'peak-vs-avg',
          label: txt('峰值月比活跃均值偏离倍数', 'Peak vs. active monthly average'),
          answer: {
            segments: [
              {
                text: txt('峰值月支出为活跃月均值的 ', 'Peak month spend stands at '),
              },
              {
                text: `${activeAvg > 0 ? (peakPt.total / activeAvg).toFixed(2) : '0.00'}×`,
                driver: 'ratio',
              },
              {
                text: txt('，当月差旅报销占比 ', ', with T&E contributing '),
              },
              {
                text: formatCompactCurrency(peakPt.te),
                driver: 'pk-te',
              },
              { text: '。' },
            ],
            drivers: [
              {
                id: 'ratio',
                label: txt('峰值 / 均值倍数', 'Peak / Avg Ratio'),
                value: activeAvg > 0 ? peakPt.total / activeAvg : 0,
                formatted: `${activeAvg > 0 ? (peakPt.total / activeAvg).toFixed(2) : '0.00'}×`,
                tone: activeAvg > 0 && peakPt.total / activeAvg > 1.8 ? 'bad' : 'neutral',
              },
              {
                id: 'pk-te',
                label: txt('峰值月差旅报销', 'Peak Mo. T&E'),
                value: peakPt.te,
                formatted: formatCompactCurrency(peakPt.te),
                tone: 'neutral',
              },
              {
                id: 'pk-lr',
                label: txt('峰值月用工+工时', 'Peak Labor+R&D'),
                value: peakPt.laborRd,
                formatted: formatCompactCurrency(peakPt.laborRd),
                tone: 'good',
              },
            ],
          },
        },
        {
          id: 'latest-check',
          label: txt(`${latestPt.label} 最新成本构成快照`, `${latestPt.label} cost snapshot`),
          answer: {
            segments: [
              {
                text: txt(
                  `${latestPt.label} 用工与研发工时为 `,
                  `${latestPt.label} labor + R&D manhour reached `,
                ),
              },
              {
                text: formatCompactCurrency(latestPt.laborRd),
                driver: 'nlr',
              },
              {
                text: txt('，差旅与报销为 ', ' alongside T&E of '),
              },
              {
                text: formatCompactCurrency(latestPt.te),
                driver: 'nte',
              },
              { text: '。' },
            ],
            drivers: [
              {
                id: 'nlr',
                label: txt(`${latestPt.shortLabel}用工+工时`, `${latestPt.shortLabel} Labor+R&D`),
                value: latestPt.laborRd,
                formatted: formatCompactCurrency(latestPt.laborRd),
                tone: 'neutral',
              },
              {
                id: 'nte',
                label: txt(`${latestPt.shortLabel}差旅报销`, `${latestPt.shortLabel} T&E`),
                value: latestPt.te,
                formatted: formatCompactCurrency(latestPt.te),
                tone: 'good',
              },
              {
                id: 'ytd',
                label: t.personDetailPage.totalCost,
                value: detail.totalCostCny,
                formatted: formatCompactCurrency(detail.totalCostCny),
                tone: 'neutral',
              },
            ],
          },
        },
      ],
      askAiPrompt: txt(
        `分析 ${maskName(detail.displayName)} 在 ${spanText} 间的成本波峰月与差旅工时投向变化。`,
        `Explain ${maskName(detail.displayName)}'s monthly cost peaks and shifts across labor, R&D hours, and travel over ${spanText}.`,
      ),
    };
  }, [detail, formatCompactCurrency, formatMonth, isZh, maskName, t.personDetailPage]);
  const monthlyTrendAi = useChartAiInsight(monthlyTrendAiConfig);

  const allocatedRows = useMemo<AllocatedProjectRow[]>(() => {
    if (!detail) return [];
    return detail.allocatedProjects
      .filter((proj) =>
        isProjectAllowedByDataSource(
          { departmentKey: proj.departmentKey, salesSubDept: '' },
          effectivePermissions,
        ),
      )
      .map((proj) => {
        const statusMeta = getProjectStatusMeta(proj.feishuStatusKey);
        return {
          ...proj,
          statusLabel: isZh ? statusMeta.labelZh : statusMeta.labelEn,
          roleLabel: t.personDetailPage.projectRoles[proj.roleInProject],
          departmentLabel: getDepartmentLabel(proj.departmentKey),
        };
      });
  }, [detail, effectivePermissions, getDepartmentLabel, isZh, t.personDetailPage.projectRoles]);

  const allocatedColumns = useMemo<DataColumn<AllocatedProjectRow>[]>(
    () => [
      {
        key: 'contractNo',
        label: isZh ? '合同编号' : 'Contract No',
        sortable: true,
        render: (val) => {
          const code = String(val ?? '').trim();
          return (
            <EntityRelationValue
              entityType="project"
              entityId={code}
              label={code}
              className={styles.numCell}
            >
              {code ? <ContractField code={code} /> : undefined}
            </EntityRelationValue>
          );
        },
      },
      {
        key: 'name',
        label: isZh ? '项目名称' : 'Project Name',
        sortable: true,
        render: (_, proj) => (
          <EntityRelationValue
            entityType="project"
            entityId={proj.contractNo}
            label={proj.name}
          >
            <ProjectField name={proj.name} />
          </EntityRelationValue>
        ),
      },
      {
        key: 'statusLabel',
        label: isZh ? '飞书状态' : 'Status',
        sortable: true,
        render: (_, proj) => {
          const statusMeta = getProjectStatusMeta(proj.feishuStatusKey);
          const badgeProps = getStatusBadgeProps(statusMeta.tone);
          return (
            <Badge size="sm" pill dot {...badgeProps}>
              {proj.statusLabel}
            </Badge>
          );
        },
      },
      {
        key: 'roleLabel',
        label: isZh ? '项目角色' : 'Role',
        sortable: true,
      },
      {
        key: 'departmentLabel',
        label: t.personDetailPage.departmentLabel,
        sortable: true,
        render: (_, proj) => (
          <EntityRelationValue
            entityType="department"
            entityId={proj.departmentKey}
            label={proj.departmentLabel}
            sourceContext="people-cost"
          />
        ),
      },
      {
        key: 'contractAmountCny',
        label: t.projectsPage.contractAmount,
        sortable: true,
        numeric: true,
        render: (val) => formatCompactCurrency(Number(val)),
      },
      {
        key: 'actualCollectionCny',
        label: t.projectsPage.collected,
        sortable: true,
        numeric: true,
        render: (val) => formatCompactCurrency(Number(val)),
      },
      {
        key: 'personCostCny',
        label: isZh ? '归集成本' : 'Allocated Cost',
        sortable: true,
        numeric: true,
        render: (val) => formatCurrency(Number(val)),
      },
    ],
    [
      formatCompactCurrency,
      formatCurrency,
      isZh,
      t.personDetailPage.departmentLabel,
      t.projectsPage.collected,
      t.projectsPage.contractAmount,
    ],
  );

  const recentRecordRows = useMemo<RecentRecordRow[]>(() => {
    if (!detail || isRecordsDenied) return [];
    return detail.recentRecords
      .filter((rec) => {
        if (
          effectiveAuthzReady &&
          detailScope === 'scoped' &&
          recordsAllowedSet.size > 0 &&
          !recordsAllowedSet.has(rec.departmentKey)
        ) {
          return false;
        }
        if (effectiveAuthzReady && !allowPeriodExpenseDetail && rec.isPeriodExpense) return false;
        return true;
      })
      .map((rec) => ({
        ...rec,
        categoryLabel: getCategoryLabel(rec.categoryKey),
        costCenterLabel:
          rec.departmentKey === detail.departmentKey && detail.costCenter
            ? detail.costCenter
            : getDepartmentLabel(rec.departmentKey),
        summaryText: rec.notes || rec.subCategory || rec.counterparty || '—',
      }));
  }, [
    allowPeriodExpenseDetail,
    detail,
    detailScope,
    effectiveAuthzReady,
    getCategoryLabel,
    getDepartmentLabel,
    isRecordsDenied,
    recordsAllowedSet,
  ]);

  const recentRecordColumns = useMemo<DataColumn<RecentRecordRow>[]>(
    () => [
      {
        key: 'date',
        label: t.drilldown.columns.date,
        sortable: true,
        render: (val) => <span className={styles.numCell}>{String(val)}</span>,
      },
      {
        key: 'categoryLabel',
        label: t.drilldown.columns.category,
        sortable: true,
      },
      {
        key: 'costCenterLabel',
        label: t.personDetailPage.costCenterLabel,
        sortable: true,
        render: (val) => (
          <span className={styles.cellText} title={String(val)}>
            {String(val)}
          </span>
        ),
      },
      {
        key: 'projectName',
        label: t.drilldown.columns.project,
        sortable: true,
        render: (_, rec) => (
          <EntityRelationValue
            entityType="project"
            entityId={rec.contractNo}
            label={rec.projectName || rec.contractNo || ''}
            title={
              rec.contractNo && rec.projectName
                ? `${rec.projectName} (${rec.contractNo})`
                : rec.projectName || rec.contractNo || '—'
            }
            plainClassName={styles.cellText}
          >
            {rec.projectName ? (
              <ProjectField name={rec.projectName} />
            ) : rec.contractNo ? (
              <ContractField code={rec.contractNo} />
            ) : (
              '—'
            )}
          </EntityRelationValue>
        ),
      },
      {
        key: 'summaryText',
        label: isZh ? '摘要 / 备注' : 'Notes / Summary',
        sortable: true,
        render: (val) => (
          <span className={styles.notesCell} title={maskTooltip(String(val))}>
            {maskText(String(val))}
          </span>
        ),
      },
      {
        key: 'amountCny',
        label: t.drilldown.columns.amount,
        sortable: true,
        numeric: true,
        render: (val) => <Money value={Number(val)} compact={false} />,
      },
    ],
    [
      isZh,
      maskText,
      maskTooltip,
      t.drilldown.columns.amount,
      t.drilldown.columns.category,
      t.drilldown.columns.date,
      t.drilldown.columns.project,
      t.personDetailPage.costCenterLabel,
    ],
  );

  const subViewTabs = useMemo<Segment[]>(
    () => [
      {
        value: 'cost',
        label: isZh ? '成本与趋势' : 'Cost & Trend',
      },
      {
        value: 'projects',
        label: isZh ? '参与项目' : 'Projects',
        accessory: (
          <span className={styles.segCount}>{detail?.allocatedProjects.length ?? 0}</span>
        ),
      },
      {
        value: 'expenses',
        label: isZh ? '费用明细' : 'Expenses',
        accessory: (
          <span className={styles.segCount}>{isRecordsDenied ? 0 : recentRecordRows.length}</span>
        ),
      },
    ],
    [detail?.allocatedProjects.length, isRecordsDenied, isZh, recentRecordRows.length],
  );

  if (!detail) {
    return (
      <div className={styles.page}>
        <div className={styles.notFoundWrap}>
          <EmptyState
            icon={<Users size={22} strokeWidth={1.75} />}
            title={t.personDetailPage.notFoundTitle}
            action={
              <Button variant="primary" size="sm" onClick={closePersonDetail}>
                {personDetailReturnRoute === 'manager-efficiency'
                  ? t.personDetailPage.backToManagers
                  : personDetailReturnRoute === 'people-table'
                    ? t.personDetailPage.backToPeopleTable
                    : t.personDetailPage.notFoundAction}
              </Button>
            }
          />
        </div>
      </div>
    );
  }

  const hasPortfolio = detail.managedContractCny > 0;
  const travelAndReimbCny = detail.travelCostCny + detail.reimbCostCny;
  const directoryUser = wb.resolveDirectoryUser({
    userId: detail.userId,
    name: detail.displayName,
  });
  const baseDeptLabel = getDepartmentLabel(detail.departmentKey);
  const resolvedOrgLabel = (() => {
    const dirPath = (directoryUser?.departmentPath ?? [])
      .map((s) => s.trim())
      .filter(Boolean)
      .join(' / ');
    if (dirPath) return dirPath;
    const dirL1 = directoryUser?.l1DeptName?.trim();
    const dirL2 = directoryUser?.l2DeptName?.trim();
    if (dirL1 && dirL2 && dirL2 !== dirL1) return `${dirL1} / ${dirL2}`;
    if (dirL1) return dirL1;
    if (dirL2) return dirL2;
    const l2 = detail.l2DeptName?.trim();
    if (l2 && l2 !== '未标注' && l2 !== baseDeptLabel) {
      return `${baseDeptLabel} / ${l2}`;
    }
    return baseDeptLabel;
  })();
  const resolvedOrgTargetKey = (() => {
    const l2 = (directoryUser?.l2DeptName || detail.l2DeptName || '').trim();
    if (
      l2 &&
      l2 !== '未标注' &&
      l2 !== baseDeptLabel &&
      detail.departmentKey &&
      detail.departmentKey !== 'rd_period_pool'
    ) {
      return makeL2DepartmentKey(l2, detail.departmentKey);
    }
    return detail.departmentKey;
  })();
  const canOpenOrgDetail =
    Boolean(detail.departmentKey) && detail.departmentKey !== 'rd_period_pool';

  const costItems: Array<{ key: string; label: string; value: number }> = [
    { key: 'labor', label: t.personDetailPage.laborLabel, value: detail.laborCostCny },
    { key: 'rdManhour', label: t.personDetailPage.rdManhourLabel, value: detail.rdManhourCostCny },
    { key: 'travel', label: t.personDetailPage.travelLabel, value: detail.travelCostCny },
    { key: 'reimb', label: t.personDetailPage.reimbLabel, value: detail.reimbCostCny },
  ];

  const splitSegments: SplitSegment[] = costItems
    .filter((item) => item.value > 0)
    .map((item) => ({
      id: item.key,
      label: item.label,
      value: item.value,
    }));

  const pctShare = (value: number) =>
    detail.totalCostCny > 0 ? `${((value / detail.totalCostCny) * 100).toFixed(1)}%` : '0.0%';

  return (
    <div className={styles.page}>
      <div className={styles.layout}>
        <div className={styles.mainCol}>
          <header className={styles.docHeader}>
            <div className={styles.docHeaderRow}>
              <Avatar
                name={detail.displayName}
                src={directoryUser?.avatarUrl}
                masked={privacyMask}
                size="lg"
              />
              <div className={styles.docHeaderBody}>
                <h2
                  className={styles.personTitle}
                  data-pii={privacyMask ? 'person' : undefined}
                >
                  {maskName(detail.displayName)}
                </h2>
                <div className={styles.metaStrip}>
                  <EntityRelationValue
                    entityType="department"
                    entityId={canOpenOrgDetail ? resolvedOrgTargetKey : ''}
                    label={resolvedOrgLabel}
                    sourceContext="people-cost"
                    variant="unstyled"
                    linkClassName={styles.linkBtn}
                  >
                    <Badge size="sm" pill tone="neutral">
                      {resolvedOrgLabel}
                    </Badge>
                  </EntityRelationValue>
                  <span className={styles.metaSep} aria-hidden="true">
                    ·
                  </span>
                  <span className={styles.metaText}>
                    {t.personDetailPage.costCenterLabel}: {detail.costCenter || '—'}
                  </span>
                  <span className={styles.metaSep} aria-hidden="true">
                    ·
                  </span>
                  <div className={styles.roleList}>
                    {detail.roles.map((r) => (
                      <Badge key={r} size="sm" pill color={getRoleBadgeColor(r)} tone="neutral">
                        {t.personDetailPage.roleTags[r]}
                      </Badge>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </header>

          <section
            className={styles.metricsBand}
            data-cols={hasPortfolio ? '3' : '2'}
            aria-label={isZh ? '人员成本与经营指标' : 'Personnel cost and efficiency KPIs'}
          >
            <div className={styles.metricCell}>
              <span className={styles.metricLabel}>
                {isZh ? '总人力成本' : t.personDetailPage.totalCost}
              </span>
              <span className={styles.metricValue}>
                {formatCompactCurrency(detail.totalCostCny)}
              </span>
              <span className={styles.metricSub}>{formatCurrency(detail.totalCostCny)}</span>
            </div>

            <div className={styles.metricCell}>
              <span className={styles.metricLabel}>{t.peopleCostPage.laborCost}</span>
              <span className={styles.metricValue}>
                {formatCompactCurrency(detail.laborCostCny)}
              </span>
              <span className={styles.metricSub}>
                {pctShare(detail.laborCostCny)} · {formatCurrency(detail.laborCostCny)}
              </span>
            </div>

            <div className={styles.metricCell}>
              <span className={styles.metricLabel}>{t.peopleCostPage.rdManhourCost}</span>
              <span className={styles.metricValue}>
                {formatCompactCurrency(detail.rdManhourCostCny)}
              </span>
              <span className={styles.metricSub}>
                {pctShare(detail.rdManhourCostCny)} · {formatCurrency(detail.rdManhourCostCny)}
              </span>
            </div>

            <div className={styles.metricCell}>
              <span className={styles.metricLabel}>
                {isZh ? '差旅及报销' : t.personDetailPage.travelAndReimbCost}
              </span>
              <span className={styles.metricValue}>
                {formatCompactCurrency(travelAndReimbCny)}
              </span>
              <span className={styles.metricSub}>
                {t.personDetailPage.travelLabel} {formatCompactCurrency(detail.travelCostCny)} ·{' '}
                {t.personDetailPage.reimbLabel} {formatCompactCurrency(detail.reimbCostCny)}
              </span>
            </div>

            {hasPortfolio && (
              <>
                <div className={styles.metricCell}>
                  <span className={styles.metricLabel}>
                    {isZh ? '管理合同额' : t.personDetailPage.managedPortfolio}
                  </span>
                  <span className={styles.metricValue}>
                    {formatCompactCurrency(detail.managedContractCny)}
                  </span>
                  <span className={styles.metricSub}>
                    {detail.allocatedProjects.length} {isZh ? '个关联项目' : 'projects'}
                  </span>
                </div>

                <div className={styles.metricCell}>
                  <span className={styles.metricLabel}>
                    {isZh ? '回款率' : t.personDetailPage.collectionProgress}
                  </span>
                  <span
                    className={styles.metricValue}
                    data-tone={
                      detail.collectionRatePct >= 80
                        ? 'success'
                        : detail.collectionRatePct < 40
                          ? 'warning'
                          : undefined
                    }
                  >
                    {detail.collectionRatePct.toFixed(1)}%
                  </span>
                  <span className={styles.metricSub}>
                    {t.projectsPage.collected} {formatCompactCurrency(detail.managedCollectedCny)}
                  </span>
                </div>
              </>
            )}
          </section>

          <section
            className={styles.subViewSection}
            aria-label={isZh ? '人员明细视图' : 'Person details'}
          >
            <div className={styles.subViewTabsBar} data-testid="person-detail-tabs">
              <SegmentedControl
                label={isZh ? '人员子视图' : 'Person sub-view'}
                options={subViewTabs}
                value={activeTab}
                onValueChange={(next) => {
                  const nextTab = next as PersonDetailTab;
                  setTabState({ key: selectedPersonKey, tab: nextTab });
                  setRouteQueryParams(
                    { tab: nextTab === 'cost' ? null : nextTab },
                    { route: 'person-detail' },
                  );
                }}
              />
            </div>

            {activeTab === 'cost' && (
              <div className={styles.tabPanel}>
                <section className={styles.section}>
                  <div className={styles.sectionHead}>
                    <h2 className={styles.sectionTitle}>{t.personDetailPage.costBreakdownTitle}</h2>
                    <div className={styles.sectionActions}>
                      <span className={styles.sectionMeta}>{formatCurrency(detail.totalCostCny)}</span>
                      {detail.totalCostCny > 0 && <ChartAiTrigger {...costCompositionAi.triggerProps} />}
                    </div>
                  </div>

                  {detail.totalCostCny <= 0 ? (
                    <div className={styles.tabEmpty}>
                      <EmptyState title={t.personDetailPage.noRecordsEmpty} />
                    </div>
                  ) : (
                    <div className={styles.costBlock} data-bi-panel="true">
                      {splitSegments.length > 0 && (
                        <SplitBar
                          segments={splitSegments}
                          totalLabel={t.personDetailPage.totalCost}
                          locale={isZh ? 'zh-CN' : 'en-US'}
                          format={{ style: 'currency', currency: 'CNY', maximumFractionDigits: 0 }}
                          legend={false}
                          masked={privacyMask}
                        />
                      )}
                      <div className={styles.costRows}>
                        {costItems.map((item, idx) => {
                          const sharePct =
                            detail.totalCostCny > 0 ? (item.value / detail.totalCostCny) * 100 : 0;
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
                      <ChartAiDrawer
                        {...costCompositionAi.drawerProps}
                        renderChart={() => (
                          <div className={styles.costBlock}>
                            {splitSegments.length > 0 && (
                              <SplitBar
                                segments={splitSegments}
                                totalLabel={t.personDetailPage.totalCost}
                                locale={isZh ? 'zh-CN' : 'en-US'}
                                format={{ style: 'currency', currency: 'CNY', maximumFractionDigits: 0 }}
                                legend={false}
                                masked={privacyMask}
                              />
                            )}
                            <div className={styles.costRows}>
                              {costItems.map((item, idx) => {
                                const sharePct =
                                  detail.totalCostCny > 0 ? (item.value / detail.totalCostCny) * 100 : 0;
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
                        )}
                      />
                    </div>
                  )}
                </section>

                <section className={styles.section}>
                  <div className={styles.sectionHead}>
                    <h2 className={styles.sectionTitle}>{t.personDetailPage.monthlyCostTrend}</h2>
                    <div className={styles.sectionActions}>
                      <span className={styles.sectionMeta}>
                        {detail.monthlyCostSeries.length > 0
                          ? detail.monthlyCostSeries.length === 1
                            ? formatMonth(detail.monthlyCostSeries[0]!.month)
                            : `${formatMonth(detail.monthlyCostSeries[0]!.month)} – ${formatMonth(
                                detail.monthlyCostSeries[detail.monthlyCostSeries.length - 1]!.month,
                              )}`
                          : ''}
                      </span>
                      {monthlyChart.hasData && <ChartAiTrigger {...monthlyTrendAi.triggerProps} />}
                    </div>
                  </div>

                  {!monthlyChart.hasData ? (
                    <div className={styles.tabEmpty}>
                      <EmptyState title={t.personDetailPage.noRecordsEmpty} />
                    </div>
                  ) : (
                    <div className={styles.chartBlock} data-bi-panel="true">
                      <LineChart
                        data={monthlyChart.data}
                        series={monthlyChart.series}
                        label={t.personDetailPage.monthlyCostTrend}
                        categoryLabel={isZh ? '月份' : 'Month'}
                        height={196}
                        curve="smooth"
                        legend
                        formatTick={(v) => formatCompactCurrency(v)}
                        formatValue={(v) => formatCompactCurrency(v)}
                      />
                      <ChartAiDrawer
                        {...monthlyTrendAi.drawerProps}
                        renderChart={() => (
                          <div className={styles.chartBlock}>
                            <LineChart
                              data={monthlyChart.data}
                              series={monthlyChart.series}
                              label={t.personDetailPage.monthlyCostTrend}
                              categoryLabel={isZh ? '月份' : 'Month'}
                              height={196}
                              curve="smooth"
                              legend
                              formatTick={(v) => formatCompactCurrency(v)}
                              formatValue={(v) => formatCompactCurrency(v)}
                            />
                          </div>
                        )}
                      />
                    </div>
                  )}
                </section>
              </div>
            )}

            {activeTab === 'projects' && (
              <div className={styles.tabPanel}>
                {detail.allocatedProjects.length === 0 ? (
                  <div className={styles.tabEmpty}>
                    <EmptyState title={t.personDetailPage.noProjectsEmpty} />
                  </div>
                ) : (
                  <SortableDataTable
                    rows={allocatedRows}
                    columns={allocatedColumns}
                    rowKey="contractNo"
                    caption={t.personDetailPage.allocatedProjectsTitle}
                  />
                )}
              </div>
            )}

            {activeTab === 'expenses' && (
              <div className={styles.tabPanel}>
                {isRecordsDenied || recentRecordRows.length === 0 ? (
                  <div className={styles.tabEmpty}>
                    <EmptyState title={t.personDetailPage.noRecordsEmpty} />
                  </div>
                ) : (
                  <SortableDataTable
                    rows={recentRecordRows}
                    columns={recentRecordColumns}
                    rowKey="id"
                    caption={t.personDetailPage.recentRecordsTitle}
                  />
                )}
              </div>
            )}
          </section>
        </div>

        <aside
          className={styles.aside}
          aria-label={isZh ? '人员属性' : 'Person properties'}
        >
          <div className={styles.asideGroup}>
            <h2 className={styles.asideTitle}>{isZh ? '人员属性' : 'Properties'}</h2>
            <dl className={styles.attrs}>
              <div className={styles.attr}>
                <dt>{isZh ? '姓名' : 'Display Name'}</dt>
                <dd>
                  <PersonField name={detail.displayName} userId={detail.userId} showAvatar />
                </dd>
              </div>
              <div className={styles.attr}>
                <dt>{t.personDetailPage.departmentLabel}</dt>
                <dd>
                  <EntityRelationValue
                    entityType="department"
                    entityId={canOpenOrgDetail ? resolvedOrgTargetKey : ''}
                    label={resolvedOrgLabel}
                    sourceContext="people-cost"
                  />
                </dd>
              </div>
              <div className={styles.attr}>
                <dt>{t.personDetailPage.costCenterLabel}</dt>
                <dd>{detail.costCenter || '—'}</dd>
              </div>
              <div className={styles.attr}>
                <dt>{t.personDetailPage.rolesLabel}</dt>
                <dd>
                  {detail.roles.map((r) => t.personDetailPage.roleTags[r]).join(' · ')}
                </dd>
              </div>
              <div className={styles.attr}>
                <dt>{t.managerEfficiencyPage.activeProjects}</dt>
                <dd className={styles.numCell}>{detail.activeProjectCount}</dd>
              </div>

              {hasPortfolio && (
                <>
                  <div className={styles.attr}>
                    <dt>{t.personDetailPage.managedPortfolio}</dt>
                    <dd className={styles.numCell}>
                      {formatCompactCurrency(detail.managedContractCny)}
                    </dd>
                  </div>
                  <div className={styles.attr}>
                    <dt>{t.personDetailPage.avgBudgetBurn}</dt>
                    <dd className={styles.numCell}>
                      {detail.avgBudgetBurnPct !== null
                        ? `${detail.avgBudgetBurnPct.toFixed(1)}%`
                        : '—'}
                    </dd>
                  </div>
                  <div className={styles.attr}>
                    <dt>{t.personDetailPage.riskProjects}</dt>
                    <dd className={styles.numCell}>{detail.riskProjectCount}</dd>
                  </div>
                </>
              )}

              {detail.accountManagerMetrics && (
                <>
                  <div className={styles.attr}>
                    <dt>{t.managerEfficiencyPage.revenueTarget}</dt>
                    <dd className={styles.numCell}>
                      {formatCompactCurrency(detail.accountManagerMetrics.signedContractCny)}
                    </dd>
                  </div>
                  <div className={styles.attr}>
                    <dt>{t.personDetailPage.invoicedArLabel}</dt>
                    <dd className={styles.numCell}>
                      {formatCompactCurrency(detail.accountManagerMetrics.actualCollectionCny)}
                    </dd>
                  </div>
                  <div className={styles.attr}>
                    <dt>{t.personDetailPage.pendingContractLabel}</dt>
                    <dd className={styles.numCell}>
                      {formatCompactCurrency(detail.accountManagerMetrics.outflowCny)}
                    </dd>
                  </div>
                  <div className={styles.attr}>
                    <dt>{t.personDetailPage.collectionRateLabel}</dt>
                    <dd className={styles.numCell}>
                      {formatCompactCurrency(detail.accountManagerMetrics.netContributionCny, {
                        signed: true,
                      })}
                    </dd>
                  </div>
                  <div className={styles.attr}>
                    <dt>{t.personDetailPage.travelDaysLabel}</dt>
                    <dd className={styles.numCell}>
                      {detail.accountManagerMetrics.highRiskProjects}
                    </dd>
                  </div>
                </>
              )}
            </dl>
          </div>

          {detail.peerPeople.length > 0 && (
            <div className={styles.asideGroup}>
              <h2 className={styles.asideTitle}>
                {isZh ? '同部门协作人员' : 'Same-Department Peers'}
              </h2>
              <ScrollArea axis="vertical" className={styles.peerScrollArea}>
                <ul className={styles.peerList}>
                  {detail.peerPeople.map((peer) => (
                    <li key={peer.key}>
                      <EntityRelationValue
                        entityType="person"
                        entityId={peer.key}
                        label={peer.displayName}
                        sourceContext={personDetailReturnRoute}
                        variant="block"
                        className={styles.peerBtn}
                      >
                        <span
                          className={styles.peerName}
                          title={privacyMask ? undefined : peer.displayName}
                        >
                          <PersonField name={peer.displayName} userId={peer.userId} showAvatar />
                        </span>
                        <span className={styles.peerMeta}>
                          {t.personDetailPage.roleTags[peer.roles[0] ?? 'staff']}
                          {peer.totalCostCny > 0
                            ? ` · ${formatCompactCurrency(peer.totalCostCny)}`
                            : ''}
                        </span>
                      </EntityRelationValue>
                    </li>
                  ))}
                </ul>
              </ScrollArea>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}

export default PersonDetailPage;
