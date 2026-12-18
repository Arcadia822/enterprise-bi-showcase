import { isValidIsoDate } from '@local-bi/ui-kit/arc/date-range-picker/utils';
import {
  NOVAPULSE_CASHFLOW_ITEMS,
  NOVAPULSE_CITIES,
  NOVAPULSE_REGIONS,
  isSameDepartmentAsL1,
  resolveCashflowItem,
  resolveProjectStage,
} from '../../contracts/domain-taxonomy.ts';
import {
  resolveExplicitCityIndex,
  resolveExplicitCityOnlyIndex,
  resolveExplicitRegionIndex,
} from './globe-data.ts';
import { EMPTY_BI_DATASET } from './lakehouse-adapter.ts';
import {
  ACTIVE_BITABLE_PROJECT_STATUSES,
  FEISHU_PROJECT_STATUSES,
  FEISHU_PROJECT_STATUS_BY_KEY,
  FEISHU_PROJECT_STATUS_BY_ZH,
  type AccountManagerEfficiencyRow,
  type AccountManagerMetric,
  type BiDataset,
  type BudgetReviewItem,
  type CalendarNodeEvent,
  type CashflowRecord,
  type ChartDatumPoint,
  type ClientDetailSnapshot,
  type ClientTeamMember,
  type DailyCashflowSummaryRow,
  type DataOrigin,
  type DepartmentCostBucketRow,
  type DepartmentCostChartsSnapshot,
  type DepartmentDetailMonthlyPoint,
  type DepartmentDetailSnapshot,
  type DepartmentHierarchyNode,
  type DepartmentKey,
  type DepartmentLeaderSummary,
  type DepartmentMemberSummary,
  type DepartmentMonthlySpendTrend,
  type DepartmentSummary,
  type DrilldownFilterState,
  type FeishuProjectStatusKey,
  type FeishuProjectStatusMeta,
  type GlobalOverviewSnapshot,
  type Locale,
  type ManagerEfficiencySnapshot,
  type MonthOverviewSnapshot,
  type PeopleCostAnalysisSnapshot,
  type PeopleCostCategoryBreakdown,
  type PeopleCostCategoryKey,
  type PeopleCostDepartmentBreakdown,
  type PeopleCostL2DepartmentBreakdown,
  type PeopleCostMonthlyPoint,
  type PeopleCostPersonBreakdown,
  type PeopleCostProjectAllocation,
  type PersonAllocatedProject,
  type PersonDetailSnapshot,
  type PersonLedgerRow,
  type PersonMonthlyCostPoint,
  type PersonPeerSummary,
  type PersonRoleTag,
  type ProjectDetailSnapshot,
  type ProjectFinancialTimelinePoint,
  type ProjectInlineMilestone,
  type ProjectItem,
  type ProjectManagerEfficiencyRow,
  type ProjectRegionKey,
  type ProjectRegionMeta,
  type ProjectStatusKey,
  type ProjectTransactionSummaryRow,
  type ProjectWithInlineMilestones,
  type RoleId,
  type SpendCategoryKey,
  type TimeRangeId,
  type TodayOverviewSnapshot,
} from './types.ts';

export {
  ACTIVE_BITABLE_PROJECT_STATUSES,
  EMPTY_BI_DATASET,
  FEISHU_PROJECT_STATUSES,
  FEISHU_PROJECT_STATUS_BY_KEY,
  FEISHU_PROJECT_STATUS_BY_ZH,
};

export const dataset: BiDataset = EMPTY_BI_DATASET;

export const SPEND_CATEGORY_ORDER: SpendCategoryKey[] = [
  ...NOVAPULSE_CASHFLOW_ITEMS.filter(
    (item) => item.direction === 'OUTFLOW' && item.includedInNetCashflow,
  ).map((item) => item.webCategoryKey),
  'severance',
  'procurement_03',
  'channel_outsource',
];

function isOperatingCashflowCategory(cat: SpendCategoryKey): boolean {
  try {
    return resolveCashflowItem(cat).includedInNetCashflow;
  } catch {
    return cat !== 'corp_reserved';
  }
}

const r2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

const EN_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS_ZH = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
const WEEKDAYS_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function formatDayShortZh(isoDate: string): string {
  if (!isoDate || isoDate.length < 10) return isoDate;
  return `${Number(isoDate.slice(5, 7))}月${Number(isoDate.slice(8, 10))}日`;
}

function formatDayShortEn(isoDate: string): string {
  if (!isoDate || isoDate.length < 10) return isoDate;
  const m = Number(isoDate.slice(5, 7));
  const d = Number(isoDate.slice(8, 10));
  return `${EN_MONTHS[m - 1] ?? m} ${d}`;
}

function formatMonthShortZh(ym: string): string {
  if (!ym || ym.length < 7) return ym;
  return `${Number(ym.slice(5, 7))}月`;
}

function formatMonthShortEn(ym: string): string {
  if (!ym || ym.length < 7) return ym;
  const m = Number(ym.slice(5, 7));
  return EN_MONTHS[m - 1] ?? ym;
}

function getAvailableMonths(ds: BiDataset): string[] {
  if (ds.meta.availableMonths.length > 0) {
    return ds.meta.availableMonths;
  }
  const set = new Set<string>();
  for (const d of ds.departments) {
    for (const m of d.monthly) {
      if (m.month) set.add(m.month);
    }
  }
  for (const r of ds.records) {
    if (r.month) set.add(r.month);
  }
  return Array.from(set).sort((a, b) => a.localeCompare(b));
}

function getLatestDay(ds: BiDataset): string {
  if (ds.meta.latestBusinessDay) return ds.meta.latestBusinessDay;
  if (ds.meta.availableDates.length > 0) {
    return ds.meta.availableDates[ds.meta.availableDates.length - 1]!;
  }
  let latest = '';
  for (const r of ds.dailyCashflowSummary ?? []) {
    if (r.direction !== 'in_transit' && r.bizDate > latest) latest = r.bizDate;
  }
  if (latest) return latest;
  for (const r of ds.records) {
    if (r.direction !== 'in_transit' && r.date > latest) latest = r.date;
  }
  return latest;
}

function getCurrentMonth(ds: BiDataset): string {
  if (ds.meta.currentMonth) return ds.meta.currentMonth;
  const months = getAvailableMonths(ds);
  return months[months.length - 1] ?? '';
}

function getPriorMonth(ds: BiDataset, currentMonth: string): string {
  if (ds.meta.priorMonth && currentMonth === ds.meta.currentMonth) {
    return ds.meta.priorMonth;
  }
  const months = getAvailableMonths(ds);
  const idx = months.indexOf(currentMonth);
  if (idx > 0) return months[idx - 1]!;
  return months.length >= 2 ? months[months.length - 2]! : '';
}

function countDaysInclusive(startDate: string, endDate: string): number {
  if (!isValidIsoDate(startDate) || !isValidIsoDate(endDate)) return 1;
  const startMs = Date.parse(`${startDate}T00:00:00Z`);
  const endMs = Date.parse(`${endDate}T00:00:00Z`);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs < startMs) return 1;
  return Math.max(1, Math.round((endMs - startMs) / 86_400_000) + 1);
}

function getMonthEndIso(ym: string): string {
  if (!/^\d{4}-\d{2}$/.test(ym)) return '';
  const year = Number(ym.slice(0, 4));
  const month = Number(ym.slice(5, 7));
  const d = new Date(Date.UTC(year, month, 0));
  const y = String(d.getUTCFullYear()).padStart(4, '0');
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function getDatasetReferenceDate(ds: BiDataset): string {
  return (
    (isValidIsoDate(ds.meta.latestBusinessDay) ? ds.meta.latestBusinessDay : '') ||
    (isValidIsoDate(ds.meta.snapshotDate) ? ds.meta.snapshotDate : '') ||
    getLatestDay(ds)
  );
}

function getDatasetMinDate(ds: BiDataset): string {
  const sortedDates = ds.meta.availableDates.filter((d) => isValidIsoDate(d)).slice().sort();
  const sortedMonths = getAvailableMonths(ds);
  const firstDate = sortedDates[0] ?? '';
  const firstMonthStart = sortedMonths[0] ? `${sortedMonths[0]}-01` : '';
  if (firstDate && firstMonthStart) {
    return firstDate < firstMonthStart ? firstDate : firstMonthStart;
  }
  return firstDate || firstMonthStart || '';
}

function isFullMonthCoverage(
  ym: string,
  startDate: string,
  endDate: string,
  referenceDate: string,
): boolean {
  const monthStart = `${ym}-01`;
  if (startDate > monthStart) return false;
  const refMonth = referenceDate ? referenceDate.slice(0, 7) : '';
  if (refMonth && ym === refMonth) {
    return endDate >= referenceDate;
  }
  const monthEnd = getMonthEndIso(ym);
  return endDate >= monthEnd;
}

function getOperatingDeptsWithRecords(
  ds: BiDataset,
  includePeriodExpense = false,
): Set<DepartmentKey> {
  const set = new Set<DepartmentKey>();
  for (const r of ds.records) {
    if (r.departmentKey === 'rd_period_pool') continue;
    if (!includePeriodExpense && r.isPeriodExpense) continue;
    set.add(r.departmentKey);
  }
  return set;
}

export function getAllowedDepartments(
  role: RoleId,
  ds: BiDataset = EMPTY_BI_DATASET,
): DepartmentKey[] {
  const fromDepts = ds.departments.map((d) => d.departmentKey);
  const fromTax =
    fromDepts.length > 0
      ? fromDepts
      : (ds.meta.taxonomy?.departments
          .filter((d) => d.kind !== 'rd_source_org' && d.kind !== 'period_expense_pool')
          .map((d) => d.key) ?? []);

  if (role === 'dept_head') {
    return fromTax.length > 0 ? [fromTax[0]!] : [];
  }
  return fromTax;
}

export function resolveDepartmentScope(
  role: RoleId,
  requested: DepartmentKey | 'all',
  ds: BiDataset = EMPTY_BI_DATASET,
  allowedL1Keys?: readonly DepartmentKey[],
): DepartmentKey[] {
  const baseAllowed = getAllowedDepartments(role, ds);
  const allowed =
    allowedL1Keys && allowedL1Keys.length > 0
      ? baseAllowed.filter((k) => allowedL1Keys.includes(k))
      : baseAllowed;
  if (requested === 'all') return allowed;
  return allowed.includes(requested) ? [requested] : allowed;
}

export function getMonthsForTimeRange(
  range: TimeRangeId,
  ds: BiDataset = EMPTY_BI_DATASET,
): string[] {
  const months = getAvailableMonths(ds);
  if (months.length === 0) return [];
  const latestMonth = getCurrentMonth(ds);
  switch (range) {
    case 'today':
    case 'mtd':
      return latestMonth ? [latestMonth] : [months[months.length - 1]!];
    case 'q4': {
      const latestYear = (latestMonth || months[months.length - 1]!).slice(0, 4);
      const q4 = months.filter(
        (m) => m.startsWith(latestYear) && Number(m.slice(5, 7)) >= 10,
      );
      return q4.length > 0 ? q4 : months.slice(-3);
    }
    case 'ytd':
    default: {
      const latestYear = (latestMonth || months[months.length - 1]!).slice(0, 4);
      const yearMonths = months.filter((m) => m.startsWith(latestYear));
      if (ds.meta.isDemoData && yearMonths.length < 3 && months.length >= 3) {
        return months.slice(-12);
      }
      return yearMonths.length > 0 ? yearMonths : months;
    }
  }
}

export interface FilterRecordsOptions {
  role?: RoleId;
  timeRange?: TimeRangeId;
  dataset?: BiDataset;
}

function hasDailySummaryData(ds: BiDataset): boolean {
  return (
    ds.meta.hasDailyCashflowSummarySlice === true ||
    (Array.isArray(ds.dailyCashflowSummary) && ds.dailyCashflowSummary.length > 0)
  );
}

function filterDailySummaryRows(
  filters: {
    departmentKey?: DepartmentKey | 'all';
    subDept?: string;
    date?: string;
    startDate?: string;
    endDate?: string;
    month?: string;
    direction?: 'inflow' | 'outflow' | 'in_transit' | 'all';
    includePeriodExpense?: boolean;
  },
  options?: FilterRecordsOptions,
): DailyCashflowSummaryRow[] {
  const ds = options?.dataset ?? EMPTY_BI_DATASET;
  const rows = ds.dailyCashflowSummary ?? [];
  if (rows.length === 0) return [];
  const latestDay = getLatestDay(ds);
  const allowedDepts = options?.role ? getAllowedDepartments(options.role, ds) : null;
  const hasDayRange = !filters.date && Boolean(filters.startDate || filters.endDate);
  const isTodayRange =
    !filters.date && !hasDayRange && !filters.month && options?.timeRange === 'today';
  const rangeMonths =
    !filters.month && !filters.date && !hasDayRange && options?.timeRange && !isTodayRange
      ? new Set(getMonthsForTimeRange(options.timeRange, ds))
      : null;

  const includePeriod = filters.includePeriodExpense === true;
  const includeRdPeriodPool =
    includePeriod &&
    (!filters.departmentKey || filters.departmentKey === 'all') &&
    options?.role !== 'dept_head';

  return rows.filter((row) => {
    if (row.departmentKey === 'rd_period_pool') {
      if (!includeRdPeriodPool) return false;
    } else if (allowedDepts && allowedDepts.length > 0 && !allowedDepts.includes(row.departmentKey)) {
      return false;
    }
    if (!includePeriod && row.isPeriodExpense) return false;
    if (
      filters.departmentKey &&
      filters.departmentKey !== 'all' &&
      row.departmentKey !== filters.departmentKey
    ) {
      return false;
    }
    if (filters.date) {
      if (row.bizDate !== filters.date) return false;
    } else if (hasDayRange) {
      const matchesStart = !filters.startDate || (Boolean(row.bizDate) && row.bizDate >= filters.startDate);
      const matchesEnd = !filters.endDate || (Boolean(row.bizDate) && row.bizDate <= filters.endDate);
      if (!matchesStart || !matchesEnd) return false;
    } else if (isTodayRange) {
      if (!latestDay || row.bizDate !== latestDay) return false;
    } else if (filters.month && filters.month !== 'all') {
      if (row.bizMonth !== filters.month) return false;
    } else if (rangeMonths && rangeMonths.size > 0) {
      const inRange =
        rangeMonths.has(row.bizMonth) ||
        (row.direction === 'in_transit' &&
          (filters.direction === 'in_transit' || options?.timeRange === 'ytd'));
      if (!inRange) return false;
    }
    if (
      filters.direction &&
      filters.direction !== 'all' &&
      row.direction !== filters.direction
    ) {
      return false;
    }
    if (filters.subDept) {
      const rowSub = (row.l2DeptName || '').trim() || '未标注';
      if (rowSub !== filters.subDept && row.l2DeptId !== filters.subDept) {
        return false;
      }
    }
    return true;
  });
}

export function filterRecords(
  filters: DrilldownFilterState,
  options?: FilterRecordsOptions,
): CashflowRecord[] {
  const ds = options?.dataset ?? EMPTY_BI_DATASET;
  const latestDay = getLatestDay(ds);
  const allowedDepts = options?.role ? getAllowedDepartments(options.role, ds) : null;
  const hasDayRange = !filters.date && Boolean(filters.startDate || filters.endDate);
  const isTodayRange =
    !filters.date && !hasDayRange && !filters.month && options?.timeRange === 'today';
  const rangeMonths =
    !filters.month && !filters.date && !hasDayRange && options?.timeRange && !isTodayRange
      ? new Set(getMonthsForTimeRange(options.timeRange, ds))
      : null;

  const searchLower = (filters.search ?? '').trim().toLowerCase();
  const includePeriod = filters.includePeriodExpense === true;
  const includeRdPeriodPool =
    includePeriod &&
    (!filters.departmentKey || filters.departmentKey === 'all') &&
    options?.role !== 'dept_head';

  return ds.records.filter((rec) => {
    if (rec.departmentKey === 'rd_period_pool') {
      if (!includeRdPeriodPool) return false;
    } else if (allowedDepts && allowedDepts.length > 0 && !allowedDepts.includes(rec.departmentKey)) {
      return false;
    }
    if (!includePeriod && rec.isPeriodExpense) return false;
    if (
      filters.departmentKey &&
      filters.departmentKey !== 'all' &&
      rec.departmentKey !== filters.departmentKey
    ) {
      return false;
    }
    if (filters.date) {
      if (rec.date !== filters.date) return false;
    } else if (hasDayRange) {
      const matchesStart = !filters.startDate || (Boolean(rec.date) && rec.date >= filters.startDate);
      const matchesEnd = !filters.endDate || (Boolean(rec.date) && rec.date <= filters.endDate);
      if (!matchesStart || !matchesEnd) return false;
    } else if (isTodayRange) {
      if (!latestDay || rec.date !== latestDay) return false;
    } else if (filters.month && filters.month !== 'all') {
      if (rec.month !== filters.month) return false;
    } else if (rangeMonths && rangeMonths.size > 0) {
      const inRange =
        rangeMonths.has(rec.month) ||
        (rec.direction === 'in_transit' &&
          (filters.direction === 'in_transit' || options?.timeRange === 'ytd'));
      if (!inRange) return false;
    }

    if (
      filters.direction &&
      filters.direction !== 'all' &&
      rec.direction !== filters.direction
    ) {
      return false;
    }
    if (
      filters.categoryKey &&
      filters.categoryKey !== 'all' &&
      rec.categoryKey !== filters.categoryKey
    ) {
      return false;
    }
    if (filters.subCategory && rec.subCategory !== filters.subCategory) {
      return false;
    }
    if (filters.contractNo && rec.contractNo !== filters.contractNo) {
      return false;
    }
    if (filters.owner && !rec.owner.toLowerCase().includes(filters.owner.toLowerCase())) {
      return false;
    }
    if (filters.subDept) {
      const recSub = (rec.ownerL2DeptName || rec.l2DeptName || '').trim() || '未标注';
      if (recSub !== filters.subDept && rec.ownerL2DeptId !== filters.subDept && rec.l2DeptId !== filters.subDept) {
        return false;
      }
    }
    if (
      filters.riskKey &&
      filters.riskKey !== 'all' &&
      rec.riskKey !== filters.riskKey
    ) {
      return false;
    }
    if (searchLower) {
      const hay = [
        rec.projectName,
        rec.contractNo ?? '',
        rec.counterparty,
        rec.owner,
        rec.subCategory,
        rec.costCenter,
        rec.notes ?? '',
        rec.sourceTable,
      ]
        .join(' ')
        .toLowerCase();
      if (!hay.includes(searchLower)) return false;
    }
    return true;
  });
}

export interface MonthlySeriesPoint {
  month: string;
  labelZh: string;
  labelEn: string;
  collectionCny: number;
  spendCny: number;
  netCashflowCny: number;
  cumulativeNetCny: number;
  inTransitCny: number;
  periodExpenseExcludedCny: number;
  byCategory: Record<SpendCategoryKey, number>;
}

export function getMonthlySeries(
  departmentKey: DepartmentKey | 'all',
  role: RoleId = 'ops_admin',
  timeRange: TimeRangeId = 'ytd',
  ds: BiDataset = EMPTY_BI_DATASET,
  rangeOpts?: {
    startDate?: string;
    endDate?: string;
    includePeriodExpense?: boolean;
  },
): MonthlySeriesPoint[] {
  const rangeStart = rangeOpts?.startDate?.trim() || undefined;
  const rangeEnd = rangeOpts?.endDate?.trim() || undefined;

  if (rangeStart && rangeEnd) {
    const spanDays = countDaysInclusive(rangeStart, rangeEnd);
    const referenceDate = getDatasetReferenceDate(ds);
    const startMonth = rangeStart.slice(0, 7);
    const endMonth = rangeEnd.slice(0, 7);
    const months = getAvailableMonths(ds).filter((m) => m >= startMonth && m <= endMonth);
    const depts = new Set(resolveDepartmentScope(role, departmentKey, ds));
    const activeDepts = ds.departments.filter((d) => depts.has(d.departmentKey));
    const hasDaily = hasDailySummaryData(ds);
    const deptsWithRecords = getOperatingDeptsWithRecords(
      ds,
      Boolean(rangeOpts?.includePeriodExpense),
    );
    const allActiveDeptsCovered =
      activeDepts.length > 0 && activeDepts.every((d) => deptsWithRecords.has(d.departmentKey));
    const allMonthsFull =
      months.length > 0 &&
      months.every((ym) => isFullMonthCoverage(ym, rangeStart, rangeEnd, referenceDate));

    let allowDailyBuckets =
      spanDays <= 45 && (hasDaily || (allActiveDeptsCovered && ds.records.length > 0));
    if (allowDailyBuckets && allMonthsFull && !hasDaily) {
      let monthlyColl = 0;
      let monthlySpend = 0;
      for (const dept of activeDepts) {
        for (const ym of months) {
          const row = dept.monthly.find((m) => m.month === ym);
          if (!row) continue;
          monthlyColl = r2(monthlyColl + row.collectionCny);
          monthlySpend = r2(monthlySpend + row.spendCny);
        }
      }
      const probeRecs = filterRecords(
        { departmentKey, startDate: rangeStart, endDate: rangeEnd, includePeriodExpense: false },
        { role, dataset: ds },
      );
      let recColl = 0;
      let recSpend = 0;
      for (const r of probeRecs) {
        if (r.direction === 'inflow') recColl = r2(recColl + r.amountCny);
        else if (r.direction === 'outflow' && isOperatingCashflowCategory(r.categoryKey)) {
          recSpend = r2(recSpend + r.amountCny);
        }
      }
      if (
        (monthlyColl > 0 || monthlySpend > 0) &&
        (Math.abs(recColl - monthlyColl) > 0.05 || Math.abs(recSpend - monthlySpend) > 0.05)
      ) {
        allowDailyBuckets = false;
      }
    }

    if (allowDailyBuckets) {
      const dayMap = new Map<
        string,
        {
          collectionCny: number;
          spendCny: number;
          inTransitCny: number;
          periodExpenseExcludedCny: number;
          byCategory: Record<SpendCategoryKey, number>;
        }
      >();
      const ensureDay = (dt: string) => {
        let slot = dayMap.get(dt);
        if (!slot) {
          slot = {
            collectionCny: 0,
            spendCny: 0,
            inTransitCny: 0,
            periodExpenseExcludedCny: 0,
            byCategory: createEmptyCategoryRecord(),
          };
          dayMap.set(dt, slot);
        }
        return slot;
      };

      if (hasDaily) {
        const rangeSummary = filterDailySummaryRows(
          { departmentKey, startDate: rangeStart, endDate: rangeEnd, includePeriodExpense: true },
          { role, dataset: ds },
        );
        for (const r of rangeSummary) {
          if (!r.bizDate) continue;
          const slot = ensureDay(r.bizDate);
          if (r.isPeriodExpense) {
            slot.periodExpenseExcludedCny = r2(slot.periodExpenseExcludedCny + r.amountCny);
            continue;
          }
          if (r.direction === 'outflow' && !isOperatingCashflowCategory(r.categoryKey)) continue;
          slot.byCategory[r.categoryKey] = r2((slot.byCategory[r.categoryKey] ?? 0) + r.amountCny);
          if (r.direction === 'inflow') slot.collectionCny = r2(slot.collectionCny + r.amountCny);
          else if (r.direction === 'outflow') slot.spendCny = r2(slot.spendCny + r.amountCny);
          else if (r.direction === 'in_transit') slot.inTransitCny = r2(slot.inTransitCny + r.amountCny);
        }
      } else {
        const operatingRecs = filterRecords(
          { departmentKey, startDate: rangeStart, endDate: rangeEnd, includePeriodExpense: false },
          { role, dataset: ds },
        );
        const periodRecs = filterRecords(
          { departmentKey, startDate: rangeStart, endDate: rangeEnd, includePeriodExpense: true },
          { role, dataset: ds },
        ).filter((r) => r.isPeriodExpense);

        for (const r of operatingRecs) {
          if (!r.date) continue;
          if (r.direction === 'outflow' && !isOperatingCashflowCategory(r.categoryKey)) continue;
          const slot = ensureDay(r.date);
          slot.byCategory[r.categoryKey] = r2((slot.byCategory[r.categoryKey] ?? 0) + r.amountCny);
          if (r.direction === 'inflow') slot.collectionCny = r2(slot.collectionCny + r.amountCny);
          else if (r.direction === 'outflow') slot.spendCny = r2(slot.spendCny + r.amountCny);
          else if (r.direction === 'in_transit') slot.inTransitCny = r2(slot.inTransitCny + r.amountCny);
        }

        for (const r of periodRecs) {
          if (!r.date) continue;
          const slot = ensureDay(r.date);
          slot.periodExpenseExcludedCny = r2(slot.periodExpenseExcludedCny + r.amountCny);
        }
      }

      let runningNet = 0;
      return Array.from(dayMap.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([dt, slot]) => {
          const netCashflowCny = r2(slot.collectionCny - slot.spendCny);
          const effectiveSpend = rangeOpts?.includePeriodExpense
            ? r2(slot.spendCny + slot.periodExpenseExcludedCny)
            : slot.spendCny;
          runningNet = r2(runningNet + (slot.collectionCny - effectiveSpend));
          return {
            month: dt,
            labelZh: formatDayShortZh(dt),
            labelEn: formatDayShortEn(dt),
            collectionCny: slot.collectionCny,
            spendCny: slot.spendCny,
            netCashflowCny,
            cumulativeNetCny: runningNet,
            inTransitCny: slot.inTransitCny,
            periodExpenseExcludedCny: slot.periodExpenseExcludedCny,
            byCategory: slot.byCategory,
          };
        });
    }

    let runningNet = 0;
    return months.map((ym) => {
      const fullMonth = isFullMonthCoverage(ym, rangeStart, rangeEnd, referenceDate);
      const monthEnd = getMonthEndIso(ym);
      const boundStart = rangeStart > `${ym}-01` ? rangeStart : `${ym}-01`;
      const boundEnd = rangeEnd < monthEnd ? rangeEnd : monthEnd;
      let collectionCny = 0;
      let spendCny = 0;
      let inTransitCny = 0;
      let periodExpenseExcludedCny = 0;
      const byCategory = createEmptyCategoryRecord();

      const partialSummary =
        !fullMonth && hasDaily
          ? filterDailySummaryRows(
              { departmentKey, startDate: boundStart, endDate: boundEnd, includePeriodExpense: true },
              { role, dataset: ds },
            )
          : [];
      const partialRecs =
        !fullMonth && !hasDaily && deptsWithRecords.size > 0
          ? filterRecords(
              { departmentKey, startDate: boundStart, endDate: boundEnd, includePeriodExpense: false },
              { role, dataset: ds },
            )
          : [];
      const partialPerRecs =
        !fullMonth && !hasDaily && deptsWithRecords.size > 0
          ? filterRecords(
              { departmentKey, startDate: boundStart, endDate: boundEnd, includePeriodExpense: true },
              { role, dataset: ds },
            ).filter((r) => r.isPeriodExpense)
          : [];

      for (const dept of activeDepts) {
        if (!fullMonth && hasDaily) {
          for (const r of partialSummary) {
            if (r.departmentKey !== dept.departmentKey) continue;
            if (r.isPeriodExpense) {
              periodExpenseExcludedCny = r2(periodExpenseExcludedCny + r.amountCny);
              continue;
            }
            if (r.direction === 'outflow' && !isOperatingCashflowCategory(r.categoryKey)) continue;
            byCategory[r.categoryKey] = r2((byCategory[r.categoryKey] ?? 0) + r.amountCny);
            if (r.direction === 'inflow') collectionCny = r2(collectionCny + r.amountCny);
            else if (r.direction === 'outflow') spendCny = r2(spendCny + r.amountCny);
            else if (r.direction === 'in_transit') inTransitCny = r2(inTransitCny + r.amountCny);
          }
          continue;
        }
        const useRecordsForDept = !fullMonth && deptsWithRecords.has(dept.departmentKey);
        if (useRecordsForDept) {
          for (const r of partialRecs) {
            if (r.departmentKey !== dept.departmentKey) continue;
            if (r.direction === 'outflow' && !isOperatingCashflowCategory(r.categoryKey)) continue;
            byCategory[r.categoryKey] = r2((byCategory[r.categoryKey] ?? 0) + r.amountCny);
            if (r.direction === 'inflow') collectionCny = r2(collectionCny + r.amountCny);
            else if (r.direction === 'outflow') spendCny = r2(spendCny + r.amountCny);
            else if (r.direction === 'in_transit') inTransitCny = r2(inTransitCny + r.amountCny);
          }
          for (const pr of partialPerRecs) {
            if (pr.departmentKey !== dept.departmentKey) continue;
            periodExpenseExcludedCny = r2(periodExpenseExcludedCny + pr.amountCny);
          }
        } else {
          const row = dept.monthly.find((m) => m.month === ym);
          if (!row) continue;
          collectionCny = r2(collectionCny + row.collectionCny);
          spendCny = r2(spendCny + row.spendCny);
          inTransitCny = r2(inTransitCny + row.inTransitCny);
          periodExpenseExcludedCny = r2(periodExpenseExcludedCny + row.periodExpenseExcludedCny);
          for (const k of Object.keys(byCategory) as SpendCategoryKey[]) {
            byCategory[k] = r2(byCategory[k] + (row.byCategory[k] ?? 0));
          }
        }
      }

      if (departmentKey === 'all' && role !== 'dept_head') {
        if (hasDaily) {
          const poolSummary = fullMonth
            ? filterDailySummaryRows(
                { departmentKey: 'all', month: ym, includePeriodExpense: true },
                { role, dataset: ds },
              ).filter((r) => r.departmentKey === 'rd_period_pool' && r.isPeriodExpense)
            : partialSummary.filter((r) => r.departmentKey === 'rd_period_pool' && r.isPeriodExpense);
          for (const pr of poolSummary) {
            periodExpenseExcludedCny = r2(periodExpenseExcludedCny + pr.amountCny);
          }
        } else {
          const poolRecs = fullMonth
            ? filterRecords(
                { departmentKey: 'all', month: ym, includePeriodExpense: true },
                { role, dataset: ds },
              ).filter((r) => r.departmentKey === 'rd_period_pool' && r.isPeriodExpense)
            : partialPerRecs.filter((r) => r.departmentKey === 'rd_period_pool');
          for (const pr of poolRecs) {
            periodExpenseExcludedCny = r2(periodExpenseExcludedCny + pr.amountCny);
          }
        }
      }

      const netCashflowCny = r2(collectionCny - spendCny);
      runningNet = r2(runningNet + netCashflowCny);
      return {
        month: ym,
        labelZh: formatMonthShortZh(ym),
        labelEn: formatMonthShortEn(ym),
        collectionCny,
        spendCny,
        netCashflowCny,
        cumulativeNetCny: runningNet,
        inTransitCny,
        periodExpenseExcludedCny,
        byCategory,
      };
    });
  }

  const latestDay = getLatestDay(ds);
  if (timeRange === 'today') {
    if (!latestDay) return [];
    const byCategory = {} as Record<SpendCategoryKey, number>;
    for (const k of [...SPEND_CATEGORY_ORDER, 'actual_collection', 'planned_collection'] as SpendCategoryKey[]) {
      byCategory[k] = 0;
    }
    let collectionCny = 0;
    let spendCny = 0;
    let inTransitCny = 0;
    let periodExpenseExcludedCny = 0;
    if (hasDailySummaryData(ds)) {
      const daySummary = filterDailySummaryRows(
        { departmentKey, date: latestDay, includePeriodExpense: true },
        { role, dataset: ds },
      );
      for (const r of daySummary) {
        if (r.isPeriodExpense) {
          periodExpenseExcludedCny = r2(periodExpenseExcludedCny + r.amountCny);
          continue;
        }
        if (r.direction === 'outflow' && !isOperatingCashflowCategory(r.categoryKey)) continue;
        byCategory[r.categoryKey] = r2((byCategory[r.categoryKey] ?? 0) + r.amountCny);
        if (r.direction === 'inflow') collectionCny = r2(collectionCny + r.amountCny);
        else if (r.direction === 'outflow') spendCny = r2(spendCny + r.amountCny);
        else if (r.direction === 'in_transit') inTransitCny = r2(inTransitCny + r.amountCny);
      }
    } else {
      const dayRecs = filterRecords(
        { departmentKey, date: latestDay, includePeriodExpense: false },
        { role, dataset: ds },
      );
      for (const r of dayRecs) {
        if (r.direction === 'outflow' && !isOperatingCashflowCategory(r.categoryKey)) continue;
        byCategory[r.categoryKey] = r2((byCategory[r.categoryKey] ?? 0) + r.amountCny);
        if (r.direction === 'inflow') collectionCny = r2(collectionCny + r.amountCny);
        else if (r.direction === 'outflow') spendCny = r2(spendCny + r.amountCny);
        else if (r.direction === 'in_transit') inTransitCny = r2(inTransitCny + r.amountCny);
      }
      const perRecs = filterRecords(
        { departmentKey, date: latestDay, includePeriodExpense: true },
        { role, dataset: ds },
      ).filter((r) => r.isPeriodExpense);
      periodExpenseExcludedCny = r2(perRecs.reduce((s, r) => s + r.amountCny, 0));
    }
    const netCashflowCny = r2(collectionCny - spendCny);
    return [
      {
        month: latestDay,
        labelZh: formatDayShortZh(latestDay),
        labelEn: formatDayShortEn(latestDay),
        collectionCny,
        spendCny,
        netCashflowCny,
        cumulativeNetCny: netCashflowCny,
        inTransitCny,
        periodExpenseExcludedCny,
        byCategory,
      },
    ];
  }

  const depts = new Set(resolveDepartmentScope(role, departmentKey, ds));
  const months = getMonthsForTimeRange(timeRange, ds);
  const activeDepts = ds.departments.filter((d) => depts.has(d.departmentKey));

  let runningNet = 0;
  return months.map((ym) => {
    let collectionCny = 0;
    let spendCny = 0;
    let inTransitCny = 0;
    let periodExpenseExcludedCny = 0;
    const byCategory = {} as Record<SpendCategoryKey, number>;
    for (const k of [...SPEND_CATEGORY_ORDER, 'actual_collection', 'planned_collection'] as SpendCategoryKey[]) {
      byCategory[k] = 0;
    }

    for (const dept of activeDepts) {
      const row = dept.monthly.find((m) => m.month === ym);
      if (!row) continue;
      collectionCny = r2(collectionCny + row.collectionCny);
      spendCny = r2(spendCny + row.spendCny);
      inTransitCny = r2(inTransitCny + row.inTransitCny);
      periodExpenseExcludedCny = r2(periodExpenseExcludedCny + row.periodExpenseExcludedCny);
      for (const k of Object.keys(byCategory) as SpendCategoryKey[]) {
        byCategory[k] = r2(byCategory[k] + (row.byCategory[k] ?? 0));
      }
    }

    if (departmentKey === 'all' && role !== 'dept_head') {
      if (hasDailySummaryData(ds)) {
        const poolSummary = filterDailySummaryRows(
          { departmentKey: 'all', month: ym, includePeriodExpense: true },
          { role, dataset: ds },
        ).filter((r) => r.departmentKey === 'rd_period_pool' && r.isPeriodExpense);
        for (const pr of poolSummary) {
          periodExpenseExcludedCny = r2(periodExpenseExcludedCny + pr.amountCny);
        }
      } else {
        const poolRecs = filterRecords(
          { departmentKey: 'all', month: ym, includePeriodExpense: true },
          { role, dataset: ds },
        ).filter((r) => r.departmentKey === 'rd_period_pool' && r.isPeriodExpense);
        for (const pr of poolRecs) {
          periodExpenseExcludedCny = r2(periodExpenseExcludedCny + pr.amountCny);
        }
      }
    }

    const netCashflowCny = r2(collectionCny - spendCny);
    runningNet = r2(runningNet + netCashflowCny);
    return {
      month: ym,
      labelZh: formatMonthShortZh(ym),
      labelEn: formatMonthShortEn(ym),
      collectionCny,
      spendCny,
      netCashflowCny,
      cumulativeNetCny: runningNet,
      inTransitCny,
      periodExpenseExcludedCny,
      byCategory,
    };
  });
}

export interface CashflowBridgeStep {
  id: string;
  categoryKey?: SpendCategoryKey;
  kind: 'start' | 'positive' | 'negative' | 'total';
  labelZh: string;
  labelEn: string;
  amountCny: number;
  runningTotalCny: number;
}

export function getCashflowBridge(
  departmentKey: DepartmentKey | 'all',
  role: RoleId = 'ops_admin',
  timeRange: TimeRangeId = 'ytd',
  ds: BiDataset = EMPTY_BI_DATASET,
  rangeOpts?: { startDate?: string; endDate?: string },
): CashflowBridgeStep[] {
  const series = getMonthlySeries(departmentKey, role, timeRange, ds, rangeOpts);
  const totalCollection = r2(series.reduce((s, p) => s + p.collectionCny, 0));
  const totalSpend = r2(series.reduce((s, p) => s + p.spendCny, 0));
  const catTotals = {} as Record<SpendCategoryKey, number>;
  for (const k of SPEND_CATEGORY_ORDER) {
    catTotals[k] = r2(series.reduce((s, p) => s + (p.byCategory[k] ?? 0), 0));
  }

  const procurementTotal = r2((catTotals.project_procurement ?? 0) + (catTotals.procurement_03 ?? 0));
  const otherTotal = r2(
    (catTotals.severance ?? 0) +
      (catTotals.employee_reimb ?? 0) +
      (catTotals.reimb_overseas ?? 0) +
      (catTotals.corp_advance_other ?? 0) +
      (catTotals.non_project_procurement ?? 0) +
      (catTotals.office_amort ?? 0) +
      (catTotals.outsource_cn_q1 ?? 0) +
      (catTotals.outsource_cn_q2plus ?? 0) +
      (catTotals.outsource_ibg ?? 0) +
      (catTotals.outsource_rd_pool ?? 0) +
      (catTotals.channel_outsource ?? 0),
  );

  let running = totalCollection;
  const steps: CashflowBridgeStep[] = [
    {
      id: 'actual_collection',
      categoryKey: 'actual_collection',
      kind: 'start',
      labelZh: '实际回款',
      labelEn: 'Actual Collection',
      amountCny: totalCollection,
      runningTotalCny: running,
    },
  ];

  const outflows: Array<{
    id: string;
    categoryKey?: SpendCategoryKey;
    zh: string;
    en: string;
    val: number;
  }> = [
    { id: 'labor', categoryKey: 'labor', zh: '用工成本', en: 'Labor Cost', val: catTotals.labor ?? 0 },
    {
      id: 'project_procurement',
      categoryKey: 'project_procurement',
      zh: '项目采购',
      en: 'Procurement',
      val: procurementTotal,
    },
    { id: 'direct_pay', categoryKey: 'direct_pay', zh: '美团/慧通直付', en: 'Direct Travel', val: catTotals.direct_pay ?? 0 },
    { id: 'output_vat', categoryKey: 'output_vat', zh: '销项增值税', en: 'Output VAT', val: catTotals.output_vat ?? 0 },
    { id: 'rd_manhour', categoryKey: 'rd_manhour', zh: '研发工时', en: 'R&D Hours', val: catTotals.rd_manhour ?? 0 },
    { id: 'other_spend', zh: '报销/补偿/外包', en: 'Reimb & Other', val: otherTotal },
  ];

  for (const o of outflows) {
    if (o.val === 0) continue;
    running = r2(running - o.val);
    steps.push({
      id: o.id,
      categoryKey: o.categoryKey,
      kind: 'negative',
      labelZh: o.zh,
      labelEn: o.en,
      amountCny: -o.val,
      runningTotalCny: running,
    });
  }

  steps.push({
    id: 'net_cashflow',
    kind: 'total',
    labelZh: '运营净现金流',
    labelEn: 'Net Cashflow',
    amountCny: r2(totalCollection - totalSpend),
    runningTotalCny: r2(totalCollection - totalSpend),
  });

  return steps;
}

export interface SpendMixItem {
  categoryKey: SpendCategoryKey;
  amountCny: number;
  sharePct: number;
  txCount: number;
}

export function getSpendMix(
  departmentKey: DepartmentKey | 'all',
  role: RoleId = 'ops_admin',
  timeRange: TimeRangeId = 'ytd',
  ds: BiDataset = EMPTY_BI_DATASET,
  rangeOpts?: { startDate?: string; endDate?: string },
): SpendMixItem[] {
  const sums = new Map<SpendCategoryKey, { sum: number; count: number }>();
  if (hasDailySummaryData(ds)) {
    const summaryRows = filterDailySummaryRows(
      {
        departmentKey,
        startDate: rangeOpts?.startDate,
        endDate: rangeOpts?.endDate,
        direction: 'outflow',
        includePeriodExpense: false,
      },
      { role, timeRange, dataset: ds },
    );
    for (const r of summaryRows) {
      if (!isOperatingCashflowCategory(r.categoryKey)) continue;
      const prev = sums.get(r.categoryKey) ?? { sum: 0, count: 0 };
      prev.sum = r2(prev.sum + r.amountCny);
      prev.count += r.recordCount;
      sums.set(r.categoryKey, prev);
    }
    const total = r2(Array.from(sums.values()).reduce((a, b) => a + b.sum, 0));
    if (total <= 0) {
      return [];
    }
    return Array.from(sums.entries())
      .filter(([, v]) => v.sum > 0)
      .map(([categoryKey, v]) => ({
        categoryKey,
        amountCny: v.sum,
        sharePct: total > 0 ? r2((v.sum / total) * 100) : 0,
        txCount: v.count,
      }))
      .sort((a, b) => b.amountCny - a.amountCny);
  }

  const recs = filterRecords(
    {
      departmentKey,
      startDate: rangeOpts?.startDate,
      endDate: rangeOpts?.endDate,
      direction: 'outflow',
      includePeriodExpense: false,
    },
    { role, timeRange, dataset: ds },
  );
  const allowedDeptsForMix = resolveDepartmentScope(role, departmentKey, ds);
  const deptsWithRecsForMix = getOperatingDeptsWithRecords(ds, false);
  const allAllowedCoveredForMix =
    allowedDeptsForMix.length > 0 &&
    allowedDeptsForMix.every((dkey) => deptsWithRecsForMix.has(dkey));

  if (allAllowedCoveredForMix || timeRange === 'today') {
    for (const r of recs) {
      if (!isOperatingCashflowCategory(r.categoryKey)) continue;
      const prev = sums.get(r.categoryKey) ?? { sum: 0, count: 0 };
      prev.sum = r2(prev.sum + r.amountCny);
      prev.count += 1;
      sums.set(r.categoryKey, prev);
    }
    const total = r2(Array.from(sums.values()).reduce((a, b) => a + b.sum, 0));
    if (total <= 0) {
      return [];
    }
    return Array.from(sums.entries())
      .filter(([, v]) => v.sum > 0)
      .map(([categoryKey, v]) => ({
        categoryKey,
        amountCny: v.sum,
        sharePct: total > 0 ? r2((v.sum / total) * 100) : 0,
        txCount: v.count,
      }))
      .sort((a, b) => b.amountCny - a.amountCny);
  }

  const series = getMonthlySeries(departmentKey, role, timeRange, ds, rangeOpts);
  for (const pt of series) {
    for (const k of SPEND_CATEGORY_ORDER) {
      const val = pt.byCategory[k] ?? 0;
      if (val <= 0) continue;
      const prev = sums.get(k) ?? { sum: 0, count: 0 };
      prev.sum = r2(prev.sum + val);
      prev.count += 1;
      sums.set(k, prev);
    }
  }
  const aggTotal = r2(Array.from(sums.values()).reduce((a, b) => a + b.sum, 0));
  return Array.from(sums.entries())
    .filter(([, v]) => v.sum > 0)
    .map(([categoryKey, v]) => ({
      categoryKey,
      amountCny: v.sum,
      sharePct: aggTotal > 0 ? r2((v.sum / aggTotal) * 100) : 0,
      txCount: v.count,
    }))
    .sort((a, b) => b.amountCny - a.amountCny);
}

export function getDepartmentSummaries(
  role: RoleId = 'ops_admin',
  timeRange?: TimeRangeId,
  ds: BiDataset = EMPTY_BI_DATASET,
): DepartmentSummary[] {
  const allowed = new Set(getAllowedDepartments(role, ds));
  const list = ds.departments.filter((d) => allowed.has(d.departmentKey));
  if (timeRange !== 'today') return list;
  return list.map((d) => ({
    ...d,
    ytdCollectionCny: d.todayCollectionCny,
    ytdSpendCny: d.todaySpendCny,
    ytdNetCashflowCny: d.todayNetCashflowCny,
    txCount: d.todayTxCount,
  }));
}

export interface DailySeriesPoint {
  date: string;
  labelZh: string;
  labelEn: string;
  inflowCny: number;
  outflowCny: number;
  netCashflowCny: number;
  txCount: number;
  isLatestDay: boolean;
}

export function getDailySeries(
  departmentKey: DepartmentKey | 'all' = 'all',
  role: RoleId = 'ops_admin',
  month?: string,
  ds: BiDataset = EMPTY_BI_DATASET,
  rangeOpts?: { startDate?: string; endDate?: string },
): DailySeriesPoint[] {
  const targetMonth = month ?? getCurrentMonth(ds);
  const latestDay = getLatestDay(ds);
  const hasDayRange = Boolean(rangeOpts?.startDate && rangeOpts?.endDate);
  const byDate = new Map<string, { inflow: number; outflow: number; count: number }>();

  if (hasDailySummaryData(ds)) {
    const summaryRows = filterDailySummaryRows(
      hasDayRange
        ? {
            departmentKey,
            startDate: rangeOpts?.startDate,
            endDate: rangeOpts?.endDate,
            includePeriodExpense: false,
          }
        : { departmentKey, month: targetMonth || undefined, includePeriodExpense: false },
      { role, dataset: ds },
    ).filter((r) => r.direction !== 'in_transit');

    for (const r of summaryRows) {
      if (!r.bizDate) continue;
      if (r.direction === 'outflow' && !isOperatingCashflowCategory(r.categoryKey)) continue;
      const slot = byDate.get(r.bizDate) ?? { inflow: 0, outflow: 0, count: 0 };
      if (r.direction === 'inflow') slot.inflow = r2(slot.inflow + r.amountCny);
      else if (r.direction === 'outflow') slot.outflow = r2(slot.outflow + r.amountCny);
      slot.count += r.recordCount;
      byDate.set(r.bizDate, slot);
    }
  } else {
    const recs = filterRecords(
      hasDayRange
        ? {
            departmentKey,
            startDate: rangeOpts?.startDate,
            endDate: rangeOpts?.endDate,
            includePeriodExpense: false,
          }
        : { departmentKey, month: targetMonth || undefined, includePeriodExpense: false },
      { role, dataset: ds },
    ).filter((r) => r.direction !== 'in_transit');

    for (const r of recs) {
      if (!r.date) continue;
      const slot = byDate.get(r.date) ?? { inflow: 0, outflow: 0, count: 0 };
      if (r.direction === 'inflow') slot.inflow = r2(slot.inflow + r.amountCny);
      else if (r.direction === 'outflow') slot.outflow = r2(slot.outflow + r.amountCny);
      slot.count += 1;
      byDate.set(r.date, slot);
    }
  }

  return Array.from(byDate.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, v]) => {
      const mNum = Number(date.slice(5, 7));
      const dayNum = Number(date.slice(8, 10));
      return {
        date,
        labelZh: `${mNum}/${dayNum}`,
        labelEn: `${EN_MONTHS[mNum - 1] ?? mNum} ${dayNum}`,
        inflowCny: v.inflow,
        outflowCny: v.outflow,
        netCashflowCny: r2(v.inflow - v.outflow),
        txCount: v.count,
        isLatestDay: Boolean(latestDay) && date === latestDay,
      };
    });
}

