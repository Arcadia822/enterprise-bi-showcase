import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityHeatmap, type ActivityDay } from '@local-bi/ui-kit/arc/activity-heatmap/activity-heatmap.tsx';
import { Badge, type BadgeTone } from '@local-bi/ui-kit/arc/badge/badge.tsx';
import { DonutChart, type DonutChartDatum } from '@local-bi/ui-kit/arc/donut-chart/donut-chart.tsx';
import { EmptyState } from '@local-bi/ui-kit/arc/empty-state/empty-state.tsx';
import { EntityRelationValue } from '@local-bi/ui-kit/arc/entity-relation';
import { LineChart, type LineChartDatum, type LineChartSeries } from '@local-bi/ui-kit/arc/line-chart/line-chart.tsx';
import { SankeyFlow, type SankeyLink, type SankeyNode } from '@local-bi/ui-kit/arc/sankey-flow/sankey-flow.tsx';
import { ScrollArea } from '@local-bi/ui-kit/arc/scroll-area';
import SegmentedControl from '@local-bi/ui-kit/arc/segmented-control/segmented-control.tsx';
import { SortableDataTable, type DataColumn } from '@local-bi/ui-kit/arc/sortable-data-table/sortable-data-table.tsx';
import { SplitBar, type SplitSegment } from '@local-bi/ui-kit/arc/split-bar/split-bar.tsx';
import { MrrWaterfall, RevenueGlobe, type WaterfallData, type WaterfallLabels } from '@local-bi/ui-kit/arc/blocks';
import { computeDateRangePreset, isValidIsoDate } from '@local-bi/ui-kit/arc/date-range-picker/utils';
import { resolveCashflowItem } from '../../contracts/domain-taxonomy.ts';
import { DashboardGrid, GridPanel } from '../components/workbench/DashboardGrid.tsx';
import { DataFreshnessPill } from '../components/workbench/DataFreshnessPill.tsx';
import { FilterBar } from '../components/workbench/FilterBar.tsx';
import {
  ChartAiDrawer,
  ChartAiTrigger,
  useChartAiInsight,
  type ChartAiConfig,
} from '../components/workbench/ChartAiInsight.tsx';
import {
  ContractField,
  Money,
  ProjectField,
} from '../components/workbench/SensitiveValue.tsx';
import { useWorkbench } from '../context/workbench-context.tsx';
import {
  getGlobalOverviewSnapshot,
  getMonthsForTimeRange,
  getProjectStatusMeta,
  resolveDepartmentScope,
} from '../data/selectors.ts';
import type { DepartmentKey, ProjectItem, SpendCategoryKey } from '../data/types.ts';
import { NOVAPULSE_GLOBE_CURRENCY, buildGlobeDataset } from '../data/globe-data.ts';
import { useI18n } from '../i18n/context.tsx';
import {
  clampDepartmentScope,
  getAllowedL1KeysFromScope,
  isProjectAllowedByDataSource,
} from '../lib/permissions-scope.ts';
import { obfuscateMoney } from '../lib/privacy-mask.ts';
import styles from './OverviewPage.module.css';

type DeptBarMetric = 'spend' | 'collection';

type RiskProjectRow = ProjectItem & Record<string, unknown>;

