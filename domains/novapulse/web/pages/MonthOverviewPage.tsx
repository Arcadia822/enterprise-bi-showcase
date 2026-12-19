import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Badge, type BadgeTone } from '@local-bi/ui-kit/arc/badge/badge.tsx';
import { OfficeMap } from '@local-bi/ui-kit/arc/blocks';
import { BarChart, type BarChartDatum } from '@local-bi/ui-kit/arc/bar-chart/bar-chart.tsx';
import { DonutChart, type DonutChartDatum } from '@local-bi/ui-kit/arc/donut-chart/donut-chart.tsx';
import { EmptyState } from '@local-bi/ui-kit/arc/empty-state/empty-state.tsx';
import { EntityRelationValue } from '@local-bi/ui-kit/arc/entity-relation';
import { LineChart, type LineChartDatum, type LineChartSeries } from '@local-bi/ui-kit/arc/line-chart/line-chart.tsx';
import { ScrollArea } from '@local-bi/ui-kit/arc/scroll-area';
import SegmentedControl from '@local-bi/ui-kit/arc/segmented-control/segmented-control.tsx';
import { SortableDataTable, type DataColumn } from '@local-bi/ui-kit/arc/sortable-data-table/sortable-data-table.tsx';
import {
  ChartAiDrawer,
  ChartAiTrigger,
  type ChartAiConfig,
  useChartAiInsight,
} from '../components/workbench/ChartAiInsight.tsx';
import { DashboardGrid, GridPanel } from '../components/workbench/DashboardGrid.tsx';
import { DataFreshnessPill } from '../components/workbench/DataFreshnessPill.tsx';
import { FilterBar } from '../components/workbench/FilterBar.tsx';
import { ContractField, Money, PersonField, ProjectField } from '../components/workbench/SensitiveValue.tsx';
import { useNovaPulseAnalytics } from '../analytics/novapulse-analytics-context.tsx';
import { useWorkbench } from '../context/workbench-context.tsx';
import { getMonthOverviewSnapshot, resolveDepartmentScope } from '../data/selectors.ts';
import { buildOfficeMapHubs } from '../data/office-map-data.ts';
import type { CashflowRecord, DepartmentKey } from '../data/types.ts';
import { useI18n } from '../i18n/context.tsx';
import {
  clampDepartmentScope,
  getAllowedL1KeysFromScope,
  isL2SubDeptAllowed,
  isRecordAllowedByDataSource,
} from '../lib/permissions-scope.ts';
import styles from './MonthOverviewPage.module.css';

type DailyChartMode = 'outflow' | 'inflow' | 'area';
type DeptCompareMetric = 'spend' | 'collection';

function formatSignedPct(pct: number | null): string {
  if (pct === null || !Number.isFinite(pct)) return '—';
  const sign = pct > 0 ? '+' : '';
  return `${sign}${pct.toFixed(1)}%`;
}

type LedgerRow = CashflowRecord & Record<string, unknown>;