export interface WeeklyDailyBar {
  date: string;
  weekdayZh: string;
  weekdayEn: string;
  labelZh: string;
  labelEn: string;
  inflowCny: number;
  outflowCny: number;
  netCashflowCny: number;
  txCount: number;
  isLatestDay: boolean;
}

export interface WeeklyReportSnapshot {
  weekId: string;
  weekLabelZh: string;
  weekLabelEn: string;
  priorWeekLabelZh: string;
  priorWeekLabelEn: string;
  startDate: string;
  endDate: string;
  priorStartDate: string;
  priorEndDate: string;
  departmentKey: DepartmentKey | 'all';
  inflowCny: number;
  outflowCny: number;
  netCashflowCny: number;
  txCount: number;
  priorInflowCny: number;
  priorOutflowCny: number;
  priorNetCashflowCny: number;
  inflowDeltaCny: number;
  inflowDeltaPct: number | null;
  outflowDeltaCny: number;
  outflowDeltaPct: number | null;
  netDeltaCny: number;
  dailyBars: WeeklyDailyBar[];
  spendByCategory: SpendMixItem[];
  topReceipts: CashflowRecord[];
  topSpendItems: CashflowRecord[];
}

function addDaysIso(isoDate: string, deltaDays: number): string {
  const dt = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(dt.getTime())) return isoDate;
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return dt.toISOString().slice(0, 10);
}

export function getWeeklyReportSnapshot(opts?: {
  departmentKey?: DepartmentKey | 'all';
  role?: RoleId;
  dataset?: BiDataset;
}): WeeklyReportSnapshot {
  const ds = opts?.dataset ?? EMPTY_BI_DATASET;
  const departmentKey = opts?.departmentKey ?? 'all';
  const role = opts?.role ?? 'ops_admin';
  const latestDay = getLatestDay(ds);

  if (!latestDay) {
    return {
      weekId: '',
      weekLabelZh: '当前周',
      weekLabelEn: 'Current Week',
      priorWeekLabelZh: '上一周',
      priorWeekLabelEn: 'Prior Week',
      startDate: '',
      endDate: '',
      priorStartDate: '',
      priorEndDate: '',
      departmentKey,
      inflowCny: 0,
      outflowCny: 0,
      netCashflowCny: 0,
      txCount: 0,
      priorInflowCny: 0,
      priorOutflowCny: 0,
      priorNetCashflowCny: 0,
      inflowDeltaCny: 0,
      inflowDeltaPct: null,
      outflowDeltaCny: 0,
      outflowDeltaPct: null,
      netDeltaCny: 0,
      dailyBars: [],
      spendByCategory: [],
      topReceipts: [],
      topSpendItems: [],
    };
  }

  const endDate = latestDay;
  const startDate = addDaysIso(endDate, -6);
  const priorEndDate = addDaysIso(startDate, -1);
  const priorStartDate = addDaysIso(priorEndDate, -6);

  const weekDates: string[] = [];
  for (let i = 0; i < 7; i += 1) {
    weekDates.push(addDaysIso(startDate, i));
  }

  const allRecs = filterRecords(
    { departmentKey, includePeriodExpense: false },
    { role, dataset: ds },
  ).filter((r) => r.direction !== 'in_transit');

  const currRecs = allRecs.filter((r) => r.date >= startDate && r.date <= endDate);
  const priorRecs = allRecs.filter((r) => r.date >= priorStartDate && r.date <= priorEndDate);

  const inflowRecs = currRecs.filter((r) => r.direction === 'inflow');
  const outflowRecs = currRecs.filter((r) => r.direction === 'outflow');
  const inflowCny = r2(inflowRecs.reduce((s, r) => s + r.amountCny, 0));
  const outflowCny = r2(outflowRecs.reduce((s, r) => s + r.amountCny, 0));
  const netCashflowCny = r2(inflowCny - outflowCny);

  const priorInflowCny = r2(
    priorRecs.filter((r) => r.direction === 'inflow').reduce((s, r) => s + r.amountCny, 0),
  );
  const priorOutflowCny = r2(
    priorRecs.filter((r) => r.direction === 'outflow').reduce((s, r) => s + r.amountCny, 0),
  );
  const priorNetCashflowCny = r2(priorInflowCny - priorOutflowCny);

  const inflowDeltaCny = r2(inflowCny - priorInflowCny);
  const outflowDeltaCny = r2(outflowCny - priorOutflowCny);
  const netDeltaCny = r2(netCashflowCny - priorNetCashflowCny);

  const inflowDeltaPct = priorInflowCny > 0 ? r2((inflowDeltaCny / priorInflowCny) * 100) : null;
  const outflowDeltaPct = priorOutflowCny > 0 ? r2((outflowDeltaCny / priorOutflowCny) * 100) : null;

  const dailyBars: WeeklyDailyBar[] = weekDates.map((date) => {
    const dt = new Date(`${date}T00:00:00Z`);
    const dow = Number.isNaN(dt.getTime()) ? 0 : dt.getUTCDay();
    const zh = WEEKDAYS_ZH[dow] ?? '';
    const en = WEEKDAYS_EN[dow] ?? '';
    const dayRecs = currRecs.filter((r) => r.date === date);
    const dIn = r2(dayRecs.filter((r) => r.direction === 'inflow').reduce((s, r) => s + r.amountCny, 0));
    const dOut = r2(dayRecs.filter((r) => r.direction === 'outflow').reduce((s, r) => s + r.amountCny, 0));
    const mNum = Number(date.slice(5, 7));
    const dayNum = Number(date.slice(8, 10));
    return {
      date,
      weekdayZh: zh,
      weekdayEn: en,
      labelZh: `${mNum}/${dayNum} ${zh}`,
      labelEn: `${EN_MONTHS[mNum - 1] ?? mNum} ${dayNum} ${en}`,
      inflowCny: dIn,
      outflowCny: dOut,
      netCashflowCny: r2(dIn - dOut),
      txCount: dayRecs.length,
      isLatestDay: date === latestDay,
    };
  });

  const byCat = new Map<SpendCategoryKey, { sum: number; count: number }>();
  for (const r of outflowRecs) {
    const prev = byCat.get(r.categoryKey) ?? { sum: 0, count: 0 };
    prev.sum = r2(prev.sum + r.amountCny);
    prev.count += 1;
    byCat.set(r.categoryKey, prev);
  }
  const spendByCategory: SpendMixItem[] = Array.from(byCat.entries())
    .filter(([, v]) => v.sum > 0)
    .map(([categoryKey, v]) => ({
      categoryKey,
      amountCny: v.sum,
      sharePct: outflowCny > 0 ? r2((v.sum / outflowCny) * 100) : 0,
      txCount: v.count,
    }))
    .sort((a, b) => b.amountCny - a.amountCny);

  const topReceipts = [...inflowRecs].sort((a, b) => b.amountCny - a.amountCny).slice(0, 8);
  const topSpendItems = [...outflowRecs]
    .filter((r) => r.amountCny > 0)
    .sort((a, b) => b.amountCny - a.amountCny)
    .slice(0, 8);

  return {
    weekId: `${startDate}..${endDate}`,
    weekLabelZh: `近 7 日（${startDate.slice(5)} ~ ${endDate.slice(5)}）`,
    weekLabelEn: `7D (${startDate.slice(5)} - ${endDate.slice(5)})`,
    priorWeekLabelZh: `前 7 日（${priorStartDate.slice(5)} ~ ${priorEndDate.slice(5)}）`,
    priorWeekLabelEn: `Prior 7D (${priorStartDate.slice(5)} - ${priorEndDate.slice(5)})`,
    startDate,
    endDate,
    priorStartDate,
    priorEndDate,
    departmentKey,
    inflowCny,
    outflowCny,
    netCashflowCny,
    txCount: currRecs.length,
    priorInflowCny,
    priorOutflowCny,
    priorNetCashflowCny,
    inflowDeltaCny,
    inflowDeltaPct,
    outflowDeltaCny,
    outflowDeltaPct,
    netDeltaCny,
    dailyBars,
    spendByCategory,
    topReceipts,
    topSpendItems,
  };
}

export interface DailyReportSnapshot {
  date: string;
  departmentKey: DepartmentKey | 'all';
  inflowCny: number;
  outflowCny: number;
  netCashflowCny: number;
  txCount: number;
  inflowRecords: CashflowRecord[];
  outflowByCategory: SpendMixItem[];
  outflowRecords: CashflowRecord[];
  availableDates: string[];
}

export function getDailyReportSnapshot(
  date?: string,
  departmentKey: DepartmentKey | 'all' = 'all',
  role: RoleId = 'ops_admin',
  ds: BiDataset = EMPTY_BI_DATASET,
): DailyReportSnapshot {
  const targetDate = date ?? getLatestDay(ds);
  const currentMonth = targetDate ? targetDate.slice(0, 7) : getCurrentMonth(ds);
  const dayRecs = targetDate
    ? filterRecords(
        { departmentKey, date: targetDate, includePeriodExpense: false },
        { role, dataset: ds },
      )
    : [];
  const inflowRecords = dayRecs.filter((r) => r.direction === 'inflow');
  const outflowRecords = dayRecs.filter((r) => r.direction === 'outflow');
  const inflowCny = r2(inflowRecords.reduce((s, r) => s + r.amountCny, 0));
  const outflowCny = r2(outflowRecords.reduce((s, r) => s + r.amountCny, 0));

  const byCat = new Map<SpendCategoryKey, { sum: number; count: number }>();
  for (const r of outflowRecords) {
    const prev = byCat.get(r.categoryKey) ?? { sum: 0, count: 0 };
    prev.sum = r2(prev.sum + r.amountCny);
    prev.count += 1;
    byCat.set(r.categoryKey, prev);
  }
  const outflowByCategory: SpendMixItem[] = Array.from(byCat.entries())
    .map(([categoryKey, v]) => ({
      categoryKey,
      amountCny: v.sum,
      sharePct: outflowCny > 0 ? r2((v.sum / outflowCny) * 100) : 0,
      txCount: v.count,
    }))
    .sort((a, b) => b.amountCny - a.amountCny);

  const monthRecs = filterRecords(
    { departmentKey, month: currentMonth || undefined, includePeriodExpense: false },
    { role, dataset: ds },
  );
  const availableDates = Array.from(
    new Set(
      monthRecs
        .filter((r) => r.direction !== 'in_transit' && Boolean(r.date))
        .map((r) => r.date),
    ),
  ).sort((a, b) => b.localeCompare(a));

  return {
    date: targetDate,
    departmentKey,
    inflowCny,
    outflowCny,
    netCashflowCny: r2(inflowCny - outflowCny),
    txCount: inflowRecords.length + outflowRecords.length,
    inflowRecords,
    outflowByCategory,
    outflowRecords,
    availableDates: availableDates.length > 0 ? availableDates : ds.meta.availableDates.slice().reverse(),
  };
}

export interface MtdReportSnapshot {
  month: string;
  asOfDate: string;
  departmentRows: Array<{
    departmentKey: DepartmentKey;
    nameZh: string;
    nameEn: string;
    dataOrigin: 'real' | 'simulated';
    mtdCollectionCny: number;
    mtdSpendCny: number;
    mtdNetCashflowCny: number;
    inTransitCny: number;
    dailyLaborForecastCny: number;
  }>;
  spendMix: SpendMixItem[];
  topCollections: CashflowRecord[];
  inTransitWatchlist: CashflowRecord[];
  totalCollectionCny: number;
  totalSpendCny: number;
  totalNetCny: number;
  totalInTransitCny: number;
  periodExpenseExcludedCny: number;
  periodExpenseCount: number;
}

export function getMtdReportSnapshot(
  departmentKey: DepartmentKey | 'all' = 'all',
  role: RoleId = 'ops_admin',
  month?: string,
  ds: BiDataset = EMPTY_BI_DATASET,
): MtdReportSnapshot {
  const targetMonth = month ?? getCurrentMonth(ds);
  const scopeSet = new Set(resolveDepartmentScope(role, departmentKey, ds));
  const depts = ds.departments.filter((d) => scopeSet.has(d.departmentKey));

  const departmentRows = depts.map((d) => {
    const m = d.monthly.find((x) => x.month === targetMonth);
    return {
      departmentKey: d.departmentKey,
      nameZh: d.nameZh,
      nameEn: d.nameEn,
      dataOrigin: d.dataOrigin,
      mtdCollectionCny: m?.collectionCny ?? 0,
      mtdSpendCny: m?.spendCny ?? 0,
      mtdNetCashflowCny: m?.netCashflowCny ?? 0,
      inTransitCny: m?.inTransitCny ?? d.ytdInTransitCny,
      dailyLaborForecastCny: d.novDailyLaborForecastCny,
    };
  });

  const byCat = new Map<SpendCategoryKey, { sum: number; count: number }>();
  if (hasDailySummaryData(ds)) {
    const mtdSummaryOutflows = targetMonth
      ? filterDailySummaryRows(
          { departmentKey, month: targetMonth, direction: 'outflow', includePeriodExpense: false },
          { role, dataset: ds },
        )
      : [];
    for (const r of mtdSummaryOutflows) {
      if (!isOperatingCashflowCategory(r.categoryKey)) continue;
      const prev = byCat.get(r.categoryKey) ?? { sum: 0, count: 0 };
      prev.sum = r2(prev.sum + r.amountCny);
      prev.count += r.recordCount;
      byCat.set(r.categoryKey, prev);
    }
  } else {
    const mtdOutflows = targetMonth
      ? filterRecords(
          { departmentKey, month: targetMonth, direction: 'outflow', includePeriodExpense: false },
          { role, dataset: ds },
        )
      : [];
    for (const r of mtdOutflows) {
      const prev = byCat.get(r.categoryKey) ?? { sum: 0, count: 0 };
      prev.sum = r2(prev.sum + r.amountCny);
      prev.count += 1;
      byCat.set(r.categoryKey, prev);
    }
  }
  const totalSpendCny = r2(departmentRows.reduce((s, r) => s + r.mtdSpendCny, 0));
  const spendMix: SpendMixItem[] = Array.from(byCat.entries())
    .filter(([, v]) => v.sum > 0)
    .map(([categoryKey, v]) => ({
      categoryKey,
      amountCny: v.sum,
      sharePct: totalSpendCny > 0 ? r2((v.sum / totalSpendCny) * 100) : 0,
      txCount: v.count,
    }))
    .sort((a, b) => b.amountCny - a.amountCny);

  const topCollections = targetMonth
    ? filterRecords(
        { departmentKey, month: targetMonth, direction: 'inflow', includePeriodExpense: false },
        { role, dataset: ds },
      )
        .sort((a, b) => b.amountCny - a.amountCny)
        .slice(0, 10)
    : [];

  const inTransitWatchlist = filterRecords(
    { departmentKey, direction: 'in_transit', includePeriodExpense: false },
    { role, dataset: ds },
  ).sort((a, b) => b.amountCny - a.amountCny);

  let periodExpenseExcludedCny = 0;
  let periodExpenseCount = 0;
  let summaryLayer1InTransit = 0;
  if (hasDailySummaryData(ds)) {
    const periodSummary = targetMonth
      ? filterDailySummaryRows(
          { departmentKey, month: targetMonth, includePeriodExpense: true },
          { role, dataset: ds },
        ).filter((r) => r.isPeriodExpense)
      : [];
    periodExpenseExcludedCny = r2(periodSummary.reduce((s, r) => s + r.amountCny, 0));
    periodExpenseCount = periodSummary.reduce((s, r) => s + r.recordCount, 0);
    summaryLayer1InTransit = r2(
      filterDailySummaryRows(
        { departmentKey, direction: 'in_transit', includePeriodExpense: false },
        { role, dataset: ds },
      ).reduce((s, r) => s + r.amountCny, 0),
    );
  } else {
    const periodRecs = targetMonth
      ? filterRecords(
          { departmentKey, month: targetMonth, includePeriodExpense: true },
          { role, dataset: ds },
        ).filter((r) => r.isPeriodExpense)
      : [];
    periodExpenseExcludedCny = r2(periodRecs.reduce((s, r) => s + r.amountCny, 0));
    periodExpenseCount = periodRecs.length;
  }

  const totalCollectionCny = r2(departmentRows.reduce((s, r) => s + r.mtdCollectionCny, 0));
  const recordInTransit = r2(inTransitWatchlist.reduce((s, r) => s + r.amountCny, 0));
  const summaryInTransit = r2(departmentRows.reduce((s, r) => s + r.inTransitCny, 0));

  return {
    month: targetMonth,
    asOfDate: ds.meta.snapshotDate || getLatestDay(ds),
    departmentRows,
    spendMix,
    topCollections,
    inTransitWatchlist,
    totalCollectionCny,
    totalSpendCny,
    totalNetCny: r2(totalCollectionCny - totalSpendCny),
    totalInTransitCny:
      summaryLayer1InTransit > 0
        ? summaryLayer1InTransit
        : recordInTransit > 0
          ? recordInTransit
          : summaryInTransit,
    periodExpenseExcludedCny,
    periodExpenseCount,
  };
}

export function getTopRiskProjects(
  limit = 6,
  ds: BiDataset = EMPTY_BI_DATASET,
): ProjectItem[] {
  return [...ds.projects]
    .sort((a, b) => b.advanceGapCny - a.advanceGapCny)
    .slice(0, limit);
}

export function getCalendarEvents(options?: {
  month?: string;
  types?: CalendarNodeEvent['type'][];
  departmentKey?: DepartmentKey | 'all';
  dataset?: BiDataset;
}): CalendarNodeEvent[] {
  const ds = options?.dataset ?? EMPTY_BI_DATASET;
  return ds.calendarEvents.filter((ev) => {
    if (options?.month && options.month !== 'all' && ev.month !== options.month) return false;
    if (options?.types && options.types.length > 0 && !options.types.includes(ev.type)) return false;
    if (
      options?.departmentKey &&
      options.departmentKey !== 'all' &&
      ev.departmentKey !== 'all' &&
      ev.departmentKey !== options.departmentKey
    ) {
      return false;
    }
    return true;
  });
}

export function getAccountManagers(
  departmentKey: DepartmentKey | 'all' = 'all',
  ds: BiDataset = EMPTY_BI_DATASET,
): AccountManagerMetric[] {
  if (departmentKey === 'all') return ds.accountManagers;
  return ds.accountManagers.filter((am) => am.departmentKey === departmentKey);
}

export function getProjectStatusMeta(statusZhOrKey: string): FeishuProjectStatusMeta {
  try {
    const state = resolveProjectStage(statusZhOrKey);
    return FEISHU_PROJECT_STATUS_BY_KEY[state.key];
  } catch {
    const label = statusZhOrKey.trim() || '未知';
    return {
      key: 'in_progress',
      code: 'CUSTOM',
      labelZh: label,
      labelEn: label,
      bucketKey: 'in_progress',
      stageGroup: 'active_delivery',
      isActive: true,
      isCompleted: false,
      isAtRisk: false,
      feishuHue: 'neutral',
      feishuLightness: 'medium',
      tone: 'neutral',
      descriptionZh: label,
      descriptionEn: label,
      csvProjectCount: 0,
    };
  }
}

export function getFeishuProjectStatusCounts(
  departmentKey: DepartmentKey | 'all' = 'all',
  role: RoleId = 'ops_admin',
  ds: BiDataset = EMPTY_BI_DATASET,
): Array<{ meta: FeishuProjectStatusMeta; count: number; totalContractCny: number }> {
  const allowed = new Set(resolveDepartmentScope(role, departmentKey, ds));
  const projects = ds.projects.filter(
    (p) => allowed.size === 0 || allowed.has(p.departmentKey),
  );
  const metas: FeishuProjectStatusMeta[] = [...ACTIVE_BITABLE_PROJECT_STATUSES];

  return metas.map((meta) => {
    const matched = projects.filter((p) => {
      const resolved = getProjectStatusMeta(p.statusLabelZh || p.feishuStatusKey || p.statusKey);
      return (
        p.statusKey === meta.key ||
        p.statusLabelZh.trim() === meta.labelZh ||
        p.feishuStatusKey === meta.key ||
        resolved.bucketKey === meta.key
      );
    });
    return {
      meta,
      count: matched.length,
      totalContractCny: r2(matched.reduce((s, p) => s + p.contractAmountCny, 0)),
    };
  });
}

const PEOPLE_COST_CATEGORIES: Array<{
  key: PeopleCostCategoryKey;
  zh: string;
  en: string;
}> = [
  { key: 'labor', zh: '用工成本', en: 'Labor Cost' },
  { key: 'rd_manhour', zh: '产研工时成本', en: 'R&D Man-Hours' },
  { key: 'direct_pay', zh: '直付差旅', en: 'Direct Travel' },
  { key: 'employee_reimb', zh: '员工报销', en: 'Employee Reimb' },
];

function toPeopleCostBucket(cat: SpendCategoryKey): PeopleCostCategoryKey | null {
  if (cat === 'labor' || cat === 'severance') return 'labor';
  if (cat === 'rd_manhour') return 'rd_manhour';
  if (cat === 'direct_pay') return 'direct_pay';
  try {
    const spec = resolveCashflowItem(cat);
    if (spec.outflowBucket === 'exp_reimb') return 'employee_reimb';
  } catch {
    return null;
  }
  return null;
}

