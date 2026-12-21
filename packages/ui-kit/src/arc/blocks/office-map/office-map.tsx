"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { X } from "lucide-react";
import { obfuscateMoney } from "../../../lib/privacy-obfuscation";
import {
  MAP_HEIGHT,
  MAP_WIDTH,
  WORLD_LAND_PATHS,
  projectLonLat,
} from "./world-paths";
import styles from "./office-map.module.css";

export type OfficeMacroRegion =
  | "all"
  | "apac"
  | "north_america"
  | "europe"
  | "middle_east"
  | "latam";

export interface OfficeHub {
  readonly id: string;
  readonly cityZh: string;
  readonly cityEn: string;
  readonly countryZh: string;
  readonly countryEn: string;
  readonly macroRegion: Exclude<OfficeMacroRegion, "all">;
  readonly lat: number;
  readonly lon: number;
  readonly isHq?: boolean;
  readonly collectionCny: number;
  readonly spendCny: number;
  readonly projectCount: number;
  readonly txCount: number;
  readonly headcount: number;
}

export interface OfficeMapProps {
  readonly locale?: "zh" | "en";
  readonly title: string;
  readonly subtitle?: string;
  readonly hubs: readonly OfficeHub[];
  readonly masked?: boolean;
  readonly formatAmount?: (amount: number) => string;
  readonly headerExtra?: ReactNode;
  readonly className?: string;
  readonly onSelectHub?: (hub: OfficeHub) => void;
  readonly "data-testid"?: string;
}

const REGION_OPTIONS: readonly {
  readonly id: OfficeMacroRegion;
  readonly zh: string;
  readonly en: string;
}[] = [
  { id: "all", zh: "全球", en: "Global" },
  { id: "apac", zh: "亚太", en: "APAC" },
  { id: "north_america", zh: "北美", en: "N. America" },
  { id: "europe", zh: "欧洲", en: "Europe" },
  { id: "middle_east", zh: "中东", en: "Middle East" },
  { id: "latam", zh: "拉美", en: "LATAM" },
];

const REGION_LABEL_MAP: Record<Exclude<OfficeMacroRegion, "all">, { zh: string; en: string }> = {
  apac: { zh: "亚太", en: "APAC" },
  north_america: { zh: "北美", en: "North America" },
  europe: { zh: "欧洲", en: "Europe" },
  middle_east: { zh: "中东", en: "Middle East" },
  latam: { zh: "拉美", en: "LATAM" },
};

type LabelPlacement = {
  readonly dx: number;
  readonly dy: number;
  readonly anchor: "start" | "middle" | "end";
};

/**
 * Subtle visual de-collision offsets (in 960x440 SVG units) for dense metro clusters
 * so every city dot stays visually distinct and independently hoverable/tappable.
 */
const CITY_DISPLAY_OFFSET: Readonly<Record<string, { readonly dx: number; readonly dy: number }>> = {
  shanghai: { dx: 3.5, dy: -3 },
  hangzhou: { dx: -4.5, dy: 4.5 },
  kuala_lumpur: { dx: -3.5, dy: -4 },
  singapore: { dx: 3.5, dy: 3.5 },
  london: { dx: -5, dy: -3 },
  paris: { dx: -2, dy: 5.5 },
  amsterdam: { dx: 1.5, dy: -5 },
  frankfurt: { dx: 5.5, dy: 2 },
};

function projectHubPoint(hub: Pick<OfficeHub, "id" | "lon" | "lat">): { x: number; y: number } {
  const base = projectLonLat(hub.lon, hub.lat);
  const off = CITY_DISPLAY_OFFSET[hub.id];
  if (!off) return base;
  return { x: base.x + off.dx, y: base.y + off.dy };
}

/**
 * Curated label offsets for dense metropolitan clusters (Western Europe, East Asia,
 * Southeast Asia, Gulf, Northeast NA) so city labels stay crisp and never collide.
 */
