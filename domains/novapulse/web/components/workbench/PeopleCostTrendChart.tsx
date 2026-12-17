import {
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from 'react';
import { EmptyState } from '@local-bi/ui-kit/arc/empty-state/empty-state.tsx';
import {
  LineChart,
  type LineChartDatum,
  type LineChartSeries,
} from '@local-bi/ui-kit/arc/line-chart/line-chart.tsx';
import type { PeopleCostCategoryKey } from '../../data/types.ts';
import {
  computeCostTrendComparison,
  computeNiceAxisScale,
  getCostPointCategoryValue,
  type CostTrendPoint,
} from '../../lib/people-cost-trend.ts';
import styles from './PeopleCostTrendChart.module.css';

export type PeopleCostTrendView = 'stacked' | 'trend';

export interface PeopleCostTrendCategoryDef {
  key: PeopleCostCategoryKey;
  label: string;
  color: string;
}

export interface PeopleCostTrendChartProps {
  points: readonly CostTrendPoint[];
  historicalPoints?: readonly CostTrendPoint[];
  categories: readonly PeopleCostTrendCategoryDef[];
  view: PeopleCostTrendView;
  locale: 'zh' | 'en';
  formatValue: (value: number) => string;
  formatMonth: (ym: string) => string;
  formatDate: (ymd: string) => string;
  emptyLabel: string;
  height?: number;
  compact?: boolean;
}

const PLOT_TOP = 24;
const DEFAULT_PLOT_WIDTH = 640;

function formatSignedPercent(value: number): string {
  const sign = value > 0 ? '+' : value < 0 ? '−' : '';
  return `${sign}${Math.abs(value).toFixed(1)}%`;
}

function formatSignedMoney(value: number, formatValue: (v: number) => string): string {
  if (Math.abs(value) < 0.005) return formatValue(0);
  const sign = value > 0 ? '+' : '−';
  return `${sign}${formatValue(Math.abs(value))}`;
}

function deltaTone(value: number | null): 'up' | 'down' | 'flat' {
  if (value === null || Math.abs(value) < 0.05) return 'flat';
  return value > 0 ? 'up' : 'down';
}

function roundedTopRectPath(x: number, y: number, w: number, h: number, radius: number): string {
  if (w <= 0 || h <= 0) return '';
  const r = Math.min(radius, w / 2, h);
  const f = (n: number) => n.toFixed(2);
  return `M${f(x)} ${f(y + h)}V${f(y + r)}A${f(r)} ${f(r)} 0 0 1 ${f(x + r)} ${f(y)}H${f(x + w - r)}A${f(r)} ${f(r)} 0 0 1 ${f(x + w)} ${f(y + r)}V${f(y + h)}Z`;
}

export function PeopleCostTrendChart({
  points,
  historicalPoints,
  categories,
  view,
  locale,
  formatValue,
  formatMonth,
  formatDate,
  emptyLabel,
  height = 240,
  compact = false,
}: PeopleCostTrendChartProps) {
  const isZh = locale === 'zh';
  const txt = (zh: string, en: string) => (isZh ? zh : en);
  const uid = useId();
  const plotRef = useRef<HTMLDivElement>(null);
  const [plotWidth, setPlotWidth] = useState(DEFAULT_PLOT_WIDTH);
  const [hiddenKeys, setHiddenKeys] = useState<string[]>([]);
  const [activeIndex, setActiveIndex] = useState<number | null>(null);

  const categorySignature = categories.map((c) => c.key).join('|');
  const [prevCategorySig, setPrevCategorySig] = useState(categorySignature);
  if (prevCategorySig !== categorySignature) {
    setPrevCategorySig(categorySignature);
    const validHidden = hiddenKeys.filter((k) => categories.some((c) => c.key === k));
    if (categories.length <= 1 || (categories.length > 0 && validHidden.length >= categories.length)) {
      setHiddenKeys([]);
    } else if (validHidden.length !== hiddenKeys.length) {
      setHiddenKeys(validHidden);
    }
  }

  const effectiveHiddenKeys = useMemo(
    () => (categories.length <= 1 ? [] : hiddenKeys.filter((k) => categories.some((c) => c.key === k))),
    [categories, hiddenKeys],
  );

  const visibleCategories = useMemo(
    () => categories.filter((c) => !effectiveHiddenKeys.includes(c.key)),
    [categories, effectiveHiddenKeys],
  );

  const visiblePoints = useMemo<CostTrendPoint[]>(() => {
    const visibleSet = new Set(visibleCategories.map((c) => c.key));
    return points.map((pt) => {
      const laborCny = visibleSet.has('labor') ? pt.laborCny : 0;
      const rdManhourCny = visibleSet.has('rd_manhour') ? pt.rdManhourCny : 0;
      const directTravelCny = visibleSet.has('direct_pay') ? pt.directTravelCny : 0;
      const employeeReimbCny = visibleSet.has('employee_reimb') ? pt.employeeReimbCny : 0;
      return {
        ...pt,
        laborCny,
        rdManhourCny,
        directTravelCny,
        employeeReimbCny,
        totalCny: Math.round((laborCny + rdManhourCny + directTravelCny + employeeReimbCny) * 100) / 100,
      };
    });
  }, [points, visibleCategories]);

  const visibleHistoricalPoints = useMemo<CostTrendPoint[] | undefined>(() => {
    if (!historicalPoints) return undefined;
    const visibleSet = new Set(visibleCategories.map((c) => c.key));
    return historicalPoints.map((pt) => {
      const laborCny = visibleSet.has('labor') ? pt.laborCny : 0;
      const rdManhourCny = visibleSet.has('rd_manhour') ? pt.rdManhourCny : 0;
      const directTravelCny = visibleSet.has('direct_pay') ? pt.directTravelCny : 0;
      const employeeReimbCny = visibleSet.has('employee_reimb') ? pt.employeeReimbCny : 0;
      return {
        ...pt,
        laborCny,
        rdManhourCny,
        directTravelCny,
        employeeReimbCny,
        totalCny: Math.round((laborCny + rdManhourCny + directTravelCny + employeeReimbCny) * 100) / 100,
      };
    });
  }, [historicalPoints, visibleCategories]);

  const comparison = useMemo(
    () => computeCostTrendComparison(visiblePoints, visibleHistoricalPoints),
    [visibleHistoricalPoints, visiblePoints],
  );

  const hasPoints = points.length > 0;
  useLayoutEffect(() => {
    const node = plotRef.current;
    if (!node) return;
    const measure = () => {
      if (node.clientWidth > 0) setPlotWidth(node.clientWidth);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [view, hasPoints]);

  const formatPeriodLong = (key: string) => (key.length === 10 ? formatDate(key) : formatMonth(key));

  const toggleCategory = (key: string) => {
    setHiddenKeys((prev) =>
      prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key],
    );
  };

  const lineSeries = useMemo<LineChartSeries[]>(
    () =>
      categories.map((c) => ({
        key: c.key,
        label: c.label,
        color: c.color,
        area: false,
      })),
    [categories],
  );

  const lineData = useMemo<LineChartDatum[]>(
    () =>
      points.map((pt) => ({
        key: pt.month,
        label: formatPeriodLong(pt.month),
        axisLabel: isZh ? pt.labelZh : pt.labelEn,
        values: {
          labor: pt.laborCny,
          rd_manhour: pt.rdManhourCny,
          direct_pay: pt.directTravelCny,
          employee_reimb: pt.employeeReimbCny,
        },
      })),
    [formatDate, formatMonth, isZh, points],
  );

  const peakTotal = useMemo(
    () => visiblePoints.reduce((max, pt) => Math.max(max, pt.totalCny), 0),
    [visiblePoints],
  );
  const { top, ticks } = useMemo(() => computeNiceAxisScale(peakTotal), [peakTotal]);

  const count = visiblePoints.length;
  const safeActiveIndex = activeIndex !== null && activeIndex < count ? activeIndex : null;
  const activePoint = safeActiveIndex !== null ? visiblePoints[safeActiveIndex]! : null;

  const usableHeight = Math.max(1, height - PLOT_TOP);
  const toY = (value: number) => PLOT_TOP + (1 - Math.min(value, top) / top) * usableHeight;
  const slotWidth = count > 0 ? plotWidth / count : plotWidth;
  const barWidth = Math.max(10, Math.min(44, Math.round(slotWidth * 0.56)));
  const showBarTopLabels = count <= 14 && slotWidth >= 34;

  const axisLabelIndices = useMemo(() => {
    if (count === 0) return new Set<number>();
    const maxLabels = Math.max(2, Math.floor(plotWidth / 64));
    const stride = Math.max(1, Math.ceil(count / maxLabels));
    const indices = new Set<number>();
    for (let i = count - 1; i >= 0; i -= stride) {
      indices.add(i);
    }
    return indices;
  }, [count, plotWidth]);

  const onPlotKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (count === 0) return;
    if (event.key === 'Escape') {
      if (safeActiveIndex !== null) {
        event.preventDefault();
        setActiveIndex(null);
      }
      return;
    }
    const last = count - 1;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex(safeActiveIndex === null ? last : Math.max(0, safeActiveIndex - 1));
    } else if (event.key === 'ArrowRight' || event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex(safeActiveIndex === null ? last : Math.min(last, safeActiveIndex + 1));
    } else if (event.key === 'Home') {
      event.preventDefault();
      setActiveIndex(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      setActiveIndex(last);
    }
  };

  if (points.length === 0) {
    return <EmptyState title={emptyLabel} />;
  }

  const latestLabel = comparison.latestPoint
    ? formatPeriodLong(comparison.latestPoint.month)
    : '—';
  const compareBaseLabel = comparison.comparisonLabelMonth
    ? formatPeriodLong(comparison.comparisonLabelMonth)
    : null;
  const avgLabel = comparison.isDaily
    ? txt('区间日均', 'Daily Avg')
    : txt('区间月均', 'Period Avg');

  const tooltipEstWidth = Math.min(240, Math.max(160, plotWidth - 16));
  const tooltipStyle: CSSProperties | undefined =
    safeActiveIndex !== null && count > 0
      ? (() => {
          const centerX = (safeActiveIndex + 0.5) * slotWidth;
          const rightSide = centerX + barWidth / 2 + 10;
          const leftSide = centerX - barWidth / 2 - 10 - tooltipEstWidth;
          const maxLeft = Math.max(0, plotWidth - tooltipEstWidth);
          let leftPx: number;
          if (rightSide + tooltipEstWidth <= plotWidth) {
            leftPx = rightSide;
          } else if (leftSide >= 0) {
            leftPx = leftSide;
          } else {
            leftPx = Math.max(0, Math.min(maxLeft, centerX - tooltipEstWidth / 2));
          }
          return { left: `${Math.round(leftPx)}px` };
        })()
      : undefined;

  const avgY = comparison.periodAverageCny > 0 ? Math.round(toY(comparison.periodAverageCny)) + 0.5 : null;

  return (
    <div className={styles.root} data-testid="people-cost-trend-body">
      {comparison.hasData && comparison.latestPoint && (
        <div
          className={compact ? `${styles.summaryStrip} ${styles.summaryStripCompact}` : styles.summaryStrip}
          data-testid="people-cost-trend-comparison"
          data-comparison-mode={comparison.comparisonMode}
        >
          <span className={styles.summaryItem}>
            <span>{txt('最新期', 'Latest')} ({latestLabel})</span>
            <span className={styles.summaryValue}>{formatValue(comparison.latestPoint.totalCny)}</span>
          </span>

          {comparison.comparisonMode === 'yoy' && (
            <span className={styles.summaryItem}>
              <span>{txt('同比', 'YoY')}</span>
              <span
                className={styles.summaryDelta}
                data-tone={deltaTone(comparison.comparisonDeltaCny)}
              >
                {comparison.comparisonPct !== null ? formatSignedPercent(comparison.comparisonPct) : '—'}
                {comparison.comparisonDeltaCny !== null
                  ? ` (${formatSignedMoney(comparison.comparisonDeltaCny, formatValue)})`
                  : ''}
              </span>
              {compareBaseLabel && (
                <span className={styles.summarySub}>
                  {txt(`较 ${compareBaseLabel}`, `vs ${compareBaseLabel}`)}
                </span>
              )}
            </span>
          )}

          {comparison.comparisonMode === 'mom' && (
            <span className={styles.summaryItem}>
              <span>{comparison.isDaily ? txt('较前日环比', 'DoD') : txt('较上月环比', 'MoM')}</span>
              <span
                className={styles.summaryDelta}
                data-tone={deltaTone(comparison.comparisonDeltaCny)}
              >
                {comparison.comparisonPct !== null ? formatSignedPercent(comparison.comparisonPct) : '—'}
                {comparison.comparisonDeltaCny !== null
                  ? ` (${formatSignedMoney(comparison.comparisonDeltaCny, formatValue)})`
                  : ''}
              </span>
              {compareBaseLabel && (
                <span className={styles.summarySub}>
                  {txt(`较 ${compareBaseLabel}`, `vs ${compareBaseLabel}`)}
                </span>
              )}
            </span>
          )}

          {comparison.comparisonMode === 'single' && (
            <span className={styles.summaryItem}>
              <span className={styles.summarySub}>
                {txt('单期数据（暂无环比/同比基期）', 'Single period (no prior baseline)')}
              </span>
            </span>
          )}

          <span className={styles.summaryItem}>
            <span>{avgLabel}</span>
            <span className={styles.summaryValue}>{formatValue(comparison.periodAverageCny)}</span>
            {comparison.pointCount >= 2 && comparison.vsAveragePct !== null && (
              <span
                className={styles.summaryDelta}
                data-tone={deltaTone(comparison.vsAverageDeltaCny)}
              >
                {txt('较均值', 'vs avg')} {formatSignedPercent(comparison.vsAveragePct)}
              </span>
            )}
          </span>
        </div>
      )}

      {view === 'trend' ? (
        <div data-testid="people-cost-line-chart">
          <LineChart
            data={lineData}
            series={lineSeries}
            label={txt('月度人力与差旅成本分项趋势', 'Monthly Personnel Cost Category Trends')}
            categoryLabel={comparison.isDaily ? txt('日期', 'Date') : txt('月份', 'Month')}
            height={height}
            legend={categories.length > 1}
            hiddenSeries={effectiveHiddenKeys}
            onHiddenSeriesChange={setHiddenKeys}
            formatValue={(val) => formatValue(val)}
            formatTick={(val) => formatValue(val)}
            emptyLabel={emptyLabel}
          />
        </div>
      ) : (
        <figure
          className={styles.figure}
          aria-labelledby={`${uid}-caption`}
          data-testid="people-cost-stacked-chart"
        >
          <figcaption id={`${uid}-caption`} className={styles.srOnly}>
            {txt('月度人力与差旅成本堆叠构成', 'Monthly Personnel & Travel Cost Composition')}
          </figcaption>

          {categories.length > 1 && (
            <div
              className={styles.legend}
              role="group"
              aria-label={txt('成本科目图例', 'Cost categories')}
            >
              {categories.map((cat) => {
                const shown = !effectiveHiddenKeys.includes(cat.key);
                return (
                  <button
                    key={cat.key}
                    type="button"
                    className={styles.toggle}
                    aria-pressed={shown}
                    onClick={() => toggleCategory(cat.key)}
                    style={{ '--series': cat.color } as CSSProperties}
                  >
                    <span className={styles.swatch} aria-hidden="true" />
                    <span className={styles.toggleLabel}>{cat.label}</span>
                  </button>
                );
              })}
            </div>
          )}

          <div className={styles.chart}>
            <div
              ref={plotRef}
              className={styles.plot}
              style={{ height }}
              role="slider"
              tabIndex={0}
              aria-label={txt(
                '按月查看人力与差旅成本堆叠构成',
                'Explore monthly personnel and travel stacked cost',
              )}
              aria-orientation="horizontal"
              aria-valuemin={1}
              aria-valuemax={Math.max(1, count)}
              aria-valuenow={(safeActiveIndex ?? count - 1) + 1}
              aria-valuetext={
                activePoint
                  ? `${formatPeriodLong(activePoint.month)}: ${formatValue(activePoint.totalCny)}`
                  : `${count} ${comparison.isDaily ? txt('天', 'days') : txt('个月', 'months')}`
              }
              onKeyDown={onPlotKeyDown}
              onFocus={(e) => {
                if (e.currentTarget.matches(':focus-visible') && count > 0) {
                  setActiveIndex((prev) => prev ?? count - 1);
                }
              }}
              onPointerLeave={(e) => {
                if (e.pointerType === 'mouse') setActiveIndex(null);
              }}
              onBlur={() => setActiveIndex(null)}
            >
              <svg
                className={styles.svg}
                width="100%"
                height={height}
                viewBox={`0 0 ${plotWidth} ${height}`}
                aria-hidden="true"
              >
                {ticks
                  .filter((v) => v > 0)
                  .map((v) => {
                    const y = Math.round(toY(v)) + 0.5;
                    return (
                      <line key={v} className={styles.grid} x1={0} x2={plotWidth} y1={y} y2={y} />
                    );
                  })}

                {avgY !== null && count >= 2 && (
                  <line className={styles.avgLine} x1={0} x2={plotWidth} y1={avgY} y2={avgY} />
                )}

                {safeActiveIndex !== null && (
                  <rect
                    className={styles.colWash}
                    x={safeActiveIndex * slotWidth + 2}
                    y={4}
                    width={Math.max(0, slotWidth - 4)}
                    height={Math.max(0, height - 4)}
                    rx={8}
                  />
                )}

                {visiblePoints.map((pt, idx) => {
                  const centerX = (idx + 0.5) * slotWidth;
                  const x = centerX - barWidth / 2;
                  const isActive = safeActiveIndex === idx;
                  const isDimmed = safeActiveIndex !== null && safeActiveIndex !== idx;

                  const nonZeroSegs = visibleCategories
                    .map((cat) => ({
                      cat,
                      value: Math.max(0, getCostPointCategoryValue(pt, cat.key)),
                    }))
                    .filter((item) => item.value > 0);

                  let cumulative = 0;
                  const rects = nonZeroSegs.map((seg, segIdx) => {
                    const bottomY = toY(cumulative);
                    cumulative += seg.value;
                    const topY = toY(cumulative);
                    const rawH = Math.max(0, bottomY - topY);
                    const gap = segIdx > 0 && rawH > 2 ? 1 : 0;
                    const drawH = Math.max(0.5, rawH - gap);
                    const drawY = bottomY - gap - drawH;
                    const isTopmost = segIdx === nonZeroSegs.length - 1;
                    return {
                      key: seg.cat.key,
                      color: seg.cat.color,
                      y: drawY,
                      h: drawH,
                      isTopmost,
                    };
                  });

                  const totalTopY = toY(pt.totalCny);

                  return (
                    <g
                      key={pt.month}
                      className={styles.barGroup}
                      data-month={pt.month}
                      data-active={isActive ? 'true' : undefined}
                      data-dim={isDimmed ? 'true' : undefined}
                    >
                      {rects.map((rect) =>
                        rect.isTopmost ? (
                          <path
                            key={rect.key}
                            className={styles.segment}
                            d={roundedTopRectPath(x, rect.y, barWidth, rect.h, 3)}
                            fill={rect.color}
                          />
                        ) : (
                          <rect
                            key={rect.key}
                            className={styles.segment}
                            x={x}
                            y={rect.y}
                            width={barWidth}
                            height={rect.h}
                            fill={rect.color}
                          />
                        ),
                      )}
                      {pt.totalCny > 0 && (showBarTopLabels || isActive) && (
                        <text
                          className={styles.barTotalLabel}
                          x={centerX}
                          y={Math.max(12, totalTopY - 6)}
                          textAnchor="middle"
                        >
                          {formatValue(pt.totalCny)}
                        </text>
                      )}
                      <rect
                        className={styles.hitRect}
                        x={idx * slotWidth}
                        y={0}
                        width={slotWidth}
                        height={height}
                        onPointerEnter={() => setActiveIndex(idx)}
                        onClick={() => setActiveIndex((prev) => (prev === idx ? null : idx))}
                      />
                    </g>
                  );
                })}

                <line
                  className={styles.baseline}
                  x1={0}
                  x2={plotWidth}
                  y1={height - 0.5}
                  y2={height - 0.5}
                />
              </svg>

              {visibleCategories.length === 0 && (
                <p className={styles.message}>
                  {txt('请选择至少一个成本科目', 'Select at least one cost category')}
                </p>
              )}

              {activePoint && visibleCategories.length > 0 && (
                <div
                  className={styles.tooltip}
                  style={tooltipStyle}
                  role="status"
                  data-testid="people-cost-stacked-tooltip"
                >
                  <div className={styles.tipHeader}>
                    <p className={styles.tipTitle}>{formatPeriodLong(activePoint.month)}</p>
                    <span className={styles.tipTotal}>{formatValue(activePoint.totalCny)}</span>
                  </div>
                  {visibleCategories.map((cat) => {
                    const amount = getCostPointCategoryValue(activePoint, cat.key);
                    const share =
                      activePoint.totalCny > 0 ? (amount / activePoint.totalCny) * 100 : 0;
                    return (
                      <p
                        key={cat.key}
                        className={styles.tipRow}
                        style={{ '--series': cat.color } as CSSProperties}
                      >
                        <span className={styles.tipDot} aria-hidden="true" />
                        <span className={styles.tipName}>{cat.label}</span>
                        <span className={styles.tipAmount}>{formatValue(amount)}</span>
                        <span className={styles.tipShare}>{share.toFixed(1)}%</span>
                      </p>
                    );
                  })}
                </div>
              )}
            </div>

            <div className={styles.gutter} aria-hidden="true">
              {ticks.map((value) => (
                <span
                  key={value}
                  className={styles.tick}
                  style={{ transform: `translateY(${Math.round(toY(value))}px)` }}
                >
                  <span className={styles.tickText}>{formatValue(value)}</span>
                </span>
              ))}
            </div>

            <div className={styles.axis} aria-hidden="true">
              {visiblePoints.map((pt, idx) =>
                axisLabelIndices.has(idx) ? (
                  <span
                    key={pt.month}
                    className={styles.axisLabel}
                    data-active={safeActiveIndex === idx ? 'true' : undefined}
                    style={{ left: `${((idx + 0.5) / count) * 100}%` }}
                  >
                    {isZh ? pt.labelZh : pt.labelEn}
                  </span>
                ) : null,
              )}
            </div>
          </div>

          <div className={styles.srOnly}>
            <table>
              <caption>{txt('月度人力与差旅成本堆叠构成', 'Monthly Personnel & Travel Cost')}</caption>
              <thead>
                <tr>
                  <th scope="col">{comparison.isDaily ? txt('日期', 'Date') : txt('月份', 'Month')}</th>
                  {visibleCategories.map((cat) => (
                    <th key={cat.key} scope="col">
                      {cat.label}
                    </th>
                  ))}
                  <th scope="col">{txt('合计', 'Total')}</th>
                </tr>
              </thead>
              <tbody>
                {visiblePoints.map((pt) => (
                  <tr key={pt.month}>
                    <th scope="row">{formatPeriodLong(pt.month)}</th>
                    {visibleCategories.map((cat) => (
                      <td key={cat.key}>
                        {formatValue(getCostPointCategoryValue(pt, cat.key))}
                      </td>
                    ))}
                    <td>{formatValue(pt.totalCny)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </figure>
      )}
    </div>
  );
}

export default PeopleCostTrendChart;