export function getAvailableL2Departments(
  ds: BiDataset = EMPTY_BI_DATASET,
  departmentKey?: DepartmentKey | 'all',
): Array<{ id: string; name: string; departmentKey: DepartmentKey; count: number }> {
  const map = new Map<string, { id: string; name: string; departmentKey: DepartmentKey; count: number }>();

  if (hasDailySummaryData(ds)) {
    for (const row of ds.dailyCashflowSummary ?? []) {
      if (departmentKey && departmentKey !== 'all' && row.departmentKey !== departmentKey) continue;
      const name = (row.l2DeptName || '').trim();
      if (!name || isSameDepartmentAsL1(name, row.departmentKey)) continue;
      const id = (row.l2DeptId || name).trim();
      const existing = map.get(name);
      if (existing) {
        existing.count += row.recordCount;
      } else {
        map.set(name, { id, name, departmentKey: row.departmentKey, count: row.recordCount });
      }
    }
  } else {
    for (const rec of ds.records) {
      if (departmentKey && departmentKey !== 'all' && rec.departmentKey !== departmentKey) continue;
      const name = (rec.ownerL2DeptName || rec.l2DeptName || '').trim();
      if (!name || isSameDepartmentAsL1(name, rec.departmentKey)) continue;
      const id = (rec.ownerL2DeptId || rec.l2DeptId || name).trim();
      const existing = map.get(name);
      if (existing) {
        existing.count += 1;
      } else {
        map.set(name, { id, name, departmentKey: rec.departmentKey, count: 1 });
      }
    }
  }

  for (const am of ds.accountManagers) {
    if (departmentKey && departmentKey !== 'all' && am.departmentKey !== departmentKey) continue;
    const name = (am.l2DeptName || '').trim();
    if (!name || isSameDepartmentAsL1(name, am.departmentKey) || map.has(name)) continue;
    map.set(name, {
      id: (am.l2DeptId || name).trim(),
      name,
      departmentKey: am.departmentKey,
      count: 0,
    });
  }

  const taxL2 = ds.meta.taxonomy?.enums?.l2Departments ?? [];
  for (const item of taxL2) {
    const meta = (item.metadata ?? {}) as Record<string, unknown>;
    const l1Key = typeof meta.l1Key === 'string' ? meta.l1Key : '';
    if (departmentKey && departmentKey !== 'all' && l1Key && l1Key !== departmentKey) continue;
    const name = item.labelZh?.trim();
    if (!name || (l1Key && isSameDepartmentAsL1(name, l1Key)) || map.has(name)) continue;
    map.set(name, {
      id: item.code || item.key || name,
      name,
      departmentKey: l1Key || 'all',
      count: item.count ?? 0,
    });
  }

  return Array.from(map.values()).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

export function getPeopleCostAnalysis(opts?: {
  departmentKey?: DepartmentKey | 'all';
  subDept?: string;
  role?: RoleId;
  timeRange?: TimeRangeId;
  startDate?: string;
  endDate?: string;
  includePeriodExpense?: boolean;
  dataset?: BiDataset;
}): PeopleCostAnalysisSnapshot {
  const ds = opts?.dataset ?? EMPTY_BI_DATASET;
  const departmentKey = opts?.departmentKey ?? 'all';
  const subDept = opts?.subDept;
  const role = opts?.role ?? 'ops_admin';
  const timeRange = opts?.timeRange ?? 'ytd';
  const rangeStart = opts?.startDate?.trim() || undefined;
  const rangeEnd = opts?.endDate?.trim() || undefined;
  const hasDayRange = Boolean(rangeStart && rangeEnd);
  const spanDays = hasDayRange ? countDaysInclusive(rangeStart!, rangeEnd!) : 999;
  const bucketByDay = hasDayRange ? spanDays <= 45 : timeRange === 'today';
  const includePeriodExpense = opts?.includePeriodExpense ?? false;
  const latestDay = getLatestDay(ds);

  const useDailySummary = hasDailySummaryData(ds);
  const allInScope = filterRecords(
    {
      departmentKey,
      subDept,
      startDate: rangeStart,
      endDate: rangeEnd,
      direction: 'outflow',
      includePeriodExpense: true,
    },
    { role, timeRange, dataset: ds },
  );

  let periodExpenseExcludedCny = 0;
  const activeRecs: CashflowRecord[] = [];
  for (const rec of allInScope) {
    const bucket = toPeopleCostBucket(rec.categoryKey);
    if (!bucket) continue;
    if (rec.isPeriodExpense) {
      if (!useDailySummary) {
        periodExpenseExcludedCny = r2(periodExpenseExcludedCny + rec.amountCny);
      }
      if (!includePeriodExpense) continue;
    }
    activeRecs.push(rec);
  }

  let baseLaborCostCny = 0;
  let severanceCostCny = 0;
  let rdManhourCostCny = 0;
  let directTravelCostCny = 0;
  let employeeReimbCostCny = 0;
  let summaryRecordCount = 0;

  const catAgg = new Map<PeopleCostCategoryKey, { sum: number; count: number }>();
  for (const c of PEOPLE_COST_CATEGORIES) {
    catAgg.set(c.key, { sum: 0, count: 0 });
  }

  const personAgg = new Map<
    string,
    {
      person: string;
      userId: string | null;
      departmentKey: DepartmentKey;
      l2DeptId: string | null;
      l2DeptName: string | null;
      costCenter: string;
      laborCny: number;
      rdManhourCny: number;
      directTravelCny: number;
      employeeReimbCny: number;
      totalCny: number;
      txCount: number;
      projects: Map<string, number>;
      deptTotals: Map<
        DepartmentKey,
        {
          laborCny: number;
          rdManhourCny: number;
          directTravelCny: number;
          employeeReimbCny: number;
          totalCny: number;
          l2DeptId: string | null;
          l2DeptName: string | null;
          costCenter: string;
          order: number;
        }
      >;
      dataOrigin: CashflowRecord['dataOrigin'];
    }
  >();

  const l2DeptAgg = new Map<
    string,
    {
      l2DeptId: string;
      l2DeptName: string;
      departmentKey: DepartmentKey;
      laborCny: number;
      rdManhourCny: number;
      directTravelCny: number;
      employeeReimbCny: number;
      totalCny: number;
      persons: Set<string>;
    }
  >();

  const deptAgg = new Map<
    DepartmentKey,
    {
      laborCny: number;
      rdManhourCny: number;
      directTravelCny: number;
      employeeReimbCny: number;
      totalCny: number;
    }
  >();

  const monthAgg = new Map<
    string,
    {
      laborCny: number;
      rdManhourCny: number;
      directTravelCny: number;
      employeeReimbCny: number;
      totalCny: number;
    }
  >();

  const projAgg = new Map<
    string,
    {
      contractNo: string | null;
      projectName: string;
      departmentKey: DepartmentKey;
      rdManhourCny: number;
      directTravelCny: number;
      employeeReimbCny: number;
      totalCny: number;
      persons: Set<string>;
      txCount: number;
    }
  >();

  const uniquePersons = new Set<string>();

  // Build unambiguous owner-name -> userId mapping strictly from real non-empty rec.owner
  // (never from rec.costCenter fallback), so ownerless cost-center records never attach to an employee.
  const userIdsByNormName = new Map<string, Set<string>>();
  for (const rec of activeRecs) {
    const recUserId = rec.userId?.trim();
    const rawOwner = rec.owner.trim();
    if (!recUserId || !rawOwner) continue;
    const normOwner = rawOwner.toLowerCase();
    const idSet = userIdsByNormName.get(normOwner) ?? new Set<string>();
    idSet.add(recUserId);
    userIdsByNormName.set(normOwner, idSet);
  }
  const unambiguousUserIdByName = new Map<string, string>();
  for (const [normOwner, idSet] of userIdsByNormName.entries()) {
    if (idSet.size === 1) {
      unambiguousUserIdByName.set(normOwner, Array.from(idSet)[0]!);
    }
  }

  if (useDailySummary) {
    const summaryInScope = filterDailySummaryRows(
      {
        departmentKey,
        subDept,
        startDate: rangeStart,
        endDate: rangeEnd,
        direction: 'outflow',
        includePeriodExpense: true,
      },
      { role, timeRange, dataset: ds },
    );

    for (const row of summaryInScope) {
      const bucket = toPeopleCostBucket(row.categoryKey);
      if (!bucket) continue;
      if (row.isPeriodExpense) {
        periodExpenseExcludedCny = r2(periodExpenseExcludedCny + row.amountCny);
        if (!includePeriodExpense) continue;
      }
      const amt = row.amountCny;
      summaryRecordCount += row.recordCount;

      if (row.categoryKey === 'labor') baseLaborCostCny = r2(baseLaborCostCny + amt);
      else if (row.categoryKey === 'severance') severanceCostCny = r2(severanceCostCny + amt);
      else if (bucket === 'rd_manhour') rdManhourCostCny = r2(rdManhourCostCny + amt);
      else if (bucket === 'direct_pay') directTravelCostCny = r2(directTravelCostCny + amt);
      else if (bucket === 'employee_reimb') employeeReimbCostCny = r2(employeeReimbCostCny + amt);

      const catSlot = catAgg.get(bucket)!;
      catSlot.sum = r2(catSlot.sum + amt);
      catSlot.count += row.recordCount;

      if (row.departmentKey === 'rd_period_pool') {
        continue;
      }

      const effectiveL2Name = row.l2DeptName?.trim() || '未标注';
      const effectiveL2Id = row.l2DeptName?.trim() ? (row.l2DeptId ?? effectiveL2Name) : '__unassigned__';
      const l2Key = `${row.departmentKey}::${effectiveL2Name}`;
      const l2Slot = l2DeptAgg.get(l2Key) ?? {
        l2DeptId: effectiveL2Id,
        l2DeptName: effectiveL2Name,
        departmentKey: row.departmentKey,
        laborCny: 0,
        rdManhourCny: 0,
        directTravelCny: 0,
        employeeReimbCny: 0,
        totalCny: 0,
        persons: new Set<string>(),
      };
      if (bucket === 'labor') l2Slot.laborCny = r2(l2Slot.laborCny + amt);
      else if (bucket === 'rd_manhour') l2Slot.rdManhourCny = r2(l2Slot.rdManhourCny + amt);
      else if (bucket === 'direct_pay') l2Slot.directTravelCny = r2(l2Slot.directTravelCny + amt);
      else if (bucket === 'employee_reimb') l2Slot.employeeReimbCny = r2(l2Slot.employeeReimbCny + amt);
      l2Slot.totalCny = r2(l2Slot.totalCny + amt);
      l2DeptAgg.set(l2Key, l2Slot);

      const dSlot = deptAgg.get(row.departmentKey) ?? {
        laborCny: 0,
        rdManhourCny: 0,
        directTravelCny: 0,
        employeeReimbCny: 0,
        totalCny: 0,
      };
      if (bucket === 'labor') dSlot.laborCny = r2(dSlot.laborCny + amt);
      else if (bucket === 'rd_manhour') dSlot.rdManhourCny = r2(dSlot.rdManhourCny + amt);
      else if (bucket === 'direct_pay') dSlot.directTravelCny = r2(dSlot.directTravelCny + amt);
      else if (bucket === 'employee_reimb') dSlot.employeeReimbCny = r2(dSlot.employeeReimbCny + amt);
      dSlot.totalCny = r2(dSlot.totalCny + amt);
      deptAgg.set(row.departmentKey, dSlot);

      const mKey = bucketByDay ? row.bizDate : row.bizMonth;
      const mSlot = monthAgg.get(mKey) ?? {
        laborCny: 0,
        rdManhourCny: 0,
        directTravelCny: 0,
        employeeReimbCny: 0,
        totalCny: 0,
      };
      if (bucket === 'labor') mSlot.laborCny = r2(mSlot.laborCny + amt);
      else if (bucket === 'rd_manhour') mSlot.rdManhourCny = r2(mSlot.rdManhourCny + amt);
      else if (bucket === 'direct_pay') mSlot.directTravelCny = r2(mSlot.directTravelCny + amt);
      else if (bucket === 'employee_reimb') mSlot.employeeReimbCny = r2(mSlot.employeeReimbCny + amt);
      mSlot.totalCny = r2(mSlot.totalCny + amt);
      monthAgg.set(mKey, mSlot);
    }
  }

  for (const rec of activeRecs) {
    const bucket = toPeopleCostBucket(rec.categoryKey)!;
    const amt = rec.amountCny;

    if (!useDailySummary) {
      if (rec.categoryKey === 'labor') baseLaborCostCny = r2(baseLaborCostCny + amt);
      else if (rec.categoryKey === 'severance') severanceCostCny = r2(severanceCostCny + amt);
      else if (bucket === 'rd_manhour') rdManhourCostCny = r2(rdManhourCostCny + amt);
      else if (bucket === 'direct_pay') directTravelCostCny = r2(directTravelCostCny + amt);
      else if (bucket === 'employee_reimb') employeeReimbCostCny = r2(employeeReimbCostCny + amt);

      const catSlot = catAgg.get(bucket)!;
      catSlot.sum = r2(catSlot.sum + amt);
      catSlot.count += 1;
    }

    const rawOwner = rec.owner.trim();
    const personName = rawOwner || rec.costCenter;
    const recUserId = rec.userId?.trim() || null;
    const normOwner = rawOwner.toLowerCase();
    const normName = personName.toLowerCase();
    const resolvedUserId =
      recUserId ?? (normOwner ? unambiguousUserIdByName.get(normOwner) ?? null : null);
    const pKey = resolvedUserId ? `uid::${resolvedUserId}` : `name::${normName}`;
    if (personName || resolvedUserId) uniquePersons.add(pKey);
    if (rec.departmentKey === 'rd_period_pool') {
      continue;
    }
    const recL2Id = rec.ownerL2DeptId ?? rec.l2DeptId ?? null;
    const recL2Name = rec.ownerL2DeptName ?? rec.l2DeptName ?? null;
    const pSlot = personAgg.get(pKey) ?? {
      person: personName,
      userId: resolvedUserId,
      departmentKey: rec.departmentKey,
      l2DeptId: recL2Id,
      l2DeptName: recL2Name,
      costCenter: rec.costCenter,
      laborCny: 0,
      rdManhourCny: 0,
      directTravelCny: 0,
      employeeReimbCny: 0,
      totalCny: 0,
      txCount: 0,
      projects: new Map<string, number>(),
      deptTotals: new Map<
        DepartmentKey,
        {
          laborCny: number;
          rdManhourCny: number;
          directTravelCny: number;
          employeeReimbCny: number;
          totalCny: number;
          l2DeptId: string | null;
          l2DeptName: string | null;
          costCenter: string;
          order: number;
        }
      >(),
      dataOrigin: rec.dataOrigin,
    };
    if (!pSlot.person && personName) pSlot.person = personName;
    if (!pSlot.userId && resolvedUserId) pSlot.userId = resolvedUserId;
    if (!pSlot.l2DeptId && recL2Id) pSlot.l2DeptId = recL2Id;
    if (!pSlot.l2DeptName && recL2Name) pSlot.l2DeptName = recL2Name;
    if (!pSlot.costCenter && rec.costCenter) pSlot.costCenter = rec.costCenter;
    if (rec.dataOrigin === 'real') pSlot.dataOrigin = 'real';
    if (bucket === 'labor') pSlot.laborCny = r2(pSlot.laborCny + amt);
    else if (bucket === 'rd_manhour') pSlot.rdManhourCny = r2(pSlot.rdManhourCny + amt);
    else if (bucket === 'direct_pay') pSlot.directTravelCny = r2(pSlot.directTravelCny + amt);
    else if (bucket === 'employee_reimb') pSlot.employeeReimbCny = r2(pSlot.employeeReimbCny + amt);
    pSlot.totalCny = r2(pSlot.totalCny + amt);
    pSlot.txCount += 1;
    if (rec.projectName) {
      pSlot.projects.set(rec.projectName, r2((pSlot.projects.get(rec.projectName) ?? 0) + amt));
    }
    const deptSlot = pSlot.deptTotals.get(rec.departmentKey) ?? {
      laborCny: 0,
      rdManhourCny: 0,
      directTravelCny: 0,
      employeeReimbCny: 0,
      totalCny: 0,
      l2DeptId: recL2Id,
      l2DeptName: recL2Name,
      costCenter: rec.costCenter,
      order: pSlot.deptTotals.size,
    };
    if (bucket === 'labor') deptSlot.laborCny = r2(deptSlot.laborCny + amt);
    else if (bucket === 'rd_manhour') deptSlot.rdManhourCny = r2(deptSlot.rdManhourCny + amt);
    else if (bucket === 'direct_pay') deptSlot.directTravelCny = r2(deptSlot.directTravelCny + amt);
    else if (bucket === 'employee_reimb') deptSlot.employeeReimbCny = r2(deptSlot.employeeReimbCny + amt);
    deptSlot.totalCny = r2(deptSlot.totalCny + amt);
    if (!deptSlot.l2DeptId && recL2Id) deptSlot.l2DeptId = recL2Id;
    if (!deptSlot.l2DeptName && recL2Name) deptSlot.l2DeptName = recL2Name;
    if (!deptSlot.costCenter && rec.costCenter) deptSlot.costCenter = rec.costCenter;
    pSlot.deptTotals.set(rec.departmentKey, deptSlot);
    personAgg.set(pKey, pSlot);

    const effectiveL2Name = recL2Name?.trim() || '未标注';
    const effectiveL2Id = recL2Name?.trim() ? (recL2Id ?? effectiveL2Name) : '__unassigned__';
    const l2Key = `${rec.departmentKey}::${effectiveL2Name}`;
    if (useDailySummary) {
      const existingL2 = l2DeptAgg.get(l2Key);
      if (existingL2 && personName) {
        existingL2.persons.add(personName);
      }
    } else {
      const l2Slot = l2DeptAgg.get(l2Key) ?? {
        l2DeptId: effectiveL2Id,
        l2DeptName: effectiveL2Name,
        departmentKey: rec.departmentKey,
        laborCny: 0,
        rdManhourCny: 0,
        directTravelCny: 0,
        employeeReimbCny: 0,
        totalCny: 0,
        persons: new Set<string>(),
      };
      if (bucket === 'labor') l2Slot.laborCny = r2(l2Slot.laborCny + amt);
      else if (bucket === 'rd_manhour') l2Slot.rdManhourCny = r2(l2Slot.rdManhourCny + amt);
      else if (bucket === 'direct_pay') l2Slot.directTravelCny = r2(l2Slot.directTravelCny + amt);
      else if (bucket === 'employee_reimb') l2Slot.employeeReimbCny = r2(l2Slot.employeeReimbCny + amt);
      l2Slot.totalCny = r2(l2Slot.totalCny + amt);
      if (personName) l2Slot.persons.add(personName);
      l2DeptAgg.set(l2Key, l2Slot);

      const dSlot = deptAgg.get(rec.departmentKey) ?? {
        laborCny: 0,
        rdManhourCny: 0,
        directTravelCny: 0,
        employeeReimbCny: 0,
        totalCny: 0,
      };
      if (bucket === 'labor') dSlot.laborCny = r2(dSlot.laborCny + amt);
      else if (bucket === 'rd_manhour') dSlot.rdManhourCny = r2(dSlot.rdManhourCny + amt);
      else if (bucket === 'direct_pay') dSlot.directTravelCny = r2(dSlot.directTravelCny + amt);
      else if (bucket === 'employee_reimb') dSlot.employeeReimbCny = r2(dSlot.employeeReimbCny + amt);
      dSlot.totalCny = r2(dSlot.totalCny + amt);
      deptAgg.set(rec.departmentKey, dSlot);

      const mKey = bucketByDay ? rec.date : rec.month;
      const mSlot = monthAgg.get(mKey) ?? {
        laborCny: 0,
        rdManhourCny: 0,
        directTravelCny: 0,
        employeeReimbCny: 0,
        totalCny: 0,
      };
      if (bucket === 'labor') mSlot.laborCny = r2(mSlot.laborCny + amt);
      else if (bucket === 'rd_manhour') mSlot.rdManhourCny = r2(mSlot.rdManhourCny + amt);
      else if (bucket === 'direct_pay') mSlot.directTravelCny = r2(mSlot.directTravelCny + amt);
      else if (bucket === 'employee_reimb') mSlot.employeeReimbCny = r2(mSlot.employeeReimbCny + amt);
      mSlot.totalCny = r2(mSlot.totalCny + amt);
      monthAgg.set(mKey, mSlot);
    }

    if (bucket !== 'labor') {
      const prjKey = `${rec.departmentKey}::${rec.contractNo ?? rec.projectName}`;
      const prjSlot = projAgg.get(prjKey) ?? {
        contractNo: rec.contractNo,
        projectName: rec.projectName || rec.contractNo || '未归集项目',
        departmentKey: rec.departmentKey,
        rdManhourCny: 0,
        directTravelCny: 0,
        employeeReimbCny: 0,
        totalCny: 0,
        persons: new Set<string>(),
        txCount: 0,
      };
      if (bucket === 'rd_manhour') prjSlot.rdManhourCny = r2(prjSlot.rdManhourCny + amt);
      else if (bucket === 'direct_pay') prjSlot.directTravelCny = r2(prjSlot.directTravelCny + amt);
      else if (bucket === 'employee_reimb') prjSlot.employeeReimbCny = r2(prjSlot.employeeReimbCny + amt);
      prjSlot.totalCny = r2(prjSlot.totalCny + amt);
      if (personName) prjSlot.persons.add(personName);
      prjSlot.txCount += 1;
      projAgg.set(prjKey, prjSlot);
    }
  }

  const laborCostCny = r2(baseLaborCostCny + severanceCostCny);
  const totalPeopleCostCny = r2(
    laborCostCny + rdManhourCostCny + directTravelCostCny + employeeReimbCostCny,
  );

  const byPerson: PeopleCostPersonBreakdown[] = Array.from(personAgg.values())
    .map((p) => {
      let topProjectName: string | null = null;
      let topVal = -Infinity;
      for (const [pname, val] of p.projects.entries()) {
        if (val > topVal) {
          topVal = val;
          topProjectName = pname;
        }
      }
      const orderedDepts = Array.from(p.deptTotals.entries()).sort(
        (a, b) =>
          b[1].totalCny - a[1].totalCny ||
          b[1].laborCny - a[1].laborCny ||
          a[1].order - b[1].order,
      );
      const primaryDeptEntry = orderedDepts[0];
      const primaryDepartmentKey = primaryDeptEntry?.[0] ?? p.departmentKey;
      const departmentKeys = orderedDepts.map(([dk]) => dk);
      const departmentBreakdowns = orderedDepts.map(([dk, d]) => ({
        departmentKey: dk,
        laborCny: d.laborCny,
        rdManhourCny: d.rdManhourCny,
        directTravelCny: d.directTravelCny,
        employeeReimbCny: d.employeeReimbCny,
        totalCny: d.totalCny,
      }));
      return {
        person: p.person,
        userId: p.userId,
        departmentKey: primaryDepartmentKey,
        departmentKeys,
        departmentBreakdowns,
        l2DeptId: primaryDeptEntry?.[1].l2DeptId ?? p.l2DeptId,
        l2DeptName: primaryDeptEntry?.[1].l2DeptName ?? p.l2DeptName,
        costCenter: primaryDeptEntry?.[1].costCenter || p.costCenter,
        laborCny: p.laborCny,
        rdManhourCny: p.rdManhourCny,
        directTravelCny: p.directTravelCny,
        employeeReimbCny: p.employeeReimbCny,
        totalCny: p.totalCny,
        txCount: p.txCount,
        projectCount: p.projects.size,
        topProjectName,
        dataOrigin: p.dataOrigin,
      };
    })
    .sort((a, b) => b.totalCny - a.totalCny);

  const byL2Department: PeopleCostL2DepartmentBreakdown[] = Array.from(l2DeptAgg.entries())
    .map(([l2DeptKey, slot]) => ({
      l2DeptKey,
      l2DeptId: slot.l2DeptId,
      l2DeptName: slot.l2DeptName,
      departmentKey: slot.departmentKey,
      laborCny: slot.laborCny,
      rdManhourCny: slot.rdManhourCny,
      directTravelCny: slot.directTravelCny,
      employeeReimbCny: slot.employeeReimbCny,
      totalCny: slot.totalCny,
      sharePct: totalPeopleCostCny > 0 ? r2((slot.totalCny / totalPeopleCostCny) * 100) : 0,
      personCount: slot.persons.size,
    }))
    .sort((a, b) => b.totalCny - a.totalCny);

  const allowedScope = resolveDepartmentScope(role, departmentKey, ds);
  const byDepartment: PeopleCostDepartmentBreakdown[] = allowedScope
    .map((dkey) => {
      const meta = ds.departments.find((d) => d.departmentKey === dkey);
      const slot = deptAgg.get(dkey) ?? {
        laborCny: 0,
        rdManhourCny: 0,
        directTravelCny: 0,
        employeeReimbCny: 0,
        totalCny: 0,
      };
      return {
        departmentKey: dkey,
        nameZh: meta?.nameZh ?? dkey,
        nameEn: meta?.nameEn ?? dkey,
        dataOrigin: meta?.dataOrigin ?? (ds.meta.isDemoData ? 'simulated' : 'real'),
        laborCny: slot.laborCny,
        rdManhourCny: slot.rdManhourCny,
        directTravelCny: slot.directTravelCny,
        employeeReimbCny: slot.employeeReimbCny,
        totalCny: slot.totalCny,
        sharePct: totalPeopleCostCny > 0 ? r2((slot.totalCny / totalPeopleCostCny) * 100) : 0,
      };
    })
    .sort((a, b) => b.totalCny - a.totalCny);

  const byCategory: PeopleCostCategoryBreakdown[] = PEOPLE_COST_CATEGORIES.map((c) => {
    const slot = catAgg.get(c.key) ?? { sum: 0, count: 0 };
    return {
      categoryKey: c.key,
      labelZh: c.zh,
      labelEn: c.en,
      amountCny: slot.sum,
      sharePct: totalPeopleCostCny > 0 ? r2((slot.sum / totalPeopleCostCny) * 100) : 0,
      txCount: slot.count,
    };
  }).sort((a, b) => b.amountCny - a.amountCny);

  const byMonth: PeopleCostMonthlyPoint[] =
    bucketByDay
      ? (hasDayRange
          ? Array.from(monthAgg.keys()).sort((a, b) => a.localeCompare(b))
          : latestDay
            ? [latestDay]
            : []
        ).map((dt) => {
          const slot = monthAgg.get(dt) ?? {
            laborCny: 0,
            rdManhourCny: 0,
            directTravelCny: 0,
            employeeReimbCny: 0,
            totalCny: 0,
          };
          return {
            month: dt,
            labelZh: formatDayShortZh(dt),
            labelEn: formatDayShortEn(dt),
            ...slot,
          };
        })
      : (hasDayRange
          ? getAvailableMonths(ds).filter(
              (m) => m >= rangeStart!.slice(0, 7) && m <= rangeEnd!.slice(0, 7),
            )
          : getMonthsForTimeRange(timeRange, ds)
        ).map((ym) => {
          const slot = monthAgg.get(ym) ?? {
            laborCny: 0,
            rdManhourCny: 0,
            directTravelCny: 0,
            employeeReimbCny: 0,
            totalCny: 0,
          };
          return {
            month: ym,
            labelZh: formatMonthShortZh(ym),
            labelEn: formatMonthShortEn(ym),
            ...slot,
          };
        });

  const byProject: PeopleCostProjectAllocation[] = Array.from(projAgg.values())
    .map((p) => ({
      contractNo: p.contractNo,
      projectName: p.projectName,
      departmentKey: p.departmentKey,
      rdManhourCny: p.rdManhourCny,
      directTravelCny: p.directTravelCny,
      employeeReimbCny: p.employeeReimbCny,
      totalCny: p.totalCny,
      personCount: p.persons.size,
      txCount: p.txCount,
    }))
    .sort((a, b) => b.totalCny - a.totalCny);

  return {
    kpis: {
      totalPeopleCostCny,
      laborCostCny,
      baseLaborCostCny,
      severanceCostCny,
      rdManhourCostCny,
      directTravelCostCny,
      employeeReimbCostCny,
      periodExpenseExcludedCny,
      uniquePersonCount: uniquePersons.size,
      recordCount: useDailySummary ? summaryRecordCount : activeRecs.length,
    },
    byPerson,
    byDepartment,
    byL2Department,
    byCategory,
    byMonth,
    byProject,
  };
}

export function getManagerEfficiencyAnalysis(opts?: {
  departmentKey?: DepartmentKey | 'all';
  role?: RoleId;
  startDate?: string;
  endDate?: string;
  dataset?: BiDataset;
}): ManagerEfficiencySnapshot {
  const ds = opts?.dataset ?? EMPTY_BI_DATASET;
  const departmentKey = opts?.departmentKey ?? 'all';
  const role = opts?.role ?? 'ops_admin';
  const allowedSet = new Set(resolveDepartmentScope(role, departmentKey, ds));
  const rangeStart = opts?.startDate?.trim() || undefined;
  const rangeEnd = opts?.endDate?.trim() || undefined;
  const hasRange = Boolean(rangeStart && rangeEnd);
  const boundsMin = getDatasetMinDate(ds);
  const boundsMax = getDatasetReferenceDate(ds);
  const isNarrower = Boolean(
    hasRange &&
      ((boundsMin && rangeStart! > boundsMin) || (boundsMax && rangeEnd! < boundsMax)),
  );

  const rangeRecords =
    hasRange && ds.records.length > 0
      ? filterRecords(
          { departmentKey, startDate: rangeStart, endDate: rangeEnd, includePeriodExpense: false },
          { role, dataset: ds },
        )
      : [];

  const periodByContract = new Map<string, { collectionCny: number; spendCny: number }>();
  const contractsWithRecords = new Set<string>();
  for (const r of rangeRecords) {
    if (!r.contractNo) continue;
    contractsWithRecords.add(r.contractNo);
    const slot = periodByContract.get(r.contractNo) ?? { collectionCny: 0, spendCny: 0 };
    if (r.direction === 'inflow') slot.collectionCny = r2(slot.collectionCny + r.amountCny);
    else if (r.direction === 'outflow' && isOperatingCashflowCategory(r.categoryKey)) {
      slot.spendCny = r2(slot.spendCny + r.amountCny);
    }
    periodByContract.set(r.contractNo, slot);
  }

  const scopedProjects = ds.projects
    .filter((p) => {
      if (allowedSet.size > 0 && !allowedSet.has(p.departmentKey)) return false;
      if (!hasRange) return true;
      const overlapsTimeline =
        (!p.ganttStart || p.ganttStart <= rangeEnd!) &&
        (!p.ganttEnd || p.ganttEnd >= rangeStart!);
      return overlapsTimeline || contractsWithRecords.has(p.contractNo);
    })
    .map((p) => {
      if (!isNarrower || ds.records.length === 0) return p;
      const period = periodByContract.get(p.contractNo) ?? { collectionCny: 0, spendCny: 0 };
      return {
        ...p,
        actualCollectionCny: period.collectionCny,
        actualSpendCny: period.spendCny,
        advanceGapCny: r2(period.spendCny - period.collectionCny),
      };
    });

  const projectByContract = new Map<string, ProjectItem>();
  for (const p of scopedProjects) {
    if (p.contractNo) projectByContract.set(p.contractNo, p);
  }

  const startMonth = hasRange ? rangeStart!.slice(0, 7) : '';
  const endMonth = hasRange ? rangeEnd!.slice(0, 7) : '';
  const fullMonthRange = Boolean(
    hasRange &&
      getAvailableMonths(ds)
        .filter((m) => m >= startMonth && m <= endMonth)
        .every((m) => isFullMonthCoverage(m, rangeStart!, rangeEnd!, boundsMax)),
  );

  const filteredAmSlices = ds.accountManagers.filter(
    (am) => allowedSet.size === 0 || allowedSet.has(am.departmentKey),
  );

  // Extract explicit user ID from an AM slice (distinguishing real user IDs from
  // lakehouse-adapter's name / demo `am_<idx>` fallbacks in `am.id`).
  const resolveExplicitAmUserId = (am: AccountManagerMetric): string => {
    if (am.userId !== undefined) {
      return am.userId?.trim() ?? '';
    }
    const rawId = am.id?.trim() ?? '';
    if (!rawId) return '';
    const normName = am.name.trim().toLowerCase();
    if (normName && rawId.toLowerCase() === normName) return '';
    if (/^am_\d+$/.test(rawId)) return '';
    return rawId;
  };

  // Build unambiguous name -> explicit userId map for AMs so slices missing an explicit ID
  // still merge with slices that carry one, without conflating two distinct explicit IDs.
  const amIdsByNormName = new Map<string, Set<string>>();
  for (const am of filteredAmSlices) {
    const explicitId = resolveExplicitAmUserId(am);
    const normName = am.name.trim().toLowerCase();
    if (!explicitId || !normName) continue;
    const idSet = amIdsByNormName.get(normName) ?? new Set<string>();
    idSet.add(explicitId);
    amIdsByNormName.set(normName, idSet);
  }
  const unambiguousAmIdByName = new Map<string, string>();
  for (const [normName, idSet] of amIdsByNormName.entries()) {
    if (idSet.size === 1) {
      unambiguousAmIdByName.set(normName, Array.from(idSet)[0]!);
    }
  }

  const amGroupMap = new Map<
    string,
    { explicitUserId: string | null; slices: AccountManagerMetric[] }
  >();
  for (const am of filteredAmSlices) {
    const explicitId = resolveExplicitAmUserId(am);
    const normName = am.name.trim().toLowerCase();
    const resolvedId =
      explicitId || (normName ? unambiguousAmIdByName.get(normName) ?? '' : '');
    const key = resolvedId ? `id::${resolvedId}` : `name::${normName}`;
    const entry = amGroupMap.get(key) ?? {
      explicitUserId: resolvedId || null,
      slices: [],
    };
    if (!entry.explicitUserId && resolvedId) entry.explicitUserId = resolvedId;
    entry.slices.push(am);
    amGroupMap.set(key, entry);
  }

  const accountManagers: AccountManagerEfficiencyRow[] = Array.from(amGroupMap.values())
    .map(({ explicitUserId, slices }) => {
      // Rank slices to select the dominant primary department (highest signedContractCny, then actualCollectionCny, then projectCount, then first-seen)
      const rankedSlices = slices
        .map((slice, idx) => ({ slice, idx }))
        .sort(
          (a, b) =>
            b.slice.signedContractCny - a.slice.signedContractCny ||
            b.slice.actualCollectionCny - a.slice.actualCollectionCny ||
            b.slice.projectCount - a.slice.projectCount ||
            a.idx - b.idx,
        );
      const primary = rankedSlices[0]!.slice;
      const departmentKeys: DepartmentKey[] = [];
      for (const { slice } of rankedSlices) {
        if (!departmentKeys.includes(slice.departmentKey)) {
          departmentKeys.push(slice.departmentKey);
        }
      }

      let mergedAm: AccountManagerMetric;
      if (slices.length === 1) {
        mergedAm =
          explicitUserId && primary.userId !== explicitUserId
            ? { ...primary, userId: explicitUserId }
            : primary;
      } else {
        const monthMap = new Map<
          string,
          {
            month: string;
            projectCount: number;
            signedContractCny: number;
            actualCollectionCny: number;
            outflowCny: number;
            netContributionCny: number;
            highRiskProjects: number;
          }
        >();
        const bizMonthsSet = new Set<string>();
        for (const slice of slices) {
          for (const ym of slice.bizMonths) {
            if (ym) bizMonthsSet.add(ym);
          }
          for (const m of slice.monthlyMetrics) {
            if (!m.month) continue;
            bizMonthsSet.add(m.month);
            const slot = monthMap.get(m.month) ?? {
              month: m.month,
              projectCount: 0,
              signedContractCny: 0,
              actualCollectionCny: 0,
              outflowCny: 0,
              netContributionCny: 0,
              highRiskProjects: 0,
            };
            slot.projectCount += m.projectCount;
            slot.signedContractCny = r2(slot.signedContractCny + m.signedContractCny);
            slot.actualCollectionCny = r2(slot.actualCollectionCny + m.actualCollectionCny);
            slot.outflowCny = r2(slot.outflowCny + m.outflowCny);
            slot.netContributionCny = r2(slot.netContributionCny + m.netContributionCny);
            slot.highRiskProjects += m.highRiskProjects;
            monthMap.set(m.month, slot);
          }
        }
        const mergedMonthlyMetrics = Array.from(monthMap.values()).sort((a, b) =>
          a.month.localeCompare(b.month),
        );
        const mergedBizMonths = Array.from(bizMonthsSet).sort((a, b) => a.localeCompare(b));
        const mergedLatestMonth =
          mergedBizMonths[mergedBizMonths.length - 1] ??
          slices
            .map((s) => s.latestMonth)
            .filter(Boolean)
            .sort((a, b) => a.localeCompare(b))
            .pop() ??
          '';

        const travelLen = slices.reduce((mx, s) => Math.max(mx, s.monthlyTravelDays.length), 0);
        const mergedMonthlyTravelDays = Array.from({ length: travelLen }, (_, idx) =>
          r2(slices.reduce((sum, s) => sum + (s.monthlyTravelDays[idx] ?? 0), 0)),
        );
        const sumSliceYtdTravel = r2(slices.reduce((sum, s) => sum + s.ytdTravelDays, 0));
        const sumMonthlyTravel = r2(mergedMonthlyTravelDays.reduce((sum, d) => sum + d, 0));
        const mergedYtdTravelDays = sumSliceYtdTravel > 0 ? sumSliceYtdTravel : sumMonthlyTravel;

        const firstWith = <T>(
          list: typeof rankedSlices,
          getter: (s: AccountManagerMetric) => T | null | undefined,
        ): T | null => {
          for (const { slice } of list) {
            const val = getter(slice);
            if (val !== null && val !== undefined && val !== '') return val;
          }
          return null;
        };
        const primaryDeptSlices = rankedSlices.filter(
          ({ slice }) => slice.departmentKey === primary.departmentKey,
        );

        mergedAm = {
          ...primary,
          id:
            explicitUserId ||
            primary.id?.trim() ||
            firstWith(rankedSlices, (s) => s.id?.trim()) ||
            primary.id,
          userId: explicitUserId,
          name:
            primary.name.trim() ||
            firstWith(rankedSlices, (s) => s.name.trim()) ||
            primary.name,
          l1DeptId: primary.l1DeptId ?? firstWith(primaryDeptSlices, (s) => s.l1DeptId),
          l1DeptName: primary.l1DeptName ?? firstWith(primaryDeptSlices, (s) => s.l1DeptName),
          l2DeptId: primary.l2DeptId ?? firstWith(primaryDeptSlices, (s) => s.l2DeptId),
          l2DeptName: primary.l2DeptName ?? firstWith(primaryDeptSlices, (s) => s.l2DeptName),
          orgUnitId: primary.orgUnitId ?? firstWith(primaryDeptSlices, (s) => s.orgUnitId),
          orgUnitName: primary.orgUnitName ?? firstWith(primaryDeptSlices, (s) => s.orgUnitName),
          orgPath: primary.orgPath ?? firstWith(primaryDeptSlices, (s) => s.orgPath),
          bizMonths: mergedBizMonths,
          latestMonth: mergedLatestMonth,
          projectCount: slices.reduce((s, a) => s + a.projectCount, 0),
          signedContractCny: r2(slices.reduce((s, a) => s + a.signedContractCny, 0)),
          actualCollectionCny: r2(slices.reduce((s, a) => s + a.actualCollectionCny, 0)),
          outflowCny: r2(slices.reduce((s, a) => s + a.outflowCny, 0)),
          netContributionCny: r2(slices.reduce((s, a) => s + a.netContributionCny, 0)),
          highRiskProjects: slices.reduce((s, a) => s + a.highRiskProjects, 0),
          monthlyMetrics: mergedMonthlyMetrics,
          tenureYears: Math.max(...slices.map((s) => s.tenureYears)),
          annualRevenueTargetCny: r2(slices.reduce((s, a) => s + a.annualRevenueTargetCny, 0)),
          clientCount: slices.reduce((s, a) => s + a.clientCount, 0),
          invoicedArCny: r2(slices.reduce((s, a) => s + a.invoicedArCny, 0)),
          bidPrepAmountCny: r2(slices.reduce((s, a) => s + a.bidPrepAmountCny, 0)),
          bidPendingSignAmountCny: r2(slices.reduce((s, a) => s + a.bidPendingSignAmountCny, 0)),
          monthlyTravelDays: mergedMonthlyTravelDays,
          ytdTravelDays: mergedYtdTravelDays,
          dataOrigin: slices.some((s) => s.dataOrigin === 'real') ? 'real' : primary.dataOrigin,
        };
      }

      let scopedAm = mergedAm;
      if (hasRange && isNarrower) {
        const amNameSet = new Set(
          slices.map((s) => s.name.trim().toLowerCase()).filter(Boolean),
        );
        const amUidTrim = explicitUserId?.trim() ?? '';
        const matchesAm = (ownerName?: string | null, ownerId?: string | null): boolean => {
          const otherUid = ownerId?.trim() ?? '';
          if (amUidTrim && otherUid) return otherUid === amUidTrim;
          const norm = ownerName?.trim().toLowerCase();
          return Boolean(norm && amNameSet.has(norm));
        };

        const filteredMonthly = mergedAm.monthlyMetrics.filter(
          (m) => m.month >= startMonth && m.month <= endMonth,
        );
        const filteredBizMonths = mergedAm.bizMonths.filter(
          (m) => m >= startMonth && m <= endMonth,
        );
        const amProjects = scopedProjects.filter((p) =>
          matchesAm(p.salesOwner, p.salesOwnerUserId),
        );
        if (!fullMonthRange && ds.records.length > 0) {
          let coll = 0;
          let out = 0;
          for (const r of rangeRecords) {
            const proj = r.contractNo ? projectByContract.get(r.contractNo) : undefined;
            if (
              !matchesAm(r.owner, r.userId) &&
              !(proj && matchesAm(proj.salesOwner, proj.salesOwnerUserId))
            ) {
              continue;
            }
            if (r.direction === 'inflow') coll = r2(coll + r.amountCny);
            else if (r.direction === 'outflow' && isOperatingCashflowCategory(r.categoryKey)) {
              out = r2(out + r.amountCny);
            }
          }
          scopedAm = {
            ...mergedAm,
            bizMonths: filteredBizMonths,
            latestMonth: filteredBizMonths[filteredBizMonths.length - 1] ?? endMonth,
            monthlyMetrics: filteredMonthly,
            projectCount:
              amProjects.length > 0
                ? amProjects.length
                : filteredMonthly.reduce((mx, m) => Math.max(mx, m.projectCount), 0),
            signedContractCny: r2(filteredMonthly.reduce((s, m) => s + m.signedContractCny, 0)),
            actualCollectionCny: coll,
            outflowCny: out,
            netContributionCny: r2(coll - out),
            highRiskProjects: amProjects.filter(
              (p) => p.advanceGapCny > 100000 || (p.budgetBurnPct !== null && p.budgetBurnPct > 100),
            ).length,
          };
        } else {
          const coll = r2(filteredMonthly.reduce((s, m) => s + m.actualCollectionCny, 0));
          const out = r2(filteredMonthly.reduce((s, m) => s + m.outflowCny, 0));
          scopedAm = {
            ...mergedAm,
            bizMonths: filteredBizMonths,
            latestMonth: filteredBizMonths[filteredBizMonths.length - 1] ?? mergedAm.latestMonth,
            monthlyMetrics: filteredMonthly,
            projectCount:
              amProjects.length > 0
                ? amProjects.length
                : filteredMonthly.reduce((mx, m) => Math.max(mx, m.projectCount), 0),
            signedContractCny: r2(filteredMonthly.reduce((s, m) => s + m.signedContractCny, 0)),
            actualCollectionCny: coll,
            outflowCny: out,
            netContributionCny: r2(filteredMonthly.reduce((s, m) => s + m.netContributionCny, 0)),
            highRiskProjects:
              amProjects.length > 0
                ? amProjects.filter(
                    (p) =>
                      p.advanceGapCny > 100000 ||
                      (p.budgetBurnPct !== null && p.budgetBurnPct > 100),
                  ).length
                : filteredMonthly.reduce((mx, m) => Math.max(mx, m.highRiskProjects), 0),
          };
        }
      }

      const bidPipelineTotalCny = r2(scopedAm.bidPrepAmountCny + scopedAm.bidPendingSignAmountCny);
      const targetCoveragePct =
        scopedAm.annualRevenueTargetCny > 0
          ? r2((scopedAm.invoicedArCny / scopedAm.annualRevenueTargetCny) * 100)
          : null;
      const arPerClientCny =
        scopedAm.clientCount > 0 ? r2(scopedAm.invoicedArCny / scopedAm.clientCount) : 0;
      const arPerTravelDayCny =
        scopedAm.ytdTravelDays > 0 ? r2(scopedAm.invoicedArCny / scopedAm.ytdTravelDays) : null;
      const activeMonths = scopedAm.monthlyTravelDays.filter((d) => d > 0).length || 12;
      const avgMonthlyTravelDays = r2(scopedAm.ytdTravelDays / activeMonths);

      let peakTravelMonth = 1;
      let peakTravelDays = -1;
      scopedAm.monthlyTravelDays.forEach((d, idx) => {
        if (d > peakTravelDays) {
          peakTravelDays = d;
          peakTravelMonth = idx + 1;
        }
      });

      return {
        ...scopedAm,
        departmentKeys,
        bidPipelineTotalCny,
        targetCoveragePct,
        arPerClientCny,
        arPerTravelDayCny,
        avgMonthlyTravelDays,
        peakTravelMonth,
        peakTravelDays: Math.max(0, peakTravelDays),
      };
    })
    .sort((a, b) => b.actualCollectionCny - a.actualCollectionCny || b.signedContractCny - a.signedContractCny);

  const reviewByContract = new Map<string, number>();
  for (const br of ds.budgetReviews) {
    if (allowedSet.size > 0 && !allowedSet.has(br.departmentKey)) continue;
    reviewByContract.set(br.contractNo, (reviewByContract.get(br.contractNo) ?? 0) + 1);
  }

  // Build unambiguous real PM name -> pmUserId map (excluding blank / '未分配 PM' placeholders)
  // so unassigned projects never attach to a real employee's pmUserId.
  const pmUserIdsByNormName = new Map<string, Set<string>>();
  for (const p of scopedProjects) {
    const uid = p.pmUserId?.trim();
    const rawPmName = p.pm.trim();
    if (!uid || !rawPmName || rawPmName === '未分配 PM') continue;
    const normName = rawPmName.toLowerCase();
    const idSet = pmUserIdsByNormName.get(normName) ?? new Set<string>();
    idSet.add(uid);
    pmUserIdsByNormName.set(normName, idSet);
  }
  const unambiguousPmUserIdByName = new Map<string, string>();
  for (const [normName, idSet] of pmUserIdsByNormName.entries()) {
    if (idSet.size === 1) {
      unambiguousPmUserIdByName.set(normName, Array.from(idSet)[0]!);
    }
  }

  const pmMap = new Map<
    string,
    {
      pm: string;
      pmUserId: string | null;
      departmentKey: DepartmentKey;
      projects: ProjectItem[];
      pendingReviewCount: number;
    }
  >();

  for (const p of scopedProjects) {
    const rawPmName = p.pm.trim();
    const pmName = rawPmName || '未分配 PM';
    const normRealName =
      rawPmName && rawPmName !== '未分配 PM' ? rawPmName.toLowerCase() : '';
    const resolvedPmUserId =
      p.pmUserId?.trim() ||
      (normRealName ? unambiguousPmUserIdByName.get(normRealName) ?? null : null);
    const key = resolvedPmUserId ? `uid::${resolvedPmUserId}` : `name::${pmName.toLowerCase()}`;
    const slot = pmMap.get(key) ?? {
      pm: pmName,
      pmUserId: resolvedPmUserId,
      departmentKey: p.departmentKey,
      projects: [],
      pendingReviewCount: 0,
    };
    if (slot.pm === '未分配 PM' && pmName !== '未分配 PM') slot.pm = pmName;
    if (!slot.pmUserId && resolvedPmUserId) slot.pmUserId = resolvedPmUserId;
    slot.projects.push(p);
    slot.pendingReviewCount += reviewByContract.get(p.contractNo) ?? 0;
    pmMap.set(key, slot);
  }

  const projectManagers: ProjectManagerEfficiencyRow[] = Array.from(pmMap.values())
    .map((entry) => {
      const deptStats = new Map<
        DepartmentKey,
        { contract: number; count: number; order: number }
      >();
      for (const p of entry.projects) {
        const d = deptStats.get(p.departmentKey) ?? {
          contract: 0,
          count: 0,
          order: deptStats.size,
        };
        d.contract = r2(d.contract + p.contractAmountCny);
        d.count += 1;
        deptStats.set(p.departmentKey, d);
      }
      const orderedDepts = Array.from(deptStats.entries()).sort(
        (a, b) =>
          b[1].contract - a[1].contract ||
          b[1].count - a[1].count ||
          a[1].order - b[1].order,
      );
      const primaryDepartmentKey = orderedDepts[0]?.[0] ?? entry.departmentKey;
      const departmentKeys = orderedDepts.map(([dk]) => dk);

      const totalContractCny = r2(entry.projects.reduce((s, p) => s + p.contractAmountCny, 0));
      const totalBudgetCny = r2(entry.projects.reduce((s, p) => s + p.budgetCny, 0));
      const totalCollectedCny = r2(entry.projects.reduce((s, p) => s + p.actualCollectionCny, 0));
      const totalSpendCny = r2(entry.projects.reduce((s, p) => s + p.actualSpendCny, 0));
      const netAdvanceGapCny = r2(totalSpendCny - totalCollectedCny);
      const collectionRatePct =
        totalContractCny > 0 ? r2((totalCollectedCny / totalContractCny) * 100) : 0;
      const burnValues = entry.projects
        .map((p) => p.budgetBurnPct)
        .filter((v): v is number => v !== null);
      const avgBudgetBurnPct =
        burnValues.length > 0
          ? r2(burnValues.reduce((s, v) => s + v, 0) / burnValues.length)
          : null;
      const activeProjectCount = entry.projects.filter(
        (p) => p.statusKey === 'in_progress' || p.statusKey === 'ongoing_service',
      ).length;
      const onHoldOrTerminatedCount = entry.projects.filter(
        (p) => p.statusKey === 'on_hold' || p.statusKey === 'terminated',
      ).length;

      return {
        pm: entry.pm,
        pmUserId: entry.pmUserId,
        departmentKey: primaryDepartmentKey,
        departmentKeys,
        projectCount: entry.projects.length,
        activeProjectCount,
        onHoldOrTerminatedCount,
        totalContractCny,
        totalBudgetCny,
        totalCollectedCny,
        totalSpendCny,
        netAdvanceGapCny,
        collectionRatePct,
        avgBudgetBurnPct,
        pendingReviewCount: entry.pendingReviewCount,
      };
    })
    .sort((a, b) => b.totalContractCny - a.totalContractCny);

  const totalTargetCny = r2(accountManagers.reduce((s, a) => s + a.signedContractCny, 0));
  const totalClients = accountManagers.reduce((s, a) => s + a.projectCount, 0);
  const totalInvoicedArCny = r2(accountManagers.reduce((s, a) => s + a.actualCollectionCny, 0));
  const totalBidPipelineCny = r2(accountManagers.reduce((s, a) => s + a.bidPipelineTotalCny, 0));
  const totalTravelDays = r2(accountManagers.reduce((s, a) => s + a.ytdTravelDays, 0));

  const pmTotalContract = r2(projectManagers.reduce((s, p) => s + p.totalContractCny, 0));
  const pmTotalCollected = r2(projectManagers.reduce((s, p) => s + p.totalCollectedCny, 0));
  const pmTotalSpend = r2(projectManagers.reduce((s, p) => s + p.totalSpendCny, 0));

  return {
    accountManagers,
    projectManagers,
    amTotals: {
      headcount: accountManagers.length,
      totalTargetCny,
      totalClients,
      totalInvoicedArCny,
      totalBidPipelineCny,
      totalTravelDays,
      avgTravelDaysPerAm:
        accountManagers.length > 0 ? r2(totalTravelDays / accountManagers.length) : 0,
    },
    pmTotals: {
      pmCount: projectManagers.length,
      projectCount: projectManagers.reduce((s, p) => s + p.projectCount, 0),
      totalContractCny: pmTotalContract,
      totalCollectedCny: pmTotalCollected,
      totalSpendCny: pmTotalSpend,
      avgCollectionRatePct:
        pmTotalContract > 0 ? r2((pmTotalCollected / pmTotalContract) * 100) : 0,
      totalPendingReviews: projectManagers.reduce((s, p) => s + p.pendingReviewCount, 0),
    },
  };
}

const LEGACY_CATEGORY_LABELS: Record<
  'severance' | 'procurement_03' | 'channel_outsource',
  { zh: string; en: string; shortZh: string; shortEn: string }
> = {
  severance: { zh: '离职补偿金', en: 'Severance', shortZh: '补偿', shortEn: 'Sev' },
  procurement_03: { zh: '服务外采03', en: 'Service Outsource 03', shortZh: '03外采', shortEn: 'PO-03' },
  channel_outsource: { zh: '外包工时', en: 'Outsource Hours', shortZh: '外包', shortEn: 'Outsrc' },
};

const CATEGORY_LABELS: Record<SpendCategoryKey, { zh: string; en: string; shortZh: string; shortEn: string }> = {
  ...(Object.fromEntries(
    NOVAPULSE_CASHFLOW_ITEMS.map((item) => [
      item.webCategoryKey,
      {
        zh: item.labelZh,
        en: item.labelEn,
        shortZh: item.shortLabelZh,
        shortEn: item.shortLabelEn,
      },
    ]),
  ) as Record<
    Exclude<SpendCategoryKey, 'severance' | 'procurement_03' | 'channel_outsource'>,
    { zh: string; en: string; shortZh: string; shortEn: string }
  >),
  ...LEGACY_CATEGORY_LABELS,
};

function classifySpendBucket(categoryKey: SpendCategoryKey): 'labor' | 'direct_project' | 'reimbursement' {
  try {
    const costGroup = resolveCashflowItem(categoryKey).costGroup;
    if (costGroup === 'labor') return 'labor';
    if (costGroup === 'reimbursement') return 'reimbursement';
    return 'direct_project';
  } catch {
    return 'direct_project';
  }
}

export function getDepartmentCostCharts(opts?: {
  departmentKey?: DepartmentKey | 'all';
  role?: RoleId;
  timeRange?: TimeRangeId;
  startDate?: string;
  endDate?: string;
  includePeriodExpense?: boolean;
  locale?: Locale;
  dataset?: BiDataset;
}): DepartmentCostChartsSnapshot {
  const ds = opts?.dataset ?? EMPTY_BI_DATASET;
  const departmentKey = opts?.departmentKey ?? 'all';
  const role = opts?.role ?? 'ops_admin';
  const timeRange = opts?.timeRange ?? 'ytd';
  const rangeStart = opts?.startDate?.trim() || undefined;
  const rangeEnd = opts?.endDate?.trim() || undefined;
  const hasDayRange = Boolean(rangeStart && rangeEnd);
  const spanDays = hasDayRange ? countDaysInclusive(rangeStart!, rangeEnd!) : 999;
  const bucketByDay = hasDayRange ? spanDays <= 45 : timeRange === 'today';
  const includePeriodExpense = opts?.includePeriodExpense ?? false;
  const locale = opts?.locale ?? 'zh';
  const isZh = locale === 'zh';
  const latestDay = getLatestDay(ds);

  const useDailySummary = hasDailySummaryData(ds);
  const summaryRows = useDailySummary
    ? filterDailySummaryRows(
        {
          departmentKey,
          startDate: rangeStart,
          endDate: rangeEnd,
          includePeriodExpense,
        },
        { role, timeRange, dataset: ds },
      )
    : [];
  const recs = useDailySummary
    ? []
    : filterRecords(
        {
          departmentKey,
          startDate: rangeStart,
          endDate: rangeEnd,
          includePeriodExpense,
        },
        { role, timeRange, dataset: ds },
      );

  const catSums = new Map<SpendCategoryKey, number>();
  let totalLabor = 0;
  let totalDirectProject = 0;
  let totalReimb = 0;

  const allowedDepts = resolveDepartmentScope(role, departmentKey, ds);
  const deptsWithRecords = getOperatingDeptsWithRecords(ds, includePeriodExpense);
  const referenceDate = getDatasetReferenceDate(ds);
  const monthsInRange = hasDayRange
    ? getAvailableMonths(ds).filter(
        (m) => m >= rangeStart!.slice(0, 7) && m <= rangeEnd!.slice(0, 7),
      )
    : timeRange === 'today'
      ? latestDay
        ? [latestDay]
        : []
      : getMonthsForTimeRange(timeRange, ds);

  const isSingleDayTodayQuery =
    timeRange === 'today' ||
    (hasDayRange &&
      spanDays === 1 &&
      !monthsInRange.some((ym) => isFullMonthCoverage(ym, rangeStart!, rangeEnd!, referenceDate)));

  const allAllowedCovered =
    allowedDepts.length > 0 && allowedDepts.every((dkey) => deptsWithRecords.has(dkey));
  const allMonthsFull =
    hasDayRange &&
    monthsInRange.length > 0 &&
    monthsInRange.every((ym) => isFullMonthCoverage(ym, rangeStart!, rangeEnd!, referenceDate));

  let effectiveBucketByDay = hasDayRange
    ? spanDays <= 45 && (useDailySummary || (allAllowedCovered && ds.records.length > 0))
    : timeRange === 'today';

  if (effectiveBucketByDay && hasDayRange && allMonthsFull && !useDailySummary) {
    for (const dkey of allowedDepts) {
      const meta = ds.departments.find((d) => d.departmentKey === dkey);
      if (!meta) continue;
      let expectedSpend = 0;
      let expectedColl = 0;
      for (const ym of monthsInRange) {
        const mRow = meta.monthly.find((m) => m.month === ym);
        if (!mRow) continue;
        expectedSpend = r2(expectedSpend + mRow.spendCny);
        expectedColl = r2(expectedColl + mRow.collectionCny);
      }
      let recSpend = 0;
      let recColl = 0;
      for (const rec of recs) {
        if (rec.departmentKey !== dkey) continue;
        if (rec.direction === 'inflow') recColl = r2(recColl + rec.amountCny);
        else if (rec.direction === 'outflow' && isOperatingCashflowCategory(rec.categoryKey)) {
          recSpend = r2(recSpend + rec.amountCny);
        }
      }
      if (
        (expectedSpend > 0 || expectedColl > 0) &&
        (Math.abs(recSpend - expectedSpend) > 0.05 || Math.abs(recColl - expectedColl) > 0.05)
      ) {
        effectiveBucketByDay = false;
        break;
      }
    }
  }

  const deptMap = new Map<
    DepartmentKey,
    {
      laborCny: number;
      directProjectCostCny: number;
      reimbursementCny: number;
      totalSpendCny: number;
      collectionCny: number;
      monthly: Map<
        string,
        {
          spendCny: number;
          laborCny: number;
          directProjectCostCny: number;
          reimbursementCny: number;
        }
      >;
    }
  >();

  for (const dkey of allowedDepts) {
    deptMap.set(dkey, {
      laborCny: 0,
      directProjectCostCny: 0,
      reimbursementCny: 0,
      totalSpendCny: 0,
      collectionCny: 0,
      monthly: new Map(),
    });
  }

  const addRecordToDept = (
    dSlot: {
      laborCny: number;
      directProjectCostCny: number;
      reimbursementCny: number;
      totalSpendCny: number;
      collectionCny: number;
      monthly: Map<
        string,
        {
          spendCny: number;
          laborCny: number;
          directProjectCostCny: number;
          reimbursementCny: number;
        }
      >;
    },
    rec: Pick<CashflowRecord, 'direction' | 'categoryKey' | 'amountCny'>,
    mKey: string,
  ) => {
    if (rec.direction === 'inflow') {
      dSlot.collectionCny = r2(dSlot.collectionCny + rec.amountCny);
      return;
    }
    if (rec.direction !== 'outflow' || !isOperatingCashflowCategory(rec.categoryKey)) return;

    const amt = rec.amountCny;
    catSums.set(rec.categoryKey, r2((catSums.get(rec.categoryKey) ?? 0) + amt));

    const bucket = classifySpendBucket(rec.categoryKey);
    const mSlot = dSlot.monthly.get(mKey) ?? {
      spendCny: 0,
      laborCny: 0,
      directProjectCostCny: 0,
      reimbursementCny: 0,
    };

    if (bucket === 'labor') {
      totalLabor = r2(totalLabor + amt);
      dSlot.laborCny = r2(dSlot.laborCny + amt);
      mSlot.laborCny = r2(mSlot.laborCny + amt);
    } else if (bucket === 'direct_project') {
      totalDirectProject = r2(totalDirectProject + amt);
      dSlot.directProjectCostCny = r2(dSlot.directProjectCostCny + amt);
      mSlot.directProjectCostCny = r2(mSlot.directProjectCostCny + amt);
    } else {
      totalReimb = r2(totalReimb + amt);
      dSlot.reimbursementCny = r2(dSlot.reimbursementCny + amt);
      mSlot.reimbursementCny = r2(mSlot.reimbursementCny + amt);
    }

    dSlot.totalSpendCny = r2(dSlot.totalSpendCny + amt);
    mSlot.spendCny = r2(mSlot.spendCny + amt);
    dSlot.monthly.set(mKey, mSlot);
  };

  if (effectiveBucketByDay) {
    if (useDailySummary) {
      for (const row of summaryRows) {
        if (row.departmentKey === 'rd_period_pool') continue;
        const dSlot = deptMap.get(row.departmentKey);
        if (!dSlot) continue;
        addRecordToDept(dSlot, row, row.bizDate);
      }
    } else {
      for (const rec of recs) {
        if (rec.departmentKey === 'rd_period_pool') continue;
        const dSlot = deptMap.get(rec.departmentKey);
        if (!dSlot) continue;
        addRecordToDept(dSlot, rec, rec.date);
      }
    }
  } else {
    for (const dkey of allowedDepts) {
      const meta = ds.departments.find((d) => d.departmentKey === dkey);
      const dSlot = deptMap.get(dkey);
      if (!dSlot) continue;
      const hasDeptRecs = deptsWithRecords.has(dkey);

      for (const ym of monthsInRange) {
        const mRow = meta?.monthly.find((m) => m.month === ym);
        const fullMonth = !hasDayRange || isFullMonthCoverage(ym, rangeStart!, rangeEnd!, referenceDate);

        if (useDailySummary && (!fullMonth || isSingleDayTodayQuery || !mRow)) {
          const deptSummaryInYm = summaryRows.filter(
            (r) => r.departmentKey === dkey && r.bizMonth === ym,
          );
          for (const row of deptSummaryInYm) {
            addRecordToDept(dSlot, row, ym);
          }
          continue;
        }

        const deptRecsInYm = recs.filter((r) => r.departmentKey === dkey && r.month === ym);
        let recSpendInYm = 0;
        let recCollInYm = 0;
        for (const r of deptRecsInYm) {
          if (r.direction === 'inflow') recCollInYm = r2(recCollInYm + r.amountCny);
          else if (r.direction === 'outflow' && isOperatingCashflowCategory(r.categoryKey)) {
            recSpendInYm = r2(recSpendInYm + r.amountCny);
          }
        }

        const shouldUseMonthlyCube =
          !isSingleDayTodayQuery &&
          Boolean(mRow) &&
          (useDailySummary ||
            !hasDeptRecs ||
            (fullMonth &&
              (hasDayRange ||
                deptRecsInYm.length === 0 ||
                Math.abs(recSpendInYm - mRow!.spendCny) > 0.05 ||
                Math.abs(recCollInYm - mRow!.collectionCny) > 0.05)));

        if (shouldUseMonthlyCube && mRow) {
          dSlot.collectionCny = r2(dSlot.collectionCny + mRow.collectionCny);
          const mSlot = {
            spendCny: mRow.spendCny,
            laborCny: 0,
            directProjectCostCny: 0,
            reimbursementCny: 0,
          };
          for (const k of SPEND_CATEGORY_ORDER) {
            const val = mRow.byCategory[k] ?? 0;
            if (val <= 0) continue;
            catSums.set(k, r2((catSums.get(k) ?? 0) + val));
            const bucket = classifySpendBucket(k);
            if (bucket === 'labor') {
              totalLabor = r2(totalLabor + val);
              dSlot.laborCny = r2(dSlot.laborCny + val);
              mSlot.laborCny = r2(mSlot.laborCny + val);
            } else if (bucket === 'direct_project') {
              totalDirectProject = r2(totalDirectProject + val);
              dSlot.directProjectCostCny = r2(dSlot.directProjectCostCny + val);
              mSlot.directProjectCostCny = r2(mSlot.directProjectCostCny + val);
            } else {
              totalReimb = r2(totalReimb + val);
              dSlot.reimbursementCny = r2(dSlot.reimbursementCny + val);
              mSlot.reimbursementCny = r2(mSlot.reimbursementCny + val);
            }
          }
          dSlot.totalSpendCny = r2(dSlot.totalSpendCny + mRow.spendCny);
          dSlot.monthly.set(mRow.month, mSlot);
        } else if (hasDeptRecs) {
          for (const rec of deptRecsInYm) {
            addRecordToDept(dSlot, rec, ym);
          }
        }
      }
    }
  }

  const categoryEntries = Array.from(catSums.entries())
    .filter(([, v]) => v > 0)
    .sort((a, b) => b[1] - a[1]);

  const categoryBarData: ChartDatumPoint[] = categoryEntries.map(([k, v]) => {
    const lbl = CATEGORY_LABELS[k];
    return {
      key: k,
      label: lbl ? (isZh ? lbl.zh : lbl.en) : k,
      axisLabel: lbl ? (isZh ? lbl.shortZh : lbl.shortEn) : k,
      value: v,
    };
  });

  const categoryDonutData: ChartDatumPoint[] = categoryEntries.map(([k, v]) => {
    const lbl = CATEGORY_LABELS[k];
    return {
      key: k,
      label: lbl ? (isZh ? lbl.zh : lbl.en) : k,
      value: v,
    };
  });

  const costBucketEntries: Array<{ key: string; label: string; axisLabel: string; value: number }> = [
    {
      key: 'labor',
      label: isZh ? '人力与工时' : 'Labor & R&D',
      axisLabel: isZh ? '人力' : 'Labor',
      value: totalLabor,
    },
    {
      key: 'direct_project',
      label: isZh ? '项目直付/采购/税费' : 'Direct Project Cost',
      axisLabel: isZh ? '项目' : 'Project',
      value: totalDirectProject,
    },
    {
      key: 'reimbursement',
      label: isZh ? '差旅与报销' : 'Travel & Reimb',
      axisLabel: isZh ? '差旅' : 'Travel',
      value: totalReimb,
    },
  ];

  const costBucketBarData: ChartDatumPoint[] = costBucketEntries.map((b) => ({
    key: b.key,
    label: b.label,
    axisLabel: b.axisLabel,
    value: b.value,
  }));

  const costBucketDonutData: ChartDatumPoint[] = costBucketEntries
    .filter((b) => b.value > 0)
    .map((b) => ({
      key: b.key,
      label: b.label,
      value: b.value,
    }));

  const months = hasDayRange
    ? effectiveBucketByDay && (useDailySummary || ds.records.length > 0)
      ? Array.from(
          new Set(
            Array.from(deptMap.values()).flatMap((slot) => Array.from(slot.monthly.keys())),
          ),
        ).sort((a, b) => a.localeCompare(b))
      : monthsInRange
    : timeRange === 'today'
      ? latestDay
        ? [latestDay]
        : []
      : getMonthsForTimeRange(timeRange, ds);

  const byDepartment: DepartmentCostBucketRow[] = [];
  const monthlySpendTrendByDept: DepartmentMonthlySpendTrend[] = [];

  for (const dkey of allowedDepts) {
    const meta = ds.departments.find((d) => d.departmentKey === dkey);
    const dSlot = deptMap.get(dkey)!;
    const nameZh = meta?.nameZh ?? dkey;
    const nameEn = meta?.nameEn ?? dkey;
    const dataOrigin = meta?.dataOrigin ?? (ds.meta.isDemoData ? 'simulated' : 'real');

    byDepartment.push({
      departmentKey: dkey,
      nameZh,
      nameEn,
      dataOrigin,
      laborCny: dSlot.laborCny,
      directProjectCostCny: dSlot.directProjectCostCny,
      reimbursementCny: dSlot.reimbursementCny,
      totalSpendCny: dSlot.totalSpendCny,
      collectionCny: dSlot.collectionCny,
      netCashflowCny: r2(dSlot.collectionCny - dSlot.totalSpendCny),
    });

    const points = months.map((ym) => {
      const mSlot = dSlot.monthly.get(ym) ?? {
        spendCny: 0,
        laborCny: 0,
        directProjectCostCny: 0,
        reimbursementCny: 0,
      };
      if (ym.length === 10 || (latestDay && ym === latestDay)) {
        return {
          month: ym,
          labelZh: formatDayShortZh(ym),
          labelEn: formatDayShortEn(ym),
          ...mSlot,
        };
      }
      return {
        month: ym,
        labelZh: formatMonthShortZh(ym),
        labelEn: formatMonthShortEn(ym),
        ...mSlot,
      };
    });

    monthlySpendTrendByDept.push({
      departmentKey: dkey,
      nameZh,
      nameEn,
      dataOrigin,
      totalSpendCny: dSlot.totalSpendCny,
      points,
      barData: points.map((pt) => ({
        key: pt.month,
        label: isZh ? pt.labelZh : pt.labelEn,
        axisLabel: isZh ? pt.labelZh : pt.labelEn,
        value: pt.spendCny,
      })),
    });
  }

  byDepartment.sort((a, b) => b.totalSpendCny - a.totalSpendCny);

  return {
    categoryBarData,
    categoryDonutData,
    costBucketBarData,
    costBucketDonutData,
    byDepartment,
    monthlySpendTrendByDept,
    totalSpendCny: r2(totalLabor + totalDirectProject + totalReimb),
  };
}

export function getProjectDetail(
  contractNo: string,
  opts?: { role?: RoleId; dataset?: BiDataset },
): ProjectDetailSnapshot | null {
  const ds = opts?.dataset ?? EMPTY_BI_DATASET;
  const trimmed = contractNo.trim();
  if (!trimmed) return null;

  const project = ds.projects.find((p) => p.contractNo === trimmed || p.projectId === trimmed);
  if (!project) return null;

  const role = opts?.role ?? 'ops_admin';
  const allowed = getAllowedDepartments(role, ds);
  if (allowed.length > 0 && !allowed.includes(project.departmentKey)) return null;

  const statusMeta = getProjectStatusMeta(project.feishuStatusKey || project.statusLabelZh);
  const department =
    ds.departments.find((d) => d.departmentKey === project.departmentKey) ?? null;

  const allContractRecords = filterRecords(
    { contractNo: project.contractNo, includePeriodExpense: true },
    { role, dataset: ds },
  ).sort((a, b) => b.date.localeCompare(a.date));

  const periodExpenseExcludedCny = r2(
    allContractRecords
      .filter((r) => r.isPeriodExpense)
      .reduce((s, r) => s + r.amountCny, 0),
  );

  const operatingRecords = allContractRecords.filter((r) => !r.isPeriodExpense);
  const latestDay = getLatestDay(ds);
  const latestDayTransactions = latestDay
    ? operatingRecords.filter((r) => r.date === latestDay)
    : [];

  const monthMap = new Map<
    string,
    { collectionCny: number; spendCny: number; inTransitCny: number }
  >();
  for (const m of getAvailableMonths(ds)) {
    monthMap.set(m, { collectionCny: 0, spendCny: 0, inTransitCny: 0 });
  }
  for (const r of operatingRecords) {
    if (!r.month) continue;
    const slot = monthMap.get(r.month) ?? {
      collectionCny: 0,
      spendCny: 0,
      inTransitCny: 0,
    };
    if (r.direction === 'inflow') slot.collectionCny = r2(slot.collectionCny + r.amountCny);
    else if (r.direction === 'outflow') slot.spendCny = r2(slot.spendCny + r.amountCny);
    else if (r.direction === 'in_transit') slot.inTransitCny = r2(slot.inTransitCny + r.amountCny);
    monthMap.set(r.month, slot);
  }

  const orderedMonths = Array.from(monthMap.keys()).sort((a, b) => a.localeCompare(b));
  let cumColl = 0;
  let cumSpend = 0;
  const financialTimeline: ProjectFinancialTimelinePoint[] = orderedMonths.map((ym) => {
    const slot = monthMap.get(ym)!;
    cumColl = r2(cumColl + slot.collectionCny);
    cumSpend = r2(cumSpend + slot.spendCny);
    return {
      month: ym,
      labelZh: formatMonthShortZh(ym),
      labelEn: formatMonthShortEn(ym),
      collectionCny: slot.collectionCny,
      spendCny: slot.spendCny,
      inTransitCny: slot.inTransitCny,
      netCashflowCny: r2(slot.collectionCny - slot.spendCny),
      cumulativeCollectionCny: cumColl,
      cumulativeSpendCny: cumSpend,
      cumulativeNetCny: r2(cumColl - cumSpend),
    };
  });

  const txSummaryMap = new Map<
    string,
    { categoryKey: SpendCategoryKey; direction: CashflowRecord['direction']; txCount: number; totalAmountCny: number }
  >();
  let totalOperatingAbs = 0;
  for (const r of operatingRecords) {
    const k = `${r.direction}::${r.categoryKey}`;
    const slot = txSummaryMap.get(k) ?? {
      categoryKey: r.categoryKey,
      direction: r.direction,
      txCount: 0,
      totalAmountCny: 0,
    };
    slot.txCount += 1;
    slot.totalAmountCny = r2(slot.totalAmountCny + r.amountCny);
    totalOperatingAbs = r2(totalOperatingAbs + Math.abs(r.amountCny));
    txSummaryMap.set(k, slot);
  }
  const transactionsSummary: ProjectTransactionSummaryRow[] = Array.from(txSummaryMap.values())
    .map((row) => ({
      ...row,
      sharePct:
        totalOperatingAbs > 0 ? r2((Math.abs(row.totalAmountCny) / totalOperatingAbs) * 100) : 0,
    }))
    .sort((a, b) => b.totalAmountCny - a.totalAmountCny);

  const milestoneEvents = ds.calendarEvents
    .filter((ev) => ev.contractNo === project.contractNo)
    .sort((a, b) => a.date.localeCompare(b.date));

  const linkedBudgetReviews = ds.budgetReviews.filter(
    (br) => br.contractNo === project.contractNo,
  );

  const salesOwnerLower = project.salesOwner.toLowerCase();
  const linkedAccountManager = salesOwnerLower
    ? (ds.accountManagers.find((am) => {
        const amName = am.name.toLowerCase();
        return (
          amName === salesOwnerLower ||
          amName.includes(salesOwnerLower) ||
          salesOwnerLower.includes(amName.split('（')[0]!.trim())
        );
      }) ?? null)
    : null;

  const pmCohortProjects = project.pm
    ? ds.projects.filter(
        (p) => p.pm === project.pm && p.contractNo !== project.contractNo,
      )
    : [];

  const collectionProgressPct =
    project.contractAmountCny > 0
      ? r2((project.actualCollectionCny / project.contractAmountCny) * 100)
      : 0;

  return {
    project,
    statusMeta,
    department,
    headerMetrics: {
      contractAmountCny: project.contractAmountCny,
      budgetCny: project.budgetCny,
      actualCollectionCny: project.actualCollectionCny,
      inTransitCollectionCny: project.inTransitCollectionCny,
      actualSpendCny: project.actualSpendCny,
      advanceGapCny: project.advanceGapCny,
      collectionProgressPct,
      budgetBurnPct: project.budgetBurnPct,
      periodExpenseExcludedCny,
      transactionCount: operatingRecords.length,
      latestDayTransactionCount: latestDayTransactions.length,
    },
    financialTimeline,
    milestoneEvents,
    linkedBudgetReviews,
    linkedAccountManager,
    pmCohortProjects,
    transactionsSummary,
    recentTransactions: operatingRecords.slice(0, 40),
    latestDayTransactions,
  };
}

export function getGlobalOverviewSnapshot(opts?: {
  departmentKey?: DepartmentKey | 'all';
  role?: RoleId;
  startDate?: string;
  endDate?: string;
  includePeriodExpense?: boolean;
  locale?: Locale;
  dataset?: BiDataset;
}): GlobalOverviewSnapshot {
  const ds = opts?.dataset ?? EMPTY_BI_DATASET;
  const departmentKey = opts?.departmentKey ?? 'all';
  const role = opts?.role ?? 'ops_admin';
  const includePeriodExpense = opts?.includePeriodExpense ?? false;
  const locale = opts?.locale ?? 'zh';
  const rangeStart = opts?.startDate?.trim() || undefined;
  const rangeEnd = opts?.endDate?.trim() || undefined;
  const hasRange = Boolean(rangeStart && rangeEnd);
  const rangeOpts = hasRange
    ? { startDate: rangeStart, endDate: rangeEnd, includePeriodExpense }
    : undefined;

  const rawSeries = getMonthlySeries(departmentKey, role, 'ytd', ds, rangeOpts);
  let cumColl = 0;
  let cumSpend = 0;
  let ytdCollectionCny = 0;
  let ytdSpendCny = 0;
  let periodExpenseExcludedCny = 0;

  const monthlySeries = rawSeries.map((pt) => {
    const spend = includePeriodExpense
      ? r2(pt.spendCny + pt.periodExpenseExcludedCny)
      : pt.spendCny;
    const net = r2(pt.collectionCny - spend);
    cumColl = r2(cumColl + pt.collectionCny);
    cumSpend = r2(cumSpend + spend);
    ytdCollectionCny = r2(ytdCollectionCny + pt.collectionCny);
    ytdSpendCny = r2(ytdSpendCny + spend);
    periodExpenseExcludedCny = r2(periodExpenseExcludedCny + pt.periodExpenseExcludedCny);
    return {
      ...pt,
      spendCny: spend,
      netCashflowCny: net,
      cumulativeNetCny: r2(cumColl - cumSpend),
    };
  });

  let runColl = 0;
  let runSpend = 0;
  const cumulativeCurve = monthlySeries.map((pt) => {
    runColl = r2(runColl + pt.collectionCny);
    runSpend = r2(runSpend + pt.spendCny);
    return {
      month: pt.month,
      labelZh: pt.labelZh,
      labelEn: pt.labelEn,
      cumulativeCollectionCny: runColl,
      cumulativeSpendCny: runSpend,
      cumulativeNetCny: r2(runColl - runSpend),
    };
  });

  const allowedSet = new Set(resolveDepartmentScope(role, departmentKey, ds));
  const useDailySummary = hasDailySummaryData(ds);
  const dailySummaryInTransit = useDailySummary
    ? r2(
        filterDailySummaryRows(
          {
            departmentKey,
            startDate: rangeStart,
            endDate: rangeEnd,
            direction: 'in_transit',
            includePeriodExpense: false,
          },
          { role, timeRange: 'ytd', dataset: ds },
        ).reduce((s, r) => s + r.amountCny, 0),
      )
    : 0;
  const recordInTransit = useDailySummary
    ? 0
    : r2(
        filterRecords(
          {
            departmentKey,
            startDate: rangeStart,
            endDate: rangeEnd,
            direction: 'in_transit',
            includePeriodExpense: false,
          },
          { role, timeRange: 'ytd', dataset: ds },
        ).reduce((s, r) => s + r.amountCny, 0),
      );
  const summaryInTransit = r2(
    ds.departments
      .filter((d) => allowedSet.has(d.departmentKey))
      .reduce((s, d) => s + d.ytdInTransitCny, 0),
  );
  const boundsMin = getDatasetMinDate(ds);
  const boundsMax = getDatasetReferenceDate(ds);
  const isNarrower = Boolean(
    hasRange &&
      ((boundsMin && rangeStart! > boundsMin) || (boundsMax && rangeEnd! < boundsMax)),
  );
  const deptsWithRecordsGlobal = getOperatingDeptsWithRecords(ds, false);
  const allAllowedCoveredGlobal =
    allowedSet.size > 0 && Array.from(allowedSet).every((dkey) => deptsWithRecordsGlobal.has(dkey));
  const seriesInTransit = r2(monthlySeries.reduce((s, p) => s + p.inTransitCny, 0));
  const ytdInTransitCny = useDailySummary
    ? dailySummaryInTransit > 0
      ? dailySummaryInTransit
      : seriesInTransit > 0
        ? seriesInTransit
        : summaryInTransit
    : hasRange
      ? isNarrower && allAllowedCoveredGlobal && ds.records.length > 0
        ? recordInTransit
        : seriesInTransit > 0
          ? seriesInTransit
          : summaryInTransit
      : recordInTransit > 0
        ? recordInTransit
        : summaryInTransit;

  const txCount = useDailySummary
    ? filterDailySummaryRows(
        {
          departmentKey,
          startDate: rangeStart,
          endDate: rangeEnd,
          includePeriodExpense,
        },
        { role, timeRange: 'ytd', dataset: ds },
      ).reduce((s, r) => s + r.recordCount, 0)
    : filterRecords(
        {
          departmentKey,
          startDate: rangeStart,
          endDate: rangeEnd,
          includePeriodExpense,
        },
        { role, timeRange: 'ytd', dataset: ds },
      ).length;

  const deptCharts = getDepartmentCostCharts({
    departmentKey,
    role,
    timeRange: 'ytd',
    startDate: rangeStart,
    endDate: rangeEnd,
    includePeriodExpense,
    locale,
    dataset: ds,
  });

  const spendMix = getSpendMix(departmentKey, role, 'ytd', ds, rangeOpts);
  const cashflowBridge = getCashflowBridge(departmentKey, role, 'ytd', ds, rangeOpts);

  let topRiskProjects: ProjectItem[];
  if (hasRange && isNarrower && ds.records.length > 0) {
    const periodRecs = filterRecords(
      { departmentKey, startDate: rangeStart, endDate: rangeEnd, includePeriodExpense: false },
      { role, dataset: ds },
    );
    const byContract = new Map<string, { coll: number; spend: number }>();
    for (const r of periodRecs) {
      if (!r.contractNo) continue;
      const slot = byContract.get(r.contractNo) ?? { coll: 0, spend: 0 };
      if (r.direction === 'inflow') slot.coll = r2(slot.coll + r.amountCny);
      else if (r.direction === 'outflow' && isOperatingCashflowCategory(r.categoryKey)) {
        slot.spend = r2(slot.spend + r.amountCny);
      }
      byContract.set(r.contractNo, slot);
    }
    topRiskProjects = ds.projects
      .filter((p) => {
        if (allowedSet.size > 0 && !allowedSet.has(p.departmentKey)) return false;
        const overlaps =
          (!p.ganttStart || p.ganttStart <= rangeEnd!) &&
          (!p.ganttEnd || p.ganttEnd >= rangeStart!);
        return overlaps || byContract.has(p.contractNo);
      })
      .map((p) => {
        const period = byContract.get(p.contractNo) ?? { coll: 0, spend: 0 };
        return {
          ...p,
          actualCollectionCny: period.coll,
          actualSpendCny: period.spend,
          advanceGapCny: r2(period.spend - period.coll),
        };
      })
      .sort((a, b) => b.advanceGapCny - a.advanceGapCny)
      .slice(0, 6);
  } else {
    topRiskProjects = ds.projects
      .filter((p) => allowedSet.size === 0 || allowedSet.has(p.departmentKey))
      .sort((a, b) => b.advanceGapCny - a.advanceGapCny)
      .slice(0, 6);
  }

  return {
    departmentKey,
    ytdCollectionCny,
    ytdSpendCny,
    ytdNetCashflowCny: r2(ytdCollectionCny - ytdSpendCny),
    ytdInTransitCny,
    periodExpenseExcludedCny,
    txCount,
    monthlySeries,
    cumulativeCurve,
    byDepartment: deptCharts.byDepartment,
    spendMix,
    categoryBarData: deptCharts.categoryBarData,
    categoryDonutData: deptCharts.categoryDonutData,
    cashflowBridge,
    topRiskProjects,
  };
}

function aggregateWindowDepartmentMetrics(
  ds: BiDataset,
  departmentKey: DepartmentKey | 'all',
  role: RoleId,
  startDate: string,
  endDate: string,
  includePeriodExpense: boolean,
): {
  inflowCny: number;
  outflowCny: number;
  netCashflowCny: number;
  inTransitCny: number;
  periodExpenseExcludedCny: number;
  dailyLaborForecastCny: number;
  byDepartment: MonthOverviewSnapshot['byDepartment'];
} {
  const scopeSet = new Set(resolveDepartmentScope(role, departmentKey, ds));
  const depts = ds.departments.filter((d) => scopeSet.has(d.departmentKey));
  const referenceDate = getDatasetReferenceDate(ds);
  const startMonth = startDate.slice(0, 7);
  const endMonth = endDate.slice(0, 7);
  const months = getAvailableMonths(ds).filter((m) => m >= startMonth && m <= endMonth);
  const useDailySummary = hasDailySummaryData(ds);
  const deptsWithRecords = getOperatingDeptsWithRecords(ds, includePeriodExpense);

  const deptAccum = new Map<
    DepartmentKey,
    { coll: number; spend: number; inTransit: number; period: number }
  >();
  for (const d of depts) {
    deptAccum.set(d.departmentKey, { coll: 0, spend: 0, inTransit: 0, period: 0 });
  }

  let periodPoolExcluded = 0;

  for (const ym of months) {
    const fullMonth = isFullMonthCoverage(ym, startDate, endDate, referenceDate);
    const monthEnd = getMonthEndIso(ym);
    const boundStart = startDate > `${ym}-01` ? startDate : `${ym}-01`;
    const boundEnd = endDate < monthEnd ? endDate : monthEnd;

    const needsPartialSummary =
      useDailySummary && (!fullMonth || depts.some((d) => !d.monthly.some((x) => x.month === ym)));
    const summarySlice = needsPartialSummary
      ? filterDailySummaryRows(
          { departmentKey, startDate: boundStart, endDate: boundEnd, includePeriodExpense: true },
          { role, dataset: ds },
        )
      : [];

    const needsPartialRecs =
      !useDailySummary &&
      deptsWithRecords.size > 0 &&
      (!fullMonth || depts.some((d) => !d.monthly.some((x) => x.month === ym) && deptsWithRecords.has(d.departmentKey)));
    const recs = needsPartialRecs
      ? filterRecords(
          { departmentKey, startDate: boundStart, endDate: boundEnd, includePeriodExpense: true },
          { role, dataset: ds },
        )
      : [];

    for (const d of depts) {
      const m = d.monthly.find((x) => x.month === ym);
      const hasDeptRecs = deptsWithRecords.has(d.departmentKey);
      const slot = deptAccum.get(d.departmentKey)!;

      if (useDailySummary && (!fullMonth || !m)) {
        for (const r of summarySlice) {
          if (r.departmentKey !== d.departmentKey) continue;
          if (r.isPeriodExpense) {
            periodPoolExcluded = r2(periodPoolExcluded + r.amountCny);
            slot.period = r2(slot.period + r.amountCny);
            continue;
          }
          if (r.direction === 'outflow' && !isOperatingCashflowCategory(r.categoryKey)) continue;
          if (r.direction === 'inflow') slot.coll = r2(slot.coll + r.amountCny);
          else if (r.direction === 'outflow') slot.spend = r2(slot.spend + r.amountCny);
          else if (r.direction === 'in_transit') slot.inTransit = r2(slot.inTransit + r.amountCny);
        }
        continue;
      }

      const useRecordsForDept = !useDailySummary && hasDeptRecs && (!fullMonth || !m);

      if (useRecordsForDept) {
        for (const r of recs) {
          if (r.departmentKey !== d.departmentKey) continue;
          if (r.isPeriodExpense) {
            periodPoolExcluded = r2(periodPoolExcluded + r.amountCny);
            slot.period = r2(slot.period + r.amountCny);
            continue;
          }
          if (r.direction === 'outflow' && !isOperatingCashflowCategory(r.categoryKey)) continue;
          if (r.direction === 'inflow') slot.coll = r2(slot.coll + r.amountCny);
          else if (r.direction === 'outflow') slot.spend = r2(slot.spend + r.amountCny);
          else if (r.direction === 'in_transit') slot.inTransit = r2(slot.inTransit + r.amountCny);
        }
      } else if (m) {
        slot.coll = r2(slot.coll + m.collectionCny);
        slot.spend = r2(slot.spend + m.spendCny);
        slot.inTransit = r2(slot.inTransit + m.inTransitCny);
        slot.period = r2(slot.period + m.periodExpenseExcludedCny);
        periodPoolExcluded = r2(periodPoolExcluded + m.periodExpenseExcludedCny);
      }
    }

    if (departmentKey === 'all' && role !== 'dept_head') {
      if (useDailySummary) {
        const poolSummary = fullMonth
          ? filterDailySummaryRows(
              { departmentKey: 'all', month: ym, includePeriodExpense: true },
              { role, dataset: ds },
            ).filter((r) => r.departmentKey === 'rd_period_pool' && r.isPeriodExpense)
          : summarySlice.filter((r) => r.departmentKey === 'rd_period_pool' && r.isPeriodExpense);
        for (const pr of poolSummary) {
          periodPoolExcluded = r2(periodPoolExcluded + pr.amountCny);
        }
      } else {
        const poolRecs = fullMonth
          ? filterRecords(
              { departmentKey: 'all', month: ym, includePeriodExpense: true },
              { role, dataset: ds },
            ).filter((r) => r.departmentKey === 'rd_period_pool' && r.isPeriodExpense)
          : recs.filter((r) => r.departmentKey === 'rd_period_pool' && r.isPeriodExpense);
        for (const pr of poolRecs) {
          periodPoolExcluded = r2(periodPoolExcluded + pr.amountCny);
        }
      }
    }
  }

  let inflowCny = 0;
  let outflowCny = 0;
  let inTransitCny = 0;
  let dailyLaborForecastCny = 0;

  const byDepartment = depts.map((d) => {
    const slot = deptAccum.get(d.departmentKey) ?? {
      coll: 0,
      spend: 0,
      inTransit: 0,
      period: 0,
    };
    const effectiveSpend = includePeriodExpense ? r2(slot.spend + slot.period) : slot.spend;
    const net = r2(slot.coll - effectiveSpend);
    inflowCny = r2(inflowCny + slot.coll);
    outflowCny = r2(outflowCny + effectiveSpend);
    inTransitCny = r2(inTransitCny + slot.inTransit);
    dailyLaborForecastCny = r2(dailyLaborForecastCny + d.novDailyLaborForecastCny);
    return {
      departmentKey: d.departmentKey,
      nameZh: d.nameZh,
      nameEn: d.nameEn,
      dataOrigin: d.dataOrigin,
      mtdCollectionCny: slot.coll,
      mtdSpendCny: effectiveSpend,
      mtdNetCashflowCny: net,
      inTransitCny: slot.inTransit,
      dailyLaborForecastCny: d.novDailyLaborForecastCny,
    };
  });

  if (includePeriodExpense) {
    const deptPeriodSum = Array.from(deptAccum.values()).reduce((s, v) => s + v.period, 0);
    const poolOnly = r2(Math.max(0, periodPoolExcluded - deptPeriodSum));
    outflowCny = r2(outflowCny + poolOnly);
  }

  return {
    inflowCny,
    outflowCny,
    netCashflowCny: r2(inflowCny - outflowCny),
    inTransitCny,
    periodExpenseExcludedCny: periodPoolExcluded,
    dailyLaborForecastCny,
    byDepartment,
  };
}

export function getMonthOverviewSnapshot(opts?: {
  departmentKey?: DepartmentKey | 'all';
  role?: RoleId;
  month?: string;
  priorMonth?: string;
  startDate?: string;
  endDate?: string;
  includePeriodExpense?: boolean;
  locale?: Locale;
  dataset?: BiDataset;
}): MonthOverviewSnapshot {
  const ds = opts?.dataset ?? EMPTY_BI_DATASET;
  const departmentKey = opts?.departmentKey ?? 'all';
  const role = opts?.role ?? 'ops_admin';
  const includePeriodExpense = opts?.includePeriodExpense ?? false;
  const locale = opts?.locale ?? 'zh';
  const rangeStart = opts?.startDate?.trim() || undefined;
  const rangeEnd = opts?.endDate?.trim() || undefined;
  const hasDayRange = Boolean(rangeStart && rangeEnd);
  const referenceDate = getDatasetReferenceDate(ds);

  const isSingleFullMonth = Boolean(
    hasDayRange &&
      rangeStart!.slice(0, 7) === rangeEnd!.slice(0, 7) &&
      isFullMonthCoverage(rangeStart!.slice(0, 7), rangeStart!, rangeEnd!, referenceDate),
  );

  if (!hasDayRange || isSingleFullMonth) {
    const month = isSingleFullMonth ? rangeStart!.slice(0, 7) : (opts?.month ?? getCurrentMonth(ds));
    const priorMonth = opts?.priorMonth ?? getPriorMonth(ds, month);

    const mtd = getMtdReportSnapshot(departmentKey, role, month, ds);
    const prior = priorMonth
      ? getMtdReportSnapshot(departmentKey, role, priorMonth, ds)
      : { totalCollectionCny: 0, totalSpendCny: 0, periodExpenseExcludedCny: 0 };

    const inflowCny = mtd.totalCollectionCny;
    const outflowCny = includePeriodExpense
      ? r2(mtd.totalSpendCny + mtd.periodExpenseExcludedCny)
      : mtd.totalSpendCny;
    const netCashflowCny = r2(inflowCny - outflowCny);

    const priorInflowCny = prior.totalCollectionCny;
    const priorOutflowCny = includePeriodExpense
      ? r2(prior.totalSpendCny + prior.periodExpenseExcludedCny)
      : prior.totalSpendCny;
    const priorNetCashflowCny = r2(priorInflowCny - priorOutflowCny);

    const inflowDeltaCny = r2(inflowCny - priorInflowCny);
    const outflowDeltaCny = r2(outflowCny - priorOutflowCny);
    const inflowDeltaPct = priorInflowCny > 0 ? r2((inflowDeltaCny / priorInflowCny) * 100) : null;
    const outflowDeltaPct = priorOutflowCny > 0 ? r2((outflowDeltaCny / priorOutflowCny) * 100) : null;

    const dailySeries = getDailySeries(
      departmentKey,
      role,
      month,
      ds,
      hasDayRange ? { startDate: rangeStart, endDate: rangeEnd } : undefined,
    );
    const deptCharts = getDepartmentCostCharts({
      departmentKey,
      role,
      timeRange: 'mtd',
      startDate: rangeStart,
      endDate: rangeEnd,
      includePeriodExpense,
      locale,
      dataset: ds,
    });

    const spendMix =
      mtd.spendMix.length > 0
        ? mtd.spendMix
        : getSpendMix(
            departmentKey,
            role,
            'mtd',
            ds,
            hasDayRange ? { startDate: rangeStart, endDate: rangeEnd } : undefined,
          );

    const dailyLaborForecastCny = r2(
      mtd.departmentRows.reduce((s, d) => s + d.dailyLaborForecastCny, 0),
    );
    const txCount = hasDailySummaryData(ds)
      ? (hasDayRange
          ? filterDailySummaryRows(
              { departmentKey, startDate: rangeStart, endDate: rangeEnd, includePeriodExpense },
              { role, dataset: ds },
            )
          : month
            ? filterDailySummaryRows(
                { departmentKey, month, includePeriodExpense },
                { role, dataset: ds },
              )
            : []
        )
          .filter((r) => r.direction !== 'in_transit')
          .reduce((s, r) => s + r.recordCount, 0)
      : hasDayRange
        ? filterRecords(
            { departmentKey, startDate: rangeStart, endDate: rangeEnd, includePeriodExpense },
            { role, dataset: ds },
          ).filter((r) => r.direction !== 'in_transit').length
        : month
          ? filterRecords(
              { departmentKey, month, includePeriodExpense },
              { role, dataset: ds },
            ).filter((r) => r.direction !== 'in_transit').length
          : 0;

    return {
      month,
      priorMonth,
      asOfDate: mtd.asOfDate,
      departmentKey,
      inflowCny,
      outflowCny,
      netCashflowCny,
      inTransitCny: mtd.totalInTransitCny,
      periodExpenseExcludedCny: mtd.periodExpenseExcludedCny,
      priorInflowCny,
      priorOutflowCny,
      priorNetCashflowCny,
      inflowDeltaCny,
      inflowDeltaPct,
      outflowDeltaCny,
      outflowDeltaPct,
      netDeltaCny: r2(netCashflowCny - priorNetCashflowCny),
      dailyLaborForecastCny,
      txCount,
      dailySeries,
      spendMix,
      categoryBarData: deptCharts.categoryBarData,
      categoryDonutData: deptCharts.categoryDonutData,
      byDepartment: mtd.departmentRows,
      topReceipts: mtd.topCollections,
      inTransitWatchlist: mtd.inTransitWatchlist,
    };
  }

  const startDate = rangeStart!;
  const endDate = rangeEnd!;
  const spanDays = countDaysInclusive(startDate, endDate);
  const prevEnd = addDaysIso(startDate, -1);
  const prevStart = addDaysIso(startDate, -spanDays);

  const curr = aggregateWindowDepartmentMetrics(
    ds,
    departmentKey,
    role,
    startDate,
    endDate,
    includePeriodExpense,
  );
  const prev = aggregateWindowDepartmentMetrics(
    ds,
    departmentKey,
    role,
    prevStart,
    prevEnd,
    includePeriodExpense,
  );

  const inflowDeltaCny = r2(curr.inflowCny - prev.inflowCny);
  const outflowDeltaCny = r2(curr.outflowCny - prev.outflowCny);
  const inflowDeltaPct = prev.inflowCny > 0 ? r2((inflowDeltaCny / prev.inflowCny) * 100) : null;
  const outflowDeltaPct = prev.outflowCny > 0 ? r2((outflowDeltaCny / prev.outflowCny) * 100) : null;

  const dailySeries = getDailySeries(departmentKey, role, endDate.slice(0, 7), ds, {
    startDate,
    endDate,
  });
  const deptCharts = getDepartmentCostCharts({
    departmentKey,
    role,
    timeRange: 'mtd',
    startDate,
    endDate,
    includePeriodExpense,
    locale,
    dataset: ds,
  });
  const spendMix = getSpendMix(departmentKey, role, 'mtd', ds, { startDate, endDate });
  const topReceipts = filterRecords(
    { departmentKey, startDate, endDate, direction: 'inflow', includePeriodExpense: false },
    { role, dataset: ds },
  )
    .sort((a, b) => b.amountCny - a.amountCny)
    .slice(0, 10);
  const inTransitWatchlist = filterRecords(
    { departmentKey, startDate, endDate, direction: 'in_transit', includePeriodExpense: false },
    { role, dataset: ds },
  ).sort((a, b) => b.amountCny - a.amountCny);
  const txCount = hasDailySummaryData(ds)
    ? filterDailySummaryRows(
        { departmentKey, startDate, endDate, includePeriodExpense },
        { role, dataset: ds },
      )
        .filter((r) => r.direction !== 'in_transit')
        .reduce((s, r) => s + r.recordCount, 0)
    : filterRecords(
        { departmentKey, startDate, endDate, includePeriodExpense },
        { role, dataset: ds },
      ).filter((r) => r.direction !== 'in_transit').length;

  const month =
    startDate.slice(0, 7) === endDate.slice(0, 7)
      ? startDate.slice(0, 7)
      : `${startDate} ~ ${endDate}`;
  const priorMonth = `${prevStart} ~ ${prevEnd}`;

  return {
    month,
    priorMonth,
    asOfDate: endDate || ds.meta.snapshotDate || getLatestDay(ds),
    departmentKey,
    inflowCny: curr.inflowCny,
    outflowCny: curr.outflowCny,
    netCashflowCny: curr.netCashflowCny,
    inTransitCny: curr.inTransitCny,
    periodExpenseExcludedCny: curr.periodExpenseExcludedCny,
    priorInflowCny: prev.inflowCny,
    priorOutflowCny: prev.outflowCny,
    priorNetCashflowCny: prev.netCashflowCny,
    inflowDeltaCny,
    inflowDeltaPct,
    outflowDeltaCny,
    outflowDeltaPct,
    netDeltaCny: r2(curr.netCashflowCny - prev.netCashflowCny),
    dailyLaborForecastCny: curr.dailyLaborForecastCny,
    txCount,
    dailySeries,
    spendMix,
    categoryBarData: deptCharts.categoryBarData,
    categoryDonutData: deptCharts.categoryDonutData,
    byDepartment: curr.byDepartment,
    topReceipts,
    inTransitWatchlist,
  };
}

export function getTodayOverviewSnapshot(opts?: {
  departmentKey?: DepartmentKey | 'all';
  role?: RoleId;
  date?: string;
  startDate?: string;
  endDate?: string;
  includePeriodExpense?: boolean;
  locale?: Locale;
  dataset?: BiDataset;
}): TodayOverviewSnapshot {
  const ds = opts?.dataset ?? EMPTY_BI_DATASET;
  const departmentKey = opts?.departmentKey ?? 'all';
  const role = opts?.role ?? 'ops_admin';
  const fallbackDate = opts?.date ?? getLatestDay(ds);
  const startDate = opts?.startDate?.trim() || fallbackDate;
  const endDate = opts?.endDate?.trim() || opts?.startDate?.trim() || fallbackDate;
  const date = endDate || fallbackDate;
  const spanDays = startDate && endDate ? countDaysInclusive(startDate, endDate) : 1;
  const includePeriodExpense = opts?.includePeriodExpense ?? false;
  const locale = opts?.locale ?? 'zh';

  const dayAllRecs =
    startDate && endDate
      ? filterRecords(
          { departmentKey, startDate, endDate, includePeriodExpense: true },
          { role, dataset: ds },
        ).filter((r) => r.direction !== 'in_transit')
      : [];

  const records = includePeriodExpense
    ? dayAllRecs
    : dayAllRecs.filter((r) => !r.isPeriodExpense);
  const inflowRecords = records.filter((r) => r.direction === 'inflow');
  const outflowRecords = records.filter((r) => r.direction === 'outflow');

  const currentMonth = date ? date.slice(0, 7) : getCurrentMonth(ds);
  const mtd = getMtdReportSnapshot(departmentKey, role, currentMonth, ds);

  const useDailySummary = hasDailySummaryData(ds);
  let periodExpenseExcludedCny = 0;
  let inflowCny = 0;
  let outflowCny = 0;
  let inTransitCny = 0;
  let inflowTxCount = 0;
  let outflowTxCount = 0;
  let txCount = 0;
  const byCat = new Map<SpendCategoryKey, { sum: number; count: number }>();
  const allowedDepts = resolveDepartmentScope(role, departmentKey, ds);
  let byDepartment: TodayOverviewSnapshot['byDepartment'];

  if (useDailySummary) {
    const dayAllSummary =
      startDate && endDate
        ? filterDailySummaryRows(
            { departmentKey, startDate, endDate, includePeriodExpense: true },
            { role, dataset: ds },
          )
        : [];
    const nonInTransitSummary = dayAllSummary.filter((r) => r.direction !== 'in_transit');
    periodExpenseExcludedCny = r2(
      nonInTransitSummary
        .filter((r) => r.isPeriodExpense)
        .reduce((s, r) => s + r.amountCny, 0),
    );
    const activeSummary = includePeriodExpense
      ? nonInTransitSummary
      : nonInTransitSummary.filter((r) => !r.isPeriodExpense);

    const inflowSummary = activeSummary.filter((r) => r.direction === 'inflow');
    const outflowSummary = activeSummary.filter((r) => r.direction === 'outflow');

    inflowCny = r2(inflowSummary.reduce((s, r) => s + r.amountCny, 0));
    outflowCny = r2(outflowSummary.reduce((s, r) => s + r.amountCny, 0));
    inflowTxCount = inflowSummary.reduce((s, r) => s + r.recordCount, 0);
    outflowTxCount = outflowSummary.reduce((s, r) => s + r.recordCount, 0);
    txCount = inflowTxCount + outflowTxCount;

    inTransitCny = r2(
      dayAllSummary
        .filter((r) => !r.isPeriodExpense && r.direction === 'in_transit')
        .reduce((s, r) => s + r.amountCny, 0),
    );

    for (const r of outflowSummary) {
      const prev = byCat.get(r.categoryKey) ?? { sum: 0, count: 0 };
      prev.sum = r2(prev.sum + r.amountCny);
      prev.count += r.recordCount;
      byCat.set(r.categoryKey, prev);
    }

    byDepartment = allowedDepts.map((dkey) => {
      const meta = ds.departments.find((d) => d.departmentKey === dkey);
      const dRows = activeSummary.filter((r) => r.departmentKey === dkey);
      const dIn = r2(dRows.filter((r) => r.direction === 'inflow').reduce((s, r) => s + r.amountCny, 0));
      const dOut = r2(dRows.filter((r) => r.direction === 'outflow').reduce((s, r) => s + r.amountCny, 0));
      const dTx = dRows.reduce((s, r) => s + r.recordCount, 0);
      return {
        departmentKey: dkey,
        nameZh: meta?.nameZh ?? dkey,
        nameEn: meta?.nameEn ?? dkey,
        dataOrigin: meta?.dataOrigin ?? (ds.meta.isDemoData ? ('simulated' as const) : ('real' as const)),
        inflowCny: dIn,
        outflowCny: dOut,
        netCashflowCny: r2(dIn - dOut),
        txCount: dTx,
      };
    });
  } else {
    periodExpenseExcludedCny = r2(
      dayAllRecs.filter((r) => r.isPeriodExpense).reduce((s, r) => s + r.amountCny, 0),
    );
    inflowCny = r2(inflowRecords.reduce((s, r) => s + r.amountCny, 0));
    outflowCny = r2(outflowRecords.reduce((s, r) => s + r.amountCny, 0));
    inflowTxCount = inflowRecords.length;
    outflowTxCount = outflowRecords.length;
    txCount = records.length;

    inTransitCny =
      startDate && endDate
        ? r2(
            filterRecords(
              { departmentKey, startDate, endDate, direction: 'in_transit', includePeriodExpense: false },
              { role, dataset: ds },
            ).reduce((s, r) => s + r.amountCny, 0),
          )
        : 0;

    for (const r of outflowRecords) {
      const prev = byCat.get(r.categoryKey) ?? { sum: 0, count: 0 };
      prev.sum = r2(prev.sum + r.amountCny);
      prev.count += 1;
      byCat.set(r.categoryKey, prev);
    }

    byDepartment = allowedDepts.map((dkey) => {
      const meta = ds.departments.find((d) => d.departmentKey === dkey);
      const dRecs = records.filter((r) => r.departmentKey === dkey);
      const dIn = r2(dRecs.filter((r) => r.direction === 'inflow').reduce((s, r) => s + r.amountCny, 0));
      const dOut = r2(dRecs.filter((r) => r.direction === 'outflow').reduce((s, r) => s + r.amountCny, 0));
      return {
        departmentKey: dkey,
        nameZh: meta?.nameZh ?? dkey,
        nameEn: meta?.nameEn ?? dkey,
        dataOrigin: meta?.dataOrigin ?? (ds.meta.isDemoData ? ('simulated' as const) : ('real' as const)),
        inflowCny: dIn,
        outflowCny: dOut,
        netCashflowCny: r2(dIn - dOut),
        txCount: dRecs.length,
      };
    });
  }

  const netCashflowCny = r2(inflowCny - outflowCny);

  const dayDivisor = Math.max(1, Number(date?.slice(8, 10)) || 30);
  const avg30DayInflowCny = r2((mtd.totalCollectionCny / dayDivisor) * spanDays);
  const avg30DayOutflowCny = r2((mtd.totalSpendCny / dayDivisor) * spanDays);
  const avg30DayNetCny = r2(avg30DayInflowCny - avg30DayOutflowCny);

  const inflowVsAvgPct =
    avg30DayInflowCny > 0 ? r2(((inflowCny - avg30DayInflowCny) / avg30DayInflowCny) * 100) : null;
  const outflowVsAvgPct =
    avg30DayOutflowCny > 0
      ? r2(((outflowCny - avg30DayOutflowCny) / avg30DayOutflowCny) * 100)
      : null;

  const spendByCategory: SpendMixItem[] = Array.from(byCat.entries())
    .filter(([, v]) => v.sum > 0)
    .map(([categoryKey, v]) => ({
      categoryKey,
      amountCny: v.sum,
      sharePct: outflowCny > 0 ? r2((v.sum / outflowCny) * 100) : 0,
      txCount: v.count,
    }))
    .sort((a, b) => b.amountCny - a.amountCny);

  const deptCharts = getDepartmentCostCharts({
    departmentKey,
    role,
    timeRange: spanDays === 1 ? 'today' : 'mtd',
    startDate: startDate || undefined,
    endDate: endDate || undefined,
    includePeriodExpense,
    locale,
    dataset: ds,
  });

  return {
    date,
    departmentKey,
    inflowCny,
    outflowCny,
    netCashflowCny,
    inTransitCny,
    txCount,
    inflowTxCount,
    outflowTxCount,
    periodExpenseExcludedCny,
    avg30DayInflowCny,
    avg30DayOutflowCny,
    avg30DayNetCny,
    inflowVsAvgPct,
    outflowVsAvgPct,
    spendByCategory,
    categoryBarData: deptCharts.categoryBarData,
    categoryDonutData: deptCharts.categoryDonutData,
    byDepartment,
    records: [...records].sort((a, b) => b.amountCny - a.amountCny),
    inflowRecords: [...inflowRecords].sort((a, b) => b.amountCny - a.amountCny),
    outflowRecords: [...outflowRecords].sort((a, b) => b.amountCny - a.amountCny),
  };
}

const MILESTONE_KIND_ORDER: Record<ProjectInlineMilestone['kind'], number> = {
  kickoff: 1,
  collection_actual: 2,
  milestone: 3,
  collection_planned: 4,
  acceptance: 5,
};

export function getProjectsWithInlineMilestones(opts?: {
  departmentKey?: DepartmentKey | 'all';
  role?: RoleId;
  statusFilter?: ProjectStatusKey | 'all';
  locale?: Locale;
  dataset?: BiDataset;
}): ProjectWithInlineMilestones[] {
  const ds = opts?.dataset ?? EMPTY_BI_DATASET;
  const departmentKey = opts?.departmentKey ?? 'all';
  const role = opts?.role ?? 'ops_admin';
  const statusFilter = opts?.statusFilter ?? 'all';
  const isZh = (opts?.locale ?? 'zh') === 'zh';
  const snapshotDate = ds.meta.snapshotDate || getLatestDay(ds);

  const allowedSet = new Set(resolveDepartmentScope(role, departmentKey, ds));

  const collectionsByContract = new Map<string, CashflowRecord[]>();
  for (const r of ds.records) {
    if (!r.contractNo || r.isPeriodExpense) continue;
    if (r.direction !== 'inflow' && r.direction !== 'in_transit') continue;
    const list = collectionsByContract.get(r.contractNo) ?? [];
    list.push(r);
    collectionsByContract.set(r.contractNo, list);
  }

  return ds.projects
    .filter((p) => {
      if (allowedSet.size > 0 && !allowedSet.has(p.departmentKey)) return false;
      if (statusFilter !== 'all' && p.statusKey !== statusFilter) return false;
      return true;
    })
    .map((p) => {
      const milestones: ProjectInlineMilestone[] = [];

      if (p.kickoffDate) {
        const labelZh = '入场';
        const labelEn = 'Kickoff';
        milestones.push({
          id: `${p.id}_kickoff`,
          kind: 'kickoff',
          label: isZh ? labelZh : labelEn,
          labelZh,
          labelEn,
          date: p.kickoffDate,
          status: !snapshotDate || p.kickoffDate <= snapshotDate ? 'done' : 'planned',
          contractNo: p.contractNo,
        });
      }

      const linkedColls = collectionsByContract.get(p.contractNo) ?? [];
      for (const c of linkedColls) {
        if (!c.date) continue;
        if (c.direction === 'inflow') {
          const labelZh = c.subCategory || '已回款';
          const labelEn = c.subCategory || 'Collected';
          milestones.push({
            id: `${p.id}_${c.id}`,
            kind: 'collection_actual',
            label: isZh ? labelZh : labelEn,
            labelZh,
            labelEn,
            date: c.date,
            amountCny: c.amountCny,
            status: 'done',
            contractNo: p.contractNo,
            riskKey: c.riskKey,
            commitFlag: c.commitFlag,
          });
        } else {
          const isRisk =
            c.riskKey === 'high' || c.commitFlag === 'Risk';
          const isOverdue = !isRisk && Boolean(snapshotDate) && c.date < snapshotDate;
          const labelZh = c.subCategory || '在途回款';
          const labelEn = c.subCategory || 'Planned AR';
          milestones.push({
            id: `${p.id}_${c.id}`,
            kind: 'collection_planned',
            label: isZh ? labelZh : labelEn,
            labelZh,
            labelEn,
            date: c.date,
            amountCny: c.amountCny,
            status: isRisk ? 'risk' : isOverdue ? 'overdue' : 'planned',
            contractNo: p.contractNo,
            riskKey: c.riskKey,
            commitFlag: c.commitFlag,
          });
        }
      }

      if (p.milestoneDate) {
        const labelZh = p.milestoneName || '交付里程碑';
        const labelEn = p.milestoneName || 'Milestone';
        const mStatus: ProjectInlineMilestone['status'] =
          !snapshotDate || p.milestoneDate <= snapshotDate
            ? 'done'
            : p.statusKey === 'terminated' || p.statusKey === 'on_hold'
              ? 'risk'
              : 'planned';
        milestones.push({
          id: `${p.id}_milestone`,
          kind: 'milestone',
          label: isZh ? labelZh : labelEn,
          labelZh,
          labelEn,
          date: p.milestoneDate,
          status: mStatus,
          contractNo: p.contractNo,
        });
      }

      if (p.acceptanceDate) {
        const labelZh = '验收';
        const labelEn = 'Accepted';
        milestones.push({
          id: `${p.id}_acceptance`,
          kind: 'acceptance',
          label: isZh ? labelZh : labelEn,
          labelZh,
          labelEn,
          date: p.acceptanceDate,
          status: !snapshotDate || p.acceptanceDate <= snapshotDate ? 'done' : 'planned',
          contractNo: p.contractNo,
        });
      }

      milestones.sort((a, b) => {
        const d = a.date.localeCompare(b.date);
        if (d !== 0) return d;
        return MILESTONE_KIND_ORDER[a.kind] - MILESTONE_KIND_ORDER[b.kind];
      });

      const completedNodeCount = milestones.filter((m) => m.status === 'done').length;
      const plannedNodeCount = milestones.filter((m) => m.status === 'planned').length;
      const riskNodeCount = milestones.filter(
        (m) => m.status === 'risk' || m.status === 'overdue',
      ).length;

      return {
        ...p,
        statusMeta: getProjectStatusMeta(p.feishuStatusKey || p.statusLabelZh),
        milestones,
        completedNodeCount,
        plannedNodeCount,
        riskNodeCount,
      };
    });
}

interface ParsedPersonTokens {
  full: string;
  fullLower: string;
  primary: string;
  secondary: string;
}

function parsePersonTokens(raw: string): ParsedPersonTokens {
  const trimmed = raw.trim();
  const match = trimmed.match(/^(.+?)\s*[（(]([^）)]+)[）)]$/);
  if (!match) {
    const lower = trimmed.toLowerCase();
    return { full: trimmed, fullLower: lower, primary: lower, secondary: lower };
  }
  return {
    full: trimmed,
    fullLower: trimmed.toLowerCase(),
    primary: match[1]!.trim().toLowerCase(),
    secondary: match[2]!.trim().toLowerCase(),
  };
}