export function OverviewPage() {
  const {
    role,
    departmentScope,
    setDepartmentScope,
    datasetDateBounds,
    openDrilldown,
    dataset,
    departmentOptions,
    getDepartmentLabel,
    effectivePermissions,
    route,
    locationSearch,
    setRouteQueryParams,
  } = useWorkbench();
  const {
    locale,
    t,
    privacyMask,
    maskTooltip,
    formatCompactCurrency,
    formatDate,
    formatMonth,
    getCategoryLabel,
  } = useI18n();
  const isZh = locale === 'zh';
  const txt = (zh: string, en: string) => (isZh ? zh : en);

  const latestBusinessDay =
    dataset.meta.latestBusinessDay ||
    dataset.meta.snapshotDate ||
    dataset.meta.availableDates[dataset.meta.availableDates.length - 1] ||
    '';

  const parseOverviewQuery = (search: string) => {
    const params = new URLSearchParams(search);
    const nextDeptMetric: DeptBarMetric =
      params.get('deptMetric') === 'collection' ? 'collection' : 'spend';
    const nextHmMetric: 'count' | 'volume' =
      params.get('hmMetric') === 'volume' ? 'volume' : 'count';
    const rawHmDate = params.get('hmDate')?.trim() || '';
    const nextHmDate = isValidIsoDate(rawHmDate) ? rawHmDate : null;
    return { deptMetric: nextDeptMetric, hmMetric: nextHmMetric, hmDate: nextHmDate };
  };
  const initialOverviewQuery = parseOverviewQuery(locationSearch);
  const [deptBarMetric, setDeptBarMetric] = useState<DeptBarMetric>(initialOverviewQuery.deptMetric);
  const [heatmapMetric, setHeatmapMetric] = useState<'count' | 'volume'>(initialOverviewQuery.hmMetric);
  const [selectedHeatmapDate, setSelectedHeatmapDate] = useState<string | null>(
    () => initialOverviewQuery.hmDate ?? (latestBusinessDay || null),
  );
  const lastOverviewSigRef = useRef<string>(
    JSON.stringify([
      initialOverviewQuery.deptMetric,
      initialOverviewQuery.hmMetric,
      initialOverviewQuery.hmDate ?? '',
    ]),
  );

  useEffect(() => {
    if (route !== 'overview') return;
    const parsed = parseOverviewQuery(locationSearch);
    const sig = JSON.stringify([parsed.deptMetric, parsed.hmMetric, parsed.hmDate ?? '']);
    if (sig === lastOverviewSigRef.current) return;
    lastOverviewSigRef.current = sig;
    setDeptBarMetric(parsed.deptMetric);
    setHeatmapMetric(parsed.hmMetric);
    setSelectedHeatmapDate(parsed.hmDate ?? (latestBusinessDay || null));
  }, [latestBusinessDay, locationSearch, route]);

  useEffect(() => {
    const hmDateParam =
      selectedHeatmapDate && selectedHeatmapDate !== latestBusinessDay ? selectedHeatmapDate : null;
    const sig = JSON.stringify([deptBarMetric, heatmapMetric, hmDateParam ?? '']);
    if (sig === lastOverviewSigRef.current) return;
    lastOverviewSigRef.current = sig;
    setRouteQueryParams(
      {
        deptMetric: deptBarMetric === 'spend' ? null : deptBarMetric,
        hmMetric: heatmapMetric === 'count' ? null : heatmapMetric,
        hmDate: hmDateParam,
      },
      { route: 'overview' },
    );
  }, [deptBarMetric, heatmapMetric, latestBusinessDay, selectedHeatmapDate, setRouteQueryParams]);

  useEffect(() => {
    if (!selectedHeatmapDate && latestBusinessDay) {
      setSelectedHeatmapDate(latestBusinessDay);
    }
  }, [latestBusinessDay, selectedHeatmapDate]);

  const deptSegmentOptions = useMemo(() => [...departmentOptions], [departmentOptions]);

  const allowedL1Keys = useMemo(
    () => getAllowedL1KeysFromScope(departmentOptions, effectivePermissions, 'overview'),
    [departmentOptions, effectivePermissions],
  );
  const effectiveDept: DepartmentKey | 'all' = useMemo(
    () =>
      clampDepartmentScope(departmentScope, departmentOptions, effectivePermissions, 'overview'),
    [departmentOptions, departmentScope, effectivePermissions],
  );
  const allowedDepts = useMemo(
    () => resolveDepartmentScope(role, effectiveDept, dataset, allowedL1Keys),
    [allowedL1Keys, dataset, effectiveDept, role],
  );

  const snapshot = useMemo(
    () =>
      getGlobalOverviewSnapshot({
        departmentKey: effectiveDept,
        role,
        includePeriodExpense: false,
        locale,
        dataset,
      }),
    [effectiveDept, role, locale, dataset],
  );

  const ytdMonths = useMemo(() => {
    const months = getMonthsForTimeRange('ytd', dataset);
    if (months.length > 0) return months;
    return snapshot.monthlySeries.map((pt) => pt.month).filter(Boolean);
  }, [dataset, snapshot.monthlySeries]);

  const ytdMonthSet = useMemo(() => new Set(ytdMonths), [ytdMonths]);

  const firstMonth = ytdMonths[0] ?? '';
  const lastMonth =
    ytdMonths[ytdMonths.length - 1] ?? dataset.meta.currentMonth ?? '';

  const ytdRange = useMemo(() => {
    if (isValidIsoDate(datasetDateBounds.referenceDate)) {
      return computeDateRangePreset(
        'ytd',
        datasetDateBounds.referenceDate,
        datasetDateBounds.minDate || undefined,
        datasetDateBounds.maxDate || undefined,
      );
    }
    return {
      startDate: firstMonth ? `${firstMonth}-01` : '',
      endDate: latestBusinessDay || '',
    };
  }, [datasetDateBounds, firstMonth, latestBusinessDay]);

  const ytdStartDate = ytdRange.startDate || '';
  const ytdEndDate = ytdRange.endDate || latestBusinessDay || '';

  const globeDataset = useMemo(
    () =>
      buildGlobeDataset(dataset, {
        startDate: ytdStartDate || undefined,
        endDate: ytdEndDate || undefined,
      }),
    [dataset, ytdEndDate, ytdStartDate],
  );

  const periodRangeLabel = useMemo(() => {
    if (firstMonth && lastMonth && firstMonth !== lastMonth) {
      return `${firstMonth} ~ ${lastMonth}`;
    }
    return lastMonth || txt('本年至今', 'YTD');
  }, [firstMonth, lastMonth, isZh]);

  const latestDayLabel = latestBusinessDay
    ? formatDate(latestBusinessDay)
    : txt('最新业务日', 'Latest Day');

  const isDatasetEmpty =
    dataset.departments.length === 0 &&
    (dataset.dailyCashflowSummary?.length ?? 0) === 0 &&
    dataset.records.length === 0;

  const contractHealth = useMemo(() => {
    const allowedSet = new Set(allowedDepts);
    const scopedProjects = dataset.projects.filter(
      (p) => allowedSet.size === 0 || allowedSet.has(p.departmentKey),
    );
    const totalContract = scopedProjects.reduce((s, p) => s + p.contractAmountCny, 0);
    const totalCollected = scopedProjects.reduce((s, p) => s + p.actualCollectionCny, 0);
    const activeCount = scopedProjects.filter(
      (p) => p.statusKey === 'in_progress' || p.statusKey === 'ongoing_service',
    ).length;
    const riskCount = scopedProjects.filter(
      (p) => p.advanceGapCny > 100000 || (p.budgetBurnPct !== null && p.budgetBurnPct > 100),
    ).length;
    const collectionRatePct = totalContract > 0 ? (totalCollected / totalContract) * 100 : 0;
    const cashCoveragePct =
      snapshot.ytdSpendCny > 0 ? (snapshot.ytdCollectionCny / snapshot.ytdSpendCny) * 100 : 0;

    return {
      projectCount: scopedProjects.length,
      activeCount,
      riskCount,
      totalContract,
      totalCollected,
      collectionRatePct,
      cashCoveragePct,
    };
  }, [allowedDepts, dataset.projects, snapshot.ytdCollectionCny, snapshot.ytdSpendCny]);

  const monthlySeriesMeta = useMemo<LineChartSeries[]>(
    () => [
      {
        key: 'collection',
        label: t.categories.actual_collection,
        color: 'var(--success)',
        area: true,
      },
      {
        key: 'spend',
        label: t.directions.outflow,
        color: 'var(--danger)',
        area: false,
      },
      {
        key: 'net',
        label: t.kpi.netCashflow,
        color: 'var(--accent)',
        dashed: true,
        area: false,
      },
    ],
    [t],
  );

  const monthlyLineData = useMemo<LineChartDatum[]>(
    () =>
      snapshot.monthlySeries.map((pt) => ({
        key: pt.month,
        label: formatMonth(pt.month),
        axisLabel: isZh ? pt.labelZh : pt.labelEn,
        values: {
          collection: pt.collectionCny,
          spend: pt.spendCny,
          net: pt.netCashflowCny,
        },
      })),
    [snapshot.monthlySeries, formatMonth, isZh],
  );

  const cumulativeSeriesMeta = useMemo<LineChartSeries[]>(
    () => [
      {
        key: 'cumCollection',
        label: txt('累计回款', 'Cum. Receipts'),
        color: 'var(--success)',
        area: true,
      },
      {
        key: 'cumSpend',
        label: txt('累计支出', 'Cum. Spend'),
        color: 'var(--danger)',
        area: false,
      },
      {
        key: 'cumNet',
        label: txt('累计净流', 'Cum. Net'),
        color: 'var(--series-1)',
        area: true,
      },
    ],
    [isZh],
  );

  const cumulativeLineData = useMemo<LineChartDatum[]>(
    () =>
      snapshot.cumulativeCurve.map((pt) => ({
        key: pt.month,
        label: formatMonth(pt.month),
        axisLabel: isZh ? pt.labelZh : pt.labelEn,
        values: {
          cumCollection: pt.cumulativeCollectionCny,
          cumSpend: pt.cumulativeSpendCny,
          cumNet: pt.cumulativeNetCny,
        },
      })),
    [snapshot.cumulativeCurve, formatMonth, isZh],
  );

  const latestMonthPoint = snapshot.monthlySeries[snapshot.monthlySeries.length - 1] ?? null;
  const latestMonthShort = latestMonthPoint
    ? isZh
      ? latestMonthPoint.labelZh
      : latestMonthPoint.labelEn
    : txt('当月', 'Latest');
  const peakSpendMonth = useMemo(() => {
    if (!snapshot.monthlySeries.length) return null;
    return snapshot.monthlySeries.reduce((best, item) =>
      item.spendCny > best.spendCny ? item : best,
    );
  }, [snapshot.monthlySeries]);

  const deptDonutData = useMemo<DonutChartDatum[]>(
    () =>
      snapshot.byDepartment
        .map((d) => ({
          key: d.departmentKey,
          label: isZh ? d.nameZh : d.nameEn,
          value: Math.max(
            0,
            Math.round(deptBarMetric === 'spend' ? d.totalSpendCny : d.collectionCny),
          ),
        }))
        .filter((d) => d.value > 0),
    [snapshot.byDepartment, deptBarMetric, isZh],
  );

  const waterfallLabels = useMemo<WaterfallLabels>(
    () => ({
      periodLabel: txt('统计周期', 'Period'),
      unitGroupLabel: txt('数值单位', 'Unit'),
      srStep: txt('现金流构成项', 'Step'),
      srAmount: txt('金额', 'Amount'),
      srCount: txt('分项数', 'Items'),
    }),
    [isZh],
  );

  const waterfallData = useMemo<WaterfallData>(() => {
    const r2 = (n: number) => Math.round(n * 100) / 100;
    const catTotals = new Map<SpendCategoryKey, number>();

    for (const pt of snapshot.monthlySeries) {
      for (const [rawKey, rawVal] of Object.entries(pt.byCategory)) {
        const val = Number(rawVal ?? 0);
        if (val <= 0) continue;
        const key = rawKey as SpendCategoryKey;
        catTotals.set(key, (catTotals.get(key) ?? 0) + val);
      }
    }

    const buildEntries = (keys: SpendCategoryKey[], detailFallback: (k: SpendCategoryKey) => string) =>
      keys
        .map((key) => ({
          key,
          name: getCategoryLabel(key),
          detail: detailFallback(key),
          amount: r2(catTotals.get(key) ?? 0),
        }))
        .filter((e) => e.amount > 0)
        .sort((a, b) => b.amount - a.amount);

    const laborKeys: SpendCategoryKey[] = [];
    const procOutsourceKeys: SpendCategoryKey[] = [];
    const rdKeys: SpendCategoryKey[] = [];
    const travelKeys: SpendCategoryKey[] = [];
    const taxAmortKeys: SpendCategoryKey[] = [];

    for (const key of catTotals.keys()) {
      if (key === 'actual_collection' || key === 'planned_collection' || key === 'corp_reserved') {
        continue;
      }
      if (key === 'rd_manhour') {
        rdKeys.push(key);
        continue;
      }
      try {
        const spec = resolveCashflowItem(key);
        if (spec.outflowBucket === 'exp_labor') {
          laborKeys.push(key);
        } else if (spec.outflowBucket === 'exp_proc' || spec.outflowBucket === 'exp_outsource') {
          procOutsourceKeys.push(key);
        } else if (spec.outflowBucket === 'exp_reimb') {
          travelKeys.push(key);
        } else if (spec.outflowBucket === 'exp_tax_amort') {
          taxAmortKeys.push(key);
        }
      } catch {
        procOutsourceKeys.push(key);
      }
    }

    const sumKeys = (keys: SpendCategoryKey[]) =>
      r2(keys.reduce((s, k) => s + (catTotals.get(k) ?? 0), 0));

    const laborAndSev = sumKeys(laborKeys);
    const procAndOutsource = sumKeys(procOutsourceKeys);
    const rdManhour = sumKeys(rdKeys);
    const travelAndReimb = sumKeys(travelKeys);
    const taxAndAmort = sumKeys(taxAmortKeys);
    const officeAmort = catTotals.get('office_amort') ?? 0;

    const laborEntries = buildEntries(laborKeys, (k) =>
      k === 'labor' ? txt('薪资社保与公积金', 'Base payroll') : getCategoryLabel(k),
    );
    const procEntries = buildEntries(procOutsourceKeys, (k) => getCategoryLabel(k));
    const rdEntries = buildEntries(rdKeys, () => txt('研发工时分摊占用', 'R&D allocation'));
    const travelEntries = buildEntries(travelKeys, (k) => getCategoryLabel(k));
    const taxEntries = buildEntries(taxAmortKeys, (k) => getCategoryLabel(k));

    const deptReceiptEntries = snapshot.byDepartment
      .filter((d) => d.collectionCny > 0)
      .map((d) => ({
        key: d.departmentKey,
        name: isZh ? d.nameZh : d.nameEn,
        detail: txt('实际回款流入', 'Actual receipts'),
        amount: r2(d.collectionCny),
      }));

    const deptNetEntries = snapshot.byDepartment.map((d) => ({
      key: d.departmentKey,
      name: isZh ? d.nameZh : d.nameEn,
      detail: txt(
        `回款 ${formatCompactCurrency(d.collectionCny)} · 支出 ${formatCompactCurrency(d.totalSpendCny)}`,
        `In ${formatCompactCurrency(d.collectionCny)} · Out ${formatCompactCurrency(d.totalSpendCny)}`,
      ),
      amount: r2(d.netCashflowCny),
    }));

    const steps: WaterfallData['steps'] = [
      {
        id: 'ytd_collection',
        name: txt('累计实际回款', 'YTD Receipts'),
        axis: txt('实际回款', 'Receipts'),
        short: txt('回款', 'In'),
        tone: 'total',
        amount: r2(snapshot.ytdCollectionCny),
        count: deptReceiptEntries.length,
        meta: txt('个核算部门', 'departments'),
        entries: deptReceiptEntries,
      },
      {
        id: 'labor_sev',
        name: txt('用工与补偿成本', 'Labor & Severance'),
        axis: txt('用工成本', 'Labor'),
        short: txt('用工', 'Labor'),
        tone: 'loss',
        amount: laborAndSev,
        count: laborEntries.length,
        meta: txt('项人力科目', 'labor items'),
        entries: laborEntries,
      },
      {
        id: 'procurement_outsource',
        name: txt('项目采购与外包', 'Procurement & Outsource'),
        axis: txt('采购外包', 'Proc/Out'),
        short: txt('采购', 'Proc.'),
        tone: 'loss',
        amount: procAndOutsource,
        count: procEntries.length,
        meta: txt('项采购外包', 'categories'),
        entries: procEntries,
      },
      {
        id: 'rd_manhour',
        name: getCategoryLabel('rd_manhour'),
        axis: txt('产研工时', 'R&D'),
        short: txt('产研', 'R&D'),
        tone: 'loss',
        amount: rdManhour,
        count: snapshot.byDepartment.filter((d) => d.laborCny > 0).length,
        meta: txt('个关联部门', 'departments'),
        entries: rdEntries,
      },
      {
        id: 'travel_reimb',
        name: txt('直付差旅与报销', 'Travel & Reimb'),
        axis: txt('差旅报销', 'Travel'),
        short: txt('差旅', 'Travel'),
        tone: 'loss',
        amount: travelAndReimb,
        count: travelEntries.length,
        meta: txt('项差旅科目', 'travel items'),
        entries: travelEntries,
      },
      {
        id: 'output_vat',
        name:
          officeAmort > 0
            ? txt('税费与办公摊销', 'Tax & Office Amort')
            : getCategoryLabel('output_vat'),
        axis: officeAmort > 0 ? txt('税费摊销', 'Tax/Amort') : txt('销项税', 'VAT'),
        short: officeAmort > 0 ? txt('税摊', 'Tax') : txt('税费', 'VAT'),
        tone: 'loss',
        amount: taxAndAmort,
        count: taxEntries.length,
        meta: txt('项税费与摊销', 'tax & amort items'),
        entries: taxEntries,
      },
      {
        id: 'net_cashflow',
        name: t.kpi.netCashflow,
        axis: txt('净现金流', 'Net Flow'),
        short: txt('净流', 'Net'),
        tone: 'total',
        amount: r2(snapshot.ytdNetCashflowCny),
        count: deptNetEntries.length,
        meta: txt('个部门净额汇总', 'departments'),
        entries: deptNetEntries,
      },
    ];

    const ytdRate =
      snapshot.ytdSpendCny > 0 ? (snapshot.ytdCollectionCny / snapshot.ytdSpendCny) * 100 : 0;

    return {
      title: txt('YTD 现金流收支构成桥', 'YTD Cashflow Constitution Bridge'),
      subtitle: '',
      headlineLabel: txt('YTD 运营净现金流', 'YTD Operating Net Cashflow'),
      headlineValue: r2(snapshot.ytdNetCashflowCny),
      deltaValue: latestMonthPoint ? r2(latestMonthPoint.netCashflowCny) : undefined,
      deltaLabel: latestMonthPoint
        ? txt(`${latestMonthShort}单月净流`, `${latestMonthShort} net cashflow`)
        : '',
      currency: '¥',
      unitLabel: '¥',
      pctLabel: '%',
      selectHint: txt('点击任意柱条查看分项构成', 'Select any bar to inspect breakdown'),
      keepHint: txt('点击柱条固定当前分项明细', 'Click bar to pin breakdown'),
      stats: [
        {
          label: txt('累计实际回款', 'YTD Receipts'),
          value: Math.round((snapshot.ytdCollectionCny / 10000) * 10) / 10,
          prefix: '¥',
          suffix: isZh ? '万' : 'w',
          decimals: 1,
        },
        {
          label: txt('累计支出占用', 'YTD Spend'),
          value: Math.round((snapshot.ytdSpendCny / 10000) * 10) / 10,
          prefix: '¥',
          suffix: isZh ? '万' : 'w',
          decimals: 1,
        },
        {
          label: txt('回款覆盖率', 'Cash Coverage'),
          value: Math.round(ytdRate * 10) / 10,
          suffix: '%',
          decimals: 1,
        },
      ],
      steps,
    };
  }, [
    formatCompactCurrency,
    getCategoryLabel,
    isZh,
    latestMonthPoint,
    latestMonthShort,
    snapshot,
    t.kpi.netCashflow,
  ]);

  const deptRowsWithRatio = useMemo(() => {
    const maxScale = Math.max(
      1,
      ...snapshot.byDepartment.map((d) => Math.max(d.collectionCny, d.totalSpendCny)),
    );
    return snapshot.byDepartment.map((d) => ({
      ...d,
      ratio: Math.min(100, Math.round((Math.max(d.collectionCny, d.totalSpendCny) / maxScale) * 100)),
    }));
  }, [snapshot.byDepartment]);

  const categoryDonutData = useMemo<DonutChartDatum[]>(
    () =>
      snapshot.categoryDonutData.map((d) => ({
        key: d.key,
        label: d.label,
        value: Math.round(d.value),
      })),
    [snapshot.categoryDonutData],
  );

  const splitSegments = useMemo<SplitSegment[]>(() => {
    if (!snapshot.spendMix.length) return [];
    const top4 = snapshot.spendMix.slice(0, 4);
    const rest = snapshot.spendMix.slice(4);
    const list: SplitSegment[] = top4.map((item) => ({
      id: item.categoryKey,
      label: getCategoryLabel(item.categoryKey),
      value: Math.round(item.amountCny),
    }));
    const restVal = rest.reduce((s, r) => s + r.amountCny, 0);
    if (restVal > 0) {
      list.push({
        id: '__other',
        label: txt('其他分项', 'Other'),
        value: Math.round(restVal),
      });
    }
    return list;
  }, [snapshot.spendMix, getCategoryLabel, isZh]);

  const topSpendCategory = snapshot.spendMix[0] ?? null;

  const riskProjects = useMemo<RiskProjectRow[]>(
    () =>
      snapshot.topRiskProjects
        .filter((p) => isProjectAllowedByDataSource(p, effectivePermissions))
        .map((p) => ({ ...p })),
    [effectivePermissions, snapshot.topRiskProjects],
  );

  const riskColumns = useMemo<DataColumn<RiskProjectRow>[]>(
    () => [
      {
        key: 'contractNo',
        label: txt('合同号', 'Contract'),
        sortable: true,
        render: (val) => (
          <EntityRelationValue
            entityType="project"
            entityId={String(val || '')}
            label={String(val || '')}
            className={styles.numMuted}
          >
            <ContractField code={String(val)} />
          </EntityRelationValue>
        ),
      },
      {
        key: 'name',
        label: txt('项目名称', 'Project'),
        sortable: true,
        render: (_, row) => (
          <EntityRelationValue
            entityType="project"
            entityId={row.contractNo}
            label={row.name}
            className={styles.projectName}
          >
            <ProjectField name={row.name} />
          </EntityRelationValue>
        ),
      },
      {
        key: 'client',
        label: txt('客户名称', 'Client'),
        sortable: true,
        render: (_, row) =>
          row.client ? (
            <EntityRelationValue
              entityType="client"
              entityId={row.client}
              label={row.client}
              sourceContext="overview"
              className={styles.numMuted}
              style={{ maxWidth: '180px' }}
            >
              <ProjectField name={row.client} />
            </EntityRelationValue>
          ) : (
            <span className={styles.numMuted}>—</span>
          ),
      },
      {
        key: 'departmentKey',
        label: t.drilldown.columns.department,
        sortable: true,
        render: (val) => {
          const deptKey = val as DepartmentKey;
          const deptLabel = getDepartmentLabel(deptKey);
          return (
            <EntityRelationValue
              entityType="department"
              entityId={deptKey}
              label={deptLabel}
              sourceContext="overview"
              className={styles.numMuted}
            />
          );
        },
      },
      {
        key: 'statusLabelZh',
        label: txt('状态', 'Status'),
        sortable: true,
        render: (_, row) => {
          const meta = getProjectStatusMeta(row.statusLabelZh);
          const tone: BadgeTone =
            meta.tone === 'green' || meta.tone === 'teal'
              ? 'success'
              : meta.tone === 'amber'
                ? 'warning'
                : meta.tone === 'rose'
                  ? 'danger'
                  : meta.tone === 'sky'
                    ? 'info'
                    : 'neutral';
          return (
            <Badge size="sm" tone={tone}>
              {isZh ? meta.labelZh : meta.labelEn}
            </Badge>
          );
        },
      },
      {
        key: 'contractAmountCny',
        label: t.kpi.contractValue,
        numeric: true,
        sortable: true,
        render: (val) => (
          <span className={styles.numMuted}>{formatCompactCurrency(Number(val))}</span>
        ),
      },
      {
        key: 'actualCollectionCny',
        label: t.projectsPage.collected,
        numeric: true,
        sortable: true,
        render: (val) => (
          <span className={styles.numCell}>{formatCompactCurrency(Number(val))}</span>
        ),
      },
      {
        key: 'actualSpendCny',
        label: t.projectsPage.spend,
        numeric: true,
        sortable: true,
        render: (val) => (
          <span className={styles.numCell}>{formatCompactCurrency(Number(val))}</span>
        ),
      },
      {
        key: 'advanceGapCny',
        label: t.kpi.advanceGap,
        numeric: true,
        sortable: true,
        render: (val) => {
          const num = Number(val);
          const cls = num > 150000 ? styles.gapHigh : num > 0 ? styles.gapMid : styles.gapOk;
          return <span className={cls}>{formatCompactCurrency(num, { signed: true })}</span>;
        },
      },
      {
        key: 'budgetBurnPct',
        label: t.kpi.budgetBurn,
        numeric: true,
        sortable: true,
        render: (val) => {
          if (val == null) return <span className={styles.numMuted}>-</span>;
          const pct = Number(val);
          return (
            <span className={styles.burnCell}>
              <span>{pct.toFixed(1)}%</span>
              {pct > 100 && (
                <Badge size="sm" tone="danger">
                  {t.projectsPage.overBudgetBadge}
                </Badge>
              )}
            </span>
          );
        },
      },
    ],
    [t, isZh, formatCompactCurrency, getDepartmentLabel],
  );

  const monthlyTrendAiConfig = useMemo<ChartAiConfig>(() => {
    const peakCollectionMonth = snapshot.monthlySeries.length
      ? snapshot.monthlySeries.reduce((best, item) =>
          item.collectionCny > best.collectionCny ? item : best,
        )
      : null;
    const scopeLabel =
      effectiveDept === 'all' ? txt('全公司', 'All departments') : getDepartmentLabel(effectiveDept);
    const latestNet = latestMonthPoint?.netCashflowCny ?? snapshot.ytdNetCashflowCny;
    const peakSpendLabel = peakSpendMonth
      ? isZh
        ? peakSpendMonth.labelZh
        : peakSpendMonth.labelEn
      : '—';
    const peakCollLabel = peakCollectionMonth
      ? isZh
        ? peakCollectionMonth.labelZh
        : peakCollectionMonth.labelEn
      : '—';

    return {
      chartTitle: t.overview.monthlyTrendTitle,
      answer: {
        segments: [
          {
            text: txt(
              `${scopeLabel} ${latestMonthShort}单月净现金流录得 `,
              `${scopeLabel} ${latestMonthShort} net cashflow reached `,
            ),
          },
          {
            text: formatCompactCurrency(latestNet, { signed: true }),
            driver: 'latest-net',
          },
          {
            text: txt('；支出峰值出现在 ', '; peak spend occurred in '),
          },
          {
            text: `${peakSpendLabel} (${formatCompactCurrency(peakSpendMonth?.spendCny ?? 0)})`,
            driver: 'peak-spend',
          },
          {
            text: txt('，而回款峰值位于 ', ' while collection peaked in '),
          },
          {
            text: `${peakCollLabel} (${formatCompactCurrency(peakCollectionMonth?.collectionCny ?? 0)})`,
            driver: 'peak-coll',
          },
          {
            text: txt('，呈现典型的交付开支前置与回款后置错配。', ', showing front-loaded delivery cost vs. lagged collection.'),
          },
        ],
        drivers: [
          {
            id: 'latest-net',
            label: txt(`${latestMonthShort}单月净流`, `${latestMonthShort} Net Flow`),
            value: latestNet,
            formatted: formatCompactCurrency(latestNet, { signed: true }),
            tone: latestNet >= 0 ? 'good' : 'bad',
          },
          {
            id: 'peak-spend',
            label: txt(`支出峰值 (${peakSpendLabel})`, `Peak Spend (${peakSpendLabel})`),
            value: peakSpendMonth?.spendCny ?? 0,
            formatted: formatCompactCurrency(peakSpendMonth?.spendCny ?? 0),
            tone: 'bad',
          },
          {
            id: 'peak-coll',
            label: txt(`回款峰值 (${peakCollLabel})`, `Peak Coll. (${peakCollLabel})`),
            value: peakCollectionMonth?.collectionCny ?? 0,
            formatted: formatCompactCurrency(peakCollectionMonth?.collectionCny ?? 0),
            tone: 'good',
          },
        ],
      },
      followUps: [
        {
          id: 'coverage',
          label: txt('单月净流与覆盖度拆解', 'Monthly coverage & gap'),
          answer: {
            segments: [
              {
                text: txt(
                  `YTD 回款对支出的覆盖率为 `,
                  `YTD collection coverage over spend stands at `,
                ),
              },
              {
                text: `${contractHealth.cashCoveragePct.toFixed(1)}%`,
                driver: 'cov',
              },
              {
                text: txt(`，${latestMonthShort}回款 `, `, with ${latestMonthShort} receipts at `),
              },
              {
                text: formatCompactCurrency(latestMonthPoint?.collectionCny ?? 0),
                driver: 'latest-coll',
              },
              {
                text: txt(' 对比支出 ', ' against spend '),
              },
              {
                text: formatCompactCurrency(latestMonthPoint?.spendCny ?? 0),
                driver: 'latest-spend',
              },
              { text: '。' },
            ],
            drivers: [
              {
                id: 'cov',
                label: txt('YTD 回款覆盖率', 'YTD Coverage'),
                value: contractHealth.cashCoveragePct,
                formatted: `${contractHealth.cashCoveragePct.toFixed(1)}%`,
                tone: contractHealth.cashCoveragePct >= 100 ? 'good' : 'neutral',
              },
              {
                id: 'latest-coll',
                label: txt(`${latestMonthShort}回款`, `${latestMonthShort} Receipts`),
                value: latestMonthPoint?.collectionCny ?? 0,
                formatted: formatCompactCurrency(latestMonthPoint?.collectionCny ?? 0),
                tone: 'good',
              },
              {
                id: 'latest-spend',
                label: txt(`${latestMonthShort}支出`, `${latestMonthShort} Spend`),
                value: latestMonthPoint?.spendCny ?? 0,
                formatted: formatCompactCurrency(latestMonthPoint?.spendCny ?? 0),
                tone: 'bad',
              },
            ],
          },
        },
        {
          id: 'risk-projects',
          label: txt('关注高垫资预警项目', 'Check advance-funding risks'),
          answer: {
            segments: [
              {
                text: txt('当前范围内有 ', 'Currently '),
              },
              {
                text: txt(`${contractHealth.riskCount} 个高风险项目`, `${contractHealth.riskCount} high-risk projects`),
                driver: 'risk-cnt',
              },
              {
                text: txt('存在垫资缺口或超预算情形，对应在途应收待回笼 ', ' carry advance gaps or budget overruns alongside in-transit AR of '),
              },
              {
                text: formatCompactCurrency(snapshot.ytdInTransitCny),
                driver: 'in-transit',
              },
              { text: '。' },
            ],
            drivers: [
              {
                id: 'risk-cnt',
                label: txt('垫资预警项目', 'At-Risk Projects'),
                value: contractHealth.riskCount,
                formatted: txt(`${contractHealth.riskCount} 个`, `${contractHealth.riskCount}`),
                tone: contractHealth.riskCount > 0 ? 'bad' : 'good',
              },
              {
                id: 'in-transit',
                label: t.kpi.inTransitCollection,
                value: snapshot.ytdInTransitCny,
                formatted: formatCompactCurrency(snapshot.ytdInTransitCny),
                tone: 'neutral',
              },
              {
                id: 'ytd-net',
                label: t.kpi.netCashflow,
                value: snapshot.ytdNetCashflowCny,
                formatted: formatCompactCurrency(snapshot.ytdNetCashflowCny, { signed: true }),
                tone: snapshot.ytdNetCashflowCny >= 0 ? 'good' : 'bad',
              },
            ],
          },
        },
      ],
      askAiPrompt: txt(
        `请结合当前 ${scopeLabel} 的 ${periodRangeLabel} 收支月度曲线，分析哪几个月份出现明显现金流错配以及重点催款动作。`,
        `Analyze the ${periodRangeLabel} monthly cashflow trend for ${scopeLabel}, highlighting cash mismatch months and collection priorities.`,
      ),
    };
  }, [
    contractHealth,
    effectiveDept,
    formatCompactCurrency,
    getDepartmentLabel,
    isZh,
    latestMonthPoint,
    latestMonthShort,
    peakSpendMonth,
    periodRangeLabel,
    snapshot,
    t,
  ]);
  const monthlyTrendAi = useChartAiInsight(monthlyTrendAiConfig);

  const cumulativeAiConfig = useMemo<ChartAiConfig>(() => {
    const firstTurnPositive = snapshot.cumulativeCurve.find((pt) => pt.cumulativeNetCny >= 0);
    const lowestNet = snapshot.cumulativeCurve.length
      ? snapshot.cumulativeCurve.reduce((min, pt) =>
          pt.cumulativeNetCny < min.cumulativeNetCny ? pt : min,
        )
      : null;

    return {
      chartTitle: t.overview.cumulativeCurveTitle,
      answer: {
        segments: [
          {
            text: txt(`截至${latestMonthShort}末，累计回款 `, `Through ${latestMonthShort}, cumulative receipts reached `),
          },
          {
            text: formatCompactCurrency(snapshot.ytdCollectionCny),
            driver: 'cum-in',
          },
          {
            text: txt('，累计支出 ', ' vs cumulative spend of '),
          },
          {
            text: formatCompactCurrency(snapshot.ytdSpendCny),
            driver: 'cum-out',
          },
          {
            text: txt('，净现金流沉淀为 ', ', ending at cumulative net '),
          },
          {
            text: formatCompactCurrency(snapshot.ytdNetCashflowCny, { signed: true }),
            driver: 'cum-net',
          },
          { text: '。' },
        ],
        drivers: [
          {
            id: 'cum-in',
            label: txt('累计实际回款', 'Cum. Receipts'),
            value: snapshot.ytdCollectionCny,
            formatted: formatCompactCurrency(snapshot.ytdCollectionCny),
            tone: 'good',
          },
          {
            id: 'cum-out',
            label: txt('累计运营支出', 'Cum. Spend'),
            value: snapshot.ytdSpendCny,
            formatted: formatCompactCurrency(snapshot.ytdSpendCny),
            tone: 'bad',
          },
          {
            id: 'cum-net',
            label: txt('YTD 累计净额', 'YTD Cum. Net'),
            value: snapshot.ytdNetCashflowCny,
            formatted: formatCompactCurrency(snapshot.ytdNetCashflowCny, { signed: true }),
            tone: snapshot.ytdNetCashflowCny >= 0 ? 'good' : 'bad',
          },
        ],
      },
      followUps: [
        {
          id: 'trough',
          label: txt('年内资金谷底与转正节点', 'Cash trough & breakeven timing'),
          answer: {
            segments: [
              {
                text: txt('年内累计净额低谷出现在 ', 'The cumulative net trough occurred in '),
              },
              {
                text: lowestNet
                  ? `${isZh ? lowestNet.labelZh : lowestNet.labelEn} (${formatCompactCurrency(lowestNet.cumulativeNetCny, { signed: true })})`
                  : '—',
                driver: 'trough',
              },
              {
                text: firstTurnPositive
                  ? txt(
                      `，于 ${isZh ? firstTurnPositive.labelZh : firstTurnPositive.labelEn} 实现累计转正。`,
                      `, breaking even in ${firstTurnPositive.labelEn}.`,
                    )
                  : txt('，年内尚未完全转正，需加快尾款回收。', `, remaining in cumulative deficit through ${latestMonthShort}.`),
              },
            ],
            drivers: [
              {
                id: 'trough',
                label: txt('年内累计低谷', 'Net Trough'),
                value: lowestNet?.cumulativeNetCny ?? 0,
                formatted: formatCompactCurrency(lowestNet?.cumulativeNetCny ?? 0, { signed: true }),
                tone: (lowestNet?.cumulativeNetCny ?? 0) >= 0 ? 'good' : 'bad',
              },
              {
                id: 'rate',
                label: txt('合同回款率', 'Contract Collection'),
                value: contractHealth.collectionRatePct,
                formatted: `${contractHealth.collectionRatePct.toFixed(1)}%`,
                tone: 'neutral',
              },
              {
                id: 'net',
                label: txt('年末净流差额', 'Ending Net'),
                value: snapshot.ytdNetCashflowCny,
                formatted: formatCompactCurrency(snapshot.ytdNetCashflowCny, { signed: true }),
                tone: snapshot.ytdNetCashflowCny >= 0 ? 'good' : 'bad',
              },
            ],
          },
        },
        {
          id: 'in-transit-impact',
          label: txt('若在途回款兑现的影响', 'Impact if in-transit clears'),
          answer: {
            segments: [
              {
                text: txt('若当前在途回款 ', 'If in-transit receipts of '),
              },
              {
                text: formatCompactCurrency(snapshot.ytdInTransitCny),
                driver: 'in-transit',
              },
              {
                text: txt(' 顺利落袋，累计净现金流将提升至 ', ' clear as planned, cumulative net rises to '),
              },
              {
                text: formatCompactCurrency(snapshot.ytdNetCashflowCny + snapshot.ytdInTransitCny, {
                  signed: true,
                }),
                driver: 'pro-forma',
              },
              { text: '。' },
            ],
            drivers: [
              {
                id: 'in-transit',
                label: t.kpi.inTransitCollection,
                value: snapshot.ytdInTransitCny,
                formatted: formatCompactCurrency(snapshot.ytdInTransitCny),
                tone: 'neutral',
              },
              {
                id: 'pro-forma',
                label: txt('兑现后净流', 'Pro-Forma Net'),
                value: snapshot.ytdNetCashflowCny + snapshot.ytdInTransitCny,
                formatted: formatCompactCurrency(snapshot.ytdNetCashflowCny + snapshot.ytdInTransitCny, {
                  signed: true,
                }),
                tone: 'good',
              },
              {
                id: 'curr',
                label: txt('当前净流', 'Current Net'),
                value: snapshot.ytdNetCashflowCny,
                formatted: formatCompactCurrency(snapshot.ytdNetCashflowCny, { signed: true }),
                tone: snapshot.ytdNetCashflowCny >= 0 ? 'good' : 'bad',
              },
            ],
          },
        },
      ],
      askAiPrompt: txt(
        '基于 YTD 累计回款与累计支出曲线，评估年内资金峰值占用及后续回款冲刺缺口。',
        'Based on the cumulative cashflow curve, assess peak cash draw and remaining collection closing gap.',
      ),
    };
  }, [contractHealth.collectionRatePct, formatCompactCurrency, isZh, latestMonthShort, snapshot, t]);
  const cumulativeAi = useChartAiInsight(cumulativeAiConfig);

  const waterfallAiConfig = useMemo<ChartAiConfig>(() => {
    const deductSteps = waterfallData.steps
      .filter((s) => s.tone === 'loss')
      .sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount));
    const topDrag = deductSteps[0];
    const secondDrag = deductSteps[1];
    return {
      chartTitle:
        waterfallData.title ?? txt('YTD 现金流收支构成桥', 'YTD Cashflow Constitution Bridge'),
      answer: {
        segments: [
          {
            text: txt('从实际回款 ', 'Starting from receipts '),
          },
          {
            text: formatCompactCurrency(snapshot.ytdCollectionCny),
            driver: 'wf-coll',
          },
          {
            text: txt(' 起步，最大支出扣减项为 ', ', the largest deduction is '),
          },
          {
            text: topDrag ? `${topDrag.name} (${formatCompactCurrency(Math.abs(topDrag.amount))})` : '—',
            driver: 'wf-drag-1',
          },
          {
            text: txt('，其次为 ', ', followed by '),
          },
          {
            text: secondDrag ? `${secondDrag.name} (${formatCompactCurrency(Math.abs(secondDrag.amount))})` : '—',
            driver: 'wf-drag-2',
          },
          {
            text: txt('，最终桥接至 YTD 运营净流。', ', bridging to YTD net cashflow.'),
          },
        ],
        drivers: [
          {
            id: 'wf-coll',
            label: txt('回款起点', 'YTD Receipts'),
            value: snapshot.ytdCollectionCny,
            formatted: formatCompactCurrency(snapshot.ytdCollectionCny),
            tone: 'good',
          },
          {
            id: 'wf-drag-1',
            label: topDrag?.name ?? txt('第一大支出桥项', 'Top Spend Bridge'),
            value: Math.abs(topDrag?.amount ?? 0),
            formatted: formatCompactCurrency(Math.abs(topDrag?.amount ?? 0)),
            tone: 'bad',
          },
          {
            id: 'wf-drag-2',
            label: secondDrag?.name ?? txt('第二大支出桥项', 'Second Spend Bridge'),
            value: Math.abs(secondDrag?.amount ?? 0),
            formatted: formatCompactCurrency(Math.abs(secondDrag?.amount ?? 0)),
            tone: 'neutral',
          },
        ],
      },
      followUps: [
        {
          id: 'dept-contrib',
          label: txt('各部门净额桥接贡献', 'Department net contribution'),
          answer: {
            segments: [
              {
                text: txt('汇总各部门回款扣除成本后，净运营资金为 ', 'Across scoped departments, total net cashflow is '),
              },
              {
                text: formatCompactCurrency(snapshot.ytdNetCashflowCny, { signed: true }),
                driver: 'net',
              },
              {
                text: txt('，共统计 ', ' across '),
              },
              {
                text: txt(`${snapshot.txCount} 笔运营流水`, `${snapshot.txCount} records`),
                driver: 'tx',
              },
              { text: '。' },
            ],
            drivers: [
              {
                id: 'net',
                label: t.kpi.netCashflow,
                value: snapshot.ytdNetCashflowCny,
                formatted: formatCompactCurrency(snapshot.ytdNetCashflowCny, { signed: true }),
                tone: snapshot.ytdNetCashflowCny >= 0 ? 'good' : 'bad',
              },
              {
                id: 'tx',
                label: txt('流水笔数', 'Records'),
                value: snapshot.txCount,
                formatted: String(snapshot.txCount),
                tone: 'neutral',
              },
              {
                id: 'cov',
                label: txt('回款覆盖率', 'Coverage'),
                value: contractHealth.cashCoveragePct,
                formatted: `${contractHealth.cashCoveragePct.toFixed(1)}%`,
                tone: contractHealth.cashCoveragePct >= 100 ? 'good' : 'neutral',
              },
            ],
          },
        },
        {
          id: 'spend-ratio',
          label: txt('各成本桥项占比结构', 'Cost bridge proportions'),
          answer: {
            segments: [
              {
                text: txt('首要成本项占比整体支出的 ', 'The top cost bridge accounts for '),
              },
              {
                text: snapshot.ytdSpendCny > 0 && topDrag
                  ? `${((Math.abs(topDrag.amount) / snapshot.ytdSpendCny) * 100).toFixed(1)}%`
                  : '0%',
                driver: 'top-pct',
              },
              {
                text: txt('，次要成本项占 ', ' and the runner-up represents '),
              },
              {
                text: snapshot.ytdSpendCny > 0 && secondDrag
                  ? `${((Math.abs(secondDrag.amount) / snapshot.ytdSpendCny) * 100).toFixed(1)}%`
                  : '0%',
                driver: 'sec-pct',
              },
              { text: '。' },
            ],
            drivers: [
              {
                id: 'top-pct',
                label: topDrag?.name ?? txt('首位成本占比', 'Top Share'),
                value: Math.abs(topDrag?.amount ?? 0),
                formatted:
                  snapshot.ytdSpendCny > 0 && topDrag
                    ? `${((Math.abs(topDrag.amount) / snapshot.ytdSpendCny) * 100).toFixed(1)}%`
                    : '0%',
                tone: 'bad',
              },
              {
                id: 'sec-pct',
                label: secondDrag?.name ?? txt('次位成本占比', 'Second Share'),
                value: Math.abs(secondDrag?.amount ?? 0),
                formatted:
                  snapshot.ytdSpendCny > 0 && secondDrag
                    ? `${((Math.abs(secondDrag.amount) / snapshot.ytdSpendCny) * 100).toFixed(1)}%`
                    : '0%',
                tone: 'neutral',
              },
              {
                id: 'tot-spend',
                label: txt('支出合计', 'Total Spend'),
                value: snapshot.ytdSpendCny,
                formatted: formatCompactCurrency(snapshot.ytdSpendCny),
                tone: 'neutral',
              },
            ],
          },
        },
      ],
      askAiPrompt: txt(
        '请拆解 YTD 现金流构成桥中人力、采购外包与差旅报销的资金消耗占比及优化空间。',
        'Break down the labor, procurement, and T&E deductions in the YTD cashflow bridge and suggest levers.',
      ),
    };
  }, [contractHealth.cashCoveragePct, formatCompactCurrency, snapshot, t.kpi.netCashflow, waterfallData]);
  const waterfallAi = useChartAiInsight(waterfallAiConfig);

  const deptDistAiConfig = useMemo<ChartAiConfig>(() => {
    const sorted = [...snapshot.byDepartment].sort((a, b) =>
      deptBarMetric === 'spend'
        ? b.totalSpendCny - a.totalSpendCny
        : b.collectionCny - a.collectionCny,
    );
    const leader = sorted[0];
    const bestNet = [...snapshot.byDepartment].sort((a, b) => b.netCashflowCny - a.netCashflowCny)[0];
    const worstNet = [...snapshot.byDepartment].sort((a, b) => a.netCashflowCny - b.netCashflowCny)[0];
    const leaderVal = leader
      ? deptBarMetric === 'spend'
        ? leader.totalSpendCny
        : leader.collectionCny
      : 0;

    return {
      chartTitle: txt('部门收支宏观分布', 'Department Cashflow Distribution'),
      answer: {
        segments: [
          {
            text: txt(
              deptBarMetric === 'spend' ? '当前支出集中度最高为 ' : '当前实际回款主力为 ',
              deptBarMetric === 'spend' ? 'Highest spend concentration is in ' : 'Top collection contributor is ',
            ),
          },
          {
            text: leader ? `${isZh ? leader.nameZh : leader.nameEn} (${formatCompactCurrency(leaderVal)})` : '—',
            driver: 'leader',
          },
          {
            text: txt('；净流贡献最佳为 ', '; strongest net generator is '),
          },
          {
            text: bestNet
              ? `${isZh ? bestNet.nameZh : bestNet.nameEn} (${formatCompactCurrency(bestNet.netCashflowCny, { signed: true })})`
              : '—',
            driver: 'best-net',
          },
          {
            text: txt('，净流承压最大为 ', ' while widest deficit sits in '),
          },
          {
            text: worstNet
              ? `${isZh ? worstNet.nameZh : worstNet.nameEn} (${formatCompactCurrency(worstNet.netCashflowCny, { signed: true })})`
              : '—',
            driver: 'worst-net',
          },
          { text: '。' },
        ],
        drivers: [
          {
            id: 'leader',
            label: leader ? (isZh ? leader.nameZh : leader.nameEn) : txt('头部部门', 'Top Dept'),
            value: leaderVal,
            formatted: formatCompactCurrency(leaderVal),
            tone: deptBarMetric === 'spend' ? 'neutral' : 'good',
          },
          {
            id: 'best-net',
            label: txt('最佳净流贡献', 'Best Net Dept'),
            value: bestNet?.netCashflowCny ?? 0,
            formatted: formatCompactCurrency(bestNet?.netCashflowCny ?? 0, { signed: true }),
            tone: (bestNet?.netCashflowCny ?? 0) >= 0 ? 'good' : 'neutral',
          },
          {
            id: 'worst-net',
            label: txt('最大净流缺口', 'Lowest Net Dept'),
            value: worstNet?.netCashflowCny ?? 0,
            formatted: formatCompactCurrency(worstNet?.netCashflowCny ?? 0, { signed: true }),
            tone: (worstNet?.netCashflowCny ?? 0) < 0 ? 'bad' : 'good',
          },
        ],
      },
      followUps: [
        {
          id: 'dept-count',
          label: txt('对比各部门净流正负分布', 'Positive vs. negative dept count'),
          answer: {
            segments: [
              {
                text: txt('共 ', 'Across '),
              },
              {
                text: txt(`${snapshot.byDepartment.length} 个部门`, `${snapshot.byDepartment.length} departments`),
                driver: 'total-d',
              },
              {
                text: txt('，其中正净流 ', ', positive net cashflow in '),
              },
              {
                text: `${snapshot.byDepartment.filter((d) => d.netCashflowCny >= 0).length}`,
                driver: 'pos-d',
              },
              {
                text: txt(' 个，垫资负净流 ', ' and deficit in '),
              },
              {
                text: `${snapshot.byDepartment.filter((d) => d.netCashflowCny < 0).length}`,
                driver: 'neg-d',
              },
              { text: txt(' 个。', '.') },
            ],
            drivers: [
              {
                id: 'total-d',
                label: txt('统计部门数', 'Scoped Depts'),
                value: snapshot.byDepartment.length,
                formatted: String(snapshot.byDepartment.length),
                tone: 'neutral',
              },
              {
                id: 'pos-d',
                label: txt('自循环部门', 'Self-Funding'),
                value: snapshot.byDepartment.filter((d) => d.netCashflowCny >= 0).length,
                formatted: String(snapshot.byDepartment.filter((d) => d.netCashflowCny >= 0).length),
                tone: 'good',
              },
              {
                id: 'neg-d',
                label: txt('垫资缺口部门', 'Deficit Depts'),
                value: snapshot.byDepartment.filter((d) => d.netCashflowCny < 0).length,
                formatted: String(snapshot.byDepartment.filter((d) => d.netCashflowCny < 0).length),
                tone: 'bad',
              },
            ],
          },
        },
        {
          id: 'switch-metric',
          label: txt('回款 vs 支出头部分布对比', 'Receipts vs. spend balance'),
          answer: {
            segments: [
              {
                text: txt('全作用域总回款 ', 'Total scoped receipts '),
              },
              {
                text: formatCompactCurrency(snapshot.ytdCollectionCny),
                driver: 'coll',
              },
              {
                text: txt(' 与总支出 ', ' against total spend '),
              },
              {
                text: formatCompactCurrency(snapshot.ytdSpendCny),
                driver: 'spend',
              },
              { text: '。' },
            ],
            drivers: [
              {
                id: 'coll',
                label: txt('回款合计', 'Total Receipts'),
                value: snapshot.ytdCollectionCny,
                formatted: formatCompactCurrency(snapshot.ytdCollectionCny),
                tone: 'good',
              },
              {
                id: 'spend',
                label: txt('支出合计', 'Total Spend'),
                value: snapshot.ytdSpendCny,
                formatted: formatCompactCurrency(snapshot.ytdSpendCny),
                tone: 'bad',
              },
              {
                id: 'net',
                label: t.kpi.netCashflow,
                value: snapshot.ytdNetCashflowCny,
                formatted: formatCompactCurrency(snapshot.ytdNetCashflowCny, { signed: true }),
                tone: snapshot.ytdNetCashflowCny >= 0 ? 'good' : 'bad',
              },
            ],
          },
        },
      ],
      askAiPrompt: txt(
        '对比各部门回款贡献与费用消耗效率，指出最需要改善资金周转的部门。',
        'Compare department receipt contributions and spend efficiency to identify where working capital turns slowest.',
      ),
    };
  }, [deptBarMetric, formatCompactCurrency, isZh, snapshot, t.kpi.netCashflow]);
  const deptDistAi = useChartAiInsight(deptDistAiConfig);

  const spendMixAiConfig = useMemo<ChartAiConfig>(() => {
    const first = snapshot.spendMix[0];
    const second = snapshot.spendMix[1];
    const third = snapshot.spendMix[2];
    const top2Share = (first?.sharePct ?? 0) + (second?.sharePct ?? 0);

    return {
      chartTitle: t.overview.spendMixTitle,
      answer: {
        segments: [
          {
            text: txt('运营支出高度集中在头部两项，合占 ', 'Operating spend is concentrated in the top two categories at '),
          },
          {
            text: `${top2Share.toFixed(1)}%`,
            driver: 'top2',
          },
          {
            text: txt('：第一大项为 ', ': led by '),
          },
          {
            text: first ? `${getCategoryLabel(first.categoryKey)} (${formatCompactCurrency(first.amountCny)})` : '—',
            driver: 'cat1',
          },
          {
            text: txt('，其次为 ', ' and followed by '),
          },
          {
            text: second ? `${getCategoryLabel(second.categoryKey)} (${formatCompactCurrency(second.amountCny)})` : '—',
            driver: 'cat2',
          },
          { text: '。' },
        ],
        drivers: [
          {
            id: 'cat1',
            label: first ? getCategoryLabel(first.categoryKey) : txt('第一大费用', 'Top Category'),
            value: first?.amountCny ?? 0,
            formatted: first ? `${formatCompactCurrency(first.amountCny)} (${first.sharePct.toFixed(1)}%)` : '—',
            tone: 'bad',
          },
          {
            id: 'cat2',
            label: second ? getCategoryLabel(second.categoryKey) : txt('第二大费用', 'Second Category'),
            value: second?.amountCny ?? 0,
            formatted: second ? `${formatCompactCurrency(second.amountCny)} (${second.sharePct.toFixed(1)}%)` : '—',
            tone: 'neutral',
          },
          {
            id: 'top2',
            label: txt('前两项合计占比', 'Top-2 Concentration'),
            value: top2Share,
            formatted: `${top2Share.toFixed(1)}%`,
            tone: 'neutral',
          },
        ],
      },
      followUps: [
        {
          id: 'third-cat',
          label: txt('查看第三大费用与长尾分布', 'Inspect 3rd category & long tail'),
          answer: {
            segments: [
              {
                text: txt('第三大支出项为 ', 'The third largest spend category is '),
              },
              {
                text: third ? `${getCategoryLabel(third.categoryKey)} (${formatCompactCurrency(third.amountCny)})` : '—',
                driver: 'cat3',
              },
              {
                text: txt('，剩余全部细项共覆盖 ', ', with remaining categories covering '),
              },
              {
                text: `${Math.max(0, 100 - top2Share - (third?.sharePct ?? 0)).toFixed(1)}%`,
                driver: 'tail',
              },
              { text: '。' },
            ],
            drivers: [
              {
                id: 'cat3',
                label: third ? getCategoryLabel(third.categoryKey) : txt('第三大费用', 'Third Category'),
                value: third?.amountCny ?? 0,
                formatted: third ? `${formatCompactCurrency(third.amountCny)} (${third.sharePct.toFixed(1)}%)` : '—',
                tone: 'neutral',
              },
              {
                id: 'tail',
                label: txt('长尾杂项占比', 'Long-Tail Share'),
                value: Math.max(0, 100 - top2Share - (third?.sharePct ?? 0)),
                formatted: `${Math.max(0, 100 - top2Share - (third?.sharePct ?? 0)).toFixed(1)}%`,
                tone: 'good',
              },
              {
                id: 'cnt',
                label: txt('统计科目数', 'Active Categories'),
                value: snapshot.spendMix.length,
                formatted: String(snapshot.spendMix.length),
                tone: 'neutral',
              },
            ],
          },
        },
        {
          id: 'spend-total',
          label: txt('核算运营支出总额与均摊', 'Total operating spend summary'),
          answer: {
            segments: [
              {
                text: txt('全口径不含期间费用总支出为 ', 'Total operating spend (excl. period expenses) is '),
              },
              {
                text: formatCompactCurrency(snapshot.ytdSpendCny),
                driver: 'tot',
              },
              {
                text: txt('，对应已回款 ', ' compared against collections of '),
              },
              {
                text: formatCompactCurrency(snapshot.ytdCollectionCny),
                driver: 'coll',
              },
              { text: '。' },
            ],
            drivers: [
              {
                id: 'tot',
                label: txt('运营总支出', 'Operating Spend'),
                value: snapshot.ytdSpendCny,
                formatted: formatCompactCurrency(snapshot.ytdSpendCny),
                tone: 'bad',
              },
              {
                id: 'coll',
                label: t.kpi.ytdCollection,
                value: snapshot.ytdCollectionCny,
                formatted: formatCompactCurrency(snapshot.ytdCollectionCny),
                tone: 'good',
              },
              {
                id: 'cov',
                label: txt('回款覆盖率', 'Coverage'),
                value: contractHealth.cashCoveragePct,
                formatted: `${contractHealth.cashCoveragePct.toFixed(1)}%`,
                tone: contractHealth.cashCoveragePct >= 100 ? 'good' : 'neutral',
              },
            ],
          },
        },
      ],
      askAiPrompt: txt(
        '拆解运营费用占比最高的几项成本驱动因子，并分析可压降的刚性与弹性费用空间。',
        'Analyze the top operating spend categories and distinguish fixed vs. controllable spend levers.',
      ),
    };
  }, [contractHealth.cashCoveragePct, formatCompactCurrency, getCategoryLabel, snapshot, t]);
  const spendMixAi = useChartAiInsight(spendMixAiConfig);

  const sankeyModel = useMemo(() => {
    const nodes: SankeyNode[] = [];
    const links: SankeyLink[] = [];
    const allowedSet = new Set(allowedDepts);

    const deptOutMap = new Map<
      DepartmentKey,
      {
        label: string;
        collection: number;
        labor: number;
        rd: number;
        direct: number;
        travel: number;
        vat: number;
        totalSpend: number;
      }
    >();

    for (const d of dataset.departments) {
      if (!allowedSet.has(d.departmentKey)) continue;
      let collection = 0;
      let labor = 0;
      let rd = 0;
      let direct = 0;
      let travel = 0;
      let vat = 0;
      for (const m of d.monthly) {
        if (ytdMonthSet.size > 0 && !ytdMonthSet.has(m.month)) continue;
        collection += m.collectionCny ?? 0;
        for (const [rawKey, rawVal] of Object.entries(m.byCategory)) {
          const val = Number(rawVal ?? 0);
          if (val <= 0) continue;
          const key = rawKey as SpendCategoryKey;
          if (key === 'actual_collection' || key === 'planned_collection' || key === 'corp_reserved') {
            continue;
          }
          if (key === 'rd_manhour') {
            rd += val;
            continue;
          }
          try {
            const spec = resolveCashflowItem(key);
            if (spec.outflowBucket === 'exp_labor') labor += val;
            else if (spec.outflowBucket === 'exp_reimb') travel += val;
            else if (spec.outflowBucket === 'exp_tax_amort') vat += val;
            else direct += val;
          } catch {
            direct += val;
          }
        }
      }
      const totalSpend = labor + rd + direct + travel + vat;
      deptOutMap.set(d.departmentKey, {
        label: isZh ? d.nameZh : d.nameEn,
        collection: Math.round(collection),
        labor: Math.round(labor),
        rd: Math.round(rd),
        direct: Math.round(direct),
        travel: Math.round(travel),
        vat: Math.round(vat),
        totalSpend: Math.round(totalSpend),
      });
    }

    const totalAdvanceNeeded = Array.from(deptOutMap.values()).reduce(
      (s, v) => s + Math.max(0, v.totalSpend - v.collection),
      0,
    );
    const totalSurplus = Array.from(deptOutMap.values()).reduce(
      (s, v) => s + Math.max(0, v.collection - v.totalSpend),
      0,
    );

    nodes.push({ id: 'src-collection', label: txt('实际回款资金池', 'Actual Collections'), column: 0 });
    if (totalAdvanceNeeded > 0) {
      nodes.push({ id: 'src-advance', label: txt('垫资补充占用', 'Advance Financing'), column: 0 });
    }

    for (const [deptKey, info] of deptOutMap.entries()) {
      nodes.push({ id: `dept-${deptKey}`, label: info.label, column: 1 });
      if (info.collection > 0) {
        links.push({ source: 'src-collection', target: `dept-${deptKey}`, value: info.collection });
      }
      const gap = Math.max(0, info.totalSpend - info.collection);
      if (gap > 0) {
        links.push({ source: 'src-advance', target: `dept-${deptKey}`, value: gap });
      }
    }

    const destDefs: Array<{ id: string; zh: string; en: string; pick: (v: ReturnType<typeof deptOutMap.get> & object) => number }> = [
      { id: 'dst-labor', zh: '用工薪酬成本', en: 'Labor Payroll', pick: (v) => v.labor },
      { id: 'dst-rd', zh: '产研工时分摊', en: 'R&D Manhour', pick: (v) => v.rd },
      { id: 'dst-direct', zh: '项目采购与外包', en: 'Project Direct & PO', pick: (v) => v.direct },
      { id: 'dst-travel', zh: '差旅与员工报销', en: 'Travel & Reimb', pick: (v) => v.travel },
      { id: 'dst-vat', zh: '销项税与其他', en: 'Output VAT', pick: (v) => v.vat },
    ];
    for (const dst of destDefs) {
      const dstSum = Array.from(deptOutMap.values()).reduce((s, v) => s + dst.pick(v), 0);
      if (dstSum <= 0) continue;
      nodes.push({ id: dst.id, label: isZh ? dst.zh : dst.en, column: 2 });
      for (const [deptKey, info] of deptOutMap.entries()) {
        const val = dst.pick(info);
        if (val > 0) links.push({ source: `dept-${deptKey}`, target: dst.id, value: val });
      }
    }
    if (totalSurplus > 0) {
      nodes.push({ id: 'dst-surplus', label: txt('运营净资金留存', 'Net Operating Surplus'), column: 2 });
      for (const [deptKey, info] of deptOutMap.entries()) {
        const surp = Math.max(0, info.collection - info.totalSpend);
        if (surp > 0) links.push({ source: `dept-${deptKey}`, target: 'dst-surplus', value: surp });
      }
    }

    return { nodes, links };
  }, [allowedDepts, dataset.departments, isZh, ytdMonthSet]);

  const heatmapModel = useMemo(() => {
    const allowedSet = new Set(allowedDepts);
    const byDate = new Map<string, { count: number; inflow: number; outflow: number }>();
    const dailySummaryRows = dataset.dailyCashflowSummary ?? [];
    const useDailySummary =
      dataset.meta.hasDailyCashflowSummarySlice === true || dailySummaryRows.length > 0;
    const round2 = (n: number) => Math.round(n * 100) / 100;
    if (useDailySummary) {
      for (const r of dailySummaryRows) {
        if (
          r.isPeriodExpense ||
          r.direction === 'in_transit' ||
          r.departmentKey === 'rd_period_pool' ||
          !allowedSet.has(r.departmentKey)
        ) {
          continue;
        }
        if (!r.bizDate) continue;
        if (ytdStartDate && r.bizDate < ytdStartDate) continue;
        if (ytdEndDate && r.bizDate > ytdEndDate) continue;
        const entry = byDate.get(r.bizDate) ?? { count: 0, inflow: 0, outflow: 0 };
        entry.count += r.recordCount;
        if (r.direction === 'inflow') entry.inflow = round2(entry.inflow + r.amountCny);
        else entry.outflow = round2(entry.outflow + r.amountCny);
        byDate.set(r.bizDate, entry);
      }
    } else {
      for (const r of dataset.records) {
        if (
          r.isPeriodExpense ||
          r.direction === 'in_transit' ||
          r.departmentKey === 'rd_period_pool' ||
          !allowedSet.has(r.departmentKey)
        ) {
          continue;
        }
        if (!r.date) continue;
        if (ytdStartDate && r.date < ytdStartDate) continue;
        if (ytdEndDate && r.date > ytdEndDate) continue;
        const entry = byDate.get(r.date) ?? { count: 0, inflow: 0, outflow: 0 };
        entry.count += 1;
        if (r.direction === 'inflow') entry.inflow += r.amountCny;
        else entry.outflow += r.amountCny;
        byDate.set(r.date, entry);
      }
    }

    const sortedRecordDates = Array.from(byDate.keys()).sort();
    const startIso =
      ytdStartDate ||
      (firstMonth ? `${firstMonth}-01` : '') ||
      dataset.meta.availableDates[0] ||
      sortedRecordDates[0] ||
      '';
    const endIso =
      ytdEndDate ||
      latestBusinessDay ||
      dataset.meta.availableDates[dataset.meta.availableDates.length - 1] ||
      sortedRecordDates[sortedRecordDates.length - 1] ||
      '';

    const days: ActivityDay[] = [];
    if (startIso && endIso && startIso <= endIso && byDate.size > 0) {
      const cur = new Date(`${startIso}T00:00:00Z`);
      const end = new Date(`${endIso}T00:00:00Z`);
      let guard = 0;
      while (!Number.isNaN(cur.getTime()) && cur <= end && guard < 400) {
        const iso = cur.toISOString().slice(0, 10);
        const stats = byDate.get(iso);
        const countVal =
          heatmapMetric === 'count'
            ? stats?.count ?? 0
            : Math.round(((stats?.inflow ?? 0) + (stats?.outflow ?? 0)) / 1e4);
        days.push({ date: iso, count: countVal });
        cur.setUTCDate(cur.getUTCDate() + 1);
        guard += 1;
      }
    }
    const selectedStats = selectedHeatmapDate ? byDate.get(selectedHeatmapDate) ?? null : null;
    return { days, selectedStats };
  }, [
    allowedDepts,
    dataset.dailyCashflowSummary,
    dataset.meta.availableDates,
    dataset.meta.hasDailyCashflowSummarySlice,
    dataset.records,
    firstMonth,
    heatmapMetric,
    latestBusinessDay,
    selectedHeatmapDate,
    ytdEndDate,
    ytdStartDate,
  ]);

  const sankeyAiConfig = useMemo<ChartAiConfig>(() => {
    const drivers: ChartAiConfig['answer']['drivers'] = [
      {
        id: 'sk-coll',
        label: txt('YTD 回款资金池', 'YTD Collections'),
        value: snapshot.ytdCollectionCny,
        formatted: formatCompactCurrency(snapshot.ytdCollectionCny),
        tone: 'good',
      },
      {
        id: 'sk-spend',
        label: txt('YTD 运营总支出', 'YTD Operating Spend'),
        value: snapshot.ytdSpendCny,
        formatted: formatCompactCurrency(snapshot.ytdSpendCny),
        tone: 'bad',
      },
    ];
    return {
      chartTitle: txt('运营资金流向拓扑图（桑基图）', 'Operating Cashflow Sankey'),
      answer: {
        segments: [
          { text: txt('资金由 ', 'Funds flow from ') },
          { text: formatCompactCurrency(snapshot.ytdCollectionCny), driver: 'sk-coll' },
          { text: txt(' 实收回款与阶段性垫资共同注入各业务部门，再流向用工、产研、采购与留存，对应全年支出 ', ' actual collections & advance buffer across BUs into labor, R&D, POs, and surplus against ') },
          { text: formatCompactCurrency(snapshot.ytdSpendCny), driver: 'sk-spend' },
          { text: txt('。', ' spend.') },
        ],
        drivers,
      },
      followUps: [
        {
          id: 'sk-trace',
          label: txt('如何追踪单一部门流向', 'Trace single BU flow'),
          answer: {
            segments: [
              {
                text: txt(
                  '将鼠标悬停于中间列任意部门节点即可高亮点亮该部门的资金来源构成与全部成本去向链路。',
                  'Hover any BU node or flow ribbon to isolate exact upstream sources and downstream cost categories.',
                ),
              },
            ],
            drivers,
          },
        },
      ],
      askAiPrompt: txt(
        '基于全年资金桑基流向，对比自给盈余部门与存在垫资缺口的部门资金调配建议。',
        'Recommend capital reallocation between cash-surplus BUs and advance-funding BUs based on the cashflow Sankey.',
      ),
    };
  }, [formatCompactCurrency, isZh, snapshot.ytdCollectionCny, snapshot.ytdSpendCny]);
  const sankeyAi = useChartAiInsight(sankeyAiConfig);

  const heatmapAiConfig = useMemo<ChartAiConfig>(() => {
    const activeDays = heatmapModel.days.filter((d) => d.count > 0).length;
    const peakDay = heatmapModel.days.reduce(
      (best, d) => (d.count > best.count ? d : best),
      heatmapModel.days[0] ?? { date: latestBusinessDay || '—', count: 0 },
    );
    const drivers: ChartAiConfig['answer']['drivers'] = [
      {
        id: 'hm-active',
        label: txt('活跃结算天数', 'Active Days'),
        value: activeDays,
        formatted: txt(`${activeDays} 天`, `${activeDays} d`),
        tone: 'neutral',
      },
      {
        id: 'hm-peak',
        label: txt(`峰值日期 ${peakDay.date}`, `Peak ${peakDay.date}`),
        value: peakDay.count,
        formatted:
          heatmapMetric === 'count'
            ? `${peakDay.count} ${txt('笔', 'tx')}`
            : privacyMask
              ? obfuscateMoney(`¥${peakDay.count}${txt('万', '0k')}`)
              : `¥${peakDay.count}${txt('万', '0k')}`,
        tone: 'good',
      },
    ];
    return {
      chartTitle: txt('全年每日资金活跃热力图', 'Daily Cashflow Activity Heatmap'),
      answer: {
        segments: [
          { text: txt(`${periodRangeLabel} 累计记录 `, `Across ${periodRangeLabel}, operations spanned `) },
          { text: txt(`${activeDays} 个活跃结算日`, `${activeDays} active days`), driver: 'hm-active' },
          { text: txt('，单日高峰出现在 ', ' with peak intensity on ') },
          { text: peakDay.date, driver: 'hm-peak' },
          { text: txt('（月末集中回款与发薪节点尤为明显）。', ' driven by payroll and month-end collection clusters.') },
        ],
        drivers,
      },
      followUps: [],
      askAiPrompt: txt(
        `分析 ${periodRangeLabel} 每日资金活跃密度分布，识别月底发薪与季度回款的周期性波峰。`,
        `Identify monthly payroll and quarter-end collection density spikes across ${periodRangeLabel}.`,
      ),
    };
  }, [heatmapMetric, heatmapModel.days, isZh, latestBusinessDay, periodRangeLabel, privacyMask]);
  const heatmapAi = useChartAiInsight(heatmapAiConfig);

  const globeAiConfig = useMemo<ChartAiConfig>(() => {
    const drivers: ChartAiConfig['answer']['drivers'] = snapshot.byDepartment
      .slice()
      .sort((a, b) => b.collectionCny - a.collectionCny)
      .slice(0, 3)
      .map((d, idx) => ({
        id: `ov-globe-${d.departmentKey}`,
        label: isZh ? d.nameZh : d.nameEn,
        value: d.collectionCny,
        formatted: formatCompactCurrency(d.collectionCny),
        tone: idx === 0 ? 'good' : 'neutral',
      }));
    const lead = [...snapshot.byDepartment].sort((a, b) => b.collectionCny - a.collectionCny)[0];
    const globeSnap = globeDataset.snapshotAt(globeDataset.nowSeconds);
    const activeRegions = globeDataset.regions
      .map((reg, idx) => ({
        label: isZh ? reg.nameZh : reg.name,
        amount: globeSnap.regions[idx] ?? 0,
      }))
      .filter((r) => r.amount > 0)
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 3)
      .map((r) => r.label);
    const regionSummary =
      activeRegions.length > 0
        ? activeRegions.join(isZh ? '、' : ', ')
        : txt('各主要交付区域', 'active regional hubs');
    return {
      chartTitle: txt('全球项目回款流向', 'Global Project Collections'),
      answer: {
        segments: [
          {
            text: txt(
              `${periodRangeLabel} 全球各交付区域项目合计实收 `,
              `${periodRangeLabel} actual receipts across regional project hubs total `,
            ),
          },
          {
            text: formatCompactCurrency(snapshot.ytdCollectionCny),
            driver: lead ? `ov-globe-${lead.departmentKey}` : undefined,
          },
          {
            text: txt(
              `，主要由 ${regionSummary} 等核心交付区域贡献回款。`,
              `, led by ${regionSummary} project accounts.`,
            ),
          },
        ],
        drivers,
      },
      followUps: [],
      askAiPrompt: txt(
        `基于各项目所属大区与城市回款分布，分析 ${regionSummary} 等区域回款贡献度与后续在途催收优先级。`,
        `Analyze YTD regional collection contributions across ${regionSummary}.`,
      ),
    };
  }, [formatCompactCurrency, globeDataset, isZh, periodRangeLabel, snapshot.byDepartment, snapshot.ytdCollectionCny]);
  const globeAi = useChartAiInsight(globeAiConfig);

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
        custom={
          <DataFreshnessPill
            asOfDate={latestBusinessDay}
            meta={dataset.meta}
            data-testid="overview-data-freshness"
          />
        }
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
          <div className={styles.kpiTop}>
            <p className={styles.kpiLabel}>{t.kpi.ytdCollection}</p>
            <Badge size="sm" tone="success">
              {`${contractHealth.cashCoveragePct.toFixed(0)}%`}
            </Badge>
          </div>
          <div className={styles.kpiValueRow}>
            <Money value={snapshot.ytdCollectionCny} animated />
          </div>
          <div className={styles.kpiFooter}>
            <span className={styles.kpiSub}>
              {txt(
                `回款/支出覆盖 ${contractHealth.cashCoveragePct.toFixed(1)}%`,
                `Spend coverage ${contractHealth.cashCoveragePct.toFixed(1)}%`,
              )}
            </span>
          </div>
        </GridPanel>

        <GridPanel span={3} as="article" surface="card" className={styles.kpiPanel}>
          <div className={styles.kpiTop}>
            <p className={styles.kpiLabel}>{t.kpi.ytdSpend}</p>
            <Badge size="sm" tone="neutral">
              {`${snapshot.spendMix.length} ${txt('项', 'cat')}`}
            </Badge>
          </div>
          <div className={styles.kpiValueRow}>
            <Money value={snapshot.ytdSpendCny} animated />
          </div>
          <div className={styles.kpiFooter}>
            <span className={styles.kpiSub}>
              {topSpendCategory
                ? `${getCategoryLabel(topSpendCategory.categoryKey)} ${topSpendCategory.sharePct.toFixed(1)}%`
                : formatCompactCurrency(snapshot.ytdSpendCny)}
            </span>
          </div>
        </GridPanel>

        <GridPanel span={3} as="article" surface="card" className={styles.kpiPanel}>
          <div className={styles.kpiTop}>
            <p className={styles.kpiLabel}>{t.kpi.netCashflow}</p>
            <Badge size="sm" tone={snapshot.ytdNetCashflowCny >= 0 ? 'success' : 'danger'}>
              {snapshot.ytdNetCashflowCny >= 0 ? t.overview.selfFunding : t.overview.advancingCash}
            </Badge>
          </div>
          <div
            className={`${styles.kpiValueRow} ${
              snapshot.ytdNetCashflowCny >= 0 ? styles.kpiPositive : styles.kpiNegative
            }`}
          >
            <Money value={snapshot.ytdNetCashflowCny} animated signed />
          </div>
          <div className={styles.kpiFooter}>
            <span className={styles.kpiSub}>
              {latestMonthPoint ? (
                <>
                  {txt(`${latestMonthShort}净流 `, `${latestMonthShort} net `)}
                  <Money value={latestMonthPoint.netCashflowCny} compact signed />
                </>
              ) : (
                <Money value={snapshot.ytdNetCashflowCny} compact signed />
              )}
            </span>
          </div>
        </GridPanel>

        <GridPanel span={3} as="article" surface="card" className={styles.kpiPanel}>
          <div className={styles.kpiTop}>
            <p className={styles.kpiLabel}>{t.kpi.inTransitCollection}</p>
            <Badge size="sm" tone={contractHealth.riskCount > 0 ? 'warning' : 'info'}>
              {txt(`${contractHealth.riskCount} 项垫资预警`, `${contractHealth.riskCount} at risk`)}
            </Badge>
          </div>
          <div className={styles.kpiValueRow}>
            <Money value={snapshot.ytdInTransitCny} animated />
          </div>
          <div className={styles.kpiFooter}>
            <span className={styles.kpiSub}>
              {txt('合同额 ', 'Contracts ')}
              <Money value={contractHealth.totalContract} compact />
              {txt(
                ` · 回款率 ${contractHealth.collectionRatePct.toFixed(1)}%`,
                ` · ${contractHealth.collectionRatePct.toFixed(1)}% collected`,
              )}
            </span>
          </div>
        </GridPanel>

        <GridPanel span={6} as="section" surface="card" className={styles.cardPanel}>
          <div className={styles.cardHeader}>
            <h2 className={styles.cardTitle}>{t.overview.monthlyTrendTitle}</h2>
            <ChartAiTrigger {...monthlyTrendAi.triggerProps} />
          </div>

          {(latestMonthPoint || peakSpendMonth) && (
            <div className={styles.metricStrip}>
              {latestMonthPoint && (
                <span className={styles.metricItem}>
                  <Badge size="sm" tone="success" dot>
                    {txt(`${latestMonthShort}净流`, `${latestMonthShort} Net`)}
                  </Badge>
                  <span className={styles.metricVal}>
                    {formatCompactCurrency(latestMonthPoint.netCashflowCny, { signed: true })}
                  </span>
                </span>
              )}
              {peakSpendMonth && (
                <span className={styles.metricItem}>
                  <span>{txt('支出峰值', 'Peak spend')}</span>
                  <span className={styles.metricVal}>
                    {isZh ? peakSpendMonth.labelZh : peakSpendMonth.labelEn}{' '}
                    {formatCompactCurrency(peakSpendMonth.spendCny)}
                  </span>
                </span>
              )}
            </div>
          )}

          <div className={`${styles.chartWrap} ${styles.staticChart}`}>
            <LineChart
              data={monthlyLineData}
              series={monthlySeriesMeta}
              label={t.overview.monthlyTrendTitle}
              categoryLabel={txt('月份', 'Month')}
              height={232}
              formatValue={(val) => formatCompactCurrency(val, { signed: val < 0 })}
              formatTick={(val) => formatCompactCurrency(val)}
              emptyLabel={t.drilldown.noRecords}
            />
          </div>
          <ChartAiDrawer
            {...monthlyTrendAi.drawerProps}
            renderChart={() => (
              <div className={`${styles.chartWrap} ${styles.staticChart}`}>
                <LineChart
                  data={monthlyLineData}
                  series={monthlySeriesMeta}
                  label={t.overview.monthlyTrendTitle}
                  categoryLabel={txt('月份', 'Month')}
                  height={232}
                  formatValue={(val) => formatCompactCurrency(val, { signed: val < 0 })}
                  formatTick={(val) => formatCompactCurrency(val)}
                  emptyLabel={t.drilldown.noRecords}
                />
              </div>
            )}
          />
        </GridPanel>

        <GridPanel span={6} as="section" surface="card" className={styles.cardPanel}>
          <div className={styles.cardHeader}>
            <h2 className={styles.cardTitle}>{t.overview.cumulativeCurveTitle}</h2>
            <ChartAiTrigger {...cumulativeAi.triggerProps} />
          </div>

          <div className={styles.metricStrip}>
            <span className={styles.metricItem}>
              <span>{txt('累计回款', 'Cum. Inflow')}</span>
              <span className={styles.metricVal}>
                {formatCompactCurrency(snapshot.ytdCollectionCny)}
              </span>
            </span>
            <span className={styles.metricItem}>
              <span>{txt('累计支出', 'Cum. Outflow')}</span>
              <span className={styles.metricVal}>
                {formatCompactCurrency(snapshot.ytdSpendCny)}
              </span>
            </span>
            <span className={styles.metricItem}>
              <span>{txt('累计净额', 'Cum. Net')}</span>
              <span
                className={`${styles.metricVal} ${
                  snapshot.ytdNetCashflowCny >= 0 ? styles.kpiPositive : styles.kpiNegative
                }`}
              >
                {formatCompactCurrency(snapshot.ytdNetCashflowCny, { signed: true })}
              </span>
            </span>
          </div>

          <div className={`${styles.chartWrap} ${styles.staticChart}`}>
            <LineChart
              data={cumulativeLineData}
              series={cumulativeSeriesMeta}
              label={t.overview.cumulativeCurveTitle}
              categoryLabel={txt('月份', 'Month')}
              height={232}
              formatValue={(val) => formatCompactCurrency(val, { signed: val < 0 })}
              formatTick={(val) => formatCompactCurrency(val)}
              emptyLabel={t.drilldown.noRecords}
            />
          </div>
          <ChartAiDrawer
            {...cumulativeAi.drawerProps}
            renderChart={() => (
              <div className={`${styles.chartWrap} ${styles.staticChart}`}>
                <LineChart
                  data={cumulativeLineData}
                  series={cumulativeSeriesMeta}
                  label={t.overview.cumulativeCurveTitle}
                  categoryLabel={txt('月份', 'Month')}
                  height={232}
                  formatValue={(val) => formatCompactCurrency(val, { signed: val < 0 })}
                  formatTick={(val) => formatCompactCurrency(val)}
                  emptyLabel={t.drilldown.noRecords}
                />
              </div>
            )}
          />
        </GridPanel>

        <GridPanel span={12} as="div" surface="plain">
          <MrrWaterfall
            data={waterfallData}
            description=""
            currency="¥"
            masked={privacyMask}
            formatValue={(v) => formatCompactCurrency(v)}
            formatCompact={(v) => formatCompactCurrency(v)}
            labels={waterfallLabels}
            headerExtra={<ChartAiTrigger {...waterfallAi.triggerProps} />}
          />
          <ChartAiDrawer
            {...waterfallAi.drawerProps}
            renderChart={() => (
              <MrrWaterfall
                data={waterfallData}
                description=""
                currency="¥"
                masked={privacyMask}
                formatValue={(v) => formatCompactCurrency(v)}
                formatCompact={(v) => formatCompactCurrency(v)}
                labels={waterfallLabels}
              />
            )}
          />
        </GridPanel>

        <GridPanel span={12} as="section" surface="card" className={styles.cardPanel}>
          <div className={styles.cardHeader}>
            <h2 className={styles.cardTitle}>
              {txt('运营资金流向', 'Operating Cashflow Flow')}
            </h2>
            <ChartAiTrigger {...sankeyAi.triggerProps} />
          </div>
          {sankeyModel.links.length === 0 ? (
            <EmptyState title={t.drilldown.noRecords} />
          ) : (
            <SankeyFlow
              nodes={sankeyModel.nodes}
              links={sankeyModel.links}
              label={txt('运营资金流向图', 'Operating Cashflow Sankey')}
              columns={[
                txt('资金来源', 'Sources'),
                txt('核算部门', 'Departments'),
                txt('支出与留存', 'Destinations'),
              ]}
              totalLabel={txt('总流入池', 'total inflow')}
              formatValue={(v) => formatCompactCurrency(v)}
              height={340}
              defaultParticles
              particleToggle
            />
          )}
          <ChartAiDrawer
            {...sankeyAi.drawerProps}
            renderChart={() =>
              sankeyModel.links.length === 0 ? null : (
                <SankeyFlow
                  nodes={sankeyModel.nodes}
                  links={sankeyModel.links}
                  label={txt('运营资金流向图', 'Operating Cashflow Sankey')}
                  columns={[
                    txt('资金来源', 'Sources'),
                    txt('核算部门', 'Departments'),
                    txt('支出与留存', 'Destinations'),
                  ]}
                  totalLabel={txt('总流入池', 'total inflow')}
                  formatValue={(v) => formatCompactCurrency(v)}
                  height={280}
                  particleToggle={false}
                />
              )
            }
          />
        </GridPanel>

        <GridPanel span={12} as="section" surface="card" className={styles.cardPanel}>
          <div className={styles.cardHeader}>
            <h2 className={styles.cardTitle}>
              {txt('全年每日资金活跃热力图', 'Daily Cashflow Activity Heatmap')}
            </h2>
            <ChartAiTrigger {...heatmapAi.triggerProps} />
          </div>
          {heatmapModel.days.length === 0 ? (
            <EmptyState title={t.drilldown.noRecords} />
          ) : (
            <ActivityHeatmap
              days={heatmapModel.days}
              label={txt('每日资金流水热力图', 'Daily Cashflow Activity')}
              period={periodRangeLabel}
              masked={privacyMask && heatmapMetric === 'volume'}
              unit={
                heatmapMetric === 'count'
                  ? { one: txt('笔流水', 'entry'), other: txt('笔流水', 'entries') }
                  : { one: txt('万元资金', 'x10k CNY'), other: txt('万元资金', 'x10k CNY') }
              }
              locale={isZh ? 'zh-CN' : 'en-US'}
              weekStartsOn={1}
              selectedDate={selectedHeatmapDate}
              onSelectDate={setSelectedHeatmapDate}
              actions={
                <SegmentedControl
                  label={txt('热力强度口径', 'Heatmap metric')}
                  value={heatmapMetric}
                  onValueChange={(v) => setHeatmapMetric(v as 'count' | 'volume')}
                  options={[
                    { value: 'count', label: txt('流水笔数', 'Entries') },
                    { value: 'volume', label: txt('发生额', 'Volume') },
                  ]}
                />
              }
            />
          )}
          {selectedHeatmapDate && heatmapModel.days.length > 0 && (
            <div className={styles.heatmapSummaryRow}>
              <span className={styles.heatmapDateBadge}>{selectedHeatmapDate}</span>
              {heatmapModel.selectedStats ? (
                <span className={styles.heatmapMeta}>
                  {txt(
                    `${heatmapModel.selectedStats.count} 笔流水 · 回款 ${formatCompactCurrency(heatmapModel.selectedStats.inflow)} · 支出 ${formatCompactCurrency(heatmapModel.selectedStats.outflow)} · 净流 ${formatCompactCurrency(heatmapModel.selectedStats.inflow - heatmapModel.selectedStats.outflow, { signed: true })}`,
                    `${heatmapModel.selectedStats.count} entries · In ${formatCompactCurrency(heatmapModel.selectedStats.inflow)} · Out ${formatCompactCurrency(heatmapModel.selectedStats.outflow)} · Net ${formatCompactCurrency(heatmapModel.selectedStats.inflow - heatmapModel.selectedStats.outflow, { signed: true })}`,
                  )}
                </span>
              ) : (
                <span className={styles.heatmapMeta}>
                  {txt('当日无非期间运营现金流水记录', 'No operating cashflow entries on this day')}
                </span>
              )}
            </div>
          )}
          <ChartAiDrawer
            {...heatmapAi.drawerProps}
            renderChart={() =>
              heatmapModel.days.length === 0 ? (
                <EmptyState title={t.drilldown.noRecords} />
              ) : (
                <ActivityHeatmap
                  days={heatmapModel.days}
                  label={txt('每日资金流水热力图', 'Daily Cashflow Activity')}
                  period={periodRangeLabel}
                  masked={privacyMask && heatmapMetric === 'volume'}
                  unit={{ one: txt('笔流水', 'entry'), other: txt('笔流水', 'entries') }}
                  locale={isZh ? 'zh-CN' : 'en-US'}
                  weekStartsOn={1}
                />
              )
            }
          />
        </GridPanel>

        <GridPanel span={6} as="section" surface="card" className={styles.cardPanel}>
          <div className={styles.cardHeader}>
            <h2 className={styles.cardTitle}>
              {txt('部门收支宏观分布', 'Department Cashflow Distribution')}
            </h2>
            <div className={styles.cardControls}>
              <SegmentedControl
                label={txt('部门分布指标', 'Department chart metric')}
                value={deptBarMetric}
                onValueChange={(v) => setDeptBarMetric(v as DeptBarMetric)}
                options={[
                  { value: 'spend', label: t.directions.outflow },
                  { value: 'collection', label: t.categories.actual_collection },
                ]}
              />
              <ChartAiTrigger {...deptDistAi.triggerProps} />
            </div>
          </div>

          <div className={`${styles.chartWrap} ${styles.staticChart}`}>
            <DonutChart
              data={deptDonutData}
              label={
                deptBarMetric === 'spend'
                  ? txt('各部门累计支出占用', 'YTD Spend by Department')
                  : txt('各部门累计实际回款', 'YTD Collection by Department')
              }
              totalLabel={
                deptBarMetric === 'spend'
                  ? txt('支出合计', 'Total Spend')
                  : txt('回款合计', 'Total Receipts')
              }
              otherLabel={txt('其他部门', 'Other')}
              emptyLabel={t.drilldown.noRecords}
              legend={deptDonutData.length > 1}
              legendAction="toggle"
              maxSegments={5}
              formatValue={(v) => formatCompactCurrency(v)}
            />
          </div>

          <ScrollArea axis="vertical" className={styles.cappedListArea}>
            <ul className={styles.deptList}>
              {deptRowsWithRatio.map((dept) => (
                <li
                  key={dept.departmentKey}
                  className={styles.deptRow}
                  style={{ cursor: 'pointer' }}
                  onClick={() =>
                    openDrilldown({
                      titleZh: `${latestDayLabel} · ${dept.nameZh}`,
                      titleEn: `${latestDayLabel} · ${dept.nameEn}`,
                      filters: {
                        date: latestBusinessDay || undefined,
                        departmentKey: dept.departmentKey,
                      },
                    })
                  }
                >
                  <div className={styles.deptInfo}>
                    <div className={styles.deptNameLine}>
                      <EntityRelationValue
                        entityType="department"
                        entityId={dept.departmentKey}
                        label={isZh ? dept.nameZh : dept.nameEn}
                        sourceContext="overview"
                        className={styles.deptName}
                      />
                    </div>
                    <span className={styles.deptMeta}>
                      {txt(
                        `回款 ${formatCompactCurrency(dept.collectionCny)} · 支出 ${formatCompactCurrency(dept.totalSpendCny)}`,
                        `In ${formatCompactCurrency(dept.collectionCny)} · Out ${formatCompactCurrency(dept.totalSpendCny)}`,
                      )}
                    </span>
                    <span className={styles.deptTrack} aria-hidden="true">
                      <span
                        className={styles.deptFill}
                        data-tone={dept.netCashflowCny >= 0 ? 'positive' : 'negative'}
                        style={{ width: `${dept.ratio}%` }}
                      />
                    </span>
                  </div>
                  <div className={styles.deptAmountCol}>
                    <span
                      className={`${styles.deptAmount} ${
                        dept.netCashflowCny >= 0 ? styles.kpiPositive : styles.kpiNegative
                      }`}
                    >
                      {formatCompactCurrency(dept.netCashflowCny, { signed: true })}
                    </span>
                    <span className={styles.deptSub}>{t.kpi.netCashflow}</span>
                  </div>
                </li>
              ))}
            </ul>
          </ScrollArea>
          <ChartAiDrawer
            {...deptDistAi.drawerProps}
            renderChart={() => (
              <div className={`${styles.chartWrap} ${styles.staticChart}`}>
                <DonutChart
                  data={deptDonutData}
                  label={
                    deptBarMetric === 'spend'
                      ? txt('各部门累计支出占用', 'YTD Spend by Department')
                      : txt('各部门累计实际回款', 'YTD Collection by Department')
                  }
                  totalLabel={
                    deptBarMetric === 'spend'
                      ? txt('支出合计', 'Total Spend')
                      : txt('回款合计', 'Total Receipts')
                  }
                  otherLabel={txt('其他部门', 'Other')}
                  emptyLabel={t.drilldown.noRecords}
                  legend={deptDonutData.length > 1}
                  legendAction="toggle"
                  maxSegments={5}
                  formatValue={(v) => formatCompactCurrency(v)}
                />
              </div>
            )}
          />
        </GridPanel>

        <GridPanel span={6} as="section" surface="card" className={styles.cardPanel}>
          <div className={styles.cardHeader}>
            <h2 className={styles.cardTitle}>{t.overview.spendMixTitle}</h2>
            <div className={styles.cardControls}>
              <Badge size="sm" tone="neutral">
                {txt(`${snapshot.spendMix.length} 项`, `${snapshot.spendMix.length} items`)}
              </Badge>
              <ChartAiTrigger {...spendMixAi.triggerProps} />
            </div>
          </div>

          {categoryDonutData.length === 0 ? (
            <EmptyState
              title={t.drilldown.noRecords}
              description={txt('当前范围内暂无支出记录', 'No spend records in this scope')}
            />
          ) : (
            <div className={`${styles.compositionStack} ${styles.staticChart}`}>
              <DonutChart
                data={categoryDonutData}
                label={t.overview.spendMixTitle}
                totalLabel={txt('支出合计', 'Total Spend')}
                otherLabel={txt('其他分项', 'Other')}
                emptyLabel={t.drilldown.noRecords}
                legend={categoryDonutData.length > 1}
                legendAction="toggle"
                maxSegments={6}
                formatValue={(v) => formatCompactCurrency(v)}
              />

              <div className={styles.divider} />

              <SplitBar
                segments={splitSegments}
                title={txt('头部支出构成占比', 'Top Spend Share')}
                totalLabel={txt('合计', 'Total')}
                locale={locale === 'zh' ? 'zh-CN' : 'en-US'}
                format={{ style: 'currency', currency: 'CNY', maximumFractionDigits: 0 }}
                masked={privacyMask}
              />
            </div>
          )}
          <ChartAiDrawer
            {...spendMixAi.drawerProps}
            renderChart={() =>
              categoryDonutData.length === 0 ? (
                <EmptyState
                  title={t.drilldown.noRecords}
                  description={txt('当前范围内暂无支出记录', 'No spend records in this scope')}
                />
              ) : (
                <div className={`${styles.compositionStack} ${styles.staticChart}`}>
                  <DonutChart
                    data={categoryDonutData}
                    label={t.overview.spendMixTitle}
                    totalLabel={txt('支出合计', 'Total Spend')}
                    otherLabel={txt('其他分项', 'Other')}
                    emptyLabel={t.drilldown.noRecords}
                    legend={categoryDonutData.length > 1}
                    legendAction="toggle"
                    maxSegments={6}
                    formatValue={(v) => formatCompactCurrency(v)}
                  />
                  <SplitBar
                    segments={splitSegments}
                    title={txt('头部支出构成占比', 'Top Spend Share')}
                    totalLabel={txt('合计', 'Total')}
                    locale={locale === 'zh' ? 'zh-CN' : 'en-US'}
                    format={{ style: 'currency', currency: 'CNY', maximumFractionDigits: 0 }}
                    masked={privacyMask}
                  />
                </div>
              )
            }
          />
        </GridPanel>

        <GridPanel span={12} as="section" surface="plain" className={styles.tablePanel}>
          <div className={styles.cardHeader}>
            <h2 className={styles.cardTitle}>{t.overview.riskProjectsTitle}</h2>
          </div>

          <div className={styles.tableScroll}>
            <SortableDataTable<RiskProjectRow>
              rows={riskProjects}
              columns={riskColumns}
              rowKey="id"
              caption={t.overview.riskProjectsTitle}
              emptyMessage={t.drilldown.noRecords}
              defaultSort={{ key: 'advanceGapCny', direction: 'desc' }}
              itemName={{ one: txt('个项目', 'project'), other: txt('个项目', 'projects') }}
            />
          </div>
        </GridPanel>

        <GridPanel span={12} as="div" surface="plain">
          {dataset.records.length === 0 ? (
            <EmptyState title={t.drilldown.noRecords} />
          ) : (
            <>
              <RevenueGlobe
                locale={locale}
                dataset={globeDataset}
                currencyConfig={NOVAPULSE_GLOBE_CURRENCY}
                masked={privacyMask}
                title={txt('全球项目回款流向', 'Global Project Collections')}
                labels={{
                  summaryMetricNoun: txt('累计实收', 'YTD collections total'),
                  summaryCountUnit: txt('笔', 'payments'),
                  kpiLabel: txt('YTD 实际回款', 'YTD Collections'),
                  countLabel: txt('入账笔数', 'Settlements'),
                  recentWindowLabel: txt('收官期回款', 'Closing Window'),
                  tipAmountLabel: txt('累计回款', 'YTD Collections'),
                  tipCountLabel: txt('结算笔数', 'Payments'),
                  tableAmountLabel: txt('回款金额', 'Revenue'),
                  tableCountLabel: txt('笔数', 'Payments'),
                }}
                headerExtra={<ChartAiTrigger {...globeAi.triggerProps} />}
              />
              <ChartAiDrawer
                {...globeAi.drawerProps}
                renderChart={() => (
                  <RevenueGlobe
                    locale={locale}
                    dataset={globeDataset}
                    currencyConfig={NOVAPULSE_GLOBE_CURRENCY}
                    masked={privacyMask}
                    title={txt('全球项目回款流向', 'Global Project Collections')}
                    labels={{
                      summaryMetricNoun: txt('累计实收', 'YTD collections total'),
                      summaryCountUnit: txt('笔', 'payments'),
                      kpiLabel: txt('YTD 实际回款', 'YTD Collections'),
                      countLabel: txt('入账笔数', 'Settlements'),
                      recentWindowLabel: txt('收官期回款', 'Closing Window'),
                      tipAmountLabel: txt('累计回款', 'YTD Collections'),
                      tipCountLabel: txt('结算笔数', 'Payments'),
                      tableAmountLabel: txt('回款金额', 'Revenue'),
                      tableCountLabel: txt('笔数', 'Payments'),
                    }}
                  />
                )}
              />
            </>
          )}
        </GridPanel>
      </DashboardGrid>
      )}
    </div>
  );
}

export default OverviewPage;