const CITY_LABEL_PLACEMENT: Readonly<Record<string, LabelPlacement>> = {
  london: { dx: -8, dy: -4, anchor: "end" },
  amsterdam: { dx: 0, dy: -10, anchor: "middle" },
  frankfurt: { dx: 9, dy: 2, anchor: "start" },
  paris: { dx: -8, dy: 11, anchor: "end" },
  shanghai: { dx: 8, dy: -4, anchor: "start" },
  hangzhou: { dx: -8, dy: 9, anchor: "end" },
  hong_kong: { dx: 8, dy: 8, anchor: "start" },
  tokyo: { dx: 8, dy: 3, anchor: "start" },
  kuala_lumpur: { dx: -8, dy: -4, anchor: "end" },
  singapore: { dx: 8, dy: 9, anchor: "start" },
  riyadh: { dx: -8, dy: 4, anchor: "end" },
  dubai: { dx: 8, dy: 3, anchor: "start" },
  toronto: { dx: -8, dy: -4, anchor: "end" },
  new_york: { dx: 8, dy: 8, anchor: "start" },
  sydney: { dx: -8, dy: 3, anchor: "end" },
};

function resolveLabelPlacement(hubId: string, x: number): LabelPlacement {
  const custom = CITY_LABEL_PLACEMENT[hubId];
  if (custom) return custom;
  if (x > MAP_WIDTH - 105) {
    return { dx: -9, dy: 3, anchor: "end" };
  }
  return { dx: 9, dy: 3, anchor: "start" };
}

function defaultFormatAmount(value: number, locale: "zh" | "en", signed = false): string {
  const abs = Math.abs(value);
  const sign = signed ? (value > 0 ? "+" : value < 0 ? "-" : "") : value < 0 ? "-" : "";
  if (locale === "zh") {
    if (abs >= 1e8) return `${sign}¥${(abs / 1e8).toFixed(2)}亿`;
    if (abs >= 1e4) return `${sign}¥${(abs / 1e4).toFixed(1)}万`;
    return `${sign}¥${Math.round(abs).toLocaleString("zh-CN")}`;
  }
  if (abs >= 1e6) return `${sign}¥${(abs / 1e6).toFixed(2)}M`;
  if (abs >= 1e3) return `${sign}¥${(abs / 1e3).toFixed(1)}K`;
  return `${sign}¥${Math.round(abs).toLocaleString("en-US")}`;
}