function personTokensMatch(a: ParsedPersonTokens, b: ParsedPersonTokens): boolean {
  if (!a.fullLower || !b.fullLower) return false;
  if (a.fullLower === b.fullLower) return true;
  if (a.primary && b.primary && a.primary === b.primary) return true;
  if (a.secondary && b.secondary && a.secondary === b.secondary) return true;
  if (a.fullLower === b.primary || a.fullLower === b.secondary) return true;
  if (b.fullLower === a.primary || b.fullLower === a.secondary) return true;
  return false;
}

function collectCanonicalPeople(ds: BiDataset): ParsedPersonTokens[] {
  const seen: ParsedPersonTokens[] = [];
  const addCandidate = (raw: string | null | undefined) => {
    const trimmed = raw?.trim();
    if (!trimmed) return;
    const tokens = parsePersonTokens(trimmed);
    const existingIdx = seen.findIndex((item) => personTokensMatch(item, tokens));
    if (existingIdx === -1) {
      seen.push(tokens);
    } else if (
      tokens.full.includes('（') &&
      !seen[existingIdx]!.full.includes('（')
    ) {
      seen[existingIdx] = tokens;
    }
  };

  for (const am of ds.accountManagers) addCandidate(am.name);
  for (const p of ds.projects) {
    addCandidate(p.pm);
    addCandidate(p.salesOwner);
  }
  for (const rec of ds.records) {
    addCandidate(rec.owner);
  }

  return seen;
}

