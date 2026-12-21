import { useEffect, useMemo, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { ArrowUpRight } from 'lucide-react';
import { ActivityRings, type ActivityMetric, type ActivityRingsDay } from '@local-bi/ui-kit/arc/activity-rings/activity-rings.tsx';
import { AnimatedCounter } from '@local-bi/ui-kit/arc/animated-counter/animated-counter.tsx';
import { Badge } from '@local-bi/ui-kit/arc/badge/badge.tsx';
import { OfficeMap } from '@local-bi/ui-kit/arc/blocks';
import { DonutChart, type DonutChartDatum } from '@local-bi/ui-kit/arc/donut-chart/donut-chart.tsx';
import { EmptyState } from '@local-bi/ui-kit/arc/empty-state/empty-state.tsx';
import { EntityRelationValue } from '@local-bi/ui-kit/arc/entity-relation';
import { ScrollArea } from '@local-bi/ui-kit/arc/scroll-area';
import SegmentedControl from '@local-bi/ui-kit/arc/segmented-control/segmented-control.tsx';
import { SortableDataTable, type DataColumn } from '@local-bi/ui-kit/arc/sortable-data-table/sortable-data-table.tsx';
import { motionTokens } from '@local-bi/ui-kit/arc/lib/motion-tokens.ts';
import {
  ChartAiDrawer,
  ChartAiTrigger,
  type ChartAiConfig,
  useChartAiInsight,
} from '../components/workbench/ChartAiInsight.tsx';
import { DashboardGrid, GridPanel } from '../components/workbench/DashboardGrid.tsx';
import { DataFreshnessPill } from '../components/workbench/DataFreshnessPill.tsx';
import { FilterBar } from '../components/workbench/FilterBar.tsx';
import { Money, PersonField, ProjectField } from '../components/workbench/SensitiveValue.tsx';
import { useNovaPulseAnalytics } from '../analytics/novapulse-analytics-context.tsx';
import { useWorkbench } from '../context/workbench-context.tsx';
import {
  getTodayOverviewSnapshot,
  resolveDepartmentScope,
} from '../data/selectors.ts';
import { buildOfficeMapHubs } from '../data/office-map-data.ts';
import type { CashflowRecord, DepartmentKey, SpendCategoryKey } from '../data/types.ts';
import { useI18n } from '../i18n/context.tsx';
import {
  clampDepartmentScope,
  getAllowedL1KeysFromScope,
  isL2SubDeptAllowed,
  isRecordAllowedByDataSource,
} from '../lib/permissions-scope.ts';
import styles from './TodayOverviewPage.module.css';

type DeptBarDirection = 'outflow' | 'inflow';
type TxFilterTab = 'all' | 'inflow' | 'outflow';

function formatPctVsAvg(pct: number | null): string {
  if (pct === null || !Number.isFinite(pct)) return '—';
  const sign = pct > 0 ? '+' : '';
  return `${sign}${pct.toFixed(1)}%`;
}

type TodayTxRow = CashflowRecord & Record<string, unknown>;

export function TodayOverviewPage() {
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
    formatCurrency,
    formatDate,
    getCategoryLabel,
  } = useI18n();
  const reduceMotion = !!useReducedMotion();
  const isZh = locale === 'zh';
  const txt = (zh: string, en: string) => (isZh ? zh : en);

  const parseTodayQuery = (search: string) => {
    const params = new URLSearchParams(search);
    const nextDeptDir: DeptBarDirection =
      params.get('deptDir') === 'inflow' ? 'inflow' : 'outflow';
    const rawTx = params.get('txFilter');
    const nextTxFilter: TxFilterTab =
      rawTx === 'inflow' || rawTx === 'outflow' ? rawTx : 'all';
    return { deptDir: nextDeptDir, txFilter: nextTxFilter };
  };
  const initialTodayQuery = parseTodayQuery(locationSearch);
  const [deptDir, setDeptDir] = useState<DeptBarDirection>(initialTodayQuery.deptDir);
  const [txFilter, setTxFilter] = useState<TxFilterTab>(initialTodayQuery.txFilter);
  const lastTodaySigRef = useRef<string>(
    JSON.stringify([initialTodayQuery.deptDir, initialTodayQuery.txFilter]),
  );

  useEffect(() => {
    const parsed = parseTodayQuery(locationSearch);
    const sig = JSON.stringify([parsed.deptDir, parsed.txFilter]);
    if (sig === lastTodaySigRef.current) return;
    lastTodaySigRef.current = sig;
    setDeptDir(parsed.deptDir);
    setTxFilter(parsed.txFilter);
  }, [locationSearch]);

  useEffect(() => {
    const sig = JSON.stringify([deptDir, txFilter]);
    if (sig === lastTodaySigRef.current) return;
    lastTodaySigRef.current = sig;
    setRouteQueryParams(
      {
        deptDir: deptDir === 'outflow' ? null : deptDir,
        txFilter: txFilter === 'all' ? null : txFilter,
      },
      { route: 'overview-today' },
    );
  }, [deptDir, setRouteQueryParams, txFilter]);

  const latestBusinessDay =
    dataset.meta.latestBusinessDay ||
    dataset.meta.snapshotDate ||
    dataset.meta.availableDates[dataset.meta.availableDates.length - 1] ||
    '';

  const deptSegmentOptions = useMemo(() => [...departmentOptions], [departmentOptions]);

  const allowedL1Keys = useMemo(
    () => getAllowedL1KeysFromScope(departmentOptions, effectivePermissions, 'overview-today'),
    [departmentOptions, effectivePermissions],
  );
  const effectiveDept: DepartmentKey | 'all' = useMemo(
    () =>
      clampDepartmentScope(
        departmentScope,
        departmentOptions,
        effectivePermissions,
        'overview-today',
      ),
    [departmentOptions, departmentScope, effectivePermissions],
  );
  const allowedDepts = useMemo(
    () => resolveDepartmentScope(role, effectiveDept, dataset, allowedL1Keys),
    [allowedL1Keys, dataset, effectiveDept, role],
  );

  const snapshot = useMemo(
    () =>
      getTodayOverviewSnapshot({
        departmentKey: effectiveDept,
        role,
        date: latestBusinessDay || undefined,
        includePeriodExpense: false,
        locale,
        dataset,
      }),
    [effectiveDept, role, latestBusinessDay, locale, dataset],
  );

  const isDatasetEmpty =
    dataset.departments.length === 0 &&
    (dataset.dailyCashflowSummary?.length ?? 0) === 0 &&
    dataset.records.length === 0;
  const todayDate = snapshot.date || latestBusinessDay;
  const todayDateLabel = todayDate ? formatDate(todayDate) : txt('最新业务日', 'Latest Day');
  const todayShort = todayDate ? todayDate.slice(5) : txt('当日', 'Today');

  const officeMapHubs = useMemo(
    () =>
      buildOfficeMapHubs(dataset, {
        mode: 'today',
        date: todayDate || undefined,
        allowedDepts,
        effectivePermissions,
        directoryUsers,
      }),
    [allowedDepts, dataset, directoryUsers, effectivePermissions, todayDate],
  );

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
            Math.round(deptDir === 'inflow' ? d.inflowCny : d.outflowCny),
          ),
        }))
        .filter((d) => d.value > 0),
    [snapshot.byDepartment, deptDir, isZh],
  );

  const deptRowsWithRatio = useMemo(() => {
    const maxScale = Math.max(
      1,
      ...snapshot.byDepartment.map((d) => Math.max(d.inflowCny, d.outflowCny)),
    );
    return snapshot.byDepartment.map((d) => ({
      ...d,
      ratio: Math.min(100, Math.round((Math.max(d.inflowCny, d.outflowCny) / maxScale) * 100)),
    }));
  }, [snapshot.byDepartment]);

  const isAuthzPending = wb.isAuthenticated && !effectiveAuthzReady;
  const isDetailDenied =
    isAuthzPending || (effectiveAuthzReady && (detailScope === 'denied' || !canDrilldown));
  const detailAllowedSet = useMemo(
    () => new Set<DepartmentKey>(allowedDetailDeptKeys),
    [allowedDetailDeptKeys],
  );

  const scopedDetailRecords = useMemo(() => {
    if (isDetailDenied) return [];
    return snapshot.records.filter((r) => {
      if (effectiveAuthzReady) {
        if (r.departmentKey === 'rd_period_pool') {
          if (
            !allowPeriodExpenseDetail ||
            !isL2SubDeptAllowed(
              r.ownerL2DeptName || r.l2DeptName || '',
              'rd_period_pool',
              effectivePermissions,
              { pageId: 'overview-today' },
            )
          ) {
            return false;
          }
        } else if (
          detailScope === 'scoped' &&
          detailAllowedSet.size > 0 &&
          !detailAllowedSet.has(r.departmentKey)
        ) {
          return false;
        }
        if (!allowPeriodExpenseDetail && r.isPeriodExpense) return false;
      }
      return isRecordAllowedByDataSource(r, effectivePermissions);
    });
  }, [allowPeriodExpenseDetail, detailAllowedSet, detailScope, effectiveAuthzReady, effectivePermissions, isDetailDenied, snapshot.records]);

  const visibleTransactions = useMemo<TodayTxRow[]>(() => {
    const combined =
      txFilter === 'all'
        ? scopedDetailRecords
        : scopedDetailRecords.filter((r) => r.direction === txFilter);
    return combined
      .slice()
      .sort((a, b) => b.amountCny - a.amountCny)
      .map((r) => ({ ...r }));
  }, [scopedDetailRecords, txFilter]);

  const txColumns = useMemo<DataColumn<TodayTxRow>[]>(
    () => [
      {
        key: 'direction',
        label: txt('方向', 'Direction'),
        sortable: true,
        render: (_, row) => (
          <Badge
            size="sm"
            tone={row.direction === 'inflow' ? 'success' : 'neutral'}
          >
            {t.directions[row.direction]}
          </Badge>
        ),
      },
      {
        key: 'categoryKey',
        label: t.drilldown.columns.category,
        sortable: true,
        render: (_, row) => {
          const catLabel = row.subCategory
            ? `${getCategoryLabel(row.categoryKey)} · ${row.subCategory}`
            : getCategoryLabel(row.categoryKey);
          return (
            <span className={styles.txTitle} title={catLabel}>
              {catLabel}
            </span>
          );
        },
      },
      {
        key: 'projectName',
        label: t.drilldown.columns.project,
        sortable: true,
        render: (_, row) => {
          const projLabel = row.projectName || row.counterparty;
          return (
            <EntityRelationValue
              entityType="project"
              entityId={row.contractNo}
              label={projLabel}
              sourceContext="overview-today"
              className={styles.txTitle}
            >
              <ProjectField name={projLabel} />
            </EntityRelationValue>
          );
        },
      },
      {
        key: 'counterparty',
        label: t.drilldown.columns.counterparty,
        sortable: true,
        render: (val) => {
          const text = String(val ?? '').trim();
          return (
            <EntityRelationValue
              entityType="client"
              entityId={text}
              label={text}
              sourceContext="overview-today"
              className={styles.txMuted}
            >
              {text ? <ProjectField name={text} /> : undefined}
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
              sourceContext="overview-today"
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
            sourceContext="overview-today"
            className={styles.txMuted}
          >
            <PersonField name={String(val || '')} userId={row.userId} showAvatar />
          </EntityRelationValue>
        ),
      },
      {
        key: 'amountCny',
        label: t.drilldown.columns.amount,
        numeric: true,
        sortable: true,
        render: (val, row) => {
          const signedVal = row.direction === 'outflow' ? -Number(val) : Number(val);
          return (
            <span
              className={`${styles.numCell} ${
                row.direction === 'inflow' ? styles.kpiPositive : styles.kpiNegative
              }`}
            >
              {formatCurrency(signedVal, { signed: true })}
            </span>
          );
        },
      },
    ],
    [t, formatCurrency, getCategoryLabel, getDepartmentLabel, isZh],
  );

  const openFullTodayLedger = () => {
    openDrilldown({
      titleZh: `${todayDateLabel} · ${getDepartmentLabel(effectiveDept)} 全量流水`,
      titleEn: `${todayDateLabel} · ${getDepartmentLabel(effectiveDept)} Full Ledger`,
      filters: {
        date: todayDate || undefined,
        departmentKey: effectiveDept,
        direction: 'all',
        includePeriodExpense: false,
      },
      defaultSort: { field: 'amountCny', dir: 'desc' },
    });
  };

  const handleCategoryDrilldown = (key: string) => {
    if (key === '__other') {
      openDrilldown({
        titleZh: `${todayDateLabel} · 当日支出占用明细`,
        titleEn: `${todayDateLabel} · Today Spend Records`,
        filters: {
          date: todayDate || undefined,
          departmentKey: effectiveDept,
          direction: 'outflow',
          includePeriodExpense: false,
        },
        defaultSort: { field: 'amountCny', dir: 'desc' },
      });
      return;
    }
    const categoryKey = key as SpendCategoryKey;
    openDrilldown({
      titleZh: `${todayDateLabel} · ${getCategoryLabel(categoryKey)}`,
      titleEn: `${todayDateLabel} · ${getCategoryLabel(categoryKey)}`,
      filters: {
        date: todayDate || undefined,
        departmentKey: effectiveDept,
        direction: 'outflow',
        categoryKey,
        includePeriodExpense: false,
      },
      defaultSort: { field: 'amountCny', dir: 'desc' },
    });
  };

  const handleDepartmentDrilldown = (deptKey: DepartmentKey) => {
    openDrilldown({
      titleZh: `${todayDateLabel} · ${getDepartmentLabel(deptKey)}`,
      titleEn: `${todayDateLabel} · ${getDepartmentLabel(deptKey)}`,
      filters: {
        date: todayDate || undefined,
        departmentKey: deptKey,
        direction: 'all',
        includePeriodExpense: false,
      },
      defaultSort: { field: 'amountCny', dir: 'desc' },
    });
  };

  const cardTap = reduceMotion ? undefined : { scale: 0.99 };
  const cardTransition = reduceMotion ? { duration: 0 } : motionTokens.spring.snappy;

  const maxInflowBench = Math.max(1, snapshot.inflowCny, snapshot.avg30DayInflowCny);
  const maxOutflowBench = Math.max(1, snapshot.outflowCny, snapshot.avg30DayOutflowCny);
  const maxNetBench = Math.max(
    1,
    Math.abs(snapshot.netCashflowCny),
    Math.abs(snapshot.avg30DayNetCny),
  );

  const todaySpendAiConfig = useMemo<ChartAiConfig>(() => {
    const top3 = snapshot.spendByCategory.slice(0, 3);
    const drivers: ChartAiConfig['answer']['drivers'] = top3.map((item, idx) => ({
      id: `td-cat-${item.categoryKey}`,
      label: `${getCategoryLabel(item.categoryKey)} (${item.sharePct.toFixed(1)}%)`,
      value: item.amountCny,
      formatted: formatCompactCurrency(item.amountCny),
      tone: idx === 0 ? 'bad' : 'neutral',
    }));
    const first = top3[0];
    return {
      chartTitle: txt('当日支出结构分布', 'Today Spend Breakdown'),
      answer: {
        segments: [
          {
            text: first
              ? txt(`${formatDate(snapshot.date)} 当日支出由 `, `On ${formatDate(snapshot.date)}, spend is led by `)
              : txt('当日暂无运营支出记录。', 'No operating spend recorded today.'),
          },
          {
            text: first ? `${getCategoryLabel(first.categoryKey)} (${first.sharePct.toFixed(1)}%)` : '',
            driver: first ? `td-cat-${first.categoryKey}` : undefined,
          },
          {
            text: first
              ? txt(
                  ` 主导，合计当日支出 ${formatCompactCurrency(snapshot.outflowCny)}。`,
                  ` out of ${formatCompactCurrency(snapshot.outflowCny)} total today.`,
                )
              : '',
          },
        ],
        drivers,
      },
      followUps: [
        {
          id: 'td-vs-30d',
          label: txt('对比 30 日日均', 'vs 30-day avg'),
          answer: {
            segments: [
              {
                text: txt(
                  `当日支出 ${formatCompactCurrency(snapshot.outflowCny)}，较近 30 日日均 (${formatCompactCurrency(snapshot.avg30DayOutflowCny)}) ${formatPctVsAvg(snapshot.outflowVsAvgPct)}。`,
                  `Today spend (${formatCompactCurrency(snapshot.outflowCny)}) is ${formatPctVsAvg(snapshot.outflowVsAvgPct)} vs 30-day avg (${formatCompactCurrency(snapshot.avg30DayOutflowCny)}).`,
                ),
              },
            ],
            drivers,
          },
        },
      ],
      askAiPrompt: isZh
        ? `拆解 ${formatDate(snapshot.date)} 当日支出占用明细与 30 日日均对比`
        : `Break down ${formatDate(snapshot.date)} spend vs 30-day average`,
    };
  }, [formatCompactCurrency, formatDate, getCategoryLabel, isZh, snapshot.avg30DayOutflowCny, snapshot.date, snapshot.outflowCny, snapshot.outflowVsAvgPct, snapshot.spendByCategory]);

  const todayDeptAiConfig = useMemo<ChartAiConfig>(() => {
    const sorted = [...snapshot.byDepartment].sort((a, b) =>
      deptDir === 'inflow' ? b.inflowCny - a.inflowCny : b.outflowCny - a.outflowCny,
    );
    const drivers: ChartAiConfig['answer']['drivers'] = sorted.slice(0, 3).map((d, idx) => {
      const val = deptDir === 'inflow' ? d.inflowCny : d.outflowCny;
      return {
        id: `td-dept-${d.departmentKey}`,
        label: isZh ? d.nameZh : d.nameEn,
        value: val,
        formatted: formatCompactCurrency(val),
        tone: deptDir === 'inflow' ? 'good' : idx === 0 ? 'bad' : 'neutral',
      };
    });
    const lead = sorted[0];
    return {
      chartTitle: txt('当日各部门现金流分布', 'Today Department Breakdown'),
      answer: {
        segments: [
          {
            text: lead
              ? txt(
                  `${formatDate(snapshot.date)} 当日 ${isZh ? lead.nameZh : lead.nameEn} ${deptDir === 'inflow' ? '回款' : '支出'}最高（`,
                  `On ${formatDate(snapshot.date)}, ${isZh ? lead.nameZh : lead.nameEn} leads in ${deptDir === 'inflow' ? 'receipts' : 'payments'} (`,
                )
              : txt('当日暂无部门流水。', 'No department records today.'),
          },
          {
            text: lead
              ? formatCompactCurrency(deptDir === 'inflow' ? lead.inflowCny : lead.outflowCny)
              : '',
            driver: lead ? `td-dept-${lead.departmentKey}` : undefined,
          },
          {
            text: lead
              ? txt(
                  `），当日净现金流 ${formatCompactCurrency(lead.netCashflowCny, { signed: true })}。`,
                  `), netting ${formatCompactCurrency(lead.netCashflowCny, { signed: true })}.`,
                )
              : '',
          },
        ],
        drivers,
      },
      followUps: [
        {
          id: 'td-net-summary',
          label: txt('当日收支总盘', 'Today net summary'),
          answer: {
            segments: [
              {
                text: txt(
                  `当日合计回款 ${formatCompactCurrency(snapshot.inflowCny)}、支出 ${formatCompactCurrency(snapshot.outflowCny)}，净流 ${formatCompactCurrency(snapshot.netCashflowCny, { signed: true })}。`,
                  `Total receipts ${formatCompactCurrency(snapshot.inflowCny)} vs ${formatCompactCurrency(snapshot.outflowCny)} spend (${formatCompactCurrency(snapshot.netCashflowCny, { signed: true })} net).`,
                ),
              },
            ],
            drivers,
          },
        },
        {
          id: 'td-tx-count',
          label: txt('当日流水笔数', 'Transaction counts'),
          answer: {
            segments: [
              {
                text: txt(
                  `共 ${snapshot.txCount} 笔交易（${snapshot.inflowTxCount} 笔回款 / ${snapshot.outflowTxCount} 笔支出）。`,
                  `${snapshot.txCount} transactions today (${snapshot.inflowTxCount} receipts / ${snapshot.outflowTxCount} payments).`,
                ),
              },
            ],
            drivers,
          },
        },
      ],
      askAiPrompt: isZh
        ? `汇总 ${formatDate(snapshot.date)} 各部门当日回款与支出明细`
        : `Summarize ${formatDate(snapshot.date)} receipts and payments by department`,
    };
  }, [deptDir, formatCompactCurrency, formatDate, isZh, snapshot.byDepartment, snapshot.date, snapshot.inflowCny, snapshot.inflowTxCount, snapshot.netCashflowCny, snapshot.outflowCny, snapshot.outflowTxCount, snapshot.txCount]);

  const todaySpendAi = useChartAiInsight(todaySpendAiConfig);
  const todayDeptAi = useChartAiInsight(todayDeptAiConfig);

  const ringsData = useMemo(() => {
    const allowedSet = new Set(allowedDepts);
    const totalDepts = Math.max(1, dataset.departments.length);
    const scopeScale =
      allowedDepts.length >= totalDepts ? 1 : Math.max(0.25, allowedDepts.length / totalDepts);
    const dailyMap = new Map<string, { inflow: number; outflow: number; count: number }>();
    const dailySummaryRows = dataset.dailyCashflowSummary ?? [];
    const useDailySummary =
      dataset.meta.hasDailyCashflowSummarySlice === true || dailySummaryRows.length > 0;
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
        if (!r.bizDate || (latestBusinessDay && r.bizDate > latestBusinessDay)) continue;
        const entry = dailyMap.get(r.bizDate) ?? { inflow: 0, outflow: 0, count: 0 };
        if (r.direction === 'inflow') entry.inflow += r.amountCny;
        else entry.outflow += r.amountCny;
        entry.count += r.recordCount;
        dailyMap.set(r.bizDate, entry);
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
        if (latestBusinessDay && r.date > latestBusinessDay) continue;
        const entry = dailyMap.get(r.date) ?? { inflow: 0, outflow: 0, count: 0 };
        if (r.direction === 'inflow') entry.inflow += r.amountCny;
        else entry.outflow += r.amountCny;
        entry.count += 1;
        dailyMap.set(r.date, entry);
      }
    }
    const sortedDates = Array.from(dailyMap.keys()).sort().slice(-7);
    const receiptGoalW = Math.round(50 * scopeScale);
    const spendCapW = Math.round(28 * scopeScale);
    const txGoal = Math.round(32 * scopeScale);

    const metrics: ActivityMetric[] = [
      {
        id: 'receipts',
        label: txt('当日回款', 'Receipts'),
        unit: txt('万', 'x10k'),
        goal: receiptGoalW,
        color: 'var(--series-1)',
        sensitive: true,
      },
      {
        id: 'spend',
        label: txt('支出控制', 'Spend Cap'),
        unit: txt('万', 'x10k'),
        goal: spendCapW,
        color: 'var(--series-3)',
        sensitive: true,
      },
      {
        id: 'txCount',
        label: txt('结算笔数', 'Entries'),
        unit: txt('笔', 'tx'),
        goal: txGoal,
        color: 'var(--series-2)',
        sensitive: false,
      },
    ];

    const days: ActivityRingsDay[] = sortedDates.map((dateStr) => {
      const stats = dailyMap.get(dateStr)!;
      const mmdd = dateStr.slice(5);
      return {
        id: dateStr,
        label: formatDate(dateStr),
        short: mmdd,
        values: {
          receipts: Math.round((stats.inflow / 1e4) * 10) / 10,
          spend: Math.round((stats.outflow / 1e4) * 10) / 10,
          txCount: stats.count,
        },
      };
    });
    return { metrics, days };
  }, [allowedDepts, dataset.dailyCashflowSummary, dataset.departments.length, dataset.meta.hasDailyCashflowSummarySlice, dataset.records, formatDate, isZh, latestBusinessDay]);

  const ringsAiConfig = useMemo<ChartAiConfig>(() => {
    const drivers: ChartAiConfig['answer']['drivers'] = [
      {
        id: 'ring-receipts',
        label: txt('当日回款', 'Today Receipts'),
        value: snapshot.inflowCny,
        formatted: formatCompactCurrency(snapshot.inflowCny),
        tone: 'good',
      },
      {
        id: 'ring-spend',
        label: txt('当日支出', 'Today Spend'),
        value: snapshot.outflowCny,
        formatted: formatCompactCurrency(snapshot.outflowCny),
        tone: snapshot.outflowCny <= snapshot.avg30DayOutflowCny ? 'good' : 'bad',
      },
    ];
    return {
      chartTitle: txt('当日经营目标进度环', 'Daily Operating Target Rings'),
      answer: {
        segments: [
          {
            text: txt(
              `${formatDate(snapshot.date)} 当日回款达 `,
              `On ${formatDate(snapshot.date)}, collections reached `,
            ),
          },
          {
            text: formatCompactCurrency(snapshot.inflowCny),
            driver: 'ring-receipts',
          },
          {
            text: txt(
              `（超额完成日均回款目标并进入第二圈溢出环），同日支出控制在 `,
              ` (wrapping into the second lap past 100% target), while payments stood at `,
            ),
          },
          {
            text: formatCompactCurrency(snapshot.outflowCny),
            driver: 'ring-spend',
          },
          {
            text: txt('。', '.'),
          },
        ],
        drivers,
      },
      followUps: [
        {
          id: 'rings-7d',
          label: txt('近7个营业日节奏对比', '7-day operating rhythm'),
          answer: {
            segments: [
              {
                text: txt(
                  '点击下方日期条可回放近 7 个核心营业日的三环闭合状态，外环越过 100% 后自动沿内缘绕行第二圈。',
                  'Pick any of the 7 recent business days below to replay target closure and over-goal 2nd-lap wrap behavior.',
                ),
              },
            ],
            drivers,
          },
        },
      ],
      askAiPrompt: txt(
        '对比近 7 个营业日回款、支出与交易笔数达成度，评估月末回款冲刺效率。',
        'Evaluate month-end collection efficiency across the last 7 active business days.',
      ),
    };
  }, [formatCompactCurrency, formatDate, isZh, snapshot.avg30DayOutflowCny, snapshot.date, snapshot.inflowCny, snapshot.outflowCny]);
  const ringsAi = useChartAiInsight(ringsAiConfig);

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
            asOfDate={todayDate}
            meta={dataset.meta}
            data-testid="today-data-freshness"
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
        <GridPanel span={3} as="div" surface="plain">
          <motion.button
            type="button"
            className={styles.kpiCard}
            data-bi-panel="true"
            whileTap={cardTap}
            transition={cardTransition}
            onClick={() =>
              openDrilldown({
                titleZh: `${todayDateLabel} · 当日实际回款`,
                titleEn: `${todayDateLabel} · Today Receipts`,
                filters: {
                  date: todayDate || undefined,
                  departmentKey: effectiveDept,
                  direction: 'inflow',
                  includePeriodExpense: false,
                },
                defaultSort: { field: 'amountCny', dir: 'desc' },
              })
            }
          >
            <div className={styles.kpiTop}>
              <p className={styles.kpiLabel}>{txt('当日回款', 'Today Receipts')}</p>
              <Badge
                size="sm"
                tone={
                  snapshot.inflowVsAvgPct !== null && snapshot.inflowVsAvgPct >= 0
                    ? 'success'
                    : 'neutral'
                }
              >
                {formatPctVsAvg(snapshot.inflowVsAvgPct)}
              </Badge>
            </div>
            <div className={styles.kpiValueRow}>
              <Money value={snapshot.inflowCny} animated />
            </div>
            <div className={styles.kpiFooter}>
              <span className={styles.kpiSub}>
                {`${t.overview.dailyAverage30d} `}
                <Money value={snapshot.avg30DayInflowCny} compact />
              </span>
              <ArrowUpRight size={15} strokeWidth={1.75} className={styles.kpiArrow} aria-hidden="true" />
            </div>
          </motion.button>
        </GridPanel>

        <GridPanel span={3} as="div" surface="plain">
          <motion.button
            type="button"
            className={styles.kpiCard}
            data-bi-panel="true"
            whileTap={cardTap}
            transition={cardTransition}
            onClick={() =>
              openDrilldown({
                titleZh: `${todayDateLabel} · 当日支出占用`,
                titleEn: `${todayDateLabel} · Today Payments`,
                filters: {
                  date: todayDate || undefined,
                  departmentKey: effectiveDept,
                  direction: 'outflow',
                  includePeriodExpense: false,
                },
                defaultSort: { field: 'amountCny', dir: 'desc' },
              })
            }
          >
            <div className={styles.kpiTop}>
              <p className={styles.kpiLabel}>{txt('当日支出', 'Today Payments')}</p>
              <Badge
                size="sm"
                tone={
                  snapshot.outflowVsAvgPct !== null && snapshot.outflowVsAvgPct <= 0
                    ? 'success'
                    : 'warning'
                }
              >
                {formatPctVsAvg(snapshot.outflowVsAvgPct)}
              </Badge>
            </div>
            <div className={styles.kpiValueRow}>
              <Money value={snapshot.outflowCny} animated />
            </div>
            <div className={styles.kpiFooter}>
              <span className={styles.kpiSub}>
                {`${t.overview.dailyAverage30d} `}
                <Money value={snapshot.avg30DayOutflowCny} compact />
              </span>
              <ArrowUpRight size={15} strokeWidth={1.75} className={styles.kpiArrow} aria-hidden="true" />
            </div>
          </motion.button>
        </GridPanel>

        <GridPanel span={3} as="div" surface="plain">
          <motion.button
            type="button"
            className={styles.kpiCard}
            data-bi-panel="true"
            whileTap={cardTap}
            transition={cardTransition}
            onClick={openFullTodayLedger}
          >
            <div className={styles.kpiTop}>
              <p className={styles.kpiLabel}>{txt('当日净现金流', 'Today Net Flow')}</p>
              <Badge size="sm" tone={snapshot.netCashflowCny >= 0 ? 'success' : 'danger'}>
                {snapshot.netCashflowCny >= 0 ? t.overview.selfFunding : t.overview.advancingCash}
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
                {`${t.overview.dailyAverage30d} `}
                <Money value={snapshot.avg30DayNetCny} compact signed />
              </span>
              <ArrowUpRight size={15} strokeWidth={1.75} className={styles.kpiArrow} aria-hidden="true" />
            </div>
          </motion.button>
        </GridPanel>

        <GridPanel span={3} as="div" surface="plain">
          <motion.button
            type="button"
            className={styles.kpiCard}
            data-bi-panel="true"
            whileTap={cardTap}
            transition={cardTransition}
            onClick={openFullTodayLedger}
          >
            <div className={styles.kpiTop}>
              <p className={styles.kpiLabel}>{txt('当日交易笔数', 'Today Transactions')}</p>
              <Badge size="sm" tone="info">
                {txt(
                  `${snapshot.inflowTxCount} 收 / ${snapshot.outflowTxCount} 支`,
                  `${snapshot.inflowTxCount} in / ${snapshot.outflowTxCount} out`,
                )}
              </Badge>
            </div>
            <div className={styles.kpiValueRow}>
              <AnimatedCounter value={snapshot.txCount} decimals={0} animateOnView />
            </div>
            <div className={styles.kpiFooter}>
              <span className={styles.kpiSub}>{t.kpi.clickToDrilldown}</span>
              <ArrowUpRight size={15} strokeWidth={1.75} className={styles.kpiArrow} aria-hidden="true" />
            </div>
          </motion.button>
        </GridPanel>

        <GridPanel span={6} as="section" surface="card" className={styles.cardPanel}>
          <div className={styles.cardHeader}>
            <h2 className={styles.cardTitle}>
              {txt('当日经营目标进度', 'Daily Operating Targets')}
            </h2>
            <ChartAiTrigger {...ringsAi.triggerProps} />
          </div>
          {ringsData.days.length === 0 ? (
            <EmptyState
              title={t.drilldown.noRecords}
              description={txt('当前范围暂无营业日进度记录', 'No daily operating metrics available')}
            />
          ) : (
            <div className={styles.ringsWrap}>
              <ActivityRings
                className={styles.ringsRoot}
                label={txt('当日经营目标进度', 'Daily Operating Targets')}
                metrics={ringsData.metrics}
                days={ringsData.days}
                defaultDay={ringsData.days[ringsData.days.length - 1]?.id}
                masked={privacyMask}
              />
            </div>
          )}
          <ChartAiDrawer
            {...ringsAi.drawerProps}
            renderChart={() =>
              ringsData.days.length === 0 ? null : (
                <div className={styles.ringsWrap}>
                  <ActivityRings
                    className={styles.ringsRoot}
                    label={txt('当日经营目标进度', 'Daily Operating Targets')}
                    metrics={ringsData.metrics}
                    days={ringsData.days}
                    defaultDay={ringsData.days[ringsData.days.length - 1]?.id}
                    masked={privacyMask}
                  />
                </div>
              )
            }
          />
        </GridPanel>

        <GridPanel span={6} as="section" surface="card" className={styles.cardPanel}>
          <div className={styles.cardHeader}>
            <h2 className={styles.cardTitle}>
              {txt('当日表现对比 30 日日均基准', 'Today vs 30-Day Daily Average')}
            </h2>
          </div>

          <div className={styles.benchmarkGrid}>
            <button
              type="button"
              className={styles.benchmarkCell}
              onClick={() =>
                openDrilldown({
                  titleZh: `${todayDateLabel} · 当日实际回款`,
                  titleEn: `${todayDateLabel} · Today Receipts`,
                  filters: {
                    date: todayDate || undefined,
                    departmentKey: effectiveDept,
                    direction: 'inflow',
                    includePeriodExpense: false,
                  },
                })
              }
            >
              <div className={styles.benchmarkTop}>
                <span className={styles.benchmarkLabel}>{txt('实际回款', 'Receipts')}</span>
                <Badge size="sm" tone="success">
                  {formatPctVsAvg(snapshot.inflowVsAvgPct)}
                </Badge>
              </div>
              <div className={styles.benchmarkValues}>
                <span className={styles.benchmarkToday}>
                  <Money value={snapshot.inflowCny} compact />
                </span>
                <span className={styles.benchmarkAvg}>
                  {`${t.overview.dailyAverage30d} `}
                  <Money value={snapshot.avg30DayInflowCny} compact />
                </span>
              </div>
              <div className={styles.benchmarkBars} aria-hidden="true">
                <div className={styles.barLine}>
                  <span className={styles.barLineLabel}>{todayShort}</span>
                  <span className={styles.barTrack}>
                    <span
                      className={styles.barFillToday}
                      data-tone="positive"
                      style={{
                        width: `${Math.round((snapshot.inflowCny / maxInflowBench) * 100)}%`,
                      }}
                    />
                  </span>
                </div>
                <div className={styles.barLine}>
                  <span className={styles.barLineLabel}>{t.overview.dailyAverage30d}</span>
                  <span className={styles.barTrack}>
                    <span
                      className={styles.barFillAvg}
                      style={{
                        width: `${Math.round((snapshot.avg30DayInflowCny / maxInflowBench) * 100)}%`,
                      }}
                    />
                  </span>
                </div>
              </div>
            </button>

            <button
              type="button"
              className={styles.benchmarkCell}
              onClick={() =>
                openDrilldown({
                  titleZh: `${todayDateLabel} · 当日支出占用`,
                  titleEn: `${todayDateLabel} · Today Payments`,
                  filters: {
                    date: todayDate || undefined,
                    departmentKey: effectiveDept,
                    direction: 'outflow',
                    includePeriodExpense: false,
                  },
                })
              }
            >
              <div className={styles.benchmarkTop}>
                <span className={styles.benchmarkLabel}>{txt('支出占用', 'Payments')}</span>
                <Badge
                  size="sm"
                  tone={
                    snapshot.outflowVsAvgPct !== null && snapshot.outflowVsAvgPct <= 0
                      ? 'success'
                      : 'warning'
                  }
                >
                  {formatPctVsAvg(snapshot.outflowVsAvgPct)}
                </Badge>
              </div>
              <div className={styles.benchmarkValues}>
                <span className={styles.benchmarkToday}>
                  <Money value={snapshot.outflowCny} compact />
                </span>
                <span className={styles.benchmarkAvg}>
                  {`${t.overview.dailyAverage30d} `}
                  <Money value={snapshot.avg30DayOutflowCny} compact />
                </span>
              </div>
              <div className={styles.benchmarkBars} aria-hidden="true">
                <div className={styles.barLine}>
                  <span className={styles.barLineLabel}>{todayShort}</span>
                  <span className={styles.barTrack}>
                    <span
                      className={styles.barFillToday}
                      data-tone="negative"
                      style={{
                        width: `${Math.round((snapshot.outflowCny / maxOutflowBench) * 100)}%`,
                      }}
                    />
                  </span>
                </div>
                <div className={styles.barLine}>
                  <span className={styles.barLineLabel}>{t.overview.dailyAverage30d}</span>
                  <span className={styles.barTrack}>
                    <span
                      className={styles.barFillAvg}
                      style={{
                        width: `${Math.round((snapshot.avg30DayOutflowCny / maxOutflowBench) * 100)}%`,
                      }}
                    />
                  </span>
                </div>
              </div>
            </button>

            <button
              type="button"
              className={styles.benchmarkCell}
              onClick={openFullTodayLedger}
            >
              <div className={styles.benchmarkTop}>
                <span className={styles.benchmarkLabel}>{t.kpi.netCashflow}</span>
                <Badge size="sm" tone={snapshot.netCashflowCny >= 0 ? 'success' : 'danger'}>
                  {snapshot.netCashflowCny >= 0 ? t.overview.selfFunding : t.overview.advancingCash}
                </Badge>
              </div>
              <div className={styles.benchmarkValues}>
                <span
                  className={`${styles.benchmarkToday} ${
                    snapshot.netCashflowCny >= 0 ? styles.kpiPositive : styles.kpiNegative
                  }`}
                >
                  {formatCompactCurrency(snapshot.netCashflowCny, { signed: true })}
                </span>
                <span className={styles.benchmarkAvg}>
                  {`${t.overview.dailyAverage30d} ${formatCompactCurrency(snapshot.avg30DayNetCny, { signed: true })}`}
                </span>
              </div>
              <div className={styles.benchmarkBars} aria-hidden="true">
                <div className={styles.barLine}>
                  <span className={styles.barLineLabel}>{todayShort}</span>
                  <span className={styles.barTrack}>
                    <span
                      className={styles.barFillToday}
                      data-tone={snapshot.netCashflowCny >= 0 ? 'positive' : 'negative'}
                      style={{
                        width: `${Math.round((Math.abs(snapshot.netCashflowCny) / maxNetBench) * 100)}%`,
                      }}
                    />
                  </span>
                </div>
                <div className={styles.barLine}>
                  <span className={styles.barLineLabel}>{t.overview.dailyAverage30d}</span>
                  <span className={styles.barTrack}>
                    <span
                      className={styles.barFillAvg}
                      style={{
                        width: `${Math.round((Math.abs(snapshot.avg30DayNetCny) / maxNetBench) * 100)}%`,
                      }}
                    />
                  </span>
                </div>
              </div>
            </button>
          </div>
          {(snapshot.inTransitCny > 0 || snapshot.periodExpenseExcludedCny > 0) && (
            <div className={styles.benchmarkMetaStrip}>
              <div className={styles.benchmarkMetaItem} data-testid="today-in-transit-kpi">
                <span className={styles.benchmarkMetaLabel}>
                  {txt('在途 / 待回款储备', 'In-Transit / Reserve')}
                </span>
                <span className={styles.benchmarkMetaValue}>
                  <Money value={snapshot.inTransitCny} compact />
                </span>
              </div>
              <div className={styles.benchmarkMetaItem} data-testid="today-period-excluded-kpi">
                <span className={styles.benchmarkMetaLabel}>
                  {txt('已剔除集团期间费用', 'Excluded Period Expense')}
                </span>
                <span className={styles.benchmarkMetaValue}>
                  <Money value={snapshot.periodExpenseExcludedCny} compact />
                </span>
              </div>
            </div>
          )}
        </GridPanel>

        <GridPanel span={12} as="div" surface="plain">
          <OfficeMap
            locale={locale}
            title={txt(`全球项目区域收支 · 今日（${todayDateLabel}）`, `Global Project Revenue & Spend · Today (${todayDateLabel})`)}
            hubs={officeMapHubs}
            masked={privacyMask}
            formatAmount={(v) => formatCompactCurrency(v)}
            data-testid="today-office-map"
          />
        </GridPanel>

        <GridPanel span={6} as="section" surface="card" className={styles.cardPanel}>
          <div className={styles.cardHeader}>
            <h2 className={styles.cardTitle}>
              {txt('当日支出结构分布', 'Today Spend Breakdown')}
            </h2>
            <div className={styles.cardControls}>
              <Badge size="sm" tone="neutral">
                {txt(`${snapshot.spendByCategory.length} 项`, `${snapshot.spendByCategory.length} items`)}
              </Badge>
              <ChartAiTrigger {...todaySpendAi.triggerProps} />
            </div>
          </div>

          {categoryDonutData.length === 0 ? (
            <EmptyState
              title={t.drilldown.noRecords}
              description={txt('当日暂无支出占用记录', 'No payments recorded today')}
            />
          ) : (
            <div className={styles.compositionStack}>
              <DonutChart
                data={categoryDonutData}
                label={txt('当日支出结构分布', 'Today Spend Breakdown')}
                totalLabel={txt('当日支出', 'Today Spend')}
                otherLabel={txt('其他分项', 'Other')}
                emptyLabel={t.drilldown.noRecords}
                legend={categoryDonutData.length > 1}
                legendAction="select"
                maxSegments={6}
                formatValue={(v) => formatCompactCurrency(v)}
                onSliceClick={(datum) => handleCategoryDrilldown(datum.key)}
              />

              <ScrollArea axis="vertical" className={styles.cappedListArea}>
                <ul className={styles.drillList}>
                  {snapshot.spendByCategory.map((item) => (
                    <li key={item.categoryKey}>
                      <button
                        type="button"
                        className={styles.drillRow}
                        onClick={() => handleCategoryDrilldown(item.categoryKey)}
                      >
                        <div className={styles.drillInfo}>
                          <div className={styles.drillNameLine}>
                            <span className={styles.drillName}>
                              {getCategoryLabel(item.categoryKey)}
                            </span>
                          </div>
                          <span className={styles.drillMeta}>
                            {txt(
                              `${item.txCount} 笔 · 占当日支出 ${item.sharePct.toFixed(1)}%`,
                              `${item.txCount} tx · ${item.sharePct.toFixed(1)}% of spend`,
                            )}
                          </span>
                          <span className={styles.track} aria-hidden="true">
                            <span
                              className={styles.fill}
                              style={{ width: `${Math.min(100, Math.round(item.sharePct))}%` }}
                            />
                          </span>
                        </div>
                        <div className={styles.drillAmountCol}>
                          <div className={styles.drillAmountStack}>
                            <span className={styles.drillAmount}>
                              {formatCompactCurrency(item.amountCny)}
                            </span>
                          </div>
                          <ArrowUpRight size={14} strokeWidth={1.75} className={styles.kpiArrow} aria-hidden="true" />
                        </div>
                      </button>
                    </li>
                  ))}
                </ul>
              </ScrollArea>
            </div>
          )}

          <ChartAiDrawer
            {...todaySpendAi.drawerProps}
            renderChart={() =>
              categoryDonutData.length === 0 ? (
                <EmptyState
                  title={t.drilldown.noRecords}
                  description={txt('当日暂无支出占用记录', 'No payments recorded today')}
                />
              ) : (
                <div className={styles.chartWrap}>
                  <DonutChart
                    data={categoryDonutData}
                    label={txt('当日支出结构分布', 'Today Spend Breakdown')}
                    totalLabel={txt('当日支出', 'Today Spend')}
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
              {txt('当日各部门现金流分布', 'Today Department Breakdown')}
            </h2>
            <div className={styles.cardControls}>
              <SegmentedControl
                label={txt('当日部门指标', 'Today department metric')}
                value={deptDir}
                onValueChange={(v) => setDeptDir(v as DeptBarDirection)}
                options={[
                  { value: 'outflow', label: txt('支出', 'Payments') },
                  { value: 'inflow', label: txt('回款', 'Receipts') },
                ]}
              />
              <ChartAiTrigger {...todayDeptAi.triggerProps} />
            </div>
          </div>

          <div className={styles.chartWrap}>
            {deptDonutData.length === 0 ? (
              <EmptyState
                title={t.drilldown.noRecords}
                description={
                  deptDir === 'inflow'
                    ? txt('当日暂无回款记录', 'No receipts recorded today')
                    : txt('当日暂无支出记录', 'No payments recorded today')
                }
              />
            ) : (
              <DonutChart
                data={deptDonutData}
                label={
                  deptDir === 'inflow'
                    ? txt('当日各部门回款', 'Today Receipts by Dept')
                    : txt('当日各部门支出', 'Today Payments by Dept')
                }
                totalLabel={
                  deptDir === 'inflow' ? txt('当日回款', 'Today Receipts') : txt('当日支出', 'Today Payments')
                }
                otherLabel={txt('其他部门', 'Other')}
                emptyLabel={t.drilldown.noRecords}
                legend={deptDonutData.length > 1}
                legendAction="select"
                maxSegments={5}
                formatValue={(v) => formatCompactCurrency(v)}
                onSliceClick={(datum) =>
                  handleDepartmentDrilldown(datum.key as DepartmentKey)
                }
              />
            )}
          </div>

          <ScrollArea axis="vertical" className={styles.cappedListArea}>
            <ul className={styles.drillList}>
              {deptRowsWithRatio.map((dept) => (
                <li key={dept.departmentKey}>
                  <button
                    type="button"
                    className={styles.drillRow}
                    onClick={() => handleDepartmentDrilldown(dept.departmentKey)}
                  >
                    <div className={styles.drillInfo}>
                      <div className={styles.drillNameLine}>
                        <span className={styles.drillName}>
                          {isZh ? dept.nameZh : dept.nameEn}
                        </span>
                        <Badge size="sm" tone="neutral">
                          {txt(`${dept.txCount} 笔`, `${dept.txCount} tx`)}
                        </Badge>
                      </div>
                      <span className={styles.drillMeta}>
                        {txt(
                          `回款 ${formatCompactCurrency(dept.inflowCny)} · 支出 ${formatCompactCurrency(dept.outflowCny)}`,
                          `In ${formatCompactCurrency(dept.inflowCny)} · Out ${formatCompactCurrency(dept.outflowCny)}`,
                        )}
                      </span>
                      <span className={styles.track} aria-hidden="true">
                        <span
                          className={styles.fill}
                          data-tone={dept.netCashflowCny >= 0 ? 'positive' : 'negative'}
                          style={{ width: `${dept.ratio}%` }}
                        />
                      </span>
                    </div>
                    <div className={styles.drillAmountCol}>
                      <div className={styles.drillAmountStack}>
                        <span
                          className={`${styles.drillAmount} ${
                            dept.netCashflowCny >= 0 ? styles.kpiPositive : styles.kpiNegative
                          }`}
                        >
                          {formatCompactCurrency(dept.netCashflowCny, { signed: true })}
                        </span>
                        <span className={styles.drillSub}>{t.kpi.netCashflow}</span>
                      </div>
                      <ArrowUpRight size={14} strokeWidth={1.75} className={styles.kpiArrow} aria-hidden="true" />
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          </ScrollArea>

          <ChartAiDrawer
            {...todayDeptAi.drawerProps}
            renderChart={() =>
              deptDonutData.length === 0 ? (
                <EmptyState
                  title={t.drilldown.noRecords}
                  description={
                    deptDir === 'inflow'
                      ? txt('当日暂无回款记录', 'No receipts recorded today')
                      : txt('当日暂无支出记录', 'No payments recorded today')
                  }
                />
              ) : (
                <div className={styles.chartWrap}>
                  <DonutChart
                    data={deptDonutData}
                    label={
                      deptDir === 'inflow'
                        ? txt('当日各部门回款', 'Today Receipts by Dept')
                        : txt('当日各部门支出', 'Today Payments by Dept')
                    }
                    totalLabel={
                      deptDir === 'inflow' ? txt('当日回款', 'Today Receipts') : txt('当日支出', 'Today Payments')
                    }
                    otherLabel={txt('其他部门', 'Other')}
                    emptyLabel={t.drilldown.noRecords}
                    legend={deptDonutData.length > 1}
                    legendAction="toggle"
                    maxSegments={5}
                    formatValue={(v) => formatCompactCurrency(v)}
                  />
                </div>
              )
            }
          />
        </GridPanel>

        {isDetailDenied ? (
          <GridPanel
            span={12}
            as="section"
            surface="card"
            className={styles.cardPanel}
          >
            <div data-testid="today-detail-no-permission">
              <div className={styles.cardHeader}>
                <h2 className={styles.cardTitle}>{t.overview.todayTransactionsTitle}</h2>
              </div>
              <EmptyState
                title={txt('当前账号暂无当日流水明细权限', 'No access to detail transactions')}
                description={txt(
                  '上方汇总指标与图表基于预聚合统计生成；如需查看逐笔收支流水或点击下钻，请联系管理员开通对应数据源权限。',
                  'Summary KPIs and charts above are computed from pre-aggregated data. Request data-source permissions to inspect row-level transactions.',
                )}
              />
            </div>
          </GridPanel>
        ) : (
          <GridPanel span={12} as="section" surface="plain" className={styles.tablePanel}>
            <div className={styles.cardHeader}>
              <h2 className={styles.cardTitle}>{t.overview.todayTransactionsTitle}</h2>
              <div className={styles.cardControls}>
                <SegmentedControl
                  label={txt('流水方向筛选', 'Transaction direction filter')}
                  value={txFilter}
                  onValueChange={(v) => setTxFilter(v as TxFilterTab)}
                  options={[
                    { value: 'all', label: `${t.directions.all} (${scopedDetailRecords.length})` },
                    {
                      value: 'inflow',
                      label: `${t.directions.inflow} (${scopedDetailRecords.filter((r) => r.direction === 'inflow').length})`,
                    },
                    {
                      value: 'outflow',
                      label: `${t.directions.outflow} (${scopedDetailRecords.filter((r) => r.direction === 'outflow').length})`,
                    },
                  ]}
                />
              </div>
            </div>

            <div className={styles.tableScroll}>
              <SortableDataTable<TodayTxRow>
                rows={visibleTransactions}
                columns={txColumns}
                rowKey="id"
                caption={t.overview.todayTransactionsTitle}
                emptyMessage={t.drilldown.noRecords}
                defaultSort={{ key: 'amountCny', direction: 'desc' }}
                itemName={{ one: txt('笔记录', 'record'), other: txt('笔记录', 'records') }}
                onRowClick={(row) =>
                  openDrilldown({
                    titleZh: `${todayDateLabel} · ${row.projectName || row.counterparty}`,
                    titleEn: `${todayDateLabel} · ${row.projectName || row.counterparty}`,
                    filters: {
                      date: todayDate || undefined,
                      departmentKey: row.departmentKey === 'rd_period_pool' ? 'all' : row.departmentKey,
                      direction: row.direction,
                      categoryKey: row.categoryKey,
                      contractNo: row.contractNo ?? undefined,
                      search: row.contractNo ? undefined : (row.projectName || row.counterparty),
                      includePeriodExpense: false,
                    },
                    defaultSort: { field: 'amountCny', dir: 'desc' },
                  })
                }
              />
            </div>
          </GridPanel>
        )}
      </DashboardGrid>
      )}
    </div>
  );
}

export default TodayOverviewPage;
