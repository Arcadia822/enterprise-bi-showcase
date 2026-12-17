"use client";

import {
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import styles from "./horizontal-bar-chart.module.css";

export interface HorizontalBarDatum {
  key: string;
  label: string;
  value: number;
  formattedValue?: string;
  meta?: string;
  leading?: ReactNode;
  color?: string;
  tone?: "default" | "positive" | "warning" | "danger";
  interactive?: boolean;
  dataEntityLink?: string;
}

export interface HorizontalBarChartProps {
  data: HorizontalBarDatum[];
  label: string;
  period?: string;
  averageLabel?: string;
  categoryLabel?: string;
  valueLabel?: string;
  showAverage?: boolean;
  formatValue?: (value: number) => string;
  onBarClick?: (datum: HorizontalBarDatum) => void;
  emptyLabel?: string;
  labelWidth?: number;
  className?: string;
}

const grouped = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });

export function HorizontalBarChart({
  data,
  label,
  period,
  averageLabel = "Average",
  categoryLabel = "Category",
  valueLabel = "Value",
  showAverage = true,
  formatValue = (v) => grouped.format(v),
  onBarClick,
  emptyLabel = "No data",
  labelWidth,
  className,
}: HorizontalBarChartProps) {
  const titleId = useId();
  const listRef = useRef<HTMLUListElement>(null);
  const [activeKey, setActiveKey] = useState<string | null>(null);

  const stats = useMemo(() => {
    if (data.length === 0) {
      return { min: 0, max: 1, span: 1, average: 0, hasNegative: false };
    }
    let min = 0;
    let max = 0;
    let sum = 0;
    for (const item of data) {
      if (item.value < min) min = item.value;
      if (item.value > max) max = item.value;
      sum += item.value;
    }
    const span = max - min > 0 ? max - min : 1;
    return {
      min,
      max,
      span,
      average: sum / data.length,
      hasNegative: min < 0,
    };
  }, [data]);

  const zeroPct = stats.hasNegative ? ((0 - stats.min) / stats.span) * 100 : 0;
  const avgPct = Math.max(0, Math.min(100, ((stats.average - stats.min) / stats.span) * 100));
  const showAvgIndicator = showAverage && data.length >= 2;

  const onRowKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const buttons = Array.from(
      listRef.current?.querySelectorAll<HTMLButtonElement>("button[data-hbar-row]") ?? [],
    );
    if (buttons.length === 0) return;
    const currentPos = buttons.indexOf(event.currentTarget);
    const pos = currentPos >= 0 ? currentPos : index;
    const last = buttons.length - 1;
    let next = -1;
    if (event.key === "ArrowDown") next = Math.min(last, pos + 1);
    else if (event.key === "ArrowUp") next = Math.max(0, pos - 1);
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = last;
    if (next < 0) return;
    event.preventDefault();
    buttons[next]?.focus();
  };

  const hasLeading = useMemo(
    () => data.some((item) => Boolean(item.leading)),
    [data],
  );

  const resolvedLabelWidth =
    typeof labelWidth === "number" && Number.isFinite(labelWidth) && labelWidth > 0
      ? labelWidth
      : undefined;

  const figureStyle =
    resolvedLabelWidth !== undefined
      ? ({ "--hbar-label-width": `${resolvedLabelWidth}px` } as CSSProperties)
      : undefined;

  const listContent = (
    <ul
      ref={listRef}
      className={styles.list}
      data-hovering={activeKey !== null ? "true" : undefined}
      onPointerLeave={() => setActiveKey(null)}
    >
      {data.map((item, idx) => {
        const clickable = Boolean(onBarClick) && item.interactive !== false;
        const primaryText = item.formattedValue ?? formatValue(item.value);
        const isActive = activeKey === item.key;

        let barLeftPct = 0;
        let barWidthPct = 0;
        if (stats.hasNegative) {
          if (item.value >= 0) {
            barLeftPct = zeroPct;
            barWidthPct = item.value > 0 ? Math.max(1.5, (item.value / stats.span) * 100) : 0;
          } else {
            const rawWidth = Math.max(1.5, (Math.abs(item.value) / stats.span) * 100);
            barWidthPct = Math.min(zeroPct, rawWidth);
            barLeftPct = Math.max(0, zeroPct - barWidthPct);
          }
        } else {
          barLeftPct = 0;
          barWidthPct = item.value > 0 ? Math.max(1.5, (item.value / stats.span) * 100) : 0;
        }

        const resolvedTone =
          item.tone && item.tone !== "default"
            ? item.tone
            : item.value < 0
              ? "danger"
              : undefined;

        const barStyle: CSSProperties = {
          left: `${barLeftPct.toFixed(2)}%`,
          width: `${Math.min(100 - barLeftPct, barWidthPct).toFixed(2)}%`,
          ...(item.color ? ({ "--hbar-fill": item.color } as CSSProperties) : {}),
        };

        const rowInner = (
          <>
            <span className={styles.labelCell}>
              {item.leading ? <span className={styles.leading}>{item.leading}</span> : null}
              <span className={styles.labelText} title={item.label}>
                {item.label}
              </span>
            </span>
            <span className={styles.trackCell} aria-hidden="true">
              <span className={styles.track}>
                {barWidthPct > 0 && (
                  <span
                    className={styles.bar}
                    data-tone={resolvedTone}
                    style={barStyle}
                  />
                )}
              </span>
              {stats.hasNegative && (
                <span className={styles.zeroLine} style={{ left: `${zeroPct.toFixed(2)}%` }} />
              )}
              {showAvgIndicator && (
                <span className={styles.avgLine} style={{ left: `${avgPct.toFixed(2)}%` }} />
              )}
            </span>
            <span className={styles.valueCell}>
              <span className={styles.primaryValue}>{primaryText}</span>
              {item.meta ? (
                <>
                  <span className={styles.metaSep} aria-hidden="true">·</span>
                  <span className={styles.metaText}>{item.meta}</span>
                </>
              ) : null}
            </span>
          </>
        );

        const rowAriaLabel = item.meta
          ? `${item.label}: ${primaryText}, ${item.meta}`
          : `${item.label}: ${primaryText}`;

        return (
          <li key={item.key} className={styles.item}>
            {clickable ? (
              <button
                type="button"
                className={styles.row}
                data-hbar-row={item.key}
                data-interactive="true"
                data-active={isActive ? "true" : undefined}
                data-entity-link={item.dataEntityLink}
                aria-label={rowAriaLabel}
                onPointerEnter={() => setActiveKey(item.key)}
                onFocus={() => setActiveKey(item.key)}
                onBlur={() => setActiveKey((prev) => (prev === item.key ? null : prev))}
                onClick={() => onBarClick?.(item)}
                onKeyDown={(event) => onRowKeyDown(event, idx)}
              >
                {rowInner}
              </button>
            ) : (
              <div
                className={styles.row}
                data-hbar-row={item.key}
                data-active={isActive ? "true" : undefined}
                onPointerEnter={() => setActiveKey(item.key)}
              >
                {rowInner}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );

  return (
    <figure
      className={[styles.figure, className].filter(Boolean).join(" ")}
      style={figureStyle}
      aria-labelledby={titleId}
      data-orientation="horizontal"
      data-has-leading={hasLeading ? "true" : undefined}
    >
      <figcaption id={titleId} className={styles.srOnly}>
        {period ? `${label}, ${period}` : label}
      </figcaption>

      {(showAvgIndicator || period) && data.length > 0 && (
        <div className={styles.header}>
          {showAvgIndicator ? (
            <span className={styles.avgSummary}>
              <span className={styles.avgRuleKey} aria-hidden="true" />
              <span>{averageLabel}</span>
              <span className={styles.avgValue}>{formatValue(stats.average)}</span>
            </span>
          ) : (
            <span />
          )}
          {period ? <span className={styles.period}>{period}</span> : null}
        </div>
      )}

      {data.length === 0 ? (
        <p className={styles.empty}>{emptyLabel}</p>
      ) : (
        listContent
      )}

      {data.length > 0 && (
        <div className={styles.srOnly}>
          <table>
            <caption>{period ? `${label}, ${period}` : label}</caption>
            <thead>
              <tr>
                <th scope="col">{categoryLabel}</th>
                <th scope="col">{valueLabel}</th>
              </tr>
            </thead>
            <tbody>
              {data.map((item) => (
                <tr key={item.key}>
                  <th scope="row">{item.label}</th>
                  <td>
                    {item.formattedValue ?? formatValue(item.value)}
                    {item.meta ? ` (${item.meta})` : ""}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </figure>
  );
}

export default HorizontalBarChart;