function buildAccountManagerRow(am: AccountManagerMetric): AccountManagerEfficiencyRow {
  const bidPipelineTotalCny = r2(am.bidPrepAmountCny + am.bidPendingSignAmountCny);
  const targetCoveragePct =
    am.annualRevenueTargetCny > 0
      ? r2((am.invoicedArCny / am.annualRevenueTargetCny) * 100)
      : null;
  const arPerClientCny = am.clientCount > 0 ? r2(am.invoicedArCny / am.clientCount) : 0;
  const arPerTravelDayCny =
    am.ytdTravelDays > 0 ? r2(am.invoicedArCny / am.ytdTravelDays) : null;
  const activeMonths = am.monthlyTravelDays.filter((d) => d > 0).length || 12;
  const avgMonthlyTravelDays = r2(am.ytdTravelDays / activeMonths);

  let peakTravelMonth = 1;
  let peakTravelDays = -1;
  am.monthlyTravelDays.forEach((d, idx) => {
    if (d > peakTravelDays) {
      peakTravelDays = d;
      peakTravelMonth = idx + 1;
    }
  });

  return {
    ...am,
    bidPipelineTotalCny,
    targetCoveragePct,
    arPerClientCny,
    arPerTravelDayCny,
    avgMonthlyTravelDays,
    peakTravelMonth,
    peakTravelDays: Math.max(0, peakTravelDays),
  };
}

