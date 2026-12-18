"use client";

import { useMemo, useState, type ReactNode } from "react";
import { obfuscateMoney } from "../../../lib/privacy-obfuscation";
import {
  MAP_HEIGHT,
  MAP_WIDTH,
  WORLD_LAND_PATHS,
  buildArcPath,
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

function defaultFormatAmount(value: number, locale: "zh" | "en"): string {
  const abs = Math.abs(value);
  if (locale === "zh") {
    if (abs >= 1e8) return `¥${(value / 1e8).toFixed(2)}亿`;
    if (abs >= 1e4) return `¥${(value / 1e4).toFixed(1)}万`;
    return `¥${Math.round(value).toLocaleString("zh-CN")}`;
  }
  if (abs >= 1e6) return `¥${(value / 1e6).toFixed(2)}M`;
  if (abs >= 1e3) return `¥${(value / 1e3).toFixed(1)}K`;
  return `¥${Math.round(value).toLocaleString("en-US")}`;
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
  const [selectedHubId, setSelectedHubId] = useState<string | null>(null);

  const visibleHubs = useMemo(() => {
    const filtered =
      activeRegion === "all"
        ? hubs
        : hubs.filter((h) => h.macroRegion === activeRegion);
    return [...filtered].sort(
      (a, b) =>
        b.collectionCny - a.collectionCny ||
        b.projectCount - a.projectCount ||
        b.headcount - a.headcount,
    );
  }, [activeRegion, hubs]);

  const hqHub = useMemo(
    () => hubs.find((h) => h.isHq) ?? visibleHubs[0] ?? hubs[0] ?? null,
    [hubs, visibleHubs],
  );

  const activeHub = useMemo(() => {
    if (selectedHubId) {
      const hit = visibleHubs.find((h) => h.id === selectedHubId);
      if (hit) return hit;
    }
    return visibleHubs[0] ?? hqHub;
  }, [hqHub, selectedHubId, visibleHubs]);

  const maxCollection = useMemo(
    () => Math.max(1, ...visibleHubs.map((h) => h.collectionCny)),
    [visibleHubs],
  );

  const totalCollection = useMemo(
    () => visibleHubs.reduce((sum, h) => sum + h.collectionCny, 0),
    [visibleHubs],
  );

  const activeRegionCount = useMemo(
    () => new Set(visibleHubs.map((h) => h.macroRegion)).size,
    [visibleHubs],
  );

  const fmt = (amount: number): string => {
    const raw = formatAmount ? formatAmount(amount) : defaultFormatAmount(amount, locale);
    return masked ? obfuscateMoney(raw, false) : raw;
  };

  const hqPoint = hqHub ? projectLonLat(hqHub.lon, hqHub.lat) : null;

  const handleSelect = (hub: OfficeHub) => {
    setSelectedHubId(hub.id);
    onSelectHub?.(hub);
  };

  return (
    <section
      className={[styles.root, className].filter(Boolean).join(" ")}
      aria-label={title}
      data-testid={testId}
    >
      <div className={styles.header}>
        <div className={styles.titleGroup}>
          <h2 className={styles.title}>{title}</h2>
          <span className={styles.subtitle}>
            {subtitle ??
              (isZh
                ? `${visibleHubs.length} 个全球办公枢纽 · ${activeRegionCount} 大区域 · 实收 ${fmt(totalCollection)}`
                : `${visibleHubs.length} global hubs · ${activeRegionCount} regions · ${fmt(totalCollection)} collected`)}
          </span>
        </div>

        <div className={styles.headerRight}>
          <div
            className={styles.regionTabs}
            role="tablist"
            aria-label={isZh ? "区域筛选" : "Region filter"}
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

      <div className={styles.body}>
        <div className={styles.mapCanvasWrap}>
          <svg
            viewBox={`0 0 ${MAP_WIDTH} ${MAP_HEIGHT}`}
            className={styles.svg}
            role="img"
            aria-label={isZh ? "全球办公枢纽与经营分布图" : "Global office hubs map"}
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

            {/* Connection arcs from HQ to active global hubs */}
            {hqPoint && (
              <g aria-hidden="true">
                {visibleHubs.map((hub) => {
                  if (hub.id === hqHub?.id) return null;
                  const pt = projectLonLat(hub.lon, hub.lat);
                  const isSelected = activeHub?.id === hub.id;
                  return (
                    <path
                      key={`arc-${hub.id}`}
                      d={buildArcPath(hqPoint, pt)}
                      className={`${styles.arc} ${isSelected ? styles.arcActive : ""}`}
                    />
                  );
                })}
              </g>
            )}

            {/* Interactive office hub markers */}
            <g>
              {visibleHubs.map((hub) => {
                const pt = projectLonLat(hub.lon, hub.lat);
                const isSelected = activeHub?.id === hub.id;
                const intensity = Math.sqrt(Math.max(0, hub.collectionCny) / maxCollection);
                const dotRadius = hub.isHq ? 5.5 : 3.6 + intensity * 2.8;
                const haloRadius = dotRadius + 5.5;
                const cityLabel = isZh ? hub.cityZh : hub.cityEn;
                const labelOffsetX = pt.x > MAP_WIDTH - 95 ? -8 : 8;
                const textAnchor = pt.x > MAP_WIDTH - 95 ? "end" : "start";

                return (
                  <g
                    key={hub.id}
                    className={styles.hubGroup}
                    role="button"
                    tabIndex={0}
                    data-testid={`office-hub-${hub.id}`}
                    aria-label={`${cityLabel}: ${fmt(hub.collectionCny)}`}
                    onClick={() => handleSelect(hub)}
                    onMouseEnter={() => setSelectedHubId(hub.id)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        handleSelect(hub);
                      }
                    }}
                  >
                    <circle
                      cx={pt.x}
                      cy={pt.y}
                      r={haloRadius}
                      className={`${styles.hubHalo} ${isSelected ? styles.hubHaloSelected : ""}`}
                    />
                    {(isSelected || hub.collectionCny > 0) && (
                      <circle
                        cx={pt.x}
                        cy={pt.y}
                        r={dotRadius + 1.5}
                        className={styles.hubPulse}
                      />
                    )}
                    <circle
                      cx={pt.x}
                      cy={pt.y}
                      r={dotRadius}
                      className={[
                        styles.hubDot,
                        hub.isHq ? styles.hubDotHq : "",
                        isSelected ? styles.hubDotSelected : "",
                      ]
                        .filter(Boolean)
                        .join(" ")}
                    />
                    <text
                      x={pt.x + labelOffsetX}
                      y={pt.y + 3}
                      textAnchor={textAnchor}
                      className={`${styles.hubLabel} ${isSelected ? styles.hubLabelSelected : ""}`}
                    >
                      {cityLabel}
                    </text>
                  </g>
                );
              })}
            </g>
          </svg>

          <div className={styles.mapLegend} aria-hidden="true">
            <span className={styles.legendItem}>
              <span className={styles.legendDotHq} />
              {isZh ? "集团总部" : "HQ"}
            </span>
            <span className={styles.legendItem}>
              <span className={styles.legendDotHub} />
              {isZh ? "全球枢纽" : "Global Hub"}
            </span>
          </div>
        </div>

        <aside className={styles.sidebar} aria-label={isZh ? "枢纽明细" : "Hub details"}>
          {activeHub && (
            <div className={styles.selectedCard} data-testid="office-map-selected-hub">
              <div className={styles.selectedHead}>
                <span className={styles.selectedName}>
                  {isZh
                    ? `${activeHub.cityZh} · ${activeHub.countryZh}`
                    : `${activeHub.cityEn} · ${activeHub.countryEn}`}
                </span>
                <span className={styles.selectedBadge}>
                  {activeHub.isHq
                    ? isZh
                      ? "总部"
                      : "HQ"
                    : isZh
                      ? REGION_LABEL_MAP[activeHub.macroRegion].zh
                      : REGION_LABEL_MAP[activeHub.macroRegion].en}
                </span>
              </div>
              <dl className={styles.selectedGrid}>
                <div className={styles.selectedStat}>
                  <dt>{isZh ? "周期回款" : "Collections"}</dt>
                  <dd data-pii={masked ? "money" : undefined}>{fmt(activeHub.collectionCny)}</dd>
                </div>
                <div className={styles.selectedStat}>
                  <dt>{isZh ? "周期支出" : "Spend"}</dt>
                  <dd data-pii={masked ? "money" : undefined}>{fmt(activeHub.spendCny)}</dd>
                </div>
                <div className={styles.selectedStat}>
                  <dt>{isZh ? "活跃项目 / 笔数" : "Projects / Txns"}</dt>
                  <dd>
                    {activeHub.projectCount} / {activeHub.txCount}
                  </dd>
                </div>
                <div className={styles.selectedStat}>
                  <dt>{isZh ? "常驻团队" : "Team Size"}</dt>
                  <dd>{isZh ? `${activeHub.headcount} 人` : `${activeHub.headcount} staff`}</dd>
                </div>
              </dl>
            </div>
          )}

          <ul className={styles.hubList}>
            {visibleHubs.slice(0, 5).map((hub) => {
              const isSelected = activeHub?.id === hub.id;
              return (
                <li key={hub.id}>
                  <button
                    type="button"
                    className={styles.hubRowBtn}
                    data-active={isSelected ? "true" : undefined}
                    onClick={() => handleSelect(hub)}
                  >
                    <span className={styles.hubRowLeft}>
                      <span className={styles.hubRowCity}>
                        {isZh ? hub.cityZh : hub.cityEn}
                      </span>
                      <span className={styles.hubRowRegion}>
                        {isZh
                          ? REGION_LABEL_MAP[hub.macroRegion].zh
                          : REGION_LABEL_MAP[hub.macroRegion].en}
                      </span>
                    </span>
                    <span className={styles.hubRowValue} data-pii={masked ? "money" : undefined}>
                      {fmt(hub.collectionCny)}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </aside>
      </div>
    </section>
  );
}