export function MonthOverviewPage() {
  const wb = useWorkbench();
  const {
    role,
    departmentScope,
    setDepartmentScope,
    openDrilldown,
    dataset,
    departmentOptions,
    directoryUsers,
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
    formatCompactCurrency,
    formatDate,
    formatMonth,
    getCategoryLabel,
  } = useI18n();
  const isZh = locale === 'zh';
  const txt = (zh: string, en: string) => (isZh ? zh : en);

  const parseMonthQuery = (search: string) => {
    const params = new URLSearchParams(search);
    const rawDaily = params.get('dailyMode');
    const nextDailyMode: DailyChartMode =
      rawDaily === 'inflow' || rawDaily === 'area' ? rawDaily : 'outflow';
    const nextDeptMetric: DeptCompareMetric =
      params.get('deptMetric') === 'collection' ? 'collection' : 'spend';
    return { dailyMode: nextDailyMode, deptMetric: nextDeptMetric };
  };
  const initialMonthQuery = parseMonthQuery(locationSearch);
  const [dailyMode, setDailyMode] = useState<DailyChartMode>(initialMonthQuery.dailyMode);
  const [deptMetric, setDeptMetric] = useState<DeptCompareMetric>(initialMonthQuery.deptMetric);
  const lastMonthSigRef = useRef<string>(
    JSON.stringify([initialMonthQuery.dailyMode, initialMonthQuery.deptMetric]),
  );

  useEffect(() => {
    const parsed = parseMonthQuery(locationSearch);
    const sig = JSON.stringify([parsed.dailyMode, parsed.deptMetric]);
    if (sig === lastMonthSigRef.current) return;
    lastMonthSigRef.current = sig;
    setDailyMode(parsed.dailyMode);
    setDeptMetric(parsed.deptMetric);
  }, [locationSearch]);

  useEffect(() => {
    const sig = JSON.stringify([dailyMode, deptMetric]);
    if (sig === lastMonthSigRef.current) return;
    lastMonthSigRef.current = sig;
    setRouteQueryParams(
      {
        dailyMode: dailyMode === 'outflow' ? null : dailyMode,
        deptMetric: deptMetric === 'spend' ? null : deptMetric,
      },
      { route: 'overview-month' },
    );
  }, [dailyMode, deptMetric, setRouteQueryParams]);

  const deptSegmentOptions = useMemo(() => [...departmentOptions], [departmentOptions]);

  const allowedL1Keys = useMemo(
    () => getAllowedL1KeysFromScope(departmentOptions, effectivePermissions, 'overview-month'),
    [departmentOptions, effectivePermissions],
  );
  const effectiveDept: DepartmentKey | 'all' = useMemo(
    () =>
      clampDepartmentScope(
        departmentScope,
        departmentOptions,
        effectivePermissions,
        'overview-month',
      ),
    [departmentOptions, departmentScope, effectivePermissions],
  );
  const allowedDepts = useMemo(
    () => resolveDepartmentScope(role, effectiveDept, dataset, allowedL1Keys),
    [allowedL1Keys, dataset, effectiveDept, role],
  );

  const snapshot = useMemo(
    () =>
      getMonthOverviewSnapshot({
        departmentKey: effectiveDept,
        role,
        includePeriodExpense: false,
        locale,
        dataset,
      }),
    [effectiveDept, role, locale, dataset],
  );

  const isDatasetEmpty =
    dataset.departments.length === 0 &&
    (dataset.dailyCashflowSummary?.length ?? 0) === 0 &&
    dataset.records.length === 0;
  const currentMonthLabel = snapshot.month
    ? formatMonth(snapshot.month)
    : txt('当月', 'Current Month');

  const officeMapHubs = useMemo(
    () =>
      buildOfficeMapHubs(dataset, {
        mode: 'month',
        month: snapshot.month || undefined,
        allowedDepts,
        effectivePermissions,
        directoryUsers,
      }),
    [allowedDepts, dataset, directoryUsers, effectivePermissions, snapshot.month],
  );
  const currentMonthShort = snapshot.month
    ? isZh
      ? `${Number(snapshot.month.slice(5, 7))}月`
      : formatMonth(snapshot.month)
    : txt('本月', 'MTD');
  const priorMonthShort = snapshot.priorMonth
    ? isZh
      ? `${Number(snapshot.priorMonth.slice(5, 7))}月`
      : formatMonth(snapshot.priorMonth)
    : txt('上月', 'Prior Month');
  const latestBusinessDay =
    dataset.meta.latestBusinessDay ||
    dataset.meta.snapshotDate ||
    dataset.meta.availableDates[dataset.meta.availableDates.length - 1] ||
    '';
  const drillFallbackDate =
    latestBusinessDay || snapshot.asOfDate || undefined;
  const dayDivisor = Math.max(
    1,
    snapshot.dailySeries.length || (snapshot.asOfDate ? Number(snapshot.asOfDate.slice(8, 10)) : 30),
  );

  const dailyBarData = useMemo<BarChartDatum[]>(
    () =>
      snapshot.dailySeries.map((pt) => ({
        key: pt.date,
        label: formatDate(pt.date),
        axisLabel: isZh ? pt.labelZh : pt.labelEn,
        value: Math.max(
          0,
          Math.round(dailyMode === 'inflow' ? pt.inflowCny : pt.outflowCny),
        ),
      })),
    [snapshot.dailySeries, dailyMode, formatDate, isZh],
  );

  const dailyLineSeries = useMemo<LineChartSeries[]>(
    () => [
      {
        key: 'inflow',
        label: t.categories.actual_collection,
        color: 'var(--success)',
        area: true,
      },
      {
        key: 'outflow',
        label: t.directions.outflow,
        color: 'var(--danger)',
        area: true,
      },
    ],
    [t],
  );

  const dailyLineData = useMemo<LineChartDatum[]>(
    () =>
      snapshot.dailySeries.map((pt) => ({
        key: pt.date,
        label: formatDate(pt.date),
        axisLabel: isZh ? pt.labelZh : pt.labelEn,
        values: {
          inflow: pt.inflowCny,
          outflow: pt.outflowCny,
        },
      })),
    [snapshot.dailySeries, formatDate, isZh],
  );

  const peakDay = useMemo(() => {
    if (!snapshot.dailySeries.length) return null;
    if (dailyMode === 'inflow') {
      return snapshot.dailySeries.reduce((b, x) => (x.inflowCny > b.inflowCny ? x : b));
    }
    return snapshot.dailySeries.reduce((b, x) => (x.outflowCny > b.outflowCny ? x : b));
  }, [snapshot.dailySeries, dailyMode]);

  const categoryDonutData = useMemo<DonutChartDatum[]>(
    () =>
      snapshot.categoryDonutData.map((d) => ({
        key: d.key,
        label: d.label,
        value: Math.round(d.value),
      })),
    [snapshot.categoryDonutData],
  );

  const deptDonutData = useMemo<DonutChartDatum[]>(
    () =>
      snapshot.byDepartment
        .map((d) => ({
          key: d.departmentKey,
          label: isZh ? d.nameZh : d.nameEn,
          value: Math.max(
            0,
            Math.round(deptMetric === 'spend' ? d.mtdSpendCny : d.mtdCollectionCny),
          ),
        }))
        .filter((d) => d.value > 0),
    [snapshot.byDepartment, deptMetric, isZh],
  );

  const deptRowsWithRatio = useMemo(() => {
    const maxScale = Math.max(
      1,
      ...snapshot.byDepartment.map((d) => Math.max(d.mtdCollectionCny, d.mtdSpendCny)),
    );
    return snapshot.byDepartment.map((d) => ({
      ...d,
      ratio: Math.min(
        100,
        Math.round((Math.max(d.mtdCollectionCny, d.mtdSpendCny) / maxScale) * 100),
      ),
    }));
  }, [snapshot.byDepartment]);

  const isAuthzPending = wb.isAuthenticated && !effectiveAuthzReady;
  const isMonthDetailDenied =
    isAuthzPending || (effectiveAuthzReady && (detailScope === 'denied' || !canDrilldown));
  const monthAllowedSet = useMemo(
    () => new Set<DepartmentKey>(allowedDetailDeptKeys),
    [allowedDetailDeptKeys],
  );

  const isMonthRowAllowed = useCallback(
    (r: CashflowRecord): boolean => {
      if (effectiveAuthzReady) {
        if (r.departmentKey === 'rd_period_pool') {
          if (
            !allowPeriodExpenseDetail ||
            !isL2SubDeptAllowed(
              r.ownerL2DeptName || r.l2DeptName || '',
              'rd_period_pool',
              effectivePermissions,
              { pageId: 'overview-month' },
            )
          ) {
            return false;
          }
        } else if (
          detailScope === 'scoped' &&
          monthAllowedSet.size > 0 &&
          !monthAllowedSet.has(r.departmentKey)
        ) {
          return false;
        }
        if (!allowPeriodExpenseDetail && r.isPeriodExpense) return false;
      }
      return isRecordAllowedByDataSource(r, effectivePermissions);
    },
    [allowPeriodExpenseDetail, detailScope, effectiveAuthzReady, effectivePermissions, monthAllowedSet],
  );

  const receiptRows = useMemo<LedgerRow[]>(() => {
    if (isMonthDetailDenied) return [];
    return snapshot.topReceipts
      .filter(isMonthRowAllowed)
      .slice(0, 8)
      .map((r) => ({ ...r }));
  }, [isMonthDetailDenied, isMonthRowAllowed, snapshot.topReceipts]);

  const watchlistRows = useMemo<LedgerRow[]>(() => {
    if (isMonthDetailDenied) return [];
    return snapshot.inTransitWatchlist
      .filter(isMonthRowAllowed)
      .slice(0, 8)
      .map((r) => ({ ...r }));
  }, [isMonthDetailDenied, isMonthRowAllowed, snapshot.inTransitWatchlist]);

  const receiptColumns = useMemo<DataColumn<LedgerRow>[]>(
    () => [
      {
        key: 'contractNo',
        label: txt('合同号', 'Contract'),
        sortable: true,
        render: (val) =>
          val ? (
            <EntityRelationValue
              entityType="project"
              entityId={String(val)}
              label={String(val)}
              sourceContext="overview-month"
              className={styles.numMuted}
            >
              <ContractField code={String(val)} />
            </EntityRelationValue>
          ) : (
            <span className={styles.numMuted}>—</span>
          ),
      },
      {
        key: 'projectName',
        label: txt('项目 / 客户', 'Project / Client'),
        sortable: true,
        render: (_, row) => {
          const hasContract = Boolean(row.contractNo?.trim());
          const title = row.projectName || row.counterparty;
          return (
            <EntityRelationValue
              entityType={hasContract ? 'project' : 'client'}
              entityId={hasContract ? row.contractNo : row.counterparty}
              label={title}
              sourceContext="overview-month"
              className={styles.itemTitle}
            >
              <ProjectField name={title} />
            </EntityRelationValue>
          );
        },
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
              sourceContext="overview-month"
              className={styles.numMuted}
            />
          );
        },
      },
      {
        key: 'date',
        label: t.drilldown.columns.date,
        sortable: true,
        render: (val) => <span className={styles.numMuted}>{String(val)}</span>,
      },
      {
        key: 'amountCny',
        label: t.categories.actual_collection,
        numeric: true,
        sortable: true,
        render: (val) => (
          <span className={`${styles.numCell} ${styles.kpiPositive}`}>
            {formatCompactCurrency(Number(val))}
          </span>
        ),
      },
    ],
    [t, formatCompactCurrency, getDepartmentLabel, isZh],
  );

  const watchlistColumns = useMemo<DataColumn<LedgerRow>[]>(
    () => [
      {
        key: 'projectName',
        label: txt('项目 / 客户', 'Project / Client'),
        sortable: true,
        render: (_, row) => {
          const hasContract = Boolean(row.contractNo?.trim());
          const title = row.projectName || row.counterparty;
          return (
            <EntityRelationValue
              entityType={hasContract ? 'project' : 'client'}
              entityId={hasContract ? row.contractNo : row.counterparty}
              label={title}
              sourceContext="overview-month"
              className={styles.itemTitle}
            >
              <ProjectField name={title} />
            </EntityRelationValue>
          );
        },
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
              sourceContext="overview-month"
              className={styles.numMuted}
            />
          );
        },
      },
      {
        key: 'owner',
        label: t.drilldown.columns.owner,
        sortable: true,
        render: (val, row) => (
          <EntityRelationValue
            entityType="person"
            entityId={String(val || '')}
            label={String(val || '')}
            sourceContext="overview-month"
            className={styles.numMuted}
          >
            <PersonField name={String(val || '')} userId={row.userId} showAvatar />
          </EntityRelationValue>
        ),
      },
      {
        key: 'riskKey',
        label: txt('风险', 'Risk'),
        sortable: true,
        render: (_, row) => {
          const riskTone: BadgeTone =
            row.riskKey === 'high' ? 'danger' : row.riskKey === 'watch' ? 'warning' : 'info';
          return (
            <Badge size="sm" tone={riskTone}>
              {row.riskKey ? t.risks[row.riskKey] : t.risks.none}
            </Badge>
          );
        },
      },
      {
        key: 'date',
        label: txt('预计到账日', 'Est. Date'),
        sortable: true,
        render: (val) => <span className={styles.numMuted}>{String(val)}</span>,
      },
      {
        key: 'amountCny',
        label: t.kpi.inTransitCollection,
        numeric: true,
        sortable: true,
        render: (val) => (
          <span className={styles.numCell}>{formatCompactCurrency(Number(val))}</span>
        ),
      },
    ],
    [t, formatCompactCurrency, getDepartmentLabel, isZh],
  );

  const dailyCadenceAiConfig = useMemo<ChartAiConfig>(() => {
    const scopeLabel = getDepartmentLabel(effectiveDept);
    const peakAmt = peakDay
      ? dailyMode === 'inflow'
        ? peakDay.inflowCny
        : peakDay.outflowCny
      : 0;
    const drivers: ChartAiConfig['answer']['drivers'] = [
      ...(peakDay
        ? [
            {
              id: 'peak-day',
              label: `${formatDate(peakDay.date)} ${dailyMode === 'inflow' ? txt('回款峰值', 'Peak In') : txt('支出峰值', 'Peak Out')}`,
              value: peakAmt,
              formatted: formatCompactCurrency(peakAmt),
              tone: (dailyMode === 'inflow' ? 'good' : 'bad') as 'good' | 'bad',
            },
          ]
        : []),
      {
        id: 'mtd-inflow',
        label: txt(`${currentMonthShort}累计回款`, `${currentMonthShort} Receipts`),
        value: snapshot.inflowCny,
        formatted: formatCompactCurrency(snapshot.inflowCny),
        tone: 'good',
      },
      {
        id: 'mtd-outflow',
        label: txt(`${currentMonthShort}累计支出`, `${currentMonthShort} Spend`),
        value: snapshot.outflowCny,
        formatted: formatCompactCurrency(snapshot.outflowCny),
        tone: 'bad',
      },
    ];
    return {
      chartTitle: txt(`${currentMonthLabel}每日现金流节奏`, `${currentMonthLabel} Daily Cashflow Cadence`),
      answer: {
        segments: [
          { text: `${scopeLabel} ${currentMonthShort} ` },
          { text: txt('共实现回款 ', 'collected ') },
          { text: formatCompactCurrency(snapshot.inflowCny), driver: 'mtd-inflow' },
          { text: txt('，支出占用 ', ' vs ') },
          { text: formatCompactCurrency(snapshot.outflowCny), driver: 'mtd-outflow' },
          ...(peakDay
            ? [
                { text: txt('；单日峰值出现在 ', '; peak day occurred on ') },
                {
                  text: `${formatDate(peakDay.date)} (${formatCompactCurrency(peakAmt)})`,
                  driver: 'peak-day',
                },
              ]
            : []),
          { text: '。' },
        ],
        drivers,
      },
      followUps: [
        {
          id: 'mom-delta',
          label: txt(`环比${priorMonthShort}变化`, `MoM vs ${priorMonthShort}`),
          answer: {
            segments: [
              {
                text: txt(
                  `较${priorMonthShort}回款变化 ${formatCompactCurrency(snapshot.inflowDeltaCny, { signed: true })}（${formatSignedPct(snapshot.inflowDeltaPct)}），支出变化 ${formatCompactCurrency(snapshot.outflowDeltaCny, { signed: true })}。`,
                  `Receipts changed ${formatCompactCurrency(snapshot.inflowDeltaCny, { signed: true })} (${formatSignedPct(snapshot.inflowDeltaPct)}) vs ${priorMonthShort}; spend changed ${formatCompactCurrency(snapshot.outflowDeltaCny, { signed: true })}.`,
                ),
              },
            ],
            drivers,
          },
        },
        {
          id: 'daily-avg',
          label: txt('日均现金流节拍', 'Daily average pace'),
          answer: {
            segments: [
              {
                text: txt(
                  `${currentMonthShort}日均回款 ${formatCompactCurrency(snapshot.inflowCny / dayDivisor)}，日均支出 ${formatCompactCurrency(snapshot.outflowCny / dayDivisor)}，其中日均用工预测 ${formatCompactCurrency(snapshot.dailyLaborForecastCny)}。`,
                  `${currentMonthShort} averaged ${formatCompactCurrency(snapshot.inflowCny / dayDivisor)}/day receipts and ${formatCompactCurrency(snapshot.outflowCny / dayDivisor)}/day spend (${formatCompactCurrency(snapshot.dailyLaborForecastCny)}/day labor forecast).`,
                ),
              },
            ],
            drivers,
          },
        },
      ],
      askAiPrompt: isZh
        ? `对比 ${scopeLabel} ${currentMonthLabel}与${priorMonthShort}每日现金流及回款节奏`
        : `Compare ${currentMonthLabel} vs ${priorMonthShort} daily cashflow cadence for ${scopeLabel}`,
    };
  }, [currentMonthLabel, currentMonthShort, dailyMode, dayDivisor, effectiveDept, formatCompactCurrency, formatDate, getDepartmentLabel, isZh, peakDay, priorMonthShort, snapshot]);

  const mtdMixAiConfig = useMemo<ChartAiConfig>(() => {
    const top3 = snapshot.spendMix.slice(0, 3);
    const drivers: ChartAiConfig['answer']['drivers'] = top3.map((item, idx) => ({
      id: `mtd-mix-${item.categoryKey}`,
      label: `${getCategoryLabel(item.categoryKey)} (${item.sharePct.toFixed(1)}%)`,
      value: item.amountCny,
      formatted: formatCompactCurrency(item.amountCny),
      tone: idx === 0 ? 'bad' : 'neutral',
    }));
    const first = top3[0];
    return {
      chartTitle: txt('本月成本支出结构', 'MTD Cost Category Structure'),
      answer: {
        segments: [
          {
            text: first
              ? txt(`${currentMonthShort}支出占用以 `, `${currentMonthShort} spend is led by `)
              : txt(`${currentMonthShort}暂无支出记录。`, `No MTD spend records in ${currentMonthShort}.`),
          },
          {
            text: first ? `${getCategoryLabel(first.categoryKey)} (${first.sharePct.toFixed(1)}%)` : '',
            driver: first ? `mtd-mix-${first.categoryKey}` : undefined,
          },
          {
            text: first
              ? txt(
                  ` 为首，本月累计支出 ${formatCompactCurrency(snapshot.outflowCny)}。`,
                  `, out of ${formatCompactCurrency(snapshot.outflowCny)} total MTD spend.`,
                )
              : '',
          },
        ],
        drivers,
      },
      followUps: [
        {
          id: 'mtd-mix-top2',
          label: txt('前两项集中度', 'Top 2 concentration'),
          answer: {
            segments: [
              {
                text: first
                  ? txt(
                      `前两项合计占比 ${(first.sharePct + (top3[1]?.sharePct ?? 0)).toFixed(1)}%，共涉及 ${snapshot.spendMix.length} 类支出。`,
                      `Top 2 categories represent ${(first.sharePct + (top3[1]?.sharePct ?? 0)).toFixed(1)}% across ${snapshot.spendMix.length} spend items.`,
                    )
                  : txt('无支出明细', 'No spend details'),
              },
            ],
            drivers,
          },
        },
        {
          id: 'mtd-labor-forecast',
          label: txt('用工日均预测口径', 'Labor forecast basis'),
          answer: {
            segments: [
              {
                text: txt(
                  `${currentMonthShort}用工日均预测为 ${formatCompactCurrency(snapshot.dailyLaborForecastCny)}，未出月结前按日均自动兜底核算。`,
                  `${currentMonthShort} daily labor forecast is ${formatCompactCurrency(snapshot.dailyLaborForecastCny)}/day prior to monthly payroll close.`,
                ),
              },
            ],
            drivers,
          },
        },
      ],
      askAiPrompt: isZh
        ? `解析 ${getDepartmentLabel(effectiveDept)} ${currentMonthLabel}成本支出结构及日均用工预测`
        : `Explain ${currentMonthLabel} cost structure and labor forecast for ${getDepartmentLabel(effectiveDept)}`,
    };
  }, [currentMonthLabel, currentMonthShort, effectiveDept, formatCompactCurrency, getCategoryLabel, getDepartmentLabel, isZh, snapshot.dailyLaborForecastCny, snapshot.outflowCny, snapshot.spendMix]);

  const mtdDeptAiConfig = useMemo<ChartAiConfig>(() => {
    const sorted = [...snapshot.byDepartment].sort((a, b) =>
      deptMetric === 'spend'
        ? b.mtdSpendCny - a.mtdSpendCny
        : b.mtdCollectionCny - a.mtdCollectionCny,
    );
    const drivers: ChartAiConfig['answer']['drivers'] = sorted.slice(0, 3).map((d, idx) => {
      const val = deptMetric === 'spend' ? d.mtdSpendCny : d.mtdCollectionCny;
      return {
        id: `mtd-dept-${d.departmentKey}`,
        label: isZh ? d.nameZh : d.nameEn,
        value: val,
        formatted: formatCompactCurrency(val),
        tone: deptMetric === 'collection' ? 'good' : idx === 0 ? 'bad' : 'neutral',
      };
    });
    const lead = sorted[0];
    return {
      chartTitle: txt('本月各部门现金流对比', 'MTD Department Comparison'),
      answer: {
        segments: [
          {
            text: lead
              ? txt(
                  `${currentMonthShort} ${isZh ? lead.nameZh : lead.nameEn} ${deptMetric === 'spend' ? '支出占用' : '实际回款'}最高，为 `,
                  `In ${currentMonthShort}, ${isZh ? lead.nameZh : lead.nameEn} leads in ${deptMetric} at `,
                )
              : txt('暂无部门月度对比数据。', 'No MTD department comparison data.'),
          },
          {
            text: lead
              ? formatCompactCurrency(deptMetric === 'spend' ? lead.mtdSpendCny : lead.mtdCollectionCny)
              : '',
            driver: lead ? `mtd-dept-${lead.departmentKey}` : undefined,
          },
          {
            text: lead
              ? txt(
                  `，本月在途待收 ${formatCompactCurrency(lead.inTransitCny)}。`,
                  ` with ${formatCompactCurrency(lead.inTransitCny)} in-transit AR.`,
                )
              : '',
          },
        ],
        drivers,
      },
      followUps: [
        {
          id: 'mtd-net-depts',
          label: txt('当月净现金流排序', 'Net cashflow by dept'),
          answer: {
            segments: [
              {
                text: lead
                  ? txt(
                      `${isZh ? lead.nameZh : lead.nameEn} ${currentMonthShort}净现金流 ${formatCompactCurrency(lead.mtdNetCashflowCny, { signed: true })}，整体${currentMonthShort}在途储备 ${formatCompactCurrency(snapshot.inTransitCny)}。`,
                      `${isZh ? lead.nameZh : lead.nameEn} ${currentMonthShort} net flow is ${formatCompactCurrency(lead.mtdNetCashflowCny, { signed: true })}; total MTD in-transit AR is ${formatCompactCurrency(snapshot.inTransitCny)}.`,
                    )
                  : txt('无数据', 'No data'),
              },
            ],
            drivers,
          },
        },
        {
          id: 'mtd-watchlist',
          label: txt('在途重点跟进', 'In-transit watchlist'),
          answer: {
            segments: [
              {
                text: txt(
                  `当前共有 ${snapshot.inTransitWatchlist.length} 笔在途回款纳入本月跟踪清单。`,
                  `${snapshot.inTransitWatchlist.length} in-transit receipts are tracked on this month's watchlist.`,
                ),
              },
            ],
            drivers,
          },
        },
      ],
      askAiPrompt: isZh
        ? `汇总 ${currentMonthLabel}各部门回款、支出及在途待收进展`
        : `Summarize ${currentMonthLabel} collections, spend, and in-transit AR by department`,
    };
  }, [currentMonthLabel, currentMonthShort, deptMetric, formatCompactCurrency, isZh, snapshot.byDepartment, snapshot.inTransitCny, snapshot.inTransitWatchlist.length]);

  const dailyCadenceAi = useChartAiInsight(dailyCadenceAiConfig);
  const mtdMixAi = useChartAiInsight(mtdMixAiConfig);
  const mtdDeptAi = useChartAiInsight(mtdDeptAiConfig);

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
            asOfDate={latestBusinessDay || snapshot.asOfDate}
            meta={dataset.meta}
            data-testid="month-data-freshness"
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
            <p className={styles.kpiLabel}>{txt('本月实际回款', 'MTD Receipts')}</p>
            <Badge
              size="sm"
              tone={
                snapshot.inflowDeltaPct !== null && snapshot.inflowDeltaPct >= 0
                  ? 'success'
                  : 'warning'
              }
            >
              {formatSignedPct(snapshot.inflowDeltaPct)}
            </Badge>
          </div>
          <div className={styles.kpiValueRow}>
            <Money value={snapshot.inflowCny} animated />
          </div>
          <div className={styles.kpiFooter}>
            <span className={styles.kpiSub}>
              {`${t.overview.vsPriorMonth} `}
              <Money value={snapshot.priorInflowCny} compact />
              {' ('}
              <Money value={snapshot.inflowDeltaCny} compact signed />
              {')'}
            </span>
          </div>
        </GridPanel>

        <GridPanel span={3} as="article" surface="card" className={styles.kpiPanel}>
          <div className={styles.kpiTop}>
            <p className={styles.kpiLabel}>{txt('本月支出占用', 'MTD Spend Occupancy')}</p>
            <Badge
              size="sm"
              tone={
                snapshot.outflowDeltaPct !== null && snapshot.outflowDeltaPct <= 0
                  ? 'success'
                  : 'neutral'
              }
            >
              {formatSignedPct(snapshot.outflowDeltaPct)}
            </Badge>
          </div>
          <div className={styles.kpiValueRow}>
            <Money value={snapshot.outflowCny} animated />
          </div>
          <div className={styles.kpiFooter}>
            <span className={styles.kpiSub}>
              {`${t.overview.vsPriorMonth} `}
              <Money value={snapshot.priorOutflowCny} compact />
              {' ('}
              <Money value={snapshot.outflowDeltaCny} compact signed />
              {')'}
            </span>
          </div>
        </GridPanel>

        <GridPanel span={3} as="article" surface="card" className={styles.kpiPanel}>
          <div className={styles.kpiTop}>
            <p className={styles.kpiLabel}>{txt('本月运营净现金流', 'MTD Net Cashflow')}</p>
            <Badge size="sm" tone={snapshot.netDeltaCny >= 0 ? 'success' : 'danger'}>
              {formatCompactCurrency(snapshot.netDeltaCny, { signed: true })}
            </Badge>
          </div>
          <div
            className={`${styles.kpiValueRow} ${
              snapshot.netCashflowCny >= 0 ? styles.kpiPositive : styles.kpiNegative
            }`}
          >
            <Money value={snapshot.netCashflowCny} animated signed />
          </div>
          <div className={styles.kpiFooter}>
            <span className={styles.kpiSub}>
              {`${t.overview.vsPriorMonth} `}
              <Money value={snapshot.priorNetCashflowCny} compact signed />
            </span>
          </div>
        </GridPanel>

        <GridPanel span={3} as="article" surface="card" className={styles.kpiPanel}>
          <div className={styles.kpiTop}>
            <p className={styles.kpiLabel}>{t.kpi.inTransitCollection}</p>
            <Badge size="sm" tone="info">
              {txt(`${snapshot.inTransitWatchlist.length} 笔在途`, `${snapshot.inTransitWatchlist.length} items`)}
            </Badge>
          </div>
          <div className={styles.kpiValueRow}>
            <Money value={snapshot.inTransitCny} animated />
          </div>
          <div className={styles.kpiFooter}>
            <span className={styles.kpiSub}>
              {`${t.kpi.dailyLaborForecast} `}
              <Money value={snapshot.dailyLaborForecastCny} compact />
            </span>
          </div>
        </GridPanel>

        <GridPanel span={12} as="section" surface="card" className={styles.cardPanel}>
          <div className={styles.cardHeader}>
            <h2 className={styles.cardTitle}>
              {txt(`${currentMonthLabel}每日现金流节奏`, `${currentMonthLabel} Daily Cashflow Cadence`)}
            </h2>
            <div className={styles.cardControls}>
              <SegmentedControl
                label={txt('日度视图切换', 'Daily cadence view')}
                value={dailyMode}
                onValueChange={(v) => setDailyMode(v as DailyChartMode)}
                options={[
                  { value: 'outflow', label: txt('日支出柱图', 'Daily Spend') },
                  { value: 'inflow', label: txt('日回款柱图', 'Daily Receipts') },
                  { value: 'area', label: txt('双线对比', 'In vs Out') },
                ]}
              />
              <ChartAiTrigger {...dailyCadenceAi.triggerProps} />
            </div>
          </div>

          <div className={styles.metricStrip}>
            <span className={styles.metricItem}>
              <span>{txt(`${currentMonthShort}日均支出`, `${currentMonthShort} Avg Spend`)}</span>
              <span className={styles.metricVal}>
                {formatCompactCurrency(snapshot.outflowCny / dayDivisor)}
              </span>
            </span>
            <span className={styles.metricItem}>
              <span>{txt(`${currentMonthShort}日均回款`, `${currentMonthShort} Avg Receipts`)}</span>
              <span className={styles.metricVal}>
                {formatCompactCurrency(snapshot.inflowCny / dayDivisor)}
              </span>
            </span>
            {peakDay && (
              <span className={styles.metricItem}>
                <span>{txt('峰值日期', 'Peak Day')}</span>
                <span className={styles.metricVal}>
                  {formatDate(peakDay.date)}{' '}
                  {formatCompactCurrency(
                    dailyMode === 'inflow' ? peakDay.inflowCny : peakDay.outflowCny,
                  )}
                </span>
              </span>
            )}
          </div>

          <div className={`${styles.chartWrap} ${styles.staticChart}`}>
            {dailyMode === 'area' ? (
              <LineChart
                data={dailyLineData}
                series={dailyLineSeries}
                label={txt(`${currentMonthLabel}每日回款与支出`, `${currentMonthLabel} Daily Receipts vs Spend`)}
                categoryLabel={t.drilldown.columns.date}
                height={232}
                formatValue={(val) => formatCompactCurrency(val)}
                formatTick={(val) => formatCompactCurrency(val)}
                emptyLabel={t.drilldown.noRecords}
              />
            ) : (
              <BarChart
                data={dailyBarData}
                label={
                  dailyMode === 'inflow'
                    ? txt(`${currentMonthShort}每日实际回款`, `${currentMonthShort} Daily Receipts`)
                    : txt(`${currentMonthShort}每日支出占用`, `${currentMonthShort} Daily Spend Occupancy`)
                }
                period={currentMonthLabel}
                averageLabel={txt(`${currentMonthShort}日均`, `${currentMonthShort} Daily Avg`)}
                valueLabel={
                  dailyMode === 'inflow' ? txt('当日回款', 'Daily Receipts') : txt('当日支出', 'Daily Spend')
                }
                categoryLabel={t.drilldown.columns.date}
                height={224}
                formatValue={(val) => formatCompactCurrency(val)}
              />
            )}
          </div>

          <ChartAiDrawer
            {...dailyCadenceAi.drawerProps}
            renderChart={() => (
              <div className={`${styles.chartWrap} ${styles.staticChart}`}>
                {dailyMode === 'area' ? (
                  <LineChart
                    data={dailyLineData}
                    series={dailyLineSeries}
                    label={txt(`${currentMonthLabel}每日回款与支出`, `${currentMonthLabel} Daily Receipts vs Spend`)}
                    categoryLabel={t.drilldown.columns.date}
                    height={232}
                    formatValue={(val) => formatCompactCurrency(val)}
                    formatTick={(val) => formatCompactCurrency(val)}
                    emptyLabel={t.drilldown.noRecords}
                  />
                ) : (
                  <BarChart
                    data={dailyBarData}
                    label={
                      dailyMode === 'inflow'
                        ? txt(`${currentMonthShort}每日实际回款`, `${currentMonthShort} Daily Receipts`)
                        : txt(`${currentMonthShort}每日支出占用`, `${currentMonthShort} Daily Spend Occupancy`)
                    }
                    period={currentMonthLabel}
                    averageLabel={txt(`${currentMonthShort}日均`, `${currentMonthShort} Daily Avg`)}
                    valueLabel={
                      dailyMode === 'inflow' ? txt('当日回款', 'Daily Receipts') : txt('当日支出', 'Daily Spend')
                    }
                    categoryLabel={t.drilldown.columns.date}
                    height={224}
                    formatValue={(val) => formatCompactCurrency(val)}
                  />
                )}
              </div>
            )}
          />
        </GridPanel>

        <GridPanel span={12} as="div" surface="plain">
          <OfficeMap
            locale={locale}
            title={txt(`全球项目区域收支 · 本月（${currentMonthLabel}）`, `Global Project Revenue & Spend · ${currentMonthLabel}`)}
            hubs={officeMapHubs}
            masked={privacyMask}
            formatAmount={(v) => formatCompactCurrency(v)}
            data-testid="month-office-map"
          />
        </GridPanel>

        <GridPanel span={6} as="section" surface="card" className={styles.cardPanel}>
          <div className={styles.cardHeader}>
            <h2 className={styles.cardTitle}>
              {txt('本月成本支出结构', 'MTD Cost Category Structure')}
            </h2>
            <div className={styles.cardControls}>
              <Badge size="sm" tone="neutral">
                {txt(`${snapshot.spendMix.length} 项`, `${snapshot.spendMix.length} items`)}
              </Badge>
              <ChartAiTrigger {...mtdMixAi.triggerProps} />
            </div>
          </div>

          {categoryDonutData.length === 0 ? (
            <EmptyState
              title={t.drilldown.noRecords}
              description={txt('本月暂无支出占用记录', 'No spend records in current month')}
            />
          ) : (
            <div className={`${styles.compositionStack} ${styles.staticChart}`}>
              <DonutChart
                data={categoryDonutData}
                label={txt('本月成本支出结构', 'MTD Cost Category Structure')}
                totalLabel={txt('本月支出', 'MTD Spend')}
                otherLabel={txt('其他分项', 'Other')}
                emptyLabel={t.drilldown.noRecords}
                legend={categoryDonutData.length > 1}
                legendAction="toggle"
                maxSegments={6}
                formatValue={(v) => formatCompactCurrency(v)}
              />

              <ScrollArea axis="vertical" className={styles.cappedListArea}>
                <ul className={styles.breakdownList}>
                  {snapshot.spendMix.slice(0, 6).map((item) => (
                    <li key={item.categoryKey} className={styles.breakdownRow}>
                      <div className={styles.breakdownInfo}>
                        <div className={styles.breakdownNameLine}>
                          <span className={styles.breakdownName}>
                            {getCategoryLabel(item.categoryKey)}
                          </span>
                        </div>
                        <span className={styles.breakdownMeta}>
                          {txt(
                            `${item.txCount} 笔 · 占比 ${item.sharePct.toFixed(1)}%`,
                            `${item.txCount} tx · ${item.sharePct.toFixed(1)}% share`,
                          )}
                        </span>
                        <span className={styles.track} aria-hidden="true">
                          <span
                            className={styles.fill}
                            style={{ width: `${Math.min(100, Math.round(item.sharePct))}%` }}
                          />
                        </span>
                      </div>
                      <div className={styles.amountCol}>
                        <span className={styles.amountMain}>
                          {formatCompactCurrency(item.amountCny)}
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              </ScrollArea>
            </div>
          )}

          <ChartAiDrawer
            {...mtdMixAi.drawerProps}
            renderChart={() =>
              categoryDonutData.length === 0 ? (
                <EmptyState
                  title={t.drilldown.noRecords}
                  description={txt('本月暂无支出占用记录', 'No spend records in current month')}
                />
              ) : (
                <div className={`${styles.chartWrap} ${styles.staticChart}`}>
                  <DonutChart
                    data={categoryDonutData}
                    label={txt('本月成本支出结构', 'MTD Cost Category Structure')}
                    totalLabel={txt('本月支出', 'MTD Spend')}
                    otherLabel={txt('其他分项', 'Other')}
                    emptyLabel={t.drilldown.noRecords}
                    legend={categoryDonutData.length > 1}
                    legendAction="toggle"
                    maxSegments={6}
                    formatValue={(v) => formatCompactCurrency(v)}
                  />
                </div>
              )
            }
          />
        </GridPanel>

        <GridPanel span={6} as="section" surface="card" className={styles.cardPanel}>
          <div className={styles.cardHeader}>
            <h2 className={styles.cardTitle}>
              {txt('本月各部门现金流对比', 'MTD Department Comparison')}
            </h2>
            <div className={styles.cardControls}>
              <SegmentedControl
                label={txt('部门对比指标', 'Department comparison metric')}
                value={deptMetric}
                onValueChange={(v) => setDeptMetric(v as DeptCompareMetric)}
                options={[
                  { value: 'spend', label: t.directions.outflow },
                  { value: 'collection', label: t.categories.actual_collection },
                ]}
              />
              <ChartAiTrigger {...mtdDeptAi.triggerProps} />
            </div>
          </div>

          <div className={`${styles.chartWrap} ${styles.staticChart}`}>
            <DonutChart
              data={deptDonutData}
              label={
                deptMetric === 'spend'
                  ? txt('本月各部门支出占用', 'MTD Spend by Department')
                  : txt('本月各部门实际回款', 'MTD Receipts by Department')
              }
              totalLabel={
                deptMetric === 'spend'
                  ? txt('本月支出', 'MTD Spend')
                  : txt('本月回款', 'MTD Receipts')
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
            <ul className={styles.breakdownList}>
              {deptRowsWithRatio.map((dept) => (
                <li key={dept.departmentKey} className={styles.breakdownRow}>
                  <div className={styles.breakdownInfo}>
                    <div className={styles.breakdownNameLine}>
                      <span className={styles.breakdownName}>
                        {isZh ? dept.nameZh : dept.nameEn}
                      </span>
                    </div>
                    <span className={styles.breakdownMeta}>
                      {txt('回款 ', 'In ')}
                      <Money value={dept.mtdCollectionCny} compact />
                      {txt(' · 支出 ', ' · Out ')}
                      <Money value={dept.mtdSpendCny} compact />
                      {txt(' · 日均用工 ', ' · Labor/d ')}
                      <Money value={dept.dailyLaborForecastCny} compact />
                    </span>
                    <span className={styles.track} aria-hidden="true">
                      <span
                        className={styles.fill}
                        data-tone={dept.mtdNetCashflowCny >= 0 ? 'positive' : 'negative'}
                        style={{ width: `${dept.ratio}%` }}
                      />
                    </span>
                  </div>
                  <div className={styles.amountCol}>
                    <span
                      className={`${styles.amountMain} ${
                        dept.mtdNetCashflowCny >= 0 ? styles.kpiPositive : styles.kpiNegative
                      }`}
                    >
                      {formatCompactCurrency(dept.mtdNetCashflowCny, { signed: true })}
                    </span>
                    <span className={styles.amountSub}>
                      {txt(
                        `在途 ${formatCompactCurrency(dept.inTransitCny)}`,
                        `AR ${formatCompactCurrency(dept.inTransitCny)}`,
                      )}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          </ScrollArea>

          <ChartAiDrawer
            {...mtdDeptAi.drawerProps}
            renderChart={() => (
              <div className={`${styles.chartWrap} ${styles.staticChart}`}>
                <DonutChart
                  data={deptDonutData}
                  label={
                    deptMetric === 'spend'
                      ? txt('本月各部门支出占用', 'MTD Spend by Department')
                      : txt('本月各部门实际回款', 'MTD Receipts by Department')
                  }
                  totalLabel={
                    deptMetric === 'spend'
                      ? txt('本月支出', 'MTD Spend')
                      : txt('本月回款', 'MTD Receipts')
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

        {!isMonthDetailDenied && (
          <>
            <GridPanel span={6} as="section" surface="plain" className={styles.tablePanel}>
              <div className={styles.cardHeader}>
                <h2 className={styles.cardTitle}>
                  {txt(`${currentMonthShort}已回款清单`, `${currentMonthShort} Top Receipts`)}
                </h2>
                <Badge size="sm" tone="success">
                  {txt(`${receiptRows.length} 笔`, `${receiptRows.length} items`)}
                </Badge>
              </div>
              <div className={styles.tableScroll}>
                <SortableDataTable<LedgerRow>
                  rows={receiptRows}
                  columns={receiptColumns}
                  rowKey="id"
                  caption={txt(`${currentMonthShort}已回款清单`, `${currentMonthShort} Top Receipts`)}
                  emptyMessage={t.drilldown.noRecords}
                  defaultSort={{ key: 'amountCny', direction: 'desc' }}
                  onRowClick={(row) => {
                    const rowDate = row.date || drillFallbackDate;
                    openDrilldown({
                      titleZh: `${rowDate ? formatDate(rowDate) : currentMonthLabel} · ${row.projectName || row.counterparty}`,
                      titleEn: `${rowDate ? formatDate(rowDate) : currentMonthLabel} · ${row.projectName || row.counterparty}`,
                      filters: {
                        date: rowDate,
                        departmentKey: row.departmentKey === 'rd_period_pool' ? 'all' : row.departmentKey,
                        contractNo: row.contractNo ?? undefined,
                        search: row.contractNo ? undefined : (row.projectName || row.counterparty),
                      },
                    });
                  }}
                />
              </div>
            </GridPanel>

            <GridPanel span={6} as="section" surface="plain" className={styles.tablePanel}>
              <div className={styles.cardHeader}>
                <h2 className={styles.cardTitle}>
                  {txt('在途回款跟踪清单', 'In-Transit Watchlist')}
                </h2>
                <Badge size="sm" tone="info">
                  {txt(`${watchlistRows.length} 笔`, `${watchlistRows.length} items`)}
                </Badge>
              </div>
              <div className={styles.tableScroll}>
                <SortableDataTable<LedgerRow>
                  rows={watchlistRows}
                  columns={watchlistColumns}
                  rowKey="id"
                  caption={txt('在途回款跟踪清单', 'In-Transit Watchlist')}
                  emptyMessage={t.drilldown.noRecords}
                  defaultSort={{ key: 'amountCny', direction: 'desc' }}
                  onRowClick={(row) => {
                    const rowDate = row.date || drillFallbackDate;
                    openDrilldown({
                      titleZh: `${rowDate ? formatDate(rowDate) : currentMonthLabel} · ${row.projectName || row.counterparty}`,
                      titleEn: `${rowDate ? formatDate(rowDate) : currentMonthLabel} · ${row.projectName || row.counterparty}`,
                      filters: {
                        date: rowDate,
                        departmentKey: row.departmentKey === 'rd_period_pool' ? 'all' : row.departmentKey,
                        contractNo: row.contractNo ?? undefined,
                        search: row.contractNo ? undefined : (row.projectName || row.counterparty),
                      },
                    });
                  }}
                />
              </div>
            </GridPanel>
          </>
        )}
      </DashboardGrid>
      )}
    </div>
  );
}

export default MonthOverviewPage;