function inferPersonRoles(
  ds: BiDataset,
  tokens: ParsedPersonTokens,
  rdManhourCostCny: number,
  costCenter: string,
): PersonRoleTag[] {
  const isPm = ds.projects.some((p) => personTokensMatch(parsePersonTokens(p.pm), tokens));
  const isAm =
    ds.accountManagers.some((am) =>
      personTokensMatch(parsePersonTokens(am.name), tokens),
    ) ||
    ds.projects.some((p) =>
      personTokensMatch(parsePersonTokens(p.salesOwner), tokens),
    );
  const isRd =
    rdManhourCostCny > 0 ||
    /产研|研发|产品/.test(costCenter);

  if (isPm) return ['delivery_pm'];
  if (isAm) return ['account_manager'];
  if (isRd) return ['rd_staff'];
  return ['staff'];
}

export function getAllPersonKeys(ds: BiDataset = EMPTY_BI_DATASET): string[] {
  return collectCanonicalPeople(ds).map((p) => p.full);
}

export function getPersonDetail(
  personKey: string,
  ds: BiDataset = EMPTY_BI_DATASET,
): PersonDetailSnapshot | null {
  const trimmed = personKey.trim();
  if (!trimmed) return null;

  const queryTokens = parsePersonTokens(trimmed);
  const allPeople = collectCanonicalPeople(ds);
  const matchedCanonical = allPeople.find((p) => personTokensMatch(p, queryTokens));
  if (!matchedCanonical) return null;

  const canonicalKey = matchedCanonical.full;

  const matchedAm =
    ds.accountManagers.find((am) =>
      personTokensMatch(parsePersonTokens(am.name), matchedCanonical),
    ) ?? null;

  const recordMatchesPerson = (rec: CashflowRecord): boolean => {
    if (rec.owner && personTokensMatch(parsePersonTokens(rec.owner), matchedCanonical)) {
      return true;
    }
    if (
      rec.categoryKey === 'employee_reimb' &&
      rec.counterparty &&
      rec.counterparty !== '员工国内报销' &&
      personTokensMatch(parsePersonTokens(rec.counterparty), matchedCanonical)
    ) {
      return true;
    }
    return false;
  };

  const allPersonRecords = ds.records
    .filter((rec) => rec.direction === 'outflow' && recordMatchesPerson(rec))
    .sort((a, b) => b.date.localeCompare(a.date));

  const operatingRecords = allPersonRecords.filter((rec) => !rec.isPeriodExpense);

  let laborCostCny = 0;
  let rdManhourCostCny = 0;
  let travelCostCny = 0;
  let reimbCostCny = 0;

  const deptFreq = new Map<DepartmentKey, number>();
  const l2DeptFreq = new Map<string, { id: string | null; name: string; count: number }>();
  const costCenterFreq = new Map<string, number>();
  let resolvedUserId: string | null = matchedAm?.id ?? null;
  const availableMonths = getAvailableMonths(ds);
  const monthMap = new Map<
    string,
    { labor: number; rdManhour: number; travel: number; reimb: number; total: number }
  >();
  for (const ym of availableMonths) {
    monthMap.set(ym, { labor: 0, rdManhour: 0, travel: 0, reimb: 0, total: 0 });
  }

  const projectCostMap = new Map<string, number>();

  for (const rec of allPersonRecords) {
    if (!resolvedUserId && rec.userId) {
      resolvedUserId = rec.userId;
    }
    if (rec.departmentKey !== 'rd_period_pool') {
      deptFreq.set(rec.departmentKey, (deptFreq.get(rec.departmentKey) ?? 0) + 1);
    }
    const l2Name = (rec.ownerL2DeptName || rec.l2DeptName || '').trim();
    if (l2Name) {
      const prev = l2DeptFreq.get(l2Name);
      if (prev) prev.count += 1;
      else l2DeptFreq.set(l2Name, { id: rec.ownerL2DeptId ?? rec.l2DeptId ?? null, name: l2Name, count: 1 });
    }
    if (rec.costCenter) {
      costCenterFreq.set(rec.costCenter, (costCenterFreq.get(rec.costCenter) ?? 0) + 1);
    }
  }

  for (const rec of operatingRecords) {
    const amt = rec.amountCny;
    const bucket = toPeopleCostBucket(rec.categoryKey);
    const mSlot = rec.month
      ? monthMap.get(rec.month) ?? { labor: 0, rdManhour: 0, travel: 0, reimb: 0, total: 0 }
      : undefined;

    if (bucket === 'labor') {
      laborCostCny = r2(laborCostCny + amt);
      if (mSlot) mSlot.labor = r2(mSlot.labor + amt);
    } else if (bucket === 'rd_manhour') {
      rdManhourCostCny = r2(rdManhourCostCny + amt);
      if (mSlot) mSlot.rdManhour = r2(mSlot.rdManhour + amt);
    } else if (bucket === 'direct_pay') {
      travelCostCny = r2(travelCostCny + amt);
      if (mSlot) mSlot.travel = r2(mSlot.travel + amt);
    } else if (bucket === 'employee_reimb') {
      reimbCostCny = r2(reimbCostCny + amt);
      if (mSlot) mSlot.reimb = r2(mSlot.reimb + amt);
    }

    if (mSlot && bucket && rec.month) {
      mSlot.total = r2(mSlot.labor + mSlot.rdManhour + mSlot.travel + mSlot.reimb);
      monthMap.set(rec.month, mSlot);
    }

    if (rec.contractNo) {
      projectCostMap.set(
        rec.contractNo,
        r2((projectCostMap.get(rec.contractNo) ?? 0) + amt),
      );
    }
  }

  const totalCostCny = r2(laborCostCny + rdManhourCostCny + travelCostCny + reimbCostCny);

  const managedProjects = ds.projects.filter(
    (p) =>
      personTokensMatch(parsePersonTokens(p.pm), matchedCanonical) ||
      personTokensMatch(parsePersonTokens(p.salesOwner), matchedCanonical),
  );

  const projectMap = new Map<
    string,
    { project: ProjectItem; roleInProject: 'pm' | 'sales' | 'contributor' }
  >();
  for (const p of managedProjects) {
    const roleInProject: 'pm' | 'sales' = personTokensMatch(
      parsePersonTokens(p.pm),
      matchedCanonical,
    )
      ? 'pm'
      : 'sales';
    projectMap.set(p.contractNo, { project: p, roleInProject });
  }
  for (const contractNo of projectCostMap.keys()) {
    if (projectMap.has(contractNo)) continue;
    const found = ds.projects.find((p) => p.contractNo === contractNo);
    if (found) {
      projectMap.set(contractNo, { project: found, roleInProject: 'contributor' });
    }
  }

  const allocatedProjects: PersonAllocatedProject[] = Array.from(projectMap.values())
    .map(({ project: p, roleInProject }) => {
      const statusMeta = getProjectStatusMeta(p.feishuStatusKey || p.statusLabelZh);
      return {
        contractNo: p.contractNo,
        name: p.name,
        statusKey: p.statusKey,
        feishuStatusKey: statusMeta.key,
        statusLabelZh: statusMeta.labelZh,
        statusLabelEn: statusMeta.labelEn,
        departmentKey: p.departmentKey,
        contractAmountCny: p.contractAmountCny,
        actualCollectionCny: p.actualCollectionCny,
        personCostCny: projectCostMap.get(p.contractNo) ?? 0,
        roleInProject,
      };
    })
    .sort((a, b) => b.personCostCny - a.personCostCny || b.contractAmountCny - a.contractAmountCny);

  const fallbackDept = ds.departments[0]?.departmentKey ?? 'unknown';
  let departmentKey: DepartmentKey = matchedAm?.departmentKey ?? fallbackDept;
  if (!matchedAm) {
    if (managedProjects.length > 0) {
      departmentKey = managedProjects[0]!.departmentKey;
    } else if (deptFreq.size > 0) {
      let bestDept: DepartmentKey = fallbackDept;
      let bestCount = -1;
      for (const [dKey, count] of deptFreq.entries()) {
        if (count > bestCount) {
          bestCount = count;
          bestDept = dKey;
        }
      }
      departmentKey = bestDept;
    }
  }

  let costCenter =
    ds.departments.find((d) => d.departmentKey === departmentKey)?.nameZh ??
    departmentKey;
  if (costCenterFreq.size > 0) {
    let bestCount = -1;
    for (const [cc, count] of costCenterFreq.entries()) {
      if (count > bestCount) {
        bestCount = count;
        costCenter = cc;
      }
    }
  }

  const roles = inferPersonRoles(ds, matchedCanonical, rdManhourCostCny, costCenter);

  const managedContractCny = r2(
    managedProjects.reduce((s, p) => s + p.contractAmountCny, 0),
  );
  const managedCollectedCny = r2(
    managedProjects.reduce((s, p) => s + p.actualCollectionCny, 0),
  );
  const collectionRatePct =
    managedContractCny > 0 ? r2((managedCollectedCny / managedContractCny) * 100) : 0;
  const riskProjectCount = managedProjects.filter(
    (p) =>
      p.advanceGapCny > 0 ||
      p.statusKey === 'on_hold' ||
      p.statusKey === 'terminated' ||
      (p.budgetBurnPct !== null && p.budgetBurnPct > 100),
  ).length;
  const burnValues = managedProjects
    .map((p) => p.budgetBurnPct)
    .filter((v): v is number => v !== null);
  const avgBudgetBurnPct =
    burnValues.length > 0
      ? r2(burnValues.reduce((s, v) => s + v, 0) / burnValues.length)
      : null;

  const activeProjectCount = allocatedProjects.filter(
    (p) => p.statusKey === 'in_progress' || p.statusKey === 'ongoing_service',
  ).length;

  const orderedMonths = Array.from(monthMap.keys()).sort((a, b) => a.localeCompare(b));
  const monthlyCostSeries: PersonMonthlyCostPoint[] = orderedMonths.map((ym) => {
    const slot = monthMap.get(ym)!;
    return {
      month: ym,
      labelZh: formatMonthShortZh(ym),
      labelEn: formatMonthShortEn(ym),
      labor: slot.labor,
      rdManhour: slot.rdManhour,
      travel: slot.travel,
      reimb: slot.reimb,
      total: slot.total,
    };
  });

  const recentRecords: PersonLedgerRow[] = allPersonRecords
    .filter((rec): rec is CashflowRecord & { departmentKey: DepartmentKey } => rec.departmentKey !== 'rd_period_pool')
    .slice(0, 30)
    .map((rec) => ({
      id: rec.id,
      date: rec.date,
      month: rec.month,
      departmentKey: rec.departmentKey,
      categoryKey: rec.categoryKey,
      subCategory: rec.subCategory,
      contractNo: rec.contractNo,
      projectName: rec.projectName,
      counterparty: rec.counterparty,
      amountCny: rec.amountCny,
      isPeriodExpense: rec.isPeriodExpense,
      statusKey: rec.statusKey,
      notes: rec.notes ?? '',
    }));

  let l2DeptId: string | null = matchedAm?.l2DeptId ?? null;
  let l2DeptName: string | null = matchedAm?.l2DeptName ?? null;
  if (!l2DeptName && l2DeptFreq.size > 0) {
    let bestL2Count = -1;
    for (const entry of l2DeptFreq.values()) {
      if (entry.count > bestL2Count) {
        bestL2Count = entry.count;
        l2DeptId = entry.id;
        l2DeptName = entry.name;
      }
    }
  }
  if (!resolvedUserId && managedProjects.length > 0) {
    for (const p of managedProjects) {
      if (personTokensMatch(parsePersonTokens(p.pm), matchedCanonical) && p.pmUserId) {
        resolvedUserId = p.pmUserId;
        break;
      }
      if (personTokensMatch(parsePersonTokens(p.salesOwner), matchedCanonical) && p.salesOwnerUserId) {
        resolvedUserId = p.salesOwnerUserId;
        break;
      }
    }
  }

  const peerCostMap = new Map<
    string,
    {
      tokens: ParsedPersonTokens;
      userId: string | null;
      l2DeptName: string | null;
      total: number;
      rdManhour: number;
      costCenter: string;
    }
  >();
  const ensurePeer = (tokens: ParsedPersonTokens, dept: DepartmentKey, userId?: string | null, peerL2?: string | null) => {
    if (dept !== departmentKey || personTokensMatch(tokens, matchedCanonical)) return;
    const existing = Array.from(peerCostMap.values()).find((entry) =>
      personTokensMatch(entry.tokens, tokens),
    );
    if (!existing) {
      peerCostMap.set(tokens.full, {
        tokens,
        userId: userId ?? null,
        l2DeptName: peerL2 ?? null,
        total: 0,
        rdManhour: 0,
        costCenter: '',
      });
    } else {
      if (!existing.userId && userId) existing.userId = userId;
      if (!existing.l2DeptName && peerL2) existing.l2DeptName = peerL2;
    }
  };
  for (const am of ds.accountManagers) {
    ensurePeer(parsePersonTokens(am.name), am.departmentKey, am.id, am.l2DeptName ?? null);
  }
  for (const p of ds.projects) {
    ensurePeer(parsePersonTokens(p.pm), p.departmentKey, p.pmUserId ?? null, null);
  }
  for (const rec of ds.records) {
    if (rec.direction !== 'outflow' || rec.isPeriodExpense || !rec.owner) continue;
    const bucket = toPeopleCostBucket(rec.categoryKey);
    if (!bucket) continue;
    if (rec.departmentKey !== departmentKey) continue;
    const tokens = parsePersonTokens(rec.owner);
    if (personTokensMatch(tokens, matchedCanonical)) continue;
    let target = Array.from(peerCostMap.values()).find((entry) =>
      personTokensMatch(entry.tokens, tokens),
    );
    if (!target) {
      target = {
        tokens,
        userId: rec.userId ?? null,
        l2DeptName: rec.ownerL2DeptName ?? rec.l2DeptName ?? null,
        total: 0,
        rdManhour: 0,
        costCenter: '',
      };
      peerCostMap.set(tokens.full, target);
    }
    if (!target.userId && rec.userId) target.userId = rec.userId;
    if (!target.l2DeptName && (rec.ownerL2DeptName || rec.l2DeptName)) {
      target.l2DeptName = rec.ownerL2DeptName ?? rec.l2DeptName ?? null;
    }
    if (!target.costCenter && rec.rawDept) {
      target.costCenter = rec.rawDept;
    }
    if (bucket === 'rd_manhour') {
      target.rdManhour = r2(target.rdManhour + rec.amountCny);
    }
    target.total = r2(target.total + rec.amountCny);
  }

  const peerPeople: PersonPeerSummary[] = Array.from(peerCostMap.values())
    .map((entry) => ({
      key: entry.tokens.full,
      displayName: entry.tokens.full,
      userId: entry.userId,
      l2DeptName: entry.l2DeptName,
      totalCostCny: entry.total,
      roles: inferPersonRoles(
        ds,
        entry.tokens,
        entry.rdManhour,
        entry.costCenter || (departmentKey === 'product_rd' ? '产品研发部' : ''),
      ),
    }))
    .sort((a, b) => b.totalCostCny - a.totalCostCny || a.displayName.localeCompare(b.displayName))
    .slice(0, 10);

  return {
    key: canonicalKey,
    displayName: canonicalKey,
    userId: resolvedUserId,
    departmentKey,
    l2DeptId,
    l2DeptName,
    costCenter,
    roles,
    activeProjectCount,
    totalCostCny,
    laborCostCny,
    rdManhourCostCny,
    travelCostCny,
    reimbCostCny,
    managedContractCny,
    managedCollectedCny,
    collectionRatePct,
    riskProjectCount,
    avgBudgetBurnPct,
    accountManagerMetrics: matchedAm ? buildAccountManagerRow(matchedAm) : null,
    monthlyCostSeries,
    allocatedProjects,
    recentRecords,
    peerPeople,
  };
}

export function getProjectRegion(
  project: Pick<ProjectItem, 'name' | 'client' | 'departmentKey'> & {
    region?: string | null;
    regionKey?: string | null;
    city?: string | null;
  },
): ProjectRegionMeta {
  const rawRegion = project.regionKey ?? project.region ?? null;
  const cityOnlyIdx = resolveExplicitCityOnlyIndex(project.city);
  const cityIdx = resolveExplicitCityIndex(project.city, rawRegion);
  if (cityIdx === null) {
    return {
      regionKey: 'unassigned',
      regionZh: '未标注',
      regionEn: 'Unassigned',
      cityZh: '未标注',
      cityEn: 'Unassigned',
      lat: 0,
      lon: 0,
    };
  }
  const cityDef = NOVAPULSE_CITIES[cityIdx]!;
  const explicitRegionIdx = resolveExplicitRegionIndex(rawRegion);
  const regionDef =
    (explicitRegionIdx !== null ? NOVAPULSE_REGIONS[explicitRegionIdx] : undefined) ??
    NOVAPULSE_REGIONS.find((r) => r.key === cityDef.regionKey)!;
  if (cityOnlyIdx === null) {
    return {
      regionKey: regionDef.key,
      regionZh: regionDef.labelZh,
      regionEn: regionDef.labelEn,
      cityZh: '未标注',
      cityEn: 'Unassigned',
      lat: cityDef.lat,
      lon: cityDef.lon,
    };
  }
  return {
    regionKey: regionDef.key,
    regionZh: `${regionDef.labelZh} · ${cityDef.labelZh}`,
    regionEn: `${regionDef.labelEn} · ${cityDef.labelEn}`,
    cityZh: cityDef.labelZh,
    cityEn: cityDef.labelEn,
    lat: cityDef.lat,
    lon: cityDef.lon,
  };
}

export function makeSubOrgDepartmentKey(
  subSegments: readonly string[],
  parentL1Key?: string | null,
): string {
  const segs = subSegments.map((s) => s.trim()).filter(Boolean);
  if (segs.length === 0) return parentL1Key?.trim() || '';
  const level = segs.length + 1;
  const parent = parentL1Key?.trim();
  if (
    parent &&
    parent !== 'all' &&
    parent !== 'unassigned' &&
    parent !== 'unknown'
  ) {
    return `l${level}:${parent}:${segs.join(':')}`;
  }
  return `l${level}:${segs.join(':')}`;
}

export function makeL2DepartmentKey(
  nameOrId: string,
  parentL1Key?: string | null,
): string {
  return makeSubOrgDepartmentKey([nameOrId], parentL1Key);
}

const SUB_ORG_PLACEHOLDERS = new Set([
  '—',
  '未标注',
  '未分配',
  'unassigned',
  'none',
]);

function extractNormalizedSubOrgSegments(params: {
  readonly departmentKey?: string | null;
  readonly l1NameZh?: string | null;
  readonly l1NameEn?: string | null;
  readonly orgPath?: string | null;
  readonly l2DeptName?: string | null;
  readonly l3DeptName?: string | null;
  readonly salesSubDept?: string | null;
}): string[] {
  const l1Key = params.departmentKey?.trim() ?? '';
  const l1ZhLower = (params.l1NameZh ?? '').trim().toLowerCase();
  const l1EnLower = (params.l1NameEn ?? '').trim().toLowerCase();
  const l1KeyLower = l1Key.toLowerCase();

  const isPlaceholderOrL1 = (seg: string): boolean => {
    const trimmed = seg.trim();
    if (!trimmed) return true;
    const lower = trimmed.toLowerCase();
    if (SUB_ORG_PLACEHOLDERS.has(lower)) return true;
    if (l1Key && (lower === l1KeyLower || isSameDepartmentAsL1(trimmed, l1Key))) return true;
    if (l1ZhLower && lower === l1ZhLower) return true;
    if (l1EnLower && lower === l1EnLower) return true;
    return false;
  };

  const cleanSegs = (rawSegs: readonly string[]): string[] => {
    const out: string[] = [];
    for (const raw of rawSegs) {
      const trimmed = raw.trim();
      if (!trimmed || SUB_ORG_PLACEHOLDERS.has(trimmed.toLowerCase())) continue;
      if (out.length === 0 && isPlaceholderOrL1(trimmed)) continue;
      if (out.length > 0 && out[out.length - 1]!.toLowerCase() === trimmed.toLowerCase()) continue;
      out.push(trimmed);
    }
    return out;
  };

  const rawOrgPath = (params.orgPath ?? '').trim();
  if (rawOrgPath.includes('/')) {
    const parts = rawOrgPath
      .split('/')
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length >= 2) {
      return cleanSegs(parts.slice(1));
    }
    return [];
  }

  const explicit = cleanSegs([params.l2DeptName ?? '', params.l3DeptName ?? '']);
  if (explicit.length > 0) {
    return explicit;
  }

  const rawSalesSub = (params.salesSubDept ?? '').trim();
  if (!rawSalesSub || isPlaceholderOrL1(rawSalesSub)) {
    return [];
  }
  const splitSales = rawSalesSub.includes('::')
    ? rawSalesSub.split('::')
    : rawSalesSub.includes('/')
      ? rawSalesSub.split('/')
      : [rawSalesSub];
  return cleanSegs(splitSales);
}

function subOrgSegmentsMatchPrefix(
  entitySegs: readonly string[],
  targetSegs: readonly string[],
): boolean {
  if (targetSegs.length === 0 || entitySegs.length < targetSegs.length) {
    return false;
  }
  for (let i = 0; i < targetSegs.length; i += 1) {
    if (entitySegs[i]!.trim().toLowerCase() !== targetSegs[i]!.trim().toLowerCase()) {
      return false;
    }
  }
  return true;
}

