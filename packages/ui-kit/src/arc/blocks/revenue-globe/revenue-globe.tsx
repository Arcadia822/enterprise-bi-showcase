"use client";

import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { motion, useMotionValue, useReducedMotion, useSpring } from "motion/react";
import { motionTokens } from "../../lib/motion-tokens";
import { obfuscateMoney, obfuscateNumber } from "../../../lib/privacy-obfuscation";
import {
  DEFAULT_GLOBE_DATASET,
  formatCompact,
  formatInt,
  formatMoney,
  resolveCurrencySymbol,
  type GlobeCurrencyConfig,
  type RevenueGlobeDataset,
  type Snapshot,
} from "./globe-data";
import { GlobeEngine, type Focus } from "./globe-engine";
import styles from "./revenue-globe.module.css";

export type {
  City,
  CreateGlobeDatasetOptions,
  GlobeCompactUnitConfig,
  GlobeCurrencyConfig,
  GlobeDay,
  RegionId,
  RegionItem,
  RevenueGlobeDataset,
  Snapshot,
  Tx,
} from "./globe-data";
export { DEFAULT_GLOBE_DATASET, createGlobeDataset, formatCompact, formatMoney, resolveCurrencySymbol } from "./globe-data";

export interface RevenueGlobeLabels {
  readonly summaryMetricNoun?: string;
  readonly summaryCountUnit?: string;
  readonly kpiLabel?: string;
  readonly countLabel?: string;
  readonly recentWindowLabel?: string;
  readonly tipAmountLabel?: string;
  readonly tipCountLabel?: string;
  readonly tableAmountLabel?: string;
  readonly tableCountLabel?: string;
}

export interface RevenueGlobeProps {
  locale?: "zh" | "en";
  title?: string;
  labels?: RevenueGlobeLabels;
  currencyConfig?: GlobeCurrencyConfig;
  headerExtra?: ReactNode;
  masked?: boolean;
  className?: string;
  dataset?: RevenueGlobeDataset;
}

const { spring, duration } = motionTokens;
const TIP_WIDTH = 216;
const percent = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0);

function Stat({
  label,
  value,
  prefix,
  sensitive,
  masked,
}: {
  label: string;
  value: number;
  prefix?: string;
  sensitive?: boolean;
  masked?: boolean;
}) {
  const hideAmount = Boolean(masked && (sensitive ?? Boolean(prefix)));
  const shownValue = hideAmount ? obfuscateNumber(Math.round(value), 0) : value;
  const formatted = (prefix ?? "") + formatInt(Math.round(shownValue));
  return (
    <div className={styles.stat}>
      <span className={styles.statLabel}>{label}</span>
      <span className={styles.statValue} data-pii={hideAmount ? "money" : undefined}>
        <span className={styles.ticker}>{formatted}</span>
      </span>
    </div>
  );
}

function Tip({
  city,
  snapshot,
  dataset,
  locale,
  masked,
  labels,
  currencyConfig,
}: {
  city: number;
  snapshot: Snapshot;
  dataset: RevenueGlobeDataset;
  locale: "zh" | "en";
  masked?: boolean;
  labels?: RevenueGlobeLabels;
  currencyConfig?: GlobeCurrencyConfig;
}) {
  const isZh = locale === "zh";
  const info = dataset.cities[city];
  const cityName = isZh ? info.nameZh : info.name;
  const regionLabel =
    city === dataset.hqIndex
      ? isZh
        ? info.nameZh
        : "Headquarters"
      : isZh
        ? dataset.regions[info.region].nameZh
        : dataset.regions[info.region].name;

  return (
    <>
      <div className={styles.tipHead}>
        <span className={styles.tipName}>{cityName}</span>
        <span className={styles.tipMeta}>{regionLabel}</span>
      </div>
      <dl className={styles.tipStats}>
        <div>
          <dt>{labels?.tipAmountLabel ?? (isZh ? "累计总额" : "YTD Total")}</dt>
          <dd data-pii={masked ? "money" : undefined}>
            {masked
              ? obfuscateMoney(formatMoney(snapshot.cityRevenue[city], currencyConfig), false)
              : formatMoney(snapshot.cityRevenue[city], currencyConfig)}
          </dd>
        </div>
        <div>
          <dt>{labels?.tipCountLabel ?? (isZh ? "记录笔数" : "Transactions")}</dt>
          <dd>{formatInt(snapshot.cityCount[city])}</dd>
        </div>
        <div>
          <dt>{isZh ? "占比" : "Share"}</dt>
          <dd>{(snapshot.total > 0 ? (snapshot.cityRevenue[city] / snapshot.total) * 100 : 0).toFixed(1)}%</dd>
        </div>
      </dl>
    </>
  );
}

