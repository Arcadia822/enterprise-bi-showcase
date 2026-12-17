import type { PeopleCostCategoryKey, PeopleCostMonthlyPoint } from '../data/types.ts';

export interface CostTrendPoint {
  month: string;
  labelZh: string;
  labelEn: string;
  laborCny: number;
  rdManhourCny: number;
  directTravelCny: number;
  employeeReimbCny: number;
  totalCny: number;
}

export type CostTrendComparisonMode = 'yoy' | 'mom' | 'single' | 'none';

export interface CostTrendComparison {
  hasData: boolean;
  pointCount: number;
  isDaily: boolean;
  latestPoint: CostTrendPoint | null;
  previousPoint: CostTrendPoint | null;
  priorYearPoint: CostTrendPoint | null;
  comparisonMode: CostTrendComparisonMode;
  comparisonLabelMonth: string | null;
  comparisonPct: number | null;
  comparisonDeltaCny: number | null;
  momPct: number | null;
  momDeltaCny: number | null;
  periodTotalCny: number;
  periodAverageCny: number;
  vsAveragePct: number | null;
  vsAverageDeltaCny: number | null;
}

const round1 = (value: number) => Math.round(value * 10) / 10;
const round2 = (value: number) => Math.round(value * 100) / 100;

export function getCostPointCategoryValue(
  point: CostTrendPoint,
  categoryKey: PeopleCostCategoryKey,
): number {
  switch (categoryKey) {
    case 'labor':
      return point.laborCny;
    case 'rd_manhour':
      return point.rdManhourCny;
    case 'direct_pay':
      return point.directTravelCny;
    case 'employee_reimb':
      return point.employeeReimbCny;
  }
}

export function filterPeopleCostTrendPoints(
  points: readonly PeopleCostMonthlyPoint[],
  activeCategories: ReadonlySet<PeopleCostCategoryKey>,
): CostTrendPoint[] {
  const hasLabor = activeCategories.has('labor');
  const hasRd = activeCategories.has('rd_manhour');
  const hasDirect = activeCategories.has('direct_pay');
  const hasReimb = activeCategories.has('employee_reimb');

  return points.map((pt) => {
    const laborCny = hasLabor ? pt.laborCny : 0;
    const rdManhourCny = hasRd ? pt.rdManhourCny : 0;
    const directTravelCny = hasDirect ? pt.directTravelCny : 0;
    const employeeReimbCny = hasReimb ? pt.employeeReimbCny : 0;
    const totalCny = round2(laborCny + rdManhourCny + directTravelCny + employeeReimbCny);
    return {
      month: pt.month,
      labelZh: pt.labelZh,
      labelEn: pt.labelEn,
      laborCny,
      rdManhourCny,
      directTravelCny,
      employeeReimbCny,
      totalCny,
    };
  });
}

export function getPriorYearPeriodKey(periodKey: string): string | null {
  const match = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/.exec(periodKey.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = match[2]!;
  const day = match[3];
  if (!Number.isFinite(year) || year <= 1) return null;
  const prevYear = String(year - 1).padStart(4, '0');
  if (!day) return `${prevYear}-${month}`;
  const adjustedDay = month === '02' && day === '29' ? '28' : day;
  return `${prevYear}-${month}-${adjustedDay}`;
}

export function computeCostTrendComparison(
  points: readonly CostTrendPoint[],
  historicalPoints?: readonly CostTrendPoint[],
): CostTrendComparison {
  if (points.length === 0) {
    return {
      hasData: false,
      pointCount: 0,
      isDaily: false,
      latestPoint: null,
      previousPoint: null,
      priorYearPoint: null,
      comparisonMode: 'none',
      comparisonLabelMonth: null,
      comparisonPct: null,
      comparisonDeltaCny: null,
      momPct: null,
      momDeltaCny: null,
      periodTotalCny: 0,
      periodAverageCny: 0,
      vsAveragePct: null,
      vsAverageDeltaCny: null,
    };
  }

  const latestPoint = points[points.length - 1]!;
  const previousPoint = points.length >= 2 ? points[points.length - 2]! : null;
  const isDaily = latestPoint.month.length === 10;

  const periodTotalCny = round2(points.reduce((sum, pt) => sum + pt.totalCny, 0));
  const periodAverageCny = round2(periodTotalCny / points.length);
  const vsAverageDeltaCny = round2(latestPoint.totalCny - periodAverageCny);
  const vsAveragePct =
    periodAverageCny > 0 ? round1(((latestPoint.totalCny - periodAverageCny) / periodAverageCny) * 100) : null;

  const momDeltaCny = previousPoint ? round2(latestPoint.totalCny - previousPoint.totalCny) : null;
  const momPct =
    previousPoint && previousPoint.totalCny > 0
      ? round1(((latestPoint.totalCny - previousPoint.totalCny) / previousPoint.totalCny) * 100)
      : null;

  const priorYearKey = getPriorYearPeriodKey(latestPoint.month);
  let priorYearPoint: CostTrendPoint | null = null;
  if (priorYearKey) {
    priorYearPoint =
      historicalPoints?.find((pt) => pt.month === priorYearKey) ??
      points.find((pt) => pt.month === priorYearKey) ??
      null;
  }

  if (priorYearPoint) {
    const yoyDelta = round2(latestPoint.totalCny - priorYearPoint.totalCny);
    const yoyPct =
      priorYearPoint.totalCny > 0
        ? round1(((latestPoint.totalCny - priorYearPoint.totalCny) / priorYearPoint.totalCny) * 100)
        : null;
    return {
      hasData: true,
      pointCount: points.length,
      isDaily,
      latestPoint,
      previousPoint,
      priorYearPoint,
      comparisonMode: 'yoy',
      comparisonLabelMonth: priorYearPoint.month,
      comparisonPct: yoyPct,
      comparisonDeltaCny: yoyDelta,
      momPct,
      momDeltaCny,
      periodTotalCny,
      periodAverageCny,
      vsAveragePct,
      vsAverageDeltaCny,
    };
  }

  if (previousPoint) {
    return {
      hasData: true,
      pointCount: points.length,
      isDaily,
      latestPoint,
      previousPoint,
      priorYearPoint: null,
      comparisonMode: 'mom',
      comparisonLabelMonth: previousPoint.month,
      comparisonPct: momPct,
      comparisonDeltaCny: momDeltaCny,
      momPct,
      momDeltaCny,
      periodTotalCny,
      periodAverageCny,
      vsAveragePct,
      vsAverageDeltaCny,
    };
  }

  return {
    hasData: true,
    pointCount: points.length,
    isDaily,
    latestPoint,
    previousPoint: null,
    priorYearPoint: null,
    comparisonMode: 'single',
    comparisonLabelMonth: null,
    comparisonPct: null,
    comparisonDeltaCny: null,
    momPct: null,
    momDeltaCny: null,
    periodTotalCny,
    periodAverageCny,
    vsAveragePct,
    vsAverageDeltaCny,
  };
}

export function computeNiceAxisScale(maxValue: number): { top: number; ticks: number[] } {
  const safeMax = Math.max(maxValue, 1);
  const magnitude = 10 ** Math.floor(Math.log10(safeMax / 4));
  for (const factor of [1, 2, 2.5, 5, 10]) {
    const step = factor * magnitude;
    const rows = Math.ceil(safeMax / step);
    if (rows <= 4) {
      const top = Number((rows * step).toPrecision(12));
      const ticks = Array.from({ length: rows + 1 }, (_, i) => Number((i * step).toPrecision(12)));
      return { top, ticks };
    }
  }
  return { top: safeMax, ticks: [0, safeMax] };
}