const LEVEL_DEPT_KEY_RE = /^l([2-9]|\d{2,}):(.+)$/i;

function createEmptyCategoryRecord(): Record<SpendCategoryKey, number> {
  const out = {} as Record<SpendCategoryKey, number>;
  for (const k of [
    ...SPEND_CATEGORY_ORDER,
    'actual_collection',
    'planned_collection',
  ] as SpendCategoryKey[]) {
    out[k] = 0;
  }
  return out;
}

interface ResolvedL1DeptInfo {
  key: DepartmentKey;
  nameZh: string;
  nameEn: string;
  parentOrgZh: string;
  parentOrgEn: string;
  costCenterCode: string;
  dataOrigin: DataOrigin;
  summary: DepartmentSummary | null;
  canonicalId?: string;
}

function resolveL1DepartmentInfo(
  query: string,
  ds: BiDataset,
): ResolvedL1DeptInfo | null {
  const trimmed = query.trim();
  if (!trimmed) return null;
  const lower = trimmed.toLowerCase();
  const defaultOrigin: DataOrigin = ds.meta.isDemoData ? 'simulated' : 'real';

  const taxL1List = (ds.meta.taxonomy?.departments ?? []).filter(
    (d) =>
      !(typeof d.level === 'number' && d.level >= 2) &&
      d.kind !== 'l2_department' &&
      d.kind !== 'l3_department' &&
      d.kind !== 'rd_source_org' &&
      d.kind !== 'period_expense_pool',
  );

  const matchTax = (
    predicate: (d: (typeof taxL1List)[number]) => boolean,
  ) => taxL1List.find(predicate) ?? null;

  const findTaxForKey = (k: string) =>
    matchTax(
      (d) =>
        d.key === k ||
        d.canonicalId === k ||
        d.code === k ||
        d.key.toLowerCase() === k.toLowerCase(),
    );

  let summary =
    ds.departments.find(
      (d) =>
        d.departmentKey === trimmed ||
        d.nameZh === trimmed ||
        d.nameEn === trimmed,
    ) ??
    ds.departments.find(
      (d) =>
        d.departmentKey.toLowerCase() === lower ||
        d.nameZh.toLowerCase() === lower ||
        d.nameEn.toLowerCase() === lower,
    ) ??
    null;

  if (summary) {
    const tax = findTaxForKey(summary.departmentKey);
    return {
      key: summary.departmentKey,
      nameZh: summary.nameZh,
      nameEn: summary.nameEn,
      parentOrgZh: summary.parentOrgZh || tax?.parentOrgZh || '',
      parentOrgEn: summary.parentOrgEn || tax?.parentOrgEn || '',
      costCenterCode: tax?.code || tax?.canonicalId || summary.departmentKey,
      dataOrigin: summary.dataOrigin,
      summary,
      canonicalId: tax?.canonicalId,
    };
  }

  const taxMatch =
    matchTax((d) => {
      const tokens = [
        d.key,
        d.code,
        d.canonicalId,
        d.labelZh,
        d.labelEn,
        d.canonicalLabelZh,
        ...(d.aliases ?? []),
      ];
      return tokens.some((tok) => tok?.trim() === trimmed);
    }) ??
    matchTax((d) => {
      const tokens = [
        d.key,
        d.code,
        d.canonicalId,
        d.labelZh,
        d.labelEn,
        d.canonicalLabelZh,
        ...(d.aliases ?? []),
      ];
      return tokens.some((tok) => tok?.trim().toLowerCase() === lower);
    });

  if (!taxMatch) return null;

  summary =
    ds.departments.find(
      (d) =>
        d.departmentKey === taxMatch.key ||
        (taxMatch.canonicalId && d.departmentKey === taxMatch.canonicalId),
    ) ?? null;

  return {
    key: summary?.departmentKey ?? taxMatch.key,
    nameZh: summary?.nameZh || taxMatch.labelZh || taxMatch.canonicalLabelZh || taxMatch.key,
    nameEn: summary?.nameEn || taxMatch.labelEn || taxMatch.labelZh || taxMatch.key,
    parentOrgZh: summary?.parentOrgZh || taxMatch.parentOrgZh || '',
    parentOrgEn: summary?.parentOrgEn || taxMatch.parentOrgEn || '',
    costCenterCode: taxMatch.code || taxMatch.canonicalId || taxMatch.key,
    dataOrigin: summary?.dataOrigin ?? defaultOrigin,
    summary,
    canonicalId: taxMatch.canonicalId,
  };
}

interface L2DeptCandidate {
  id: string;
  nameZh: string;
  nameEn: string;
  level: number;
  subPathSegments: string[];
  parentDeptKey: DepartmentKey | null;
  parentOrgZh: string;
  parentOrgEn: string;
  costCenterCode: string;
  aliases: string[];
  fallbackCount: number;
}

function collectL2Candidates(ds: BiDataset): L2DeptCandidate[] {
  const byPathKey = new Map<string, L2DeptCandidate>();

  const resolveParentKey = (raw: string | null | undefined): DepartmentKey | null => {
    if (!raw?.trim()) return null;
    const info = resolveL1DepartmentInfo(raw, ds);
    return info ? info.key : null;
  };

  const upsertCandidate = (
    subPathSegments: readonly string[],
    parentDeptKey: DepartmentKey | null,
    patch: Partial<L2DeptCandidate> & { id: string },
  ) => {
    const cleanedSegs = subPathSegments.map((s) => s.trim()).filter(Boolean);
    if (cleanedSegs.length === 0) return;
    if (
      parentDeptKey &&
      cleanedSegs.length === 1 &&
      isSameDepartmentAsL1(cleanedSegs[0]!, parentDeptKey)
    ) {
      return;
    }
    const name = cleanedSegs[cleanedSegs.length - 1]!;
    const level = cleanedSegs.length + 1;
    const mapKey = `${parentDeptKey ?? ''}::${cleanedSegs.join('::')}`;
    const existing = byPathKey.get(mapKey);
    if (existing) {
      if (patch.id && patch.id !== name) existing.id = patch.id;
      if (patch.nameEn && patch.nameEn !== name) existing.nameEn = patch.nameEn;
      if (patch.parentOrgZh) existing.parentOrgZh = patch.parentOrgZh;
      if (patch.parentOrgEn) existing.parentOrgEn = patch.parentOrgEn;
      if (patch.costCenterCode && patch.costCenterCode !== name) {
        existing.costCenterCode = patch.costCenterCode;
      }
      if (patch.aliases && patch.aliases.length > 0) {
        existing.aliases = Array.from(new Set([...existing.aliases, ...patch.aliases]));
      }
      if (existing.fallbackCount === 0 && patch.fallbackCount) {
        existing.fallbackCount = patch.fallbackCount;
      }
      return;
    }
    byPathKey.set(mapKey, {
      id: patch.id || name,
      nameZh: name,
      nameEn: patch.nameEn || name,
      level,
      subPathSegments: cleanedSegs,
      parentDeptKey,
      parentOrgZh: patch.parentOrgZh ?? '',
      parentOrgEn: patch.parentOrgEn ?? '',
      costCenterCode: patch.costCenterCode || patch.id || name,
      aliases: patch.aliases ?? [patch.id, name].filter(Boolean),
      fallbackCount: patch.fallbackCount ?? 0,
    });
  };

  const registerObservedSubPath = (
    parentDeptKey: DepartmentKey | null,
    subSegs: readonly string[],
    leafId?: string | null,
    count = 0,
  ) => {
    if (subSegs.length === 0) return;
    for (let depthIdx = 0; depthIdx < subSegs.length; depthIdx += 1) {
      const prefixSegs = subSegs.slice(0, depthIdx + 1);
      const isLeaf = depthIdx === subSegs.length - 1;
      const segName = prefixSegs[prefixSegs.length - 1]!;
      const resolvedId = (isLeaf && leafId?.trim()) || segName;
      upsertCandidate(prefixSegs, parentDeptKey, {
        id: resolvedId,
        aliases: [
          resolvedId,
          segName,
          makeSubOrgDepartmentKey(prefixSegs, parentDeptKey),
          ...(parentDeptKey ? [`${parentDeptKey}::${prefixSegs.join('::')}`] : []),
        ].filter(Boolean),
        fallbackCount: count,
      });
    }
  };

  for (const dept of ds.departments) {
    for (const item of getAvailableL2Departments(ds, dept.departmentKey)) {
      const name = item.name.trim();
      if (!name || isSameDepartmentAsL1(name, dept.departmentKey)) continue;
      upsertCandidate([name], dept.departmentKey, {
        id: item.id || name,
        aliases: [item.id, name].filter(Boolean),
        fallbackCount: item.count,
      });
    }
  }

  for (const item of getAvailableL2Departments(ds)) {
    const name = item.name.trim();
    if (!name) continue;
    const parentDeptKey =
      item.departmentKey && item.departmentKey !== 'all'
        ? resolveParentKey(item.departmentKey) ?? item.departmentKey
        : null;
    if (parentDeptKey && isSameDepartmentAsL1(name, parentDeptKey)) continue;
    const alreadyExists = parentDeptKey
      ? byPathKey.has(`${parentDeptKey}::${name}`)
      : Array.from(byPathKey.values()).some((c) => c.level === 2 && c.nameZh === name);
    if (!alreadyExists) {
      upsertCandidate([name], parentDeptKey, {
        id: item.id || name,
        aliases: [item.id, name].filter(Boolean),
        fallbackCount: item.count,
      });
    }
  }

  const deptMetaByKey = new Map(ds.departments.map((d) => [d.departmentKey, d]));

  for (const rec of ds.records) {
    if (rec.departmentKey === 'rd_period_pool') continue;
    const dMeta = deptMetaByKey.get(rec.departmentKey);
    const segs = extractNormalizedSubOrgSegments({
      departmentKey: rec.departmentKey,
      l1NameZh: dMeta?.nameZh ?? rec.l1DeptName,
      l1NameEn: dMeta?.nameEn,
      orgPath: rec.orgPath,
      l2DeptName: rec.ownerL2DeptName || rec.l2DeptName,
      l3DeptName: rec.l3DeptName,
    });
    if (segs.length > 0) {
      registerObservedSubPath(
        rec.departmentKey,
        segs,
        segs.length >= 2 ? (rec.l3DeptId ?? rec.orgUnitId) : (rec.ownerL2DeptId ?? rec.l2DeptId),
        1,
      );
    }
  }

  for (const row of ds.dailyCashflowSummary ?? []) {
    if (row.departmentKey === 'rd_period_pool') continue;
    const dMeta = deptMetaByKey.get(row.departmentKey);
    const segs = extractNormalizedSubOrgSegments({
      departmentKey: row.departmentKey,
      l1NameZh: dMeta?.nameZh ?? row.l1DeptName,
      l1NameEn: dMeta?.nameEn,
      orgPath: row.orgPath,
      l2DeptName: row.l2DeptName,
      l3DeptName: row.l3DeptName,
    });
    if (segs.length > 0) {
      registerObservedSubPath(
        row.departmentKey,
        segs,
        segs.length >= 2 ? (row.l3DeptId ?? row.orgUnitId) : row.l2DeptId,
        row.recordCount,
      );
    }
  }

  for (const proj of ds.projects) {
    const dMeta = deptMetaByKey.get(proj.departmentKey);
    const segs = extractNormalizedSubOrgSegments({
      departmentKey: proj.departmentKey,
      l1NameZh: dMeta?.nameZh ?? proj.l1DeptName ?? proj.departmentName,
      l1NameEn: dMeta?.nameEn,
      orgPath: proj.orgPath,
      l2DeptName: proj.l2DeptName,
      l3DeptName: proj.l3DeptName,
      salesSubDept: proj.salesSubDept,
    });
    if (segs.length > 0) {
      registerObservedSubPath(
        proj.departmentKey,
        segs,
        segs.length >= 2 ? (proj.l3DeptId ?? proj.orgUnitId) : proj.l2DeptId,
        1,
      );
    }
  }

  for (const am of ds.accountManagers) {
    const dMeta = deptMetaByKey.get(am.departmentKey);
    const segs = extractNormalizedSubOrgSegments({
      departmentKey: am.departmentKey,
      l1NameZh: dMeta?.nameZh ?? am.l1DeptName ?? am.departmentName,
      l1NameEn: dMeta?.nameEn,
      orgPath: am.orgPath,
      l2DeptName: am.l2DeptName,
      l3DeptName: am.l3DeptName,
      salesSubDept: am.subDepartment,
    });
    if (segs.length > 0) {
      registerObservedSubPath(
        am.departmentKey,
        segs,
        segs.length >= 2 ? (am.l3DeptId ?? am.orgUnitId) : am.l2DeptId,
        0,
      );
    }
  }

  const taxDepts = ds.meta.taxonomy?.departments ?? [];
  const taxDeptByKey = new Map<string, (typeof taxDepts)[number]>();
  for (const t of taxDepts) {
    if (t.key) taxDeptByKey.set(t.key, t);
    if (t.canonicalId) taxDeptByKey.set(t.canonicalId, t);
  }
  const resolveTaxSubPath = (
    tax: (typeof taxDepts)[number],
  ): { rootL1Key: DepartmentKey | null; subSegs: string[] } => {
    const chain: string[] = [];
    const visited = new Set<string>();
    let cur: (typeof taxDepts)[number] | undefined = tax;
    let rootL1Key: DepartmentKey | null = null;
    while (cur && !visited.has(cur.key)) {
      visited.add(cur.key);
      const isL1 =
        !(typeof cur.level === 'number' && cur.level >= 2) &&
        cur.kind !== 'l2_department' &&
        cur.kind !== 'l3_department';
      if (isL1) {
        rootL1Key = resolveParentKey(cur.key) ?? cur.key;
        break;
      }
      const label = (cur.labelZh || cur.canonicalLabelZh || cur.key || '').trim();
      if (label) chain.unshift(label);
      const nextParentRaw =
        cur.parentDeptKey ?? cur.parentDeptId ?? cur.l1DeptId ?? cur.l1DeptName ?? '';
      if (!nextParentRaw) break;
      const directL1 = resolveParentKey(nextParentRaw);
      const parentTax = taxDeptByKey.get(nextParentRaw);
      if (
        parentTax &&
        ((typeof parentTax.level === 'number' && parentTax.level >= 2) ||
          parentTax.kind === 'l2_department' ||
          parentTax.kind === 'l3_department')
      ) {
        cur = parentTax;
        continue;
      }
      if (directL1) {
        rootL1Key = directL1;
        break;
      }
      cur = parentTax;
    }
    if (!rootL1Key) {
      rootL1Key =
        resolveParentKey(tax.l1DeptId) ??
        resolveParentKey(tax.l1DeptName) ??
        resolveParentKey(tax.parentDeptKey) ??
        resolveParentKey(tax.parentDeptId);
    }
    return { rootL1Key, subSegs: chain };
  };

  for (const tax of taxDepts) {
    const isSubDept =
      (typeof tax.level === 'number' && tax.level >= 2) ||
      tax.kind === 'l2_department' ||
      tax.kind === 'l3_department';
    if (!isSubDept) continue;
    const { rootL1Key: parentDeptKey, subSegs } = resolveTaxSubPath(tax);
    if (subSegs.length === 0) continue;
    const name = subSegs[subSegs.length - 1]!;
    if (parentDeptKey && subSegs.length === 1 && isSameDepartmentAsL1(name, parentDeptKey)) continue;
    const aliases = [
      tax.key,
      tax.code,
      tax.canonicalId,
      tax.labelZh,
      tax.labelEn,
      tax.canonicalLabelZh,
      ...(tax.aliases ?? []),
    ]
      .map((s) => s?.trim() ?? '')
      .filter(Boolean);
    upsertCandidate(subSegs, parentDeptKey, {
      id: tax.canonicalId || tax.code || tax.key || name,
      nameEn: tax.labelEn || name,
      parentOrgZh: tax.parentOrgZh ?? '',
      parentOrgEn: tax.parentOrgEn ?? '',
      costCenterCode: tax.code || tax.canonicalId || tax.key || name,
      aliases,
      fallbackCount: tax.recordCount ?? 0,
    });
  }

  for (const item of ds.meta.taxonomy?.enums?.l2Departments ?? []) {
    const name = item.labelZh?.trim();
    if (!name) continue;
    const meta = (item.metadata ?? {}) as Record<string, unknown>;
    const rawL1 =
      (typeof meta.l1Key === 'string' && meta.l1Key) ||
      (typeof meta.parentDeptKey === 'string' && meta.parentDeptKey) ||
      '';
    const parentDeptKey = resolveParentKey(rawL1) ?? (rawL1 || null);
    if (parentDeptKey && isSameDepartmentAsL1(name, parentDeptKey)) continue;
    const aliases = [item.code, item.key, item.labelZh, item.labelEn]
      .map((s) => s?.trim() ?? '')
      .filter(Boolean);
    upsertCandidate([name], parentDeptKey, {
      id: item.code || item.key || name,
      nameEn: item.labelEn || name,
      costCenterCode: item.code || item.key || name,
      aliases,
      fallbackCount: item.count ?? 0,
    });
  }

  return Array.from(byPathKey.values());
}

function recordMatchesSubOrg(
  rec: CashflowRecord,
  candidate: Pick<L2DeptCandidate, 'subPathSegments' | 'nameZh' | 'id' | 'parentDeptKey'>,
): boolean {
  if (
    candidate.parentDeptKey &&
    candidate.parentDeptKey !== 'all' &&
    candidate.parentDeptKey !== 'unknown' &&
    rec.departmentKey !== candidate.parentDeptKey
  ) {
    return false;
  }
  const recSegs = extractNormalizedSubOrgSegments({
    departmentKey: rec.departmentKey,
    l1NameZh: rec.l1DeptName,
    orgPath: rec.orgPath,
    l2DeptName: rec.ownerL2DeptName || rec.l2DeptName,
    l3DeptName: rec.l3DeptName,
  });
  if (subOrgSegmentsMatchPrefix(recSegs, candidate.subPathSegments)) {
    return true;
  }
  if (candidate.subPathSegments.length === 1) {
    const rName = (rec.ownerL2DeptName || rec.l2DeptName || '').trim();
    const rId = (rec.ownerL2DeptId || rec.l2DeptId || '').trim();
    return (
      (Boolean(candidate.nameZh) && rName === candidate.nameZh) ||
      (Boolean(candidate.id) && rId === candidate.id)
    );
  }
  return false;
}

function projectMatchesSubOrg(
  proj: ProjectItem,
  candidate: Pick<L2DeptCandidate, 'subPathSegments' | 'nameZh' | 'parentDeptKey'>,
): boolean {
  if (
    candidate.parentDeptKey &&
    candidate.parentDeptKey !== 'all' &&
    candidate.parentDeptKey !== 'unknown' &&
    proj.departmentKey !== candidate.parentDeptKey
  ) {
    return false;
  }
  const projSegs = extractNormalizedSubOrgSegments({
    departmentKey: proj.departmentKey,
    l1NameZh: proj.l1DeptName ?? proj.departmentName,
    orgPath: proj.orgPath,
    l2DeptName: proj.l2DeptName,
    l3DeptName: proj.l3DeptName,
    salesSubDept: proj.salesSubDept,
  });
  return subOrgSegmentsMatchPrefix(projSegs, candidate.subPathSegments);
}

function accountManagerMatchesSubOrg(
  am: AccountManagerMetric,
  candidate: Pick<L2DeptCandidate, 'subPathSegments' | 'nameZh' | 'id' | 'parentDeptKey'>,
): boolean {
  if (
    candidate.parentDeptKey &&
    candidate.parentDeptKey !== 'all' &&
    candidate.parentDeptKey !== 'unknown' &&
    am.departmentKey !== candidate.parentDeptKey
  ) {
    return false;
  }
  const amSegs = extractNormalizedSubOrgSegments({
    departmentKey: am.departmentKey,
    l1NameZh: am.l1DeptName ?? am.departmentName,
    orgPath: am.orgPath,
    l2DeptName: am.l2DeptName,
    l3DeptName: am.l3DeptName,
    salesSubDept: am.subDepartment,
  });
  if (subOrgSegmentsMatchPrefix(amSegs, candidate.subPathSegments)) {
    return true;
  }
  if (candidate.subPathSegments.length === 1) {
    return am.l2DeptName?.trim() === candidate.nameZh || am.l2DeptId?.trim() === candidate.id;
  }
  return false;
}

function buildDepartmentPeopleAndLeaders(
  scopedProjects: ProjectItem[],
  scopedRecords: CashflowRecord[],
  scopedAccountManagers: AccountManagerMetric[],
  ds: BiDataset,
  deptKey: DepartmentKey,
  deptLabelForRole: string,
  forcedL2Name?: string | null,
): { members: DepartmentMemberSummary[]; leaders: DepartmentLeaderSummary[] } {
  interface MemberEntry {
    tokens: ParsedPersonTokens;
    userId: string | null;
    l2DeptName: string | null;
    projects: Set<string>;
    totalCostCny: number;
    rdManhourCostCny: number;
  }

  const memberList: MemberEntry[] = [];
  const ensureMember = (
    rawName: string,
    userId?: string | null,
    l2DeptName?: string | null,
  ): MemberEntry | null => {
    const trimmed = rawName.trim();
    if (!trimmed) return null;
    const tokens = parsePersonTokens(trimmed);
    const existing = memberList.find((m) => personTokensMatch(m.tokens, tokens));
    if (existing) {
      if (tokens.full.includes('（') && !existing.tokens.full.includes('（')) {
        existing.tokens = tokens;
      }
      if (!existing.userId && userId) existing.userId = userId;
      if (!existing.l2DeptName && l2DeptName) existing.l2DeptName = l2DeptName;
      return existing;
    }
    const created: MemberEntry = {
      tokens,
      userId: userId ?? null,
      l2DeptName: l2DeptName ?? forcedL2Name ?? null,
      projects: new Set<string>(),
      totalCostCny: 0,
      rdManhourCostCny: 0,
    };
    memberList.push(created);
    return created;
  };

  for (const am of scopedAccountManagers) {
    ensureMember(am.name, am.id, am.l2DeptName ?? forcedL2Name ?? null);
  }

  for (const p of scopedProjects) {
    const pmEntry = ensureMember(p.pm, p.pmUserId ?? null, forcedL2Name ?? null);
    if (pmEntry && p.contractNo) pmEntry.projects.add(p.contractNo);
    const salesEntry = ensureMember(p.salesOwner, p.salesOwnerUserId ?? null, forcedL2Name ?? null);
    if (salesEntry && p.contractNo) salesEntry.projects.add(p.contractNo);
  }

  for (const rec of scopedRecords) {
    const ownerName =
      rec.owner.trim() ||
      (rec.categoryKey === 'employee_reimb' &&
      rec.counterparty &&
      rec.counterparty !== '员工国内报销'
        ? rec.counterparty.trim()
        : '');
    if (!ownerName) continue;
    const recL2 = (rec.ownerL2DeptName || rec.l2DeptName || '').trim() || null;
    const mEntry = ensureMember(ownerName, rec.userId ?? null, recL2);
    if (!mEntry) continue;
    if (rec.contractNo) mEntry.projects.add(rec.contractNo);
    if (rec.direction === 'outflow' && !rec.isPeriodExpense) {
      const bucket = toPeopleCostBucket(rec.categoryKey);
      if (bucket) {
        mEntry.totalCostCny = r2(mEntry.totalCostCny + rec.amountCny);
        if (bucket === 'rd_manhour') {
          mEntry.rdManhourCostCny = r2(mEntry.rdManhourCostCny + rec.amountCny);
        }
      }
    }
  }

  const members: DepartmentMemberSummary[] = memberList
    .map((m) => ({
      key: m.tokens.full,
      displayName: m.tokens.full,
      userId: m.userId,
      departmentKey: deptKey,
      l2DeptName: m.l2DeptName,
      roles: inferPersonRoles(ds, m.tokens, m.rdManhourCostCny, deptLabelForRole),
      projectCount: m.projects.size,
      totalCostCny: m.totalCostCny,
    }))
    .sort(
      (a, b) =>
        b.totalCostCny - a.totalCostCny ||
        b.projectCount - a.projectCount ||
        a.displayName.localeCompare(b.displayName),
    );

  interface LeaderEntry {
    tokens: ParsedPersonTokens;
    userId: string | null;
    role: 'account_manager' | 'delivery_pm';
    projectContracts: Set<string>;
    managedContractCny: number;
    fallbackProjectCount: number;
    fallbackContractCny: number;
  }

  const leaderList: LeaderEntry[] = [];
  const upsertLeader = (
    rawName: string,
    role: 'account_manager' | 'delivery_pm',
    userId?: string | null,
  ): LeaderEntry | null => {
    const trimmed = rawName.trim();
    if (!trimmed) return null;
    const tokens = parsePersonTokens(trimmed);
    const existing = leaderList.find(
      (l) => l.role === role && personTokensMatch(l.tokens, tokens),
    );
    if (existing) {
      if (tokens.full.includes('（') && !existing.tokens.full.includes('（')) {
        existing.tokens = tokens;
      }
      if (!existing.userId && userId) existing.userId = userId;
      return existing;
    }
    const created: LeaderEntry = {
      tokens,
      userId: userId ?? null,
      role,
      projectContracts: new Set<string>(),
      managedContractCny: 0,
      fallbackProjectCount: 0,
      fallbackContractCny: 0,
    };
    leaderList.push(created);
    return created;
  };

  for (const p of scopedProjects) {
    if (p.salesOwner?.trim()) {
      const l = upsertLeader(p.salesOwner, 'account_manager', p.salesOwnerUserId ?? null);
      if (l) {
        const key = p.contractNo || p.projectId || p.id;
        if (!l.projectContracts.has(key)) {
          l.projectContracts.add(key);
          l.managedContractCny = r2(l.managedContractCny + p.contractAmountCny);
        }
      }
    }
    if (p.pm?.trim()) {
      const l = upsertLeader(p.pm, 'delivery_pm', p.pmUserId ?? null);
      if (l) {
        const key = p.contractNo || p.projectId || p.id;
        if (!l.projectContracts.has(key)) {
          l.projectContracts.add(key);
          l.managedContractCny = r2(l.managedContractCny + p.contractAmountCny);
        }
      }
    }
  }

  for (const am of scopedAccountManagers) {
    const l = upsertLeader(am.name, 'account_manager', am.id ?? null);
    if (l) {
      l.fallbackProjectCount = Math.max(l.fallbackProjectCount, am.projectCount);
      l.fallbackContractCny = Math.max(l.fallbackContractCny, am.signedContractCny);
    }
  }

  const leaders: DepartmentLeaderSummary[] = leaderList
    .map((l) => {
      const projectCount =
        l.projectContracts.size > 0 ? l.projectContracts.size : l.fallbackProjectCount;
      const managedContractCny =
        l.projectContracts.size > 0 ? l.managedContractCny : l.fallbackContractCny;
      return {
        key: l.tokens.full,
        displayName: l.tokens.full,
        userId: l.userId,
        role: l.role,
        projectCount,
        managedContractCny,
      };
    })
    .sort(
      (a, b) =>
        b.managedContractCny - a.managedContractCny ||
        b.projectCount - a.projectCount ||
        a.displayName.localeCompare(b.displayName),
    );

  return { members, leaders };
}

function buildL2HierarchyNode(
  candidate: L2DeptCandidate,
  ds: BiDataset,
): DepartmentHierarchyNode {
  const allowedMonths =
    ds.meta.availableMonths.length > 0 ? new Set(ds.meta.availableMonths) : null;
  const recs = ds.records.filter(
    (r) =>
      recordMatchesSubOrg(r, candidate) &&
      (!allowedMonths || allowedMonths.has(r.month)),
  );
  const operating = recs.filter((r) => !r.isPeriodExpense);
  let spendCny = 0;
  const people: ParsedPersonTokens[] = [];
  const addPerson = (raw: string | null | undefined) => {
    const trimmed = raw?.trim();
    if (!trimmed) return;
    const tok = parsePersonTokens(trimmed);
    if (!people.some((p) => personTokensMatch(p, tok))) people.push(tok);
  };
  for (const r of operating) {
    if (r.direction === 'outflow' && isOperatingCashflowCategory(r.categoryKey)) {
      spendCny = r2(spendCny + r.amountCny);
    }
    addPerson(r.owner);
  }
  for (const am of ds.accountManagers) {
    if (accountManagerMatchesSubOrg(am, candidate)) {
      addPerson(am.name);
    }
  }
  for (const p of ds.projects) {
    if (projectMatchesSubOrg(p, candidate)) {
      addPerson(p.salesOwner);
      addPerson(p.pm);
    }
  }

  return {
    key: makeSubOrgDepartmentKey(candidate.subPathSegments, candidate.parentDeptKey),
    id: candidate.id,
    nameZh: candidate.nameZh,
    nameEn: candidate.nameEn,
    level: candidate.level,
    recordCount: operating.length > 0 ? operating.length : candidate.fallbackCount,
    spendCny,
    memberCount: people.length,
  };
}

function buildTrendAndMixFromRecords(
  deptRecords: CashflowRecord[],
  ds: BiDataset,
): {
  inflowCny: number;
  spendCny: number;
  netCashflowCny: number;
  periodExpenseCny: number;
  inTransitCny: number;
  txCount: number;
  monthlyTrend: DepartmentDetailMonthlyPoint[];
  spendMix: Array<{
    categoryKey: SpendCategoryKey;
    amountCny: number;
    sharePct: number;
    txCount: number;
  }>;
} {
  let inflowCny = 0;
  let spendCny = 0;
  let periodExpenseCny = 0;
  let inTransitCny = 0;
  let txCount = 0;

  const availableMonths = getAvailableMonths(ds);
  const allowedMonths =
    ds.meta.availableMonths.length > 0 ? new Set(ds.meta.availableMonths) : null;
  const scopedRecords = allowedMonths
    ? deptRecords.filter((r) => allowedMonths.has(r.month))
    : deptRecords;

  const monthSet = new Set<string>(availableMonths);
  for (const r of scopedRecords) {
    if (r.month) monthSet.add(r.month);
  }
  const months = Array.from(monthSet).sort((a, b) => a.localeCompare(b));
  const monthMap = new Map<
    string,
    {
      inflowCny: number;
      spendCny: number;
      periodExpenseCny: number;
      byCategory: Record<SpendCategoryKey, number>;
    }
  >();
  for (const ym of months) {
    monthMap.set(ym, {
      inflowCny: 0,
      spendCny: 0,
      periodExpenseCny: 0,
      byCategory: createEmptyCategoryRecord(),
    });
  }

  const mixMap = new Map<SpendCategoryKey, { sum: number; count: number }>();

  for (const r of scopedRecords) {
    const slot = r.month ? monthMap.get(r.month) : undefined;
    if (r.isPeriodExpense) {
      periodExpenseCny = r2(periodExpenseCny + r.amountCny);
      if (slot) slot.periodExpenseCny = r2(slot.periodExpenseCny + r.amountCny);
      continue;
    }

    if (r.direction === 'inflow') {
      txCount += 1;
      inflowCny = r2(inflowCny + r.amountCny);
      if (slot) {
        slot.inflowCny = r2(slot.inflowCny + r.amountCny);
        slot.byCategory[r.categoryKey] = r2(
          (slot.byCategory[r.categoryKey] ?? 0) + r.amountCny,
        );
      }
    } else if (r.direction === 'in_transit') {
      txCount += 1;
      inTransitCny = r2(inTransitCny + r.amountCny);
      if (slot) {
        slot.byCategory[r.categoryKey] = r2(
          (slot.byCategory[r.categoryKey] ?? 0) + r.amountCny,
        );
      }
    } else if (r.direction === 'outflow') {
      if (!isOperatingCashflowCategory(r.categoryKey)) continue;
      txCount += 1;
      spendCny = r2(spendCny + r.amountCny);
      if (slot) {
        slot.spendCny = r2(slot.spendCny + r.amountCny);
        slot.byCategory[r.categoryKey] = r2(
          (slot.byCategory[r.categoryKey] ?? 0) + r.amountCny,
        );
      }
      const prev = mixMap.get(r.categoryKey) ?? { sum: 0, count: 0 };
      prev.sum = r2(prev.sum + r.amountCny);
      prev.count += 1;
      mixMap.set(r.categoryKey, prev);
    }
  }

  const monthlyTrend: DepartmentDetailMonthlyPoint[] = months.map((ym) => {
    const slot = monthMap.get(ym)!;
    return {
      month: ym,
      labelZh: formatMonthShortZh(ym),
      labelEn: formatMonthShortEn(ym),
      inflowCny: slot.inflowCny,
      spendCny: slot.spendCny,
      netCashflowCny: r2(slot.inflowCny - slot.spendCny),
      periodExpenseCny: slot.periodExpenseCny,
      byCategory: slot.byCategory,
    };
  });

  const totalMix = r2(Array.from(mixMap.values()).reduce((s, v) => s + v.sum, 0));
  const spendMix = Array.from(mixMap.entries())
    .filter(([, v]) => v.sum > 0)
    .map(([categoryKey, v]) => ({
      categoryKey,
      amountCny: v.sum,
      sharePct: totalMix > 0 ? r2((v.sum / totalMix) * 100) : 0,
      txCount: v.count,
    }))
    .sort((a, b) => b.amountCny - a.amountCny);

  return {
    inflowCny,
    spendCny,
    netCashflowCny: r2(inflowCny - spendCny),
    periodExpenseCny,
    inTransitCny,
    txCount,
    monthlyTrend,
    spendMix,
  };
}

export function getAllDepartmentDetailKeys(ds: BiDataset = EMPTY_BI_DATASET): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const d of ds.departments) {
    const k = d.departmentKey?.trim();
    if (k && !seen.has(k)) {
      seen.add(k);
      result.push(k);
    }
  }
  const candidates = collectL2Candidates(ds).sort((a, b) => a.level - b.level);
  for (const c of candidates) {
    const k = makeSubOrgDepartmentKey(c.subPathSegments, c.parentDeptKey);
    if (k && !seen.has(k)) {
      seen.add(k);
      result.push(k);
    }
  }
  return result;
}

function parseL2DeptKeyQuery(
  remainder: string,
  ds: BiDataset,
  knownParentKeys?: ReadonlySet<string>,
): { scopedParentKey: DepartmentKey | null; l2Query: string; subPathSegments: string[] } {
  if (remainder.includes('::')) {
    const parts = remainder
      .split('::')
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length >= 2) {
      const prefix = parts[0]!;
      const l1Info = resolveL1DepartmentInfo(prefix, ds);
      if (l1Info) {
        const subSegs = parts.slice(1);
        return {
          scopedParentKey: l1Info.key,
          l2Query: subSegs.join(':'),
          subPathSegments: subSegs,
        };
      }
      if (knownParentKeys?.has(prefix)) {
        const subSegs = parts.slice(1);
        return {
          scopedParentKey: prefix,
          l2Query: subSegs.join(':'),
          subPathSegments: subSegs,
        };
      }
    }
  }
  const colonIdx = remainder.indexOf(':');
  if (colonIdx > 0) {
    const prefix = remainder.slice(0, colonIdx).trim();
    const afterColon = remainder.slice(colonIdx + 1).trim();
    if (prefix && afterColon) {
      const subSegs = afterColon
        .split(':')
        .map((s) => s.trim())
        .filter(Boolean);
      const l1Info = resolveL1DepartmentInfo(prefix, ds);
      if (l1Info) {
        return { scopedParentKey: l1Info.key, l2Query: afterColon, subPathSegments: subSegs };
      }
      if (knownParentKeys?.has(prefix)) {
        return { scopedParentKey: prefix, l2Query: afterColon, subPathSegments: subSegs };
      }
    }
  }
  const segs = remainder
    .split(':')
    .map((s) => s.trim())
    .filter(Boolean);
  return { scopedParentKey: null, l2Query: remainder, subPathSegments: segs };
}