export function RevenueGlobe({
  locale = "zh",
  title,
  labels,
  currencyConfig,
  headerExtra,
  masked = false,
  className,
  dataset = DEFAULT_GLOBE_DATASET,
}: RevenueGlobeProps) {
  const isZh = locale === "zh";
  const reduce = !!useReducedMotion();
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const snapshot = useMemo(() => dataset.snapshotAt(dataset.nowSeconds), [dataset]);
  const [focus, setFocus] = useState<Focus>(null);
  const [tip, setTip] = useState<{ city: number | null; shown: boolean }>({ city: null, shown: false });
  const [announcement, setAnnouncement] = useState("");
  const forecast = useMemo(() => dataset.day().forecast, [dataset]);

  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<GlobeEngine | null>(null);

  const anchorX = useMotionValue(0);
  const anchorY = useMotionValue(0);
  const tipX = useSpring(anchorX, spring.responsive);
  const tipY = useSpring(anchorY, spring.responsive);

  useEffect(() => {
    const canvas = canvasRef.current,
      host = hostRef.current;
    if (!canvas || !host) return;
    let lastTip = { city: null as number | null, shown: false };

    const engine = new GlobeEngine(canvas, host, reduce, {
      focus: (next) => {
        setFocus(next);
        setAnnouncement(
          !next
            ? isZh
              ? "已取消选中区域"
              : "Selection cleared"
            : next.kind === "city"
              ? `${isZh ? "已定位到" : "Camera on"} ${isZh ? dataset.cities[next.index].nameZh : dataset.cities[next.index].name}`
              : `${isZh ? "已定位到" : "Camera on"} ${isZh ? dataset.regions[next.index].nameZh : dataset.regions[next.index].name}`,
        );
      },
      hover: () => {},
      anchor: (city, x, y, shown) => {
        const width = host.clientWidth;
        const nextX = Math.min(Math.max(x, TIP_WIDTH / 2 + 12), width - TIP_WIDTH / 2 - 12);
        const nextY = Math.max(y, 132);
        const appearing = shown && (!lastTip.shown || lastTip.city === null);
        if (appearing) {
          anchorX.jump(nextX);
          anchorY.jump(nextY);
          tipX.jump(nextX);
          tipY.jump(nextY);
        } else if (shown) {
          anchorX.set(nextX);
          anchorY.set(nextY);
        }
        if (city !== lastTip.city || shown !== lastTip.shown) {
          lastTip = { city, shown };
          setTip(lastTip);
        }
      },
    }, locale, dataset);
    engineRef.current = engine;
    return () => {
      engine.destroy();
      engineRef.current = null;
    };
  }, [reduce, anchorX, anchorY, tipX, tipY, isZh, locale, dataset]);

  const engine = () => engineRef.current;
  const select = (next: Focus) => engine()?.select(next);
  const isFocused = (kind: "city" | "region", index: number) => focus?.kind === kind && focus.index === index;

  const onGlobeKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [1, 0],
      ArrowRight: [-1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    };
    if (event.key in moves) {
      engine()?.nudge(...moves[event.key]);
      event.preventDefault();
    } else if (event.key === "Escape") engine()?.clearFocus();
  };

  const tipCity = tip.city;
  const leader = snapshot.top[0];
  const leaderName = leader !== undefined && dataset.cities[leader]
    ? (isZh ? dataset.cities[leader].nameZh : dataset.cities[leader].name)
    : "";
  const summaryNoun = labels?.summaryMetricNoun ?? (isZh ? "累计" : "total");
  const summaryUnit = labels?.summaryCountUnit ?? (isZh ? "笔" : "records");
  const currencySymbol = resolveCurrencySymbol(currencyConfig);
  const summary = isZh
    ? `${dataset.dateLabelZh} ${summaryNoun} ${formatMoney(snapshot.total, currencyConfig)}，共 ${formatInt(snapshot.count)} ${summaryUnit}。${dataset.regions.map((region, r) => `${region.nameZh} ${formatCompact(snapshot.regions[r], "zh", currencyConfig)}`).join("，")}。最高城市：${leaderName}。`
    : `${dataset.dateLabelEn} ${summaryNoun} ${formatMoney(snapshot.total, currencyConfig)} from ${formatInt(snapshot.count)} ${summaryUnit}. ${dataset.regions.map((region, r) => `${region.name} ${formatCompact(snapshot.regions[r], "en", currencyConfig)}`).join(", ")}. ${leaderName} leads.`;

  return (
    <section className={`${styles.root}${className ? ` ${className}` : ""}`} data-bi-panel="true" aria-labelledby={`${uid}-title`}>
      <header className={styles.header}>
        <div className={styles.heading}>
          <h2 id={`${uid}-title`} className={styles.title}>
            {title ?? (isZh ? "全球区域分布" : "Global Distribution")}
          </h2>
        </div>
        <div className={styles.headerRight}>
          <p className={styles.meta}>{isZh ? dataset.dateLabelZh : dataset.dateLabelEn}</p>
          {headerExtra}
        </div>
      </header>

      <div className={styles.stage}>
        <div className={styles.viz}>
          <div
            ref={hostRef}
            className={styles.globe}
            role="region"
            aria-roledescription="interactive globe"
            aria-label={isZh ? "全球分布地球视图，支持拖拽或方向键旋转" : "Distribution globe. Arrow keys spin it, Escape clears the selection."}
            aria-describedby={`${uid}-summary`}
            tabIndex={0}
            onKeyDown={onGlobeKey}
          >
            <canvas ref={canvasRef} className={styles.canvas} aria-hidden="true" />
            <motion.div
              className={styles.tip}
              style={{ x: tipX, y: tipY, width: TIP_WIDTH }}
              initial={false}
              animate={tip.shown && tipCity !== null ? { opacity: 1, scale: 1 } : { opacity: 0, scale: 0.96 }}
              transition={reduce ? { duration: 0 } : { opacity: { duration: duration.fast }, scale: spring.snappy }}
              aria-hidden="true"
            >
              {tipCity !== null && (
                <Tip
                  city={tipCity}
                  snapshot={snapshot}
                  dataset={dataset}
                  locale={locale}
                  masked={masked}
                  labels={labels}
                  currencyConfig={currencyConfig}
                />
              )}
            </motion.div>
            <p id={`${uid}-summary`} className={styles.srOnly}>
              {summary}
            </p>
          </div>
        </div>

        <aside className={styles.panel} aria-label={isZh ? "核心指标" : "Key numbers"}>
          <div className={styles.kpi}>
            <span className={styles.kpiLabel}>{labels?.kpiLabel ?? (isZh ? "本年累计" : "YTD Total")}</span>
            <span className={styles.kpiValue} data-pii={masked ? "money" : undefined}>
              <span className={styles.ticker}>
                {masked
                  ? obfuscateMoney(formatMoney(snapshot.total, currencyConfig), false)
                  : formatMoney(snapshot.total, currencyConfig)}
              </span>
            </span>
            <div className={styles.stats}>
              <Stat label={labels?.countLabel ?? (isZh ? "记录笔数" : "Transactions")} value={snapshot.count} />
              <Stat
                label={labels?.recentWindowLabel ?? (isZh ? "最近周期" : "Recent Window")}
                value={snapshot.lastHour}
                prefix={currencySymbol}
                sensitive
                masked={masked}
              />
            </div>
          </div>

          <div className={styles.group}>
            <div className={styles.groupHead}>
              <h3>{isZh ? "大区分布" : "Regions"}</h3>
              <span>{isZh ? "占比达成" : "Share of YTD"}</span>
            </div>
            <ul className={styles.list}>
              {dataset.regions.map((region, r) => {
                const value = snapshot.regions[r];
                const scaleX = Math.min(1, forecast[r] > 0 ? value / forecast[r] : 0);
                return (
                  <li key={region.id}>
                    <button
                      type="button"
                      className={styles.row}
                      aria-pressed={isFocused("region", r)}
                      onClick={() => select({ kind: "region", index: r })}
                    >
                      <span className={styles.rowHead}>
                        <span className={styles.rowName}>
                          {isZh ? region.nameZh : region.name}
                          <span className={styles.rowMeta}>
                            {isZh ? `预测达成 ${percent(value, forecast[r])}%` : `${percent(value, forecast[r])}% of forecast`}
                          </span>
                        </span>
                        <span className={styles.rowValue} data-pii={masked ? "money" : undefined}>
                          <span className={styles.ticker}>
                            {masked
                              ? obfuscateMoney(formatMoney(value, currencyConfig), false)
                              : formatMoney(value, currencyConfig)}
                          </span>
                        </span>
                      </span>
                      <span className={styles.bar} aria-hidden="true">
                        <span className={styles.track}>
                          <span className={styles.fill} style={{ transform: `scaleX(${scaleX})` }} />
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>

          <div className={styles.group}>
            <div className={styles.groupHead}>
              <h3>{isZh ? "重点城市" : "Top cities"}</h3>
              <span>{isZh ? "累计" : "YTD"}</span>
            </div>
            <ol className={styles.list}>
              {snapshot.top.map((i) => (
                <li key={i}>
                  <button
                    type="button"
                    className={`${styles.row} ${styles.cityRow}`}
                    aria-pressed={isFocused("city", i)}
                    onClick={() => select({ kind: "city", index: i })}
                    onFocus={() => engine()?.peek(i)}
                    onBlur={() => engine()?.peek(null)}
                    onPointerMove={() => engine()?.peek(i)}
                    onPointerLeave={() => engine()?.peek(null)}
                  >
                    <span className={styles.rowName}>
                      {isZh ? dataset.cities[i].nameZh : dataset.cities[i].name}
                      <span className={styles.rowMeta}>{isZh ? dataset.cities[i].countryZh : dataset.cities[i].country}</span>
                    </span>
                    <span className={styles.rowValue} data-pii={masked ? "money" : undefined}>
                      <span className={styles.ticker}>
                        {masked
                          ? obfuscateMoney(formatMoney(snapshot.cityRevenue[i], currencyConfig), false)
                          : formatMoney(snapshot.cityRevenue[i], currencyConfig)}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ol>
          </div>
        </aside>
      </div>

      <p className={styles.srOnly} aria-live="polite">
        {announcement}
      </p>
      <div className={styles.srOnly}>
        <table>
          <caption>{isZh ? `${dataset.dateLabelZh}城市汇总` : `${dataset.dateLabelEn} totals by city`}</caption>
          <thead>
            <tr>
              <th scope="col">{isZh ? "城市" : "City"}</th>
              <th scope="col">{isZh ? "区域" : "Region"}</th>
              <th scope="col">{labels?.tableAmountLabel ?? (isZh ? "金额" : "Amount")}</th>
              <th scope="col">{labels?.tableCountLabel ?? (isZh ? "笔数" : "Count")}</th>
            </tr>
          </thead>
          <tbody>
            {dataset.cities.map((city, i) => (
              <tr key={city.name}>
                <th scope="row">{isZh ? city.nameZh : city.name}</th>
                <td>{isZh ? dataset.regions[city.region].nameZh : dataset.regions[city.region].name}</td>
                <td>{formatMoney(snapshot.cityRevenue[i], currencyConfig)}</td>
                <td>{formatInt(snapshot.cityCount[i])}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export default RevenueGlobe;