export function OfficeMap({
  locale = "zh",
  title,
  subtitle,
  hubs,
  masked = false,
  formatAmount,
  headerExtra,
  className,
  onSelectHub,
  "data-testid": testId = "office-map",
}: OfficeMapProps) {
  const isZh = locale === "zh";
  const [activeRegion, setActiveRegion] = useState<OfficeMacroRegion>("all");
  const [hoveredHubId, setHoveredHubId] = useState<string | null>(null);
  const [pinnedHubId, setPinnedHubId] = useState<string | null>(null);

  const visibleHubs = useMemo(() => {
    const filtered =
      activeRegion === "all"
        ? hubs
        : hubs.filter((h) => h.macroRegion === activeRegion);
    return [...filtered].sort(
      (a, b) =>
        b.collectionCny + b.spendCny - (a.collectionCny + a.spendCny) ||
        b.collectionCny - a.collectionCny ||
        b.projectCount - a.projectCount,
    );
  }, [activeRegion, hubs]);

  useEffect(() => {
    if (hoveredHubId && !visibleHubs.some((h) => h.id === hoveredHubId)) {
      setHoveredHubId(null);
    }
    if (pinnedHubId && !visibleHubs.some((h) => h.id === pinnedHubId)) {
      setPinnedHubId(null);
    }
  }, [hoveredHubId, pinnedHubId, visibleHubs]);

  useEffect(() => {
    if (!pinnedHubId) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setPinnedHubId(null);
        setHoveredHubId(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [pinnedHubId]);

  const activeHubId = hoveredHubId ?? pinnedHubId;
  const activeHub = useMemo(
    () => (activeHubId ? visibleHubs.find((h) => h.id === activeHubId) ?? null : null),
    [activeHubId, visibleHubs],
  );

  const maxActivity = useMemo(
    () => Math.max(1, ...visibleHubs.map((h) => Math.max(h.collectionCny, h.spendCny))),
    [visibleHubs],
  );

  const totalCollection = useMemo(
    () => visibleHubs.reduce((sum, h) => sum + h.collectionCny, 0),
    [visibleHubs],
  );

  const totalSpend = useMemo(
    () => visibleHubs.reduce((sum, h) => sum + h.spendCny, 0),
    [visibleHubs],
  );

  const activeRegionCount = useMemo(
    () => new Set(visibleHubs.map((h) => h.macroRegion)).size,
    [visibleHubs],
  );

  const fmt = (amount: number, signed = false): string => {
    let raw: string;
    if (formatAmount) {
      const absFormatted = formatAmount(Math.abs(amount));
      if (signed) {
        raw = amount > 0 ? `+${absFormatted}` : amount < 0 ? `-${absFormatted}` : absFormatted;
      } else {
        raw = amount < 0 ? `-${absFormatted}` : absFormatted;
      }
    } else {
      raw = defaultFormatAmount(amount, locale, signed);
    }
    return masked ? obfuscateMoney(raw, false) : raw;
  };

  const handleSelect = (hub: OfficeHub) => {
    setPinnedHubId((prev) => (prev === hub.id ? null : hub.id));
    onSelectHub?.(hub);
  };

  const projectedPoints = useMemo(() => {
    const pts = new Map<string, { x: number; y: number }>();
    for (const h of visibleHubs) {
      pts.set(h.id, projectHubPoint(h));
    }
    return pts;
  }, [visibleHubs]);

  const activePoint = activeHub ? projectedPoints.get(activeHub.id) ?? projectHubPoint(activeHub) : null;
  const tooltipPlacement = useMemo(() => {
    if (!activePoint) return null;
    const xPct = (activePoint.x / MAP_WIDTH) * 100;
    const yPct = (activePoint.y / MAP_HEIGHT) * 100;
    const alignRight = xPct > 64;
    const placeBelow = yPct < 36;
    return {
      left: `${Math.min(92, Math.max(8, xPct))}%`,
      top: `${Math.min(88, Math.max(12, yPct))}%`,
      alignRight,
      placeBelow,
    };
  }, [activePoint]);

  const activeNetCny = activeHub ? activeHub.collectionCny - activeHub.spendCny : 0;

  return (
    <section
      className={[styles.root, className].filter(Boolean).join(" ")}
      aria-label={title}
      data-bi-panel="true"
      data-testid={testId}
    >
      <div className={styles.header}>
        <div className={styles.titleGroup}>
          <h2 className={styles.title}>{title}</h2>
          <span className={styles.subtitle}>
            {subtitle ??
              (isZh
                ? `${visibleHubs.length} 个项目城市 · ${activeRegionCount} 大区域 · 收入 ${fmt(totalCollection)} · 支出 ${fmt(totalSpend)}`
                : `${visibleHubs.length} project cities · ${activeRegionCount} regions · ${fmt(totalCollection)} revenue · ${fmt(totalSpend)} spend`)}
          </span>
        </div>

        <div className={styles.headerRight}>
          <div
            className={styles.regionTabs}
            role="tablist"
            aria-label={isZh ? "项目区域筛选" : "Project region filter"}
          >
            {REGION_OPTIONS.map((opt) => {
              const active = activeRegion === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  data-active={active ? "true" : undefined}
                  className={styles.regionTab}
                  onClick={() => setActiveRegion(opt.id)}
                >
                  {isZh ? opt.zh : opt.en}
                </button>
              );
            })}
          </div>
          {headerExtra}
        </div>
      </div>

      <div
        className={styles.mapStage}
        onPointerLeave={(e) => {
          if (e.pointerType !== "touch") {
            setHoveredHubId(null);
          }
        }}
      >
        <div
          className={styles.mapCanvasWrap}
          onClick={(e) => {
            if (e.target === e.currentTarget || (e.target as Element).tagName === "svg") {
              setPinnedHubId(null);
            }
          }}
        >
          <svg
            viewBox={`0 0 ${MAP_WIDTH} ${MAP_HEIGHT}`}
            className={styles.svg}
            role="img"
            aria-label={
              isZh
                ? "全球项目区域、国家与城市收入支出分布图"
                : "Global project region, country, and city revenue and spend map"
            }
            onClick={(e) => {
              if ((e.target as Element).closest?.("[data-hub-node='true']")) return;
              setPinnedHubId(null);
            }}
          >
            {/* Latitude & longitude reference graticules */}
            {[80, 160, 240, 320].map((y) => (
              <line
                key={`lat-${y}`}
                x1={0}
                y1={y}
                x2={MAP_WIDTH}
                y2={y}
                className={styles.gridLine}
              />
            ))}
            {[160, 320, 480, 640, 800].map((x) => (
              <line
                key={`lon-${x}`}
                x1={x}
                y1={0}
                x2={x}
                y2={MAP_HEIGHT}
                className={styles.gridLine}
              />
            ))}

            {/* Flat vector landmass paths */}
            <g aria-hidden="true">
              {WORLD_LAND_PATHS.map((d, idx) => (
                <path key={idx} d={d} className={styles.land} />
              ))}
            </g>

            {/* Interactive project city revenue & spend markers */}
            <g>
              {visibleHubs.map((hub) => {
                const pt = projectedPoints.get(hub.id) ?? projectHubPoint(hub);
                let minNeighborDist = Infinity;
                for (const other of visibleHubs) {
                  if (other.id === hub.id) continue;
                  const opt = projectedPoints.get(other.id);
                  if (!opt) continue;
                  const dist = Math.hypot(pt.x - opt.x, pt.y - opt.y);
                  if (dist < minNeighborDist) minNeighborDist = dist;
                }
                const isActive = activeHub?.id === hub.id;
                const activity = Math.max(hub.collectionCny, hub.spendCny);
                const intensity = Math.sqrt(Math.max(0, activity) / maxActivity);
                const dotRadius = 3.8 + intensity * 3.4;
                const haloRadius = dotRadius + 5.5;
                const hitRadius = Math.min(10.5, Math.max(dotRadius + 1, minNeighborDist * 0.44));
                const cityLabel = isZh ? hub.cityZh : hub.cityEn;
                const placement = resolveLabelPlacement(hub.id, pt.x);
                const isNetPositive = hub.collectionCny >= hub.spendCny;

                return (
                  <g
                    key={hub.id}
                    className={styles.hubGroup}
                    role="button"
                    tabIndex={0}
                    data-hub-node="true"
                    data-testid={`office-hub-${hub.id}`}
                    aria-label={
                      isZh
                        ? `${hub.cityZh}（${hub.countryZh}）：收入 ${fmt(hub.collectionCny)}，支出 ${fmt(hub.spendCny)}`
                        : `${hub.cityEn} (${hub.countryEn}): revenue ${fmt(hub.collectionCny)}, spend ${fmt(hub.spendCny)}`
                    }
                    onClick={(e) => {
                      e.stopPropagation();
                      handleSelect(hub);
                    }}
                    onPointerEnter={(e) => {
                      if (e.pointerType !== "touch") {
                        setHoveredHubId(hub.id);
                      }
                    }}
                    onPointerLeave={(e) => {
                      if (e.pointerType !== "touch") {
                        setHoveredHubId((prev) => (prev === hub.id ? null : prev));
                      }
                    }}
                    onFocus={() => setHoveredHubId(hub.id)}
                    onBlur={() => setHoveredHubId((prev) => (prev === hub.id ? null : prev))}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        handleSelect(hub);
                      } else if (e.key === "Escape") {
                        setPinnedHubId(null);
                        setHoveredHubId(null);
                      }
                    }}
                  >
                    {/* Adaptive non-overlapping hit target for desktop hover & mobile tap */}
                    <circle cx={pt.x} cy={pt.y} r={hitRadius} className={styles.hubHitArea} />
                    <circle
                      cx={pt.x}
                      cy={pt.y}
                      r={haloRadius}
                      className={`${styles.hubHalo} ${isActive ? styles.hubHaloSelected : ""}`}
                    />
                    {isActive && (
                      <circle
                        cx={pt.x}
                        cy={pt.y}
                        r={dotRadius + 2.5}
                        className={styles.hubPulse}
                      />
                    )}
                    <circle
                      cx={pt.x}
                      cy={pt.y}
                      r={dotRadius}
                      className={[
                        styles.hubDot,
                        isNetPositive ? styles.hubDotPositive : styles.hubDotOutflow,
                        isActive ? styles.hubDotSelected : "",
                      ]
                        .filter(Boolean)
                        .join(" ")}
                    />
                    <text
                      x={pt.x + placement.dx}
                      y={pt.y + placement.dy}
                      textAnchor={placement.anchor}
                      className={`${styles.hubLabel} ${isActive ? styles.hubLabelSelected : ""}`}
                    >
                      {cityLabel}
                    </text>
                  </g>
                );
              })}
            </g>
          </svg>
        </div>

        {activeHub && tooltipPlacement && (
          <div
            className={styles.tooltip}
            data-testid="office-map-tooltip"
            data-pinned={pinnedHubId === activeHub.id ? "true" : undefined}
            data-align-right={tooltipPlacement.alignRight ? "true" : undefined}
            data-place-below={tooltipPlacement.placeBelow ? "true" : undefined}
            style={{
              left: tooltipPlacement.left,
              top: tooltipPlacement.top,
            }}
            role="status"
            aria-live="polite"
          >
            <div className={styles.tooltipHead}>
              <div className={styles.tooltipTitleWrap}>
                <span className={styles.tooltipCity}>
                  {isZh
                    ? `${activeHub.cityZh} · ${activeHub.countryZh}`
                    : `${activeHub.cityEn} · ${activeHub.countryEn}`}
                </span>
                <span className={styles.tooltipRegion}>
                  {isZh
                    ? REGION_LABEL_MAP[activeHub.macroRegion].zh
                    : REGION_LABEL_MAP[activeHub.macroRegion].en}
                </span>
              </div>
              {pinnedHubId === activeHub.id && (
                <button
                  type="button"
                  className={styles.tooltipClose}
                  aria-label={isZh ? "关闭城市详情" : "Close city details"}
                  onClick={() => {
                    setPinnedHubId(null);
                    setHoveredHubId(null);
                  }}
                >
                  <X size={13} strokeWidth={2} aria-hidden="true" />
                </button>
              )}
            </div>

            <dl className={styles.tooltipGrid}>
              <div className={styles.tooltipStat}>
                <dt>{isZh ? "项目收入" : "Revenue"}</dt>
                <dd data-pii={masked ? "money" : undefined}>{fmt(activeHub.collectionCny)}</dd>
              </div>
              <div className={styles.tooltipStat}>
                <dt>{isZh ? "项目支出" : "Spend"}</dt>
                <dd data-pii={masked ? "money" : undefined}>{fmt(activeHub.spendCny)}</dd>
              </div>
              <div className={styles.tooltipStat}>
                <dt>{isZh ? "净现金流" : "Net Cashflow"}</dt>
                <dd
                  className={activeNetCny >= 0 ? styles.tooltipPositive : styles.tooltipNegative}
                  data-pii={masked ? "money" : undefined}
                >
                  {fmt(activeNetCny, true)}
                </dd>
              </div>
              <div className={styles.tooltipStat}>
                <dt>{isZh ? "项目 / 笔数" : "Projects / Txns"}</dt>
                <dd>
                  {activeHub.projectCount} / {activeHub.txCount}
                </dd>
              </div>
            </dl>
          </div>
        )}
      </div>
    </section>
  );
}