export function resolveDepartmentHeaderMeta(
  deptKey: string,
  ds: BiDataset = EMPTY_BI_DATASET,
): { key: string; nameZh: string; nameEn: string } | null {
  const trimmed = deptKey.trim();
  if (!trimmed) return null;

  const levelMatch = LEVEL_DEPT_KEY_RE.exec(trimmed);
  const isExplicitSubOrg = Boolean(levelMatch) || trimmed.includes('::');
  if (!isExplicitSubOrg) {
    const l1Info = resolveL1DepartmentInfo(trimmed, ds);
    if (l1Info) {
      return {
        key: l1Info.key,
        nameZh: l1Info.nameZh,
        nameEn: l1Info.nameEn,
      };
    }
  }

  const remainder = levelMatch ? levelMatch[2]!.trim() : trimmed;
  if (!remainder) return null;

  const knownParentKeys = new Set<string>(
    ds.departments.map((d) => d.departmentKey),
  );
  const { scopedParentKey, l2Query, subPathSegments } = parseL2DeptKeyQuery(
    remainder,
    ds,
    knownParentKeys,
  );
  if (!l2Query) return null;
  const l2Lower = l2Query.toLowerCase();

  if (subPathSegments.length >= 2) {
    const allCandidates = collectL2Candidates(ds);
    const segKeyLower = subPathSegments.map((s) => s.toLowerCase()).join('::');
    const hit = allCandidates.find(
      (c) =>
        (!scopedParentKey || c.parentDeptKey === scopedParentKey) &&
        c.subPathSegments.map((s) => s.toLowerCase()).join('::') === segKeyLower,
    );
    if (hit) {
      return {
        key: makeSubOrgDepartmentKey(hit.subPathSegments, hit.parentDeptKey),
        nameZh: hit.nameZh,
        nameEn: hit.nameEn,
      };
    }
  }

  for (const tax of ds.meta.taxonomy?.departments ?? []) {
    const isSubDept =
      (typeof tax.level === 'number' && tax.level >= 2) ||
      tax.kind === 'l2_department' ||
      tax.kind === 'l3_department';
    if (!isSubDept) continue;
    const nameZh = (tax.labelZh || tax.canonicalLabelZh || tax.key || '').trim();
    if (!nameZh) continue;
    const nameEn = (tax.labelEn || nameZh).trim();
    const l1Raw = tax.l1DeptId ?? tax.l1DeptName ?? tax.parentDeptKey ?? tax.parentDeptId ?? '';
    const parentInfo = l1Raw ? resolveL1DepartmentInfo(l1Raw, ds) : null;
    const parentKey = parentInfo?.key ?? (l1Raw.trim() || null);
    if (scopedParentKey && parentKey !== scopedParentKey) continue;
    const tokens = [
      nameZh,
      nameEn,
      tax.key,
      tax.code,
      tax.canonicalId,
      ...(tax.aliases ?? []),
    ]
      .map((t) => t?.trim() ?? '')
      .filter(Boolean);
    if (
      tokens.includes(l2Query) ||
      tokens.some((t) => t.toLowerCase() === l2Lower)
    ) {
      const subSegs =
        typeof tax.level === 'number' && tax.level >= 3 && tax.parentOrgZh?.trim()
          ? [tax.parentOrgZh.trim(), nameZh]
          : [nameZh];
      return {
        key: makeSubOrgDepartmentKey(subSegs, parentKey),
        nameZh,
        nameEn,
      };
    }
  }

  for (const item of ds.meta.taxonomy?.enums?.l2Departments ?? []) {
    const nameZh = item.labelZh?.trim() ?? '';
    if (!nameZh) continue;
    const nameEn = (item.labelEn || nameZh).trim();
    const meta = (item.metadata ?? {}) as Record<string, unknown>;
    const rawL1 =
      (typeof meta.l1Key === 'string' && meta.l1Key) ||
      (typeof meta.parentDeptKey === 'string' && meta.parentDeptKey) ||
      '';
    const parentInfo = rawL1 ? resolveL1DepartmentInfo(rawL1, ds) : null;
    const parentKey = parentInfo?.key ?? (rawL1.trim() || null);
    if (scopedParentKey && parentKey !== scopedParentKey) continue;
    const tokens = [nameZh, nameEn, item.code, item.key]
      .map((t) => t?.trim() ?? '')
      .filter(Boolean);
    if (
      tokens.includes(l2Query) ||
      tokens.some((t) => t.toLowerCase() === l2Lower)
    ) {
      return {
        key: makeL2DepartmentKey(nameZh, parentKey),
        nameZh,
        nameEn,
      };
    }
  }

  for (const am of ds.accountManagers) {
    const name = (am.l2DeptName || '').trim();
    const id = (am.l2DeptId || '').trim();
    if (!name && !id) continue;
    if (scopedParentKey && am.departmentKey !== scopedParentKey) continue;
    if (
      name === l2Query ||
      id === l2Query ||
      name.toLowerCase() === l2Lower ||
      id.toLowerCase() === l2Lower
    ) {
      const resolvedName = name || id;
      return {
        key: makeL2DepartmentKey(resolvedName, am.departmentKey),
        nameZh: resolvedName,
        nameEn: resolvedName,
      };
    }
  }

  for (const rec of ds.records) {
    const name = (rec.ownerL2DeptName || rec.l2DeptName || '').trim();
    const id = (rec.ownerL2DeptId || rec.l2DeptId || '').trim();
    if (!name && !id) continue;
    if (scopedParentKey && rec.departmentKey !== scopedParentKey) continue;
    if (
      name === l2Query ||
      id === l2Query ||
      name.toLowerCase() === l2Lower ||
      id.toLowerCase() === l2Lower
    ) {
      const resolvedName = name || id;
      const parentKey =
        rec.departmentKey && rec.departmentKey !== 'rd_period_pool'
          ? rec.departmentKey
          : null;
      return {
        key: makeL2DepartmentKey(resolvedName, parentKey),
        nameZh: resolvedName,
        nameEn: resolvedName,
      };
    }
  }

  return null;
}

export function resolveClientHeaderMeta(
  clientKey: string,
  ds: BiDataset = EMPTY_BI_DATASET,
): { clientKey: string; clientName: string } | null {
  const trimmed = clientKey.trim();
  if (!trimmed) return null;
  let hit = ds.projects.find((p) => p.client?.trim() === trimmed);
  if (!hit) {
    const lower = trimmed.toLowerCase();
    hit = ds.projects.find((p) => p.client?.trim().toLowerCase() === lower);
  }
  if (!hit) return null;
  const clientName = hit.client.trim();
  return { clientKey: clientName, clientName };
}

export function getDepartmentDetail(
  deptKey: string,
  ds: BiDataset = EMPTY_BI_DATASET,
): DepartmentDetailSnapshot | null {
  const trimmed = deptKey.trim();
  if (!trimmed) return null;

  const levelMatch = LEVEL_DEPT_KEY_RE.exec(trimmed);
  const isExplicitSubOrg = Boolean(levelMatch) || trimmed.includes('::');
  const l1Resolved = isExplicitSubOrg ? null : resolveL1DepartmentInfo(trimmed, ds);
  const allL2Candidates = collectL2Candidates(ds);

  if (l1Resolved) {
    const l1Key = l1Resolved.key;
    const scopedProjects = ds.projects
      .filter((p) => p.departmentKey === l1Key)
      .slice()
      .sort(
        (a, b) =>
          b.contractAmountCny - a.contractAmountCny || a.name.localeCompare(b.name),
      );
    const deptRecords = ds.records
      .filter((r) => r.departmentKey === l1Key)
      .slice()
      .sort((a, b) => b.date.localeCompare(a.date));
    const operatingRecords = deptRecords.filter((r) => !r.isPeriodExpense);
    const scopedAms = ds.accountManagers.filter((am) => am.departmentKey === l1Key);

    const { members, leaders } = buildDepartmentPeopleAndLeaders(
      scopedProjects,
      deptRecords,
      scopedAms,
      ds,
      l1Key,
      l1Resolved.nameZh,
    );

    const recComputed = buildTrendAndMixFromRecords(deptRecords, ds);
    const summary = l1Resolved.summary;

    const inflowCny = summary ? summary.ytdCollectionCny : recComputed.inflowCny;
    const spendCny = summary ? summary.ytdSpendCny : recComputed.spendCny;
    const netCashflowCny = summary
      ? summary.ytdNetCashflowCny
      : recComputed.netCashflowCny;
    const periodExpenseCny = summary
      ? summary.ytdPeriodExpenseExcludedCny
      : recComputed.periodExpenseCny;
    const inTransitCny = summary ? summary.ytdInTransitCny : recComputed.inTransitCny;
    const txCount = summary
      ? summary.txCount > 0
        ? summary.txCount
        : operatingRecords.length
      : recComputed.txCount;

    const monthlyTrend: DepartmentDetailMonthlyPoint[] =
      summary && summary.monthly.length > 0
        ? summary.monthly.map((m) => ({
            month: m.month,
            labelZh: formatMonthShortZh(m.month),
            labelEn: formatMonthShortEn(m.month),
            inflowCny: m.collectionCny,
            spendCny: m.spendCny,
            netCashflowCny: m.netCashflowCny,
            periodExpenseCny: m.periodExpenseExcludedCny,
            byCategory: {
              ...createEmptyCategoryRecord(),
              ...m.byCategory,
            },
          }))
        : recComputed.monthlyTrend;

    let spendMix = recComputed.spendMix;
    if (spendMix.length === 0 && monthlyTrend.length > 0) {
      const sums = new Map<SpendCategoryKey, { sum: number; count: number }>();
      for (const pt of monthlyTrend) {
        for (const catKey of SPEND_CATEGORY_ORDER) {
          const val = pt.byCategory[catKey] ?? 0;
          if (val <= 0) continue;
          const prev = sums.get(catKey) ?? { sum: 0, count: 0 };
          prev.sum = r2(prev.sum + val);
          prev.count += 1;
          sums.set(catKey, prev);
        }
      }
      const aggTotal = r2(Array.from(sums.values()).reduce((s, v) => s + v.sum, 0));
      spendMix = Array.from(sums.entries())
        .filter(([, v]) => v.sum > 0)
        .map(([categoryKey, v]) => ({
          categoryKey,
          amountCny: v.sum,
          sharePct: aggTotal > 0 ? r2((v.sum / aggTotal) * 100) : 0,
          txCount: v.count,
        }))
        .sort((a, b) => b.amountCny - a.amountCny);
    }

    const childCandidatesMap = new Map(
      allL2Candidates
        .filter((c) => c.level === 2 && c.parentDeptKey === l1Key)
        .map((c) => [c.nameZh, c]),
    );
    for (const item of getAvailableL2Departments(ds, l1Key)) {
      const name = item.name.trim();
      if (!name || isSameDepartmentAsL1(name, l1Key) || childCandidatesMap.has(name)) continue;
      childCandidatesMap.set(name, {
        id: item.id || name,
        nameZh: name,
        nameEn: name,
        level: 2,
        subPathSegments: [name],
        parentDeptKey: l1Key,
        parentOrgZh: l1Resolved.parentOrgZh,
        parentOrgEn: l1Resolved.parentOrgEn,
        costCenterCode: item.id || name,
        aliases: [item.id, name].filter(Boolean),
        fallbackCount: item.count,
      });
    }
    const childDepts = Array.from(childCandidatesMap.values())
      .map((c) => buildL2HierarchyNode(c, ds))
      .sort(
        (a, b) =>
          b.spendCny - a.spendCny ||
          b.recordCount - a.recordCount ||
          a.nameZh.localeCompare(b.nameZh),
      );

    return {
      key: l1Key,
      level: 1,
      departmentKey: l1Key,
      l2DeptId: null,
      l2DeptName: null,
      l3DeptId: null,
      l3DeptName: null,
      orgPathKeys: [l1Key],
      orgPathLabelsZh: [l1Resolved.nameZh],
      orgPathLabelsEn: [l1Resolved.nameEn],
      nameZh: l1Resolved.nameZh,
      nameEn: l1Resolved.nameEn,
      parentOrgZh: l1Resolved.parentOrgZh,
      parentOrgEn: l1Resolved.parentOrgEn,
      costCenterCode: l1Resolved.costCenterCode,
      dataOrigin: l1Resolved.dataOrigin,
      parentDept: null,
      childDepts,
      siblingDepts: [],
      kpis: {
        inflowCny,
        spendCny,
        netCashflowCny,
        periodExpenseCny,
        inTransitCny,
        projectCount: scopedProjects.length,
        memberCount: members.length,
        txCount,
      },
      monthlyTrend,
      spendMix,
      projects: scopedProjects,
      members,
      leaders,
      recentRecords: operatingRecords.slice(0, 50),
    };
  }

  const remainder = levelMatch ? levelMatch[2]!.trim() : trimmed;
  if (!remainder) return null;

  const knownParentKeys = new Set<string>();
  for (const d of ds.departments) knownParentKeys.add(d.departmentKey);
  for (const c of allL2Candidates) {
    if (c.parentDeptKey) knownParentKeys.add(c.parentDeptKey);
  }
  const { scopedParentKey, l2Query, subPathSegments } = parseL2DeptKeyQuery(
    remainder,
    ds,
    knownParentKeys,
  );
  if (!l2Query) return null;
  const l2QueryLower = l2Query.toLowerCase();
  const requestedPathLower = subPathSegments.map((s) => s.toLowerCase()).join('::');

  const l2Pool = scopedParentKey
    ? allL2Candidates.filter((c) => c.parentDeptKey === scopedParentKey)
    : allL2Candidates;

  const matchedL2 =
    l2Pool.find(
      (c) =>
        c.subPathSegments.map((s) => s.toLowerCase()).join('::') === requestedPathLower,
    ) ??
    l2Pool.find(
      (c) =>
        c.level === 2 &&
        (c.nameZh === l2Query ||
          c.nameEn === l2Query ||
          c.id === l2Query ||
          c.aliases.includes(l2Query)),
    ) ??
    l2Pool.find(
      (c) =>
        c.nameZh === l2Query ||
        c.nameEn === l2Query ||
        c.id === l2Query ||
        c.aliases.includes(l2Query),
    ) ??
    l2Pool.find(
      (c) =>
        c.nameZh.toLowerCase() === l2QueryLower ||
        c.nameEn.toLowerCase() === l2QueryLower ||
        c.id.toLowerCase() === l2QueryLower ||
        c.aliases.some((a) => a.toLowerCase() === l2QueryLower),
    );

  if (!matchedL2) return null;

  let parentL1Key: DepartmentKey | null = matchedL2.parentDeptKey ?? scopedParentKey;
  if (!parentL1Key) {
    const deptCounts = new Map<DepartmentKey, number>();
    for (const r of ds.records) {
      if (r.departmentKey === 'rd_period_pool') continue;
      if (recordMatchesSubOrg(r, { ...matchedL2, parentDeptKey: null })) {
        deptCounts.set(r.departmentKey, (deptCounts.get(r.departmentKey) ?? 0) + 1);
      }
    }
    for (const am of ds.accountManagers) {
      if (accountManagerMatchesSubOrg(am, { ...matchedL2, parentDeptKey: null })) {
        deptCounts.set(am.departmentKey, (deptCounts.get(am.departmentKey) ?? 0) + 1);
      }
    }
    for (const p of ds.projects) {
      if (projectMatchesSubOrg(p, { ...matchedL2, parentDeptKey: null })) {
        deptCounts.set(p.departmentKey, (deptCounts.get(p.departmentKey) ?? 0) + 1);
      }
    }
    let bestCount = -1;
    for (const [k, cnt] of deptCounts.entries()) {
      if (cnt > bestCount) {
        bestCount = cnt;
        parentL1Key = k;
      }
    }
  }

  const parentL1Info = parentL1Key ? resolveL1DepartmentInfo(parentL1Key, ds) : null;
  const effectiveParentKey = parentL1Info?.key ?? parentL1Key ?? null;
  const resolvedDeptKey: DepartmentKey = effectiveParentKey ?? 'unassigned';
  const effectiveCandidate: L2DeptCandidate = {
    ...matchedL2,
    parentDeptKey: effectiveParentKey,
  };

  const allowedMonths =
    ds.meta.availableMonths.length > 0 ? new Set(ds.meta.availableMonths) : null;
  const l2Records = ds.records
    .filter(
      (r) =>
        recordMatchesSubOrg(r, effectiveCandidate) &&
        (!allowedMonths || allowedMonths.has(r.month)),
    )
    .slice()
    .sort((a, b) => b.date.localeCompare(a.date));
  const operatingRecords = l2Records.filter((r) => !r.isPeriodExpense);

  const l2Ams = ds.accountManagers.filter((am) =>
    accountManagerMatchesSubOrg(am, effectiveCandidate),
  );

  const l2PeopleTokens: ParsedPersonTokens[] = [];
  const pushL2Person = (raw: string | null | undefined) => {
    const t = raw?.trim();
    if (!t) return;
    const parsed = parsePersonTokens(t);
    if (!l2PeopleTokens.some((x) => personTokensMatch(x, parsed))) {
      l2PeopleTokens.push(parsed);
    }
  };
  for (const am of l2Ams) pushL2Person(am.name);
  for (const r of l2Records) pushL2Person(r.owner);

  const l2Projects = ds.projects
    .filter((p) => {
      if (effectiveParentKey && p.departmentKey !== effectiveParentKey) return false;
      if (projectMatchesSubOrg(p, effectiveCandidate)) return true;
      // Only fall back to person-matching when the project itself has no conflicting sub-org path
      const projOwnSegs = extractNormalizedSubOrgSegments({
        departmentKey: p.departmentKey,
        l1NameZh: p.l1DeptName ?? p.departmentName,
        orgPath: p.orgPath,
        l2DeptName: p.l2DeptName,
        l3DeptName: p.l3DeptName,
        salesSubDept: p.salesSubDept,
      });
      if (projOwnSegs.length > 0) return false;
      if (l2PeopleTokens.length === 0) return false;
      const salesTok = p.salesOwner?.trim() ? parsePersonTokens(p.salesOwner) : null;
      const pmTok = p.pm?.trim() ? parsePersonTokens(p.pm) : null;
      return l2PeopleTokens.some(
        (tok) =>
          (salesTok !== null && personTokensMatch(tok, salesTok)) ||
          (pmTok !== null && personTokensMatch(tok, pmTok)),
      );
    })
    .slice()
    .sort(
      (a, b) =>
        b.contractAmountCny - a.contractAmountCny || a.name.localeCompare(b.name),
    );

  const { members, leaders } = buildDepartmentPeopleAndLeaders(
    l2Projects,
    l2Records,
    l2Ams,
    ds,
    resolvedDeptKey,
    matchedL2.nameZh,
    matchedL2.subPathSegments[0] ?? matchedL2.nameZh,
  );

  const computed = buildTrendAndMixFromRecords(l2Records, ds);

  const immediateParentSubSegs = matchedL2.subPathSegments.slice(0, -1);
  const immediateParentSubKeyLower = immediateParentSubSegs.map((s) => s.toLowerCase()).join('::');
  const immediateParentCandidate =
    immediateParentSubSegs.length > 0
      ? allL2Candidates.find(
          (c) =>
            (effectiveParentKey ? c.parentDeptKey === effectiveParentKey : c.parentDeptKey === null) &&
            c.subPathSegments.map((s) => s.toLowerCase()).join('::') === immediateParentSubKeyLower,
        )
      : null;

  const currentSubKeyLower = matchedL2.subPathSegments.map((s) => s.toLowerCase()).join('::');
  const childDepts = allL2Candidates
    .filter(
      (c) =>
        c.level === matchedL2.level + 1 &&
        (effectiveParentKey ? c.parentDeptKey === effectiveParentKey : c.parentDeptKey === null) &&
        c.subPathSegments
          .slice(0, matchedL2.subPathSegments.length)
          .map((s) => s.toLowerCase())
          .join('::') === currentSubKeyLower,
    )
    .map((c) => buildL2HierarchyNode(c, ds))
    .sort(
      (a, b) =>
        b.spendCny - a.spendCny ||
        b.recordCount - a.recordCount ||
        a.nameZh.localeCompare(b.nameZh),
    );

  const siblingDepts = allL2Candidates
    .filter(
      (c) =>
        c.level === matchedL2.level &&
        c.subPathSegments.map((s) => s.toLowerCase()).join('::') !== currentSubKeyLower &&
        (effectiveParentKey
          ? c.parentDeptKey === effectiveParentKey
          : c.parentDeptKey === null) &&
        c.subPathSegments
          .slice(0, -1)
          .map((s) => s.toLowerCase())
          .join('::') === immediateParentSubKeyLower,
    )
    .map((c) => buildL2HierarchyNode(c, ds))
    .sort(
      (a, b) =>
        b.spendCny - a.spendCny ||
        b.recordCount - a.recordCount ||
        a.nameZh.localeCompare(b.nameZh),
    );

  const defaultOrigin: DataOrigin =
    parentL1Info?.dataOrigin ?? (ds.meta.isDemoData ? 'simulated' : 'real');

  const orgPathKeys: string[] = [];
  const orgPathLabelsZh: string[] = [];
  const orgPathLabelsEn: string[] = [];
  if (parentL1Info) {
    orgPathKeys.push(parentL1Info.key);
    orgPathLabelsZh.push(parentL1Info.nameZh);
    orgPathLabelsEn.push(parentL1Info.nameEn);
  }
  for (let i = 0; i < matchedL2.subPathSegments.length; i += 1) {
    const prefixSegs = matchedL2.subPathSegments.slice(0, i + 1);
    const prefixKeyLower = prefixSegs.map((s) => s.toLowerCase()).join('::');
    const prefixCand = allL2Candidates.find(
      (c) =>
        (effectiveParentKey ? c.parentDeptKey === effectiveParentKey : c.parentDeptKey === null) &&
        c.subPathSegments.map((s) => s.toLowerCase()).join('::') === prefixKeyLower,
    );
    orgPathKeys.push(makeSubOrgDepartmentKey(prefixSegs, effectiveParentKey));
    orgPathLabelsZh.push(prefixCand?.nameZh ?? prefixSegs[i]!);
    orgPathLabelsEn.push(prefixCand?.nameEn ?? prefixSegs[i]!);
  }

  const parentDept =
    immediateParentSubSegs.length > 0
      ? {
          key: makeSubOrgDepartmentKey(immediateParentSubSegs, effectiveParentKey),
          nameZh:
            immediateParentCandidate?.nameZh ??
            immediateParentSubSegs[immediateParentSubSegs.length - 1]!,
          nameEn:
            immediateParentCandidate?.nameEn ??
            immediateParentSubSegs[immediateParentSubSegs.length - 1]!,
          level: immediateParentSubSegs.length + 1,
        }
      : parentL1Info
        ? {
            key: parentL1Info.key,
            nameZh: parentL1Info.nameZh,
            nameEn: parentL1Info.nameEn,
            level: 1,
          }
        : null;

  const l2AncestorCand =
    matchedL2.level === 2
      ? matchedL2
      : allL2Candidates.find(
          (c) =>
            c.level === 2 &&
            (effectiveParentKey
              ? c.parentDeptKey === effectiveParentKey
              : c.parentDeptKey === null) &&
            c.subPathSegments[0]?.toLowerCase() === matchedL2.subPathSegments[0]?.toLowerCase(),
        ) ?? null;

  return {
    key: makeSubOrgDepartmentKey(matchedL2.subPathSegments, effectiveParentKey),
    level: matchedL2.level,
    departmentKey: resolvedDeptKey,
    l2DeptId: l2AncestorCand?.id || null,
    l2DeptName: matchedL2.subPathSegments[0] ?? matchedL2.nameZh,
    l3DeptId: matchedL2.level === 3 ? matchedL2.id || null : null,
    l3DeptName: matchedL2.subPathSegments[1] ?? null,
    orgPathKeys,
    orgPathLabelsZh,
    orgPathLabelsEn,
    nameZh: matchedL2.nameZh,
    nameEn: matchedL2.nameEn,
    parentOrgZh:
      matchedL2.parentOrgZh ||
      (orgPathLabelsZh.length > 1
        ? orgPathLabelsZh.slice(0, -1).join(' / ')
        : parentL1Info?.nameZh || parentL1Info?.parentOrgZh || ''),
    parentOrgEn:
      matchedL2.parentOrgEn ||
      (orgPathLabelsEn.length > 1
        ? orgPathLabelsEn.slice(0, -1).join(' / ')
        : parentL1Info?.nameEn || parentL1Info?.parentOrgEn || ''),
    costCenterCode: matchedL2.costCenterCode,
    dataOrigin: defaultOrigin,
    parentDept,
    childDepts,
    siblingDepts,
    kpis: {
      inflowCny: computed.inflowCny,
      spendCny: computed.spendCny,
      netCashflowCny: computed.netCashflowCny,
      periodExpenseCny: computed.periodExpenseCny,
      inTransitCny: computed.inTransitCny,
      projectCount: l2Projects.length,
      memberCount: members.length,
      txCount: computed.txCount,
    },
    monthlyTrend: computed.monthlyTrend,
    spendMix: computed.spendMix,
    projects: l2Projects,
    members,
    leaders,
    recentRecords: operatingRecords.slice(0, 50),
  };
}

export function getAllClientKeys(ds: BiDataset = EMPTY_BI_DATASET): string[] {
  const totals = new Map<string, number>();
  for (const p of ds.projects) {
    const clientName = p.client?.trim();
    if (!clientName) continue;
    totals.set(clientName, r2((totals.get(clientName) ?? 0) + p.contractAmountCny));
  }
  return Array.from(totals.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([name]) => name);
}

export function getClientDetail(
  clientKey: string,
  ds: BiDataset = EMPTY_BI_DATASET,
): ClientDetailSnapshot | null {
  const trimmed = clientKey.trim();
  if (!trimmed) return null;

  let matchedProjects = ds.projects.filter((p) => p.client?.trim() === trimmed);
  if (matchedProjects.length === 0) {
    const lower = trimmed.toLowerCase();
    matchedProjects = ds.projects.filter(
      (p) => p.client?.trim().toLowerCase() === lower,
    );
  }
  if (matchedProjects.length === 0) return null;

  const clientName = matchedProjects[0]!.client.trim();
  const projects = matchedProjects
    .slice()
    .sort(
      (a, b) =>
        b.contractAmountCny - a.contractAmountCny || a.name.localeCompare(b.name),
    );

  const highRiskContracts = new Set<string>();
  for (const rec of ds.records) {
    if (
      rec.contractNo &&
      (rec.riskKey === 'high' || rec.riskKey === 'watch')
    ) {
      highRiskContracts.add(rec.contractNo);
    }
  }

  let contractTotalCny = 0;
  let collectedCny = 0;
  let inTransitCny = 0;
  let actualSpendCny = 0;
  let activeProjectCount = 0;
  let riskProjectCount = 0;

  let regionKey: ProjectRegionKey | null = null;
  let regionZh: string | null = null;
  let regionEn: string | null = null;
  let cityZh: string | null = null;
  let cityEn: string | null = null;

  let firstProjectDate: string | null = null;
  let latestProjectActivity: string | null = null;

  const contractNos = new Set<string>();
  const deptAgg = new Map<
    DepartmentKey,
    { key: DepartmentKey; nameZh: string; nameEn: string; projectCount: number; contractCny: number }
  >();

  interface TeamAccum {
    tokens: ParsedPersonTokens;
    userId: string | null;
    role: 'account_manager' | 'delivery_pm';
    projectCount: number;
    contractCny: number;
    collectedCny: number;
  }
  const amList: TeamAccum[] = [];
  const pmList: TeamAccum[] = [];

  const addTeamMember = (
    list: TeamAccum[],
    role: 'account_manager' | 'delivery_pm',
    rawName: string,
    userId: string | null | undefined,
    contractCny: number,
    projCollectedCny: number,
  ) => {
    const name = rawName.trim();
    if (!name) return;
    const tokens = parsePersonTokens(name);
    const existing = list.find((m) => personTokensMatch(m.tokens, tokens));
    if (existing) {
      if (tokens.full.includes('（') && !existing.tokens.full.includes('（')) {
        existing.tokens = tokens;
      }
      if (!existing.userId && userId) existing.userId = userId;
      existing.projectCount += 1;
      existing.contractCny = r2(existing.contractCny + contractCny);
      existing.collectedCny = r2(existing.collectedCny + projCollectedCny);
    } else {
      list.push({
        tokens,
        userId: userId ?? null,
        role,
        projectCount: 1,
        contractCny,
        collectedCny: projCollectedCny,
      });
    }
  };

  for (const p of projects) {
    if (p.contractNo) contractNos.add(p.contractNo);
    contractTotalCny = r2(contractTotalCny + p.contractAmountCny);
    collectedCny = r2(collectedCny + p.actualCollectionCny);
    inTransitCny = r2(inTransitCny + p.inTransitCollectionCny);
    actualSpendCny = r2(actualSpendCny + p.actualSpendCny);

    const statusMeta = getProjectStatusMeta(p.feishuStatusKey || p.statusLabelZh);
    if (!statusMeta.isCompleted) {
      activeProjectCount += 1;
    }

    const collPct =
      p.contractAmountCny > 0 ? (p.actualCollectionCny / p.contractAmountCny) * 100 : 0;
    const isRisk =
      highRiskContracts.has(p.contractNo) ||
      statusMeta.isAtRisk ||
      p.statusKey === 'on_hold' ||
      p.statusKey === 'terminated' ||
      (p.budgetBurnPct !== null && p.budgetBurnPct > 100) ||
      (p.advanceGapCny > 0 && collPct < 30);
    if (isRisk) {
      riskProjectCount += 1;
    }

    const rawRegion = p.regionKey ?? p.region ?? null;
    const explicitRegionIdx = rawRegion?.trim()
      ? resolveExplicitRegionIndex(rawRegion)
      : null;
    if (explicitRegionIdx !== null && !regionKey) {
      const regionSpec = NOVAPULSE_REGIONS[explicitRegionIdx]!;
      regionKey = regionSpec.key;
      regionZh = regionSpec.labelZh;
      regionEn = regionSpec.labelEn;
    }
    if (p.city?.trim() && !cityZh) {
      const cityIdx = resolveExplicitCityOnlyIndex(p.city);
      if (cityIdx !== null) {
        const cityDef = NOVAPULSE_CITIES[cityIdx]!;
        cityZh = cityDef.labelZh;
        cityEn = cityDef.labelEn;
      }
    }

    const startCandidate = p.kickoffDate || p.archiveDate || p.ganttStart || '';
    if (startCandidate && (!firstProjectDate || startCandidate < firstProjectDate)) {
      firstProjectDate = startCandidate;
    }
    for (const d of [p.milestoneDate, p.acceptanceDate]) {
      if (d && (!latestProjectActivity || d > latestProjectActivity)) {
        latestProjectActivity = d;
      }
    }

    if (p.salesOwner?.trim()) {
      addTeamMember(
        amList,
        'account_manager',
        p.salesOwner,
        p.salesOwnerUserId,
        p.contractAmountCny,
        p.actualCollectionCny,
      );
    }
    if (p.pm?.trim()) {
      addTeamMember(
        pmList,
        'delivery_pm',
        p.pm,
        p.pmUserId,
        p.contractAmountCny,
        p.actualCollectionCny,
      );
    }

    const l1Info = resolveL1DepartmentInfo(p.departmentKey, ds);
    const deptSlot = deptAgg.get(p.departmentKey) ?? {
      key: p.departmentKey,
      nameZh: l1Info?.nameZh || p.departmentName || p.departmentKey,
      nameEn: l1Info?.nameEn || p.departmentName || p.departmentKey,
      projectCount: 0,
      contractCny: 0,
    };
    deptSlot.projectCount += 1;
    deptSlot.contractCny = r2(deptSlot.contractCny + p.contractAmountCny);
    deptAgg.set(p.departmentKey, deptSlot);
  }

  const clientLower = clientName.toLowerCase();
  const collectionRecords = ds.records
    .filter((rec) => {
      if (rec.direction !== 'inflow' && rec.direction !== 'in_transit') return false;
      if (rec.contractNo && contractNos.has(rec.contractNo)) return true;
      const cp = rec.counterparty?.trim() ?? '';
      return Boolean(cp) && (cp === clientName || cp.toLowerCase() === clientLower);
    })
    .slice()
    .sort((a, b) => b.date.localeCompare(a.date));

  let latestActivityDate = latestProjectActivity;
  for (const r of collectionRecords) {
    if (r.date && (!latestActivityDate || r.date > latestActivityDate)) {
      latestActivityDate = r.date;
    }
  }

  const arCny = r2(Math.max(0, contractTotalCny - collectedCny));
  const collectionRatePct =
    contractTotalCny > 0
      ? Math.round((collectedCny / contractTotalCny) * 1000) / 10
      : 0;
  const advanceGapCny = r2(actualSpendCny - collectedCny);

  const toClientTeam = (list: TeamAccum[]): ClientTeamMember[] =>
    list
      .map((m) => ({
        key: m.tokens.full,
        displayName: m.tokens.full,
        userId: m.userId,
        role: m.role,
        projectCount: m.projectCount,
        contractCny: m.contractCny,
        collectedCny: m.collectedCny,
      }))
      .sort(
        (a, b) =>
          b.contractCny - a.contractCny ||
          b.projectCount - a.projectCount ||
          a.displayName.localeCompare(b.displayName),
      );

  const departments = Array.from(deptAgg.values()).sort(
    (a, b) => b.contractCny - a.contractCny || b.projectCount - a.projectCount,
  );

  return {
    clientKey: clientName,
    clientName,
    regionKey,
    regionZh,
    regionEn,
    cityZh,
    cityEn,
    kpis: {
      contractTotalCny,
      collectedCny,
      arCny,
      collectionRatePct,
      inTransitCny,
      actualSpendCny,
      advanceGapCny,
      projectCount: projects.length,
      activeProjectCount,
      riskProjectCount,
    },
    projects,
    collectionRecords,
    accountManagers: toClientTeam(amList),
    deliveryPms: toClientTeam(pmList),
    departments,
    firstProjectDate,
    latestActivityDate,
  };
}
